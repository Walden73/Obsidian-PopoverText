/**
 * PopoverText
 * Auteur : FluXart Studio — https://www.fluxart.fr
 *
 * 1) Clic droit sur une sélection de texte
 * 2) Menu contextuel avec l'option "Créer un PopoverText"
 * 3) Ouvre un popover éditable en markdown
 * 4) Popover redimensionnable (poignée + curseurs Taille / Interligne)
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
    clearTimeout(this._changeTimer);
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
 * Quatre essais, du plus précis au plus tolérant.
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
    const def = this.styleOf(null);

    const win = new PopoverWindow({
      title: 'Nouveau PopoverText',
      subtitle: text.slice(0, 40) + (text.length > 40 ? '…' : ''),
      content: '',
      fontSize: def.fontSize,
      lineHeight: def.lineHeight,
      anchor: anchor,
      onConfirm: async (value) => {
        const item = await this.store.create({
          file: file,
          text: text,
          from: from,
          to: to,
          content: value,
          fontSize: win.fontSize,
          lineHeight: win.lineHeight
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

    const st = this.styleOf(item);

    const win = new PopoverWindow({
      title: 'Modifier le PopoverText',
      subtitle: item.noteName || item.file,
      content: item.content || '',
      // Reprend la mise en forme déjà enregistrée
      fontSize: st.fontSize,
      lineHeight: st.lineHeight,
      anchor: anchor,
      entry: item.text || '',
      onConfirm: async (value, entry) => {
        await this.store.update(item.id, {
          content: value,
          fontSize: win.fontSize,
          lineHeight: win.lineHeight
        });
        if (typeof entry === 'string' && entry && entry !== item.text) {
          const ok = await this.renameEntry(this.store.get(item.id), entry);
          if (!ok) new Notice('PopoverText : texte introuvable dans la note, entrée non modifiée.', 6000);
        }
        this.refreshAnnotations();
        new Notice('PopoverText mis à jour.');
      },
      onCancel: () => {}
    });
    return win;
  }

  /**
   * Remplace le texte annoté dans la note et met le popover à jour.
   * Note ouverte : modification dans l'éditeur (annulable par Cmd+Z).
   * Note fermée : modification directe du fichier.
   * @returns {Promise<boolean>} false si le texte n'a pas été retrouvé
   */
  async renameEntry(item, entry) {
    if (!item) return false;

    const leaf = this.app.workspace.getLeavesOfType('markdown').find((l) =>
      l.view && l.view.file && l.view.file.path === item.file && l.view.editor && l.view.editor.cm
    );
    if (leaf) {
      const cm = leaf.view.editor.cm;
      const live = this.annotations.livePositions(cm).get(item.id);
      const r = this.annotations.resolveRange(cm.state.doc, item, live);
      if (r.from === null) return false;
      await this.store.update(item.id, { text: entry, from: r.from, to: r.from + entry.length });
      cm.dispatch({ changes: { from: r.from, to: r.to, insert: entry } });
      return true;
    }

    const file = this.app.vault.getAbstractFileByPath(item.file);
    if (!(file instanceof TFile)) return false;
    const data = await this.app.vault.read(file);
    const doc = { length: data.length, sliceString: (a, b) => data.slice(a, b), toString: () => data };
    const r = this.annotations.resolveRange(doc, item);
    if (r.from === null) return false;
    await this.app.vault.modify(file, data.slice(0, r.from) + entry + data.slice(r.to));
    await this.store.update(item.id, { text: entry, from: r.from, to: r.from + entry.length });
    return true;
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
      const moved = this.annotations.apply(cm, path ? this.store.byFile(path) : []);
      // Mémorise les nouvelles positions (sans relancer de rafraîchissement)
      if (moved && moved.length) this.store.updatePositions(moved);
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

  /**
   * Taille et interligne effectifs d'un popover : les siens s'il en a,
   * sinon les valeurs par défaut des réglages (utiles à la création).
   * @param {Object|null} item
   */
  styleOf(item) {
    return PopoverStore.resolveStyle(this.store.settings, item);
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