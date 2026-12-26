// Drives the photos of the real window on Windows: four sides at once, and the album.
// Build first: npm run build. Then: npm run test:photos [folder for pictures]
import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { allow, bin, differ, finish, helpers, ok, open, out, root, sleep, temp, until } from './window.mjs';

const work = join(temp, 'Shop models'), shelf = join(work, '.model-nudge/photos');
await cp(join(root, 'examples'), work, { recursive: true, filter: f => !/[\\/]\.[^\\/]*$/.test(f) });

await finish(async () => {
  const page = await open(work), { text, shown, look, pixels, facts } = helpers(page), row = name => `[data-id$="${name}"] button`;
  /** A small copy of one of the four sides, 0 to 3, on screen or in a picture. */
  const side = (i, url) => page.evaluate(async (i, url) => {
    const from = url ? new Image() : document.querySelector('#sheet canvas'); if (url) { from.src = url; await from.decode(); }
    const s = document.createElement('canvas'), w = (url ? from.naturalWidth : from.width) / 2, h = (url ? from.naturalHeight : from.height) / 2; s.width = s.height = 48;
    const x = s.getContext('2d'); x.drawImage(from, i % 2 * w, (i >> 1) * h, w, h, 0, 0, 48, 48); return [...x.getImageData(0, 0, 48, 48).data];
  }, i, url);
  const sides = async url => { await sleep(url ? 0 : 250); return Promise.all([0, 1, 2, 3].map(i => side(i, url))); };
  const url = async name => `data:image/png;base64,${await readFile(join(shelf, name), 'base64')}`, hidden = s => page.$eval(s, e => e.hidden), set = name => ['', '-front', '-back', '-right', '-left'].map(s => `${name}${s}.png`), count = () => page.$eval('#album small', e => e.textContent);
  await page.waitForSelector('.row'); await shown(); await sleep(300);

  // Four sides
  const before = await pixels(), camera = await page.$eval('#canvas', c => [c.width, c.height]);
  const kept4 = () => page.$eval('#backdrop', e => e.getAttribute('aria-pressed') === 'true'), menu = () => page.$eval('#scene', e => e.matches(':popover-open'));
  await page.click('#photo'); ok('the stage splits', !(await hidden('#sheet')) && !(await hidden('#shoot'))); await sleep(300); await look('0-bare');
  ok('without a background at first', !(await kept4()) && await page.$eval('#sheet canvas', c => c.getContext('2d').getImageData(c.width / 2 - 12, 12, 1, 1).data[3]) === 0);
  await page.click('#scenes'); ok('the menu opens above the bar', await menu() && await page.evaluate(() => document.querySelector('#scene').getBoundingClientRect().bottom <= document.querySelector('#tools').getBoundingClientRect().top)); ok('without a floor to choose', await hidden('#under')); await look('0-menu');
  await page.keyboard.press('Escape'); await sleep(200); ok('Escape closes the menu alone', !(await menu()) && !(await hidden('#sheet')));
  await page.click('#backdrop'); ok('the background can stay', await kept4() && !(await hidden('#under'))); const whole = await sides(); await look('1-four');
  ok('into four different sides', [[0, 1], [0, 2], [0, 3], [1, 2], [2, 3]].every(([a, b]) => differ(whole[a], whole[b]) > 1), [[0, 1], [0, 2], [2, 3]].map(([a, b]) => differ(whole[a], whole[b])));
  const box = await (await page.$('#sheet canvas')).boundingBox(), tools = await (await page.$('#tools')).boundingBox(); ok('above the tools', box.y + box.height <= tools.y, [box, tools]);
  await page.mouse.move(box.x + 100, box.y + 100); await page.mouse.wheel({ deltaY: -300 }); await sleep(700); const near = await sides(); ok('the wheel zooms all of them', near.every((s, i) => differ(s, whole[i]) > 1), near.map((s, i) => differ(s, whole[i]))); await look('2-near');
  await page.mouse.down(); await page.mouse.move(box.x + 100, box.y + 180, { steps: 4 }); await page.mouse.up(); const down = await sides(); ok('dragging one moves all of them', down.every((s, i) => differ(s, near[i]) > 1), down.map((s, i) => differ(s, near[i]))); await look('3-moved');

  // A photo is what the screen shows
  await page.click('#shoot'); ok('it is saved', await until(async () => await count() === '5') && (await readdir(shelf)).sort().join() === set('desk_lamp').sort().join(), await readdir(shelf).catch(e => e.message));
  const kept = await sides(await url('desk_lamp.png')), same = kept.map((s, i) => differ(s, down[i])); ok('as on screen', same.every(d => d < 3), same); ok('and large', await page.evaluate(async u => { const i = new Image(); i.src = u; await i.decode(); return Math.max(i.naturalWidth, i.naturalHeight); }, await url('desk_lamp.png')) === 2560);
  const single = await Promise.all(set('desk_lamp').slice(1).map(async name => { const u = await url(name); return page.evaluate(async u => { const i = new Image(); i.src = u; await i.decode(); const s = document.createElement('canvas'); s.width = s.height = 48; const x = s.getContext('2d'); x.drawImage(i, 0, 0, 48, 48); return { long: Math.max(i.naturalWidth, i.naturalHeight), data: [...x.getImageData(0, 0, 48, 48).data] }; }, u); }));
  ok('each side is there by itself', single.every((s, i) => differ(s.data, kept[i]) < 4), single.map((s, i) => differ(s.data, kept[i]))); ok('as large as all of them', single.every(s => s.long === 2560), single.map(s => s.long)); ok('and the screen is as before', (await sides()).every((s, i) => differ(s, down[i]) < .5));
  await page.click('#frame'); const again = await sides(); ok('Frame shows the whole model again', again.every((s, i) => differ(s, whole[i]) < .5), again.map((s, i) => differ(s, whole[i])));
  await page.click('#shoot'); await until(async () => await count() === '10'); ok('the next ones get a number', (await readdir(shelf)).sort().join() === [...set('desk_lamp-2'), ...set('desk_lamp')].sort().join(), await readdir(shelf));
  await page.select('#channel', 'normal'); const blue = await sides(); ok('the channel changes in all of them', blue.every((s, i) => differ(s, again[i]) > 1)); await page.select('#channel', 'final');
  await page.click('#theme input[value=light] + span'); await sleep(300); await look('4-light'); await page.click('#theme input[value=auto] + span');
  await page.click(row('oak_crate.glb')); await until(async () => (await facts())[0] === '4,584'); const crate = await sides(); ok('another model shows its sides', crate.every((s, i) => differ(s, again[i]) > 1)); await page.click('#shoot'); ok('and has photos of its own', await until(async () => (await readdir(shelf)).includes('oak_crate.png'))); await until(async () => await count() === '15');
  await page.click(row('desk_lamp.glb')); await until(async () => (await facts())[0] === '7,824'); await page.focus('#photo'); await page.keyboard.press('Escape'); await sleep(400); ok('Escape goes back to the usual view', await hidden('#sheet') && await hidden('#shoot') && differ(before, await pixels()) < .5 && (await page.$eval('#canvas', c => [c.width, c.height])).join() === camera.join(), differ(before, await pixels()));

  // The album
  await page.click('#album'); const cards = () => page.$$eval('#photos figure', all => all.map(f => f.dataset.name)); ok('the album has all of them, the newest first', (await cards()).join() === ['oak_crate', 'desk_lamp-2', 'desk_lamp'].flatMap(set).join(), await cards());
  ok('with their pictures', await until(() => page.$$eval('#photos img', all => all.filter(i => i.getBoundingClientRect().top < innerHeight).every(i => i.complete && i.naturalWidth > 1000)))); await look('5-album');
  const place = await page.$eval('#photos', e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right - innerWidth, r.bottom - innerHeight]; }); ok('next to the list', place.join() === '280,0,0,0', place);
  await page.click('figure > button'); ok('one can be seen larger', (await page.$$('figure.large')).length === 1); await look('6-large'); await page.click('figure > button');
  await page.evaluate(() => { navigator.clipboard.write = async ([item]) => { const b = await item.getType('image/png'); window.copied = [b.type, (await createImageBitmap(b)).width]; }; });   // leave the real one alone
  const press = (name, what) => page.evaluate((name, what) => [...document.querySelector(`figure[data-name="${name}"]`).querySelectorAll('div button')].find(b => b.textContent === what).click(), name, what);
  await press('desk_lamp-2.png', 'Copy'); ok('one can be copied', await until(async () => /on the clipboard/.test(await text('#told'))) && (await page.evaluate(() => window.copied))[0] === 'image/png', await text('#told'));
  ok('each has its folder', await page.$$eval('figure', all => all.every(f => [...f.querySelectorAll(':scope > div button')].map(b => b.textContent).join() === 'Copy,Open folder,Delete')));
  await press('desk_lamp.png', 'Delete'); ok('one can be deleted', await until(async () => !(await cards()).includes('desk_lamp.png')) && (await readdir(bin)).join() === 'desk_lamp.png' && await count() === '14', await cards());
  allow.console = []; allow.words = /404/; await rm(join(shelf, 'oak_crate.png')); await press('oak_crate.png', 'Copy'); ok('one that is gone is explained', await until(async () => /Not copied/.test(await text('#told'))), await text('#told'));
  await page.keyboard.press('Delete'); await sleep(200); ok('no key deletes a model from here', !(await page.$eval('#sure', e => e.open))); await page.keyboard.press('Escape'); ok('Escape leaves', await hidden('#photos'));
  await page.click('#album'); ok('the next time it knows', await until(async () => (await cards()).length === 13 && !(await cards()).includes('oak_crate.png')), await cards()); await sleep(300); allow.console = null; await page.click(row('oak_crate.glb')); ok('picking a model leaves too', await hidden('#photos')); await shown();
  await page.reload(); await page.waitForSelector('.row'); ok('they are there the next time', await count() === '13');

  // Only the model
  await page.click(row('desk_lamp.glb')); await until(async () => (await facts())[0] === '7,824'); await page.click('#photo'); ok('the choice of a background is remembered', await kept4()); await page.click('#backdrop'); await sleep(300); await page.click('#shoot'); await until(async () => await count() === '18');
  const alone = (await sides(await url('desk_lamp-3.png'))).map(s => s.filter((_, i) => i % 4 === 3)), rim = s => s.filter((_, i) => i < 48 || i >= 48 * 47 || i % 48 === 0 || i % 48 === 47);
  ok('nothing is around the model', alone.every(s => rim(s).every(a => a === 0)), alone.map(s => Math.max(...rim(s)))); ok('but the model is there', alone.every(s => s.some(a => a === 255)), alone.map(s => Math.max(...s)));
  await page.click('#album'); await sleep(500); await look('7-bare-album'); await page.keyboard.press('Escape'); await page.click('#photo');

  // The window only reaches photos
  const call = (cmd, args) => page.evaluate((c, a) => window.__TAURI_INTERNALS__.invoke(c, a).then(() => 'allowed', e => String(e)), cmd, args); await writeFile(join(temp, 'secret.png'), 'x');
  for (const name of ['../../../secret.png', '../final.json', join(temp, 'secret.png'), '', '.']) for (const cmd of ['delete_photo', 'show_photo']) ok(`${cmd} refuses "${name}"`, /There is no photo/.test(await call(cmd, { name })));
  const png = 'data:image/png;base64,iVBORw0KGgo=', keep = (image, sides) => call('keep_photo', { id: 'props/oak_crate.glb', image, sides }), held = (await readdir(shelf)).length;
  for (const [image, sides, why] of [['data:image/png;base64,eA==', [], /not a PNG/], [png, [['front', 'data:image/png;base64,eA==']], /not a PNG/], [png, [['../../up', png]], /not a side/]]) { const said = await keep(image, sides); ok(`only pictures of a side are kept: ${why}`, why.test(said), said); }
  ok('and nothing is left of the others', (await readdir(shelf)).length === held);
}, () => { if (out) console.log(`pictures in ${out}`); });
