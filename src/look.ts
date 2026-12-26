// The look of a project: its own sky, ground, light and materials, from the shaders in its folder. See docs/look.md.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Look } from './desk';

type Three = [number, number, number];
type Value = number | string | number[];
/** A number or colour, or where to find it in the extras of a node. */
type Taken = Value | { from: string; times?: number; least?: number; else?: Value };
interface Paint { shader?: string; models?: string[]; materials?: string[]; bothSides?: boolean; cutout?: number; reflections?: number; attributes?: Record<string, string> }
interface Ground extends Paint { color?: string; roughness?: number; radius?: number; seeThrough?: boolean; level?: 'origin' | 'lowest'; contact?: { color: string; strength: number }; plain?: boolean }
interface Dots { shader: string; count: number; add?: boolean }
interface Sprite { shader: string; size: [number, number]; at?: Three; seed?: number; add?: boolean }
interface Rule { where?: Record<string, unknown>; models?: string[]; names?: string[]; size?: Taken; seed?: Taken; light?: { color: Taken; power: Taken; reach: Taken; at?: Three; flicker?: number; fade?: number }; sprites?: Sprite[]; particles?: Dots[] }
interface Lamp { color: string; power: number; from: Three }
interface Part {
  sky?: string; picture?: string; far?: string; exposure?: number; around?: number; lamps?: number;
  sun?: Lamp; fill?: Lamp; ambient?: { color: string; power: number }; fog?: { color: string; density: number };
  bloom?: { strength: number; radius: number; threshold: number };
  grounds?: Ground[]; materials?: Paint[]; nodes?: Rule[]; air?: Dots[]; values?: Record<string, Value>;
}
interface File extends Part { shared?: string; lights: (Part & { name: string })[] }
type Uniforms = Record<string, THREE.IUniform>;

/** What the window knows of the model on screen. */
export interface Subject { id: string; root: THREE.Object3D; box: THREE.Box3 }

const fits = (pattern: string, text: string) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i').test(text);
/** Models by name without their ending, or by path when the pattern has a `/`. */
const names = (id: string, patterns?: string[]) => {
  const path = id.replace(/\.[^./]+$/, ''), name = path.split('/').pop()!;
  return !patterns || patterns.some(p => fits(p, p.includes('/') ? path : name));
};
const kind = (v: Value) => typeof v === 'number' ? 'float' : typeof v === 'string' ? 'vec3' : `vec${v.length}`;
const uniform = (v: Value) => typeof v === 'number' ? v : typeof v === 'string' ? new THREE.Color(v) : v.length === 2 ? new THREE.Vector2(...v) : v.length === 3 ? new THREE.Vector3(...v) : new THREE.Vector4(...v);

const SURFACE = `struct Surface { vec3 color; float alpha; vec3 normal; float roughness; float metalness; vec3 glow; vec3 place; vec3 view; vec2 uv; float occlusion; };\n`;
const FILM = `vec3 picture(vec3 c, vec2 uv) { c *= .6; return clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), 0., 1.); }`;

export class Scenery {
  private file: File;
  private names: string[];
  private at: Part & { name: string };
  private shared: Uniforms = { time: { value: 3 }, sunDirection: { value: new THREE.Vector3(0, 1, 0) }, sunColor: { value: new THREE.Color() }, lookAlone: { value: 0 } };
  private declared: string;
  private root = new THREE.Group();
  private model = new THREE.Group();       // lamps and sprites of the model, by its nodes
  private fill = new THREE.DirectionalLight();
  private ambient = new THREE.AmbientLight();
  private sky: THREE.Mesh | null = null;
  private pmrem: THREE.PMREMGenerator;
  private around: THREE.WebGLRenderTarget | null = null;
  private grounds = new Map<Ground, THREE.Mesh>();
  private far = new Map<string, THREE.Object3D>();
  private air: THREE.Object3D[] = [];
  private follow: { node: THREE.Object3D; copy: THREE.Object3D }[] = [];
  private lamps: { light: THREE.PointLight; power: number; flicker: number; seed: number }[] = [];
  private dressed = new Map<THREE.Material, Map<Paint, THREE.Material>>();
  private composer: EffectComposer;
  private bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.2, 0.5, 1);
  private finish: ShaderPass | null = null;
  private contact: Contact;
  private height = { value: 1 };
  private seen = '';
  /** Something in it moves by itself. */
  readonly moving: boolean;

  /** Reads the look and says in plain words what is wrong with it. */
  static async open(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, look: Look, load: (name: string) => Promise<ArrayBuffer>) {
    const it = new Scenery(renderer, scene, camera, look);
    try {
      for (const part of [it.file, ...it.file.lights]) if (part.far && !it.far.has(part.far)) {
        const { scene: far } = await new GLTFLoader().parseAsync(await load(part.far), '');
        it.far.set(part.far, far);
      }
    } catch (e) { it.dispose(); throw e; }
    return it;
  }

  private constructor(renderer: THREE.WebGLRenderer, private scene: THREE.Scene, camera: THREE.PerspectiveCamera, private look: Look) {
    this.file = look.file as File;
    this.names = Object.keys(look.shaders).sort();
    this.at = this.file.lights[0];
    const kinds = new Map<string, string>();
    for (const part of [this.file, ...this.file.lights]) {
      for (const [name, v] of Object.entries(part.values ?? {})) {
        if (!/^[a-z]\w*$/i.test(name)) throw new Error(`"${name}" cannot be the name of a value.`);
        if (kinds.has(name) && kinds.get(name) !== kind(v)) throw new Error(`"${name}" is a ${kinds.get(name)} in one light and a ${kind(v)} in another.`);
        kinds.set(name, kind(v));
        this.shared[name] ??= { value: uniform(v) };
      }
      const paints = [...part.grounds ?? [], ...part.materials ?? []];
      const wanted: [string | undefined, string][] = [[part.sky, 'vec3 sky('], [part.picture, 'vec3 picture('], ...paints.map(p => [p.shader, 'void surface('] as [string | undefined, string]),
        ...(part.nodes ?? []).flatMap(n => n.sprites ?? []).map(s => [s.shader, 'vec4 sprite('] as [string, string]),
        ...[...part.air ?? [], ...(part.nodes ?? []).flatMap(n => n.particles ?? [])].map(p => [p.shader, 'void particle('] as [string, string])];
      for (const [name, start] of wanted) {
        if (!name) continue;
        if (!look.shaders[name]) throw new Error(`"${name}" is not next to the look.`);
        if (!look.shaders[name].includes(start)) throw new Error(`${name} needs a function that starts with "${start}".`);
      }
    }
    if (this.file.shared && !look.shaders[this.file.shared]) throw new Error(`"${this.file.shared}" is not next to the look.`);
    this.declared = `uniform float time; uniform vec3 sunDirection, sunColor;\n${[...kinds].map(([n, k]) => `uniform ${k} ${n};\n`).join('')}`;
    this.moving = Object.values(look.shaders).some(s => /\btime\b/.test(s.replace(/\/\/.*/g, '')));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.contact = new Contact(renderer);
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.bloom);
    this.root.add(this.fill, this.fill.target, this.ambient, this.contact.shade, this.model);
  }

  has(id: string) { return this.look.lights.some(l => l.id === id); }
  set shown(on: boolean) { this.root.visible = on; if (!on) this.scene.fog = null; else if (this.at.fog) this.scene.fog = new THREE.FogExp2(this.at.fog.color, this.at.fog.density); }
  /** What stands around the model without being part of it. Its light is not among it. */
  get surroundings() { return this.root.children.filter(o => o !== this.model && !(o instanceof THREE.Light)); }
  /** Whether the picture stays empty where nothing is drawn. */
  set alone(on: boolean) { this.shared.lookAlone.value = on ? 1 : 0; }
  /** The clock of everything that moves. */
  get time() { return this.shared.time.value as number; }
  set time(t: number) { this.shared.time.value = t; }
  get sun() { return this.at.sun ?? { color: '#ffffff', power: 3, from: [0.5, 0.8, 0.5] as Three }; }

  /** The text of a shader with everything it may use. Errors then name the file and its line. */
  private code(name: string) {
    const text = (n: string) => `#line 1 ${this.names.indexOf(n) + 1}\n${this.look.shaders[n]}\n#line 1 0\n`;
    return this.declared + (this.file.shared ? text(this.file.shared) : '') + text(name);
  }
  /** Puts the names of the files in the messages of the graphics card. */
  explain(log: string) { return log.replace(/\b(\d+):(\d+):/g, (all, file, line) => this.names[file - 1] ? `${this.names[file - 1]}:${line}:` : all); }

  /** Light the model with one of the lights of the look. */
  set(id: string, sun: THREE.DirectionalLight, it: Subject | null, ground: boolean) {
    const light = this.file.lights[Math.max(0, this.look.lights.findIndex(l => l.id === id))];
    this.at = { ...this.file, ...light, values: { ...this.file.values, ...light.values } };
    const { at } = this, size = it ? it.box.getSize(new THREE.Vector3()) : new THREE.Vector3(1, 1, 1), c = it ? it.box.getCenter(new THREE.Vector3()) : new THREE.Vector3(), r = Math.max(0.01, size.length() / 2);
    for (const [name, v] of Object.entries(at.values ?? {})) this.shared[name].value = uniform(v);
    this.shared.sunDirection.value.set(...this.sun.from).normalize();
    this.shared.sunColor.value.set(this.sun.color).multiplyScalar(this.sun.power);
    sun.color.set(this.sun.color);
    sun.intensity = this.sun.power;
    this.fill.intensity = at.fill?.power ?? 0;
    if (at.fill) {
      this.fill.color.set(at.fill.color);
      this.fill.target.position.copy(c);
      this.fill.position.copy(c).addScaledVector(new THREE.Vector3(...at.fill.from).normalize(), r * 4);
    }
    this.ambient.color.set(at.ambient?.color ?? '#000000');
    this.ambient.intensity = at.ambient?.power ?? 0;
    this.scene.fog = at.fog ? new THREE.FogExp2(at.fog.color, at.fog.density) : null;
    this.scene.background = null;
    Object.assign(this.bloom, at.bloom ?? { strength: 0 });
    this.bloom.enabled = !!at.bloom;

    const drawn = JSON.stringify([id, at.sky, at.picture]);
    if (drawn !== this.seen) { this.seen = drawn; this.paint(); }
    this.scene.environment = this.around?.texture ?? null;
    this.scene.environmentIntensity = at.around ?? 1;

    const under = ground ? at.grounds?.find(g => names(it?.id ?? '', g.models)) : undefined;
    const level = it && under?.level !== 'origin' ? it.box.min.y : 0;
    if (under && !this.grounds.has(under)) this.grounds.set(under, this.lay(under));
    for (const [g, mesh] of this.grounds) {
      if (g === under) { mesh.position.set(c.x, level - r * 0.0005, c.z); this.root.add(mesh); } else mesh.removeFromParent();
    }
    for (const [name, far] of this.far) if (name === at.far && !under?.plain) { far.position.set(c.x, level, c.z); this.root.add(far); } else far.removeFromParent();
    this.contact.shade.visible = !!it && !!under?.contact;
    if (it && under?.contact) this.contact.bake(this.scene, it, level, under.contact);

    for (const o of this.air) { o.removeFromParent(); free(o); }
    this.air = under?.plain ? [] : (at.air ?? []).map(d => this.dots(d, new THREE.Vector3(r, r, r), 1));
    for (const o of this.air) { o.position.set(c.x, level, c.z); this.root.add(o); }
    this.enliven(it);
    this.scene.add(this.root);
  }

  /** The sky behind everything, the light it gives, and the last touch on the picture. */
  private paint() {
    if (this.sky) { this.sky.removeFromParent(); free(this.sky); this.sky = null; }
    this.around?.dispose();
    this.around = null;
    if (this.at.sky) {
      const make = (forLight: number, vertexShader: string) => {
        const m = new THREE.ShaderMaterial({ uniforms: { ...this.shared, forLight: { value: forLight } }, side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false, vertexShader,
          fragmentShader: `varying vec3 lookWay; uniform float forLight;\n${this.code(this.at.sky!)}void main() { gl_FragColor = vec4(sky(normalize(lookWay)), 1.); }` });
        return new THREE.Mesh(new THREE.SphereGeometry(400, 48, 32), m);
      };
      this.sky = make(0, 'varying vec3 lookWay; void main() { lookWay = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }');
      this.sky.frustumCulled = false;
      this.sky.renderOrder = -10;
      this.root.add(this.sky);
      const lit = make(1, 'varying vec3 lookWay; void main() { lookWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }'), room = new THREE.Scene();
      room.add(lit);
      this.around = this.pmrem.fromScene(room, 0.03, 0.1, 900);
      free(lit);
    }
    if (this.finish) { this.composer.removePass(this.finish); this.finish.material.dispose(); this.finish.dispose(); }
    this.finish = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { ...this.shared, tDiffuse: { value: null }, lookExposure: { value: this.at.exposure ?? 1 } }, toneMapped: false,
      vertexShader: 'varying vec2 lookUv; void main() { lookUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 lookUv; uniform sampler2D tDiffuse; uniform float lookExposure, lookAlone;\n${this.at.picture ? this.code(this.at.picture) : FILM}
        void main() {
          vec4 drawn = texture2D(tDiffuse, lookUv); float there = mix(1., clamp(drawn.a, 0., 1.), lookAlone);   // colours at an edge are already mixed with nothing
          vec3 c = clamp(picture(drawn.rgb / max(there, .001) * lookExposure, lookUv), 0., 1.);
          c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
          gl_FragColor = vec4((c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.) * there, there);
        }`,
    }));
    this.composer.addPass(this.finish);
  }

  /** Give a material the shader of the look. Its own maps are read first. */
  private give(m: THREE.MeshStandardMaterial, p: Paint) {
    if (p.bothSides) m.side = THREE.DoubleSide;
    if (p.cutout !== undefined) { m.alphaTest = p.cutout; m.transparent = false; m.alphaToCoverage = true; }
    m.envMapIntensity *= p.reflections ?? 1;
    for (const t of [m.map, m.normalMap]) if (t && t.anisotropy < 8) { t.anisotropy = 8; t.needsUpdate = true; }
    if (!p.shader) return m;
    const code = SURFACE + this.code(p.shader), moves = this.look.shaders[p.shader].includes('vec3 move(');
    const own = Object.entries(p.attributes ?? {}).map(([n, k]) => `attribute ${k} ${n};\n`).join('');
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 lookPlace; varying vec2 lookUv;\n${moves ? own + code : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${moves ? 'transformed = move(transformed, (modelMatrix * vec4(transformed, 1.)).xyz);\n' : ''}`)
        .replace('#include <project_vertex>', '#include <project_vertex>\nlookPlace = (modelMatrix * vec4(transformed, 1.)).xyz; lookUv = uv;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 lookPlace; varying vec2 lookUv; uniform float lookAlone;\n${moves ? own.replace(/attribute (\w+) (\w+);/g, 'const $1 $2 = $1(0.);') : ''}${code}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { Surface s = Surface(diffuseColor.rgb, diffuseColor.a, inverseTransformDirection(normal, viewMatrix), roughnessFactor, metalnessFactor, totalEmissiveRadiance, lookPlace, normalize(lookPlace - cameraPosition), lookUv, 1.);
            #ifdef USE_AOMAP
              s.occlusion = texture2D(aoMap, vAoMapUv).r;
            #endif
            surface(s);
            diffuseColor = vec4(s.color, s.alpha); normal = normalize((viewMatrix * vec4(s.normal, 0.)).xyz); roughnessFactor = s.roughness; metalnessFactor = s.metalness; totalEmissiveRadiance = s.glow; }`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${p.cutout === undefined ? '' : 'gl_FragColor.rgb *= mix(1., gl_FragColor.a, lookAlone);\n'}`);   // or a cut edge would be too bright on nothing
    };
    m.customProgramCacheKey = () => `look ${this.look.modified} ${p.shader} ${p.cutout !== undefined} ${own}`;
    return m;
  }

  /** The material that the look has for one of the model's, or the same one. */
  dress(from: THREE.Material, id: string): THREE.Material {
    const paint = (this.at.materials ?? []).find(p => names(id, p.models) && (!p.materials || p.materials.some(n => fits(n, from.name))));
    if (!paint || !(from instanceof THREE.MeshStandardMaterial)) return from;
    let all = this.dressed.get(from);
    if (!all) {
      this.dressed.set(from, all = new Map());
      from.addEventListener('dispose', () => { for (const m of this.dressed.get(from)?.values() ?? []) m.dispose(); this.dressed.delete(from); });
    }
    if (!all.has(paint)) all.set(paint, this.give(from.clone(), paint));
    return all.get(paint)!;
  }

  private lay(g: Ground) {
    const m = this.give(new THREE.MeshStandardMaterial({ color: g.color ?? '#ffffff', roughness: g.roughness ?? 0.9, transparent: !!g.seeThrough }), g);
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(g.radius ?? 260, 64).rotateX(-Math.PI / 2), m);
    mesh.receiveShadow = true;
    mesh.renderOrder = -1;
    return mesh;
  }

  // ---- what the nodes of a model stand for

  private enliven(it: Subject | null) {
    for (const o of [...this.model.children]) { o.removeFromParent(); free(o); }
    this.follow = [];
    this.lamps = [];
    it?.root.traverse(node => {
      const rule = this.at.nodes?.find(n => (n.where || n.names) && names(it.id, n.models) && (!n.names || n.names.some(p => fits(p, node.name))) && Object.entries(n.where ?? {}).every(([k, v]) => node.userData[k] === v));
      if (!rule) return;
      const take = (t: Taken | undefined, or: Value): Value => {
        if (t === undefined) return or;
        if (typeof t !== 'object' || Array.isArray(t)) return t;
        const v = (t.from.split('.').reduce<any>((o, k) => o?.[k], node.userData) ?? t.else ?? or) as Value;
        return typeof v === 'number' ? Math.max(v * (t.times ?? 1), t.least ?? -Infinity) : v;
      };
      const copy = new THREE.Group(), seed = take(rule.seed, 1) as number, size = new THREE.Vector3(...take(rule.size, [1, 1, 1]) as Three);
      copy.matrixAutoUpdate = false;
      if (rule.light) {
        const l = rule.light, color = String(take(l.color, '#ffffff')), power = (take(l.power, 1) as number) * (this.at.lamps ?? 1);
        const light = new THREE.PointLight(/^[\da-f]{6}$/i.test(color) ? `#${color}` : color, power, take(l.reach, 5) as number, l.fade ?? 1.7);
        light.position.set(...l.at ?? [0, 0, 0]).multiply(size);
        this.lamps.push({ light, power, flicker: l.flicker ?? 0, seed: seed * 7 + this.lamps.length * 2.3 });
        copy.add(light);
      }
      (rule.sprites ?? []).forEach((s, i) => copy.add(this.sprite(s, size, seed + (s.seed ?? 0), i)));
      for (const d of rule.particles ?? []) copy.add(this.dots(d, size, seed));
      this.follow.push({ node, copy });
      this.model.add(copy);
    });
    // Every light costs time in every material.
    this.lamps.sort((a, b) => b.power - a.power).splice(10).forEach(l => l.light.removeFromParent());
  }

  private sprite(s: Sprite, size: THREE.Vector3, seed: number, order: number) {
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: s.add ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { ...this.shared, size: { value: size }, seed: { value: seed }, lookSpan: { value: new THREE.Vector2(size.x * s.size[0], size.y * s.size[1]) } },
      // Upright, turned to the camera.
      vertexShader: `varying vec2 lookUv; uniform vec2 lookSpan; void main() { lookUv = uv; vec3 o = modelMatrix[3].xyz, to = cameraPosition - o, side = normalize(vec3(to.z, 0., -to.x));
        gl_Position = projectionMatrix * viewMatrix * vec4(o + (side * (uv.x - .5) * lookSpan.x + vec3(0., uv.y * lookSpan.y, 0.)) * length(modelMatrix[0].xyz), 1.); }`,
      fragmentShader: `varying vec2 lookUv; uniform vec3 size; uniform float seed;\n${this.code(s.shader)}void main() { gl_FragColor = sprite(lookUv); }` });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    mesh.position.set(...s.at ?? [0, 0, 0]).multiply(size);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5 + order;
    return mesh;
  }

  private dots(d: Dots, size: THREE.Vector3, seed: number) {
    const count = Math.min(20000, Math.max(1, Math.round(d.count))), random = new Float32Array(count * 4).map(Math.random), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('lookRandom', new THREE.BufferAttribute(random, 4));
    const head = `uniform vec3 size; uniform float seed; varying vec4 lookKept;\n${this.code(d.shader)}`;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: d.add ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { ...this.shared, size: { value: size }, seed: { value: seed }, lookHeight: this.height },
      vertexShader: `attribute vec4 lookRandom; uniform float lookHeight;\n${head}void main() { lookKept = lookRandom; vec3 p; float wide; particle(lookRandom, p, wide);
        vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = clamp(wide * projectionMatrix[1][1] * lookHeight * .5 / -v.z, 1., 200.); }`,
      fragmentShader: `${head}void main() { gl_FragColor = paint(vec2(gl_PointCoord.x, 1. - gl_PointCoord.y), lookKept); }` });
    const points = new THREE.Points(g, m);
    points.frustumCulled = false;
    points.renderOrder = 9;
    return points;
  }

  // ---- drawing

  resize(w: number, h: number, ratio: number) {
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.height.value = h * ratio;
  }

  draw(dt: number) {
    const t = this.shared.time.value += dt;
    for (const { node, copy } of this.follow) { copy.matrix.copy(node.matrixWorld); copy.matrixWorldNeedsUpdate = true; }
    for (const l of this.lamps) l.light.intensity = l.power * (1 + l.flicker * (Math.sin(t * 9 + l.seed) * 0.5 + Math.sin(t * 23 + l.seed * 2) * 0.3 + Math.sin(t * 4.1 + l.seed) * 0.4));
    this.composer.render(dt);
  }

  /** Paint the sky and its light again the next time, because the graphics card lost them. */
  forget() { this.seen = ''; }

  /** Leave the scene to the other lights. */
  leave() {
    this.root.removeFromParent();
    this.scene.fog = null;
  }

  dispose() {
    this.leave();
    this.look.lights = [];
    for (const all of this.dressed.values()) for (const m of all.values()) m.dispose();
    this.dressed.clear();
    for (const o of [this.root, ...this.grounds.values(), ...this.far.values()]) free(o);
    this.around?.dispose();
    this.pmrem.dispose();
    this.contact.dispose();
    this.bloom.dispose();
    this.finish?.dispose();
    this.composer.dispose();
  }
}

function free(o: THREE.Object3D) {
  o.traverse(c => {
    if (c instanceof THREE.Mesh || c instanceof THREE.Points) { c.geometry.dispose(); for (const m of ([] as THREE.Material[]).concat(c.material)) m.dispose(); }
  });
}

/** Soft shade where the model touches the ground, drawn from below. */
class Contact {
  readonly shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
  private targets = [0, 1].map(() => new THREE.WebGLRenderTarget(512, 512, { generateMipmaps: false }));
  private camera = new THREE.OrthographicCamera();
  private depth = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: 'varying float z; void main() { vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); z = p.z * .5 + .5; gl_Position = p; }',
    fragmentShader: 'varying float z; void main() { gl_FragColor = vec4(vec3(0.), pow(1. - z, 2.)); }' });
  private blur = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { map: { value: null }, way: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'varying vec2 u; uniform sampler2D map; uniform vec2 way; void main() { float s = 0., w = 0.; for (int i = -8; i <= 8; i++) { float k = exp(-float(i * i) / 26.); s += k * texture2D(map, u + way * float(i)).a; w += k; } gl_FragColor = vec4(0., 0., 0., s / w); }' });
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blur);
  constructor(private renderer: THREE.WebGLRenderer) { this.quad.frustumCulled = false; this.shade.renderOrder = 1; this.shade.material.map = this.targets[0].texture; }

  bake(scene: THREE.Scene, it: Subject, level: number, look: { color: string; strength: number }) {
    const { renderer, camera, shade } = this, size = it.box.getSize(new THREE.Vector3()), c = it.box.getCenter(new THREE.Vector3());
    const wide = Math.max(size.x, size.z) * 1.7 + Math.min(0.5, size.length() * 0.3), tall = Math.min(1.1, wide * 0.22);
    Object.assign(camera, { left: -wide / 2, right: wide / 2, top: wide / 2, bottom: -wide / 2, near: 0, far: tall });
    camera.position.set(c.x, level, c.z);
    camera.rotation.set(Math.PI / 2, 0, 0);
    camera.updateProjectionMatrix();
    const alone = new THREE.Scene(), home = it.root.parent, clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), room = new THREE.Scene();
    alone.overrideMaterial = this.depth;
    alone.add(it.root);
    room.add(this.quad);
    renderer.setClearColor(0, 0);
    const draw = (to: number, what: THREE.Scene) => { renderer.setRenderTarget(this.targets[to]); renderer.clear(); renderer.render(what, camera); };
    draw(0, alone);
    (home ?? scene).add(it.root);
    for (let i = 1; i <= 3; i++) for (const [a, b, x, y] of [[0, 1, 1, 0], [1, 0, 0, 1]]) {
      this.blur.uniforms.map.value = this.targets[a].texture;
      this.blur.uniforms.way.value.set(x * i / 512, y * i / 512);
      draw(b, room);
    }
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);
    shade.scale.set(wide, 1, -wide);
    shade.position.set(c.x, level + Math.min(0.006, wide * 0.002), c.z);
    shade.material.color.set(look.color);
    shade.material.opacity = look.strength;
  }
  dispose() { for (const t of this.targets) t.dispose(); free(this.shade); free(this.quad); this.depth.dispose(); }
}
