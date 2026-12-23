// Plays the agent: takes pictures through the open window and says which models are finished.
// Build first: npm run build. Then: npm run test:agent [folder for pictures]
import { copyFile, cp, mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { allow, cli, close, differ, finish, helpers, ok, open, out, root, run, sleep, temp, until } from './window.mjs';

const work = join(temp, 'Shop models'), at = (...p) => join(work, ...p);
await cp(join(root, 'examples'), work, { recursive: true, filter: f => !f.includes('.asset-review') });
const lamp = 'furniture/desk_lamp.glb', stool = 'furniture/three_legged_stool.glb', crate = 'props/oak_crate.glb';
const left = name => readdir(at('.asset-review', name)).catch(() => []);
/** Ask as the command does, which takes too long to start to keep the app busy with several at once. */
let asked = 0;
async function ask(model, more = {}) {
  const name = `${Date.now()}-${++asked}`, file = kind => at('.asset-review/asks', `${name}.${kind}`);
  await mkdir(at('.asset-review/asks'), { recursive: true });
  await writeFile(file('part'), JSON.stringify({ model, from: null, at: null, light: null, channel: 'final', before: false, draft: null, ...more })); await rename(file('part'), file('json'));
  const answer = JSON.parse(await until(() => readFile(file('answer'), 'utf8').catch(() => ''), 30000) || '{"trouble":"no answer"}');
  for (const kind of ['taken', 'answer']) await rm(file(kind), { force: true });
  return { ...answer, file: at('.asset-review/shots', `${name}.jpg`) };
}

await finish(async () => {
  let page = await open(work);
  let { text, rows, shown, look, pixels, small } = helpers(page);
  const row = id => `[data-id="${id}"]`, visit = async id => { await page.click(`${row(id)} button`); await shown(); };
  const pings = () => page.$$eval('.row .mark.ping', all => all.map(p => p.closest('.row').dataset.id).sort());
  const stages = () => page.$$eval('.row', all => Object.fromEntries(all.map(r => [r.dataset.id.split('/').pop().slice(0, -4), r.querySelector('em').textContent]))), is = async (...want) => { const now = await stages(); return ['desk_lamp', 'three_legged_stool', 'oak_crate'].every((name, i) => now[name] === want[i]); }, bar = () => page.$eval('#work', e => e.hidden ? '' : [...e.children].slice(0, 2).map(c => c.textContent).join(', '));
  const picture = async (id, ...more) => { const a = await run('picture', at(id), ...more), file = /picture: (.+)/.exec(a.text)?.[1]; return { ...a, file, small: file && await small(file) }; };
  const keep = async (name, p) => { if (out && p.file) await copyFile(p.file, join(out, `${name}.jpg`)); };
  await page.waitForSelector('.row'); await until(async () => (await page.$$('.row img')).length === 3, 30000);
  const box = await (await page.$('#canvas')).boundingBox(), mid = [box.x + box.width / 2, box.y + box.height / 2];
  const drag = async (steps = 10, wait = 0) => { await page.mouse.move(...mid); await page.mouse.down(); for (let i = 1; i <= steps; i++) { await page.mouse.move(mid[0] + i * 12, mid[1] + i * 3); if (wait) await sleep(wait); } await page.mouse.up(); };

  // A review of the lamp, turned and in the light of the evening
  await visit(lamp); await page.select('#light', 'dusk'); await drag(); await sleep(700); await page.type('#note', 'Wider.');
  await page.click(`${row(crate)} input`); await page.click('#go'); await until(async () => /Sent/.test(await text('#said')));
  ok('the list says what was sent', await until(() => is('Sent', '', 'Sent')) && await bar() === '', [await stages(), await bar()]);
  const review = (await run('next', work, '--now')).text, sent = await small(/picture: (.+)/.exec(review)[1]);
  ok('the review says how to tell that a model is finished', review.includes(`"${cli}" done "<file>"`), review);
  ok('and how to get a picture', review.includes(`"${cli}" picture "<file>"`), review);

  ok('and what an agent has in its queue', await until(() => is('Next', '', 'In the queue')) && await bar() === 'An agent is at work, 0 of 2 done', [await stages(), await bar()]);

  // Pictures, while the user looks at something else
  await visit(stool); await page.select('#light', 'studio'); await page.click('#frame'); await sleep(700);
  const mine = await pixels(), state = () => page.evaluate(() => [document.querySelector('#title').textContent, document.querySelector('#light').value, document.querySelector('#channel').value, document.querySelector('#note').value].join()), was = await state();
  const asking = picture(lamp); ok('the window says that a picture is taken', await until(async () => /taking a picture/.test(await text('#agent')))); await look('1-notice');
  const same = await asking; await keep('2-same', same);
  ok('a picture comes back', same.code === 0 && (await stat(same.file)).size > 5000, same);
  ok('from the angle and in the light of the review', differ(sent, same.small) < .5 && /dusk light, final channel/.test(same.text), [differ(sent, same.small), same.text]);
  ok('it says how big the model is', /model: from \(.+\) to \(.+\), 7824 triangles/.test(same.text), same.text);
  ok('the window shows what it did', differ(mine, await pixels()) === 0 && await state() === was, [differ(mine, await pixels()), await state()]);
  ok('and the notice goes', await until(async () => !/taking a picture/.test(await text('#agent'))));

  ok('the model that it looks at is the one it works on', await until(() => is('Working on it', '', 'In the queue')) && await bar() === 'Working on Desk lamp, 0 of 2 done', [await stages(), await bar()]);
  ok('with a mark that turns', await page.$eval('.row .mark.on', e => e.getAnimations().some(a => a.playState === 'running'))); await look('5-work');
  await page.click('#list h3 button'); ok('also on a closed group', (await page.$$('#list h3 .mark.on')).length === 1); await page.click('#list h3 button');
  await page.click('#work'); ok('the line above the list goes there', await until(async () => await text('#title') === 'Desk lamp')); await visit(stool);

  const sides = ['front', 'back', 'left', 'right', 'top'], all = await Promise.all(sides.map(async from => { const a = await ask(lamp, { from }); return { ...a, small: a.shot && await small(a.file) }; }));
  ok('several can be asked for at once', all.every(p => p.shot), all.map(p => p.trouble));
  for (const [i, p] of all.entries()) await keep(`3-${sides[i]}`, p);
  ok('every side is another picture', all.every((p, i) => all.every((q, j) => i === j || differ(p.small, q.small) > .5)));
  ok('the front is towards Z', all[0].shot?.view.camera[2] > .3 && all[1].shot?.view.camera[2] < -.3 && all[2].shot?.view.camera[0] < -.3 && all[3].shot?.view.camera[0] > .3, all.map(p => p.shot?.view.camera));
  const near = await picture(lamp, '--from', '-0.3,0.5,0.4', '--at', '0.1,0.35,0', '--light', 'Studio', '--channel', 'wire', '--out', join(temp, 'new/near.jpg')); await keep('4-near', near);
  ok('a point, a light, a channel and a place for it', near.file === join(temp, 'new/near.jpg') && /camera at \(-0\.300, 0\.500, 0\.400\) looking at \(0\.100, 0\.350, 0\.000\), glTF axes, studio light, wire channel/.test(near.text), near);

  // A draft is a file from anywhere. The folder does not change.
  const other = join(temp, 'draft.glb'); await copyFile(at(crate), other);
  const draft = await picture(lamp, '--draft', other), json = JSON.parse((await run('picture', at(lamp), '--draft', other, '--json')).text); await keep('5-draft', draft);
  ok('a draft can be seen before it is saved', differ(draft.small, same.small) > 2 && /4584 triangles/.test(draft.text) && (await rows()).length === 3, draft);
  ok('also in JSON', json.triangles === 4584 && json.view.light === 'dusk' && json.low.length === 3, json);

  for (const [name, args, words] of [
    ['a light that does not exist', [at(lamp), '--light', 'Moon'], /There are Studio; Day; Dusk; Dark/], ['a side that does not exist', [at(lamp), '--from', 'inside'], /front, back/],
    ['a file elsewhere', [other], /opened in Asset Review/], ['an earlier version that was not kept', [at(stool), '--before'], /no earlier version/], ['a broken draft', [at(lamp), '--draft', join(work, 'broken.glb')], /./],
  ]) {
    if (name.includes('broken')) await writeFile(join(work, 'broken.glb'), 'not a model');
    const p = await run('picture', ...args); ok(`${name} is explained`, p.code === 1 && !p.text && words.test(p.err), p);
  }
  await rm(join(work, 'broken.glb')); await until(async () => (await rows()).length === 3);

  // The user moves, picks and compares while pictures are taken
  const old = await readFile(at(lamp)); await copyFile(at(crate), at(lamp)); await sleep(1500);
  const earlier = await picture(lamp, '--before'); ok('the version that was sent can be seen too', differ(earlier.small, sent) < .5 && /7824 triangles/.test(earlier.text), [differ(earlier.small, sent), earlier.text]);
  await writeFile(at(lamp), old); await sleep(1500);
  const front = async () => { const a = await ask(stool, { from: 'front' }); return { ...a, small: a.shot && await small(a.file) }; }, calm = await front();
  let taken = 0;
  const busy = Promise.all([1, 2, 3, 4].map(() => front().then(p => { taken++; return p; })));
  await page.click('#turn'); let turns = 0;
  for (; taken < 4 && turns < 60; turns++) { await drag(15, 16); await page.select('#light', ['dark', 'day'][turns % 2]); await page.select('#channel', ['normal', 'final'][turns % 2]); await visit([crate, lamp][turns % 2]); }
  const during = await busy; await page.click('#turn'); await page.select('#channel', 'final'); await page.select('#light', 'studio');
  ok('whatever the user does, the picture is the same', turns > 1 && turns < 60 && during.every(p => p.shot && differ(p.small, calm.small) === 0), [turns, during.map(p => p.trouble ?? differ(p.small, calm.small))]);
  ok('nothing is left behind', await until(async () => (await left('asks')).length === 0), await left('asks'));

  // Pings, with the stool on screen
  await visit(stool);
  ok('no model is ready yet', (await pings()).length === 0 && await page.$eval('#ready', e => e.hidden));
  const says = await run('done', at(crate)); ok('the command warns about a file that is still the old one', /crate\.glb is ready/.test(says.text) && /still the one that was sent/.test(says.text), says);
  ok('a finished model gets a ping', await until(async () => (await pings()).join() === crate), await pings());
  ok('that blinks', await page.$eval('.mark.ping', e => e.getAnimations({ subtree: true }).some(a => a.playState === 'running' && a.effect.getTiming().iterations === Infinity)));
  ok('and counts', await until(async () => /1 of 2 done$/.test(await bar())) && (await stages()).oak_crate === 'Ready to review', [await bar(), await stages()]);
  await writeFile(at(lamp), Buffer.concat([old])); await run('done', at(lamp), at(stool));
  ok('so do all the others', await until(async () => (await pings()).length === 3) && await text('#ready') === '3 ready to review', await text('#ready'));
  const beat = await page.$eval('.mark.ping', e => e.getAnimations({ subtree: true })[0].startTime); await sleep(2000);
  ok('it keeps its beat', await page.$eval('.mark.ping', e => e.getAnimations({ subtree: true })[0].startTime) === beat);
  ok('the work is over when all are finished', await until(async () => await bar() === '') && /No agent/.test(await text('#agent')), await bar());
  for (const name of ['light', 'dark']) { await page.click(`#theme input[value=${name}] + span`); await sleep(500); await look(`6-pings-${name}`); } await page.click('#theme input[value=auto] + span');
  ok('looking at the list does not take it away', (await pings()).length === 3);
  await page.mouse.move(...mid); await page.mouse.down(); await page.mouse.up(); ok('touching the model on screen does', await until(async () => (await pings()).join() === [lamp, crate].join()), await pings());
  await visit(crate); ok('and so does picking one', await until(async () => (await pings()).join() === lamp), await pings());
  await page.click('#list h3 button'); ok('a closed group shows that it holds one', (await page.$$('#list h3 .mark.ping')).length === 1 && (await pings()).length === 0); await look('7-closed');
  await page.reload(); await page.waitForSelector('.row'); ok('it is still there the next time', await until(async () => (await page.$$('#list h3 .mark.ping')).length === 1)); await page.click('#list h3 button'); await shown();
  ok('starting the app is not looking', (await pings()).join() === lamp, await pings());
  await visit(crate); await page.click('#ready'); ok('the count goes to the next one', await until(async () => await text('#title') === 'Desk lamp' && (await pings()).length === 0) && await page.$eval('#ready', e => e.hidden));

  // An agent that never says so, and waits for the next review
  await shown(); await page.type('#note', 'Again.'); await page.click('#go'); await until(async () => /Sent/.test(await text('#said'))); await run('next', work, '--now');
  const ago = minutes => new Date(Date.now() - minutes * 60_000), reviews = (await left('done')).sort().reverse();
  for (const [i, f] of reviews.entries()) await utimes(at('.asset-review/done', f), ago(21 + 60 * i), ago(21 + 60 * i));
  await utimes(at(lamp), ago(20), ago(20)); await writeFile(at('.asset-review/working'), JSON.stringify({ id: lamp, at: +ago(20) }));
  ok('an agent that does nothing for long is not at work', await until(async () => /^No sign of work for 20 minutes/.test(await bar())) && /No agent/.test(await text('#agent')) && (await stages()).desk_lamp === 'Last worked on', [await bar(), await stages()]);
  await writeFile(at(lamp), await readFile(at(crate))); ok('until it saves something', await until(async () => await bar() === 'Working on Desk lamp, 0 of 1 done'), await bar()); await sleep(1500); ok('a change alone is no ping, because it may be half done', (await pings()).length === 0, await pings());
  const waits = run('next', work); ok('waiting for the next review is', await until(async () => (await pings()).join() === lamp) && await bar() === '', [await pings(), await bar()]);
  await visit(lamp); await page.type('#note', 'And again.'); await page.click('#go'); ok('and the review arrives', (await waits).code === 0);
  await run('done', at(lamp)); await until(async () => (await pings()).length === 1); await visit(lamp); await run('done', at(lamp)); await until(async () => (await pings()).length === 1);
  await page.click('#final'); ok('a final model has no ping', await until(async () => (await pings()).length === 0 && !!(await page.$(`${row(lamp)} .lock`)))); ok('nor gets one', /is final/.test((await run('done', at(lamp))).err));

  // The window may only answer what was asked
  const call = (cmd, args) => page.evaluate((c, a) => window.__TAURI_INTERNALS__.invoke(c, a).then(() => 'allowed', e => String(e)), cmd, args);
  for (const name of ['', '../final', '1-1']) ok(`cannot read the draft "${name}"`, await call('read_draft', { name }) !== 'allowed');
  ok('cannot answer what nobody asked', await call('answer_ask', { name: '1-1', trouble: 'x' }) !== 'allowed');
  await close();
  const nobody = await run('picture', at(stool)); ok('says so when the app is closed', nobody.code === 1 && /No app answers/.test(nobody.err), nobody);
}, () => run.last?.kill());
