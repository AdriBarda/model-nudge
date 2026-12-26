// Drives the real window on Windows, where WebView2 can be reached by a debugger.
// Build first: npm run build. Then: npm run test:app [folder for pictures]
import { cp, readFile, rm, writeFile, mkdir, copyFile, stat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { allow, cli, close, differ, finish, helpers, ok, open, out, root, run, sleep, temp, until } from './window.mjs';

const work = join(temp, 'Shop models');
await cp(join(root, 'examples'), work, { recursive: true, filter: f => !/[\\/]\.[^\\/]*$/.test(f) });

/** A box with animations: what each one does to it, from and to. */
function mover(clips) {
  const parts = [], accessors = [], views = [];
  const put = (data, type, extra) => { const at = parts.reduce((n, p) => n + p.length, 0); parts.push(Buffer.from(data.buffer)); views.push({ buffer: 0, byteOffset: at, byteLength: data.byteLength }); return accessors.push({ bufferView: views.length - 1, type, componentType: data instanceof Float32Array ? 5126 : 5125, ...extra }) - 1; };
  const POSITION = put(Float32Array.from({ length: 24 }, (_, i) => (i >> 3) >> (2 - i % 3) & 1 ? .5 : -.5), 'VEC3', { count: 8, min: [-.5, -.5, -.5], max: [.5, .5, .5] });
  const indices = put(Uint32Array.of(0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3), 'SCALAR', { count: 36 }), input = put(Float32Array.of(0, 1), 'SCALAR', { count: 2, min: [0], max: [1] });
  const animations = Object.entries(clips).map(([name, [path, ...values]]) => ({ name, channels: [{ sampler: 0, target: { node: 0, path } }], samplers: [{ input, output: put(Float32Array.from(values.flat()), values[0].length === 4 ? 'VEC4' : 'VEC3', { count: 2 }) }] }));
  const bin = Buffer.concat(parts), text = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION }, indices }] }], accessors, bufferViews: views, buffers: [{ byteLength: bin.length }], animations }), json = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4));
  const words = (...n) => Buffer.from(Uint32Array.from(n).buffer);
  return Buffer.concat([words(0x46546c67, 2, 28 + json.length + bin.length, json.length, 0x4e4f534a), json, words(bin.length, 0x004e4942), bin]);
}
const aside = ['translation', [.7, 0, 0], [.7, 0, 0]], tall = ['scale', [1, 1.6, 1], [1, 1.6, 1]], spin = ['rotation', [0, 0, 0, 1], [0, 0, 1, 0]], low = ['scale', [1, .3, 1], [1, .3, 1]];

await finish(async () => {
  let page = await open(work);
  let { text, rows, facts, shown, look, pixels, gap, compare, revive, several, held, lit, scene } = helpers(page);
  const tick = id => page.click(`[data-id="${id}"] input`);

  // List and viewer
  await page.waitForSelector('.row');
  const ids = await rows();
  ok('lists every model', ids.length === 3 && ids.includes('props/oak_crate.glb'), ids);
  ok('takes its title from the folder', await text('#project') === 'Shop models');
  ok('opens the first model', await shown());
  ok('every thumbnail appears', await until(async () => (await page.$$('.row img')).length === 3, 30000));
  ok('thumbnails are kept on disk', (await until(async () => { const f = await readdir(join(work, '.model-nudge/thumbs')).catch(() => []); return f.length === 3 && f; }))?.length === 3);
  await look('1-window');
  let before = await pixels();
  ok('draws something', new Set(before).size > 20, new Set(before).size);
  for (const channel of ['color', 'normal', 'rough', 'metal', 'ao', 'wire', 'final']) {
    await page.select('#channel', channel); await sleep(150);
    const after = await pixels(); ok(`channel ${channel} looks different`, differ(before, after) > .4, differ(before, after)); before = after;
    await look(`2-${channel}`);
  }
  for (const light of ['day', 'dusk', 'dark', 'studio']) { await page.select('#light', light); await sleep(150); const after = await pixels(); ok(`light ${light} looks different`, differ(before, after) > 2, differ(before, after)); before = after; await look(`3-${light}`); }
  for (const id of ids) { await page.click(`[data-id="${id}"] button`); await shown(); await sleep(400); await look(`0-${id.replace(/\W/g, '-')}`); }
  await page.type('#search', 'stool'); ok('search narrows the list', (await rows()).length === 1);
  await page.click('#search', { count: 3 }); await page.keyboard.press('Backspace'); ok('and gives it back', (await rows()).length === 3);

  const groups = () => page.$$eval('#list h3 button', all => all.map(b => [...b.children].map(c => c.textContent).join(' ')));
  ok('the list has the folders', (await groups()).join() === 'furniture 2,props 1', await groups());
  await page.click('#list h3 button'); ok('a group can be closed', (await rows()).join() === 'props/oak_crate.glb' && (await groups()).length === 2, await rows());
  await page.type('#search', 'stool'); ok('a search looks inside it', (await rows()).length === 1);
  await page.click('#search', { count: 3 }); await page.keyboard.press('Backspace');
  await page.reload(); await page.waitForSelector('.row'); ok('it stays closed', (await rows()).length === 1);
  await page.click('#list h3 button'); ok('and opens again', (await rows()).length === 3); await shown();
  const wish = join(work, 'model-nudge.json');
  await writeFile(wish, JSON.stringify({ groups: [{ name: 'Wood', models: ['oak_*', 'three*'] }] }));
  ok('the settings can group them', await until(async () => (await groups()).join() === 'Wood 2,Furniture 1'), await groups()); await look('9-groups');
  ok('with a way back to the folders', await page.$eval('#sorted', e => !e.hidden)); await page.click('#sorted input[value=folders] + span'); ok('which keeps the groups for the agent', (await groups()).join() === 'furniture 2,props 1' && /"group": "Wood"/.test((await run('models', work, '--json')).text), await groups());
  await page.reload(); await page.waitForSelector('.row'); ok('and is remembered', (await groups()).join() === 'furniture 2,props 1'); await page.click('#sorted input[value=groups] + span'); ok('and back', (await groups()).join() === 'Wood 2,Furniture 1', await groups());
  await rm(wish); await until(async () => (await groups()).join() === 'furniture 2,props 1'); ok('without groups there is nothing to choose', await page.$eval('#sorted', e => e.hidden)); await shown();

  // Themes and window sizes
  const colour = () => page.$eval('body', b => getComputedStyle(b).backgroundColor), seen = {};
  for (const name of ['light', 'dark']) {
    await page.click(`#theme input[value=${name}] + span`); await sleep(200);
    seen[name] = [await colour(), await pixels()]; await look(`6-${name}`);
  }
  ok('themes change the page', seen.light[0] !== seen.dark[0], seen.light[0]);
  ok('and the 3D view', differ(seen.light[1], seen.dark[1]) > 40, differ(seen.light[1], seen.dark[1]));
  await page.click('#theme input[value=light] + span'); await page.reload(); await page.waitForSelector('.row');
  ok('the theme is remembered', await colour() === seen.light[0] && await page.$eval('#theme input[value=light]', e => e.checked));
  await page.click('#theme input[value=auto] + span'); await shown();
  await page.evaluate(() => {   // runs after the observer of the app and before the window shows the frame
    window.sizes = window.blanks = 0;
    new ResizeObserver(() => { const g = document.getElementById('canvas').getContext('webgl2'), p = new Uint8Array(4); g.readPixels(3, 3, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); window.sizes++; if (!p[3]) window.blanks++; }).observe(document.querySelector('main'));
  });
  for (const [width, height] of [[2560, 1440], [1000, 700], [1920, 1080], [900, 600], [1300, 860]]) {
    await page.setViewport({ width, height }); await sleep(250);
    const [main, send] = await page.evaluate(() => ['main', '#go'].map(s => document.querySelector(s).getBoundingClientRect().bottom));
    ok(`the 3D view fits in ${width} x ${height}`, main === height - 8 && send < height, [main, send]);
  }
  const { sizes, blanks } = await page.evaluate(() => ({ sizes, blanks })); ok('resizing never shows an empty view', sizes >= 4 && !blanks, { sizes, blanks });
  await page.setViewport(null); await sleep(200);

  // Moving around. Keep the real mouse out of the window meanwhile.
  await page.evaluate(() => {
    const clear = WebGL2RenderingContext.prototype.clear;
    window.drawn = 0; window.shown = 0;
    WebGL2RenderingContext.prototype.clear = function (bits) { if (this.canvas.id === 'canvas' && !this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)) window.drawn++; return clear.call(this, bits); };
    (function tick() { window.shown++; requestAnimationFrame(tick); })();
  });
  const share = async act => { await page.evaluate(() => { window.drawn = window.shown = 0; }); await act(); return page.evaluate(() => window.drawn / window.shown); };
  const area = await (await page.$('#canvas')).boundingBox(), mid = [area.x + area.width / 2, area.y + area.height / 2];
  await page.mouse.move(...mid); await sleep(600); before = await pixels();
  let part = await share(async () => { await page.mouse.wheel({ deltaY: -100 }); await sleep(200); });
  ok('one notch of the wheel glides', part > .7, part);
  await sleep(700); ok('and zooms', differ(before, await pixels()) > 1);
  part = await share(async () => { await page.mouse.down(); for (let i = 1; i <= 60; i++) { await page.mouse.move(mid[0] + i * .1, mid[1]); await sleep(8); } });
  await page.mouse.up(); ok('a slow drag draws every frame', part > .7, part);
  await sleep(1200); part = await share(() => sleep(400)); ok('nothing is drawn at rest', part === 0, part);
  await page.click('#frame');

  // Floors. The system dialog is out of reach, so the choices are written down as the app would do it.
  const planks = join(work, 'floors/planks_color.jpg'), list = join(work, '.model-nudge/floors.json');
  await writeFile(list, JSON.stringify([{ file: 'floors/planks_color.jpg', size: 0.8 }, { file: join(work, 'props/oak_crate.glb'), size: 2 }]));
  await page.reload(); await page.waitForSelector('.row'); await shown(); await sleep(300);
  const [first, second] = await page.$$eval('#floor option', all => all.filter(o => o.value.length > 1).map(o => [o.value, o.textContent]));
  ok('floors are named after their files', first?.[1] === 'Planks' && second?.[1] === 'Oak crate', [first, second]);
  const grid = await pixels(); await page.select('#floor', first[0]); await sleep(700); const wood = await pixels(); await look('7-floor');
  ok('a picture covers the floor', differ(grid, wood) > 5, differ(grid, wood));
  await scene(async () => { await page.click('#size', { count: 3 }); await page.type('#size', '3'); }); await sleep(300);
  ok('its size can be changed', differ(wood, await pixels()) > 1 && JSON.parse(await readFile(list, 'utf8'))[0].size === 3);
  await page.select('#floor', second[0]); await sleep(500); ok('a model can be the floor', differ(wood, await pixels()) > 5 && await page.$eval('#tile', e => e.hidden)); await look('7-floor-model');
  await page.select('#floor', first[0]); await page.reload(); await page.waitForSelector('.row'); await shown(); await sleep(700);
  ok('the floor is remembered', await page.$eval('#floor', e => e.value) === first[0] && differ(grid, await pixels()) > 5);
  await page.select('#floor', '-'); ok('and can be forgotten', await until(async () => await page.$eval('#floor', e => e.value) === '' && JSON.parse(await readFile(list, 'utf8')).length === 1));
  ok('without touching the file', (await stat(planks)).size > 1000);

  // Skies, written down the same way: a blue night with a small moon, and a picture of the wrong shape
  const night = Buffer.alloc(64 * 32 * 4), book = join(work, '.model-nudge/skies.json');
  for (let i = 0; i < 64 * 32; i++) night.set(Math.floor(i / 64) === 8 && i % 64 === 40 ? [255, 240, 200, 134] : [20, 30, 90, 127], i * 4);
  await mkdir(join(work, 'skies')); await writeFile(join(work, 'skies/aurora_night.hdr'), Buffer.concat([Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 32 +X 64\n'), night]));
  await writeFile(book, JSON.stringify([{ file: 'skies/aurora_night.hdr', power: 1 }, { file: planks, power: 1 }]));
  await page.reload(); await page.waitForSelector('.row'); await shown(); await sleep(500);
  const own = await page.$$eval('#light option', all => all.filter(o => o.value.length === 16).map(o => [o.value, o.textContent]));
  ok('skies are named after their files', own[0]?.[1] === 'Aurora night' && own.length === 2, own);
  const plain = await pixels(); await page.select('#light', own[0][0]); await sleep(600); const dark = await pixels(); await look('8-sky');
  ok('a sky surrounds the model', differ(plain, dark) > 10, differ(plain, dark));
  await page.setViewport({ width: 1440, height: 900 }); await page.select('#floor', await page.$$eval('#floor option', all => all.find(o => o.value.length === 16).value)); await sleep(400);
  ok('the whole toolbar shows', await page.$eval('#tools', e => e.scrollWidth <= e.clientWidth)); await look('8-sky-floor');
  await page.select('#floor', ''); await page.setViewport(null); await sleep(400);
  await scene(async () => { await page.click('#power', { count: 3 }); await page.type('#power', '6'); }); await sleep(300);
  ok('its brightness can be changed', differ(dark, await pixels()) > 5 && JSON.parse(await readFile(book, 'utf8'))[0].power === 6); await look('8-sky-bright');
  await page.reload(); await page.waitForSelector('.row'); await shown(); await sleep(700);
  ok('the sky is remembered', await page.$eval('#light', e => e.value) === own[0][0] && differ(plain, await pixels()) > 5);
  const bright = await pixels(); await revive(); ok('it still lights the model after the graphics card started anew', differ(bright, await pixels()) < .5, differ(bright, await pixels()));
  await page.select('#light', own[1][0]);
  ok('a picture of the wrong shape is explained', await until(async () => /twice as wide/.test(await text('#said')) && await page.$eval('#light', e => e.value) === 'studio'), await text('#said'));
  await page.reload(); await page.waitForSelector('.row'); await shown(); await sleep(300);

  // Several models
  const [lampRow, stoolRow, crateRow] = (await rows()).map(id => `[data-id="${id}"] button`), locks = async () => (await page.$$('.row .lock')).length;
  const onStage = () => text('#file'), own2 = () => page.$eval('#fate', e => e.hidden ? '' : e.innerText.replace(/\s+/g, ' ').trim());
  await page.click(lampRow); await shown(); ok('one model is selected at first', await own2() === 'Lock Delete' && await several() === '' && await lit() === 'desk_lamp.glb', [await own2(), await lit()]);
  await held('Control', () => page.click(crateRow)); ok('Ctrl adds another one', await several() === '2 models selected, Lock, Delete' && await own2() === '' && await lit() === 'desk_lamp.glb,oak_crate.glb', [await several(), await lit()]);
  ok('and has nothing to do with the ticks', !(await page.$('.row input:checked')) && await page.$eval('#go', b => b.disabled)); await tick('furniture/three_legged_stool.glb'); ok('nor the ticks with it', await several() === '2 models selected, Lock, Delete' && await text('#go') === 'Send 1 model', [await several(), await text('#go')]); await tick('furniture/three_legged_stool.glb');
  ok('and leaves the first on screen', await onStage() === 'furniture/desk_lamp.glb', await onStage()); await look('4-several');
  await held('Control', () => page.click(lampRow)); await shown(); ok('Ctrl takes out the one on screen', await lit() === 'oak_crate.glb' && await onStage() === 'props/oak_crate.glb' && await several() === '', [await lit(), await onStage()]);
  await held('Shift', () => page.click(lampRow)); ok('Shift takes all up to there', await several() === '3 models selected, Lock, Delete', await several());
  await held('Shift', () => page.click(stoolRow)); ok('and fewer the next time', await lit() === 'three_legged_stool.glb,oak_crate.glb', await lit());
  await page.click('#none'); ok('Clear leaves the one on screen', await lit() === 'oak_crate.glb' && await several() === '', await lit());
  await held('Shift', () => page.click(stoolRow)); await page.keyboard.press('Escape'); ok('and so does Escape', await lit() === 'oak_crate.glb' && await several() === '', await lit());
  await page.type('#search', 'furniture'); await page.focus(stoolRow); await held('Control', () => page.keyboard.press('a')); await shown();
  ok('Ctrl+A takes what the search found', await lit() === 'desk_lamp.glb,three_legged_stool.glb' && await onStage() === 'furniture/desk_lamp.glb', [await lit(), await onStage()]);
  await page.click('#search', { count: 3 }); await page.keyboard.press('Backspace'); ok('which stays selected after it', await several() === '2 models selected, Lock, Delete' && await lit() === 'desk_lamp.glb,three_legged_stool.glb');
  await page.click('#lock'); ok('one click locks them', await until(async () => await locks() === 2) && await several() === '2 models selected, Unlock, (Delete)', [await locks(), await several()]); await look('4-several-final');
  ok('and writes them down', JSON.parse(await readFile(join(work, '.model-nudge/final.json'), 'utf8')).length === 2);
  await held('Control', () => page.click(crateRow)); ok('one that is not locked yet can join', await several() === '3 models selected, Lock, Unlock, (Delete)', await several()); await page.click('#lock'); ok('and be locked too', await until(async () => await locks() === 3));
  await page.click('#unlock'); ok('all of them can be unlocked', await until(async () => await locks() === 0) && await several() === '3 models selected, Lock, Delete', [await locks(), await several()]);
  const spare = join(work, 'props/spare.glb'); await copyFile(join(work, 'props/oak_crate.glb'), spare); await until(async () => (await rows()).length === 4);
  await page.click('[data-id="props/spare.glb"] button'); await shown(); await held('Control', () => page.click(crateRow)); await rm(spare);
  ok('a deleted model leaves the others chosen', await until(async () => (await rows()).length === 3 && await onStage() === 'props/oak_crate.glb') && await lit() === 'oak_crate.glb', [await onStage(), await lit()]);
  await page.click(lampRow); await shown(); ok('a plain click chooses one again', await lit() === 'desk_lamp.glb', await lit());

  // Favourites
  const hearts = () => page.$$eval('.row .like[aria-checked=true]', all => all.map(s => s.closest('.row').dataset.id.replace(/.*\//, '')).join()), heart = id => `[data-id="${id}"] .like`, crateHeart = heart('props/oak_crate.glb'), pair = 'three_legged_stool.glb,oak_crate.glb';
  await page.click(lampRow); await shown(); await page.click(crateHeart);
  ok('a click on the heart makes a favourite', await until(async () => await hearts() === 'oak_crate.glb'), await hearts()); ok('and goes nowhere', await onStage() === 'furniture/desk_lamp.glb' && await lit() === 'desk_lamp.glb', await onStage());
  ok('titles fit next to it', await page.$$eval('.row button:first-child > span', all => all.every(s => s.scrollWidth <= s.clientWidth)));
  await page.click(crateHeart); ok('another one takes it back', await until(async () => await hearts() === '')); await page.keyboard.press('Space'); ok('the keyboard can go on from there', await until(async () => await hearts() === 'oak_crate.glb'));
  await held('Control', () => page.click(stoolRow)); await page.keyboard.press('h'); ok('a key does it for all chosen models', await until(async () => await hearts() === `desk_lamp.glb,${pair}`), await hearts());
  await page.click(heart('furniture/desk_lamp.glb')); ok('a click only for its own', await until(async () => await hearts() === pair), await hearts());
  await page.type('#search', 'h'); await sleep(300); await page.keyboard.press('Backspace'); ok('the key does nothing while you type', await hearts() === pair, await hearts()); await look('4-hearts');
  await page.click('#liked'); ok('the list can show nothing else', (await rows()).join() === 'furniture/three_legged_stool.glb,props/oak_crate.glb', await rows()); await sleep(200); await look('4-favourites');
  await page.focus('#liked'); await page.keyboard.press('ArrowDown'); ok('the arrows go on from a model it does not show', await until(async () => await onStage() === 'furniture/three_legged_stool.glb'), await onStage());
  await held('Control', () => page.keyboard.press('a')); ok('all of them can be selected', await several() === '2 models selected, Lock, Delete', await several());
  await page.keyboard.press('h'); ok('it explains itself when there are none', await until(async () => /no favourites yet/.test(await text('#list'))), await text('#list'));
  await page.click('#liked'); ok('and gives the others back', (await rows()).length === 3);

  // Final
  await page.click('[data-id="props/oak_crate.glb"] button'); await shown(); await page.keyboard.press('h'); await until(async () => await hearts() === 'oak_crate.glb');
  await page.click('#final'); await until(async () => await locks() === 1);
  ok('it is locked', await own2() === 'Unlock Delete' && await page.$eval('#delete', b => b.disabled) && await until(async () => await page.$eval('#write', e => e.hidden) && !(await page.$('[data-id="props/oak_crate.glb"] input'))));
  ok('with a padlock in the list', !!(await page.$('[data-id="props/oak_crate.glb"] .lock'))); ok('and can be a favourite too', await hearts() === 'oak_crate.glb'); await look('4-final');
  ok('and written down', JSON.parse(await readFile(join(work, '.model-nudge/final.json'), 'utf8'))[0] === 'props/oak_crate.glb');
  ok('the command lists it', (await run('final', work)).text === 'props/oak_crate.glb\n');

  // Review, with an agent waiting
  await page.click('[data-id="furniture/desk_lamp.glb"] button'); await shown(); await sleep(200);
  await page.type('#note', 'Make the shade wider.\nKeep the brass — ñ.');
  ok('writing adds it to the review', await page.$eval('[data-id="furniture/desk_lamp.glb"] input', e => e.checked));
  await page.click('#choices input');
  const box = await (await page.$('#canvas')).boundingBox();
  await page.mouse.move(box.x + 300, box.y + 300); await page.mouse.down(); await page.mouse.move(box.x + 460, box.y + 340, { steps: 6 }); await page.mouse.up(); await sleep(500);
  await tick('furniture/three_legged_stool.glb'); await look('4-review');
  await page.select('#channel', 'normal'); await page.click('#keep'); await page.select('#channel', 'final');
  await page.click('#frame'); const framed = await pixels(); await page.click('#back'); await sleep(200);
  ok('the saved view comes back', differ(framed, await pixels()) > 1 && await page.$eval('#channel', e => e.value) === 'normal');
  ok('counts what will be sent', await text('#go') === 'Send 2 models', await text('#go'));
  ok('says that nobody listens', /No agent/.test(await text('#agent')));
  const guide = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('agent_guide'));
  ok('tells how to connect an agent', guide.includes(`"${cli}" next "`) && guide.includes('Shop models'), guide);
  ok('and offers to copy it', await page.$eval('#invite', e => !e.hidden));
  const agent = run('next', work);
  ok('shows the agent', await until(async () => /is listening/.test(await text('#agent')) && !/No agent/.test(await text('#agent'))));
  await page.click('#go');
  const got = await Promise.race([agent, sleep(20000).then(() => ({ code: 'late', text: '' }))]);
  ok('the agent gets it', got.code === 0 && /2 items/.test(got.text) && /shade wider\.\n +Keep the brass — ñ\./.test(got.text), got);
  ok('with the tick of each one', /triangles: reduce them/.test(got.text) && /triangles: do not reduce/.test(got.text), got.text);
  ok('with the view', /view: camera at \(.+\) looking at \(.+\), glTF axes, studio light, normal channel/.test(got.text), got.text);
  ok('and files that exist', (await Promise.all([...got.text.matchAll(/(?:file|picture): (.+)/g)].map(m => stat(m[1])))).length === 4);
  if (out) { await writeFile(join(out, 'review.txt'), got.text); let n = 0; for (const m of got.text.matchAll(/picture: (.+)/g)) await copyFile(m[1], join(out, `sent-${++n}.jpg`)); }
  ok('the notes are cleared', await until(async () => await text('#go') === 'Nothing to send'));
  ok('the window says that the agent works on it', await until(async () => /working on your review/.test(await text('#agent'))) && await page.$eval('#invite', e => e.hidden));
  await page.click('#said button'); ok('and can be brought back', await text('#go') === 'Send 2 models');
  await page.click('#go'); ok('a review waits when nobody listens', await until(async () => /1 review is waiting/.test(await text('#agent'))));
  const json = JSON.parse((await run('next', work, '--now', '--json')).text);
  ok('the command answers in JSON', json.length === 1 && json[0].items.length === 2);
  ok('nothing is delivered twice', (await run('next', work, '--now')).text === '');

  const turn = async id => { await page.click(`[data-id="${id}"] button`); await shown(); }, written = () => page.$eval('#note', e => e.value);
  await turn('furniture/desk_lamp.glb'); await page.type('#note', 'Shorter arm.'); await tick('furniture/desk_lamp.glb');   // written, but left for later
  await page.click('[data-id="furniture/three_legged_stool.glb"] button'); await shown(); await page.select('#channel', 'final'); await page.select('#light', own[0][0]); await sleep(600);
  await until(async () => !/waiting/.test(await text('#agent')));   // the last review has left
  await page.type('#note', 'Darker wood.'); await page.click('#go');
  ok('a review in a sky is sent', await until(async () => /1 review is waiting/.test(await text('#agent'))));
  const outside = (await run('next', work, '--now')).text; ok('and names it', /, Aurora night light, final channel/.test(outside), outside);
  if (out) await copyFile(/picture: (.+)/.exec(outside)[1], join(out, 'sent-sky.jpg'));
  ok('a model left for later is not sent', /Darker wood/.test(outside) && !/Shorter arm/.test(outside), outside);
  ok('the note that was sent is cleared', await until(async () => await written() === ''), await written());
  await turn('furniture/desk_lamp.glb'); ok('the note left for later stays', await written() === 'Shorter arm.' && await text('#go') === 'Nothing to send', await written());
  await page.type('#note', ' Thinner too.'); await page.click('#said button'); const both = [await written(), await text('#go')];
  await turn('furniture/three_legged_stool.glb'); both.push(await written());
  ok('and bringing back what was sent does not touch it', both[0].includes('Thinner too.') && both[1] === 'Send 2 models' && both[2] === 'Darker wood.', both);
  await tick('furniture/desk_lamp.glb'); await tick('furniture/three_legged_stool.glb');
  await page.select('#light', '-'); ok('a sky can be forgotten', await until(async () => await page.$eval('#light', e => e.value) === 'studio' && JSON.parse(await readFile(book, 'utf8')).length === 1));

  // Files change under the window
  await page.click('[data-id="furniture/desk_lamp.glb"] button'); await shown();
  const old = (await facts())[0]; await copyFile(join(work, 'props/oak_crate.glb'), join(work, 'furniture/desk_lamp.glb'));
  ok('a new version shows by itself', await until(async () => { const f = await facts(); return f.length > 2 && f[0] !== old; }), await facts());

  // Before and after. The lamp was sent and is a crate now.
  const offered = () => page.$eval('#compare', e => !e.hidden);
  ok('a model that changed since it was sent can be compared', await until(offered)); await sleep(500);
  await page.click('#frame'); await compare(); await look('10-compare');
  ok('both versions show', await gap() > 3, await gap());
  ok('the facts say what changed', (await facts())[0] === '7,824 → 4,584' && (await facts()).at(-1) === '209 KB → 218 KB', await facts());
  const line = async () => { const b = await (await page.$('#line')).boundingBox(); return b.x + b.width / 2; }, from = await line();
  await page.mouse.move(from, 300); await page.mouse.down(); await page.mouse.move(from + 120, 320, { steps: 5 }); await page.mouse.up();
  ok('the line can be dragged', Math.abs(await line() - from - 120) < 2, [from, await line()]);
  await page.keyboard.press('Home'); ok('and moved with the keys', await page.$eval('#line', e => e.ariaValueNow) === '0'); await page.keyboard.press('End');
  const near = await pixels(); await page.mouse.move(await line() - 8, 300); await page.mouse.wheel({ deltaY: -300 }); await sleep(700);
  ok('the wheel zooms over the line', differ(near, await pixels()) > 1);
  await page.click('#compare'); ok('it can be closed', !(await page.$('#split canvas')) && (await facts())[0] === '4,584', await facts());

  // The new version is worse, so the user takes back the one that was sent, and then thinks again
  const file = join(work, 'furniture/desk_lamp.glb'), sent = await readFile(join(root, 'examples/furniture/desk_lamp.glb')), worse = await readFile(file), wrote = await written(), ticked = () => page.$eval('[data-id="furniture/desk_lamp.glb"] input', e => e.checked);
  const sides = () => page.$$eval('#line span', all => all.map(s => s.textContent).join()), go = async words => { await page.click('#swap'); await until(async () => new RegExp(words).test(await text('#said'))); await until(async () => (await facts()).length > 2); };
  await compare(); await go('version before is back');
  ok('the user can go back to the version that was sent', sent.equals(await readFile(file)) && await until(async () => (await facts())[0] === '4,584 → 7,824'), await facts()); await look('11-back');
  ok('and still compare it with the other', await sides() === 'Undone,Now' && await until(async () => await gap() > 3), [await sides(), await gap()]);
  ok('a note tells the agent to undo its change', /^I went back to the version/.test(await written()) && (await written()).endsWith(wrote) && await ticked(), await written());
  await go('new version is back');
  ok('and can take the new one again', worse.equals(await readFile(file)) && await sides() === 'Before,After' && await written() === wrote && !(await ticked()), [await sides(), await written()]);
  await page.click('#compare'); ok('with one copy all the time', (await readdir(join(work, '.model-nudge/before'))).filter(f => !f.endsWith('.part')).length === 2, await readdir(join(work, '.model-nudge/before')));

  // The stool gets a new version that looks the same, so both halves have to match in everything
  const stool = join(work, 'furniture/three_legged_stool.glb'), data = await readFile(stool);
  data.write('khronos', data.indexOf('Khronos')); await writeFile(stool, data);
  await turn('furniture/three_legged_stool.glb'); ok('a new version of the same length counts too', await until(offered)); await compare();
  const gaps = { start: await gap() };
  for (const light of ['dusk', 'studio']) { await page.select('#light', light); await sleep(300); gaps[light] = await gap(); }
  for (const channel of ['wire', 'final']) { await page.select('#channel', channel); await sleep(200); gaps[channel] = await gap(); }
  await page.select('#floor', second[0]); await sleep(700); gaps.floor = await gap(); await page.select('#floor', '');
  await scene(() => page.click('#person')); await page.mouse.move(box.x + 300, box.y + 300); await page.mouse.down(); await page.mouse.move(box.x + 460, box.y + 340, { steps: 6 }); await page.mouse.up(); await sleep(900); gaps.turned = await gap(); await scene(() => page.click('#person'));
  await page.setViewport({ width: 1100, height: 700 }); await sleep(300); gaps.resized = await gap(); await page.setViewport(null); await sleep(300);
  ok('both halves share view, light, channel, floor and size', Object.values(gaps).every(g => g < .01), gaps);
  await revive(); ok('also after the graphics card started anew', await gap() < .01, await gap());
  await page.click('[data-id="furniture/desk_lamp.glb"] button'); await shown(); ok('going to another model ends it', await page.$eval('#split', e => e.hidden) && await offered());
  await page.type('#note', '.'); await page.click('#go'); ok('sending starts again from the version of now', await until(async () => /Sent/.test(await text('#said')) && !(await offered())));
  await turn('furniture/three_legged_stool.glb'); const there = await offered(); await tick('furniture/three_legged_stool.glb');
  await page.evaluate(() => { navigator.clipboard.writeText = async words => { window.copied = words; }; });   // leave the real one alone
  await page.click('#copy'); ok('so does copying the review as text', there && await until(async () => /Copied/.test(await text('#said')) && !(await offered())) && /Three legged stool/.test(await page.evaluate(() => window.copied)));
  await tick('furniture/three_legged_stool.glb');
  await until(async () => (await run('next', work, '--now')).text); ok('with one copy for each model', (await readdir(join(work, '.model-nudge/before'))).length === 2, await readdir(join(work, '.model-nudge/before')));

  // Animations
  const moves = () => page.$$eval('#clip option', all => all.map(o => o.textContent).join()), onto = async n => { await page.select('#clip', String(n)); await sleep(250); return pixels(); }, plays = () => page.$eval('#play', e => e.getAttribute('aria-pressed') === 'true'), chosenMove = () => page.$eval('#clip', e => e.selectedOptions[0]?.textContent);
  await page.select('#channel', 'final'); await page.select('#light', 'studio'); await turn('props/oak_crate.glb');
  ok('a model without animations offers none', await page.$eval('#play', e => e.hidden) && await page.$eval('#clip', e => e.hidden));
  await writeFile(join(work, 'one.glb'), mover({ turn: spin })); await writeFile(join(work, 'other.glb'), mover({ Low: low, wave: tall })); await writeFile(join(work, 'mover.glb'), mover({ 'Rig|step_aside': aside, wave: tall, spin }));
  await until(async () => (await rows()).length === 6);
  await turn('one.glb'); ok('one animation needs no menu', !(await page.$eval('#play', e => e.hidden)) && await page.$eval('#clip', e => e.hidden));
  await turn('mover.glb'); await sleep(300); const rest = await pixels();
  ok('several have a menu with their names', await moves() === 'Step aside,Wave,Spin' && !(await page.$eval('#clip', e => e.hidden)) && !(await plays()), await moves());
  await page.click('#play'); await sleep(250); const first1 = await pixels(); ok('the first one plays unless another is chosen', await plays() && differ(rest, first1) > 1, differ(rest, first1));
  const waved = await onto(1); await look('12-animations'); await page.setViewport({ width: 1440, height: 900 }); await sleep(200); ok('the toolbar still fits in one line', await page.$eval('#tools', e => e.clientHeight < 50), await page.$eval('#tools', e => e.clientHeight)); await page.setViewport(null); await sleep(250); ok('choosing another one plays it', await plays() && differ(first1, waved) > 1, differ(first1, waved));
  ok('and choosing the first again brings it back as it was', differ(first1, await onto(0)) < .05); await page.click('#play');
  await onto(1); ok('choosing also starts it', await plays() && differ(waved, await pixels()) < .05, differ(waved, await pixels()));
  await onto(2); const turned = await pixels(); await sleep(170); ok('it keeps moving', differ(turned, await pixels()) > .3, differ(turned, await pixels()));
  await page.click('#play'); await sleep(100); const held1 = await pixels(); await sleep(250); ok('until it is stopped', differ(held1, await pixels()) === 0 && !(await plays()));
  await onto(1); await turn('other.glb'); ok('the next model starts with the same one', await chosenMove() === 'Wave' && !(await plays()), await chosenMove());
  await turn('one.glb'); await turn('mover.glb'); await sleep(300); ok('and the last one stands as in its file again', await chosenMove() === 'Wave' && differ(rest, await pixels()) < .05, differ(rest, await pixels()));
  await tick('mover.glb'); await page.click('#go'); await until(async () => /Sent/.test(await text('#said'))); await writeFile(join(work, 'mover.glb'), mover({ Dance: low, 'Rig|step_aside': aside, wave: tall, spin }));
  ok('a new version keeps the choice', await until(async () => await moves() === 'Dance,Step aside,Wave,Spin') && await chosenMove() === 'Wave', [await moves(), await chosenMove()]);
  await until(offered); await compare(); const pairs = {};
  for (const [n, name] of ['new', 'aside', 'wave', 'spin'].entries()) { await onto(n); pairs[name] = await gap(); if (!n) await look('12-animations-compare'); }
  await page.setViewport({ width: 1440, height: 900 }); await sleep(200); ok('the toolbar fits in one line with everything in it', await page.$eval('#tools', e => e.clientHeight < 50), await page.$eval('#tools', e => e.clientHeight)); await look('12-animations-bar'); await page.setViewport(null); await sleep(250);
  ok('before and after play the same one', pairs.aside < .05 && pairs.wave < .05 && pairs.spin < .05, pairs); ok('unless it did not exist before', pairs.new > 1, pairs);
  await page.click('#compare'); await run('next', work, '--now'); await turn('furniture/three_legged_stool.glb');
  for (const name of ['one', 'other', 'mover']) await rm(join(work, `${name}.glb`)); await until(async () => (await rows()).length === 3);

  await writeFile(join(work, 'broken.glb'), 'not a model');
  ok('a new file joins the list', await until(async () => (await rows()).length === 4));
  await page.click('[data-id="broken.glb"] button');
  ok('a broken file is explained', await until(async () => /could not be opened/.test(await text('#trouble')) && !(await page.$eval('#trouble', e => e.hidden))));
  await rm(join(work, 'broken.glb')); ok('and leaves when deleted', await until(async () => (await rows()).length === 3));

  // Graphics that start late, or never
  const refuse = async times => {
    const { identifier } = await page.evaluateOnNewDocument(n => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind === 'webgl2' && n-- > 0 ? null : real.call(this, kind, ...rest); };
    }, times);
    await page.reload();
    return () => page.removeScriptToEvaluateOnNewDocument(identifier);
  };
  let again = await refuse(3); ok('waits for the graphics to start', await until(async () => (await rows()).length === 3)); await again();
  allow.error = /3D graphics could not start/;
  again = await refuse(1e6); ok('says so when they never do', await until(async () => allow.error.test(await text('#wrong')))); await again(); await sleep(200);
  allow.error = null; await page.reload(); await page.waitForSelector('.row');

  // The window has no other powers
  const call = (cmd, args) => page.evaluate((c, a) => window.__TAURI_INTERNALS__.invoke(c, a).then(() => 'allowed', e => String(e)), cmd, args);
  await writeFile(join(temp, 'secret.glb'), 'x');
  for (const id of ['../secret.glb', join(temp, 'secret.glb'), 'model-nudge.json']) ok(`cannot read ${id}`, await call('read_model', { id }) !== 'allowed');
  ok('cannot send a final model', /is final/.test(await call('send_review', { drafts: [{ id: 'props/oak_crate.glb', note: '', choices: {}, view: null, image: null }] })));
  ok('cannot use the dialog directly', /not allowed/.test(await call('plugin:dialog|open', { options: {} })));
  const blocked = allow.console = []; allow.words = /Content Security Policy/;
  const refused = await page.evaluate(() => fetch('https://example.com', { mode: 'no-cors' }).then(() => false, () => true)); await until(() => blocked.length, 3000);
  ok('the policy blocks the network', refused && blocked.length > 0, blocked); await sleep(200); allow.console = null;
  await close();

  // Next start
  page = await open(); ({ text, look } = helpers(page));
  await page.waitForSelector('.row'); ok('remembers the folder', await text('#project') === 'Shop models'); ok('and what is final', !!(await page.$('[data-id="props/oak_crate.glb"] .lock'))); ok('and the favourites', !!(await page.$('[data-id="props/oak_crate.glb"] .like[aria-checked=true]')));
  await close();
  await rm(work, { recursive: true }); page = await open(); ({ look } = helpers(page));
  ok('welcomes when the folder is gone', await until(async () => page.$eval('body', b => b.className === 'empty')));
  await look('5-welcome');
}, () => run.last?.kill());
