import { desk, sourceOf, type Ask, type Floors, type Folder, type Model, type Shot, type Skies, type Status } from './desk';
import { Drafts } from './drafts';
import { LIGHTS } from './lights';
import { Split } from './split';
import { theme, type Theme } from './theme';
import { Thumbs } from './thumbs';
import { CHANNELS, View, type Facts } from './view';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const note = $<HTMLTextAreaElement>('note'), search = $<HTMLInputElement>('search');
const why = (e: unknown) => e instanceof Error ? e.message : String(e);

function make<K extends keyof HTMLElementTagNameMap>(tag: K, set: Partial<HTMLElementTagNameMap[K]> = {}, ...inside: (Node | string)[]) {
  const e = document.createElement(tag);
  Object.assign<object, object>(e, set);
  e.append(...inside);
  return e;
}

const view = await View.open($<HTMLCanvasElement>('canvas'), theme.shown).catch(e => {
  button('start').hidden = true;
  $('wrong').textContent = why(e);
  throw e;
});
const pictures = new Map<string, string>();   // thumbnails by model id
let folder: Folder | null = null, drafts = new Drafts(''), current: Model | null = null, sending = false;
let onScreen: Model | null = null;   // the model whose picture has arrived
let latest: Facts | null = null, earlier: Facts | null = null;   // of the model on screen, and of the version it is compared with
const key = (m: Model) => `${m.id}|${m.modified}|${m.bytes}`;
const isFinal = (id: string) => folder?.finals.includes(id) ?? false;
const isFavourite = (id: string) => folder?.favourites.includes(id) ?? false;
const ready = () => folder ? drafts.items(folder.models.map(m => m.id).filter(id => !isFinal(id))) : [];

const thumbs = new Thumbs((id, url) => {
  pictures.set(id, url);
  $('list').querySelector(`[data-id="${CSS.escape(id)}"] .pic`)?.replaceWith(make('img', { className: 'pic', src: url, alt: '' }));
}, () => view.busy);

// ---- list

let liked = false;   // whether the list only shows favourites

function drawList() {
  const list = $('list'), words = search.value.toLowerCase().split(/\s+/).filter(Boolean), at = list.scrollTop;
  const shown = (folder?.models ?? []).filter(m => (!liked || isFavourite(m.id)) && words.every(w => `${m.id} ${m.title}`.toLowerCase().includes(w)));
  list.replaceChildren();
  const groups = new Map<string, Model[]>(), closed = words.length ? new Set<string>() : folded();   // a search looks inside closed groups
  for (const m of shown) groups.set(m.group, [...groups.get(m.group) ?? [], m]);
  for (const [name, models] of groups) {
    const title = name || (list.childElementCount ? 'Other' : ''), open = !title || !closed.has(name);
    if (title) list.append(make('h3', {}, make('button', { ariaExpanded: String(open), onclick: () => fold(name) }, make('span', {}, title), make('small', {}, String(models.length)))));
    if (open) list.append(...models.map(drawRow));
  }
  if (!shown.length) list.append(make('p', {}, folder?.models.length ? liked && !words.length ? 'There are no favourites yet. Click the heart of a model to add it.' : 'Nothing matches.' : 'There are no models in this folder yet. They appear here as soon as they are saved.'));
  list.scrollTop = at;
  markRow();
  markReady();
}

/** The models chosen in the list along with the one on screen, which always is one of them. */
const others = new Set<string>();
const chosen = () => (folder?.models ?? []).filter(m => m.id === current?.id || others.has(m.id));

function choose(models: Model[]) {
  if (!models.length) return;
  const stays = models.some(m => m.id === current?.id), now = stays ? current! : models[0];
  others.clear();
  for (const m of models) if (m.id !== now.id) others.add(m.id);
  if (stays) { markRow(); drawPanel(); } else void show(now);
}

/** The models that the list shows now, without those in closed groups. */
const listed = () => [...$('list').querySelectorAll<HTMLElement>('.row')].flatMap(r => folder?.models.find(m => m.id === r.dataset.id) ?? []);

/** A click goes to a model. With Ctrl it adds the model to the chosen ones or takes it out, and with Shift it chooses all from the one on screen to this one. */
function click(m: Model, e: MouseEvent) {
  const rows = listed(), from = rows.findIndex(x => x.id === current?.id), to = rows.indexOf(m);
  if (e.shiftKey && from >= 0) choose(rows.slice(Math.min(from, to), Math.max(from, to) + 1));
  else if (e.shiftKey || e.ctrlKey || e.metaKey) { const now = chosen(); choose(now.includes(m) ? now.filter(x => x !== m) : [...now, m]); }
  else visit(m);
}

function drawRow(m: Model) {
  const url = pictures.get(m.id), fixed = isFinal(m.id);
  const pic = url ? make('img', { className: 'pic', src: url, alt: '' }) : make('i', { className: 'pic' });
  const row = make('div', { className: 'row' }, make('button', { title: m.id, onclick: e => click(m, e) }, pic, make('span', {}, m.title, make('em')), ...(mixed() ? [make('small', {}, m.format)] : [])), drawHeart(m));
  row.dataset.id = m.id;
  if (!fixed) {
    const box = make('input', { type: 'checkbox', checked: drafts.has(m.id), ariaLabel: `Review ${m.title}` });
    box.onchange = () => pick(m, box.checked);
    row.append(make('label', { title: 'Add to the review' }, box));
  }
  else row.append(make('i', { className: 'lock', role: 'img', title: 'Final', ariaLabel: 'Final' }));
  return row;
}

function drawHeart(m: Model) {
  const on = isFavourite(m.id);
  const like = async () => {
    await favour([m]);
    $('list').querySelector<HTMLElement>(`[data-id="${CSS.escape(m.id)}"] .like`)?.focus();   // the list was drawn again
  };
  return make('button', { className: 'like', role: 'checkbox', ariaChecked: String(on), ariaLabel: `Favourite ${m.title}`, title: `${on ? 'Remove from' : 'Add to'} favourites. H does it for all chosen models`, onclick: like }, make('i', { className: on ? 'heart on' : 'heart' }));
}

/** Make these models favourites or, when all of them are, stop it. */
async function favour(models: Model[]) {
  const ids = models.map(m => m.id);
  if (!ids.length) return;
  try { drawStatus(await desk.favourite(ids, !ids.every(isFavourite))); } catch (e) { say(why(e)); }
}

/** The list only names the formats when there are several. */
const mixed = () => new Set(folder?.models.map(m => m.format)).size > 1;

/** The groups that are closed, remembered for each folder. */
function folded() {
  try { return new Set<string>(JSON.parse(localStorage.getItem(`closed:${folder?.root}`) ?? '[]')); } catch { return new Set<string>(); }
}

function fold(name: string) {
  const closed = folded();
  if (!closed.delete(name)) closed.add(name);
  localStorage.setItem(`closed:${folder?.root}`, JSON.stringify([...closed]));
  if (search.value) search.value = '';
  drawList();
  [...$('list').querySelectorAll<HTMLElement>('h3 button')].find(b => b.firstChild?.textContent === (name || 'Other'))?.focus();   // the list was drawn again
}

function markRow(follow = false) {
  for (const row of $('list').querySelectorAll<HTMLElement>('.row')) {
    const now = row.dataset.id === current?.id;
    row.classList.toggle('now', now);
    row.classList.toggle('also', others.has(row.dataset.id!));
    if (now || others.has(row.dataset.id!)) row.firstElementChild?.setAttribute('aria-description', 'Selected'); else row.firstElementChild?.removeAttribute('aria-description');
    if (now) row.firstElementChild?.setAttribute('aria-current', 'true'); else row.firstElementChild?.removeAttribute('aria-current');
    if (now && follow) row.scrollIntoView({ block: 'nearest' });
  }
}

// ---- finished by an agent

/** An agent that has done nothing for this long may have stopped. */
const LOST = 15 * 60_000;
const lost = () => !!folder && folder.work.quiet > LOST;
const minutes = (ms: number) => ms < 5_400_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 3_600_000)} hours`;

/** Where a model is on its way through an agent, and what the list says about it. */
type Stage = 'ping' | 'on' | 'wait' | '';
function stageOf(m: Model): [Stage, string] {
  const { on, queue, sent } = folder!.work, at = queue.indexOf(m.id);
  if (isReady(m)) return ['ping', 'Ready to review'];
  if (isFinal(m.id)) return ['', ''];
  if (sent.includes(m.id)) return ['wait', 'Sent'];
  if (at < 0) return ['', ''];
  if (m.id === on) return lost() ? ['wait', 'Last worked on'] : ['on', 'Working on it'];
  return ['wait', !on && !at && !lost() ? 'Next' : 'In the queue'];
}

const isReady = (m: Model) => !!folder?.ready.includes(m.id) && !isFinal(m.id);

/** Show how far every model is, in its row and on closed groups, and above the list how far the agent is and what is ready. */
function markReady() {
  if (!folder) return;
  const stages = new Map(folder.models.map(m => [m.id, stageOf(m)])), groups = new Map<string, Set<Stage>>();
  for (const m of folder.models) { const g = m.group || 'Other'; groups.set(g, (groups.get(g) ?? new Set()).add(stages.get(m.id)![0])); }
  const mark = (at: Element, stage: Stage, name = '') => {
    const old = at.querySelector('.mark');
    if (old?.classList.contains(stage)) return;   // one that stays keeps its beat
    old?.remove();
    if (stage) at.append(make('i', { className: `mark ${stage}`, ...(name ? { role: 'img', title: name, ariaLabel: name } : {}) }));
  };
  for (const row of $('list').querySelectorAll<HTMLElement>('.row')) {
    const [stage, words] = stages.get(row.dataset.id!) ?? ['', ''], line = row.querySelector('em')!;
    mark(row.firstElementChild!, stage);
    if (line.textContent !== words) line.textContent = words;
    line.className = stage;
  }
  const names: [Stage, string][] = [['ping', 'Has models ready to review'], ['on', 'Has the model that is being worked on'], ['wait', 'Has models that wait for an agent']];
  for (const head of $('list').querySelectorAll('h3 button')) {
    const found = head.ariaExpanded === 'false' ? names.find(([s]) => groups.get(head.firstChild!.textContent!)?.has(s)) : undefined;
    mark(head, ...(found ?? ['', ''] as [Stage, string]));
  }
  const ready = folder.models.filter(isReady).length, { queue, on, total, done, quiet } = folder.work;
  button('ready').hidden = !ready;
  button('ready').textContent = `${ready} ready to review`;
  const box = button('work'), [what, count, bar] = box.children as unknown as [HTMLElement, HTMLElement, HTMLProgressElement];
  box.hidden = !queue.length;
  what.textContent = lost() ? `No sign of work for ${minutes(quiet)}` : on ? `Working on ${folder.models.find(m => m.id === on)?.title ?? on}` : 'An agent is at work';
  count.textContent = `${done} of ${total} done`;
  bar.max = total || 1;
  bar.value = done;
}

/** The user looked at a model, so its ping goes. */
function see(m: Model | null) {
  if (!folder || !m || !isReady(m)) return;
  folder.ready = folder.ready.filter(id => id !== m.id);
  markReady();
  desk.see(m.id).then(drawStatus, () => {});
}

/** The user picks a model. */
function visit(m: Model) { others.clear(); see(m); void show(m); }

button('work').onclick = () => {
  const { on, queue } = folder!.work, m = folder!.models.find(m => m.id === (on ?? queue[0]));
  if (m) visit(m);
};
button('ready').onclick = () => {
  const all = folder?.models ?? [], from = all.findIndex(m => m.id === current?.id);
  const next = [...all.slice(from + 1), ...all.slice(0, from + 1)].find(isReady);
  if (next) visit(next);
};
// A model that was on screen when it got ready has been seen once somebody touches it.
for (const kind of ['pointerdown', 'wheel', 'keydown']) for (const id of ['stage', 'panel']) $(id).addEventListener(kind, () => { if (current?.id === onScreen?.id) see(current); }, { capture: true, passive: true });

// ---- model on screen

const size = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
function measure({ x, y, z }: { x: number; y: number; z: number }, unit: boolean) {
  if (!unit) return `${[x, y, z].map(n => +n.toPrecision(4)).join(' × ')}, no unit`;   // the file does not say
  const metres = Math.max(x, y, z) >= 1;
  return `${[x, y, z].map(n => metres ? n.toFixed(2) : (n * 100).toFixed(1)).join(' × ')} ${metres ? 'm' : 'cm'}`;
}

function rowsOf(f: Facts | null, bytes: number) {
  const rows: [string, string][] = f ? [
    ['Triangles', f.triangles.toLocaleString('en')],
    ['Size', measure(f.size, f.unit)],
    ['Textures', f.textures ? `${f.textures}, up to ${f.largest} px` : 'None'],
    ['Materials', String(f.materials)], ['Meshes', String(f.meshes)],
    ...(f.clips ? [['Animations', String(f.clips)] as [string, string]] : []),
    ...(f.missing.length ? [['Missing files', f.missing.join(', ')] as [string, string]] : []),
  ] : [];
  return new Map([...rows, ['File size', size(bytes)]]);
}

function drawFacts(m: Model, f: Facts | null) {
  latest = f;
  const now = rowsOf(f, m.bytes), was = beforeOf(m), old = f && was && earlier ? rowsOf(earlier, was.bytes) : now;
  for (const k of old.keys()) if (!now.has(k)) now.set(k, 'None');   // such as an animation that got lost
  const both = (k: string, v: string) => old.get(k) === v ? [v] : [make('span', {}, `${old.get(k) ?? 'None'} →`), ' ', make('span', {}, v)];
  $('facts').replaceChildren(...[...now].flatMap(([k, v]) => [make('dt', {}, k), make('dd', {}, ...both(k, v))]));
}

async function show(m: Model, stay = false) {
  current = m;
  drawCompare();
  $('title').textContent = m.title;
  $('file').textContent = m.id;
  if (!stay) drawFacts(m, null);
  markRow(true);
  drawPanel();
  try {
    const facts = await view.show(key(m), sourceOf(m, folder!.base), stay);
    if (!facts) return;
    onScreen = m;
    drawCompare();
    drawFacts(m, facts);
    $('trouble').hidden = true;
    button('play').hidden = !facts.clips;
    press('play', false);
    const saved = drafts.get(m.id).view;
    if (saved && !stay) await recall(saved, () => current === m);
  } catch (e) {
    if (current !== m) return;
    $('trouble').textContent = `${m.title} could not be opened. ${why(e)}`;
    $('trouble').hidden = false;
  }
}

function clearScreen() {
  current = onScreen = null;
  $('title').textContent = 'No model';
  $('file').textContent = '';
  $('facts').replaceChildren();
  view.clear();
  drawPanel();
}

// ---- before and after

const split = new Split($('split'), $('line'), view);
const beforeOf = (m: Model | null) => (m && folder?.before[m.id]) ?? null;

/** Offer to compare a model that has changed since it was sent, and stop when there is nothing to compare any more. */
function drawCompare() {
  const can = !!current && current.id === onScreen?.id && !!beforeOf(current);
  button('compare').hidden = !can;
  if (!can) uncompare();
  const was = beforeOf(current);
  button('swap').hidden = !was || isFinal(current!.id);
  button('swap').textContent = was?.undone ? 'Take the new version again' : 'Go back to the version before';
  button('swap').title = was?.undone ? 'The version that you went back from' : 'As you last sent it. The new version is kept until you send the model again';
  [...$('line').children].forEach((side, i) => { side.textContent = (was?.undone ? ['Undone', 'Now'] : ['Before', 'After'])[i]; });
}

function uncompare() {
  split.close();
  press('compare', false);
  if (!earlier) return;
  earlier = null;
  if (current) drawFacts(current, latest);
}

async function compare() {
  const m = current, was = beforeOf(m);
  if (!m || !was) return;
  press('compare', true);
  try {
    const facts = await split.open(theme.shown, async (v, still) => {
      await furnish(v);
      if (still()) await v.shine(view.light, skyOf(view.light), desk.sky).catch(() => {});
      return still() ? v.show(`${m.id}|${was.modified}|${was.bytes}`, { ...sourceOf(m, folder!.base), data: () => desk.before(m.id) }, true) : null;
    });
    if (!facts || !current) return;
    earlier = facts;
    drawFacts(current, latest);
  } catch (e) { press('compare', false); say(`The earlier version of ${m.title} could not be opened. ${why(e)}`); }
}

const UNDO = 'I went back to the version from before your last change, and its file is in place again. Undo that change in whatever builds the model too, so that it does not come back.';

const picked = new Map<string, boolean>();   // whether a model was in the review before that note

/** Change places between the version that was sent and the new one, and have a note ready for the agent, which may build the model again. */
async function swap() {
  const m = current, comparing = !!split.view;
  if (!m || !beforeOf(m)) return;
  uncompare();
  button('swap').disabled = true;
  try {
    const undone = !beforeOf(m)!.undone;
    enter(await desk.swap(m.id));
    if (undone) picked.set(m.id, drafts.has(m.id));
    const rest = drafts.get(m.id).note.replace(UNDO, '').trim();
    drafts.set(m.id, { note: undone ? [UNDO, rest].filter(Boolean).join('\n\n') : rest });
    const now = folder!.models.find(x => x.id === m.id);
    if (now) pick(now, undone || (picked.get(m.id) ?? false));
    say(undone ? 'The version before is back. A note tells your agent to undo its change. Send it when you like.' : 'The new version is back.');
    if (comparing && current?.id === m.id) await compare();
  } catch (e) { say(`${m.title} stays as it is. ${why(e)}`); }
  button('swap').disabled = false;
}
button('swap').onclick = () => void swap();

/** These models were sent or approved as they are now, so there is nothing left to compare. */
function settle(ids: string[]) {
  for (const id of ids) delete folder?.before[id];
  if (folder) folder.ready = folder.ready.filter(id => !ids.includes(id));
  markReady();
  drawCompare();
}

button('compare').onclick = () => { if (split.view) uncompare(); else void compare(); };
$('line').addEventListener('wheel', e => $('canvas').dispatchEvent(new WheelEvent('wheel', e)));   // zoom with the pointer on the line too

// ---- review

function pick(m: Model, on: boolean) {
  const draft = drafts.get(m.id);
  drafts.set(m.id, { on, view: draft.view ?? (on && m === current && $('trouble').hidden ? view.shot() : null) });
  if (m.id === current?.id) drawPanel(); else drawSend();
  const box = $('list').querySelector<HTMLInputElement>(`[data-id="${CSS.escape(m.id)}"] input`);
  if (box) box.checked = on;
}

function drawPanel() {
  const fixed = !!current && isFinal(current.id), draft = drafts.get(current?.id ?? ''), all = chosen(), done = all.every(m => isFinal(m.id));
  $('write').hidden = !current || fixed;
  button('final').hidden = !current;
  $('locked').hidden = !fixed;
  button('final').textContent = all.length > 1 ? done ? `Allow changes to ${all.length} models again` : `Mark ${all.length} models as final` : done ? 'Allow changes again' : 'Mark as final';
  if (note.value !== draft.note) note.value = draft.note;
  $('choices').replaceChildren(...(folder?.choices ?? []).map(c => {
    const box = make('input', { type: 'checkbox', checked: draft.choices[c.id] ?? false });
    box.onchange = () => {
      if (!current) return;
      drafts.set(current.id, { choices: { ...drafts.get(current.id).choices, [c.id]: box.checked } });
      if (box.checked && !drafts.has(current.id)) pick(current, true);
    };
    return make('label', {}, box, c.label);
  }));
  button('back').disabled = !draft.view;
  button('pick').textContent = draft.on ? 'Take out of the review' : 'Add to the review';
  drawCompare();
  drawSend();
}

function drawSend() {
  const n = ready().length;
  button('go').disabled = button('copy').disabled = !n || sending;
  button('go').textContent = sending ? 'Sending…' : n ? `Send ${n} ${n === 1 ? 'model' : 'models'}` : 'Nothing to send';
}

function drawStatus(s: Status) {
  if (!folder) return;
  const { finals, favourites, ready, work, listening, queued } = s, marks = (x: Status) => JSON.stringify([x.finals, x.favourites]), changed = marks(s) !== marks(folder);
  Object.assign(folder, { finals, favourites, ready, work, listening, queued });
  const waiting = s.queued ? ` ${s.queued} ${s.queued === 1 ? 'review is' : 'reviews are'} waiting.` : '';
  const busy = !!work.queue.length && !lost();
  $('agent').classList.toggle('on', s.listening || busy);
  $('agent').textContent = snapping ? 'An agent is taking a picture.' : (s.listening ? 'An agent is listening.' : busy ? 'An agent is working on your review. What you send now waits until it is finished.' : 'No agent is listening. Reviews wait in the folder until one asks.') + waiting;
  button('invite').hidden = s.listening || busy;
  if (changed) { drawList(); drawPanel(); } else markReady();
}

/** Give a view off screen the look and the floor in use. */
async function furnish(v: View) {
  await v.setLook(folder!.look, desk.lookModel).catch(() => {});
  await v.setFloor(floor(), desk.floor).catch(() => {});
}

/** A picture of every model from its saved view, taken off screen. */
async function photograph(ids: string[]) {
  const shots: (string | null)[] = [], lens = await View.open(document.createElement('canvas'), 'review', 1);
  lens.resize(1280, 800, 1);
  try {
    await furnish(lens);   // the agent sees the same ground
    for (const id of ids) {
      const m = folder!.models.find(x => x.id === id)!, at = drafts.get(id).view;
      try {
        lens.setChannel('final');
        await lens.show(id, sourceOf(m, folder!.base));
        await lens.shine(at?.light ?? 'studio', skyOf(at?.light), desk.sky).catch(() => lens.setLight('studio'));
        if (at) lens.look(at);
        shots.push(lens.picture(1280, 800));
      } catch { shots.push(null); console.warn(`No picture of ${m.id}`); }   // a broken file can be reviewed too
    }
  } finally { lens.dispose(); }
  return shots;
}

// ---- pictures for an agent

const asks: Ask[] = [], pause = (ms: number) => new Promise(r => setTimeout(r, ms));
let snapping = false;

/** The light that goes by this name, or null. */
function lightOf(name: string) {
  const all = [...folder!.look_trouble ? [] : folder!.look?.lights ?? [], ...folder!.skies, ...Object.entries(LIGHTS).map(([id, l]) => ({ id, title: l.name }))], same = (s: string) => s.toLowerCase() === name.toLowerCase();
  const found = all.find(l => same(l.id) || same(l.title));
  if (!found) throw new Error(`There is no light "${name}". There are ${all.map(l => l.title).join('; ')}`);
  return found.id;
}

const SIDES: Record<string, [number, number]> = { front: [0, 8], back: [180, 8], left: [-90, 8], right: [90, 8], top: [0, 89] };

/** Take one picture in a view of its own. Nothing here touches what the user sees. */
async function snap(lens: View, a: Ask) {
  const m = folder!.models.find(x => x.id === a.model);
  if (!m) throw new Error(`${a.model} is not in the list`);
  const light = a.light ? lightOf(a.light) : folder!.look && !folder!.look_trouble ? folder!.look.lights[0].id : 'studio', source = sourceOf(m, folder!.base);
  lens.setChannel('final');
  const facts = await lens.show(`${m.id}|${a.name}`, a.draft ? { ...source, format: a.draft, data: () => desk.draft(a.name) } : a.before ? { ...source, data: () => desk.before(m.id) } : source);
  await lens.shine(light, skyOf(light), desk.sky);
  if (typeof a.from === 'string') lens.frame(...SIDES[a.from]);
  const now = lens.shot(), view = { light, channel: a.channel, camera: Array.isArray(a.from) ? a.from : now.camera, target: a.at ?? now.target };
  lens.look(view);
  const { min, max } = lens.box!;
  await desk.answer(a.name, lens.picture(1280, 800), { view, low: min.toArray(), high: max.toArray(), triangles: Math.round(facts!.triangles) });
}

/** Take the pictures that agents want, one after the other. */
async function answerAsks() {
  asks.push(...await desk.asks().catch(() => []));
  if (snapping || !asks.length) return;
  snapping = true;
  if (folder) drawStatus(folder);
  const shown = pause(1200);   // long enough to read
  let lens: View | null = null;
  try {
    for (let left = 30; left && view.busy; left--) await pause(100);   // the hand on the mouse goes first, for a while
    lens = await View.open(document.createElement('canvas'), 'review', 1);
    lens.resize(1280, 800, 1);
    await furnish(lens);
    for (let a = asks.shift(); a; a = asks.shift()) {
      const { name } = a;
      await snap(lens, a).catch(e => desk.refuse(name, why(e)).catch(() => {}));
    }
  } catch (e) { for (const a of asks.splice(0)) void desk.refuse(a.name, why(e)).catch(() => {}); }
  finally { lens?.dispose(); }
  await shown;
  snapping = false;
  if (folder) drawStatus(folder);
  if (asks.length) void answerAsks();
}

async function send() {
  const items = ready();
  if (!items.length || sending) return;
  sending = true;
  say('');
  drawSend();
  try {
    const shots = await photograph(items.map(i => i.id));
    drawStatus(await desk.send(items.map((item, i) => ({ ...item, image: shots[i] }))));
    const undo = drafts.clear(items.map(i => i.id));
    settle(items.map(i => i.id));
    say('Sent. ', make('button', { onclick: () => { undo(); say(''); drawList(); drawPanel(); } }, 'Keep the notes'));
  } catch (e) { say(`Not sent. ${why(e)}`); }
  sending = false;
  drawList();
  drawPanel();
}

function say(...what: (Node | string)[]) { $('said').replaceChildren(...what); }

// ---- folder

function enter(f: Folder) {
  const other = f.root !== folder?.root, fresh = other || f.look?.modified !== folder?.look?.modified || f.look_trouble !== folder?.look_trouble;
  folder = f;
  document.body.classList.remove('empty');
  $('project').textContent = f.title;
  $('project').title = f.root;
  if (other) { drafts = new Drafts(f.root); pictures.clear(); others.clear(); current = onScreen = null; search.value = ''; press('liked', liked = false); say(''); }
  drawList();
  drawStatus(f);
  if (other) void lay(floor()?.id ?? null);
  if (fresh) void dress(); else { drawFloor(); drawTools(); }
  const now = f.models.find(m => m.id === current?.id);
  if (!now) { const next = chosen()[0] ?? f.models[0]; if (next) { others.delete(next.id); void show(next); } else clearScreen(); }
  else if (key(now) !== key(current!)) void show(now, true);
  else { current = now; drawPanel(); }
  void thumbs.start(f.models, f.base);
}

async function ask(from: () => Promise<Folder | null>) {
  try { const f = await from(); if (f) enter(f); $('wrong').textContent = ''; }
  catch (e) { if (folder) say(why(e)); else $('wrong').textContent = why(e); }
}

// ---- floor

const underfoot = $<HTMLSelectElement>('floor'), span = $<HTMLInputElement>('size');
const floor = () => folder?.floors.find(f => f.id === localStorage.getItem(`floor:${folder!.root}`)) ?? null;

function drawFloor() {
  const now = floor();
  underfoot.replaceChildren(
    make('option', { value: '' }, folder?.look?.lights.some(l => l.id === view.light) ? 'From the look' : 'Grid'), ...(folder?.floors ?? []).map(f => make('option', { value: f.id }, f.title)),
    make('hr'), make('option', { value: '+' }, 'Choose a file…'), ...(now ? [make('option', { value: '-' }, `Forget ${now.title}`)] : []));
  underfoot.value = now?.id ?? '';
  $('tile').hidden = !now || now.parts[0] === 'model';
  if (now && document.activeElement !== span) span.value = String(now.size);
}

async function lay(id: string | null) {
  if (!folder) return;
  localStorage.setItem(`floor:${folder.root}`, id ?? '');
  drawFloor();
  void split.view?.setFloor(floor(), desk.floor).catch(() => {});
  try { await view.setFloor(floor(), desk.floor); }
  catch (e) {
    say(`${floor()?.title} could not be used as a floor. ${why(e)}`);
    localStorage.removeItem(`floor:${folder.root}`);
    drawFloor();
    void split.view?.setFloor(null, desk.floor);
    await view.setFloor(null, desk.floor);
  }
}

async function floors(from: Promise<Floors | null>) {
  try {
    const answer = await from;
    if (answer && folder) { folder.floors = answer.floors; await lay(answer.chosen); } else drawFloor();
  } catch (e) { say(why(e)); drawFloor(); }
}

underfoot.onchange = () => {
  const now = floor();
  if (underfoot.value === '+') void floors(desk.chooseFloor());
  else if (underfoot.value === '-') { if (now) void floors(desk.removeFloor(now.id)); }
  else void lay(underfoot.value || null);
};
span.oninput = () => {
  const now = floor(), size = span.valueAsNumber;
  if (!now || !(size >= 0.01 && size <= 1000)) return;
  now.size = size;
  view.repeatFloor(size);
  split.view?.repeatFloor(size);
  void desk.sizeFloor(now.id, size).catch(e => say(why(e)));
};
span.onblur = drawFloor;

// ---- light

const lamp = $<HTMLSelectElement>('light'), glow = $<HTMLInputElement>('power');
const skyOf = (id = '') => folder?.skies.find(s => s.id === id) ?? null;

/** Light the models with one of the lights of the app or a sky of the user's own, and remember it. */
async function shine(light: string, keep = true) {
  if (!folder) return;
  const key = `light:${folder.root}`;
  if (keep) localStorage.setItem(key, light);
  try { await view.shine(light, skyOf(light), desk.sky); }
  catch (e) {
    say(`${skyOf(light)?.title} could not be used as a sky. ${why(e)}`);
    localStorage.removeItem(key);
    await view.shine('studio', null, desk.sky);
  }
  shineBoth();
  drawTools();
}

/** Light the earlier version like the one on the disk. */
function shineBoth() { void split.view?.shine(view.light, skyOf(view.light), desk.sky).catch(() => {}); }

/** Go back to a saved view, with the sky it was saved in if that is still there. */
async function recall(v: Shot, still = () => true) {
  await view.shine(v.light, skyOf(v.light), desk.sky).catch(e => say(why(e)));
  if (still()) view.look(v);
  shineBoth();
  drawTools();
}

/** Take the look of the folder. The first time there is one, use it. */
async function dress() {
  if (!folder) return;
  const { root, look, look_trouble } = folder, known = `look:${root}`;
  let wrong = look_trouble;
  if (!wrong) await view.setLook(look, desk.lookModel).catch(e => { wrong = why(e); });
  if (folder?.root !== root) return;
  if (wrong) await view.setLook(null, desk.lookModel);
  void split.view?.setLook(wrong ? null : look, desk.lookModel).catch(() => {});
  const start = look && !wrong && !localStorage.getItem(known) ? look.lights[0].id : localStorage.getItem(`light:${root}`) ?? 'studio';
  if (look && !wrong) localStorage.setItem(known, '1');
  await shine(start, !wrong);
  if (wrong) say(`The look of this folder cannot be used. ${wrong}`);
  if (look || wrong) { report = 3; troubled = wrong; }
}

/** A few frames later the shaders are in use, and whoever wrote them can read how it went. */
let report = 0, troubled: string | null = null;
function tellLook() {
  if (!report || (!troubled && !onScreen) || --report) return;
  const wrong = [...(troubled ? [troubled] : []), ...new Set(view.refused)].join('\n\n');
  if (wrong && !troubled) say(`The look of this folder has a mistake. ${wrong}`);
  void desk.lookReport(wrong || 'The look works.', wrong ? null : view.picture(1280, 800)).catch(() => {});
}

async function skies(from: Promise<Skies | null>) {
  try {
    const answer = await from;
    if (answer && folder) { folder.skies = answer.skies; await shine(answer.chosen ?? 'studio'); } else drawTools();
  } catch (e) { say(why(e)); drawTools(); }
}

lamp.onchange = () => {
  const now = skyOf(view.light);
  if (lamp.value === '+') void skies(desk.chooseSky());
  else if (lamp.value === '?') {
    drawTools();
    void desk.lookGuide().then(t => navigator.clipboard.writeText(t)).then(() => say('Copied. Paste it into the chat with your coding agent, and it will build the look of your game here.'), e => say(`Not copied. ${why(e)}`));
  }
  else if (lamp.value === '-') { if (now) void skies(desk.removeSky(now.id)); }
  else void shine(lamp.value);
};
glow.oninput = () => {
  const now = skyOf(view.light), power = glow.valueAsNumber;
  if (!now || !(power >= 0.01 && power <= 100)) return;
  now.power = power;
  view.brighten(power);
  split.view?.brighten(power);
  void desk.powerSky(now.id, power).catch(e => say(why(e)));
};
glow.onblur = drawTools;

// ---- toolbar

function press(id: string, on: boolean) { button(id).setAttribute('aria-pressed', String(on)); }
function drawTools() {
  const now = skyOf(view.light);
  lamp.replaceChildren(
    ...(folder?.look && !folder.look_trouble ? [...folder.look.lights.map(l => make('option', { value: l.id }, l.title)), make('hr')] : []),
    ...Object.entries(LIGHTS).map(([value, l]) => make('option', { value }, l.name)), ...(folder?.skies ?? []).map(s => make('option', { value: s.id }, s.title)),
    make('hr'), make('option', { value: '+' }, 'Choose a sky…'), make('option', { value: '?' }, folder?.look ? 'Change the look with an agent…' : 'Look like my game…'), ...(now ? [make('option', { value: '-' }, `Forget ${now.title}`)] : []));
  lamp.value = view.light;
  underfoot.options[0].textContent = folder?.look?.lights.some(l => l.id === view.light) ? 'From the look' : 'Grid';
  $('dim').hidden = !now;
  if (now && document.activeElement !== glow) glow.value = String(now.power);
  $<HTMLSelectElement>('channel').value = view.channel;
}
$('channel').append(...Object.entries(CHANNELS).map(([value, name]) => make('option', { value }, name)));
$('channel').onchange = () => view.setChannel($<HTMLSelectElement>('channel').value);
button('turn').onclick = () => press('turn', view.turning = !view.turning);
button('play').onclick = () => press('play', view.playing = !view.playing);
button('person').onclick = () => press('person', view.person = !view.person);
button('frame').onclick = () => view.frame();

// ---- notes

note.oninput = () => {
  if (!current) return;
  drafts.set(current.id, { note: note.value });
  if (note.value.trim() && !drafts.has(current.id)) pick(current, true);
};
button('keep').onclick = () => { if (current) { drafts.set(current.id, { view: view.shot() }); pick(current, true); } };
button('back').onclick = () => { const v = current && drafts.get(current.id).view; if (v) void recall(v); };
button('pick').onclick = () => { if (current) pick(current, !drafts.has(current.id)); };
button('final').onclick = async () => {
  const ids = chosen().map(m => m.id), on = !ids.every(isFinal);
  if (!ids.length) return;
  try { drawStatus(await desk.final(ids, on)); if (on) settle(ids); } catch (e) { say(why(e)); }
};
button('go').onclick = () => void send();
button('copy').onclick = async () => {
  const items = ready();
  try { const words = await desk.text(items); settle(items.map(i => i.id)); await navigator.clipboard.writeText(words); say('Copied.'); } catch (e) { say(`Not copied. ${why(e)}`); }
};
for (const box of document.querySelectorAll<HTMLInputElement>('#theme input')) {
  box.checked = box.value === theme.chosen;
  box.onchange = () => theme.set(box.value as Theme);
}
theme.onChange(() => { view.setPaper(theme.shown); split.view?.setPaper(theme.shown); });
button('invite').onclick = async () => {
  try { await navigator.clipboard.writeText(await desk.guide()); say('Copied. Paste it into the chat with your coding agent.'); } catch (e) { say(`Not copied. ${why(e)}`); }
};
button('open').onclick = button('start').onclick = () => void ask(desk.choose);
search.oninput = drawList;
button('liked').onclick = () => { press('liked', liked = !liked); drawList(); };

addEventListener('keydown', e => {
  if ((e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, fieldset') || e.altKey) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); choose(listed()); }
  if (e.ctrlKey || e.metaKey) return;
  if (e.key === 'f') view.frame();
  if (e.key === 'h' && !e.repeat) void favour(chosen());
  if (e.key === 'Escape' && current) choose([current]);
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  // From a model that the list does not show, such as one that is no favourite any more, go to those that would be around it.
  const all = folder?.models ?? [], here = all.findIndex(m => m.id === current?.id), rows = listed(), at = rows.findIndex(m => m.id === current?.id);
  const after = at < 0 ? rows.findIndex(m => all.indexOf(m) > here) : at + 1, before = at < 0 ? (after < 0 ? rows.length : after) - 1 : at - 1;
  const m = rows[e.key === 'ArrowDown' ? after : before];
  if (m) visit(m);
});

// Resizing wipes the canvas, so draw again before the window shows it.
new ResizeObserver(([{ contentRect: r }]) => { if (r.width && r.height) { view.resize(r.width, r.height); split.follow(view.render()); } }).observe($('canvas').parentElement!);
(function loop() { split.follow(view.render()); tellLook(); requestAnimationFrame(loop); })();

void desk.onChange(async parts => {
  if (!folder) return;
  if (parts) view.forget();
  await ask(desk.reload);
  if (parts && current?.loose) void show(current, true);
});
setInterval(() => { if (folder && !document.hidden) desk.status().then(drawStatus, () => {}); }, 1500);
void desk.onAsk(() => void answerAsks());
void ask(desk.first).then(answerAsks);
