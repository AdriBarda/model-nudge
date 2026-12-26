// Starts the real window on Windows, where WebView2 can be reached by a debugger, and counts what is right.
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

if (process.platform !== 'win32') { console.log('This test needs WebView2, which only exists on Windows.'); process.exit(0); }
export const root = resolve(import.meta.dirname, '..'), out = process.argv[2] && resolve(process.argv[2]);
export const app = join(root, 'target/release/model-nudge-app.exe'), cli = join(root, 'target/release/model-nudge.exe');
export const temp = await mkdtemp(join(tmpdir(), 'model-nudge-test-')), port = 9300 + Math.floor(Math.random() * 500);
/** Where the app puts deleted files here, so that none ends up in the real recycle bin. */
export const bin = join(temp, 'bin');
await mkdir(bin);
if (out) await mkdir(out, { recursive: true });

let good = 0, bad = 0;
export const ok = (name, yes, seen = '') => { yes ? good++ : bad++; if (!yes) console.log(`FAIL ${name}`, seen); };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const until = async (test, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await test(); if (v || Date.now() > end) return v; await sleep(60); } };
/** `error` matches what a page may throw. `console` collects the messages it may write, when set to a list. */
export const allow = { error: null, console: null, words: /(?:)/ };

let program, browser;
export async function open(...args) {
  // A window that others cover stops drawing, and then a test waits for ever. These options keep it going.
  const covered = '--disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding';
  // Its own profile: the test neither sees nor touches the settings of the installed app.
  const env = { ...process.env, MODEL_NUDGE_CONFIG: join(temp, 'config'), MODEL_NUDGE_BIN: bin, WEBVIEW2_USER_DATA_FOLDER: join(temp, 'web'), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} ${covered}` };
  // An antivirus may try out a program that was just built before it lets it start. That copy can take the port away from the real one.
  for (let left = 3; ; left--) {
    program = spawn(app, args, { env, stdio: 'inherit' });
    browser = await until(() => puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null), 20000);
    if (browser) break;
    const how = program.exitCode === null ? 'runs, but nobody answers on its port' : `ended with ${program.exitCode}`;
    if (left === 1) throw new Error(`the app ${how}`);
    console.log(`note: the app ${how}. Starting it again`);
    await close();
  }
  const page = await until(async () => (await browser.pages()).find(p => /tauri/.test(p.url())));
  page.on('pageerror', e => { if (!allow.error?.test(e.message)) ok('no error in the window', false, e.message); });
  page.on('console', m => { if (m.type() !== 'error') return; if (allow.console && allow.words.test(m.text())) allow.console.push(m.text()); else ok('nothing on the console', false, m.text()); });
  return page;
}
export async function close() { if (!program || program.exitCode !== null || program.signalCode) return; await browser?.disconnect(); const gone = new Promise(r => program.once('exit', r)); program.kill(); await gone; await sleep(400); }

/** Run the command of the agents. */
export const run = (...args) => new Promise(done => { run.last = execFile(cli, args, { encoding: 'utf8' }, (e, text, err) => done({ code: e ? e.code : 0, text, err })); });

export const helpers = page => {
  const text = s => page.$eval(s, e => e.textContent), facts = () => page.$$eval('#facts dd', all => all.map(d => d.textContent));
  return {
    text, facts,
    rows: () => page.$$eval('.row', all => all.map(r => r.dataset.id)),
    /** What the bar for several models says and offers, or nothing when it is away. */
    several: () => page.$eval('#several', e => e.hidden ? '' : [e.querySelector('p').textContent, ...[...e.querySelectorAll(':scope > div button')].filter(b => !b.hidden && b.textContent.trim()).map(b => b.disabled ? `(${b.textContent})` : b.textContent)].join(', ')),
    /** Do something in the menu for what is around the model. */
    scene: async act => { await page.click('#scenes'); await act(); await page.click('#scenes'); },
    held: async (key, act) => { await page.keyboard.down(key); await act(); await page.keyboard.up(key); },
    lit: () => page.$$eval('.row.now, .row.also', all => all.map(r => r.dataset.id.replace(/.*\//, '')).join()),
    shown: () => until(async () => (await facts()).length > 2),
    look: async name => { if (out) await page.screenshot({ path: join(out, `${name}.png`) }); },
    pixels: () => page.$eval('#canvas', c => { const s = document.createElement('canvas'); s.width = s.height = 64; const x = s.getContext('2d'); x.drawImage(c, 0, 0, 64, 64); return [...x.getImageData(0, 0, 64, 64).data]; }),
    /** A picture from the disk, as small as `pixels`. */
    small: async file => page.evaluate(async url => { const i = new Image(); i.src = url; await i.decode(); const s = document.createElement('canvas'); s.width = s.height = 64; const x = s.getContext('2d'); x.drawImage(i, 0, 0, 64, 64); return [...x.getImageData(0, 0, 64, 64).data]; }, `data:image/jpeg;base64,${await readFile(file, 'base64')}`),
    /** How much the two halves of a comparison differ, in the same instant. */
    gap: () => page.evaluate(() => {
      const [a, b] = ['#canvas', '#split canvas'].map(q => { const s = document.createElement('canvas'); s.width = s.height = 64; const x = s.getContext('2d'); x.drawImage(document.querySelector(q), 0, 0, 64, 64); return x.getImageData(0, 0, 64, 64).data; });
      return a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
    }),
    /** The graphics card starts anew under the main view, as after a problem with its driver. */
    revive: async () => { await page.evaluate(() => new Promise(done => { const c = document.querySelector('#canvas'), it = c.getContext('webgl2').getExtension('WEBGL_lose_context'); c.addEventListener('webglcontextlost', () => setTimeout(() => it.restoreContext(), 100), { once: true }); c.addEventListener('webglcontextrestored', done, { once: true }); it.loseContext(); })); await sleep(500); },
    compare: async () => { await page.click('#compare'); await until(() => page.$('#split:not([hidden]) canvas')); await sleep(300); },
  };
};
export const differ = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;

export async function finish(work, ...also) {
  try { await work(); } catch (e) { ok('the test ran to its end', false, e.stack); }
  for (const f of also) f();
  await close().catch(() => {});
  await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  console.log(`${good} ok, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}
