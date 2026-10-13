/*
 * PopoverText v1.0.0 — build autonome
 * FluXart Studio — https://www.fluxart.fr
 *
 * Généré par build.js. Ne pas modifier à la main :
 * toute modification sera écrasée.
 * Source : Obsidian-PopoverText/ (main.js, storage.js, popover.js, annotations.js, settings.js)
 */

(function () {
"use strict";
var __nativeRequire = require;
var __registry = {};
var __cache = {};
function __makeId(request) {
  var n = request.replace(/^\.\//, "").replace(/\.js$/, "");
  return __registry[n] ? n : null;
}
function __req(request) {
  var id = __makeId(request);
  if (id) {
    if (__cache[id]) return __cache[id].exports;
    var mod = { exports: {} };
    __cache[id] = mod;
    __registry[id](mod, mod.exports, __req);
    return mod.exports;
  }
  return __nativeRequire(request);
}

/* ===== storage.js ===== */
__registry["storage"] = function (module, exports, require) {
/**
 * PopoverText — Stockage JSON
 * Auteur : FluXart Studio — www.fluxart.fr
 *
 * Toutes les annotations sont persistées dans un unique fichier JSON
 * (data.json dans le dossier du plugin) via l'API loadData/saveData
 * d'Obsidian.
 */

const FILE_NAME = 'popovers.json';
const DATA_VERSION = 2;

function defaultSettings() {
  return { invertedColors: false };
}

function emptyData() {
  return {
    version: DATA_VERSION,
    author: 'FluXart Studio',
    website: 'https://www.fluxart.fr',
    settings: defaultSettings(),
    items: []
  };
}

const SCALE_MIN = 0.5;
const SCALE_MAX = 2.5;

/** Borne l'échelle et renvoie une valeur exploitable. */
function clampScale(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  if (!isFinite(n)) return 1;
  return Math.max(SCALE_MIN, Math.min(SCALE_MAX, n));
}

module.exports = class PopoverStore {
  constructor(plugin) {
    this.plugin = plugin;
    this.data = emptyData();
  }

  /** Charge le JSON du plugin. */
  async load() {
    const raw = await this.plugin.loadData();
    if (raw && typeof raw === 'object' && Array.isArray(raw.items)) {
      this.data = raw;
      if (!Array.isArray(this.data.items)) this.data.items = [];
      // Remplit les champs absents des données déjà enregistrées
      if (!this.data.settings || typeof this.data.settings !== 'object') {
        this.data.settings = defaultSettings();
      }
      const def = defaultSettings();
      for (const k of Object.keys(def)) {
        if (typeof this.data.settings[k] === 'undefined') this.data.settings[k] = def[k];
      }
      // Complète l'échelle des popovers enregistrés avant cette version
      for (const it of this.data.items) {
        if (typeof it.scale !== 'number') it.scale = 1;
        else it.scale = clampScale(it.scale);
      }
      this.data.version = DATA_VERSION;
    } else {
      this.data = emptyData();
    }
    return this.data;
  }

  /* ---------- Réglages ---------- */

  get settings() {
    if (!this.data.settings) this.data.settings = defaultSettings();
    return this.data.settings;
  }

  async saveSettings(patch) {
    Object.assign(this.settings, patch);
    await this.save();
    return this.settings;
  }

  /** Écrit le JSON sur le disque. */
  async save() {
    this.data.updatedAt = new Date().toISOString();
    await this.plugin.saveData(this.data);
  }

  /** Nom du fichier JSON (affiché dans les réglages). */
  get fileName() {
    return FILE_NAME;
  }

  /** Tous les popovers, du plus récent au plus ancien. */
  all() {
    return this.data.items.slice().sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  byFile(path) {
    return this.data.items.filter((it) => it.file === path);
  }

  get(id) {
    return this.data.items.find((it) => it.id === id) || null;
  }

  /** Crée un popover. */
  async create({ file, text, from, to, content = '', scale = 1 }) {
    const item = {
      id: 'pt-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      date: new Date().toISOString(),
      file: file,
      text: text,
      from: from,
      to: to,
      content: content,
      scale: clampScale(scale)
    };
    this.data.items.push(item);
    await this.save();
    return item;
  }

  /** Met à jour un champ (contenu markdown, texte, positions, échelle...). */
  async update(id, patch) {
    const item = this.get(id);
    if (!item) return null;
    if (patch && typeof patch.scale !== 'undefined') {
      patch = Object.assign({}, patch, { scale: clampScale(patch.scale) });
    }
    Object.assign(item, patch, { modified: new Date().toISOString() });
    await this.save();
    return item;
  }

  async remove(id) {
    const i = this.data.items.findIndex((it) => it.id === id);
    if (i === -1) return false;
    this.data.items.splice(i, 1);
    await this.save();
    return true;
  }

  async clear() {
    this.data = emptyData();
    await this.save();
  }

  /** Export lisible du JSON. */
  toJSON() {
    return JSON.stringify(this.data, null, 2);
  }
};
};

/* ===== popover.js ===== */
__registry["popover"] = function (module, exports, require) {
/**
 * PopoverText — Fenêtres flottantes
 * Auteur : FluXart Studio — www.fluxart.fr
 *
 * PopoverWindow : fenêtre d'édition (markdown) déplaçable, redimensionnable,
 *                 avec échelle de texte et bouton vert / croix rouge.
 * PopoverPreview : aperçu read-only affiché au survol d'un texte annoté,
 *                 avec disparition en fade-out après 2 s d'inactivité.
 */

const { setIcon } = require('obsidian');

const FADE_DELAY = 2000; // ms avant le fade-out de l'aperçu

/* ============================================================
   Utilitaires
   ============================================================ */

function makeDraggable(winEl, handleEl, onMove) {
  handleEl.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    if (ev.target.closest('button')) return;
    ev.preventDefault();
    const rect = winEl.getBoundingClientRect();
    const offsetX = ev.clientX - rect.left;
    const offsetY = ev.clientY - rect.top;

    const onMouseMove = (e) => {
      const x = e.clientX - offsetX;
      const y = e.clientY - offsetY;
      winEl.style.left = x + 'px';
      winEl.style.top = y + 'px';
      if (onMove) onMove();
    };
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
}

function makeResizable(winEl, handleEl) {
  handleEl.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const rect = winEl.getBoundingClientRect();
    const startW = rect.width;
    const startH = rect.height;
    winEl.classList.add('is-resizing');

    const onMouseMove = (e) => {
      const w = Math.max(240, startW + (e.clientX - rect.left - startW));
      const h = Math.max(180, startH + (e.clientY - rect.top - startH));
      winEl.style.width = w + 'px';
      winEl.style.height = h + 'px';
    };
    const onMouseUp = () => {
      winEl.classList.remove('is-resizing');
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
}

function positionNear(winEl, rect, margin = 10) {
  const winW = winEl.offsetWidth;
  const winH = winEl.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let left = rect.left + rect.width / 2 - winW / 2;
  let top = rect.top - winH - margin;

  if (top < margin) top = rect.bottom + margin;
  left = Math.max(margin, Math.min(left, vw - winW - margin));
  top = Math.max(margin, Math.min(top, vh - winH - margin));

  winEl.style.left = Math.round(left) + 'px';
  winEl.style.top = Math.round(top) + 'px';
}

/* ============================================================
   Fenêtre d'édition
   ============================================================ */

module.exports.PopoverWindow = class PopoverWindow {
  /**
   * @param {Object} opts
   * @param {string} opts.title
   * @param {string} opts.subtitle
   * @param {string} opts.content   contenu markdown initial
   * @param {number} opts.scale     échelle initiale (0.5 – 2.5)
   * @param {DOMRect} opts.anchor   rectangle d'ancrage
   * @param {(value:string)=>void} opts.onConfirm
   * @param {()=>void} opts.onCancel
   */
  constructor(opts) {
    this.opts = opts;
    this.scale = opts.scale || 1;
    this.el = null;
    this.closed = false;
    this.build();
  }

  build() {
    const o = this.opts;
    const el = document.createElement('div');
    el.className = 'pt-window';
    el.style.position = 'fixed';
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.width = '420px';
    el.style.height = '300px';

    /* --- En-tête (déplacement) --- */
    const header = el.createDiv({ cls: 'pt-window-header' });
    const grip = header.createDiv({ cls: 'pt-window-source', text: '⠿' });
    grip.style.cursor = 'grab';
    const title = header.createDiv({ cls: 'pt-window-title', text: o.title || 'PopoverText' });
    if (o.subtitle) {
      const sub = header.createDiv({ cls: 'pt-window-source', text: o.subtitle });
      sub.setAttribute('title', o.subtitle);
      title.style.flex = '0 1 auto';
    }

    /* --- Corps (textarea) --- */
    const body = el.createDiv({ cls: 'pt-window-body' });
    this.textarea = body.createEl('textarea', {
      cls: 'pt-textarea',
      attr: { spellcheck: 'false', placeholder: 'Écrivez votre texte markdown…' }
    });
    this.textarea.value = o.content || '';
    this.textarea.style.fontSize = 'calc(1em * ' + this.scale + ')';
    // Défilement souris + flèches clavier : le textarea gère nativement,
    // on garantit juste un focus au clavier.
    this.textarea.addEventListener('keydown', (ev) => {
      ev.stopPropagation(); // évite les raccourcis Obsidian
    });

    /* --- Pied : échelle + boutons --- */
    const footer = el.createDiv({ cls: 'pt-window-footer' });

    const scaleBox = footer.createDiv({ cls: 'pt-scale' });
    scaleBox.createSpan({ cls: 'pt-scale-label', text: 'Échelle' });
    this.range = scaleBox.createEl('input', {
      type: 'range',
      attr: { min: '0.5', max: '2.5', step: '0.05' }
    });
    this.range.value = String(this.scale);
    this.scaleValue = scaleBox.createSpan({ cls: 'pt-scale-value', text: Math.round(this.scale * 100) + '%' });
    this.range.addEventListener('input', () => {
      this.setScale(parseFloat(this.range.value));
    });

    const okBtn = footer.createEl('button', {
      cls: 'pt-btn pt-btn-ok',
      attr: { type: 'button', title: 'Valider', 'aria-label': 'Valider' }
    });
    setIcon(okBtn, 'check');
    okBtn.addEventListener('click', () => {
      const value = this.textarea.value;
      this.close();
      o.onConfirm(value);
    });

    const cancelBtn = footer.createEl('button', {
      cls: 'pt-btn pt-btn-cancel',
      attr: { type: 'button', title: 'Annuler et fermer', 'aria-label': 'Annuler' }
    });
    setIcon(cancelBtn, 'x');
    cancelBtn.addEventListener('click', () => {
      this.close();
      o.onCancel();
    });

    /* --- Poignée de redimensionnement --- */
    const handle = body.createDiv({ cls: 'pt-resize-handle' });

    document.body.appendChild(el);
    this.el = el;

    makeDraggable(el, header, null);
    makeResizable(el, handle);
    makeDraggable(el, grip, null);

    if (o.anchor) positionNear(el, o.anchor);
    else {
      el.style.left = Math.round((window.innerWidth - 420) / 2) + 'px';
      el.style.top = Math.round((window.innerHeight - 300) / 2) + 'px';
    }

    // Fermeture par Échap
    this._esc = (ev) => {
      if (ev.key === 'Escape') {
        this.close();
        o.onCancel();
      }
    };
    document.addEventListener('keydown', this._esc, true);

    this.textarea.focus();
  }

  setScale(v) {
    this.scale = Math.max(0.5, Math.min(2.5, v));
    this.textarea.style.fontSize = 'calc(1em * ' + this.scale + ')';
    this.scaleValue.setText(Math.round(this.scale * 100) + '%');
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    document.removeEventListener('keydown', this._esc, true);
    if (this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el);
    if (this.opts.onClose) this.opts.onClose();
  }
};

/* ============================================================
   Aperçu au survol
   ============================================================ */

module.exports.PopoverPreview = class PopoverPreview {
  /**
   * @param {Object} opts
   * @param {(id:string, content:string)=>any} opts.onSave
   *        appelé quand l'édition en ligne est validée
   */
  constructor(opts) {
    opts = opts || {};
    this.onSave = opts.onSave || null;

    this.current = null; // { id, item, anchorEl, body }
    this.timer = null;
    this.el = null;
    this.inverted = false;

    this.editing = false;   // édition en cours
    this._handlers = null;  // écouteurs posés pendant l'édition
    this.originalContent = null;

    // Clic ailleurs dans la page → disparition immédiate
    this._click = (ev) => {
      if (!this.el) return;
      if (this.el.contains(ev.target)) return;
      // On enregistre l'édition en cours avant de refermer
      this.commit();
      this.hide();
    };
    document.addEventListener('mousedown', this._click, true);
  }

  destroy() {
    document.removeEventListener('mousedown', this._click, true);
    this.hide(true);
  }

  /** Affiche l'aperçu d'un popover : texte brut uniquement. */
  show(item, anchorEl) {
    if (!item) return;
    this.clearTimer();

    // Déjà ouvert sur le même élément → rien à faire
    if (this.current && this.current.id === item.id && this.current.anchorEl === anchorEl) {
      this.el.classList.remove('is-fading');
      return;
    }

    this.hide(true);

    const el = document.createElement('div');
    el.className = 'pt-preview';

    // Couleurs inversées : l'aperçu s'affiche à l'opposé de la fenêtre d'édition
    if (this.inverted) el.classList.add('is-inverted');
    el.setAttribute('tabindex', '0');
    el.setAttribute('title', 'Cliquer pour modifier');

    // Corps : texte brut, sans en-tête ni titre
    const body = el.createDiv({ cls: 'pt-preview-body', text: item.content || '' });

    // Même échelle que celle choisie dans la fenêtre d'édition
    const scale = this.clamp(item.scale);
    el.style.fontSize = 'calc(1em * ' + scale + ')';
    body.style.fontSize = 'calc(1em * ' + scale + ')';

    // Empêche la propagation pour ne pas déclencher les raccourcis Obsidian
    body.addEventListener('keydown', (ev) => ev.stopPropagation());

    document.body.appendChild(el);
    positionNear(el, anchorEl.getBoundingClientRect());

    this.el = el;
    this.current = { id: item.id, item: item, anchorEl: anchorEl, body: body };

    // Clic dans le popover → édition en ligne
    el.addEventListener('click', (ev) => {
      if (this.editing) return;
      if (ev.target === el || body.contains(ev.target)) this.startEdit();
    });
    el.addEventListener('keydown', (ev) => {
      if (this.editing) return;
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        this.startEdit();
      }
    });

    // Survol du popover → on annule le fondu
    el.addEventListener('mouseenter', () => {
      this.clearTimer();
      el.classList.remove('is-fading');
    });
    el.addEventListener('mouseleave', () => this.scheduleHide());
    el.addEventListener('focusin', () => {
      this.clearTimer();
      el.classList.remove('is-fading');
    });
    el.addEventListener('focusout', () => this.scheduleHide());
  }

  /* ---------- Édition en ligne ---------- */

  /**
   * Rend le bloc d'affichage lui-même éditable.
   *
   * On n'utilise pas de <textarea> : Obsidian style les champs de formulaire
   * avec leur propre fond et leur bordure, si bien que la couleur changeait
   * au passage en édition. contenteditable conserve exactement les mêmes
   * couleurs, le même retour à la ligne et le même défilement que la lecture.
   */
  startEdit() {
    if (this.editing || !this.el || !this.current) return;
    const body = this.current.body;
    if (!body) return;

    this.editing = true;
    this.clearTimer();
    this.el.classList.add('is-editing');
    this.el.classList.remove('is-fading');
    body.classList.add('is-editing');

    // Texte d'origine, pour pouvoir annuler
    this.originalContent = this.current.item.content || '';

    const onKey = (ev) => {
      ev.stopPropagation(); // aucun raccourci Obsidian pendant la saisie
      if (ev.key === 'Escape') {
        ev.preventDefault();
        this.cancel();
      } else if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        this.commit();
      }
    };

    // Coller du texte brut, sans mise en forme héritée
    const onPaste = (ev) => {
      ev.preventDefault();
      const text = (ev.clipboardData && ev.clipboardData.getData('text/plain')) || '';
      if (!text) return;
      const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
      if (!sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const node = document.createTextNode(text);
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    };

    // Perdre le focus valide l'édition
    const onBlur = () => {
      if (this.editing) this.commit();
    };

    body.addEventListener('keydown', onKey);
    body.addEventListener('paste', onPaste);
    body.addEventListener('blur', onBlur);
    this._handlers = { body: body, onKey: onKey, onPaste: onPaste, onBlur: onBlur };

    body.setAttribute('contenteditable', 'true');
    body.setAttribute('spellcheck', 'false');
    body.setAttribute('role', 'textbox');
    body.focus();
  }

  /** Texte actuellement saisi dans le bloc éditable. */
  readContent() {
    const body = this.current && this.current.body;
    if (!body) return '';
    // innerText respecte les sauts de ligne, textContent sert de repli
    return typeof body.innerText === 'string' ? body.innerText : body.textContent;
  }

  /** Valide l'édition et enregistre. */
  commit() {
    if (!this.editing) return;
    const value = this.readContent();
    const id = this.current ? this.current.id : null;

    this.stopEdit();

    // L'affichage reflète immédiatement la saisie
    if (this.current && this.current.body) this.current.body.text = value;
    if (this.current && this.current.item) this.current.item.content = value;

    if (id && this.onSave) this.onSave(id, value);
  }

  /** Abandonne l'édition sans enregistrer. */
  cancel() {
    if (!this.editing) return;
    const value = this.originalContent;
    this.stopEdit();
    if (this.current && this.current.body) this.current.body.text = value;
    this.scheduleHide();
  }

  /** Quitte le mode édition et restaure l'affichage en lecture. */
  stopEdit() {
    if (!this.editing) return;
    // Les drapeaux tombent d'abord : le blur déclenché par le retrait de
    // l'attribut contenteditable ne doit pas relancer une validation.
    this.editing = false;

    const h = this._handlers;
    this._handlers = null;
    if (h) {
      h.body.removeEventListener('keydown', h.onKey);
      h.body.removeEventListener('paste', h.onPaste);
      h.body.removeEventListener('blur', h.onBlur);
      h.body.removeAttribute('contenteditable');
      h.body.removeAttribute('spellcheck');
      h.body.removeAttribute('role');
      h.body.classList.remove('is-editing');
    }

    if (this.el) this.el.classList.remove('is-editing');
    this.originalContent = null;
  }

  /** Met à jour le texte affiché après une sauvegarde externe. */
  setContent(id, content) {
    if (!this.current || this.current.id !== id) return;
    this.current.item.content = content;
    if (this.current.body) this.current.body.text = content;
  }

  clamp(v) {
    const n = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(n)) return 1;
    return Math.max(0.5, Math.min(2.5, n));
  }

  /** Active ou désactive les couleurs inversées (appelé par les réglages). */
  setInverted(on) {
    this.inverted = !!on;
    if (this.el) this.el.classList.toggle('is-inverted', this.inverted);
  }

  scheduleHide() {
    // Pendant l'édition, le popover ne doit pas disparaître tout seul
    if (this.editing) return;
    this.clearTimer();
    this.timer = setTimeout(() => this.hide(), FADE_DELAY);
  }

  clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  hide(immediate = false) {
    this.clearTimer();
    this.stopEdit();

    const el = this.el;
    this.el = null;
    this.current = null;
    if (!el) return;

    if (immediate) {
      if (el.parentNode) el.parentNode.removeChild(el);
      return;
    }
    el.classList.add('is-fading');
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 620);
  }
};
};

/* ===== annotations.js ===== */
__registry["annotations"] = function (module, exports, require) {
/**
 * PopoverText — Soulignage pointillé + aperçu au survol
 * Auteur : FluXart Studio — www.fluxart.fr
 *
 * Chaque popover est matérialisé dans l'éditeur par un soulignement
 * pointillé. On CodeMirror 6, un StateField tient l'ensemble des
 * décorations : un StateEffect injecte le nouveau jeu à chaque
 * relecture du JSON ou à chaque ouverture de note.
 */

const { Notice } = require('obsidian');

// Ces modules sont fournis par Obsidian. On les charge de façon défensive :
// si l'un manque, le plugin doit tout de même se charger (sans soulignage).
let StateEffect, StateField, RangeSetBuilder, EditorView, Decoration;
try {
  ({ StateEffect, StateField, RangeSetBuilder } = require('@codemirror/state'));
} catch (e) { /* ignoré */ }
try {
  ({ EditorView, Decoration } = require('@codemirror/view'));
} catch (e) { /* ignoré */ }

const CM_AVAILABLE = !!(StateEffect && StateField && RangeSetBuilder && EditorView && Decoration);

let setAnnotations = null;
let annotationField = null;

if (CM_AVAILABLE) {
  setAnnotations = StateEffect.define();

  annotationField = StateField.define({
    create() {
      return Decoration.none;
    },
    update(deco, tr) {
      // Recalcule les positions après toute modification du document
      if (deco && deco.map) deco = deco.map(tr.changes, tr.state);
      for (const e of tr.effects) {
        if (e.is(setAnnotations)) deco = e.value;
      }
      return deco;
    },
    provide: (f) => EditorView.decorations.from(f)
  });
}

module.exports = class Annotations {
  /**
   * @param {import('obsidian').Plugin} plugin
   */
  constructor(plugin) {
    this.plugin = plugin;
    const PopoverPreview = require('./popover').PopoverPreview;

    this.preview = new PopoverPreview({
      // Édition en ligne : le contenu est écrit dans le JSON
      onSave: async (id, content) => {
        const item = await this.plugin.store.update(id, { content: content });
        if (!item) return;
        this.plugin.refreshAnnotations();
        new Notice('PopoverText mis à jour.');
      }
    });

    this.fields = new Set(); // vues ayant déjà le StateField injecté
    this._listeners = [];
  }

  /* ---------- Injection du StateField dans une vue CM6 ---------- */

  ensureField(view) {
    if (!CM_AVAILABLE) return;
    if (this.fields.has(view)) return;
    try {
      view.dispatch({
        effects: StateEffect.appendConfig.of([annotationField])
      });
      this.fields.add(view);
    } catch (e) {
      /* vue non compatible : ignorée */
    }
  }

  /* ---------- Application des décorations ---------- */

  /**
   * @param {EditorView} view
   * @param {Array} items  popovers de la note courante
   */
  apply(view, items) {
    if (!CM_AVAILABLE) return;
    if (!view || !view.state) return;
    this.ensureField(view);

    const builder = new RangeSetBuilder();
    const doc = view.state.doc;
    const list = (items || []).slice().sort((a, b) => a.from - b.from);

    for (const item of list) {
      const { from, to } = this.resolveRange(doc, item);
      if (from === null || from >= to) continue;
      if (to > doc.length) continue;
      builder.add(
        from,
        to,
        Decoration.mark({
          class: 'pt-annotated',
          attributes: { 'data-pt-id': item.id, title: item.noteName || '' }
        })
      );
    }

    const deco = builder.finish();
    try {
      view.dispatch({ effects: setAnnotations.of(deco) });
    } catch (e) {
      /* ignore */
    }
  }

  /**
   * Résout la plage du texte annoté.
   * - Utilise from/to si le texte correspond toujours.
   * - Sinon recherche la 1re occurrence du texte à proximité de l'ancienne
   *   position (le document a pu être édité).
   */
  resolveRange(doc, item) {
    const text = item.text || '';
    if (!text) return { from: null, to: null };

    const len = doc.length;
    const from = item.from ?? 0;
    const to = item.to ?? 0;

    if (from >= 0 && to <= len && to > from) {
      const slice = doc.sliceString(from, to);
      if (slice === text) return { from: from, to: to };
    }

    // Recherche paresseuse autour de l'ancienne position, sinon au début
    const search = doc.toString().indexOf(text);
    if (search !== -1) {
      return { from: search, to: search + text.length };
    }
    return { from: null, to: null };
  }

  /* ---------- Survol ---------- */

  registerHoverListeners() {
    if (this._listeners.length) return;

    const over = (ev) => {
      const target = ev.target;
      if (!target || !target.closest) return;
      const marked = target.closest('.pt-annotated');
      if (marked) {
        const item = this.plugin.store.get(marked.getAttribute('data-pt-id'));
        if (item) this.preview.show(item, marked);
        return;
      }
      // La souris est ailleurs que sur un texte annoté :
      // si elle ne revient pas sur le popover, on lance le fondu.
      if (this.preview.el && !this.preview.el.contains(target)) {
        this.preview.scheduleHide();
      }
    };

    const out = (ev) => {
      if (!ev.target || !ev.target.closest) return;
      const marked = ev.target.closest('.pt-annotated');
      const related = ev.relatedTarget;
      if (marked && related && marked.contains(related)) return;
      if (this.preview.el && related && this.preview.el.contains(related)) return;
      this.preview.scheduleHide();
    };

    document.addEventListener('mouseover', over, true);
    document.addEventListener('mouseout', out, true);
    this._listeners.push(
      ['mouseover', over],
      ['mouseout', out]
    );
  }

  unregisterHoverListeners() {
    for (const [evt, fn] of this._listeners) document.removeEventListener(evt, fn, true);
    this._listeners = [];
  }

  destroy() {
    this.unregisterHoverListeners();
    this.preview.destroy();
    this.fields.clear();
  }
};
};

/* ===== settings.js ===== */
__registry["settings"] = function (module, exports, require) {
/**
 * PopoverText — Onglet de réglages
 * Auteur : FluXart Studio — www.fluxart.fr
 *
 * Dropdown listant chaque popover :
 *   Date — Nom de la note — Contenu du popover — Lien direct vers la note
 */

const { PluginSettingTab, Setting, Notice } = require('obsidian');

function fmt(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (e) {
    return iso || '';
  }
}

module.exports = class PopoverSettingTab extends PluginSettingTab {
  constructor(plugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
    this.filter = '';
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('h2', { text: 'PopoverText' });
    containerEl.createEl('p', {
      cls: 'setting-item-description',
      text: 'Auteur : FluXart Studio — www.fluxart.fr'
    });

    this.renderOptions(containerEl);
    this.renderInfo(containerEl);
    this.renderHelp(containerEl);
    this.renderList(containerEl);
  }

  /* ---------- Options d'affichage ---------- */

  renderOptions(root) {
    root.createEl('h3', { text: 'Affichage des popovers' });

    const st = this.plugin.store.settings;

    new Setting(root)
      .setName('Couleurs inversées')
      .setDesc(
        "L'aperçu au survol s'affiche avec les couleurs opposées à la fenêtre d'édition (fond clair → texte foncé, et inversement)."
      )
      .addToggle((t) =>
        t.setValue(!!st.invertedColors).onChange(async (v) => {
          await this.plugin.setInvertedColors(v);
        })
      );
  }

  /* ---------- Info ---------- */

  renderInfo(root) {
    const s = this.plugin.store;
    const items = s.all();

    new Setting(root)
      .setName('Stockage JSON')
      .setDesc(
        'Nombre de popovers : ' +
          items.length +
          '\nFichier : ' +
          this.plugin.manifest.dir +
          '/' +
          s.fileName
      )
      .addButton((b) =>
        b
          .setButtonText('Exporter en JSON')
          .setCta()
          .onClick(async () => {
            const json = s.toJSON();
            await navigator.clipboard.writeText(json);
            new Notice('JSON copié dans le presse-papiers (' + json.length + ' caractères)');
          })
      )
      .addButton((b) =>
        b.setButtonText('Ouvrir le fichier').onClick(() => {
          this.plugin.app.workspace.openLinkText(
            s.fileName,
            '',
            false
          );
        })
      );
  }

  /* ---------- Aide ---------- */

  renderHelp(root) {
    root.createEl('h3', { text: 'Utilisation' });
    const ul = root.createEl('ul');
    ul.createEl('li', { text: 'Clic droit sur une sélection de texte → "Créer un PopoverText".' });
    ul.createEl('li', { text: 'Le popover est éditable en markdown et se redimensionne (poignée bas-droite + curseur d\'échelle).' });
    ul.createEl('li', { text: 'Bouton vert (encoche) = valider · Croix rouge = annuler et fermer.' });
    ul.createEl('li', { text: 'Le texte de la note reste visible et reste dans la note ; seul le soulignement pointillé est ajouté.' });
    ul.createEl('li', { text: 'Survolez un texte pointillé pour afficher son popover ; il disparaît en fondu après 2 s.' });
  }

  /* ---------- Liste / dropdown ---------- */

  renderList(root) {
    root.createEl('h3', { text: 'Popovers enregistrés' });

    const items = this.plugin.store.all();

    new Setting(root).setName('Filtrer').addText((t) =>
      t.setPlaceholder('note, date ou contenu…')
        .setValue(this.filter)
        .onChange((v) => {
          this.filter = v;
          this.renderRows(container);
        })
    );

    const container = root.createDiv({ cls: 'pt-settings-list' });

    this.renderRows(container, items);

    new Setting(root).addButton((b) =>
      b
        .setButtonText('Tout supprimer')
        .setWarning()
        .onClick(async () => {
          await this.plugin.store.clear();
          this.plugin.refreshAnnotations();
          this.display();
        })
    );
  }

  renderRows(container, itemsOverride) {
    container.empty();
    const q = this.filter.trim().toLowerCase();
    const all = itemsOverride || this.plugin.store.all();
    const items = q
      ? all.filter(
          (i) =>
            (i.noteName || '').toLowerCase().includes(q) ||
            (i.file || '').toLowerCase().includes(q) ||
            (i.content || '').toLowerCase().includes(q) ||
            (i.date || '').includes(q)
        )
      : all;

    if (!items.length) {
      container.createDiv({ cls: 'pt-empty', text: 'Aucun popover pour le moment.' });
      return;
    }

    for (const item of items) {
      const row = container.createDiv({ cls: 'pt-settings-item' });

      const top = row.createDiv({ cls: 'pt-settings-item-top' });
      const title = top.createDiv({
        cls: 'pt-settings-item-title',
        text: fmt(item.date) + ' — ' + (item.noteName || item.file)
      });
      title.addEventListener('click', () => row.toggleClass('is-open', true));
      title.addEventListener('dblclick', () => row.toggleClass('is-open', false));

      top.createDiv({ cls: 'pt-settings-item-date', text: fmt(item.date) });

      const body = row.createDiv({ cls: 'pt-settings-item-body' });

      // Contenu du popover
      body.createDiv({ cls: 'pt-settings-item-description', text: 'Contenu du popover :' });
      const contentEl = body.createDiv({ cls: 'pt-settings-content', text: item.content || '(vide)' });

      // Lien direct vers la note
      body.createDiv({
        cls: 'pt-settings-item-description',
        text: 'Lien direct :',
      });
      const link = this.plugin.buildNoteLink(item);
      const linkEl = body.createEl('a', {
        cls: 'pt-settings-link',
        href: link,
        text: link
      });
      linkEl.addEventListener('click', (ev) => {
        ev.preventDefault();
        this.plugin.openNote(item);
      });

      // Actions
      const actions = body.createDiv({ cls: 'pt-settings-actions' });

      const saveBtn = actions.createEl('button', { text: 'Enregistrer' });
      saveBtn.addEventListener('click', async () => {
        await this.plugin.store.update(item.id, { content: contentEl.innerText });
        this.plugin.refreshAnnotations();
        new Notice('Popover mis à jour.');
      });

      const openBtn = actions.createEl('button', { text: 'Ouvrir la note' });
      openBtn.addEventListener('click', () => this.plugin.openNote(item));

      const editBtn = actions.createEl('button', { text: 'Modifier' });
      editBtn.addEventListener('click', () => this.plugin.editItem(item));

      const delBtn = actions.createEl('button', { text: 'Supprimer' });
      delBtn.setAttribute('style', 'color: var(--text-error);');
      delBtn.addEventListener('click', async () => {
        await this.plugin.store.remove(item.id);
        this.plugin.refreshAnnotations();
        this.display();
        new Notice('Popover supprimé.');
      });
    }
  }
};
};

/* ===== main.js ===== */
__registry["main"] = function (module, exports, require) {
/**
 * PopoverText
 * Auteur : FluXart Studio — https://www.fluxart.fr
 *
 * 1) Clic droit sur une sélection de texte
 * 2) Menu contextuel avec l'option "Créer un PopoverText"
 * 3) Ouvre un popover éditable en markdown
 * 4) Popover scalable (curseur d'échelle + poignée de redimensionnement)
 * 5) Bouton vert (encoche) pour valider, croix rouge pour annuler et fermer
 * 6) Contenus stockés dans un JSON
 * 7) Soulignement pointillé du texte concerné
 * 8) Aperçu au survol, disparition en fondu après 2 s
 * 9) Défilement du popover à la souris ou à la flèche du clavier
 */

const { Plugin, Notice, MarkdownView, TFile } = require('obsidian');

const PopoverStore = require('./storage');
const { PopoverWindow } = require('./popover');
const Annotations = require('./annotations');
const PopoverSettingTab = require('./settings');

module.exports = class PopoverTextPlugin extends Plugin {
  async onload() {
    // Aucune étape ne doit empêcher le chargement du plugin.
    // En cas d'échec, l'erreur est tracée et le plugin reste chargé.
    try {
      this.store = new PopoverStore(this);
      await this.store.load();

      this.annotations = new Annotations(this);
      this.annotations.registerHoverListeners();
      this.annotations.preview.setInverted(this.store.settings.invertedColors);

      // 1) Menu contextuel sur sélection dans l'éditeur
      this.registerEvent(
        this.app.workspace.on('editor-menu', (menu, editor, info) => {
          this.addContextMenuItem(menu, editor, info);
        })
      );

      // Palette de commandes
      this.addCommand({
        id: 'popover-text-create',
        name: 'Créer un PopoverText sur la sélection',
        editorCallback: (editor) => this.createFromSelection(editor)
      });

      this.addCommand({
        id: 'popover-text-manage',
        name: 'Gérer les PopoverTexts',
        callback: () => this.openSettingsTab()
      });

      // Onglet de réglages
      this.addSettingTab(new PopoverSettingTab(this));

      // Applique le soulignement pointillé aux notes déjà ouvertes
      this.registerEvent(this.app.workspace.on('layout-change', () => this.refreshAnnotations()));
      this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.refreshAnnotations()));
      this.registerEvent(this.app.workspace.on('editor-change', (editor, info) => this.onEditorChange(editor, info)));

      this.app.workspace.onLayoutReady(() => this.refreshAnnotations());
    } catch (err) {
      console.error('[PopoverText] Erreur pendant le chargement :', err);
      new Notice('PopoverText : ' + (err && err.message ? err.message : String(err)), 8000);
    }
  }

  onunload() {
    if (this.annotations) this.annotations.destroy();
  }

  /* ============================================================
     1 & 2 — Menu contextuel
     ============================================================ */

  /**
 * Ajoute les options PopoverText au menu contextuel de l'éditeur.
 * @param {Menu} menu
 * @param {Editor} editor
 * @param {MarkdownView|MarkdownFileInfo} info  la vue cliquée (donnée par Obsidian)
 */
  addContextMenuItem(menu, editor, info) {
    const sel = this.getSelection(editor);
    if (!sel) return; // pas de sélection → rien à faire

    // Le fichier cliqué, pas la vue active : plus fiable en cas de fenêtres multiples
    const file = this.pathOf(info) || this.currentFilePath();

    const existing = this.findItemAt(editor, sel.from, sel.to, file);

    menu.addSeparator();

    if (existing) {
      // Un popover porte déjà cette sélection : on propose de le supprimer
      menu.addItem((item) =>
        item
          .setTitle('Supprimer ce popover')
          .setIcon('trash')
          .onClick(async () => {
            await this.store.remove(existing.id);
            this.refreshAnnotations();
            new Notice('PopoverText supprimé.');
          })
      );
      menu.addItem((item) =>
        item
          .setTitle('Modifier ce popover')
          .setIcon('pencil')
          .onClick(() => this.editItem(existing))
      );
      return;
    }

    menu.addItem((item) =>
      item
        .setTitle('Créer un PopoverText')
        .setIcon('message-square-plus')
        .onClick(() => {
          this.createFromRange(editor, sel.from, sel.to, file);
        })
    );
  }

  /** Chemin du fichier fourni par l'événement editor-menu. */
  pathOf(info) {
    return info && info.file && info.file.path ? info.file.path : null;
  }

  /**
   * Retourne la sélection courante en offsets de caractères,
   * ou null si rien n'est sélectionné.
   *
   * API Editor documentée : somethingSelected(), getCursor('from'|'to'),
   * posToOffset(). Aucune méthode selRange() n'existe.
   */
  getSelection(editor) {
    try {
      if (!editor) return null;
      if (editor.somethingSelected && !editor.somethingSelected()) return null;

      const from = editor.posToOffset(editor.getCursor('from'));
      const to = editor.posToOffset(editor.getCursor('to'));
      if (!(to > from)) return null;

      return { from: from, to: to };
    } catch (e) {
      console.error('[PopoverText] getSelection :', e);
      return null;
    }
  }

  /**
 * Retrouve le popover éventuellement posé sur la sélection.
 * Quatre Essays, du plus précis au plus tolérant.
 */
  findItemAt(editor, from, to, file) {
    if (!file) return null;
    const list = this.store.byFile(file);
    if (!list.length) return null;

    // 1) positions identiques
    const exact = list.find((i) => i.from === from && i.to === to);
    if (exact) return exact;

    const text = editor.getValue().slice(from, to);

    // 2) texte identique
    const byText = list.find((i) => i.text === text);
    if (byText) return byText;

    // 3) texte identique en ignorant les espaces de bord
    const trimmed = text.trim();
    if (trimmed) {
      const byTrim = list.find((i) => (i.text || '').trim() === trimmed);
      if (byTrim) return byTrim;
    }

    // 4) la sélection recouvre un popover existant
    const overlap = list.find((i) => i.from < to && i.to > from);
    return overlap || null;
  }

  /* ============================================================
     3, 4, 5 — Création du popover
     ============================================================ */

  createFromSelection(editor) {
    const sel = this.getSelection(editor);
    if (!sel) {
      new Notice('Sélectionnez d\'abord un passage de texte.');
      return;
    }
    this.createFromRange(editor, sel.from, sel.to);
  }

  createFromRange(editor, from, to, file) {
    file = file || this.currentFilePath();
    if (!file) {
      new Notice('Aucune note ouverte.');
      return;
    }

    const text = editor.getValue().slice(from, to);
    if (!text.trim()) {
      new Notice('La sélection est vide.');
      return;
    }

    const anchor = this.rectForRange(editor, from, to);
    const noteName = this.currentNoteName();

    const win = new PopoverWindow({
      title: 'Nouveau PopoverText',
      subtitle: text.slice(0, 40) + (text.length > 40 ? '…' : ''),
      content: '',
      scale: 1,
      anchor: anchor,
      onConfirm: async (value) => {
        const item = await this.store.create({
          file: file,
          text: text,
          from: from,
          to: to,
          content: value,
          scale: win.scale
        });
        // Conserve le nom de la note dans l'entrée
        await this.store.update(item.id, { noteName: noteName });
        this.refreshAnnotations();
        new Notice('PopoverText enregistré.');
      },
      onCancel: () => {
        /* rien à enregistrer */
      }
    });
    return win;
  }

  /* ============================================================
     Édition d'un popover existant
     ============================================================ */

  async editItem(item) {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    let anchor = null;
    if (view && view.editor) {
      const editor = view.editor;
      if (item.from != null && item.to != null) anchor = this.rectForRange(editor, item.from, item.to);
    }

    const win = new PopoverWindow({
      title: 'Modifier le PopoverText',
      subtitle: item.noteName || item.file,
      content: item.content || '',
      // Reprend l'échelle déjà enregistrée
      scale: typeof item.scale === 'number' ? item.scale : 1,
      anchor: anchor,
      onConfirm: async (value) => {
        await this.store.update(item.id, { content: value, scale: win.scale });
        this.refreshAnnotations();
        new Notice('PopoverText mis à jour.');
      },
      onCancel: () => {}
    });
    return win;
  }

  /* ============================================================
     7 — Soulignage pointillé
     ============================================================ */

  refreshAnnotations() {
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      const view = leaf.view;
      if (!view || !view.editor) continue;
      const cm = view.editor.cm;
      if (!cm) continue;
      const path = view.file ? view.file.path : null;
      this.annotations.apply(cm, path ? this.store.byFile(path) : []);
    }
  }

  onEditorChange(editor) {
    clearTimeout(this._changeTimer);
    this._changeTimer = setTimeout(() => this.refreshAnnotations(), 400);
  }

  rectForRange(editor, from, to) {
    try {
      const cm = editor.cm;
      if (cm && cm.coordAtPos) {
        const a = cm.coordAtPos(from);
        const b = cm.coordAtPos(to);
        return new DOMRect(a.left, a.top, Math.max(b.left - a.left, 8), b.bottom - a.top);
      }
    } catch (e) {
      /* ignore */
    }
    return null;
  }

  /* ============================================================
     Fichier / note courante
     ============================================================ */

  currentFilePath() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    return view && view.file ? view.file.path : null;
  }

  currentNoteName() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view && view.file) return view.file.basename;
    return '';
  }

  buildNoteLink(item) {
    const vault = encodeURIComponent(this.app.vault.getName());
    const file = encodeURIComponent(item.file || '');
    return 'obsidian://open?vault=' + vault + '&file=' + file;
  }

  async openNote(item) {
    const file = this.app.vault.getAbstractFileByPath(item.file);
    if (!(file instanceof TFile)) {
      new Notice('Note introuvable : ' + item.file);
      return;
    }
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file);
  }

  /* ============================================================
   Réglage « couleurs inversées »
   ============================================================ */

async setInvertedColors(on) {
    await this.store.saveSettings({ invertedColors: !!on });
    if (this.annotations && this.annotations.preview) {
      this.annotations.preview.setInverted(!!on);
    }
  }

openSettingsTab() {
    const setting = this.app.setting;
    setting.open();
    setting.openTabById(this.manifest.id);
  }
};
};

module.exports = __req("main");
})();