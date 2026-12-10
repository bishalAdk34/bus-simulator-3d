/**
 * Solid things beside the road the bus can hit once it leaves the tarmac:
 * houses, shops, shelters, stupas, tree trunks. Registered by the scenery
 * decorators while a chunk is built (World sets `current`), dropped again
 * when the chunk is released. Stored in a coarse XZ grid.
 *
 * Boxes are oriented like three.js objects: `yaw` is rotation.y, so the box's
 * local x axis is (cos yaw, -sin yaw) and local z is (sin yaw, cos yaw) in XZ.
 */
export interface Obstacle {
  x: number;
  z: number;
  /** half extents along local x / z (box); hz = 0 means a circle of radius hx */
  hx: number;
  hz: number;
  yaw: number;
  /** trees: instance rank 0..1, hidden (and not solid) when above the tree density */
  rank: number;
  chunk: number;
  kind: 'building' | 'tree' | 'prop';
}

export interface Contact {
  /** unit normal pushing the bus out (XZ) */
  nx: number;
  nz: number;
  depth: number;
  kind: Obstacle['kind'];
}

class ObstacleGrid {
  private cell = 16;
  private grid = new Map<number, Obstacle[]>();
  private byChunk = new Map<number, Obstacle[]>();
  /** chunk currently being decorated (-1 = not registering) */
  current = -1;
  /** tree density from the quality settings */
  density = 1;

  private key(a: number, b: number) {
    return (a + 32768) * 65536 + (b + 32768);
  }

  clearAll() {
    this.grid.clear();
    this.byChunk.clear();
    this.current = -1;
  }

  clearChunk(k: number) {
    const list = this.byChunk.get(k);
    if (!list) return;
    this.byChunk.delete(k);
    const gone = new Set(list);
    for (const [key, cell] of this.grid) {
      const keep = cell.filter((o) => !gone.has(o));
      if (keep.length === 0) this.grid.delete(key);
      else if (keep.length !== cell.length) this.grid.set(key, keep);
    }
  }

  add(o: Omit<Obstacle, 'chunk' | 'rank'> & { rank?: number }) {
    if (this.current < 0) return;
    const ob: Obstacle = { rank: 0, ...o, chunk: this.current };
    let list = this.byChunk.get(ob.chunk);
    if (!list) this.byChunk.set(ob.chunk, (list = []));
    list.push(ob);
    const r = ob.hz === 0 ? ob.hx : Math.hypot(ob.hx, ob.hz);
    const c = this.cell;
    for (let a = Math.floor((ob.x - r) / c); a <= Math.floor((ob.x + r) / c); a++) {
      for (let b = Math.floor((ob.z - r) / c); b <= Math.floor((ob.z + r) / c); b++) {
        const k = this.key(a, b);
        let cell = this.grid.get(k);
        if (!cell) this.grid.set(k, (cell = []));
        cell.push(ob);
      }
    }
  }

  /**
   * Collide an oriented box (centre x,z, heading h, half length hl, half width hw)
   * against everything nearby. Returns the deepest contact or null.
   */
  collideBox(x: number, z: number, h: number, hl: number, hw: number): Contact | null {
    const c = this.cell;
    const R = Math.hypot(hl, hw);
    const seen = new Set<Obstacle>();
    let best: Contact | null = null;
    const fx = Math.cos(h);
    const fz = Math.sin(h);
    const rx = -fz;
    const rz = fx;
    for (let a = Math.floor((x - R) / c); a <= Math.floor((x + R) / c); a++) {
      for (let b = Math.floor((z - R) / c); b <= Math.floor((z + R) / c); b++) {
        const cell = this.grid.get(this.key(a, b));
        if (!cell) continue;
        for (const o of cell) {
          if (seen.has(o)) continue;
          seen.add(o);
          if (o.kind === 'tree' && o.rank >= this.density) continue;
          const ct = o.hz === 0 ? circleVsBox(o, x, z, fx, fz, rx, rz, hl, hw) : boxVsBox(o, x, z, fx, fz, rx, rz, hl, hw);
          if (ct && (!best || ct.depth > best.depth)) best = ct;
        }
      }
    }
    return best;
  }
}

function circleVsBox(o: Obstacle, x: number, z: number, fx: number, fz: number, rx: number, rz: number, hl: number, hw: number): Contact | null {
  const dx = o.x - x;
  const dz = o.z - z;
  const lf = dx * fx + dz * fz;
  const lr = dx * rx + dz * rz;
  const cf = Math.max(-hl, Math.min(hl, lf));
  const cr = Math.max(-hw, Math.min(hw, lr));
  const ex = lf - cf;
  const ez = lr - cr;
  const d2 = ex * ex + ez * ez;
  if (d2 > o.hx * o.hx) return null;
  if (d2 > 1e-6) {
    const d = Math.sqrt(d2);
    // normal from obstacle to the bus (world)
    const nf = -ex / d;
    const nr = -ez / d;
    return { nx: nf * fx + nr * rx, nz: nf * fz + nr * rz, depth: o.hx - d, kind: o.kind };
  }
  // centre inside the box: push out along the shallowest side
  const pf = hl - Math.abs(lf);
  const pr = hw - Math.abs(lr);
  if (pf < pr) {
    const s = lf > 0 ? -1 : 1;
    return { nx: s * fx, nz: s * fz, depth: pf + o.hx, kind: o.kind };
  }
  const s = lr > 0 ? -1 : 1;
  return { nx: s * rx, nz: s * rz, depth: pr + o.hx, kind: o.kind };
}

function boxVsBox(o: Obstacle, x: number, z: number, fx: number, fz: number, rx: number, rz: number, hl: number, hw: number): Contact | null {
  // obstacle axes (three.js yaw)
  const ax = Math.cos(o.yaw);
  const az = -Math.sin(o.yaw);
  const bx = Math.sin(o.yaw);
  const bz = Math.cos(o.yaw);
  const dx = x - o.x;
  const dz = z - o.z;
  const axes: [number, number][] = [
    [fx, fz],
    [rx, rz],
    [ax, az],
    [bx, bz],
  ];
  let minPen = Infinity;
  let nX = 0;
  let nZ = 0;
  for (const [ux, uz] of axes) {
    const rA = hl * Math.abs(fx * ux + fz * uz) + hw * Math.abs(rx * ux + rz * uz);
    const rB = o.hx * Math.abs(ax * ux + az * uz) + o.hz * Math.abs(bx * ux + bz * uz);
    const dist = dx * ux + dz * uz;
    const pen = rA + rB - Math.abs(dist);
    if (pen <= 0) return null;
    if (pen < minPen) {
      minPen = pen;
      const s = dist >= 0 ? 1 : -1;
      nX = ux * s;
      nZ = uz * s;
    }
  }
  return { nx: nX, nz: nZ, depth: minPen, kind: o.kind };
}

export const obstacles = new ObstacleGrid();
