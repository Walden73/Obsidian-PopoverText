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
      // Réglages du plugin : valeurs par défaut de la mise en forme
      getSettings: () => this.plugin.store.settings,

      // Édition en ligne : le contenu et la mise en forme sont écrits dans le JSON
      onSave: async (id, content, style) => {
        const item = await this.plugin.store.update(
          id,
          Object.assign({ content: content }, style || {})
        );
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