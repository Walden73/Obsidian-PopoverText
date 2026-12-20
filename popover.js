/**
 * PopoverText — Fenêtres flottantes
 * Auteur : FluXart Studio — www.fluxart.fr
 *
 * PopoverWindow : fenêtre d'édition (markdown) déplaçable, redimensionnable,
 *                 avec barre « Taille + Interligne » et bouton vert / croix rouge.
 * PopoverPreview : aperçu read-only affiché au survol d'un texte annoté,
 *                 avec disparition en fade-out après 2 s d'inactivité.
 *                 Au clic, il passe en édition et la barre
 *                 « Taille + Interligne » apparaît en bas.
 */

const { setIcon, Menu } = require('obsidian');
const PopoverStore = require('./storage');

const FADE_DELAY = 2000; // ms avant le fade-out de l'aperçu

const FMT = PopoverStore.FORMAT_LIMITS;

/**
 * Copier / couper / coller dans un champ de saisie (input ou textarea).
 * Le collage natif n'aboutit pas dans les fenêtres du plugin : on lit
 * nous-mêmes le presse-papiers, au clavier (Cmd/Ctrl+V) comme au clic droit.
 */
function enableClipboard(field) {
  let manualPaste = 0;

  /* --- Historique annuler / rétablir ---
   * Tenu à la main : les insertions faites par le code (collage, coupe)
   * n'entrent pas dans l'historique natif du champ. La frappe continue
   * est regroupée en une seule étape. */
  const snap = () => ({ value: field.value, start: field.selectionStart, end: field.selectionEnd });
  const history = [snap()];
  let index = 0;
  let lastTyping = 0;
  let breakNext = false; // la prochaine modification ouvre une nouvelle étape

  field.addEventListener('input', () => {
    const now = Date.now();
    const typing = !breakNext && now - lastTyping < 1000 && index > 0;
    history.length = index + 1; // une saisie efface ce qui pouvait être rétabli
    if (typing) history[index] = snap();
    else {
      history.push(snap());
      index++;
    }
    lastTyping = breakNext ? 0 : now;
    breakNext = false;
  });

  const restore = (step) => {
    const target = index + step;
    if (target < 0 || target >= history.length) return;
    index = target;
    const s = history[index];
    field.value = s.value;
    field.setSelectionRange(s.start, s.end);
    lastTyping = 0;
  };
  const undo = () => restore(-1);
  const redo = () => restore(1);

  const insert = (text) => {
    if (!text) return;
    field.focus();
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    field.setRangeText(text, start, end, 'end');
    breakNext = true;
    lastTyping = 0;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const paste = async () => {
    try {
      insert(await navigator.clipboard.readText());
    } catch (e) {
      /* presse-papiers illisible : rien à coller */
    }
  };

  const copy = async (cut) => {
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const text = field.value.slice(start, end);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      return;
    }
    if (cut) {
      field.focus();
      field.setRangeText('', start, end, 'end');
      breakNext = true;
      lastTyping = 0;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  field.addEventListener('keydown', (ev) => {
    if (!(ev.metaKey || ev.ctrlKey) || ev.altKey) return;
    const key = ev.key.toLowerCase();
    if (key === 'v' && !ev.shiftKey) {
      ev.preventDefault();
      manualPaste = Date.now();
      paste();
    } else if (key === 'z') {
      // Cmd+Z annule, Cmd+Maj+Z rétablit
      ev.preventDefault();
      if (ev.shiftKey) redo();
      else undo();
    } else if (key === 'y' && !ev.shiftKey) {
      ev.preventDefault();
      redo();
    }
  });

  // Si le collage natif se déclenche malgré tout, on évite le double collage
  field.addEventListener('paste', (ev) => {
    ev.stopPropagation();
    if (Date.now() - manualPaste < 500) ev.preventDefault();
  });
  for (const evt of ['copy', 'cut']) {
    field.addEventListener(evt, (ev) => ev.stopPropagation());
  }

  field.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const hasSel = field.selectionStart !== field.selectionEnd;
    const menu = new Menu();
    menu.addItem((i) => i.setTitle('Annuler').setIcon('undo-2').setDisabled(index === 0).onClick(undo));
    menu.addItem((i) => i.setTitle('Rétablir').setIcon('redo-2').setDisabled(index >= history.length - 1).onClick(redo));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle('Couper').setIcon('scissors').setDisabled(!hasSel).onClick(() => copy(true)));
    menu.addItem((i) => i.setTitle('Copier').setIcon('copy').setDisabled(!hasSel).onClick(() => copy(false)));
    menu.addItem((i) => i.setTitle('Coller').setIcon('clipboard-paste').onClick(paste));
    menu.showAtMouseEvent(ev);
  });
}

function fontSizeLabel(v) {
  return Math.round(v) + ' px';
}

function lineHeightLabel(v) {
  return (Math.round(v * 10) / 10).toFixed(1);
}

/**
 * Construit un couple « étiquette + curseur + valeur ».
 * @returns {{set:(v:number)=>void}} met le curseur à jour sans relancer onInput
 */
function addRangeRow(parent, label, limits, value, toLabel, onInput) {
  const group = parent.createDiv({ cls: 'pt-format-group' });
  group.createSpan({ cls: 'pt-fmt-label', text: label });

  const range = group.createEl('input', {
    type: 'range',
    attr: { min: String(limits.min), max: String(limits.max), step: String(limits.step) }
  });
  range.value = String(value);

  const valueEl = group.createSpan({ cls: 'pt-fmt-value', text: toLabel(value) });

  range.addEventListener('input', () => {
    const v = parseFloat(range.value);
    valueEl.setText(toLabel(v));
    onInput(v);
  });

  return {
    set(v) {
      range.value = String(v);
      valueEl.setText(toLabel(v));
    }
  };
}

/**
 * Barre de mise en forme « Taille + Interligne ».
 * @param {HTMLElement} parent
 * @param {{fontSize:number,lineHeight:number}} style  valeurs affichées au départ
 * @param {(key:'fontSize'|'lineHeight', v:number)=>void} onChange
 * @returns {{update:(style:Object)=>void}}
 */
function makeFormatBar(parent, style, onChange) {
  const size = addRangeRow(
    parent, 'Taille', FMT.fontSize, style.fontSize, fontSizeLabel,
    (v) => onChange('fontSize', v)
  );
  const lh = addRangeRow(
    parent, 'Interligne', FMT.lineHeight, style.lineHeight, lineHeightLabel,
    (v) => onChange('lineHeight', v)
  );

  return {
    update(s) {
      size.set(PopoverStore.clampFontSize(s.fontSize));
      lh.set(PopoverStore.clampLineHeight(s.lineHeight));
    }
  };
}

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
   * @param {string} opts.content      contenu markdown initial
   * @param {number} opts.fontSize     taille du texte en px (8 – 50)
   * @param {number} opts.lineHeight   interligne, multiple de la taille (0.5 – 3)
   * @param {DOMRect} opts.anchor      rectangle d'ancrage
   * @param {string} [opts.entry]      texte annoté dans la note : affiche le
   *                                   champ « Entrée » (fenêtre « Modifier »)
   * @param {(value:string, entry?:string)=>void} opts.onConfirm
   * @param {()=>void} opts.onCancel
   */
  constructor(opts) {
    this.opts = opts;
    this.fontSize = PopoverStore.clampFontSize(opts.fontSize);
    this.lineHeight = PopoverStore.clampLineHeight(opts.lineHeight);
    this.formatBar = null;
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
    el.style.height = typeof o.entry === 'string' ? '340px' : '300px';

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

    /* --- Entrée : le texte annoté, répercuté dans la note --- */
    this.entryInput = null;
    if (typeof o.entry === 'string') {
      const row = body.createDiv({ cls: 'pt-entry-row' });
      row.createSpan({ cls: 'pt-fmt-label', text: 'Entrée' });
      this.entryInput = row.createEl('input', {
        cls: 'pt-entry-input',
        type: 'text',
        attr: { spellcheck: 'false' }
      });
      this.entryInput.value = o.entry;
      this.entryInput.addEventListener('keydown', (ev) => {
        ev.stopPropagation(); // évite les raccourcis Obsidian
      });
      enableClipboard(this.entryInput);
    }

    this.textarea = body.createEl('textarea', {
      cls: 'pt-textarea',
      attr: { spellcheck: 'false', placeholder: 'Écrivez votre texte markdown…' }
    });
    this.textarea.value = o.content || '';
    this.applyStyle();
    // Défilement souris + flèches clavier : le textarea gère nativement,
    // on garantit juste un focus au clavier.
    this.textarea.addEventListener('keydown', (ev) => {
      ev.stopPropagation(); // évite les raccourcis Obsidian
    });
    enableClipboard(this.textarea);

    /* --- Pied : taille + interligne, puis boutons --- */
    const footer = el.createDiv({ cls: 'pt-window-footer' });

    this.formatBar = makeFormatBar(footer, { fontSize: this.fontSize, lineHeight: this.lineHeight }, (key, v) => {
      if (key === 'fontSize') this.setFontSize(v);
      else this.setLineHeight(v);
    });

    const btnRow = footer.createDiv({ cls: 'pt-btn-row' });

    const okBtn = btnRow.createEl('button', {
      cls: 'pt-btn pt-btn-ok',
      attr: { type: 'button', title: 'Valider', 'aria-label': 'Valider' }
    });
    setIcon(okBtn, 'check');
    okBtn.addEventListener('click', () => {
      const value = this.textarea.value;
      const entry = this.entryInput ? this.entryInput.value : undefined;
      this.close();
      o.onConfirm(value, entry);
    });

    const cancelBtn = btnRow.createEl('button', {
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

  /** Applique la taille et l'interligne courants à la zone de saisie. */
  applyStyle() {
    if (!this.textarea) return;
    this.textarea.style.fontSize = this.fontSize + 'px';
    this.textarea.style.lineHeight = String(this.lineHeight);
  }

  setFontSize(v) {
    this.fontSize = PopoverStore.clampFontSize(v);
    this.applyStyle();
  }

  setLineHeight(v) {
    this.lineHeight = PopoverStore.clampLineHeight(v);
    this.applyStyle();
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
   * @param {()=>Object} opts.getSettings
   *        réglages du plugin (valeurs par défaut de la mise en forme)
   * @param {(id:string, content:string, style:{fontSize:number,lineHeight:number})=>any} opts.onSave
   *        appelé quand l'édition en ligne est validée
   */
  constructor(opts) {
    opts = opts || {};
    this.onSave = opts.onSave || null;
    this.getSettings = opts.getSettings || (() => PopoverStore.defaultSettings());

    this.current = null; // { id, item, anchorEl, body }
    this.timer = null;
    this.el = null;
    this.inverted = false;

    this.editing = false;   // édition en cours
    this._handlers = null;  // écouteurs posés pendant l'édition
    this.originalContent = null;

    // Mise en forme affichée : { fontSize, lineHeight }
    this.style = PopoverStore.resolveStyle(this.getSettings(), null);
    this.originalStyle = null;
    this.footer = null;     // barre Taille + Interligne, posée à l'édition
    this.formatBar = null;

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

    // Empêche la propagation pour ne pas déclencher les raccourcis Obsidian
    body.addEventListener('keydown', (ev) => ev.stopPropagation());
    for (const evt of ['copy', 'cut']) {
      body.addEventListener(evt, (ev) => ev.stopPropagation());
    }

    document.body.appendChild(el);

    this.el = el;
    this.current = { id: item.id, item: item, anchorEl: anchorEl, body: body };

    // Même mise en forme que celle choisie à la création
    this.style = this.styleOf(item);
    this.applyStyle();

    positionNear(el, anchorEl.getBoundingClientRect());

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

    // Valeurs d'origine, pour pouvoir annuler
    this.originalContent = this.current.item.content || '';
    this.style = this.styleOf(this.current.item);
    this.originalStyle = Object.assign({}, this.style);

    // La barre « Taille + Interligne » n'apparaît qu'en édition
    this.buildFooter();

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

    // Perdre le focus valide l'édition, sauf si le focus part dans la barre
    // de curseurs : sans cette précaution, attraper un curseur validerait
    // la saisie et retirerait la barre en plein geste.
    const onBlur = () => {
      if (!this.editing) return;
      setTimeout(() => {
        if (!this.editing) return;
        if (this.footer && this.footer.contains(document.activeElement)) return;
        this.commit();
      }, 0);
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
    const style = Object.assign({}, this.style);

    this.stopEdit();

    // L'affichage reflète immédiatement la saisie et la mise en forme
    if (this.current && this.current.body) this.current.body.textContent = value;
    if (this.current && this.current.item) {
      this.current.item.content = value;
      this.current.item.fontSize = style.fontSize;
      this.current.item.lineHeight = style.lineHeight;
    }
    this.style = style;
    this.applyStyle();

    if (id && this.onSave) this.onSave(id, value, style);
  }

  /** Abandonne l'édition sans enregistrer. */
  cancel() {
    if (!this.editing) return;
    const value = this.originalContent;
    const style = Object.assign({}, this.originalStyle);
    this.stopEdit();
    if (this.current && this.current.body) this.current.body.textContent = value;
    this.style = style;
    this.applyStyle();
    this.scheduleHide();
  }

  /** Quitte le mode édition et restaure l'affichage en lecture. */
  stopEdit() {
    if (!this.editing) return;
    // Les drapeaux tombent d'abord : le blur déclenché par le retrait de
    // l'attribut contenteditable ne doit pas relancer une validation.
    this.editing = false;

    this.removeFooter();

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
    this.originalStyle = null;
  }

  /** Met à jour le texte affiché après une sauvegarde externe. */
  setContent(id, content) {
    if (!this.current || this.current.id !== id) return;
    this.current.item.content = content;
    if (this.current.body) this.current.body.textContent = content;
  }

  /* ---------- Mise en forme (taille + interligne) ---------- */

  /** Taille et interligne effectifs d'un popover. */
  styleOf(item) {
    return PopoverStore.resolveStyle(this.getSettings(), item);
  }

  /** Applique taille et interligne au bloc de texte affiché. */
  applyStyle() {
    const body = this.current && this.current.body;
    if (!body || !this.style) return;
    body.style.fontSize = this.style.fontSize + 'px';
    body.style.lineHeight = String(this.style.lineHeight);
  }

  setFontSize(v) {
    this.style = Object.assign({}, this.style, { fontSize: PopoverStore.clampFontSize(v) });
    this.applyStyle();
  }

  setLineHeight(v) {
    this.style = Object.assign({}, this.style, { lineHeight: PopoverStore.clampLineHeight(v) });
    this.applyStyle();
  }

  /** Ajoute la barre « Taille + Interligne » en bas de l'aperçu. */
  buildFooter() {
    if (this.footer || !this.el) return;
    const footer = this.el.createDiv({ cls: 'pt-preview-footer' });
    this.formatBar = makeFormatBar(footer, this.style, (key, v) => {
      if (key === 'fontSize') this.setFontSize(v);
      else this.setLineHeight(v);
    });
    this.footer = footer;
  }

  removeFooter() {
    if (this.footer && this.footer.parentNode) this.footer.parentNode.removeChild(this.footer);
    this.footer = null;
    this.formatBar = null;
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