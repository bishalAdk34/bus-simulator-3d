import * as THREE from 'three';
import { ISLAND, PAGODA, heightAt } from './geo';
import { bigTree } from './trees';
import { rng } from './noise';

const std = (color: string, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const GOLD = new THREE.MeshStandardMaterial({ color: '#e0b04a', roughness: 0.28, metalness: 1 });

function shadowAll(o: THREE.Object3D) {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return o;
}

/** Superellipse outline of the island platform. */
function islandShape(scale = 1) {
  const s = new THREE.Shape();
  const N = 64;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a), si = Math.sin(a);
    const x = Math.sign(c) * Math.pow(Math.abs(c), 0.5) * ISLAND.hx * scale;
    const y = Math.sign(si) * Math.pow(Math.abs(si), 0.5) * ISLAND.hz * scale;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  return s;
}

/** Nepali two-tier pagoda: brick-red walls, carved wood, grey metal roofs, gilded pinnacle. */
export function pagodaTemple(scale = 1) {
  const g = new THREE.Group();
  const white = std('#efeae0', 0.9);
  const brick = std('#9b3a2a', 0.85);
  const wood = std('#3d2418', 0.8);
  const roof = std('#8f979b', 0.45, 0.55);
  const trim = std('#b3332b', 0.7);
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    g.add(m);
    return m;
  };
  // stepped white plinth
  add(new THREE.BoxGeometry(11, 0.7, 11), white, 0.35);
  add(new THREE.BoxGeometry(9.4, 0.7, 9.4), white, 1.05);
  // ground storey
  add(new THREE.BoxGeometry(6.2, 3.4, 6.2), brick, 1.4 + 1.7);
  // carved wooden window band + columns
  add(new THREE.BoxGeometry(6.35, 0.9, 6.35), wood, 3.9);
  for (let i = 0; i < 4; i++) {
    for (let k = -1; k <= 1; k++) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.6, 0.28), wood);
      const a = (i * Math.PI) / 2;
      col.position.set(Math.cos(a) * 3.2 + Math.sin(a) * k * 2, 2.7, Math.sin(a) * 3.2 - Math.cos(a) * k * 2);
      g.add(col);
    }
  }
  // lower roof (hipped) with red trim band and struts
  const r1 = add(new THREE.CylinderGeometry(2.6, 7.6, 2.0, 4, 1), roof, 5.4);
  r1.rotation.y = Math.PI / 4;
  const band1 = add(new THREE.CylinderGeometry(7.65, 7.65, 0.35, 4, 1, true), trim, 4.42);
  band1.rotation.y = Math.PI / 4;
  // upper storey
  add(new THREE.BoxGeometry(3.8, 2.4, 3.8), brick, 7.4);
  add(new THREE.BoxGeometry(3.95, 0.6, 3.95), wood, 8.3);
  const r2 = add(new THREE.CylinderGeometry(0.6, 5.0, 1.8, 4, 1), roof, 9.5);
  r2.rotation.y = Math.PI / 4;
  const band2 = add(new THREE.CylinderGeometry(5.05, 5.05, 0.3, 4, 1, true), trim, 8.62);
  band2.rotation.y = Math.PI / 4;
  // gilded gajur (pinnacle)
  const pin = new THREE.Group();
  const p1 = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), GOLD);
  p1.position.y = 10.7;
  const p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.42, 1.0, 12), GOLD);
  p2.position.y = 11.5;
  const p3 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.1, 12), GOLD);
  p3.position.y = 12.5;
  const um = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.35, 16, 1, true), GOLD);
  um.position.y = 12.05;
  pin.add(p1, p2, p3, um);
  g.add(pin);
  // hanging gold banner (pataka) from the top
  const pat = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5.6, 0.04), GOLD);
  pat.position.set(0, 8.2, 3.3);
  pat.rotation.x = -0.75;
  g.add(pat);
  g.scale.setScalar(scale);
  return shadowAll(g);
}

/** Tal Barahi: walled island platform, railings, the pagoda, big shade trees, a palm, lamps and a jetty. */
export function buildTalBarahi() {
  const g = new THREE.Group();
  const top = 1.9;
  // retaining wall
  const wall = new THREE.Mesh(
    new THREE.ExtrudeGeometry(islandShape(), { depth: top + 1.5, bevelEnabled: false, curveSegments: 4 }),
    std('#ddd3bb', 0.92),
  );
  wall.rotation.x = -Math.PI / 2;
  wall.position.y = -1.5;
  g.add(wall);
  // paved top
  const pave = new THREE.Mesh(new THREE.ShapeGeometry(islandShape(0.985)), std('#c9c0ad', 0.95));
  pave.rotation.x = -Math.PI / 2;
  pave.position.y = top + 0.02;
  g.add(pave);
  // railing: white posts + red/white panels along the rim
  const pts = islandShape(0.97).getSpacedPoints(120);
  const postGeo = new THREE.BoxGeometry(0.16, 1.1, 0.16);
  const posts = new THREE.InstancedMesh(postGeo, std('#f4f1ea', 0.7), pts.length);
  const m = new THREE.Matrix4();
  pts.forEach((p, i) => {
    m.makeTranslation(p.x, top + 0.55, -p.y);
    posts.setMatrixAt(i, m);
  });
  g.add(posts);
  const railPos: number[] = [];
  const railCol: number[] = [];
  const red = new THREE.Color('#c0392b'), wh = new THREE.Color('#f2efe8');
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (a.distanceTo(b) < 0.05) continue;
    // leave the front (south side, toward the ghat) open at the steps
    if (Math.abs(a.x) < 4 && a.y < 0) continue;
    for (const [y0, y1, c] of [[top + 0.95, top + 1.08, red], [top + 0.25, top + 0.85, i % 2 ? red : wh]] as [number, number, THREE.Color][]) {
      railPos.push(a.x, y0, -a.y, b.x, y0, -b.y, b.x, y1, -b.y, a.x, y0, -a.y, b.x, y1, -b.y, a.x, y1, -a.y);
      for (let k = 0; k < 6; k++) railCol.push(c.r, c.g, c.b);
    }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
  rg.setAttribute('color', new THREE.Float32BufferAttribute(railCol, 3));
  rg.computeVertexNormals();
  g.add(new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide })));
  // steps down to the water at the front
  for (let i = 0; i < 6; i++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(7, 0.36, 1), std('#d6cdb7', 0.95));
    st.position.set(0, top - 0.3 - i * 0.36, ISLAND.hz + 0.4 + i * 0.75);
    g.add(st);
  }
  // pagoda, off-centre to the west like the real one
  const temple = pagodaTemple(1.25);
  temple.position.set(-17, top, 1);
  g.add(temple);
  // small shrine buildings
  const shrine = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 3.5), std('#e9e3d6'));
  shrine.position.set(-5, top + 1.5, -8);
  g.add(shrine);
  const shrineRoof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.3, 4), std('#2f6db5', 0.5, 0.3));
  shrineRoof.position.set(-5, top + 3.1, -8);
  g.add(shrineRoof);
  // big shade trees fill the east and middle (as in the photo), keep the pagoda's front clear
  const spots: [number, number, number][] = [
    [-6, 4, 17], [3, -8, 19], [12, 5, 18], [21, -8, 17], [29, 3, 16], [35, -7, 13], [-1, 12, 13], [16, 12, 14], [8, -14, 15], [24, 12, 12], [-12, -12, 13],
  ];
  spots.forEach(([x, z, h], i) => g.add(bigTree(x, top, z, h, 300 + i)));
  // tall palm on the east end
  g.add(palm(36, top, 9, 17));
  // lamp posts
  const lampMat = std('#e8e8e8', 0.5, 0.3);
  for (const [x, z] of [[-8, 16], [8, 16], [-30, 14], [26, 15], [-38, 0], [39, -3]] as [number, number][]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 6, 6), lampMat);
    pole.position.set(x, top + 3, z);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.18, 0.3), lampMat);
    head.position.set(x, top + 6, z);
    g.add(pole, head);
  }
  // jetty for the boats
  const jetty = new THREE.Mesh(new THREE.BoxGeometry(22, 0.4, 3), std('#8a7a62', 0.9));
  jetty.position.set(14, 0.5, ISLAND.hz + 2.2);
  g.add(jetty);
  g.position.set(ISLAND.x, 0, ISLAND.z);
  g.name = 'tal-barahi';
  return shadowAll(g);
}

function palm(x: number, y: number, z: number, h: number) {
  const g = new THREE.Group();
  const trunkCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.8, h * 0.5, 0.2), new THREE.Vector3(0.4, h, 0));
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 12, 0.28, 7), std('#6f6150', 0.95));
  g.add(trunk);
  const frond = std('#6c8c36', 0.8);
  frond.side = THREE.DoubleSide;
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 5.6, 2, 5), frond);
    const p = leaf.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      const yy = p.getY(k) + 2.6;
      p.setZ(k, -0.06 * yy * yy);
      p.setY(k, yy);
      p.setX(k, p.getX(k) * (1 - yy / 6));
    }
    leaf.geometry.computeVertexNormals();
    leaf.position.set(0.4, h, 0);
    leaf.rotation.set(-0.55 - (i % 3) * 0.35, a, 0, 'YXZ');
    g.add(leaf);
  }
  g.position.set(x, y, z);
  return g;
}

/** World Peace Pagoda (Shanti Stupa) on the Rani Ban ridge. */
export function buildPeacePagoda() {
  const g = new THREE.Group();
  const white = std('#f4f2ee', 0.75);
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    g.add(m);
    return m;
  };
  // paved terrace
  add(new THREE.CylinderGeometry(25, 26, 1.2, 64), std('#d4ccbb', 0.95), 0.0);
  // lower drum with railing
  add(new THREE.CylinderGeometry(21, 21.5, 4.5, 64), white, 2.6);
  add(new THREE.TorusGeometry(21.2, 0.25, 6, 64), std('#d7c070', 0.4, 0.6), 5.9).rotation.x = Math.PI / 2;
  const rail = add(new THREE.CylinderGeometry(21.3, 21.3, 1.0, 64, 1, true), white, 5.4);
  (rail.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  // second drum
  add(new THREE.CylinderGeometry(15.5, 16, 3.6, 64), white, 6.9);
  add(new THREE.CylinderGeometry(13.6, 13.8, 1.8, 64), white, 9.4);
  // dome
  const dome = add(new THREE.SphereGeometry(12.6, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), white, 10.2);
  dome.scale.y = 1.05;
  // harmika and spire
  add(new THREE.BoxGeometry(4.2, 2.4, 4.2), white, 24.2);
  add(new THREE.BoxGeometry(4.6, 0.4, 4.6), GOLD, 25.5);
  for (let i = 0; i < 9; i++) add(new THREE.CylinderGeometry(1.5 - i * 0.12, 1.6 - i * 0.12, 0.7, 24), GOLD, 26.2 + i * 0.85);
  add(new THREE.ConeGeometry(1.0, 3.2, 24), GOLD, 35.6);
  add(new THREE.SphereGeometry(0.45, 16, 12), GOLD, 37.4);
  // four golden Buddhas in niches on the second drum
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const niche = new THREE.Group();
    const back = new THREE.Mesh(new THREE.BoxGeometry(3.4, 4.4, 0.8), std('#ece7dc', 0.8));
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 12), GOLD);
    body.scale.set(1, 1.15, 0.7);
    body.position.set(0, -0.4, 0.6);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), GOLD);
    head.position.set(0, 1.15, 0.6);
    niche.add(back, body, head);
    niche.position.set(Math.cos(a) * 15.6, 7.6, Math.sin(a) * 15.6);
    niche.lookAt(Math.cos(a) * 40, 7.6, Math.sin(a) * 40);
    g.add(niche);
  }
  // stairs down the front and a couple of buildings in the clearing
  for (let i = 0; i < 6; i++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(6, 0.75, 1.4), white);
    st.position.set(0, 0.4 + i * 0.75, 21.5 + 7 - i * 1.4);
    g.add(st);
  }
  const R = rng(5);
  const bldgMat = std('#ebe6dc', 0.85);
  const roofMat = std('#3c7b4d', 0.6, 0.2);
  for (const [x, z, w, d] of [[46, 6, 14, 8], [40, 24, 9, 7], [-44, 16, 10, 6]] as number[][]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d), bldgMat);
    const yy = heightAt(PAGODA.x + x, PAGODA.z + z) - PAGODA.y;
    b.position.set(x, yy + 2, z);
    const r = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.4, d + 0.8), roofMat);
    r.position.set(x, yy + 4.2, z);
    g.add(b, r);
    void R;
  }
  g.position.set(PAGODA.x, PAGODA.y - 0.4, PAGODA.z);
  // face the lake (north-east)
  g.rotation.y = Math.PI * 0.8;
  g.name = 'peace-pagoda';
  return shadowAll(g);
}
