import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LIGHTS, Surroundings, type Paper } from './lights';
import { land, tiles, type Ground } from './ground';
import { dome, type Dome } from './sky';
import { read, type Source } from './formats';
import { Scenery } from './look';
import type { Floor, Look, Shot, Sky } from './desk';

export const CHANNELS: Record<string, string> = { final: 'Shaded', color: 'Base colour', normal: 'Normal', rough: 'Roughness', metal: 'Metalness', ao: 'Occlusion', wire: 'Wireframe' };
type Surface = THREE.MeshStandardMaterial;
export interface Facts { triangles: number; size: THREE.Vector3; unit: boolean; textures: number; largest: number; materials: number; meshes: number; clips: string[]; missing: string[] }
interface Loaded { id?: string; root: THREE.Object3D; box: THREE.Box3; clips: THREE.AnimationClip[]; facts: Facts }

/** Where the camera stands for each side of a model, in degrees around it and above it. Left and right are as seen from the front. */
export const SIDES: Record<string, [number, number]> = { front: [0, 8], back: [180, 8], left: [-90, 8], right: [90, 8], top: [0, 89] };
/** Several sides in place of one view. `take` gets each as soon as it is drawn. */
export interface Round { sides: [number, number][]; close: number; shift: THREE.Vector3; bare: boolean; take(picture: HTMLCanvasElement, i: number): void }

/** What to call an animation. Programs put the name of the skeleton in front, as in `Armature|walk_slow`. */
function titleOf({ name }: THREE.AnimationClip, i: number) {
  const [first, second] = name.split('|'), words = (second || first).replace(/[_\s]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : `Animation ${i + 1}`;
}

async function parse(source: Source): Promise<Loaded> {
  const { root, clips, unit, missing } = await read(source);
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3(), materials = new Set<THREE.Material>(), images = new Map<unknown, number>();
  let triangles = 0, meshes = 0;
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    meshes++;
    const g = o.geometry as THREE.BufferGeometry, n = (g.index ?? g.attributes.position).count / 3;
    triangles += n * (o instanceof THREE.InstancedMesh ? o.count : 1);
    box.expandByObject(o, o instanceof THREE.SkinnedMesh);
    const list = ([] as THREE.Material[]).concat(o.material);
    const solid = list.some(m => !m.transparent);
    o.castShadow = solid; o.receiveShadow = solid;
    for (const m of list) {
      materials.add(m);
      for (const t of Object.values(m)) if (t instanceof THREE.Texture) images.set(t.source, Math.max((t.image as ImageBitmap | null)?.width ?? 0, (t.image as ImageBitmap | null)?.height ?? 0));
    }
  });
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
  return { root, box, clips, facts: { triangles: Math.round(triangles), size: box.getSize(new THREE.Vector3()), unit, textures: images.size, largest: Math.max(0, ...images.values()), materials: materials.size, meshes, clips: clips.map(titleOf), missing } };
}

function discard({ root }: Loaded) {
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of ([] as THREE.Material[]).concat(o.userData.final ?? o.material)) {
      for (const t of Object.values(m)) if (t instanceof THREE.Texture) { t.dispose(); (t.image as Partial<ImageBitmap> | null)?.close?.(); }
      m.dispose();
    }
  });
}

/** One texture on its own, shown with the numbers it holds. */
function flat(src: Surface, channel: string, paper: Paper): THREE.Material {
  if (channel === 'wire') return new THREE.MeshBasicMaterial({ color: paper === 'light' ? '#262626' : '#f2f2f2', wireframe: true, toneMapped: false });
  const map = { color: src.map, normal: src.normalMap, rough: src.roughnessMap, metal: src.metalnessMap, ao: src.aoMap }[channel] ?? null;
  const plain = { color: 1, normal: 1, rough: src.roughness ?? 1, metal: src.metalness ?? 0, ao: 1 }[channel] ?? 1;
  const m = new THREE.MeshBasicMaterial({ map, side: src.side, alphaTest: channel === 'color' ? src.alphaTest : 0, vertexColors: channel === 'color' && src.vertexColors, toneMapped: false });
  if (channel === 'color') { m.color.copy(src.color ?? m.color); m.transparent = src.transparent; m.opacity = src.opacity; return m; }
  if (!map) { if (channel === 'normal') m.color.setRGB(0.5, 0.5, 1, THREE.SRGBColorSpace); else m.color.setRGB(plain, plain, plain, THREE.SRGBColorSpace); return m; }
  const pick = { normal: 'c', rough: 'vec3(c.g*k)', metal: 'vec3(c.b*k)', ao: 'vec3(c.r)' }[channel];
  m.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `vec3 c=texture2D(map,vMapUv).rgb; float k=${plain.toFixed(4)}; diffuseColor=vec4(sRGBTransferEOTF(vec4(${pick},1.)).rgb,1.);`);
  };
  m.customProgramCacheKey = () => `${channel}${plain.toFixed(4)}`;
  return m;
}

/** The middle of a box, and how far it reaches from there. */
function middle(box: THREE.Box3) {
  return { c: box.getCenter(new THREE.Vector3()), r: Math.max(0.01, box.getSize(new THREE.Vector3()).length() / 2) };
}

/** Whether the user asked their system for less movement. */
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.01, 1000);
  private controls: OrbitControls;
  private around: Surroundings;
  private sun = new THREE.DirectionalLight();
  private floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.34 }));
  private grid = grid();
  private figure = figure();
  private ground: Ground | null = null;   // the user's own floor, in place of the grid
  private asked = 0;
  private sky: Dome | null = null;        // the user's own sky, while it is the light
  private bright = 1;
  private scenery: Scenery | null = null;   // the look of the project, in use while its light is on
  private pixels = { w: 1, h: 1, ratio: 1 };
  private drawn = 0;
  /** What the graphics card said about shaders that it refused. */
  readonly refused: string[] = [];
  private lit = 0;
  private looked = 0;
  private kept = new Map<string, Loaded>();
  private now: Loaded | null = null;
  private stage: THREE.Box3 | null = null;   // what the floor is laid out for, when that is not the model itself
  private mixer: THREE.AnimationMixer | null = null;
  private act = -1;       // which animation of the model is on. -1 is none
  private wish = '';      // the one that was chosen last, for the next model that has it too
  private last = performance.now();
  private ticket = 0;
  private stale = true;   // something other than the camera changed since the last frame
  private seen = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };   // the camera of the last frame
  private moved = 0;
  private wheel = 0;      // zoom still to come, in pixels of scrolling
  private around4: Round | null = null;   // drawn in place of the usual view
  private apart = 1;      // how far the camera was from the middle when its sides were drawn
  light = 'studio';
  channel = 'final';
  turning = false;
  playing = false;

  /** The graphics process may still be starting or recovering, so ask more than once. */
  static async open(canvas: HTMLCanvasElement, paper: Paper, keep = 4) {
    for (let left = 8; left; left--) {
      const context = canvas.getContext('webgl2', { alpha: true, antialias: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
      if (context) return new View(canvas, context, paper, keep);
      await new Promise(r => setTimeout(r, 400));
    }
    throw new Error('3D graphics could not start. Close other programs that use the graphics card, or update its driver, and open the app again.');
  }

  private constructor(private canvas: HTMLCanvasElement, context: WebGL2RenderingContext, private paper: Paper, private keep: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, context });
    this.renderer.setClearColor(0, 0);
    canvas.addEventListener('webglcontextrestored', () => this.revive());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;   // moving the camera does not move the shadows
    this.renderer.toneMapping = THREE.NeutralToneMapping;   // made to keep the colours of a material as they are
    this.around = new Surroundings(this.renderer);
    this.renderer.debug.onShaderError = (gl, _, ...shaders) => {
      const log = shaders.map(s => gl.getShaderInfoLog(s)?.replace(/\0/g, '').trim()).filter(Boolean).join('\n') || 'A shader could not be used.';
      this.refused.push(this.scenery?.explain(log) ?? log);
    };
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 4;
    this.floor.receiveShadow = true;
    this.figure.visible = false;
    this.scene.add(this.sun, this.sun.target, this.floor, this.grid, this.figure);
    // Ahead of the controls, which would jump one step per notch.
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.wheel += e.deltaY * ([1, 33, 300][e.deltaMode] ?? 1) * (e.ctrlKey ? 5 : 1);   // a pinch on a touchpad arrives with ctrl
    }, { passive: false });
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.autoRotateSpeed = 1.4;
  }

  /** The graphics card started again and forgot everything. Models and textures go there again by themselves, but not the light that was worked out there. */
  private revive() {
    this.around.dispose();
    this.around = new Surroundings(this.renderer);
    this.scenery?.forget();
    this.setLight(this.light);
  }

  /** The camera is moving, so long work can wait. */
  get busy() { return performance.now() - this.moved < 400; }

  /** The box around the model. */
  get box() { return this.now?.box ?? null; }

  get person() { return this.figure.visible; }
  set person(on: boolean) { this.figure.visible = on; this.stale = true; }

  /** `aspect` is that of the usual view, when something else is drawn in this size. */
  resize(w: number, h: number, ratio = Math.min(devicePixelRatio, 2), aspect = w / h) {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.pixels = { w, h, ratio };
    this.scenery?.resize(w, h, ratio);
    this.stale = true;
  }

  get size() { return { ...this.pixels, aspect: this.camera.aspect }; }

  /** Draw again, because something outside changed. */
  redraw() { this.stale = true; }

  /** Show several sides at once, or the usual view again, which stays where it was. */
  set round(to: Round | null) { this.around4 = to; this.stale = true; }

  /** Show a model. `key` changes with its contents. Answers null when another model was asked for meanwhile. */
  async show(key: string, source: Source, stay = false): Promise<Facts | null> {
    const ticket = ++this.ticket;
    let it = this.kept.get(key);
    if (!it) {
      const fresh = await parse(source);
      if (ticket !== this.ticket) { discard(fresh); return null; }
      it = fresh;
    }
    this.kept.delete(key);
    this.kept.set(key, it);
    this.mixer?.stopAllAction();   // the model is kept, and stands as in its file the next time
    if (this.now) this.scene.remove(this.now.root);
    this.now = it;
    it.id = key.split('|')[0];
    for (const [k, old] of this.kept) { if (this.kept.size <= this.keep) break; if (old !== it) { this.kept.delete(k); discard(old); } }
    this.scene.add(it.root);
    this.mixer = it.clips.length ? new THREE.AnimationMixer(it.root) : null;
    this.perform(Math.max(0, it.clips.findIndex(c => c.name === this.wish)));
    this.playing = false;
    this.setLight(this.light);
    this.setChannel(this.channel);
    if (!stay) this.frame();
    return it.facts;
  }

  /** Which of its animations the model plays. */
  get clip() { return this.act; }
  set clip(n: number) { this.wish = this.now?.clips[n]?.name ?? ''; this.perform(n); }
  private perform(n: number) {
    const clip = this.now?.clips[n];
    this.act = clip ? n : -1;
    this.stale = true;
    if (!this.mixer) return;
    this.mixer.stopAllAction();   // back to the pose of the file, for all that the next one leaves alone
    this.mixer.time = 0;
    if (clip) this.mixer.clipAction(clip).play();
  }

  /** Read every model from its file again the next time it is shown. */
  forget() {
    for (const [key, old] of [...this.kept]) { this.kept.delete(key); if (old === this.now) this.kept.set('', old); else discard(old); }
  }

  setLight(name: string) {
    this.stale = true;
    const own = this.scenery?.has(name) ? this.scenery : null;
    if (!own) this.scenery?.leave();
    const was = this.light;
    const sky = this.sky?.id === name ? this.sky : null, l = LIGHTS[name] ?? LIGHTS.studio, { key, power, from } = own ? { key: own.sun.color, power: 1, from: own.sun.from } : sky ?? l;
    this.light = own || sky || LIGHTS[name] ? name : 'studio';
    this.backdrop();
    if (!own) this.scene.environment = sky ? sky.picture : this.around.get(this.light);
    if (!own) this.scene.environmentIntensity = sky ? this.bright : l.around;
    this.scene.backgroundIntensity = sky ? this.bright : 1;
    this.sun.color.set(key);
    this.sun.intensity = sky ? power * this.bright : power;
    if (own) {
      const it = this.now && { id: this.now.id!, root: this.now.root, box: this.stage ?? this.now.box };
      own.set(this.light, this.sun, it, !this.ground);
      this.sun.color.set(own.sun.color);
    }
    if (was !== this.light) this.setChannel(this.channel);   // the look has materials of its own
    if (!this.now) return;
    const { c, r } = middle(this.now.box);
    this.sun.position.copy(c).addScaledVector(new THREE.Vector3(...from).normalize(), r * 4);
    this.sun.target.position.copy(c);
    Object.assign(this.sun.shadow.camera, { left: -r * 1.6, right: r * 1.6, top: r * 1.6, bottom: -r * 1.6, near: r, far: r * 9 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = r * 0.006;
    this.sun.shadow.bias = -0.0003;
    this.lay();
  }

  setChannel(name: string) {
    this.stale = true;
    this.channel = CHANNELS[name] ? name : 'final';
    this.now?.root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      o.userData.final ??= o.material;
      if (o.userData.flat) for (const m of ([] as THREE.Material[]).concat(o.material)) m.dispose();
      o.userData.flat = this.channel !== 'final';
      const src = o.userData.final as Surface | Surface[], own = this.own;
      o.material = this.channel === 'final' ? !own ? src : Array.isArray(src) ? src.map(m => own.dress(m, this.now!.id!)) : own.dress(src, this.now!.id!) : Array.isArray(src) ? src.map(m => flat(m, this.channel, this.paper)) : flat(src, this.channel, this.paper);
    });
    const plain = this.channel !== 'final', bare = !this.ground && !this.own;
    this.floor.visible = this.grid.visible = !plain && bare;
    if (this.ground) this.ground.root.visible = !plain;
    this.backdrop();
  }

  /** Change the light. A sky of the user's own is read first. */
  async shine(name: string, sky: Sky | null, read: (id: string) => Promise<ArrayBuffer>) {
    const asked = ++this.lit;
    let next = sky && this.sky?.id === sky.id ? this.sky : null;
    if (sky && !next) {
      next = await read(sky.id).then(data => dome(sky, data, this.renderer.capabilities.maxTextureSize)).catch(e => { if (asked === this.lit) throw e; return null; });
      if (asked !== this.lit) { next?.dispose(); return; }
    }
    const old = this.sky;
    this.sky = next;
    this.bright = sky?.power ?? 1;
    this.setLight(name);
    if (old !== next) old?.dispose();
  }
  /** The look in use now. */
  private get own() { return this.scenery?.has(this.light) ? this.scenery : null; }

  /** Take the look of a project, or none. A light of the old one gives way to the studio. */
  async setLook(look: Look | null, load: (name: string) => Promise<ArrayBuffer>) {
    const asked = ++this.looked, next = look && await Scenery.open(this.renderer, this.scene, this.camera, { ...look }, load);
    if (asked !== this.looked) { next?.dispose(); return; }
    const old = this.scenery;
    this.scenery = next;
    this.refused.length = 0;
    next?.resize(this.pixels.w, this.pixels.h, this.pixels.ratio);
    this.setLight(this.light);
    this.setChannel(this.channel);
    old?.dispose();
  }
  brighten(power: number) { this.bright = power; this.setLight(this.light); }

  /** Stand the models on a floor of the user's own, or on the grid again. */
  async setFloor(floor: Floor | null, load: (id: string, part: string) => Promise<ArrayBuffer>) {
    const asked = ++this.asked;
    let next: Ground | null = null;
    if (floor?.parts[0] === 'model') {
      const it = await parse({ format: 'glb', from: '', data: () => load(floor.id, 'model') });
      next = land(it.root, () => discard(it));
    } else if (floor) next = await tiles(floor.parts, floor.size, part => load(floor.id, part), Math.min(16, this.renderer.capabilities.getMaxAnisotropy()));
    if (asked !== this.asked) { next?.dispose(); return; }
    if (this.ground) { this.scene.remove(this.ground.root); this.ground.dispose(); }
    this.ground = next;
    if (next) this.scene.add(next.root);
    if (this.own) this.setLight(this.light);
    this.lay();
    this.setChannel(this.channel);
  }
  repeatFloor(size: number) { this.ground?.repeat(size); this.stale = true; }
  /** Put the floor and the figure where the model stands. */
  private lay() {
    if (!this.now) return;
    const box = this.stage ?? this.now.box, { c, r } = middle(box);
    this.floor.position.set(c.x, box.min.y, c.z);
    this.floor.scale.setScalar(r * 14);
    this.grid.position.set(c.x, box.min.y - r * 0.001, c.z);
    this.grid.scale.setScalar(r * 14);
    this.grid.material.uniforms.reach.value = r * 5;
    this.grid.material.uniforms.step_.value = 10 ** Math.max(-3, Math.round(Math.log10(r * 0.8)));
    this.figure.position.set(box.max.x + 0.5, box.min.y, c.z);
    this.ground?.place(new THREE.Vector3(c.x, box.min.y - r * 0.0015, c.z), Math.max(4, r * 10));
  }

  setPaper(paper: Paper) {
    this.paper = paper;
    this.setChannel(this.channel);
  }
  private backdrop() {
    const own = this.channel === 'final' && this.own;
    if (this.scenery) this.scenery.shown = !!own;
    if (own) { this.scene.background = null; return; }
    const { paper } = this, light = paper === 'light', dim = LIGHTS[this.light]?.back, sky = this.channel === 'final' && paper !== 'none' && this.sky?.id === this.light ? this.sky : null;
    const plain = { light: '#cdcdcd', dark: '#2a2a2a', review: '#4a4a4a' };
    this.scene.background = sky ? sky.picture : paper === 'none' ? null : new THREE.Color((this.channel === 'final' && dim ? dim : plain)[paper]);
    this.floor.material.opacity = light ? 0.22 : 0.36;
    this.grid.material.uniforms.ink.value.set(paper === 'dark' || this.light === 'dark' ? '#ffffff' : '#000000');
    this.grid.material.uniforms.strength.value = paper === 'none' ? 0 : light && this.light !== 'dark' ? 0.55 : paper === 'dark' ? 0.4 : 1;
    if (!sky) return;
    this.grid.material.uniforms.ink.value.set(sky.pale ? '#000000' : '#ffffff');
    this.grid.material.uniforms.strength.value = 1;
  }

  /** The way to a place around the model, and how far it is to where the whole model is in frame. */
  private place(yaw: number, pitch: number) {
    const s = this.now!.facts.size;
    const a = THREE.MathUtils.degToRad(yaw), e = THREE.MathUtils.degToRad(pitch), t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a)), wide = cos * s.x + sin * s.z, deep = sin * s.x + cos * s.z, tall = s.y * Math.cos(e) + deep * Math.sin(e);
    const d = Math.max(0.02, Math.max(tall / 2 / t, wide / 2 / t / this.camera.aspect) * 1.18 + deep * 0.4);
    return { way: new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)), d };
  }
  /** Back to the opening angle, with the whole model in frame. */
  frame(yaw = 32, pitch = 14) {
    if (!this.now) return;
    const c = this.now.box.getCenter(new THREE.Vector3()), { way, d } = this.place(yaw, pitch);
    this.halt();
    this.camera.position.copy(c).addScaledVector(way, d);
    this.controls.target.copy(c);
    this.reach();
    this.controls.update();
  }

  /** Draw every side, all from as far away so that they compare, and leave the usual view as it was. */
  survey(dt = 0) {
    if (!this.around4 || !this.now) return;
    const { camera, pixels } = this, { sides, close, shift } = this.around4, was = camera.clone();
    camera.aspect = pixels.w / pixels.h;
    const places = sides.map(s => this.place(...s)), d = this.apart = Math.max(...places.map(p => p.d)) / close, c = this.now.box.getCenter(new THREE.Vector3()).add(shift);
    camera.near = d / 500; camera.far = d * 40;
    camera.updateProjectionMatrix();
    const restore = this.around4.bare ? this.strip() : null;
    places.forEach(({ way }, i) => {
      camera.position.copy(c).addScaledVector(way, d);
      camera.lookAt(c);
      this.draw(i ? 0 : dt);
      this.around4!.take(this.canvas, i);
    });
    restore?.();
    camera.copy(was, false);
  }
  /** Leave nothing but the model, on nothing at all. Answers what brings the rest back. */
  private strip() {
    const { scene, own } = this, { background, fog } = scene;
    const rest = [this.floor, this.grid, this.figure, this.ground?.root, ...own?.surroundings ?? []].filter(o => !!o?.visible) as THREE.Object3D[];
    const show = (on: boolean) => {
      for (const o of rest) o.visible = on;
      scene.background = on ? background : null;
      scene.fog = on ? fog : null;
      if (own) own.alone = !on;
    };
    show(false);
    return () => show(true);
  }
  /** What moves the middle of a side by these parts of its height, to the right and down. */
  slide([yaw, pitch]: [number, number], x: number, y: number) {
    const a = THREE.MathUtils.degToRad(yaw), e = THREE.MathUtils.degToRad(pitch), tall = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.apart;
    const right = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), up = new THREE.Vector3(-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e));
    return right.multiplyScalar(-x * tall).addScaledVector(up, y * tall);
  }
  /** Drop what is left of the last push. */
  private halt() {
    this.wheel = 0;
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = true;
  }
  private zoom(dt: number) {
    if (!this.wheel) return;
    const part = Math.abs(this.wheel) < 0.2 ? this.wheel : this.wheel * (1 - Math.exp(-dt / 0.07));
    this.wheel -= part;
    const arm = this.camera.position.clone().sub(this.controls.target), old = arm.length();
    const now = THREE.MathUtils.clamp(old * Math.exp(part * 0.0012), this.controls.minDistance, this.controls.maxDistance);
    if (now === old) this.wheel = 0;
    this.camera.position.copy(this.controls.target).add(arm.setLength(now));
  }
  private reach() {
    const d = Math.max(this.camera.position.distanceTo(this.controls.target), this.now?.facts.size.length() ?? 1);
    this.camera.near = d / 500; this.camera.far = d * 40;
    this.camera.updateProjectionMatrix();
    this.controls.minDistance = d * 0.02; this.controls.maxDistance = d * 8;
  }

  /** What is on screen, in the form `look` takes back. */
  shot(): Shot {
    const list = (v: THREE.Vector3) => v.toArray().map(n => +n.toFixed(4)) as [number, number, number];
    return { light: this.light, channel: this.channel, camera: list(this.camera.position), target: list(this.controls.target) };
  }
  look(s: Shot) {
    if (this.channel !== s.channel) this.setChannel(s.channel);
    if (this.light !== s.light) this.setLight(s.light);
    this.halt();
    this.camera.position.fromArray(s.camera);
    this.controls.target.fromArray(s.target);
    this.reach();
    this.controls.update();
  }

  /** The current view as a picture of the given size. */
  picture(w: number, h: number, type = 'image/jpeg') {
    const size = this.size, aid = this.figure.visible;
    this.figure.visible = false;
    this.resize(w, h, 1);
    this.renderer.shadowMap.needsUpdate = true;
    this.draw(0);
    const url = this.canvas.toDataURL(type, 0.9);
    this.figure.visible = aid;
    this.resize(size.w, size.h, size.ratio, size.aspect);   // and draw the usual picture again on the next frame
    return url;
  }

  /** Draw the next frame if anything changed. Answers whether it did. */
  render() {
    const t = performance.now(), dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    if (this.playing) this.mixer?.update(dt);
    const own = this.channel === 'final' && this.own, alive = !!own && own.moving && !calm.matches && t - this.drawn > 30, since = calm.matches ? 0 : Math.min(0.05, (t - this.drawn) / 1000);
    if (this.around4) {
      if (!this.stale && !this.playing && !alive) return false;
      if (this.stale || this.playing) this.renderer.shadowMap.needsUpdate = true;
      if (this.stale) this.moved = t;
      this.stale = false;
      this.survey(since);
      this.drawn = t;
      return true;
    }
    this.zoom(dt);
    this.controls.autoRotate = this.turning;
    this.controls.dampingFactor = 1 - Math.exp(-dt / 0.06);   // the same glide on every screen
    this.controls.update(dt);
    // Draw only when the picture changes, and leave the graphics card to other programs.
    // The controls keep quiet about small steps, so compare with the last frame here.
    const { position, quaternion } = this.camera, far = position.distanceTo(this.controls.target);
    const still = this.seen.position.distanceTo(position) < far * 1e-5 && this.seen.quaternion.angleTo(quaternion) < 1e-5;
    if (still && !this.stale && !this.playing && !alive) return false;
    if (!still) this.moved = t;
    if (this.stale || this.playing) this.renderer.shadowMap.needsUpdate = true;
    this.stale = false;
    this.seen.position.copy(position);
    this.seen.quaternion.copy(quaternion);
    this.draw(since);
    this.drawn = t;
    return true;
  }
  /** Show the same moment from the same place as another view, on the same floor. Its light has to be set apart, because a sky is read from a file. */
  mirror(lead: View, drew: boolean) {
    const { w, h, ratio } = lead.pixels, stage = lead.now?.box ?? null;
    if (w !== this.pixels.w || h !== this.pixels.h || ratio !== this.pixels.ratio) this.resize(w, h, ratio);
    if (this.stage !== stage) { this.stage = stage; this.setLight(this.light); }
    if (this.channel !== lead.channel) this.setChannel(lead.channel);
    if (this.person !== lead.person) this.person = lead.person;
    if (!drew && !this.stale) return;
    this.camera.position.copy(lead.camera.position);
    this.camera.quaternion.copy(lead.camera.quaternion);
    this.camera.near = lead.camera.near; this.camera.far = lead.camera.far;
    this.camera.updateProjectionMatrix();
    // The same animation by its name. A version from before it existed stands still.
    const own = this.now?.clips ?? [], theirs = lead.now?.clips ?? [], name = theirs[lead.act]?.name;
    const act = own.length === 1 && theirs.length === 1 ? 0 : own.findIndex(c => c.name === name);
    if (act !== this.act) this.perform(act);
    const time = lead.mixer?.time ?? 0;
    if (this.mixer && this.mixer.time !== time) { this.mixer.setTime(time); this.stale = true; }
    if (this.scenery && lead.scenery) this.scenery.time = lead.scenery.time;
    if (this.stale) this.renderer.shadowMap.needsUpdate = true;
    this.stale = false;
    this.draw(0);
  }
  private draw(dt: number) {
    if (this.own && this.channel === 'final') this.own.draw(dt); else this.renderer.render(this.scene, this.camera);
  }

  /** Empty the stage. */
  clear() {
    this.ticket++;
    this.now?.root.removeFromParent();
    this.now = this.mixer = null;
    this.stale = true;
  }

  dispose() {
    this.ticket++;
    for (const m of this.kept.values()) discard(m);
    this.kept.clear();
    this.now = null;
    this.asked++;
    this.lit++;
    this.looked++;
    this.scenery?.dispose();
    this.ground?.dispose();
    this.sky?.dispose();
    this.around.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/** Floor lines that fade out. A step is 1 m, 10 cm, 1 cm… whichever suits the model. */
function grid() {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { reach: { value: 5 }, step_: { value: 1 }, ink: { value: new THREE.Color() }, strength: { value: 1 } },
    vertexShader: 'varying vec2 p; varying vec2 q; void main(){ vec4 w=modelMatrix*vec4(position,1.); p=w.xz; q=w.xz-modelMatrix[3].xz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec2 p; varying vec2 q; uniform float reach, step_, strength; uniform vec3 ink;
      float lines(float s){ vec2 g=p/s, w=fwidth(g), a=abs(fract(g-.5)-.5)/w; return (1.-min(min(a.x,a.y),1.))*(1.-smoothstep(.2,.7,max(w.x,w.y))); }
      void main(){ float a=max(lines(step_)*.22,lines(step_*.1)*.07)*(1.-smoothstep(.25,1.,length(q)/reach)); gl_FragColor=vec4(ink,a*strength); }`,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m);
}

/** A plain figure 1.8 m tall, for scale. */
function figure() {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: '#f0a63a', roughness: 0.8 });
  const add = (geo: THREE.BufferGeometry, x: number, y: number, tilt = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, 0); o.rotation.z = tilt; o.castShadow = true; g.add(o); };
  add(new THREE.SphereGeometry(0.125, 24, 16), 0, 1.675);
  add(new THREE.CapsuleGeometry(0.17, 0.36, 8, 20), 0, 1.2);
  for (const s of [-1, 1]) { add(new THREE.CapsuleGeometry(0.08, 0.68, 6, 14), s * 0.1, 0.42); add(new THREE.CapsuleGeometry(0.055, 0.52, 6, 14), s * 0.25, 1.13, s * 0.1); }
  return g;
}
