import { desk, photoOf, sourceOf, type Ask, type Floors, type Folder, type Model, type Photo, type Shot, type Skies, type Status } from './desk';
import { Drafts } from './drafts';
import { LIGHTS } from './lights';
import { Sheet } from './sheet';
import { Split } from './split';
import { theme, type Theme } from './theme';
import { Thumbs } from './thumbs';
import { CHANNELS, SIDES, View, type Facts } from './view';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const note = $<HTMLTextAreaElement>('note'), search = $<HTMLInputElement>('search'), act = $<HTMLSelectElement>('clip');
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

/** Letters without accents or capitals, and a space for whatever ties words together in the name of a file. */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s_\-./\\]+/g, ' ').trim();

/** A folder in the list, or a group of the settings. `keys` are what it can be remembered by as closed. */
interface Shelf { name: string; keys: string[]; models: Model[]; inner: Shelf[] }
const all = (s: Shelf): Model[] => [...s.models, ...s.inner.flatMap(all)];

/** Whether the list has the folders of the disk. Otherwise it has the groups of the settings, and folders for the rest. */
const byFolder = () => !folder?.grouped || localStorage.getItem(`sorted:${folder.root}`) === 'folders';

function shelve(models: Model[]): Shelf {
  const top: Shelf = { name: '', keys: [], models: [], inner: [] }, known = new Map([['', top]]);
  const at = (key: string, name: string, home: Shelf) => {
    if (!known.has(key)) { known.set(key, { name, keys: [key], models: [], inner: [] }); home.inner.push(known.get(key)!); }
    return known.get(key)!;
  };
  for (const m of models) {
    if (byFolder()) m.id.split('/').slice(0, -1).reduce((home, name, i, path) => at(path.slice(0, i + 1).join('/'), name, home), top).models.push(m);
    else (m.group ? at(m.group, m.group, top) : top.inner.length ? at(' ', 'Other', top) : top).models.push(m);
  }
  const join = (s: Shelf): Shelf => {   // a folder that only holds another one shares its line
    const inner = s.inner.map(join), [only] = inner;
    return s !== top && !s.models.length && inner.length === 1 ? { ...only, name: `${s.name} / ${only.name}`, keys: [...s.keys, ...only.keys] } : { ...s, inner };
  };
  return join(top);
}

/** Folders in the order of their names, each with its own models before the folders inside it. */
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
function byPath(a: Model, b: Model) {
  const x = a.id.split('/'), y = b.id.split('/');
  for (let i = 0; ; i++) {
    const last = i === x.length - 1;
    if (last !== (i === y.length - 1)) return last ? -1 : 1;
    const way = order(x[i], y[i]) || (x[i] < y[i] ? -1 : x[i] > y[i] ? 1 : 0);
    if (way || last) return way;
  }
}
let given: Model[] = [];   // the models in the order of the settings
function arrange() { if (folder) folder.models = byFolder() ? [...given].sort(byPath) : given; }

const heads = new Map<Element, Shelf>();   // the lines of the folders in the list

function drawList() {
  const list = $('list'), words = plain(search.value).split(' ').filter(Boolean), at = list.scrollTop;
  const shown = (folder?.models ?? []).filter(m => { const text = plain(`${m.id} ${m.group}`); return (!liked || isFavourite(m.id)) && words.every(w => text.includes(w)); });
  const closed = words.length ? new Set<string>() : folded();   // a search looks inside closed groups
  hint(null);
  heads.clear();
  const deep = <E extends HTMLElement>(e: E, n: number) => { e.style.setProperty('--deep', String(Math.min(n, 5))); return e; };
  const draw = (s: Shelf, n: number): HTMLElement[] => {
    const open = !s.keys.some(k => closed.has(k)), head = make('button', { ariaExpanded: String(open), onclick: () => fold(s) }, make('span', {}, s.name), make('small', {}, String(all(s).length)));
    heads.set(head, s);
    return [deep(make('h3', {}, head), n), ...open ? inside(s, n) : []];
  };
  const inside = (s: Shelf, n: number) => [...s.models.map(m => deep(drawRow(m), n)), ...s.inner.flatMap(i => draw(i, s.name ? n + 1 : n))];
  list.replaceChildren(...inside(shelve(shown), 0));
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
  const row = make('div', { className: 'row' }, make('button', { onclick: e => click(m, e) }, pic, make('span', {}, m.title, make('em')), ...(mixed() ? [make('small', {}, m.format)] : [])), drawHeart(m));
  row.dataset.id = m.id;
  if (!fixed) {
    const box = make('input', { type: 'checkbox', checked: drafts.has(m.id), ariaLabel: `Review ${m.title}` });
    box.onchange = () => pick(m, box.checked);
    row.append(make('label', { title: 'In the next review' }, box));
  }
  else row.append(make('i', { className: 'lock', role: 'img', title: 'Locked', ariaLabel: 'Locked' }));
  return row;
}

function drawHeart(m: Model) {
  const on = isFavourite(m.id);
  const like = async () => {
    await favour([m]);
    $('list').querySelector<HTMLElement>(`[data-id="${CSS.escape(m.id)}"] .like`)?.focus();   // the list was drawn again
  };
  return make('button', { className: 'like', role: 'checkbox', ariaChecked: String(on), ariaLabel: `Favourite ${m.title}`, title: `${on ? 'Remove from' : 'Add to'} favourites. H does it for all selected models`, onclick: like }, make('i', { className: on ? 'heart on' : 'heart' }));
}

/** Make these models favourites or, when all of them are, stop it. */
async function favour(models: Model[]) {
  const ids = models.map(m => m.id);
  if (!ids.length) return;
  try { drawStatus(await desk.favourite(ids, !ids.every(isFavourite))); } catch (e) { say(why(e)); }
}

/** The list only names the formats when there are several. */
const mixed = () => new Set(folder?.models.map(m => m.format)).size > 1;

/** The folders or groups that are closed, remembered for each project. */
const closedKey = () => `${byFolder() ? 'folded' : 'closed'}:${folder?.root}`;
function folded() {
  try { return new Set<string>(JSON.parse(localStorage.getItem(closedKey()) ?? '[]')); } catch { return new Set<string>(); }
}

function fold(s: Shelf) {
  const closed = folded(), key = s.keys.at(-1)!;
  if (s.keys.some(k => closed.has(k))) for (const k of s.keys) closed.delete(k); else closed.add(key);
  localStorage.setItem(closedKey(), JSON.stringify([...closed]));
  if (search.value) search.value = '';
  drawList();
  for (const [head, it] of heads) if (it.keys.includes(key)) (head as HTMLElement).focus();   // the list was drawn again
}

for (const box of document.querySelectorAll<HTMLInputElement>('#sorted input')) box.onchange = () => {
  localStorage.setItem(`sorted:${folder?.root}`, box.value);
  arrange();
  drawList();
  markRow(true);
};

// ---- file names

let hinted: Element | null = null, hinting = 0;

/** Show the whole name of what the pointer or the keyboard is on, next to the list. */
function hint(at: Element | null) {
  if (at === hinted) return;
  const tip = $('tip'), quick = !tip.hidden;   // from one to the next without a wait
  clearTimeout(hinting);
  tip.hidden = true;
  hinted = at;
  if (!at) return;
  const id = at.closest<HTMLElement>('.row')?.dataset.id ?? '', path = heads.get(at)?.keys.at(-1) ?? id, cut = path.lastIndexOf('/') + 1;
  hinting = setTimeout(() => {
    if (!at.isConnected) return;
    tip.replaceChildren(make('b', {}, path.slice(cut)), ...cut ? [make('small', {}, path.slice(0, cut - 1))] : []);
    tip.hidden = false;
    const { right, top, height } = at.closest('.row, h3')!.getBoundingClientRect(), high = tip.offsetHeight;
    tip.style.left = `${right + 8}px`;
    tip.style.top = `${Math.max(8, Math.min(innerHeight - high - 8, top + (height - high) / 2))}px`;
  }, quick ? 0 : 350);
}
const named = (e: Event) => { const at = (e.target as Element).closest('.row > button:first-child, h3 button'); return at && (byFolder() || at.closest('.row')) ? at : null; };
$('list').addEventListener('pointerover', e => hint(named(e)));
$('list').addEventListener('pointerleave', () => hint(null));
$('list').addEventListener('scroll', () => hint(null));
$('list').addEventListener('pointerdown', () => hint(null));
$('list').addEventListener('focusin', e => { if ((e.target as Element).matches(':focus-visible')) hint(named(e)); });
$('list').addEventListener('focusout', () => hint(null));

function markRow(follow = false) {
  for (const row of $('list').querySelectorAll<HTMLElement>('.row')) {
    const now = row.dataset.id === current?.id;
    row.classList.toggle('now', now);
    row.classList.toggle('also', others.has(row.dataset.id!));
    row.firstElementChild?.setAttribute('aria-description', `${now || others.has(row.dataset.id!) ? 'Selected. ' : ''}${row.dataset.id}`);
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
  const stages = new Map(folder.models.map(m => [m.id, stageOf(m)]));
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
  for (const [head, shelf] of heads) {
    const found = head.ariaExpanded === 'false' ? names.find(([s]) => all(shelf).some(m => stages.get(m.id)?.[0] === s)) : undefined;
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
function visit(m: Model) { openAlbum(false); others.clear(); see(m); void show(m); }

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
    ...(f.clips.length ? [['Animations', String(f.clips.length)] as [string, string]] : []),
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
    if (!stay) sheet.fit();
    button('play').hidden = !facts.clips.length;
    press('play', false);
    act.hidden = facts.clips.length < 2;
    act.replaceChildren(...facts.clips.map((name, i) => make('option', { value: String(i) }, name)));
    act.value = String(view.clip);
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
  frameFour(false);
  drawPanel();
}

// ---- before and after

const split = new Split($('split'), $('line'), view);
const beforeOf = (m: Model | null) => (m && folder?.before[m.id]) ?? null;

/** Offer to compare a model that has changed since it was sent, and stop when there is nothing to compare any more. */
function drawCompare() {
  const can = !!current && current.id === onScreen?.id && !!beforeOf(current) && !sheet.on;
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

// ---- photos

const sheet = new Sheet($('sheet'), view);
sheet.bare = !localStorage.getItem('photo:background');

/** Split the stage into four sides of the model, or go back to the usual view. */
function frameFour(on: boolean) {
  if (on === sheet.on) return;
  if (on) sheet.open(); else sheet.end();
  nameFour();
  button('shoot').hidden = button('backdrop').hidden = !on;
  button('turn').hidden = on;
  drawCompare();
  fitStage();
}
function nameFour() {
  button('photo').textContent = sheet.on ? 'Close' : 'Photo';
  button('photo').title = sheet.on ? 'Back to the usual view (Esc)' : 'Front, back, right and left at once, to take a photo';
  press('backdrop', !sheet.bare);
  $('under').hidden = sheet.on && sheet.bare;   // nothing of it would show
}
nameFour();
button('backdrop').onclick = () => {
  sheet.bare = !sheet.bare;
  localStorage.setItem('photo:background', sheet.bare ? '' : '1');
  nameFour();
};
button('photo').onclick = () => frameFour(!sheet.on && !!onScreen);
button('shoot').onclick = async () => {
  if (!onScreen || !$('trouble').hidden) return;
  const { id } = onScreen;
  button('shoot').disabled = true;
  try {
    const { image, sides } = sheet.photo(), photos = await desk.keepPhoto(id, image, sides);
    if (folder) folder.photos = photos;
    drawAlbum();
    $('sheet').classList.remove('flash');
    void $('sheet').offsetWidth;   // so that the flash starts again
    $('sheet').classList.add('flash');
    say('Saved: the four sides together, and each one by itself. ', make('button', { onclick: () => openAlbum(true) }, 'See the photos'));
  } catch (e) { say(`The photo was not saved. ${why(e)}`); }
  button('shoot').disabled = false;
};

/** What the system calls the place where deleted files go. */
const BIN = navigator.userAgent.includes('Windows') ? 'Recycle Bin' : 'Trash';
const album = $('photos'), tell = (words: string) => { $('told').textContent = words; };

function openAlbum(on: boolean) {
  if (on === !album.hidden) return;
  album.hidden = !on;
  press('album', on);
  tell('');
  if (!on) return;
  drawAlbum();
  button('leave').focus();
  desk.photos().then(photos => { if (folder) folder.photos = photos; drawAlbum(); }, () => {});   // some may have been deleted elsewhere
}

function drawAlbum() {
  const photos = folder?.photos ?? [];
  button('album').lastElementChild!.textContent = photos.length ? String(photos.length) : '';
  if (album.hidden) return;
  const large = album.querySelector<HTMLElement>('.large')?.dataset.name;
  album.lastElementChild!.replaceChildren(...photos.length ? photos.map(p => drawPhoto(p, p.name === large)) : [make('p', {}, 'There are no photos yet. Press Photo below a model to take one.')]);
}

function drawPhoto(p: Photo, large: boolean) {
  const look = make('button', { className: 'plain', title: 'Larger or smaller', ariaExpanded: String(large) }, make('img', { src: photoOf(p), alt: p.title, loading: 'lazy' }));
  const when = new Date(p.taken).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const act = (name: string, title: string, does: () => Promise<string>, trouble: string) => make('button', { title, onclick: async () => { try { tell(await does()); } catch (e) { tell(`${trouble} ${why(e)}`); } } }, name);
  const card = make('figure', { className: large ? 'large' : '' }, look,
    make('figcaption', {}, make('b', { title: p.name }, p.title), make('small', {}, when)),
    make('div', {},
      act('Copy', 'Copy the photo, to paste it somewhere else', async () => { await copyPhoto(p); return `${p.title} is on the clipboard.`; }, 'Not copied.'),
      act('Open folder', 'Show the file in its folder', async () => { await desk.showPhoto(p.name); return ''; }, 'The folder did not open.'),
      act('Delete', `Move the photo to the ${BIN}`, async () => { folder!.photos = await desk.removePhoto(p.name); drawAlbum(); return `${p.name} is in the ${BIN}.`; }, 'Not deleted.')));
  card.dataset.name = p.name;
  look.onclick = () => { look.ariaExpanded = String(card.classList.toggle('large')); card.scrollIntoView({ block: 'nearest' }); };
  return card;
}

const copyPhoto = (p: Photo) => navigator.clipboard.write([new ClipboardItem({ 'image/png': fetch(photoOf(p)).then(r => { if (!r.ok) throw new Error(`${p.name} is gone.`); return r.blob(); }) })]);

button('album').onclick = () => openAlbum(!!album.hidden);
button('leave').onclick = () => openAlbum(false);

// ---- review

function pick(m: Model, on: boolean) {
  const draft = drafts.get(m.id);
  drafts.set(m.id, { on, view: draft.view ?? (on && m === current && $('trouble').hidden ? view.shot() : null) });
  if (m.id === current?.id) drawPanel(); else drawSend();
  const box = $('list').querySelector<HTMLInputElement>(`[data-id="${CSS.escape(m.id)}"] input`);
  if (box) box.checked = on;
}

function drawPanel() {
  const fixed = !!current && isFinal(current.id), draft = drafts.get(current?.id ?? '');
  $('write').hidden = !current || fixed;
  $('locked').hidden = !fixed;
  $('fate').hidden = !current || chosen().length > 1;   // the bar below the list has these for several
  button('final').textContent = fixed ? 'Unlock' : 'Lock';
  button('delete').disabled = fixed;
  button('delete').title = fixed ? 'Unlock it first' : `Move the file to the ${BIN} (Del)`;
  drawSeveral();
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

/** What can be done with the models that are selected together. */
function drawSeveral() {
  const models = chosen(), fixed = models.filter(m => isFinal(m.id)).length;
  $('several').hidden = models.length < 2;
  $('count').textContent = `${models.length} models selected`;
  button('lock').hidden = fixed === models.length;
  button('unlock').hidden = !fixed;
  button('drop').disabled = !!fixed;
  button('drop').title = fixed ? 'Unlock them first' : `Move the files to the ${BIN} (Del)`;
  button('like').firstElementChild!.className = models.every(m => isFavourite(m.id)) ? 'heart on' : 'heart';
}

/** Locked models are final: they stay out of reviews, and agents leave them alone. */
async function lock(models: Model[], on: boolean) {
  const ids = models.map(m => m.id).filter(id => isFinal(id) !== on);
  if (!ids.length) return;
  try { drawStatus(await desk.final(ids, on)); if (on) settle(ids); } catch (e) { say(why(e)); }
}

/** Ask before models go. */
function certain(models: Model[]) {
  const box = $<HTMLDialogElement>('sure'), [title, list, what] = box.children, few = models.slice(0, models.length > 9 ? 8 : 9);
  title.textContent = models.length > 1 ? `Delete ${models.length} models?` : `Delete ${models[0].title}?`;
  list.replaceChildren(...few.map(m => make('li', {}, m.id)), ...few.length < models.length ? [make('li', {}, `and ${models.length - few.length} more`)] : []);
  what.textContent = `${models.length > 1 ? 'The files go' : 'The file goes'} to the ${BIN}, and you can get ${models.length > 1 ? 'them' : 'it'} back from there.${models.some(m => m.loose) ? ' Textures in files of their own stay.' : ''}`;
  box.returnValue = '';
  box.showModal();
  button('sink').focus();
  return new Promise<boolean>(done => { box.onclose = () => done(box.returnValue === 'yes'); });
}
button('sink').onclick = () => $<HTMLDialogElement>('sure').close('yes');
button('stay').onclick = () => $<HTMLDialogElement>('sure').close();

async function remove(models: Model[]) {
  if (!models.length) return;
  if (models.some(m => isFinal(m.id))) { say(models.length > 1 ? 'Some of them are locked. Unlock them first.' : 'It is locked. Unlock it first.'); return; }
  if (!await certain(models)) return;
  const ids = models.map(m => m.id);
  try {
    enter(await desk.remove(ids));
    drafts.clear(ids);   // a new model with this name starts without notes
    drawSend();
    say(`${models.length > 1 ? `${models.length} models are` : `${models[0].title} is`} in the ${BIN}.`);
  } catch (e) { await ask(desk.reload); say(`Not everything was deleted. ${why(e)}`); }
}

button('final').onclick = () => { if (current) void lock([current], !isFinal(current.id)); };
button('delete').onclick = () => void remove(chosen());
button('lock').onclick = () => void lock(chosen(), true);
button('unlock').onclick = () => void lock(chosen(), false);
button('drop').onclick = () => void remove(chosen());
button('like').onclick = () => void favour(chosen());
button('none').onclick = () => { if (current) choose([current]); };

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
  // When the model on screen is gone, the one after it in the list takes its place.
  const rows = folder && !other ? listed() : [], at = rows.findIndex(m => m.id === current?.id), after = [...rows.slice(at + 1), ...rows.slice(0, Math.max(0, at)).reverse()].map(m => m.id);
  folder = f;
  given = f.models;
  arrange();
  document.body.classList.remove('empty');
  $('sorted').hidden = !f.grouped;
  $<HTMLInputElement>('sorted').querySelector<HTMLInputElement>(`[value=${byFolder() ? 'folders' : 'groups'}]`)!.checked = true;
  $('project').textContent = f.title;
  $('project').title = f.root;
  if (other) { drafts = new Drafts(f.root); pictures.clear(); others.clear(); current = onScreen = null; search.value = ''; press('liked', liked = false); say(''); openAlbum(false); }
  const here = new Set(f.models.map(m => m.id)), went = (id = '') => here.has(id) ? id : f.moved[id] ?? id;
  drafts.follow(f.moved, here);
  for (const id of [...others]) { others.delete(id); others.add(went(id)); }
  drawList();
  drawAlbum();
  drawStatus(f);
  if (other) void lay(floor()?.id ?? null);
  if (fresh) void dress(); else { drawFloor(); drawTools(); }
  const now = f.models.find(m => m.id === went(current?.id));
  if (!now) { const next = chosen()[0] ?? f.models.find(m => m.id === after.find(id => f.models.some(x => x.id === id))) ?? f.models[0]; if (next) { others.delete(next.id); void show(next); } else clearScreen(); }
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
act.onchange = () => { view.clip = Number(act.value); press('play', view.playing = true); };
$('person').onchange = () => { view.person = $<HTMLInputElement>('person').checked; };
button('frame').onclick = () => { if (sheet.on) sheet.fit(); else view.frame(); };

// What surrounds the model has a menu of its own, above the bar.
const scene = $('scene');
scene.addEventListener('beforetoggle', () => {
  const { left, top } = $('tools').getBoundingClientRect();
  Object.assign(scene.style, { left: `${left}px`, bottom: `${innerHeight - top + 8}px` });
});
addEventListener('resize', () => scene.hidePopover());

// ---- notes

note.oninput = () => {
  if (!current) return;
  drafts.set(current.id, { note: note.value });
  if (note.value.trim() && !drafts.has(current.id)) pick(current, true);
};
button('keep').onclick = () => { if (current) { drafts.set(current.id, { view: view.shot() }); pick(current, true); } };
button('back').onclick = () => { const v = current && drafts.get(current.id).view; if (v) void recall(v); };
button('pick').onclick = () => { if (current) pick(current, !drafts.has(current.id)); };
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
  if ((e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, fieldset') || e.altKey || $<HTMLDialogElement>('sure').open) return;
  if (!album.hidden) { if (e.key === 'Escape') openAlbum(false); return; }   // the other keys scroll there
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); choose(listed()); }
  if (e.ctrlKey || e.metaKey) return;
  if (e.key === 'f') button('frame').click();
  if (e.key === 'h' && !e.repeat) void favour(chosen());
  if (e.key === 'Delete' && !e.repeat) void remove(chosen());
  if (e.key === 'Escape' && scene.matches(':popover-open')) return;   // it closes that
  if (e.key === 'Escape' && sheet.on) frameFour(false);
  else if (e.key === 'Escape' && current) choose([current]);
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  // From a model that the list does not show, such as one that is no favourite any more, go to those that would be around it.
  const all = folder?.models ?? [], here = all.findIndex(m => m.id === current?.id), rows = listed(), at = rows.findIndex(m => m.id === current?.id);
  const after = at < 0 ? rows.findIndex(m => all.indexOf(m) > here) : at + 1, before = at < 0 ? (after < 0 ? rows.length : after) - 1 : at - 1;
  const m = rows[e.key === 'ArrowDown' ? after : before];
  if (m) visit(m);
});

// Resizing wipes the canvas, so draw again before the window shows it.
function fitStage() {
  const { width: w, height: h } = $('stage').getBoundingClientRect();
  if (!w || !h) return;
  if (sheet.on) sheet.resize(w, h, $('tools').offsetHeight + 24); else view.resize(w, h);
  split.follow(view.render());
}
new ResizeObserver(fitStage).observe($('stage'));
new ResizeObserver(() => { if (sheet.on) fitStage(); }).observe($('tools'));   // the four sides end above it
(function loop() { sheet.glide(); split.follow(view.render()); tellLook(); requestAnimationFrame(loop); })();

void desk.onChange(async parts => {
  if (!folder) return;
  if (parts) view.forget();
  await ask(desk.reload);
  if (parts && current?.loose) void show(current, true);
});
setInterval(() => { if (folder && !document.hidden) desk.status().then(drawStatus, () => {}); }, 1500);
void desk.onAsk(() => void answerAsks());
void ask(desk.first).then(answerAsks);
