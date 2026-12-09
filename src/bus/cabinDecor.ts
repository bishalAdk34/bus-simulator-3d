import * as THREE from 'three';
import { GeoBuilder, mat, vertexColorMaterial } from '../utils/geo';
import { textTexture } from '../scenery/textures';

/**
 * Nepali driver-cabin decorations, seen in the cabin camera:
 * a Ganesh murti on the middle of the dashboard (sindoor-orange, gold mukut,
 * red frame, marigold mala, musa at his feet), a brass diyo and agarbatti,
 * hibiscus and marigold offerings, a gold-tasselled dash cover with a dhaka
 * strip, "जय श्री गणेश" / "शुभ यात्रा" stickers at the top of the windshield, and a
 * swinging charm (rudraksha, brass ghanti, nimbu-mirchi) hanging from the roof.
 *
 * Local frame like the bus: +X forward, +Y up, +Z right. Things face the driver (-X).
 */
export interface CabinDecor {
  group: THREE.Group;
  charm: THREE.Object3D; // pendulum: swing with rotation.x (sideways) / rotation.z (fore-aft)
  flames: THREE.Object3D[]; // flicker by scaling
}

export interface CabinFrame {
  frontX: number; // windshield plane
  dashX: number; // dashboard centre (x)
  dashTop: number; // dashboard top surface (y)
  roofY: number;
  W: number; // bus width
  fancy: boolean; // full kitsch (local buses) vs. tidy (tourist coach)
}

const SINDOOR = '#ee5a1c';
const SINDOOR_LIGHT = '#f47b3c';
const GOLD = '#e2b02a';
const GOLD_DARK = '#b8861b';
const MARIGOLD = ['#ff8c00', '#ffc300'];
const RED = '#b3121e';

/** Ganesh murti on its pedestal, base at y = 0, facing -X. About 0.45 m tall incl. frame. */
function ganesh(g: GeoBuilder) {
  // pedestal (gold) with a red cloth and gold fringe
  g.box(0.2, 0.045, 0.24, 0, 0.0225, 0, GOLD_DARK);
  g.box(0.21, 0.012, 0.25, 0, 0.051, 0, RED);
  for (let k = 0; k < 7; k++) g.cyl(0.008, 0, 0.03, 4, -0.104, 0.036, -0.105 + k * 0.035, GOLD);

  // red round frame with a gold rim behind him (prabhamandal), and a mala over its top
  g.cyl(0.16, 0.16, 0.01, 22, 0.07, 0.24, 0, RED, 0, 0, Math.PI / 2);
  g.add(new THREE.TorusGeometry(0.16, 0.012, 6, 26), GOLD, mat(0.064, 0.24, 0, 0, Math.PI / 2, 0));
  for (let k = 0; k <= 12; k++) {
    const a = (k / 12) * Math.PI; // upper half of the frame
    g.ico(0.014, 0, 0.055, 0.24 + Math.sin(a) * 0.165, Math.cos(a) * 0.165, MARIGOLD[k % 2]);
  }

  // lotus seat
  g.cyl(0.09, 0.075, 0.03, 10, 0, 0.072, 0, '#e86f8a');
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    g.ico(0.022, 0, Math.cos(a) * 0.085, 0.08, Math.sin(a) * 0.085, '#f6a3b8', 1, 0.5, 1);
  }

  // crossed legs in a yellow dhoti, little feet
  g.box(0.085, 0.04, 0.16, -0.025, 0.105, 0, '#ffc61a');
  for (const s of [-1, 1]) g.ico(0.014, 0, -0.07, 0.1, s * 0.045, SINDOOR);

  // pot belly + chest
  g.ico(0.064, 1, -0.012, 0.155, 0, SINDOOR, 1, 1, 1.1);
  g.ico(0.05, 1, 0.004, 0.205, 0, SINDOOR, 1, 0.9, 1.18);
  // yellow sash across the chest
  g.box(0.012, 0.016, 0.1, -0.046, 0.2, 0, '#ffd21f', 0.6);

  // marigold mala hanging in a U over the chest
  for (let k = 0; k <= 10; k++) {
    const t = k / 5 - 1;
    g.ico(0.012, 0, -0.052 + Math.abs(t) * 0.012, 0.205 - 0.055 * (1 - t * t), t * 0.062, MARIGOLD[k % 2]);
  }

  // four arms: front pair (one holds a modak, one blesses), back pair raised (axe and lotus)
  for (const s of [-1, 1]) {
    g.ico(0.018, 0, -0.025, 0.185, s * 0.075, SINDOOR, 1.7, 1, 1);
    g.ico(0.034, 0, 0.012, 0.255, s * 0.085, SINDOOR, 0.6, 1.6, 0.6); // back arm, raised
    g.ico(0.014, 0, 0.012, 0.3, s * 0.1, SINDOOR); // back hand
  }
  g.ico(0.015, 0, -0.065, 0.16, 0.06, SINDOOR); // right hand
  g.ico(0.018, 1, -0.082, 0.16, 0.06, '#ffd23f'); // modak / laddoo
  g.ico(0.016, 0, -0.06, 0.205, -0.085, SINDOOR, 0.6, 1.3, 1); // abhaya hand, palm out
  g.box(0.004, 0.04, 0.004, 0.012, 0.325, 0.1, GOLD_DARK); // parashu (axe) shaft
  g.box(0.006, 0.02, 0.025, 0.012, 0.345, 0.11, '#c9c9c9'); // axe blade
  g.ico(0.018, 0, 0.012, 0.318, -0.1, '#f29bb0', 1, 0.7, 1); // lotus in hand

  // elephant head, big ears, trunk curling to his left
  g.ico(0.05, 1, -0.012, 0.27, 0, SINDOOR);
  for (const s of [-1, 1]) g.cyl(0.05, 0.05, 0.012, 12, 0.006, 0.265, s * 0.06, SINDOOR_LIGHT, 0, s * 0.35, Math.PI / 2);
  const trunk: [number, number, number, number][] = [
    [-0.057, 0.248, 0, 0.021],
    [-0.072, 0.222, 0.004, 0.018],
    [-0.078, 0.196, 0.011, 0.016],
    [-0.076, 0.172, 0.024, 0.014],
    [-0.066, 0.158, 0.038, 0.012],
    [-0.056, 0.162, 0.05, 0.01],
  ];
  for (const [x, y, z, r] of trunk) g.ico(r, 0, x, y, z, SINDOOR);
  g.cyl(0, 0.007, 0.032, 5, -0.062, 0.238, -0.026, '#fff8e6', 0, 0, Math.PI / 2 + 0.5); // one whole tusk
  g.cyl(0, 0.006, 0.014, 5, -0.058, 0.24, 0.026, '#fff8e6', 0, 0, Math.PI / 2 + 0.5); // and the broken one
  for (const s of [-1, 1]) {
    g.ico(0.0085, 0, -0.05, 0.285, s * 0.022, '#fffdf5');
    g.ico(0.0055, 0, -0.057, 0.285, s * 0.022, '#111');
  }
  g.box(0.004, 0.026, 0.008, -0.058, 0.305, 0, '#c8102e'); // tilak

  // gold mukut (crown) with a red jewel
  g.cyl(0.032, 0.046, 0.04, 8, -0.008, 0.318, 0, GOLD);
  g.cone(0.032, 0.075, 8, -0.008, 0.372, 0, '#f2c230');
  g.ico(0.011, 0, -0.008, 0.414, 0, '#ff2d2d');
  g.ico(0.008, 0, -0.04, 0.322, 0, '#2ecc71'); // emerald on the band

  // musa (his mouse) at the front corner of the seat, nibbling a laddoo
  g.ico(0.022, 0, -0.075, 0.072, -0.085, '#8d8d8d', 1.4, 0.8, 0.9);
  g.ico(0.012, 0, -0.1, 0.078, -0.085, '#8d8d8d');
  for (const s of [-1, 1]) g.ico(0.006, 0, -0.096, 0.09, -0.085 + s * 0.008, '#e8a0a8');
  g.ico(0.008, 0, -0.112, 0.064, -0.08, '#ffd23f');
}

export function buildCabinDecor(f: CabinFrame): CabinDecor {
  const group = new THREE.Group();
  const flames: THREE.Object3D[] = [];
  const g = new GeoBuilder();
  const { frontX, dashX, dashTop, roofY, W, fancy } = f;

  // ---- the murti, centre of the dash, a little bigger than life-size for a dash idol so it reads ----
  const gm = new GeoBuilder();
  ganesh(gm);
  const murti = new THREE.Mesh(gm.build(), vertexColorMaterial());
  const sMurti = 1.1;
  murti.scale.setScalar(sMurti);
  murti.position.set(dashX + 0.04, dashTop, -0.02);
  group.add(murti);

  // offerings around the pedestal: red hibiscus (his favourite) and marigolds, a few laddoos
  const off: [number, number, string][] = [
    [-0.2, -0.17, '#d7263d'],
    [-0.21, 0.13, '#d7263d'],
    [-0.18, -0.08, MARIGOLD[0]],
    [-0.19, 0.04, MARIGOLD[1]],
    [-0.17, 0.2, MARIGOLD[0]],
    [-0.15, -0.24, MARIGOLD[1]],
  ];
  for (const [dx, dz, c] of off) {
    g.ico(0.022, 0, dashX + dx, dashTop + 0.012, -0.02 + dz, c, 1, 0.55, 1);
    if (c === '#d7263d') g.ico(0.006, 0, dashX + dx - 0.004, dashTop + 0.022, -0.02 + dz, '#ffd21f');
  }
  for (const dz of [0.0, 0.035]) g.ico(0.016, 1, dashX - 0.15, dashTop + 0.016, -0.02 + dz + 0.05, '#ffcf3f');

  // brass diyo (oil lamp) on his right-hand side, with a live flame
  const diyoX = dashX - 0.12;
  const diyoZ = -0.29;
  g.cyl(0.04, 0.022, 0.022, 10, diyoX, dashTop + 0.011, diyoZ, '#c9a227');
  g.cyl(0.018, 0.026, 0.02, 8, diyoX, dashTop + 0.03, diyoZ, '#b08d1e');
  g.cyl(0.004, 0.004, 0.012, 4, diyoX, dashTop + 0.045, diyoZ, '#f3e6c0'); // wick
  const flame = new THREE.Group();
  flame.position.set(diyoX, dashTop + 0.05, diyoZ);
  const outer = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.045, 8), new THREE.MeshBasicMaterial({ color: '#ffb52e' }));
  outer.position.y = 0.022;
  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.024, 6), new THREE.MeshBasicMaterial({ color: '#fff4c2' }));
  inner.position.y = 0.014;
  flame.add(outer, inner);
  group.add(flame);
  flames.push(flame);

  // agarbatti (incense) in a little stand on his left, with a glowing tip
  const agX = dashX - 0.1;
  const agZ = 0.23;
  g.cyl(0.018, 0.022, 0.025, 8, agX, dashTop + 0.0125, agZ, '#6b4a2b');
  for (const tilt of [-0.18, 0.12]) {
    g.cyl(0.0025, 0.0025, 0.2, 3, agX - 0.008, dashTop + 0.11, agZ + tilt * 0.1, '#5a2e1a', tilt, 0, -0.08);
    const tip = new THREE.Mesh(new THREE.IcosahedronGeometry(0.004, 0), new THREE.MeshBasicMaterial({ color: '#ff4a1a' }));
    tip.position.set(agX - 0.016, dashTop + 0.21, agZ + tilt * 0.1 + Math.sin(tilt) * 0.1);
    group.add(tip);
  }

  if (fancy) {
    // gold tassel fringe (jhalar) along the driver-side edge of the dash cover
    const n = Math.floor((W - 0.3) / 0.055);
    for (let k = 0; k <= n; k++) {
      const z = -W / 2 + 0.15 + k * 0.055;
      g.cyl(0.01, 0, 0.055, 4, dashX - 0.31, dashTop - 0.04, z, k % 3 === 2 ? RED : GOLD);
      g.ico(0.008, 0, dashX - 0.31, dashTop - 0.008, z, GOLD_DARK);
    }
    // a dhaka-weave strip across the face of the dash
    const dhaka = [RED, '#111111', '#f5f1e6', GOLD, '#1f6f3a', RED, '#f5f1e6', '#1d3f8f'];
    const m = Math.floor((W - 0.3) / 0.04);
    for (let k = 0; k < m; k++) {
      const z = -W / 2 + 0.17 + k * 0.04;
      g.box(0.008, 0.05, 0.04, dashX - 0.305, dashTop - 0.12, z, dhaka[k % dhaka.length]);
      g.box(0.009, 0.014, 0.014, dashX - 0.307, dashTop - 0.12, z, dhaka[(k + 3) % dhaka.length], 0, 0, Math.PI / 4);
    }
  }

  const decor = new THREE.Mesh(g.build(), vertexColorMaterial());
  group.add(decor);

  // ---- windshield stickers ----
  const sticker = (tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number) => {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.position.set(x, y, z);
    s.rotation.y = -Math.PI / 2; // face the driver
    group.add(s);
  };
  const devanagari = '"Nirmala UI","Noto Sans Devanagari","Mangal",system-ui,sans-serif';
  sticker(
    textTexture([{ text: '॥ जय श्री गणेश ॥', color: '#ffd21f', size: 46, font: devanagari }], 'rgba(150,10,20,0.88)', 512, 72, '#ffd21f'),
    0.7, 0.1, frontX - 0.115, roofY - 0.185, -0.02, // high up, just under the flag fringe
  );
  if (fancy) {
    sticker(textTexture([{ text: 'शुभ यात्रा', color: '#ffffff', size: 44, font: devanagari }], 'rgba(18,90,40,0.85)', 320, 64, '#ffd21f'), 0.34, 0.07, frontX - 0.115, roofY - 0.17, 0.78);
  }

  // ---- charm hanging from the roof in the middle: thread, rudraksha, brass ghanti, red tassel, nimbu-mirchi ----
  const charm = new THREE.Group();
  charm.position.set(frontX - 0.5, roofY - 0.06, -0.3);
  const cg = new GeoBuilder();
  cg.box(0.003, 0.2, 0.003, 0, -0.1, 0, '#2a1a10');
  for (let k = 0; k < 6; k++) cg.ico(0.009, 0, 0, -0.03 - k * 0.025, 0, '#5b3218');
  cg.cyl(0.008, 0.028, 0.04, 8, 0, -0.225, 0, '#c9a227'); // ghanti (bell)
  cg.ico(0.006, 0, 0, -0.248, 0, '#8a6d16'); // clapper
  if (fancy) {
    cg.box(0.002, 0.07, 0.002, 0, -0.285, 0, '#2a1a10');
    cg.ico(0.02, 0, 0, -0.33, 0, '#c8d63a', 1, 1.15, 1); // nimbu (lime)
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      cg.cyl(0.005, 0.0015, 0.06, 4, Math.cos(a) * 0.008, -0.38, Math.sin(a) * 0.008, '#2f8f2f', 0.08 * Math.sin(a), 0, 0.08 * Math.cos(a)); // khursani
    }
    cg.cyl(0.004, 0.014, 0.04, 5, 0, -0.43, 0, RED); // tassel
  } else cg.cyl(0.004, 0.014, 0.04, 5, 0, -0.27, 0, RED);
  charm.add(new THREE.Mesh(cg.build(), vertexColorMaterial()));
  group.add(charm);

  return { group, charm, flames };
}
