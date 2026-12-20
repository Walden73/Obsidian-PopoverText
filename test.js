/**
 * PopoverText — Tests automatiques (zéro dépendance externe)
 * Usage : node test.js
 */

const assert = require('assert');
const Module = require('module');

/* Mock minimal d'Obsidian pour pouvoir tester annotations.js hors d'Obsidian */
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'obsidian') {
    return {
      Notice: class Notice {},
      Menu: class Menu {},
      setIcon: () => {}
    };
  }
  if (request === '@codemirror/state' || request === '@codemirror/view') {
    throw new Error('non disponible en test');
  }
  return originalLoad.apply(this, arguments);
};

/* Mock minimal du DOM pour pouvoir instancier Annotations hors d'Obsidian */
if (typeof global.document === 'undefined') {
  global.document = {
    addEventListener: () => {},
    removeEventListener: () => {}
  };
}

const PopoverStore = require('./storage');
const Annotations = require('./annotations');

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log('  ✓ ' + name);
  passed++;
}

function makeDoc(str) {
  return {
    length: str.length,
    sliceString: (a, b) => str.slice(a, b),
    toString: () => str
  };
}

function makeMockPlugin(initialData) {
  let saved = initialData === undefined ? null : JSON.parse(JSON.stringify(initialData));
  return {
    loadData: async () => saved,
    saveData: async (data) => {
      saved = JSON.parse(JSON.stringify(data));
    },
    getSaved: () => saved
  };
}

(async () => {
  console.log('\nTests unitaires — storage.js');

  await test('defaultSettings renvoie les valeurs par défaut attendues', () => {
    const def = PopoverStore.defaultSettings();
    assert.strictEqual(def.invertedColors, false);
    assert.strictEqual(def.defaultFontSize, 13);
    assert.strictEqual(def.defaultLineHeight, 1.5);
  });

  await test('clampFontSize borne entre 8 et 50 et arrondit', () => {
    assert.strictEqual(PopoverStore.clampFontSize(2), 8);
    assert.strictEqual(PopoverStore.clampFontSize(120), 50);
    assert.strictEqual(PopoverStore.clampFontSize(16.6), 17);
    assert.strictEqual(PopoverStore.clampFontSize('invalid'), 13);
  });

  await test('clampLineHeight borne entre 0.5 et 3 au dixième près', () => {
    assert.strictEqual(PopoverStore.clampLineHeight(0.1), 0.5);
    assert.strictEqual(PopoverStore.clampLineHeight(9), 3);
    assert.strictEqual(PopoverStore.clampLineHeight(1.74), 1.7);
    assert.strictEqual(PopoverStore.clampLineHeight('invalid'), 1.5);
  });

  await test('clampScale borne entre 0.5 et 2.5', () => {
    assert.strictEqual(PopoverStore.clampScale(0.1), 0.5);
    assert.strictEqual(PopoverStore.clampScale(5), 2.5);
    assert.strictEqual(PopoverStore.clampScale(1.25), 1.25);
    assert.strictEqual(PopoverStore.clampScale('bad'), 1);
  });

  await test('resolveStyle privilégie le style du popover sinon les réglages', () => {
    const settings = { defaultFontSize: 16, defaultLineHeight: 1.8 };
    assert.deepStrictEqual(
      PopoverStore.resolveStyle(settings, { fontSize: 22, lineHeight: 1.2 }),
      { fontSize: 22, lineHeight: 1.2 }
    );
    // Ancien popover avec uniquement "scale"
    assert.deepStrictEqual(
      PopoverStore.resolveStyle(settings, { scale: 1.5 }),
      { fontSize: 24, lineHeight: 1.8 }
    );
    // Nouveau popover (null)
    assert.deepStrictEqual(
      PopoverStore.resolveStyle(settings, null),
      { fontSize: 16, lineHeight: 1.8 }
    );
  });

  await test('PopoverStore : load / create / update / updatePositions / remove / clear', async () => {
    const plugin = makeMockPlugin(null);
    const store = new PopoverStore(plugin);

    await store.load();
    assert.strictEqual(store.all().length, 0);

    const created = await store.create({
      file: 'notes/test.md',
      text: 'Bonjour',
      from: 0,
      to: 7,
      content: 'Note associée',
      fontSize: 99,
      lineHeight: 0.1
    });
    assert.strictEqual(created.fontSize, 50);
    assert.strictEqual(created.lineHeight, 0.5);
    assert.strictEqual(store.byFile('notes/test.md').length, 1);
    assert.strictEqual(store.get(created.id).content, 'Note associée');

    const updated = await store.update(created.id, { content: 'Modifié', fontSize: 4 });
    assert.strictEqual(updated.content, 'Modifié');
    assert.strictEqual(updated.fontSize, 8);
    assert.ok(updated.modified);

    const modifiedBefore = updated.modified;
    await store.updatePositions([{ id: created.id, from: 10, to: 17, text: 'Bonjour' }]);
    assert.strictEqual(store.get(created.id).from, 10);
    assert.strictEqual(store.get(created.id).to, 17);
    assert.strictEqual(store.get(created.id).modified, modifiedBefore);

    const parsed = JSON.parse(store.toJSON());
    assert.strictEqual(parsed.items.length, 1);

    assert.strictEqual(await store.remove(created.id), true);
    assert.strictEqual(await store.remove('inexistant'), false);
    assert.strictEqual(store.all().length, 0);

    await store.create({ file: 'a.md', text: 'x', from: 0, to: 1, content: 'y' });
    await store.clear();
    assert.strictEqual(store.all().length, 0);
  });

  await test('PopoverStore : migration de données anciennes (champs manquants / hors bornes)', async () => {
    const plugin = makeMockPlugin({
      version: 1,
      settings: { defaultFontSize: 200 },
      items: [{ id: 'old-1', file: 'n.md', text: 'mot', from: 0, to: 3, content: 'abc', date: '2025-01-01T00:00:00.000Z' }]
    });
    const store = new PopoverStore(plugin);
    await store.load();
    assert.strictEqual(store.settings.defaultFontSize, 50);
    assert.strictEqual(store.settings.defaultLineHeight, 1.5);
    assert.strictEqual(store.settings.invertedColors, false);
    assert.strictEqual(store.get('old-1').scale, 1);
  });

  console.log('\nTests unitaires — annotations.js (resolveRange)');

  const ann = new Annotations({ store: { settings: PopoverStore.defaultSettings() }, refreshAnnotations: () => {} });

  await test('resolveRange utilise la position vivante si le texte correspond', () => {
    const doc = makeDoc('Un mot et encore un mot.');
    const r = ann.resolveRange(doc, { text: 'mot', from: 3, to: 6 }, { from: 20, to: 23 });
    assert.deepStrictEqual(r, { from: 20, to: 23 });
  });

  await test('resolveRange retombe sur la position enregistrée si la vivante ne correspond plus', () => {
    const doc = makeDoc('Début mot fin');
    const r = ann.resolveRange(doc, { text: 'mot', from: 6, to: 9 }, { from: 0, to: 3 });
    assert.deepStrictEqual(r, { from: 6, to: 9 });
  });

  await test('resolveRange trouve l’occurrence la plus proche si la note a bougé', () => {
    const doc = makeDoc('mot ... plus loin mot ... encore mot');
    const r = ann.resolveRange(doc, { text: 'mot', from: 15, to: 18 });
    assert.deepStrictEqual(r, { from: 18, to: 21 });
  });

  await test('resolveRange renvoie null si le texte est absent ou vide', () => {
    const doc = makeDoc('Rien à voir ici');
    assert.deepStrictEqual(ann.resolveRange(doc, { text: 'introuvable', from: 0, to: 5 }), { from: null, to: null });
    assert.deepStrictEqual(ann.resolveRange(doc, { text: '', from: 0, to: 0 }), { from: null, to: null });
  });

  ann.destroy();

  console.log('\nOK — ' + passed + ' tests réussis.\n');
})().catch((err) => {
  console.error('\nÉCHEC DU TEST :', err);
  process.exit(1);
});
