// Drives the list of the real window on Windows, with a project in many folders: finding, moving and deleting models.
// Build first: npm run build. Then: npm run test:list [folder for pictures]
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { bin, finish, helpers, ok, open, root, run, sleep, temp, until } from './window.mjs';

const work = join(temp, 'Harbour'), at = f => join(work, f), M = 'Assets/Art/Models';
const files = { 'loose_crate.glb': 'props/oak_crate', [`${M}/Lights/desk_lamp.glb`]: 'furniture/desk_lamp', [`${M}/Lights/Street/lámpara.glb`]: 'furniture/desk_lamp', [`${M}/Props/oak_crate_with_a_very_long_name_v2.glb`]: 'props/oak_crate',
  [`${M}/Props/Dock/crate_small.glb`]: 'props/oak_crate', [`${M}/Props/Dock/stool_2.glb`]: 'furniture/three_legged_stool', [`${M}/Props/Dock/stool_10.glb`]: 'furniture/three_legged_stool' };
const put = async (file, from) => { await mkdir(dirname(at(file)), { recursive: true }); await copyFile(join(root, 'examples', `${from}.glb`), at(file)); };
for (const [file, from] of Object.entries(files)) await put(file, from);
// A triangle whose texture is in a tree of its own, as in most engines, and its data in a file beside it.
const shape = Buffer.alloc(60); [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1].forEach((n, i) => shape.writeFloatLE(n, i * 4));
await writeFile(at(`${M}/Props/sign.gltf`), JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }], materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }], textures: [{ source: 0 }], images: [{ uri: 'color.jpg' }],
  buffers: [{ byteLength: 60, uri: 'sign.bin' }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 24 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' }] }));
await writeFile(at(`${M}/Props/sign.bin`), shape);
for (const d of ['Props', 'Lights']) { await mkdir(at(`Assets/Art/Textures/${d}`), { recursive: true }); await copyFile(join(root, 'examples/floors/planks_color.jpg'), at(`Assets/Art/Textures/${d}/color.jpg`)); }

await finish(async () => {
  const page = await open(work), { text, rows, facts, shown, look, several, held, lit } = helpers(page);
  const row = name => `[data-id$="${name}"] button`, names = async () => (await rows()).map(id => id.replace(/.*\//, '')).join(), exists = f => stat(f).then(() => true, () => false);
  const lines = () => page.$$eval('#list h3 button, .row', all => all.map(e => `${'-'.repeat(e.closest('h3, .row').style.getPropertyValue('--deep'))}${e.dataset.id?.replace(/.*\//, '') ?? [...e.children].slice(0, 2).map(c => c.textContent).join(' ')}`));
  const head = name => page.evaluateHandle(name => [...document.querySelectorAll('#list h3 button')].find(b => b.firstChild.textContent === name), name);
  await page.waitForSelector('.row'); await shown();

  // Folders
  const tree = ['loose_crate.glb', 'Assets / Art / Models 7', '-Lights 2', '-desk_lamp.glb', '--Street 1', '--lámpara.glb', '-Props 5', '-oak_crate_with_a_very_long_name_v2.glb', '-sign.gltf', '--Dock 3', '--crate_small.glb', '--stool_2.glb', '--stool_10.glb'];
  ok('the list is the tree of folders', (await lines()).join() === tree.join(), await lines()); await look('1-tree');
  await (await head('Props')).click(); ok('a folder closes with those inside it', (await lines()).join() === tree.slice(0, 7).join(), await lines());
  await page.reload(); await page.waitForSelector('.row'); ok('and stays closed', (await lines()).join() === tree.slice(0, 7).join()); await (await head('Props')).click(); await shown();

  // Finding
  const search = async words => { await page.$eval('#search', (e, words) => { e.value = words; e.dispatchEvent(new Event('input')); }, words); return names(); };
  for (const [words, found] of [['lampara', 'lámpara.glb'], ['STREET', 'lámpara.glb'], ['crate-small', 'crate_small.glb'], ['dock stool 2', 'stool_2.glb'], ['Props/Dock/stool_10.glb', 'stool_10.glb'], ['nothing', '']]) ok(`finds "${words}"`, await search(words) === found, await names());
  await search('');
  await writeFile(at('model-nudge.json'), JSON.stringify({ groups: [{ name: 'Más cosas', models: ['stool_*'] }] })); await until(() => page.$eval('#sorted', e => !e.hidden));
  ok('finds the groups of the settings', await search('mas cosas') === 'stool_2.glb,stool_10.glb' || await names() === 'stool_10.glb,stool_2.glb', await names()); await search(''); await rm(at('model-nudge.json')); await until(() => page.$eval('#sorted', e => e.hidden));
  await page.click(row('sign.gltf')); await until(async () => /planks|1, up to/.test((await facts()).join())); ok('a texture is found in the same folder of another tree', !/Missing/.test(await text('#facts')) && /up to \d+ px/.test(await text('#facts')), await text('#facts'));

  // File names
  const tip = () => page.$eval('#tip', e => e.hidden ? '' : [...e.children].map(c => c.textContent).join(' in '));
  await page.hover(row('long_name_v2.glb')); ok('the pointer brings the name of the file', await until(async () => await tip() === `oak_crate_with_a_very_long_name_v2.glb in ${M}/Props`, 3000), await tip()); await look('2-name');
  await page.hover(row('loose_crate.glb')); ok('at once for the next one', await until(async () => await tip() === 'loose_crate.glb', 300), await tip());
  ok('it stays inside the window', await page.$eval('#tip', e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }));
  await page.mouse.move(700, 300); ok('and goes with it', await tip() === '');

  // Folders that move
  await page.click(row('Dock/stool_10.glb')); await shown(); await page.type('#note', 'Shorter.'); await page.focus(row('Dock/stool_10.glb')); await page.keyboard.press('h'); await until(() => page.$('[data-id$="Dock/stool_10.glb"] .like[aria-checked=true]'));
  await rename(at(`${M}/Props/Dock`), at(`${M}/Props/Pier`)); ok('a folder can get another name', await until(async () => (await lines()).includes('--Pier 3') && (await rows()).includes(`${M}/Props/Pier/stool_2.glb`)), await lines());
  ok('the model on screen stays there', await until(async () => /Pier\/stool_10/.test(await text('#file'))), await text('#file')); ok('with its note and its heart', await page.$eval('#note', e => e.value) === 'Shorter.' && await text('#go') === 'Send 1 model' && !!(await page.$('[data-id$="Pier/stool_10.glb"] .like[aria-checked=true]')), await text('#go'));
  const redrawn = () => page.evaluate(() => new Promise(done => { let n = 0; const eye = new MutationObserver(all => { n += all.filter(m => [...m.addedNodes, ...m.removedNodes].some(e => e.nodeType === 1)).length; }); eye.observe(document.body, { childList: true, subtree: true }); setTimeout(() => { eye.disconnect(); done(n); }, 1500); }));
  ok('the list comes to rest', await until(async () => !(await redrawn()), 6000));
  await page.focus(row('Pier/stool_10.glb')); await page.keyboard.press('h'); await until(() => page.$('[data-id$="Pier/stool_10.glb"] .like[aria-checked=false]')); await sleep(200); await page.click('[data-id$="Pier/stool_10.glb"] input'); await until(async () => await text('#go') === 'Nothing to send');
  await page.click(row('Pier/stool_2.glb')); await shown(); ok('and its models open', await page.$eval('#trouble', e => e.hidden) && /Pier/.test(await text('#file')));
  await rename(at(`${M}/Lights`), join(temp, 'Lights')); ok('a folder can go', await until(async () => !/lámpara/.test(await names())), await names());
  await rename(join(temp, 'Lights'), at(`${M}/Lights`)); ok('and come back', await until(async () => /lámpara/.test(await names())), await names());

  // A folder inside that was opened on its own once
  await mkdir(at(`${M}/.model-nudge`)); await page.click(`[data-id$="Pier/crate_small.glb"] input`); await page.click('#go'); await until(async () => /Sent/.test(await text('#said'))); await run('next', work, '--now');
  await run('done', at(`${M}/Props/Pier/crate_small.glb`)); ok('a finished model shows where it was sent from', await until(async () => (await page.$$('.row .mark.ping')).length === 1));

  // Deleting
  const inBin = async () => (await readdir(bin)).sort().join();
  await page.click(row('Pier/stool_2.glb')); await shown(); await page.click('#delete'); ok('the app asks first', await page.$eval('#sure', e => e.open) && await text('#ask') === 'Delete Stool 2?' && /stool_2\.glb/.test(await text('#sure ul')), await text('#sure')); await look('3-delete');
  await page.keyboard.press('Escape'); await sleep(200); ok('and Escape keeps the model', !(await page.$eval('#sure', e => e.open)) && await exists(at(`${M}/Props/Pier/stool_2.glb`)) && await inBin() === '');
  await page.type('#note', 'Too tall.'); await page.keyboard.press('Tab'); await page.focus(row('Pier/stool_2.glb')); await page.keyboard.press('Delete'); await page.click('#sink');
  ok('the file goes to the recycle bin', await until(async () => await inBin() === 'stool_2.glb') && !(await exists(at(`${M}/Props/Pier/stool_2.glb`))), await inBin());
  ok('the next one takes its place', await until(async () => /stool_10/.test(await text('#file')) && await lit() === 'stool_10.glb'), [await text('#file'), await lit()]); ok('and the app says so', /Stool 2 is in the/.test(await text('#said')), await text('#said'));
  await copyFile(join(bin, 'stool_2.glb'), at(`${M}/Props/Pier/stool_2.glb`)); await until(async () => /stool_2/.test(await names())); ok('one with the same name starts without its note', await text('#go') === 'Nothing to send', await text('#go'));
  await page.click(row('sign.gltf')); await shown(); await held('Control', () => page.click(row('loose_crate.glb'))); await held('Control', () => page.click(row('Lights/desk_lamp.glb'))); ok('several can be selected', await several() === '3 models selected, Lock, Delete', await several()); await look('4-several');
  await page.click('#drop'); ok('it names all of them', await text('#ask') === 'Delete 3 models?' && (await page.$$('#sure li')).length === 3 && /Textures in files of their own stay/.test(await text('#sure')), await text('#sure')); await page.click('#stay'); ok('and Cancel keeps them', await several() === '3 models selected, Lock, Delete' && await inBin() === 'stool_2.glb');
  await page.click('#drop'); await page.click('#sink'); ok('they go together, with the data of the glTF', await until(async () => await inBin() === 'desk_lamp.glb,loose_crate.glb,sign.bin,sign.gltf,stool_2.glb'), await inBin());
  ok('but not the textures', await exists(at('Assets/Art/Textures/Props/color.jpg'))); ok('and one is left on screen', await until(async () => await several() === '' && (await lit()).split(',').length === 1 && !/sign|loose|desk/.test(await text('#file'))), [await several(), await text('#file')]);
  await page.click(row('lámpara.glb')); await shown(); await page.click('#final'); await until(() => page.$('.row .lock')); await page.focus(row('lámpara.glb')); await page.keyboard.press('Delete'); await sleep(200); ok('a locked one stays', !(await page.$eval('#sure', e => e.open)) && /locked/.test(await text('#said')), await text('#said'));
  const call = (cmd, args) => page.evaluate((c, a) => window.__TAURI_INTERNALS__.invoke(c, a).then(() => 'allowed', e => String(e)), cmd, args);
  ok('whoever asks', /is final/.test(await call('delete_models', { ids: [`${M}/Lights/Street/lámpara.glb`] }))); await writeFile(join(temp, 'secret.glb'), 'x');
  for (const id of ['../secret.glb', join(temp, 'secret.glb'), 'Assets/Art/Textures/Props/color.jpg', '']) ok(`cannot delete "${id}"`, await call('delete_models', { ids: [id] }) !== 'allowed'); ok('and it is still there', await readFile(join(temp, 'secret.glb'), 'utf8') === 'x');
  await held('Control', () => page.keyboard.press('a')); await page.click('#unlock'); await until(async () => !(await page.$('.row .lock'))); await page.click('#drop'); await page.click('#sink'); ok('the list can end up empty', await until(async () => /no models in this folder/.test(await text('#list')) && await text('#title') === 'No model'), await text('#list'));
});
