import { desk, sourceOf, type Floors, type Eye, type Folder, type Model, type Shot, type Skies, type Status } from './desk';
import { Drafts } from './drafts';
import { LIGHTS } from './lights';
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
let onScreen: Model | null = null, touched = 0;   // the model whose picture has arrived, and when a part of any changed
const key = (m: Model) => `${m.id}|${m.modified}|${m.bytes}`;
const isFinal = (id: string) => folder?.finals.includes(id) ?? false;
const ready = () => folder ? drafts.items(folder.models.map(m => m.id).filter(id => !isFinal(id))) : [];

const thumbs = new Thumbs((id, url) => {
  pictures.set(id, url);
  $('list').querySelector(`[data-id="${CSS.escape(id)}"] .pic`)?.replaceWith(make('img', { className: 'pic', src: url, alt: '' }));
}, () => view.busy);

// ---- list

function drawList() {
  const list = $('list'), words = search.value.toLowerCase().split(/\s+/).filter(Boolean), at = list.scrollTop;
  const shown = (folder?.models ?? []).filter(m => words.every(w => `${m.id} ${m.title}`.toLowerCase().includes(w)));
  list.replaceChildren();
  const groups = new Map<string, Model[]>(), closed = words.length ? new Set<string>() : folded();   // a search looks inside closed groups
  for (const m of shown) groups.set(m.group, [...groups.get(m.group) ?? [], m]);
  for (const [name, models] of groups) {
    const title = name || (list.childElementCount ? 'Other' : ''), open = !title || !closed.has(name);
    if (title) list.append(make('h3', {}, make('button', { ariaExpanded: String(open), onclick: () => fold(name) }, make('span', {}, title), make('small', {}, String(models.length)))));
    if (open) list.append(...models.map(drawRow));
  }
  if (!shown.length) list.append(make('p', {}, folder?.models.length ? 'Nothing matches.' : 'There are no models in this folder yet. They appear here as soon as they are saved.'));
  list.scrollTop = at;
  markRow();
}

function drawRow(m: Model) {
  const url = pictures.get(m.id), fixed = isFinal(m.id);
  const pic = url ? make('img', { className: 'pic', src: url, alt: '' }) : make('i', { className: 'pic' });
  const row = make('div', { className: 'row' }, make('button', { title: m.id, onclick: () => void show(m) }, pic, make('span', {}, m.title), ...(mixed() ? [make('small', {}, m.format)] : [])));
  row.dataset.id = m.id;
  if (!fixed) {
    const box = make('input', { type: 'checkbox', checked: drafts.has(m.id), ariaLabel: `Review ${m.title}` });
    box.onchange = () => pick(m, box.checked);
    row.append(make('label', { title: 'Add to the review' }, box));
  }
  else row.append(make('i', { className: 'lock', role: 'img', title: 'Final', ariaLabel: 'Final' }));
  return row;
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
    if (now) row.firstElementChild?.setAttribute('aria-current', 'true'); else row.firstElementChild?.removeAttribute('aria-current');
    if (now && follow) row.scrollIntoView({ block: 'nearest' });
  }
}

// ---- model on screen

const size = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
function measure({ x, y, z }: { x: number; y: number; z: number }, unit: boolean) {
  if (!unit) return `${[x, y, z].map(n => +n.toPrecision(4)).join(' × ')}, no unit`;   // the file does not say
  const metres = Math.max(x, y, z) >= 1;
  return `${[x, y, z].map(n => metres ? n.toFixed(2) : (n * 100).toFixed(1)).join(' × ')} ${metres ? 'm' : 'cm'}`;
}

function drawFacts(m: Model, f: Facts | null) {
  const rows: [string, string][] = f ? [
    ['Triangles', f.triangles.toLocaleString('en')],
    ['Size', measure(f.size, f.unit)],
    ['Textures', f.textures ? `${f.textures}, up to ${f.largest} px` : 'None'],
    ['Materials', String(f.materials)], ['Meshes', String(f.meshes)],
    ...(f.clips ? [['Animations', String(f.clips)] as [string, string]] : []),
    ...(f.missing.length ? [['Missing files', f.missing.join(', ')] as [string, string]] : []),
  ] : [];
  $('facts').replaceChildren(...[...rows, ['File size', size(m.bytes)]].flatMap(([k, v]) => [make('dt', {}, k), make('dd', {}, v)]));
}

async function show(m: Model, stay = false) {
  current = m;
  $('title').textContent = m.title;
  $('file').textContent = m.id;
  if (!stay) drawFacts(m, null);
  markRow(true);
  drawPanel();
  try {
    const facts = await view.show(key(m), sourceOf(m, folder!.base), stay);
    if (!facts) return;
    onScreen = m;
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
  button('final').hidden = !current;
  $('locked').hidden = !fixed;
  button('final').textContent = fixed ? 'Allow changes again' : 'Mark as final';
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
  drawSend();
}

function drawSend() {
  const n = ready().length;
  button('go').disabled = button('copy').disabled = !n || sending;
  button('go').textContent = sending ? 'Sending…' : n ? `Send ${n} ${n === 1 ? 'model' : 'models'}` : 'Nothing to send';
}

function drawStatus(s: Status) {
  if (!folder) return;
  const changed = s.finals.join('\n') !== folder.finals.join('\n');
  Object.assign(folder, s);
  const waiting = s.queued ? ` ${s.queued} ${s.queued === 1 ? 'review is' : 'reviews are'} waiting.` : '';
  $('agent').classList.toggle('on', s.listening);
  $('agent').textContent = (s.listening ? 'An agent is listening.' : 'No agent is listening. Reviews wait in the folder until one asks.') + waiting;
  button('invite').hidden = s.listening;
  press('viewer', s.viewing);
  if (s.trouble) say(s.trouble);
  if (changed) { drawList(); drawPanel(); }
}

/** A picture of every model from its saved view, taken off screen. */
async function photograph(ids: string[]) {
  const shots: (string | null)[] = [], lens = await View.open(document.createElement('canvas'), 'review', 1);
  lens.resize(1280, 800, 1);
  try {
    await lens.setLook(folder!.look, desk.lookModel).catch(() => {});
    await lens.setFloor(floor(), desk.floor).catch(() => {});   // the agent sees the same ground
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

async function send() {
  const items = ready();
  if (!items.length || sending) return;
  sending = true;
  say('');
  drawSend();
  try {
    const shots = await photograph(items.map(i => i.id));
    drawStatus(await desk.send(items.map((item, i) => ({ ...item, image: shots[i] }))));
    const undo = drafts.clear();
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
  button('viewer').hidden = !f.viewer;
  button('viewer').textContent = f.viewer;
  if (other) { drafts = new Drafts(f.root); pictures.clear(); current = onScreen = null; search.value = ''; say(''); }
  drawList();
  drawStatus(f);
  if (other) void lay(floor()?.id ?? null);
  if (fresh) void dress(); else { drawFloor(); drawTools(); }
  const now = f.models.find(m => m.id === current?.id);
  if (!now) { if (f.models[0]) void show(f.models[0]); else clearScreen(); }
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
  try { await view.setFloor(floor(), desk.floor); }
  catch (e) {
    say(`${floor()?.title} could not be used as a floor. ${why(e)}`);
    localStorage.removeItem(`floor:${folder.root}`);
    drawFloor();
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
  drawTools();
}

/** Go back to a saved view, with the sky it was saved in if that is still there. */
async function recall(v: Shot, still = () => true) {
  await view.shine(v.light, skyOf(v.light), desk.sky).catch(e => say(why(e)));
  if (still()) view.look(v);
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

// ---- the user's own viewer

const looking = (m: Model): Eye => ({ id: m.id, modified: Math.max(m.modified, touched), ...view.eye() });
let told = '', telling = false;
/** Tell the viewer what is on screen, one message at a time. */
function lead() {
  if (!folder?.viewing || !onScreen || telling) return;
  const eye = looking(onScreen), words = JSON.stringify(eye);
  if (words === told) return;
  telling = true;
  desk.follow(eye).then(() => { told = words; }, () => {}).finally(() => { telling = false; });
}
button('viewer').onclick = async () => {
  if (!onScreen) return;
  button('viewer').disabled = true;
  try { say(''); told = ''; drawStatus(await desk.openViewer(looking(onScreen))); } catch (e) { say(why(e)); }
  button('viewer').disabled = false;
};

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
  if (!current) return;
  try { drawStatus(await desk.final(current.id, !isFinal(current.id))); } catch (e) { say(why(e)); }
};
button('go').onclick = () => void send();
button('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(await desk.text(ready())); say('Copied.'); } catch (e) { say(`Not copied. ${why(e)}`); }
};
for (const box of document.querySelectorAll<HTMLInputElement>('#theme input')) {
  box.checked = box.value === theme.chosen;
  box.onchange = () => theme.set(box.value as Theme);
}
theme.onChange(() => view.setPaper(theme.shown));
button('invite').onclick = async () => {
  try { await navigator.clipboard.writeText(await desk.guide()); say('Copied. Paste it into the chat with your coding agent.'); } catch (e) { say(`Not copied. ${why(e)}`); }
};
button('open').onclick = button('start').onclick = () => void ask(desk.choose);
search.oninput = drawList;

addEventListener('keydown', e => {
  if ((e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, fieldset') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'f') view.frame();
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const rows = [...$('list').querySelectorAll<HTMLElement>('.row')], at = rows.findIndex(r => r.dataset.id === current?.id);
  const m = folder?.models.find(x => x.id === rows[at + (e.key === 'ArrowDown' ? 1 : -1)]?.dataset.id);
  if (m) void show(m);
});

// Resizing wipes the canvas, so draw again before the window shows it.
new ResizeObserver(([{ contentRect: r }]) => { if (r.width && r.height) { view.resize(r.width, r.height); view.render(); } }).observe($('canvas').parentElement!);
(function loop() { view.render(); lead(); tellLook(); requestAnimationFrame(loop); })();

void desk.onChange(async parts => {
  if (!folder) return;
  if (parts) { view.forget(); touched = Date.now(); }
  await ask(desk.reload);
  if (parts && current?.loose) void show(current, true);
});
setInterval(() => { if (folder && !document.hidden) desk.status().then(drawStatus, () => {}); }, 1500);
void ask(desk.first);
