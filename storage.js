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