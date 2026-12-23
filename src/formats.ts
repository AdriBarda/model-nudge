// Reads model files. Whatever the format, the result is in metres with Y up and has materials that every light works on.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** A file to read, and the address that the parts named inside it start from, if they can be reached. */
export interface Source { format: string; from: string; data(): Promise<ArrayBuffer> }
/** `unit` is false when the file does not say how large its numbers are. `missing` names the parts that were not found. */
export interface Read { root: THREE.Object3D; clips: THREE.AnimationClip[]; unit: boolean; missing: string[] }

const draco = new DRACOLoader();

export async function read({ format, from, data }: Source): Promise<Read> {
  const parts = new Parts(from), bytes = await data();
  const { root, clips = [], unit = true } = await open(format, bytes, parts);
  await parts.settled();
  if (format !== 'glb' && format !== 'vrm' && format !== 'gltf') dress(root, format);
  drop(root);
  return { root, clips, unit, missing: [...parts.missing] };
}

type Opened = { root: THREE.Object3D; clips?: THREE.AnimationClip[]; unit?: boolean };

async function open(format: string, bytes: ArrayBuffer, parts: Parts): Promise<Opened> {
  const { manager, from } = parts, text = () => new TextDecoder().decode(bytes);
  switch (format) {
    case 'fbx': {
      await parts.pictures();
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
      const root = new FBXLoader(manager).parse(bytes, from);
      root.scale.multiplyScalar((Number(root.userData.unitScaleFactor) || 1) / 100);   // it counts in centimetres
      return { root: inside(root), clips: root.animations };
    }
    case 'obj': {
      await parts.pictures();
      const [{ OBJLoader }, { MTLLoader }] = await Promise.all([import('three/examples/jsm/loaders/OBJLoader.js'), import('three/examples/jsm/loaders/MTLLoader.js')]);
      const loader = new OBJLoader(manager), words = text(), library = /^mtllib[ \t]+(.+?)\s*$/m.exec(words)?.[1];
      const paint = library && await new MTLLoader(manager).setPath(from).loadAsync(library).catch(() => null);   // it is listed as missing
      if (paint) { paint.preload(); loader.setMaterials(paint); }
      return { root: loader.parse(words), unit: false };
    }
    case 'dae': {
      await parts.pictures();
      const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js');
      const it = new ColladaLoader(manager).parse(text(), from);
      if (!it) throw new Error('It is not a Collada file.');
      return { root: inside(it.scene), clips: it.scene.animations };
    }
    case 'usdz': {
      const { USDLoader } = await import('three/examples/jsm/loaders/USDLoader.js');
      const root = new USDLoader(manager).parse(bytes, from);
      return { root: inside(root), clips: root.animations };
    }
    case 'stl': {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
      return bare(new STLLoader(manager).parse(bytes));
    }
    case 'ply': {
      const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js');
      const shape = new PLYLoader(manager).parse(bytes);
      if (!shape.index) throw new Error('It only has points, without a surface.');
      if (!shape.attributes.normal) shape.computeVertexNormals();
      return bare(shape);
    }
    default: {
      const loader = new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
      const it = await loader.parseAsync(bytes, from).catch(e => {
        if (/KTX2/.test(String(e))) throw new Error('This model uses KTX2 textures, which are not supported yet.');
        throw parts.missing.size ? new Error(`It needs ${[...parts.missing].join(', ')}, which is missing.`) : e;
      });
      return { root: it.scene, clips: it.animations };
    }
  }
}

/** Shapes without materials. The programs that write them put Z up. */
function bare(shape: THREE.BufferGeometry): Opened {
  shape.rotateX(-Math.PI / 2);
  const painted = !!shape.attributes.color, root = new THREE.Group();
  root.add(new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color: painted ? '#ffffff' : '#b4b4b4', roughness: 0.7, vertexColors: painted })));
  return { root, unit: false };
}

/** Keeps the turn and the scale that a loader gave to its own root. */
function inside(root: THREE.Object3D) {
  const all = new THREE.Group();
  all.add(root);
  return all;
}

const each = (root: THREE.Object3D, then: (mesh: THREE.Mesh) => void) => root.traverse(o => { if (o instanceof THREE.Mesh) then(o); });
const list = (m: THREE.Material | THREE.Material[]) => ([] as THREE.Material[]).concat(m);

/** Older formats come with older materials, which ignore the light of the surroundings, and with lamps of their own. */
function dress(root: THREE.Object3D, format: string) {
  const known = new Map<THREE.Material, THREE.Material>(), lamps: THREE.Object3D[] = [];
  const change = (m: THREE.Material) => { if (!known.has(m)) known.set(m, modern(m, format)); return known.get(m)!; };
  each(root, o => { o.material = Array.isArray(o.material) ? o.material.map(change) : change(o.material); });
  root.traverse(o => { if (o instanceof THREE.Light) lamps.push(o); });
  for (const l of lamps) l.removeFromParent();
}

function modern(old: THREE.Material, format: string) {
  if (!(old instanceof THREE.MeshPhongMaterial || old instanceof THREE.MeshLambertMaterial)) return old;
  const m = new THREE.MeshStandardMaterial(), shine = old instanceof THREE.MeshPhongMaterial ? old.shininess : 0;
  for (const k of ['name', 'side', 'transparent', 'opacity', 'alphaTest', 'depthWrite', 'visible', 'vertexColors', 'flatShading', 'emissiveIntensity', 'aoMapIntensity', 'bumpScale',
    'map', 'alphaMap', 'aoMap', 'bumpMap', 'emissiveMap', 'normalMap'] as const) Object.assign(m, { [k]: old[k] });
  if (format !== 'fbx' || !old.map) m.color.copy(old.color);   // in an FBX, a texture takes the place of the colour
  m.emissive.copy(old.emissive);
  m.normalScale.copy(old.normalScale);
  m.roughness = THREE.MathUtils.clamp(1 - Math.sqrt(shine / (format === 'obj' ? 1000 : 100)), 0.05, 1);   // the way Blender writes it
  old.dispose();
  return m;
}

/** A picture that did not arrive would turn the surface black. */
function drop(root: THREE.Object3D) {
  each(root, o => {
    for (const m of list(o.material)) for (const [k, t] of Object.entries(m)) {
      if (!(t instanceof THREE.Texture)) continue;
      const image = t.image as { width?: number } | null | undefined;
      if (!image || image.width === 0) { Object.assign(m, { [k]: null }); m.needsUpdate = true; }
    }
  });
}

/** Finds the files that a model names, and waits for them. */
class Parts {
  readonly manager = new THREE.LoadingManager();
  readonly missing = new Set<string>();
  private stamp = `?${Date.now()}`;   // the browser would show an old picture again if the address were the same
  private open = false;
  private then: (() => void)[] = [];

  constructor(readonly from: string) {
    this.manager.onStart = () => { this.open = true; };
    this.manager.onLoad = () => { this.open = false; for (const go of this.then.splice(0)) go(); };
    this.manager.onError = url => { this.missing.add(this.name(url)); };
    this.manager.setURLModifier(url => this.place(url));
  }

  /** Kinds of picture that a browser cannot read. */
  async pictures() {
    const [{ TGALoader }, { TIFFLoader }] = await Promise.all([import('three/examples/jsm/loaders/TGALoader.js'), import('three/examples/jsm/loaders/TIFFLoader.js')]);
    this.manager.addHandler(/\.tga$/i, new TGALoader(this.manager));
    this.manager.addHandler(/\.tiff?$/i, new TIFFLoader(this.manager));
  }

  /** Files name their parts in many ways: with backslashes, with spaces, or as they were called on another computer. */
  private place(url: string) {
    if (!this.from || !url.startsWith(this.from) || url.endsWith(this.stamp)) return url;   // a picture inside the file has an address of its own
    const path = url.slice(this.from.length).replace(/\\/g, '/'), far = /^([a-z]:)?\//i.test(path);
    const plain = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
    return this.from + (far ? path.slice(path.lastIndexOf('/') + 1) : path).split('/').map(s => encodeURIComponent(plain(s))).join('/') + this.stamp;
  }
  private name(url: string) {
    if (/^(blob|data):/.test(url)) return 'a picture inside the file';
    const path = this.place(url).slice(0, -this.stamp.length);
    return decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
  }

  settled() { return new Promise<void>(done => { if (this.open) this.then.push(done); else done(); }); }
}
