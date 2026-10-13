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