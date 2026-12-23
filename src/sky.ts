// A sky of the user's own: one picture of everything around a point. The model stands in it and is lit by it.
import * as THREE from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { Sky } from './desk';
import type { Light } from './lights';

/** `key`, `power` and `from` describe its sun, like those of the lights that come with the app. */
export interface Dome extends Pick<Light, 'key' | 'power' | 'from'> { id: string; picture: THREE.Texture; pale: boolean; dispose(): void }

export async function dome(sky: Sky, data: ArrayBuffer, widest: number): Promise<Dome> {
  const picture = await load(data, sky.ending), { width, height } = picture.image as { width: number; height: number };
  const dispose = () => { picture.dispose(); (picture.image as Partial<ImageBitmap>).close?.(); };
  const wrong = Math.abs(width / height - 2) > 0.02 ? `It is ${width} × ${height} px. A sky shows everything around one point and is twice as wide as it is tall.`
    : width > widest ? `It is ${width} px wide, and this graphics card takes up to ${widest}.` : '';
  if (wrong) { dispose(); throw new Error(wrong); }
  picture.mapping = THREE.EquirectangularReflectionMapping;
  return { id: sky.id, picture, dispose, ...sun(picture) };
}

async function load(data: ArrayBuffer, ending: string): Promise<THREE.Texture> {
  if (ending === 'hdr' || ending === 'exr') {
    const url = URL.createObjectURL(new Blob([data]));
    try { return await (ending === 'hdr' ? new HDRLoader() : new EXRLoader()).loadAsync(url); } finally { URL.revokeObjectURL(url); }
  }
  const t = new THREE.Texture(await createImageBitmap(new Blob([data]), { colorSpaceConversion: 'none', imageOrientation: 'flipY' }));
  t.flipY = false;   // the bitmap is turned already
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Linear colours of a picture, a few at a time. The first row is the lowest one. */
function samples(t: THREE.Texture) {
  if (t instanceof THREE.DataTexture) {
    const { width, height, data } = t.image as unknown as { width: number; height: number; data: Uint16Array | Float32Array };
    const parts = data.length / width / height, step = Math.max(1, Math.floor(width / 1024));
    const value = (i: number) => { const v = data instanceof Uint16Array ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]; return Number.isFinite(v) ? Math.max(0, v) : 65504; };
    const at = (x: number, y: number) => { const i = ((t.flipY ? height - 1 - y * step : y * step) * width + x * step) * parts; return [value(i), value(i + (parts > 2 ? 1 : 0)), value(i + (parts > 2 ? 2 : 0))]; };
    return { wide: Math.floor(width / step), tall: Math.floor(height / step), at };
  }
  const wide = 512, tall = 256, c = Object.assign(document.createElement('canvas'), { width: wide, height: tall }).getContext('2d', { willReadFrequently: true })!;
  c.drawImage(t.image as ImageBitmap, 0, 0, wide, tall);
  const { data } = c.getImageData(0, 0, wide, tall), value = (i: number) => ((data[i] / 255 + 0.055) / 1.055) ** 2.4;
  return { wide, tall, at: (x: number, y: number) => { const i = (y * wide + x) * 4; return [value(i), value(i + 1), value(i + 2)]; } };
}

/** The brightest part of the upper half casts the shadows. The less it stands out, the softer they are. */
function sun(t: THREE.Texture): Omit<Dome, 'id' | 'picture' | 'dispose'> {
  const { wide, tall, at } = samples(t), across = 64, up = 16, half = Math.floor(tall / 2);
  const parts = Array.from({ length: across * up }, () => ({ light: 0, count: 0, colour: [0, 0, 0], way: new THREE.Vector3() }));
  let total = 0, weight = 0;
  for (let y = half; y < tall; y++) {
    const pitch = ((y + 0.5) / tall - 0.5) * Math.PI, flat = Math.cos(pitch);
    for (let x = 0; x < wide; x++) {
      const turn = ((x + 0.5) / wide - 0.5) * 2 * Math.PI, c = at(x, y), l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      const part = parts[Math.min(up - 1, Math.floor((y - half) / (tall - half) * up)) * across + Math.floor(x / wide * across)];
      part.light += l; part.count++;
      c.forEach((v, i) => { part.colour[i] += v; });
      part.way.x += Math.cos(turn) * flat * l; part.way.y += Math.sin(pitch) * l; part.way.z += Math.sin(turn) * flat * l;
      total += Math.min(l, 4) * flat; weight += flat;   // the sun itself is not how bright the sky is
    }
  }
  const mean = total / weight, best = parts.reduce((a, b) => b.light / b.count > a.light / a.count ? b : a), way = best.way.normalize();
  if (!way.lengthSq()) way.set(-0.5, 0.8, 0.6);   // a black sky
  way.y = Math.max(way.y, 0.2);                   // a sun on the horizon would throw shadows out of sight
  const most = Math.max(...best.colour) || 1, key = new THREE.Color(...best.colour.map(v => v / most) as [number, number, number]).lerp(new THREE.Color(1, 1, 1), 0.25);
  const stands = Math.log2(Math.max(1, best.light / best.count / (mean || 1)));
  return { key: `#${key.getHexString()}`, power: Math.PI * mean * Math.min(2, 0.35 * stands), from: way.toArray(), pale: mean > 0.18 };
}
