/**
 * PopoverText — Onglet de réglages
 * Auteur : FluXart Studio — www.fluxart.fr
 *
 * Dropdown listant chaque popover :
 *   Date — Nom de la note — Contenu du popover — Lien direct vers la note
 */

const { PluginSettingTab, Setting, Notice, setIcon } = require('obsidian');
const PopoverStore = require('./storage');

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
    this.renderDefaults(containerEl);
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

  /* ---------- Valeurs par défaut de mise en forme ---------- */

  renderDefaults(root) {
    root.createEl('h3', { text: 'Taille et interligne par défaut' });

    const box = root.createDiv({ cls: 'pt-defaults' });
    const st = this.plugin.store.settings;

    this.addStepper(box, {
      name: 'Taille',
      desc: 'Corps du texte, en pixels, appliqué à tout nouveau popover. Se règle aussi popover par popover avec le curseur « Taille » en bas du popover.',
      limits: PopoverStore.FORMAT_LIMITS.fontSize,
      clamp: PopoverStore.clampFontSize,
      value: st.defaultFontSize,
      unit: 'px',
      onChange: async (v) => {
        await this.plugin.store.saveSettings({ defaultFontSize: v });
      }
    });

    this.addStepper(box, {
      name: 'Interligne',
      desc: "Écart entre les lignes, multiple de la taille. Se règle aussi popover par popover avec le curseur « Interligne » en bas du popover.",
      limits: PopoverStore.FORMAT_LIMITS.lineHeight,
      clamp: PopoverStore.clampLineHeight,
      value: st.defaultLineHeight,
      unit: '',
      onChange: async (v) => {
        await this.plugin.store.saveSettings({ defaultLineHeight: v });
      }
    });
  }

  /**
   * Réglage numérique à pas : bouton « − », champ, bouton « + ».
   * Obsidian ne fournit pas ce composant, on le construit à la main dans
   * la zone de contrôle d'un Setting classique (même gabarit que les autres).
   *
   * @param {HTMLElement} root
   * @param {Object} opts
   * @param {string} opts.name
   * @param {string} opts.desc
   * @param {{min:number,max:number,step:number}} opts.limits
   * @param {(v:number)=>number} opts.clamp   borne la valeur saisie
   * @param {number} opts.value               valeur affichée au départ
   * @param {string} opts.unit                unité affichée après le champ
   * @param {(v:number)=>any} opts.onChange
   */
  addStepper(root, opts) {
    const setting = new Setting(root).setName(opts.name).setDesc(opts.desc);
    const wrap = setting.controlEl.createDiv({ cls: 'pt-stepper' });

    const stepBtn = (icon, label) => {
      const b = wrap.createEl('button', {
        cls: 'pt-stepper-btn',
        attr: { type: 'button', 'aria-label': label + ' ' + opts.name }
      });
      setIcon(b, icon);
      return b;
    };

    const minus = stepBtn('minus', 'Diminuer');

    const input = wrap.createEl('input', {
      cls: 'pt-stepper-input',
      attr: {
        type: 'number',
        min: String(opts.limits.min),
        max: String(opts.limits.max),
        step: String(opts.limits.step),
        inputmode: 'decimal'
      }
    });
    input.value = String(opts.value);

    const plus = stepBtn('plus', 'Augmenter');

    if (opts.unit) wrap.createSpan({ cls: 'pt-stepper-unit', text: opts.unit });

    const bump = async (delta) => {
      const v = opts.clamp(parseFloat(input.value) + delta);
      input.value = String(v);
      await opts.onChange(v);
    };

    minus.addEventListener('click', () => bump(-opts.limits.step));
    plus.addEventListener('click', () => bump(opts.limits.step));
    input.addEventListener('change', () => bump(0));

    // Les raccourcis Obsidian ne doivent pas intercepter la saisie
    input.addEventListener('keydown', (ev) => ev.stopPropagation());

    return setting;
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
    ul.createEl('li', { text: 'Le popover est éditable en markdown et se redimensionne (poignée bas-droite).' });
    ul.createEl('li', { text: 'En pied de fenêtre, les curseurs « Taille » et « Interligne » règlent la mise en forme du popover.' });
    ul.createEl('li', { text: 'Bouton vert (encoche) = valider · Croix rouge = annuler et fermer.' });
    ul.createEl('li', { text: 'Le texte de la note reste visible et reste dans la note ; seul le soulignement pointillé est ajouté.' });
    ul.createEl('li', { text: 'Survolez un texte pointillé pour afficher son popover ; il disparaît en fondu après 2 s.' });
    ul.createEl('li', { text: "Cliquer dans l'aperçu pour l'éditer fait apparaître en bas les curseurs « Taille » et « Interligne »." });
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