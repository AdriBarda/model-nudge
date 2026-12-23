// Opens the same crate in every format, and follows the window with a stand-in for a game engine.
// Build first: npm run build. Then: npm run test:formats [folder for pictures]
import { cp, copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { allow, differ, finish, helpers, ok, open, quit, root, sleep, temp, until } from './window.mjs';

const work = join(temp, 'Crates'), settings = join(work, 'asset-review.json'), record = join(temp, 'record.txt'), script = join(root, 'tests/follower.mjs');
await cp(join(root, 'tests/models'), work, { recursive: true, filter: f => !f.endsWith('.py') });
await mkdir(join(work, 'bare')); await copyFile(join(work, 'obj/crate.obj'), join(work, 'bare/crate.obj')); await copyFile(join(work, 'obj/crate.mtl'), join(work, 'bare/crate.mtl'));
await mkdir(join(work, 'torn')); await copyFile(join(work, 'gltf/crate.gltf'), join(work, 'torn/crate.gltf'));
await writeFile(join(temp, 'secret.png'), 'x');
const command = (...more) => [process.execPath, script, '{view}', record, ...more];
const wish = viewer => writeFile(settings, JSON.stringify({ viewer }));
// The question of the system is out of reach, so the answer is written down as the app would do it.
const trust = async c => { await mkdir(join(temp, 'config'), { recursive: true }); await writeFile(join(temp, 'config/viewers.json'), JSON.stringify({ [work]: c })); };

await finish(async () => {
  // What is missing on purpose is reported on the console of the window too
  allow.console = []; allow.words = /404|Couldn't load texture/;
  let page = await open(work);
  const { text, rows, facts, shown, look, pixels } = helpers(page);
  const pick = async id => { await page.click(`[data-id="${id}"] button`); return shown(); };
  const names = () => page.$$eval('#facts dt', all => all.map(d => d.textContent));
  /** The middle of what is red, blue and black, from 0 at the left and the top to 63, and how much of it there is. */
  const paint = async () => {
    const p = await pixels(), seen = { red: [0, 0, 0], blue: [0, 0, 0], black: [0, 0, 0] };
    for (let i = 0; i < p.length; i += 4) {
      const [r, g, b] = p.slice(i, i + 3), k = r > 120 && g < 90 && b < 90 ? 'red' : b > 120 && r < 90 && g < 110 ? 'blue' : r + g + b < 12 ? 'black' : null;
      if (k) { seen[k][0]++; seen[k][1] += i / 4 % 64; seen[k][2] += Math.floor(i / 256); }
    }
    return Object.fromEntries(Object.entries(seen).map(([k, [n, x, y]]) => [k, { n, x: x / n, y: y / n }]));
  };

  await page.waitForSelector('.row');
  const crates = { gltf: 'gltf/crate.gltf', vrm: 'vrm/crate.vrm', fbx: 'fbx/models/crate.fbx', obj: 'obj/crate.obj', dae: 'dae/crate.dae', usdz: 'usdz/crate.usdz', ply: 'ply/crate.ply', stl: 'stl/crate.stl' };
  const ids = await rows(); ok('lists every format', Object.values(crates).every(id => ids.includes(id)) && ids.length === 10, ids);
  ok('and names it', await page.$eval(`[data-id="${crates.fbx}"] small`, e => e.textContent) === 'fbx');
  await page.select('#channel', 'color');
  for (const [kind, id] of Object.entries(crates)) {
    ok(`${kind} opens`, await pick(id), await text('#trouble')); await sleep(250);
    const [triangles, size, textures] = await facts(), { red, blue } = await paint();
    ok(`${kind} has its triangles`, triangles === '12', triangles);
    ok(`${kind} has its size`, size === (['obj', 'ply', 'stl'].includes(kind) ? '1 × 2 × 0.5, no unit' : '1.00 × 2.00 × 0.50 m'), size);
    if (['ply', 'stl'].includes(kind)) { ok(`${kind} says that it has no textures`, textures === 'None', textures); continue; }
    ok(`${kind} finds its texture`, textures === '1, up to 32 px' && !(await names()).includes('Missing files'), await facts());
    ok(`${kind} faces the right way`, red.n > 150 && blue.n > 15 && blue.y < red.y - 10, { red, blue });
  }
  await page.select('#channel', 'final');
  for (const [kind, id] of Object.entries(crates)) { await pick(id); await sleep(200); await look(`f-${kind}`); }
  ok('every thumbnail appears', await until(async () => (await page.$$('.row img')).length === 9, 30000), (await page.$$('.row img')).length);

  // Parts that are missing
  await pick('bare/crate.obj'); await sleep(250);
  ok('a missing texture is named', (await facts())[(await names()).indexOf('Missing files')] === 'crate_color.png', await facts());
  ok('and does not turn the model black', (await paint()).black.n === 0); await look('f-missing');
  await page.click('[data-id="torn/crate.gltf"] button');
  ok('a file that cannot do without a part says which', await until(async () => /needs crate\.bin/.test(await text('#trouble'))), await text('#trouble'));

  // A model as the floor keeps the pictures inside it
  await mkdir(join(work, '.asset-review'), { recursive: true });
  await copyFile(join(work, 'vrm/crate.vrm'), join(temp, 'ground.glb')); await writeFile(join(work, '.asset-review/floors.json'), JSON.stringify([{ file: join(temp, 'ground.glb'), size: 2 }]));
  await page.reload(); await page.waitForSelector('.row'); await pick(crates.stl); await page.select('#channel', 'final'); await sleep(300); const plain = await paint();
  await page.select('#floor', await page.$$eval('#floor option', all => all.find(o => o.value.length === 16).value)); await sleep(500);
  ok('a floor keeps its textures', plain.red.n === 0 && (await paint()).red.n > 50, [plain, await paint()]); await look('f-floor'); await page.select('#floor', '');

  // Parts that change
  await pick(crates.fbx); await page.select('#channel', 'color'); await sleep(250); let before = await pixels();
  const green = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d'); x.fillStyle = '#0c0'; x.fillRect(0, 0, 8, 8); return c.toDataURL().split(',')[1]; }), 'base64');
  await writeFile(join(work, 'fbx/Textures/crate_color.png'), green);
  ok('a new texture shows by itself', await until(async () => differ(before, await pixels()) > 5), differ(before, await pixels()));

  // The addresses of the parts lead nowhere else
  const get = path => page.evaluate(p => fetch(p).then(r => r.status, () => 'refused'), `http://beside.localhost/${path}`);
  ok('a texture can be read', await get('gltf/crate_color.png') === 200);
  for (const path of ['..%2Fsecret.png', '%2e%2e/secret.png', 'gltf/..%2F..%2Fsecret.png', 'gltf/crate.gltf', '.asset-review/final.json', encodeURIComponent(join(temp, 'secret.png'))]) ok(`${path} cannot`, await get(path) !== 200);

  // The viewer
  const lines = async () => (await readFile(record, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(l => JSON.parse(l)), last = async () => (await lines()).at(-1);
  ok('there is no button without a viewer', await page.$eval('#viewer', e => e.hidden));
  await trust(command()); await wish({ label: 'View in game', command: command() });
  ok('the settings add the button', await until(async () => await text('#viewer') === 'View in game' && !(await page.$eval('#viewer', e => e.hidden))));
  await pick(crates.gltf); await page.click('#viewer');
  const first = await until(last);
  ok('it starts the viewer with the model', first?.model === join(work, 'gltf', 'crate.gltf') && first.id === crates.gltf && first.fov === 32 && first.camera.length === 3, first);
  ok('and stays pressed', await until(() => page.$eval('#viewer', e => e.ariaPressed === 'true')));
  const area = await (await page.$('#canvas')).boundingBox(), mid = [area.x + area.width / 2, area.y + area.height / 2];
  const from = (await lines()).length; await page.mouse.move(...mid); await page.mouse.down();
  for (let i = 1; i <= 40; i++) { await page.mouse.move(mid[0] + i * 4, mid[1]); await sleep(12); }
  await page.mouse.up(); await sleep(900);
  const moved = (await lines()).slice(from), end = await page.evaluate(() => document.title && null);
  ok('it follows the camera smoothly', moved.length > 30 && end === null, moved.length);
  await page.keyboard.press('f'); await sleep(300); const framed = await last();
  ok('to where it comes to rest', framed.camera.every((n, i) => Math.abs(n - first.camera[i]) < .01), [first.camera, framed.camera]);
  await pick(crates.fbx); ok('it changes the model', await until(async () => (await last()).id === crates.fbx));
  const stamp = (await last()).modified; await copyFile(join(work, 'obj/crate_color.png'), join(work, 'fbx/Textures/crate_color.png'));
  ok('and hears that a texture changed', await until(async () => (await last()).modified > stamp));
  await page.click('#viewer'); ok('the button brings it to the front', await until(async () => (await last()).front === 2)); await sleep(300);
  ok('without a second one', !(await lines()).some(l => l === 'closed'));
  await look('f-viewer');

  // A viewer that closes, one that breaks, and one that nobody allowed
  await rename(join(work, '.asset-review/view.json'), join(work, '.asset-review/away.json'));
  ok('the button goes up when the viewer closes', await until(() => page.$eval('#viewer', e => e.ariaPressed === 'false')));
  await trust(command('wrong')); await wish({ command: command('wrong') });
  await until(async () => await text('#viewer') === 'View in engine'); await page.click('#viewer');
  ok('an error is explained', await until(async () => /stopped because of an error/.test(await text('#said'))), await text('#said'));
  ok('with its messages', /No graphics card/.test(await readFile(join(work, '.asset-review/viewer.log'), 'utf8')));
  await trust(['no-such-program']); await wish({ label: 'Nothing', command: ['no-such-program'] });
  await until(async () => await text('#viewer') === 'Nothing'); await page.click('#viewer');
  ok('so is a program that is not there', await until(async () => /no-such-program could not start/.test(await text('#said'))), await text('#said'));

  // Closing the window closes the viewer
  await rm(record, { force: true }); await trust(command()); await wish({ label: 'Again', command: command() });
  await until(async () => await text('#viewer') === 'Again'); await page.click('#viewer'); await until(last);
  await quit(); ok('the viewer closes with the app', await until(async () => await last() === 'closed'), await last());
  ok('and leaves no view behind', !(await stat(join(work, '.asset-review/view.json')).catch(() => null)));

  await rm(record, { force: true }); await trust(['something else']);
  page = await open(work); await page.waitForSelector('.row'); await until(() => page.$$eval('#facts dd', d => d.length > 2));
  void page.click('#viewer').catch(() => {}); await sleep(2500);
  ok('nothing starts before the user allows it', !(await last()));
});
