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