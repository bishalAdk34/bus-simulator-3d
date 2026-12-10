import type { RoadPath, SetPiece } from '../road/RoadPath';
import type { Bus } from '../bus/Bus';

/**
 * Gameplay for the stretch set pieces (RoadPath.setPieces):
 *  - a heads-up as you approach each one,
 *  - police check post: crawl past the booth (≤ 12 km/h) or pay a fine,
 *  - school speed breakers: hit them fast and passengers fly out of their seats,
 *  - haat market: people on the road, slow down,
 *  - road works / landslide: loose gravel and mud (comfort drops with speed).
 */
export type HazardEvent =
  | { type: 'warn'; text: string }
  | { type: 'fine'; amount: number; text: string }
  | { type: 'ok'; text: string }
  | { type: 'thud'; severity: number } // 0..1
  | { type: 'crowd' }
  | { type: 'checkpost' }; // the bus passed the police booth (overloading is checked by the game)

const WARN: Record<SetPiece['kind'], (sp: SetPiece) => string> = {
  roadworks: () => '🚧 सडक निर्माण · Road works ahead: one lane of loose gravel. Slow down!',
  landslide: () => '⛰ पहिरो · Fresh landslide ahead: mud and rocks on the road. Go slow!',
  checkpost: () => '🚓 प्रहरी चेकपोस्ट · Police check post ahead: crawl past the booth (under 12 km/h)',
  overhang: () => '🪨 Rock overhang ahead: narrow road under the cliff',
  treeTunnel: () => '🌳 Into the deep forest: trees arch over the road',
  ladder: (sp) => `↩ ${sp.at.length} ghumtis (hairpins) ahead: brake before each one, honk on the blind ones`,
  school: () => '🏫 विद्यालय क्षेत्र · School zone: speed breakers and children crossing',
  bridge: () => '🌉 Narrow bridge over the khola ahead',
  haat: () => '🧺 हाट बजार · Market day: people and goats on the road. Slow down and honk!',
};

export class Hazards {
  events: HazardEvent[] = [];
  private warned = new Set<SetPiece>();
  private passed = new Set<string>();
  private lastS = 0;
  private crowdT = 0;

  constructor(private path: RoadPath) {}

  reset(s: number) {
    this.warned.clear();
    this.passed.clear();
    this.lastS = s;
    this.crowdT = 0;
  }

  /** Comfort lost per second right now on rough road (loose gravel / mud). */
  roughComfort(bus: Bus): number {
    const r = this.path.roughAt(bus.s);
    return r > 0.05 ? r * Math.max(0, bus.kmh - 15) * 0.12 : 0;
  }

  update(dt: number, bus: Bus) {
    this.events.length = 0;
    const s = bus.s;
    const prev = this.lastS;
    this.lastS = s;
    // teleports (crash recovery, continue from stop): don't fire every crossing in between
    if (Math.abs(s - prev) > 60) return;
    const kmh = bus.kmh;
    this.crowdT = Math.max(0, this.crowdT - dt);
    for (const sp of this.path.setPieces) {
      if (!this.warned.has(sp) && s > sp.s0 - 170 && s < sp.s0 - 10) {
        this.warned.add(sp);
        this.events.push({ type: 'warn', text: WARN[sp.kind](sp) });
      }
      if (s < sp.s0 - 40 || s > sp.s1 + 40) continue;
      const crossed = (x: number) => prev < x && s >= x;
      if (sp.kind === 'checkpost') {
        const booth = sp.at[0];
        const key = `cp${booth}`;
        if (crossed(booth) && !this.passed.has(key)) {
          this.passed.add(key);
          this.events.push({ type: 'checkpost' });
          if (kmh > 12) this.events.push({ type: 'fine', amount: 300, text: '🚓 Police whistle! You drove through the check post. Fine −रु 300' });
          else this.events.push({ type: 'ok', text: '🚓 Police: "ठिक छ, जानुस्!" (All good, go on)' });
        }
      } else if (sp.kind === 'school') {
        for (const h of sp.at) {
          const key = `h${h}`;
          if (crossed(h) && !this.passed.has(key)) {
            this.passed.add(key);
            if (kmh > 14) this.events.push({ type: 'thud', severity: Math.min(1, (kmh - 14) / 26) });
          }
        }
      } else if (sp.kind === 'haat') {
        if (s > sp.s0 && s < sp.s1 && kmh > 22 && this.crowdT <= 0) {
          this.crowdT = 6;
          this.events.push({ type: 'crowd' });
        }
      }
    }
  }
}
