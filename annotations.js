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
    // On interroge l'état lui-même, pas seulement la liste des vues : quand
    // Obsidian recharge une note dans le même onglet, il remplace l'état de
    // l'éditeur et le champ disparaît, alors que la vue reste la même.
    if (view.state.field(annotationField, false) !== undefined) return;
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
   * @returns {Array} popovers dont la position a bougé : [{ id, from, to }]
   */
  apply(view, items) {
    if (!CM_AVAILABLE) return [];
    if (!view || !view.state) return [];
    this.ensureField(view);

    const builder = new RangeSetBuilder();
    const doc = view.state.doc;
    const live = this.livePositions(view);
    const moved = [];
    // Le tri se fait sur les positions RÉSOLUES : quand le texte a bougé,
    // l'ordre des positions enregistrées ne correspond plus, et le builder
    // lève une exception sur une plage non triée (plus aucun soulignage).
    const list = [];
    for (const item of items || []) {
      const pos = live.get(item.id);
      let { from, to } = this.resolveRange(doc, item, pos);
      let text = item.text;
      // Le mot a été retouché dans la note ouverte (gras retiré, faute
      // corrigée…) : le soulignage l'a suivi, on adopte sa nouvelle forme.
      if (from === null && pos && pos.from < pos.to && pos.to <= doc.length) {
        from = pos.from;
        to = pos.to;
        text = doc.sliceString(from, to);
      }
      if (from === null || from >= to) continue;
      if (to > doc.length) continue;
      list.push({ item, from, to });
      if (from !== item.from || to !== item.to || text !== item.text) {
        moved.push({ id: item.id, from, to, text });
      }
    }
    list.sort((a, b) => a.from - b.from || a.to - b.to);

    for (const { item, from, to } of list) {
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
    return moved;
  }

  /**
   * Positions actuelles des soulignages affichés, par id de popover.
   * L'éditeur les fait suivre à chaque frappe : c'est la source la plus
   * fiable tant que la note reste ouverte.
   */
  livePositions(view) {
    const out = new Map();
    try {
      const deco = view.state.field(annotationField, false);
      if (!deco || !deco.between) return out;
      deco.between(0, view.state.doc.length, (from, to, value) => {
        const attrs = value && value.spec && value.spec.attributes;
        const id = attrs && attrs['data-pt-id'];
        if (id) out.set(id, { from, to });
      });
    } catch (e) {
      /* champ absent : aucune position vivante */
    }
    return out;
  }

  /**
   * Résout la plage du texte annoté, dans cet ordre :
   * 1. la position vivante du soulignage, si le texte y est toujours ;
   * 2. la position enregistrée, si le texte y est toujours ;
   * 3. l'occurrence du texte la plus proche de la position enregistrée
   *    (la note a été modifiée alors qu'elle n'était pas ouverte).
   */
  resolveRange(doc, item, live) {
    const text = item.text || '';
    if (!text) return { from: null, to: null };

    const len = doc.length;
    const matches = (from, to) =>
      from >= 0 && to <= len && to > from && doc.sliceString(from, to) === text;

    if (live && matches(live.from, live.to)) return { from: live.from, to: live.to };

    const from = item.from ?? 0;
    const to = item.to ?? 0;
    if (matches(from, to)) return { from: from, to: to };

    const full = doc.toString();
    let best = -1;
    for (let i = full.indexOf(text); i !== -1; i = full.indexOf(text, i + 1)) {
      if (best === -1 || Math.abs(i - from) < Math.abs(best - from)) best = i;
    }
    if (best !== -1) return { from: best, to: best + text.length };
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
    // Efface les soulignages : sinon ils restent affichés après la
    // désactivation du plugin, et plus rien ne peut les retirer.
    if (CM_AVAILABLE) {
      for (const view of this.fields) {
        try {
          view.dispatch({ effects: setAnnotations.of(Decoration.none) });
        } catch (e) {
          /* vue fermée : ignorée */
        }
      }
    }
    this.fields.clear();
  }
};