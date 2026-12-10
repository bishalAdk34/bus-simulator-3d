import { CONFIG } from './config';

/** Per-run weather. `rain` and `fog` ease in and out (0..1) so changes aren't a jump cut. */
export type WeatherKind = 'clear' | 'rain' | 'fog';

export const WEATHER_INFO: Record<WeatherKind, { icon: string; ne: string; en: string }> = {
  clear: { icon: '☀', ne: 'घमाइलो', en: 'Clear skies' },
  rain: { icon: '🌧', ne: 'झरी', en: 'Monsoon rain: wet road, less grip, brake early' },
  fog: { icon: '🌫', ne: 'हुस्सु', en: 'Thick hill fog: slow down and honk on every bend' },
};

export class Weather {
  kind: WeatherKind = 'clear';
  rain = 0;
  fog = 0;

  /** Odds for a landscape: dry Mustang rarely rains, the hills get fog. */
  static odds(mapId: string): { rain: number; fog: number } {
    const W = CONFIG.weather;
    if (mapId === 'mustang') return { rain: W.rainChance * 0.25, fog: W.fogChance * 0.3 };
    if (mapId === 'terai') return { rain: W.rainChance, fog: W.fogChance * 0.6 };
    return { rain: W.rainChance, fog: W.fogChance };
  }

  roll(mapId: string): WeatherKind {
    const o = Weather.odds(mapId);
    const r = Math.random();
    return r < o.rain ? 'rain' : r < o.rain + o.fog ? 'fog' : 'clear';
  }

  set(kind: WeatherKind, instant = false) {
    this.kind = kind;
    if (instant) {
      this.rain = kind === 'rain' ? 1 : 0;
      this.fog = kind === 'fog' ? 1 : 0;
    }
  }

  update(dt: number) {
    const k = Math.min(1, dt / 8);
    this.rain += ((this.kind === 'rain' ? 1 : 0) - this.rain) * k;
    this.fog += ((this.kind === 'fog' ? 1 : 0) - this.fog) * k;
  }

  /** Tyre grip on this road surface right now. */
  get grip(): number {
    return 1 - (1 - CONFIG.weather.wetGrip) * this.rain;
  }
}
