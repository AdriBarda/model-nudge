// Shows a crate in a look written for the test, then breaks the look in several ways.
// Build first: npm run build. Then: npm run test:look [folder for pictures]
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { allow, cli, finish, helpers, ok, open, root, sleep, temp, until } from './window.mjs';

const work = join(temp, 'Look'), at = (...p) => join(work, ...p), log = () => readFile(at('.model-nudge/look.log'), 'utf8').catch(() => '');
await mkdir(at('look'), { recursive: true });
await cp(join(root, 'tests/models/gltf'), at('gltf'), { recursive: true });
await cp(join(root, 'examples/furniture'), at('furniture'), { recursive: true }).catch(() => {});
await writeFile(at('look/sky.glsl'), 'vec3 sky(vec3 d) { return tone; }');
await writeFile(at('look/ground.glsl'), 'void surface(inout Surface s) { s.color = vec3(0.); s.glow = vec3(0., 1., 0.); }');
await writeFile(at('look/paint.glsl'), 'vec3 move(vec3 p, vec3 w) { return p + vec3(0., .2 * sin(time * 6.), 0.); }\nvoid surface(inout Surface s) { s.color = vec3(0.); s.glow = vec3(0., 0., 1.); }');
await writeFile(at('look/plain.glsl'), 'vec3 picture(vec3 c, vec2 uv) { return c; }');
const look = { picture: 'plain.glsl', sky: 'sky.glsl', around: 0, grounds: [{ shader: 'ground.glsl', color: '#000000' }], materials: [{ models: ['crate'], shader: 'paint.glsl' }], values: { tone: '#ff0000' }, lights: [{ name: 'Red sky' }, { name: 'White sky', around: 1, values: { tone: '#ffffff' } }] };
const write = more => writeFile(at('look/look.json'), JSON.stringify({ ...look, ...more }));
await write();

await finish(async () => {
  allow.console = [];
  const page = await open(work), { text, shown, look: snap, pixels, gap, compare, revive } = helpers(page);
  await page.waitForSelector('.row');
  const crate = async () => { await page.click('[data-id="gltf/crate.gltf"] button'); await shown(); await sleep(400); };
  /** How much of the picture is of each colour. */
  const colours = async () => {
    const p = await pixels(), n = { red: 0, green: 0, blue: 0, white: 0 };
    for (let i = 0; i < p.length; i += 4) { const [r, g, b] = p.slice(i, i + 3).map(v => v > 200), low = p.slice(i, i + 3).filter(v => v < 60).length; if (r && g && b) n.white++; else if (low === 2) n[r ? 'red' : g ? 'green' : b ? 'blue' : 'none']++; }
    return n;
  };
  const light = async name => { const v = await page.$$eval('#light option', (all, n) => all.find(o => o.textContent === n)?.value, name); await page.select('#light', v); await sleep(500); };

  await crate();
  ok('an unsaid look is not used', await page.$eval('#light', e => e.value) === 'studio');
  ok('the copied text says where to start', execFileSync(cli, ['look', work], { encoding: 'utf8' }).includes(at('look', 'look.json')));
  await writeFile(at('model-nudge.json'), '{ "look": "look/look.json" }');
  ok('takes a new look by itself', await until(() => page.$eval('#light', e => e.selectedOptions[0].textContent === 'Red sky')), await text('#said'));
  ok('and says that it works', await until(async () => (await log()).startsWith('The look works')), await log());
  ok('with a picture', (await stat(at('.model-nudge/look.jpg')).catch(() => ({ size: 0 }))).size > 1000);
  await crate(); await snap('look');
  const red = await colours(); ok('draws the sky, the ground and the material', red.red > 100 && red.green > 500 && red.blue > 100, red);
  ok('the floor is that of the look', await page.$eval('#floor', e => e.selectedOptions[0].textContent) === 'From the look');
  await page.click('#photo'); await sleep(400); const photo = await page.$eval('#sheet canvas', c => [[.25, .25], [.48, .02], [.02, .48]].map(([x, y]) => c.getContext('2d').getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data[3]));
  ok('a photo without a background has the model and not what the look puts around it', photo[0] === 255 && photo[1] < 8 && photo[2] < 8, photo); await snap('look-photo'); await page.click('#photo'); await sleep(300);
  const a = await pixels(); await sleep(400); const b = await pixels(); ok('it moves', a.some((v, i) => Math.abs(v - b[i]) > 60));
  await light('White sky'); const white = await colours(); ok('a light has values of its own', white.white > 100 && !white.red, white);
  await page.select('#channel', 'color'); await sleep(300); const bare = await colours(); ok('channels show the model as it is', !bare.green && bare.blue < 600, bare);
  await page.select('#channel', 'final'); await light('Studio'); const studio = await colours(); ok('the lights of the app leave the look out', !studio.green && !studio.white, studio);
  ok('and have the grid again', await page.$eval('#floor', e => e.selectedOptions[0].textContent) === 'Grid');
  await light('Red sky');

  await cp(join(root, 'tests/models/vrm/crate.vrm'), at('crate.vrm')); await until(() => page.$('[data-id="crate.vrm"]'));
  await page.click('[data-id="crate.vrm"] input'); await page.click('#go'); await until(async () => /Sent/.test(await text('#said'))); execFileSync(cli, ['next', '--now', work]);
  const twin = await readFile(at('crate.vrm')); twin.write('khronos', twin.indexOf('Khronos')); await writeFile(at('crate.vrm'), twin);   // another version that looks the same
  await page.click('[data-id="crate.vrm"] button'); await until(() => page.$eval('#compare', e => !e.hidden)); await compare(); await snap('look-compare');
  const gaps = []; for (let i = 0; i < 8; i++) { gaps.push(await gap()); await sleep(70); }
  ok('two versions move together in a look', gaps.every(g => g < .01), gaps);
  await light('White sky'); const lit = await gap(); await revive(); const anew = await gap(); ok('also after the graphics card started anew', lit < .01 && anew < .01, [lit, anew]); await light('Red sky');
  await crate(); ok('and one is left after', !(await page.$('#split canvas')));

  await writeFile(at('look/sky.glsl'), 'vec3 sky(vec3 d) {\n  return tone * nothing;\n}');
  ok('a mistake names the file and the line', await until(async () => /sky\.glsl:2:.*nothing/.test(await log())), await log());
  ok('and the window says it', /sky\.glsl:2/.test(await text('#said')), await text('#said'));
  ok('without an old picture', !await stat(at('.model-nudge/look.jpg')).catch(() => null));
  await writeFile(at('look/sky.glsl'), 'vec3 sky(vec3 d) { return tone; }');
  ok('it recovers', await until(async () => (await log()).startsWith('The look works')), await log()); await sleep(300);
  const again = await colours(); ok('and draws again', again.red > 100 && again.green > 500, again);
  await write({ sky: 'gone.glsl' }); ok('a missing file is named', await until(async () => /"gone\.glsl" is not next to the look/.test(await log())), await log());
  ok('the light goes back to the studio', await page.$eval('#light', e => e.value) === 'studio');
  await writeFile(at('look/look.json'), '{'); ok('broken JSON is explained', await until(async () => /look\.json is not valid/.test(await log())), await log());
  ok('the models are still there', (await page.$$('.row')).length > 0);
  await write(); ok('and it comes back in its light', await until(() => page.$eval('#light', e => e.selectedOptions[0].textContent === 'Red sky')));
  await page.type('#note', 'Rounder'); await page.click('#go'); await until(async () => /Sent/.test(await text('#said')));
  ok('a review names the light', /Red sky light/.test(execFileSync(cli, ['next', '--now', work], { encoding: 'utf8' })));
});
