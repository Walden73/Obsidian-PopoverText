/**
 * PopoverText — Stockage JSON
 * Auteur : FluXart Studio — www.fluxart.fr
 *
 * Toutes les annotations sont persistées dans un unique fichier JSON
 * (data.json dans le dossier du plugin) via l'API loadData/saveData
 * d'Obsidian.
 */

const FILE_NAME = 'popovers.json';
const DATA_VERSION = 3;

/* Mise en forme : taille en pixels, interligne en multiple de la taille. */
const DEFAULT_FONT_SIZE = 13;
const DEFAULT_LINE_HEIGHT = 1.5;

const FONT_SIZE_MIN = 8;
const FONT_SIZE_MAX = 50;
const LINE_HEIGHT_MIN = 0.5;
const LINE_HEIGHT_MAX = 3;

/* Bornes + pas des curseurs et des steppers (partagées avec l'interface). */
const FORMAT_LIMITS = {
  fontSize: { min: FONT_SIZE_MIN, max: FONT_SIZE_MAX, step: 1 },
  lineHeight: { min: LINE_HEIGHT_MIN, max: LINE_HEIGHT_MAX, step: 0.1 }
};

function defaultSettings() {
  return {
    invertedColors: false,
    defaultFontSize: DEFAULT_FONT_SIZE,
    defaultLineHeight: DEFAULT_LINE_HEIGHT
  };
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

/** Borne l'échelle et renvoie une valeur exploitable.
 *  N'est plus qu'une valeur héritée : les popovers enregistrés avant
 *  l'apparition de « Taille / Interligne » la portent encore. */
function clampScale(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  if (!isFinite(n)) return 1;
  return Math.max(SCALE_MIN, Math.min(SCALE_MAX, n));
}

/** Nombre exploitable, ou valeur de repli. */
function num(v, fallback) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return isFinite(n) ? n : fallback;
}

function clampFontSize(v) {
  return Math.round(Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, num(v, DEFAULT_FONT_SIZE))));
}

function clampLineHeight(v) {
  return Math.round(Math.max(LINE_HEIGHT_MIN, Math.min(LINE_HEIGHT_MAX, num(v, DEFAULT_LINE_HEIGHT))) * 10) / 10;
}

/** Applique les bornes de mise en forme à un patch de mise à jour. */
function clampStylePatch(patch) {
  if (!patch || typeof patch !== 'object') return patch;
  let out = patch;
  if (typeof out.fontSize !== 'undefined') {
    out = Object.assign({}, out, { fontSize: clampFontSize(out.fontSize) });
  }
  if (typeof out.lineHeight !== 'undefined') {
    out = Object.assign({}, out, { lineHeight: clampLineHeight(out.lineHeight) });
  }
  if (typeof out.scale !== 'undefined') {
    out = Object.assign({}, out, { scale: clampScale(out.scale) });
  }
  return out;
}

/**
 * Mise en forme effective d'un popover.
 * Ses propres valeurs si elles existent, sinon les réglages par défaut.
 * Les très anciens popovers ne connaissent que « l'échelle » : elle est
 * alors reportée sur la taille, pour qu'ils ne changent pas d'aspect.
 */
function resolveStyle(settings, item) {
  const def = settings || {};
  const baseSize = num(def.defaultFontSize, DEFAULT_FONT_SIZE);
  const baseLh = num(def.defaultLineHeight, DEFAULT_LINE_HEIGHT);

  const ownSize = item && typeof item.fontSize === 'number' ? item.fontSize : null;
  const ownLh = item && typeof item.lineHeight === 'number' ? item.lineHeight : null;

  return {
    fontSize: clampFontSize(ownSize !== null ? ownSize : baseSize * clampScale(item ? item.scale : 1)),
    lineHeight: clampLineHeight(ownLh !== null ? ownLh : baseLh)
  };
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
      // Réglages bornés (le JSON peut avoir été édité à la main)
      this.data.settings.defaultFontSize = clampFontSize(this.data.settings.defaultFontSize);
      this.data.settings.defaultLineHeight = clampLineHeight(this.data.settings.defaultLineHeight);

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
  async create({ file, text, from, to, content = '', scale = 1, fontSize, lineHeight }) {
    const item = {
      id: 'pt-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      date: new Date().toISOString(),
      file: file,
      text: text,
      from: from,
      to: to,
      content: content,
      scale: clampScale(scale),
      fontSize: clampFontSize(fontSize),
      lineHeight: clampLineHeight(lineHeight)
    };
    this.data.items.push(item);
    await this.save();
    return item;
  }

  /** Met à jour un champ (contenu markdown, texte, positions, mise en forme...). */
  async update(id, patch) {
    const item = this.get(id);
    if (!item) return null;
    Object.assign(item, clampStylePatch(patch), { modified: new Date().toISOString() });
    await this.save();
    return item;
  }

  /** Mémorise les positions (et le mot retouché) recalés dans la note,
   *  sans toucher à « modified ». */
  async updatePositions(list) {
    let changed = false;
    for (const { id, from, to, text } of list) {
      const item = this.get(id);
      if (!item) continue;
      const newText = typeof text === 'string' ? text : item.text;
      if (item.from === from && item.to === to && item.text === newText) continue;
      item.from = from;
      item.to = to;
      item.text = newText;
      changed = true;
    }
    if (changed) await this.save();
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

/* Bornes et utilitaires partagés avec l'interface (curseurs, steppers). */
module.exports.defaultSettings = defaultSettings;
module.exports.FORMAT_LIMITS = FORMAT_LIMITS;
module.exports.clampScale = clampScale;
module.exports.clampFontSize = clampFontSize;
module.exports.clampLineHeight = clampLineHeight;
module.exports.resolveStyle = resolveStyle;