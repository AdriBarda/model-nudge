import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Backgrounds stay neutral grey in every light, so colours can be judged against them.
export interface Light { name: string; back: string; key: string; power: number; from: [number, number, number]; around: number; sky?: [string, string, string] }
export const LIGHTS: Record<string, Light> = {
  studio: { name: 'Studio', back: '#767676', key: '#ffffff', power: 1.9, from: [-0.5, 0.8, 0.6], around: 0.75 },
  day: { name: 'Day', back: '#a3a3a3', key: '#fff1d6', power: 4, from: [0.6, 0.75, 0.5], around: 0.9, sky: ['#5f9be6', '#dcebfa', '#8f8a80'] },
  dusk: { name: 'Dusk', back: '#565656', key: '#ffb27a', power: 3.6, from: [-0.8, 0.32, 0.5], around: 0.8, sky: ['#34408f', '#d99aa8', '#4a4360'] },
  dark: { name: 'Dark', back: '#1b1b1b', key: '#b9ccff', power: 0.7, from: [0.4, 0.8, 0.4], around: 0.16, sky: ['#2a3566', '#46507d', '#1d1f2c'] },
};

/** Reflections and soft light for each entry above, made once. */
export class Surroundings {
  private made = new Map<string, THREE.Texture>();
  private pmrem: THREE.PMREMGenerator;
  constructor(renderer: THREE.WebGLRenderer) { this.pmrem = new THREE.PMREMGenerator(renderer); }
  get(name: string) {
    let map = this.made.get(name);
    if (!map) {
      const sky = LIGHTS[name].sky;
      const scene = sky ? dome(sky) : new RoomEnvironment();
      map = this.pmrem.fromScene(scene, sky ? 0 : 0.04).texture;
      this.made.set(name, map);
    }
    return map;
  }
  dispose() { for (const t of this.made.values()) t.dispose(); this.pmrem.dispose(); }
}

function dome([top, horizon, ground]: [string, string, string]) {
  const g = new THREE.SphereGeometry(10, 32, 24), at = g.attributes.position, colours = new Float32Array(at.count * 3);
  const [a, b, c] = [top, horizon, ground].map(v => new THREE.Color(v)), mix = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    const h = at.getY(i) / 10;
    mix.copy(b).lerp(h > 0 ? a : c, Math.min(1, Math.abs(h) * (h > 0 ? 1.5 : 4)));
    mix.toArray(colours, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  return scene;
}
