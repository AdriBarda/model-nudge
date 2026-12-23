// Drives the real window on Windows, where WebView2 can be reached by a debugger.
// Build first: npm run build. Then: npm run test:app [folder for pictures]
import { spawn, execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile, mkdir, copyFile, stat, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

if (process.platform !== 'win32') { console.log('This test needs WebView2, which only exists on Windows.'); process.exit(0); }
const root = resolve(import.meta.dirname, '..'), out = process.argv[2] && resolve(process.argv[2]);
const app = join(root, 'target/release/asset-review-app.exe'), cli = join(root, 'target/release/asset-review.exe');
const temp = await mkdtemp(join(tmpdir(), 'asset-review-test-')), work = join(temp, 'Shop models'), port = 9300 + Math.floor(Math.random() * 500);
await cp(join(root, 'examples'), work, { recursive: true, filter: f => !f.includes('.asset-review') });
if (out) await mkdir(out, { recursive: true });

let good = 0, bad = 0;
const ok = (name, yes, seen = '') => { yes ? good++ : bad++; if (!yes) console.log(`FAIL ${name}`, seen); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await test(); if (v || Date.now() > end) return v; await sleep(60); } };
const run = (...args) => new Promise(done => { const p = execFile(cli, args, { encoding: 'utf8' }, (e, text, err) => done({ code: e ? e.code : 0, text, err })); run.last = p; });

let program, browser, expected = null, blocked = null;   // `blocked` collects the complaints of a refused request
async function open(...args) {
  // Its own profile: the test neither sees nor touches the settings of the installed app.
  program = spawn(app, args, { env: { ...process.env, ASSET_REVIEW_CONFIG: join(temp, 'config'), WEBVIEW2_USER_DATA_FOLDER: join(temp, 'web'), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` }, stdio: 'inherit' });
  browser = await until(() => puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null), 30000);
  const page = await until(async () => (await browser.pages()).find(p => /tauri/.test(p.url())));
  page.on('pageerror', e => { if (!expected?.test(e.message)) ok('no error in the window', false, e.message); });
  page.on('console', m => { if (m.type() !== 'error') return; if (blocked && /Content Security Policy/.test(m.text())) blocked.push(m.text()); else ok('nothing on the console', false, m.text()); });
  return page;
}
async function close() { await browser?.disconnect(); const gone = new Promise(r => program.once('exit', r)); program.kill(); await gone; await sleep(400); }

try {
  let page = await open(work);
  const text = s => page.$eval(s, e => e.textContent), rows = () => page.$$eval('.row', all => all.map(r => r.dataset.id));
  const facts = () => page.$$eval('#facts dd', all => all.map(d => d.textContent));
  const look = async name => { if (out) await page.screenshot({ path: join(out, `${name}.png`) }); };
  const shown = () => until(async () => (await facts()).length > 2);
  const tick = id => page.click(`[data-id="${id}"] input`);

  // List and viewer
  await page.waitForSelector('.row');
  const ids = await rows();
  ok('lists every model', ids.length === 3 && ids.includes('props/oak_crate.glb'), ids);
  ok('takes its title from the folder', await text('#project') === 'Shop models');
  ok('opens the first model', await shown());
  ok('every thumbnail appears', await until(async () => (await page.$$('.row img')).length === 3, 30000));
  ok('thumbnails are kept on disk', (await until(async () => { const f = await readdir(join(work, '.asset-review/thumbs')).catch(() => []); return f.length === 3 && f; }))?.length === 3);
  await look('1-window');
  const pixels = () => page.$eval('#canvas', c => { const s = document.createElement('canvas'); s.width = s.height = 64; const x = s.getContext('2d'); x.drawImage(c, 0, 0, 64, 64); return [...x.getImageData(0, 0, 64, 64).data]; });
  const differ = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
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
  ok('folders make groups', (await groups()).join() === 'Furniture 2,Props 1', await groups());
  await page.click('#list h3 button'); ok('a group can be closed', (await rows()).join() === 'props/oak_crate.glb' && (await groups()).length === 2, await rows());
  await page.type('#search', 'stool'); ok('a search looks inside it', (await rows()).length === 1);
  await page.click('#search', { count: 3 }); await page.keyboard.press('Backspace');
  await page.reload(); await page.waitForSelector('.row'); ok('it stays closed', (await rows()).length === 1);
  await page.click('#list h3 button'); ok('and opens again', (await rows()).length === 3); await shown();
  const wish = join(work, 'asset-review.json');
  await writeFile(wish, JSON.stringify({ groups: [{ name: 'Wood', models: ['oak_*', 'three*'] }] }));
  ok('the settings can group them', await until(async () => (await groups()).join() === 'Wood 2,Furniture 1'), await groups()); await look('9-groups');
  await rm(wish); await until(async () => (await groups()).join() === 'Furniture 2,Props 1');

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
  const planks = join(work, 'floors/planks_color.jpg'), list = join(work, '.asset-review/floors.json');
  await writeFile(list, JSON.stringify([{ file: 'floors/planks_color.jpg', size: 0.8 }, { file: join(work, 'props/oak_crate.glb'), size: 2 }]));
  await page.reload(); await page.waitForSelector('.row'); await shown(); await sleep(300);
  const [first, second] = await page.$$eval('#floor option', all => all.filter(o => o.value.length > 1).map(o => [o.value, o.textContent]));
  ok('floors are named after their files', first?.[1] === 'Planks' && second?.[1] === 'Oak crate', [first, second]);
  const grid = await pixels(); await page.select('#floor', first[0]); await sleep(700); const wood = await pixels(); await look('7-floor');
  ok('a picture covers the floor', differ(grid, wood) > 5, differ(grid, wood));
  await page.click('#size', { count: 3 }); await page.type('#size', '3'); await sleep(300);
  ok('its size can be changed', differ(wood, await pixels()) > 1 && JSON.parse(await readFile(list, 'utf8'))[0].size === 3);
  await page.select('#floor', second[0]); await sleep(500); ok('a model can be the floor', differ(wood, await pixels()) > 5 && await page.$eval('#tile', e => e.hidden)); await look('7-floor-model');
  await page.select('#floor', first[0]); await page.reload(); await page.waitForSelector('.row'); await shown(); await sleep(700);
  ok('the floor is remembered', await page.$eval('#floor', e => e.value) === first[0] && differ(grid, await pixels()) > 5);
  await page.select('#floor', '-'); ok('and can be forgotten', await until(async () => await page.$eval('#floor', e => e.value) === '' && JSON.parse(await readFile(list, 'utf8')).length === 1));
  ok('without touching the file', (await stat(planks)).size > 1000);

  // Skies, written down the same way: a blue night with a small moon, and a picture of the wrong shape
  const night = Buffer.alloc(64 * 32 * 4), book = join(work, '.asset-review/skies.json');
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
  await page.click('#power', { count: 3 }); await page.type('#power', '6'); await sleep(300);
  ok('its brightness can be changed', differ(dark, await pixels()) > 5 && JSON.parse(await readFile(book, 'utf8'))[0].power === 6); await look('8-sky-bright');
  await page.reload(); await page.waitForSelector('.row'); await shown(); await sleep(700);
  ok('the sky is remembered', await page.$eval('#light', e => e.value) === own[0][0] && differ(plain, await pixels()) > 5);
  await page.select('#light', own[1][0]);
  ok('a picture of the wrong shape is explained', await until(async () => /twice as wide/.test(await text('#said')) && await page.$eval('#light', e => e.value) === 'studio'), await text('#said'));
  await page.reload(); await page.waitForSelector('.row'); await shown(); await sleep(300);

  // Final
  await page.click('[data-id="props/oak_crate.glb"] button'); await shown();
  await page.click('#final');
  ok('a final model is locked', await until(async () => await page.$eval('#write', e => e.hidden) && !(await page.$('[data-id="props/oak_crate.glb"] input'))));
  ok('with a padlock in the list', !!(await page.$('[data-id="props/oak_crate.glb"] .lock')));
  ok('and written down', JSON.parse(await readFile(join(work, '.asset-review/final.json'), 'utf8'))[0] === 'props/oak_crate.glb');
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
  ok('the agent is gone', await until(async () => /No agent/.test(await text('#agent'))));
  await page.click('#said button'); ok('and can be brought back', await text('#go') === 'Send 2 models');
  await page.click('#go'); ok('a review waits when nobody listens', await until(async () => /1 review is waiting/.test(await text('#agent'))));
  const json = JSON.parse((await run('next', work, '--now', '--json')).text);
  ok('the command answers in JSON', json.length === 1 && json[0].items.length === 2);
  ok('nothing is delivered twice', (await run('next', work, '--now')).text === '');

  await page.click('[data-id="furniture/three_legged_stool.glb"] button'); await shown(); await page.select('#channel', 'final'); await page.select('#light', own[0][0]); await sleep(600);
  await until(async () => !/waiting/.test(await text('#agent')));   // the last review has left
  await page.type('#note', 'Darker wood.'); await page.click('#go');
  ok('a review in a sky is sent', await until(async () => /1 review is waiting/.test(await text('#agent'))));
  const outside = (await run('next', work, '--now')).text; ok('and names it', /, Aurora night light, final channel/.test(outside), outside);
  if (out) await copyFile(/picture: (.+)/.exec(outside)[1], join(out, 'sent-sky.jpg'));
  await page.select('#light', '-'); ok('a sky can be forgotten', await until(async () => await page.$eval('#light', e => e.value) === 'studio' && JSON.parse(await readFile(book, 'utf8')).length === 1));

  // Files change under the window
  await page.click('[data-id="furniture/desk_lamp.glb"] button'); await shown();
  const old = (await facts())[0]; await copyFile(join(work, 'props/oak_crate.glb'), join(work, 'furniture/desk_lamp.glb'));
  ok('a new version shows by itself', await until(async () => { const f = await facts(); return f.length > 2 && f[0] !== old; }), await facts());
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
  expected = /3D graphics could not start/;
  again = await refuse(1e6); ok('says so when they never do', await until(async () => expected.test(await text('#wrong')))); await again(); await sleep(200);
  expected = null; await page.reload(); await page.waitForSelector('.row');

  // The window has no other powers
  const call = (cmd, args) => page.evaluate((c, a) => window.__TAURI_INTERNALS__.invoke(c, a).then(() => 'allowed', e => String(e)), cmd, args);
  await writeFile(join(temp, 'secret.glb'), 'x');
  for (const id of ['../secret.glb', join(temp, 'secret.glb'), 'asset-review.json']) ok(`cannot read ${id}`, await call('read_model', { id }) !== 'allowed');
  ok('cannot send a final model', /is final/.test(await call('send_review', { drafts: [{ id: 'props/oak_crate.glb', note: '', choices: {}, view: null, image: null }] })));
  ok('cannot use the dialog directly', /not allowed/.test(await call('plugin:dialog|open', { options: {} })));
  blocked = [];
  const refused = await page.evaluate(() => fetch('https://example.com', { mode: 'no-cors' }).then(() => false, () => true)); await until(() => blocked.length, 3000);
  ok('the policy blocks the network', refused && blocked.length > 0, blocked); await sleep(200); blocked = null;
  await close();

  // Next start
  page = await open();
  await page.waitForSelector('.row'); ok('remembers the folder', await text('#project') === 'Shop models'); ok('and what is final', !!(await page.$('[data-id="props/oak_crate.glb"] .lock')));
  await close();
  await rm(work, { recursive: true }); page = await open();
  ok('welcomes when the folder is gone', await until(async () => page.$eval('body', b => b.className === 'empty')));
  await look('5-welcome');
} catch (e) { ok('the test ran to its end', false, e.stack); }
finally { run.last?.kill(); await close().catch(() => {}); await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
console.log(`${good} ok, ${bad} failed`);
process.exit(bad ? 1 : 0);
