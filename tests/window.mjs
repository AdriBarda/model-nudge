// Starts the real window on Windows, where WebView2 can be reached by a debugger, and counts what is right.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

if (process.platform !== 'win32') { console.log('This test needs WebView2, which only exists on Windows.'); process.exit(0); }
export const root = resolve(import.meta.dirname, '..'), out = process.argv[2] && resolve(process.argv[2]);
export const app = join(root, 'target/release/asset-review-app.exe'), cli = join(root, 'target/release/asset-review.exe');
export const temp = await mkdtemp(join(tmpdir(), 'asset-review-test-')), port = 9300 + Math.floor(Math.random() * 500);
if (out) await mkdir(out, { recursive: true });

let good = 0, bad = 0;
export const ok = (name, yes, seen = '') => { yes ? good++ : bad++; if (!yes) console.log(`FAIL ${name}`, seen); };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const until = async (test, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await test(); if (v || Date.now() > end) return v; await sleep(60); } };
/** `error` matches what a page may throw. `console` collects the messages it may write, when set to a list. */
export const allow = { error: null, console: null, words: /(?:)/ };

let program, browser;
export async function open(...args) {
  // Its own profile: the test neither sees nor touches the settings of the installed app.
  program = spawn(app, args, { env: { ...process.env, ASSET_REVIEW_CONFIG: join(temp, 'config'), WEBVIEW2_USER_DATA_FOLDER: join(temp, 'web'), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` }, stdio: 'inherit' });
  browser = await until(() => puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null), 30000);
  const page = await until(async () => (await browser.pages()).find(p => /tauri/.test(p.url())));
  page.on('pageerror', e => { if (!allow.error?.test(e.message)) ok('no error in the window', false, e.message); });
  page.on('console', m => { if (m.type() !== 'error') return; if (allow.console && allow.words.test(m.text())) allow.console.push(m.text()); else ok('nothing on the console', false, m.text()); });
  return page;
}
export const stop = async kill => { await browser?.disconnect(); const gone = new Promise(r => program.once('exit', r)); kill(); await gone; await sleep(400); };
export const close = () => stop(() => program.kill());
/** As the button in the frame of the window does it. */
export const quit = () => stop(() => spawn('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${program.pid}).CloseMainWindow()`], { stdio: 'ignore' }));

export const helpers = page => {
  const text = s => page.$eval(s, e => e.textContent), facts = () => page.$$eval('#facts dd', all => all.map(d => d.textContent));
  return {
    text, facts,
    rows: () => page.$$eval('.row', all => all.map(r => r.dataset.id)),
    shown: () => until(async () => (await facts()).length > 2),
    look: async name => { if (out) await page.screenshot({ path: join(out, `${name}.png`) }); },
    pixels: () => page.$eval('#canvas', c => { const s = document.createElement('canvas'); s.width = s.height = 64; const x = s.getContext('2d'); x.drawImage(c, 0, 0, 64, 64); return [...x.getImageData(0, 0, 64, 64).data]; }),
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
