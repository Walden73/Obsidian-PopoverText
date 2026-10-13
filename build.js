/**
 * PopoverText — Build : fusionne tous les modules en UN seul main.js
 * Auteur : FluXart Studio — www.fluxart.fr
 *
 * Usage : node build.js
 *
 * Produit dist/main.js autonome : Obsidian n'a plus qu'un fichier
 * JS à charger, donc plus aucun "Cannot find module './x'".
 */

const fs = require('fs');
const path = require('path');

const SRC = __dirname;
const DIST = path.join(SRC, 'dist');

/* Modules à fusionner. require('./x') doit résoudre vers ces noms. */
const MODULES = ['storage', 'popover', 'annotations', 'settings'];

function banner() {
  const m = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
  return (
    '/*\n' +
    ' * ' + m.name + ' v' + m.version + ' — build autonome\n' +
    ' * ' + m.author + ' — ' + m.authorUrl + '\n' +
    ' *\n' +
    ' * Généré par build.js. Ne pas modifier à la main :\n' +
    ' * toute modification sera écrasée.\n' +
    ' * Source : ' + path.basename(SRC) + '/ (main.js, storage.js, popover.js, annotations.js, settings.js)\n' +
    ' */\n'
  );
}

function readModule(name) {
  const p = path.join(SRC, name + '.js');
  if (!fs.existsSync(p)) throw new Error('Fichier source manquant : ' + name + '.js');
  return fs.readFileSync(p, 'utf8');
}

function build() {
  const parts = [];

  parts.push(banner());
  parts.push('(function () {');
  parts.push('"use strict";');

  // require natif capturé AVANT de le masquer
  parts.push('var __nativeRequire = require;');
  parts.push('var __registry = {};');
  parts.push('var __cache = {};');
  parts.push('function __makeId(request) {');
  parts.push('  var n = request.replace(/^\\.\\//, "").replace(/\\.js$/, "");');
  parts.push('  return __registry[n] ? n : null;');
  parts.push('}');
  parts.push('function __req(request) {');
  // Les modules internes sont prioritaires ; 'obsidian' et '@codemirror/*'
  // ne sont pas dans le registre et basculent donc sur le require natif.
  parts.push('  var id = __makeId(request);');
  parts.push('  if (id) {');
  parts.push('    if (__cache[id]) return __cache[id].exports;');
  parts.push('    var mod = { exports: {} };');
  parts.push('    __cache[id] = mod;');
  parts.push('    __registry[id](mod, mod.exports, __req);');
  parts.push('    return mod.exports;');
  parts.push('  }');
  parts.push('  return __nativeRequire(request);');
  parts.push('}');

  for (const name of MODULES) {
    parts.push('');
    parts.push('/* ===== ' + name + '.js ===== */');
    parts.push('__registry[' + JSON.stringify(name) + '] = function (module, exports, require) {');
    parts.push(readModule(name));
    parts.push('};');
  }

  // main.js est le point d'entrée.
  // Il est encapsulé dans une fonction recevant NOTRE require,
  // sinon ses require('./x') partiraient vers le vrai système de modules.
  // ATTENTION : il doit être ENREGISTRÉ avant d'être appelé.
  parts.push('');
  parts.push('/* ===== main.js ===== */');
  parts.push('__registry["main"] = function (module, exports, require) {');
  parts.push(readModule('main'));
  parts.push('};');
  parts.push('');
  parts.push('module.exports = __req("main");');
  parts.push('})();');

  const code = parts.join('\n');

  if (!fs.existsSync(DIST)) fs.mkdirSync(DIST);
  fs.writeFileSync(path.join(DIST, 'main.js'), code, 'utf8');

  // Copie des fichiers d'accompagnement
  for (const f of ['manifest.json', 'styles.css', 'versions.json']) {
    const src = path.join(SRC, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(DIST, f));
  }

  const size = (Buffer.byteLength(code) / 1024).toFixed(1);
  console.log('Build OK → dist/main.js (' + size + ' Ko, autonome)');
  console.log('');
  // Dossier d'installation réel (vault Tekos, nommage personnel conservé)
  const DEST = '/Users/walden/Mon Drive/Kikar/Tekos/.obsidian/plugins/popoverText';
  console.log('Installation :');
  for (const f of ['main.js', 'manifest.json', 'styles.css']) {
    const p = path.join(DIST, f);
    const st = fs.existsSync(p) ? (fs.statSync(p).size / 1024).toFixed(1) + ' Ko' : 'ABSENT';
    console.log('  - ' + f + '  (' + st + ')');
  }
  console.log('');
  console.log('Copier dans : ' + DEST);
  console.log('  cp dist/main.js dist/manifest.json dist/styles.css \\');
  console.log('     "' + DEST + '/"');
}

try {
  build();
} catch (e) {
  console.error('ECHEC DU BUILD :', e.message);
  process.exit(1);
}