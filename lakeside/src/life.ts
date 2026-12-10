import * as THREE from 'three';
import { rng } from './noise';
import { shoreDist, ISLAND, islandDist, PEAKS } from './geo';

/** Doonga: long narrow wooden boat lofted from cross-sections, pointed rising ends. */
function hullGeometry() {
  const L = 7.2, W = 1.35, D = 0.62;
  const NS = 16, NR = 9;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= NS; i++) {
    const s = i / NS;
    const x = (s - 0.5) * L;
    const taper = Math.max(0.05, Math.pow(Math.sin(Math.PI * s), 0.6));
    const rise = 0.35 * Math.pow(Math.abs(s - 0.5) * 2, 3);
    for (let k = 0; k <= NR; k++) {
      const a = (k / NR) * Math.PI; // 0..pi across the hull
      const y = -Math.sin(a) * D * (0.4 + 0.6 * taper) + D + rise;
      const z = Math.cos(a) * (W / 2) * taper;
      pos.push(x, y, z);
      const inner = 0; // outside: paint, top rim: dark
      col.push(k === 0 || k === NR ? 0.3 : 1, k === 0 || k === NR ? 0.15 : 1, k === 0 || k === NR ? 0.12 : 1, inner);
    }
  }
  for (let i = 0; i < NS; i++)
    for (let k = 0; k < NR; k++) {
      const a = i * (NR + 1) + k, b = a + NR + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const c3: number[] = [];
  for (let i = 0; i < col.length; i += 4) c3.push(col[i], col[i + 1], col[i + 2]);
  g.setAttribute('color', new THREE.Float32BufferAttribute(c3, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const BOAT_COLORS = ['#2457b3', '#2457b3', '#2e6fd0', '#c8352b', '#c8352b', '#e3b22a', '#3f9a4a', '#4aa3d8', '#1f3f86', '#d2462f', '#f1efe8'];
const VEST = ['#ff7a1a', '#ffb000', '#ff5a1f', '#f3d21c', '#ff8c2e'];

export interface Life {
  group: THREE.Group;
  update(t: number): void;
}

export function buildLife(): Life {
  const R = rng(777);
  const group = new THREE.Group();
  group.name = 'life';
  type Boat = { x: number; z: number; rot: number; moving?: { cx: number; cz: number; r: number; w: number; ph: number }; people: number; phase: number };
  const boats: Boat[] = [];

  // moored rows at Barahi ghat and along the promenade (bows to the shore)
  const ghats = [
    { z: -40, n: 34 }, { z: 60, n: 26 }, { z: -330, n: 14 }, { z: -620, n: 12 }, { z: 200, n: 14 }, { z: -900, n: 8 },
  ];
  for (const gh of ghats) {
    for (let i = 0; i < gh.n; i++) {
      const z = gh.z + (i - gh.n / 2) * 1.75 + (R() - 0.5) * 0.4;
      // find shoreline x at this z
      let x = 40;
      while (shoreDist(x, z) > 0 && x > -200) x -= 1;
      x -= 4.2 + (i % 3 === 0 ? 7.5 : 0) + R() * 0.8;
      boats.push({ x, z, rot: Math.PI + (R() - 0.5) * 0.15, people: 0, phase: R() * 6 });
    }
  }
  // at the island jetty
  for (let i = 0; i < 12; i++) {
    boats.push({ x: ISLAND.x + 6 + i * 1.8, z: ISLAND.z + ISLAND.hz + 7.5, rot: Math.PI / 2 + (R() - 0.5) * 0.2, people: R() < 0.5 ? 3 : 0, phase: R() * 6 });
  }
  // boats out on the lake: slow loops, full of tourists in orange vests
  for (let i = 0; i < 34; i++) {
    let cx = 0, cz = 0;
    for (let tries = 0; tries < 50; tries++) {
      cx = -1800 + R() * 1700;
      cz = -900 + R() * 1350;
      if (shoreDist(cx, cz) < -60 && islandDist(cx, cz) > 30) break;
    }
    const r = 20 + R() * 60;
    boats.push({ x: cx, z: cz, rot: 0, people: 2 + Math.floor(R() * 4), phase: R() * 6, moving: { cx, cz, r, w: (R() < 0.5 ? -1 : 1) * (0.7 + R() * 0.6) / r, ph: R() * 6 } });
  }
  // a few right in front of Tal Barahi (as in the photo)
  for (let i = 0; i < 8; i++) {
    const x = ISLAND.x - 30 + i * 9 + R() * 3, z = ISLAND.z + ISLAND.hz + 14 + R() * 10;
    boats.push({ x, z, rot: (R() - 0.5) * 0.6, people: 3 + Math.floor(R() * 3), phase: R() * 6 });
  }

  const hull = hullGeometry();
  const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
  const hulls = new THREE.InstancedMesh(hull, hullMat, boats.length);
  boats.forEach((b, i) => hulls.setColorAt(i, new THREE.Color(BOAT_COLORS[Math.floor(R() * BOAT_COLORS.length)])));
  hulls.castShadow = true;
  hulls.receiveShadow = true;
  group.add(hulls);
  // plank benches (dark wood) inside each hull
  const benchGeo = new THREE.BoxGeometry(0.22, 0.06, 1.1);
  const benches = new THREE.InstancedMesh(benchGeo, new THREE.MeshStandardMaterial({ color: '#5b4632', roughness: 0.9 }), boats.length * 3);
  group.add(benches);
  // people: body (vest) + head
  const seats: { b: number; off: number; c: THREE.Color }[] = [];
  boats.forEach((b, i) => {
    for (let k = 0; k < b.people; k++) seats.push({ b: i, off: -2.2 + k * 1.15, c: new THREE.Color(VEST[Math.floor(R() * VEST.length)]) });
  });
  const bodyGeo = new THREE.CapsuleGeometry(0.24, 0.36, 3, 8);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), Math.max(1, seats.length));
  seats.forEach((s, i) => bodies.setColorAt(i, s.c));
  const headGeo = new THREE.SphereGeometry(0.14, 10, 8);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: '#3a2a20', roughness: 0.7 }), Math.max(1, seats.length));
  bodies.castShadow = heads.castShadow = true;
  group.add(bodies, heads);

  // paragliders over Sarangkot and the lake
  const gliders: { cx: number; cz: number; y: number; r: number; w: number; ph: number; c: string }[] = [];
  const GL = ['#e8402b', '#f6c21a', '#2f7de1', '#ffffff', '#7a3fd1', '#2bb673', '#ff7f2a', '#e83e8c'];
  for (let i = 0; i < 9; i++) {
    gliders.push({ cx: -1500 + R() * 1600, cz: -2200 + R() * 1300, y: 260 + R() * 520, r: 60 + R() * 120, w: (0.05 + R() * 0.04) * (R() < 0.5 ? -1 : 1), ph: R() * 6, c: GL[i % GL.length] });
  }
  const wing = new THREE.SphereGeometry(1, 16, 4, 0, Math.PI * 2, 0, 0.55);
  wing.scale(5.5, 2.2, 1.6);
  const gliderMeshes = gliders.map((gl) => {
    const g = new THREE.Group();
    const w = new THREE.Mesh(wing, new THREE.MeshStandardMaterial({ color: gl.c, roughness: 0.6, side: THREE.DoubleSide }));
    const pilot = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.6, 2, 6), new THREE.MeshStandardMaterial({ color: '#333' }));
    pilot.position.y = -6.5;
    g.add(w, pilot);
    group.add(g);
    return g;
  });

  // clouds clinging to the peaks (soft billboards)
  const cloudTex = makeCloudTexture();
  const clouds: THREE.Sprite[] = [];
  const cloudSpots: [string, number, number, number, number][] = [
    ['Annapurna South', 5200, 3800, 7200, 0.75],
    ['Annapurna South', -3500, 2600, 4800, 0.45],
    ['Machhapuchhre', 2800, 900, 4200, 0.45],
    ['Annapurna II', -2000, 2200, 6000, 0.5],
    ['Lamjung Himal', 0, 3000, 6500, 0.4],
  ];
  for (const [name, dx, dy, size, op] of cloudSpots) {
    const p = PEAKS.find((k) => k.name === name)!;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, color: '#eef3fa', transparent: true, opacity: op, depthWrite: false, fog: false }));
    s.position.set(p.x + dx, p.h * 0.62 + dy, p.z + 2500);
    s.scale.set(size, size * 0.42, 1);
    group.add(s);
    clouds.push(s);
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const boatPos = boats.map(() => ({ x: 0, z: 0, rot: 0, y: 0, roll: 0 }));

  function update(t: number) {
    boats.forEach((b, i) => {
      let x = b.x, z = b.z, rot = b.rot;
      if (b.moving) {
        const a = b.moving.ph + t * b.moving.w * 1.0;
        x = b.moving.cx + Math.cos(a) * b.moving.r;
        z = b.moving.cz + Math.sin(a) * b.moving.r;
        rot = -a + (b.moving.w > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
      const y = 0.02 * Math.sin(t * 1.3 + b.phase) - 0.18;
      const roll = 0.025 * Math.sin(t * 0.9 + b.phase * 2);
      e.set(roll, rot, 0.012 * Math.sin(t * 1.1 + b.phase), 'YXZ');
      q.setFromEuler(e);
      m.compose(v.set(x, y, z), q, one);
      hulls.setMatrixAt(i, m);
      boatPos[i] = { x, z, rot, y, roll };
      for (let k = 0; k < 3; k++) {
        const off = -2 + k * 2;
        m.compose(v.set(x + Math.cos(rot) * off, y + 0.62, z - Math.sin(rot) * off), q, one);
        benches.setMatrixAt(i * 3 + k, m);
      }
    });
    hulls.instanceMatrix.needsUpdate = true;
    benches.instanceMatrix.needsUpdate = true;
    seats.forEach((s, i) => {
      const bp = boatPos[s.b];
      const x = bp.x + Math.cos(bp.rot) * s.off, z = bp.z - Math.sin(bp.rot) * s.off;
      m.makeTranslation(x, bp.y + 0.95, z);
      bodies.setMatrixAt(i, m);
      m.makeTranslation(x, bp.y + 1.42, z);
      heads.setMatrixAt(i, m);
    });
    bodies.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    gliders.forEach((gl, i) => {
      const a = gl.ph + t * gl.w;
      const g = gliderMeshes[i];
      g.position.set(gl.cx + Math.cos(a) * gl.r, gl.y - t * 0.9, gl.cz + Math.sin(a) * gl.r);
      g.rotation.set(0, -a + (gl.w > 0 ? 0 : Math.PI), gl.w > 0 ? -0.25 : 0.25, 'YXZ');
    });
    clouds.forEach((c, i) => {
      c.position.x += Math.sin(t * 0.01 + i) * 0.4;
    });
  }
  update(0);
  return { group, update };
}

function makeCloudTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const R = rng(31);
  for (let i = 0; i < 70; i++) {
    const x = S * (0.15 + 0.7 * R()), y = S * (0.35 + 0.35 * R() * R());
    const r = S * (0.06 + 0.12 * R());
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    const shade = 225 + Math.floor(30 * (1 - (y / S - 0.35) * 2));
    grd.addColorStop(0, `rgba(${shade},${shade},${Math.min(255, shade + 6)},0.35)`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
