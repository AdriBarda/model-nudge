// A floor of the user's own: a picture that repeats, or a model of some ground.
import * as THREE from 'three';

export interface Ground { root: THREE.Object3D; place(at: THREE.Vector3, reach: number): void; repeat(size: number): void; dispose(): void }
type Read = (part: 'color' | 'normal' | 'rough' | 'model') => Promise<ArrayBuffer>;

/** Fades out before its edge shows. */
export async function tiles(parts: string[], size: number, read: Read, sharp: number): Promise<Ground> {
  const load = async (part: 'color' | 'normal' | 'rough') => {
    if (!parts.includes(part)) return null;
    const t = new THREE.Texture(await createImageBitmap(new Blob([await read(part)]), { colorSpaceConversion: 'none', imageOrientation: 'flipY' }));
    t.flipY = false;   // the bitmap is turned already
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = sharp;
    if (part === 'color') t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const [map, normalMap, roughnessMap] = await Promise.all([load('color'), load('normal'), load('rough')]);
  const all = [map, normalMap, roughnessMap].filter(t => t !== null), fade = { value: new THREE.Vector4() };
  const material = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, roughness: roughnessMap ? 1 : 0.9, transparent: true });
  material.onBeforeCompile = s => {
    s.uniforms.fade = fade;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround; uniform vec4 fade;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= 1. - smoothstep(fade.z, fade.w, distance(vGround, fade.xy));');
  };
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mesh = new THREE.Mesh(plane, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = -1;   // see-through parts of a model go on top
  let wide = 1;
  const repeat = (to: number) => {
    size = to;
    for (const t of all) { t.repeat.setScalar(wide / size); t.offset.setScalar(-wide / size / 2); }
  };
  return {
    root: mesh, repeat,
    place(at, reach) {
      wide = reach * 2;
      mesh.position.copy(at);
      mesh.scale.setScalar(wide);
      fade.value.set(at.x, at.z, reach * 0.35, reach);
      repeat(size);
    },
    dispose() { for (const t of all) { t.dispose(); (t.image as ImageBitmap).close(); } material.dispose(); plane.dispose(); },
  };
}

/** Moved so that its surface meets the model, right under it. */
export function land(root: THREE.Object3D, dispose: () => void): Ground {
  root.position.set(0, 0, 0);
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root), middle = box.getCenter(new THREE.Vector3());
  const hit = new THREE.Raycaster(new THREE.Vector3(middle.x, box.max.y + 1, middle.z), new THREE.Vector3(0, -1, 0)).intersectObject(root, true)[0];
  const top = hit?.point.y ?? box.max.y;
  root.traverse(o => { if (o instanceof THREE.Mesh) o.receiveShadow = o.castShadow = true; });
  return { root, dispose, repeat() {}, place(at) { root.position.set(at.x - middle.x, at.y - top, at.z - middle.z); } };
}
