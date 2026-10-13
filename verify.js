/**
 * PopoverText — Vérification avant installation
 * Auteur : FluXart Studio — www.fluxart.fr
 *
 * Usage : node verify.js "<chemin/vers/.obsidian/plugins/popover-text>"
 * Sans argument, vérifie seulement ce dossier.
 */

const fs = require('fs');
const path = require('path');

const target = process.argv[2] || __dirname;
const folder = path.basename(path.resolve(target).replace(/[/\\]+$/, ''));
const manifestPath = path.join(target, 'manifest.json');

let errors = 0;
let warns = 0;

const err = (m) => { console.log('  ✗ ' + m); errors++; };
const warn = (m) => { console.log('  ! ' + m); warns++; };
const ok = (m) => console.log('  ✓ ' + m);

console.log('\nVérification du dossier : ' + folder + '\n');

/* ---------- 1. fichiers présents ---------- */
console.log('Fichiers requis');
for (const f of ['manifest.json', 'main.js', 'styles.css']) {
  if (fs.existsSync(path.join(target, f))) ok(f);
  else err(f + ' MANQUANT');
}

/* ---------- 2. dossier imbriqué ---------- */
if (fs.existsSync(path.join(target, '.obsidian'))) {
  err('Un sous-dossier .obsidian a été copié. Le plugin doit être dans <vault>/.obsidian/plugins/<id>/ directement.');
}
if (fs.existsSync(path.join(target, 'src'))) {
  warn('Un sous-dossier src/ existe : inutile ici, tout est en CommonJS plat.');
}

/* ---------- 3. manifest ---------- */
console.log('\nmanifest.json');
let m = {};
if (fs.existsSync(manifestPath)) {
  const raw = fs.readFileSync(manifestPath, 'utf8');
  try {
    m = JSON.parse(raw);
    ok('JSON valide');
  } catch (e) {
    err('JSON INVALIDE → ' + e.message);
  }
}

for (const k of ['id', 'name', 'version', 'minAppVersion', 'description', 'isDesktopOnly']) {
  if (m[k] === undefined) err('champ "' + k + '" manquant (obligatoire)');
  else ok('champ "' + k + '" : ' + m[k]);
}

/* ---------- 4. règles sur l'id ---------- */
console.log('\nRègles sur l\'id');
const id = m.id || '';
if (!id) {
  // déjà signalé
} else if (!/^[a-z0-9-]+$/.test(id)) {
  err('id "' + id + '" : caractères interdits. Minuscules, chiffres et tirets uniquement (ex. "popover-text").');
} else {
  ok('id "' + id + '" respecte le format');
}
if (/plugin$/.test(id)) err('l\'id ne doit pas finir par "plugin"');
if (id.includes('obsidian')) err('l\'id ne doit pas contenir "obsidian"');

/* ---------- 5. correspondance dossier / id ---------- */
console.log('\nCorrespondance dossier / id');
if (id && folder !== id) {
  // Choix volontaire de l'utilisateur (convention de nommage personnelle).
  // Sans conséquence sur le chargement : seules des méthodes comme
  // onExternalSettingsChange ne seraient pas appelées.
  ok('dossier "' + folder + '" — nommage personnel conservé');
  ok('  id "' + id + '" (minuscules, requis par Obsidian)');
  ok('  Sans impact sur le chargement.');
} else if (id) {
  ok('dossier "' + folder + '" = id "' + id + '"');
}

/* ---------- 6. versions.json ---------- */
console.log('\nversions.json');
const vPath = path.join(target, 'versions.json');
if (!fs.existsSync(vPath)) {
  warn('absent (optionnel hors publication)');
} else {
  try {
    const v = JSON.parse(fs.readFileSync(vPath, 'utf8'));
    ok('JSON valide');
    if (m.version && !v[m.version]) {
      warn('aucune entrée pour la version ' + m.version + ' (attendu : {"' + m.version + '": "' + m.minAppVersion + '"})');
    } else if (m.version) {
      ok('entrée pour ' + m.version);
    }
  } catch (e) {
    err('JSON INVALIDE → ' + e.message + '  (ne mets pas "1.0.0" seul, il faut {"1.0.0":"1.4.0"})');
  }
}

/* ---------- 7. syntaxe JS ---------- */
console.log('\nSyntaxe JavaScript');
for (const f of ['main.js', 'storage.js', 'popover.js', 'annotations.js', 'settings.js']) {
  const p = path.join(target, f);
  if (!fs.existsSync(p)) continue;
  try {
    new Function(fs.readFileSync(p, 'utf8'));
    ok(f);
  } catch (e) {
    err(f + ' → ' + e.message);
  }
}

/* ---------- bilan ---------- */
console.log('\n' + '='.repeat(50));
if (errors) {
  console.log('ÉCHEC : ' + errors + ' erreur(s), ' + warns + ' avertissement(s)');
  console.log('Le plugin NE se chargera pas tant que les erreurs ne sont pas corrigées.');
} else {
  console.log('PRÊT' + (warns ? ' (' + warns + ' avertissement(s))' : ''));
}
console.log('='.repeat(50) + '\n');
process.exit(errors ? 1 : 0);