import { slug } from './routes';

/**
 * The khalasi (conductor) and the odd passenger. Lines are queued, shown as a
 * subtitle and spoken with:
 *   1. a recorded clip, if you dropped one into src/assets/voice/
 *      (`<lineId>-<place-slug>.mp3` first, then `<lineId>.mp3`), else
 *   2. the pre-made Nepali neural-voice clip for that exact wording
 *      (src/assets/voice/tts, made by `npm run voices`), else
 *   3. the browser's text-to-speech (a Nepali voice if the device has one,
 *      otherwise Hindi, which reads Devanagari well enough).
 */
export type Speaker = 'conductor' | 'passenger';

interface LineDef {
  who: Speaker;
  v: [string, string][]; // variants: [Nepali, Roman]
}

/** {place} = the stop being called, {dest} = final destination. */
const LINES: Record<string, LineDef> = {
  depart: {
    who: 'conductor',
    v: [
      ['{dest}, {dest}! आउनुस् आउनुस्, सिट खाली छ!', '{destR}, {destR}! Aaunus aaunus, seat khali chha!'],
      ['{dest} जाने, छिटो चढ्नुस्! गाडी छुट्यो!', '{destR} jaane, chhito chadhnus! Gaadi chhutyo!'],
    ],
  },
  jaam: {
    who: 'conductor',
    v: [
      ['जाम जाम! हुन्छ, जाम!', 'Jaam jaam! Hunchha, jaam!'],
      ['ल जाम दाइ, जाम!', 'La jaam dai, jaam!'],
      ['सबै चढे? ल जाम!', 'Sabai chadhe? La jaam!'],
    ],
  },
  approach: {
    who: 'conductor',
    v: [
      ['{place} झर्ने कोही? {place}!', '{placeR} jharne kohi? {placeR}!'],
      ['{place}, {place}! झर्ने मान्छे तयार हुनुस्!', '{placeR}, {placeR}! Jharne manchhe tayar hunus!'],
      ['अब {place} आउँदैछ, {place}!', 'Aba {placeR} aaudaichha, {placeR}!'],
    ],
  },
  arrive: {
    who: 'conductor',
    v: [
      ['{place} आयो, {place}! झर्ने मान्छे झर्नुस्!', '{placeR} aayo, {placeR}! Jharne manchhe jharnus!'],
      ['ल {place}! बिस्तारै झर्नुस्, सामान नबिर्सनुस्!', 'La {placeR}! Bistarai jharnus, saman nabirsanus!'],
    ],
  },
  boarding: {
    who: 'conductor',
    v: [
      ['भित्र जानुस्, पछाडि खाली छ!', 'Bhitra jaanus, pachhadi khali chha!'],
      ['अलि मिलेर बस्नुस् न, अरू पनि चढ्छन्!', 'Ali milera basnus na, aru pani chadhchhan!'],
    ],
  },
  breakTea: {
    who: 'conductor',
    v: [['ला है, {place} आयो! चिया खाना झर्नुस्, पन्ध्र मिनेट!', 'La hai, {placeR} aayo! Chiya khana jharnus, pandhra minet!']],
  },
  breakKhana: {
    who: 'conductor',
    v: [['ला है, {place} आयो! खाना खाने झर्नुस्, आधा घण्टा!', 'La hai, {placeR} aayo! Khana khane jharnus, aadha ghanta!']],
  },
  breakSnack: {
    who: 'conductor',
    v: [['ला है, {place}! खाजा खाने भए झर्नुस्, बीस मिनेट!', 'La hai, {placeR}! Khaja khane bhae jharnus, bis minet!']],
  },
  breakEnd: {
    who: 'conductor',
    v: [
      ['हिँड्नुस् हिँड्नुस्, गाडी छुट्यो!', 'Hidnus hidnus, gaadi chhutyo!'],
      ['ल ल, चढ्नुस्! गाडी हिँड्यो!', 'La la, chadhnus! Gaadi hidyo!'],
    ],
  },
  breakOver: {
    who: 'conductor',
    v: [['सबै आइपुगे? ल जाम!', 'Sabai aaipuge? La jaam!']],
  },
  leftBehind: {
    who: 'passenger',
    v: [['ए दाइ! पख्नुस्! मेरो मान्छे बाहिरै छ!', 'E dai! Parkhanus! Mero manchhe bahirai chha!']],
  },
  hardBrake: {
    who: 'conductor',
    v: [
      ['सुस्तरी दाइ, सुस्तरी!', 'Sustari dai, sustari!'],
      ['ओहो! बिस्तारै, मान्छे लड्छन्!', 'Oho! Bistarai, manchhe ladchhan!'],
    ],
  },
  /** Too fast through a real bend in the road. */
  hardTurn: {
    who: 'passenger',
    v: [
      ['बिस्तारै चलाउनुस् न, वाक्क लाग्यो!', 'Bistarai chalaunus na, wakka lagyo!'],
      ['आमा! घुम्तीमा यति छिटो?', 'Aama! Ghumti ma yati chhito?'],
    ],
  },
  /** Yanking the wheel on a straight bit of road. */
  swerve: {
    who: 'passenger',
    v: [
      ['के गरेको दाइ? सिधा चलाउनुस् न!', 'Ke gareko dai? Sidha chalaunus na!'],
      ['ओहो! किन यता उता गरेको?', 'Oho! Kina yata uta gareko?'],
    ],
  },
  bump: {
    who: 'conductor',
    v: [
      ['ओहो! हेर्नुस् न दाइ!', 'Oho! Hernus na dai!'],
      ['आत्तिनु पर्दैन, केही भएन!', 'Aattinu pardaina, kehi bhaena!'],
    ],
  },
  hungry: {
    who: 'passenger',
    v: [
      ['दाइ, भोक लाग्यो! खाना कहिले?', 'Dai, bhok lagyo! Khana kahile?'],
      ['कतै रोक्नुस् न, चिया खाउँ!', 'Katai roknus na, chiya khau!'],
    ],
  },
  musicAsk: {
    who: 'passenger',
    v: [
      ['दाइ, गीत बजाउनुस् न!', 'Dai, geet bajaunus na!'],
      ['अलि गीत लगाउनुस् न, बोर लाग्यो!', 'Ali geet lagaunus na, bore lagyo!'],
    ],
  },
  musicLike: {
    who: 'passenger',
    v: [['वाह, कस्तो राम्रो गीत!', 'Waah, kasto ramro geet!']],
  },
  missed: {
    who: 'passenger',
    v: [['ए दाइ! रोक्नुस्! मलाई {place} मा झर्नु थियो!', 'E dai! Roknus! Malai {placeR} ma jharnu thiyo!']],
  },
  final: {
    who: 'conductor',
    v: [['{dest} आइपुग्यो! सबै झर्नुस्, सामान नबिर्सनुस्!', '{destR} aaipugyo! Sabai jharnus, saman nabirsanus!']],
  },
  // ---- road and passengers ----
  tourist: {
    who: 'conductor',
    v: [['वेलकम सर! नमस्ते! पछाडि सिट छ।', 'Welcome sir! Namaste! Pachhadi seat chha.']],
  },
  elderly: {
    who: 'conductor',
    v: [['हजुरआमा बस्नुस्, बिस्तारै चलाउनुस् है दाइ!', 'Hajurama basnus, bistarai chalaunus hai dai!']],
  },
  student: {
    who: 'passenger',
    v: [['स्टुडेन्ट हो दाइ, आधा भाडा!', 'Student ho dai, aadha bhada!']],
  },
  flagger: {
    who: 'conductor',
    v: [['रोक्नुस् दाइ! बाटोमा मान्छे हात हल्लाउँदैछ!', 'Roknus dai! Bato ma manchhe haat hallaudaichha!']],
  },
  cow: {
    who: 'conductor',
    v: [
      ['दाइ, अगाडि बाटोमा गाई छ! हर्न बजाउनुस्, नठोक्नुस्!', 'Dai, agadi bato ma gai chha! Horn bajaunus, nathoknus!'],
      ['ओहो, गाई! बिस्तारै दाइ, हर्न बजाउनुस्!', 'Oho, gai! Bistarai dai, horn bajaunus!'],
    ],
  },
  standoff: {
    who: 'conductor',
    v: [
      ['ट्रक आयो, बाटो साँघुरो छ! पर्खनुस् कि हर्न बजाउनुस्!', 'Truck aayo, bato sanghuro chha! Parkhanus ki horn bajaunus!'],
    ],
  },
  rival: {
    who: 'conductor',
    v: [['त्यो माइक्रोले हाम्रो प्यासेन्जर लग्यो! छिटो!', 'Tyo micro le hamro passenger lagyo! Chhito!']],
  },
  overloadOn: {
    who: 'conductor',
    v: [['पछाडि सर्नुस्, ठाउँ छ! छत माथि पनि!', 'Pachhadi sarnus, thau chha! Chhat mathi pani!']],
  },
  sideDinus: {
    who: 'conductor',
    v: [['साइड दिनुस्! ल, जाम!', 'Side dinus! La, jaam!']],
  },
  // ---- weather ----
  rainStart: {
    who: 'passenger',
    v: [
      ['झरी पर्‍यो! झ्याल बन्द गर्नुस्!', 'Jhari paryo! Jhyal banda garnus!'],
      ['पानी आयो, बाटो चिप्लो हुन्छ दाइ, बिस्तारै!', 'Pani aayo, bato chiplo hunchha dai, bistarai!'],
    ],
  },
  fogStart: {
    who: 'conductor',
    v: [['हुस्सु लाग्यो! केही देखिँदैन, हर्न बजाउनुस्!', 'Hussu lagyo! Kehi dekhidaina, horn bajaunus!']],
  },
  clearUp: {
    who: 'passenger',
    v: [['ल, घाम लाग्यो!', 'La, gham lagyo!']],
  },
  night: {
    who: 'conductor',
    v: [['रात परिसक्यो, बत्ती बाल्नुस् दाइ!', 'Raat parisakyo, batti balnus dai!']],
  },
  // ---- wear and tear ----
  brakeHot: {
    who: 'conductor',
    v: [
      ['दाइ, ब्रेक तातियो! गियर घटाउनुस्!', 'Dai, brake tatiyo! Gear ghataunus!'],
      ['ब्रेकबाट धुवाँ आयो! सानो गियरमा ओरालो झर्नुस्!', 'Brake bata dhuwa aayo! Sano gear ma oralo jharnus!'],
    ],
  },
  overheat: {
    who: 'conductor',
    v: [['इन्जिन तातियो दाइ! अलि रोकेर सेलाउनुस्!', 'Engine tatiyo dai! Ali roker selaunus!']],
  },
  puncture: {
    who: 'conductor',
    v: [
      ['टायर पङ्चर भयो! साइडमा रोक्नुस्, म फेर्छु!', 'Tyre puncture bhayo! Side ma roknus, ma pherchhu!'],
      ['ढ्याक! चक्का पङ्चर! रोक्नुस् दाइ!', 'Dhyak! Chakka puncture! Roknus dai!'],
    ],
  },
  tyreDone: {
    who: 'conductor',
    v: [['टायर फेरियो! ल जाम!', 'Tyre pheriyo! La jaam!']],
  },
  fuelLow: {
    who: 'conductor',
    v: [['तेल कम छ दाइ, अर्को पम्पमा हाल्नुपर्छ!', 'Tel kam chha dai, arko pump ma halnuparchha!']],
  },
  fuelEmpty: {
    who: 'conductor',
    v: [['ओहो, तेल सकियो! जीपवालालाई ग्यालेन ल्याउन भन्छु!', 'Oho, tel sakiyo! Jeep-wala lai gallon lyauna bhanchhu!']],
  },
  refuel: {
    who: 'conductor',
    v: [['ट्याङ्की भरिदिनुस् है, फुल!', 'Tanki bharidinus hai, full!']],
  },
};

export type LineId = keyof typeof LINES;

// Optional recorded clips: src/assets/voice/<name>.(mp3|ogg|m4a|wav)
const CLIPS: Record<string, string> = {};
for (const [path, url] of Object.entries(
  import.meta.glob('../assets/voice/*.{mp3,ogg,m4a,wav}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
)) {
  const name = path.split('/').pop()!.replace(/\.[^.]+$/, '').toLowerCase();
  CLIPS[name] = url;
}

// Pre-made Nepali neural voices: src/assets/voice/tts/<line>.<variant>[.<place>].mp3 (npm run voices)
const TTS_CLIPS: Record<string, string> = {};
for (const [path, url] of Object.entries(
  import.meta.glob('../assets/voice/tts/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
)) {
  TTS_CLIPS[path.split('/').pop()!.replace(/\.mp3$/, '')] = url;
}

interface Queued {
  id: string;
  who: Speaker;
  ne: string;
  roman: string;
  clip?: string;
  prio: number;
  at: number;
}

export interface Vars {
  place?: { name: string; nameNe: string };
  dest?: { name: string; nameNe: string };
}

const shortName = (n: string) => n.replace(/\s*\(.*?\)\s*/g, '').trim();

export class Conductor {
  voice = true;
  volume = 0.9;
  private queue: Queued[] = [];
  private speaking: Queued | null = null;
  private speakT = 0;
  private last = new Map<string, number>();
  private time = 0;
  private conductorVoice: SpeechSynthesisVoice | null = null;
  private passengerVoice: SpeechSynthesisVoice | null = null;
  private clipEl: HTMLAudioElement | null = null;
  private variant = new Map<string, number>();

  /** Called with each line to show (subtitle) and when it ends (null). */
  onShow: (who: Speaker, ne: string, roman: string) => void = () => {};
  onHide: () => void = () => {};

  constructor() {
    const pick = () => {
      const vs = window.speechSynthesis?.getVoices() ?? [];
      // conductor: a male voice, Nepali first (Edge has "Sagar"), then a Hindi male
      this.conductorVoice = bestVoice(vs, true);
      // passengers: any Nepali/Hindi voice, so they sound different from the khalasi
      this.passengerVoice = bestVoice(vs, false);
    };
    try {
      pick();
      window.speechSynthesis?.addEventListener?.('voiceschanged', pick);
    } catch {
      /* no TTS on this device */
    }
  }

  get busy(): boolean {
    return !!this.speaking;
  }

  /**
   * Queue a line. `cooldown` (s) stops the same line repeating too often;
   * higher `prio` lines jump the queue.
   */
  say(id: LineId, vars: Vars = {}, opts: { cooldown?: number; prio?: number } = {}) {
    const def = LINES[id];
    if (!def) return;
    const cd = opts.cooldown ?? 0;
    const lastT = this.last.get(id) ?? -1e9;
    if (this.time - lastT < cd) return;
    if (this.queue.some((q) => q.id === id)) return;
    this.last.set(id, this.time);
    // rotate through the variants so it doesn't repeat the same words
    const n = (this.variant.get(id) ?? Math.floor(Math.random() * def.v.length)) % def.v.length;
    this.variant.set(id, n + 1);
    const [neT, roT] = def.v[n];
    const place = vars.place;
    const dest = vars.dest;
    const fill = (t: string) =>
      t
        .replace(/\{place\}/g, place ? shortName(place.nameNe) : '')
        .replace(/\{placeR\}/g, place ? shortName(place.name) : '')
        .replace(/\{dest\}/g, dest ? shortName(dest.nameNe) : '')
        .replace(/\{destR\}/g, dest ? shortName(dest.name) : '');
    const key = String(id).toLowerCase();
    const ps = /\{place\}/.test(neT) && place ? slug(place.name) : dest ? slug(dest.name) : '';
    // lines that name a place only use a clip recorded for that place
    const named = /\{(place|dest)\}/.test(neT);
    const own = named ? (ps ? CLIPS[`${key}-${ps}`] : undefined) : CLIPS[key];
    const clip = own ?? (named ? (ps ? TTS_CLIPS[`${key}.${n}.${ps}`] : undefined) : TTS_CLIPS[`${key}.${n}`]);
    const q: Queued = { id: String(id), who: def.who, ne: fill(neT), roman: fill(roT), clip, prio: opts.prio ?? 1, at: this.time };
    this.queue.push(q);
    this.queue.sort((a, b) => b.prio - a.prio || a.at - b.at);
    if (this.queue.length > 4) this.queue.length = 4; // never fall far behind the action
  }

  clear() {
    this.queue = [];
    this.stopSpeaking();
  }

  private stopSpeaking() {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* ignore */
    }
    this.clipEl?.pause();
    if (this.speaking) this.onHide();
    this.speaking = null;
  }

  update(dt: number) {
    this.time += dt;
    if (this.speaking) {
      this.speakT -= dt;
      if (this.speakT <= 0) {
        this.speaking = null;
        this.onHide();
      }
      return;
    }
    // drop stale lines (the moment has passed)
    this.queue = this.queue.filter((q) => this.time - q.at < 8);
    const q = this.queue.shift();
    if (!q) return;
    this.speaking = q;
    // subtitle time: long enough to read, and covers the speech
    this.speakT = Math.max(2.4, Math.min(6, 1.2 + q.roman.length * 0.06));
    this.onShow(q.who, q.ne, q.roman);
    if (!this.voice || this.volume <= 0) return;
    if (q.clip) {
      this.clipEl ??= new Audio();
      this.clipEl.src = q.clip;
      this.clipEl.volume = Math.min(1, this.volume);
      void this.clipEl.play().catch(() => {});
      this.clipEl.onloadedmetadata = () => {
        if (this.speaking === q && this.clipEl) this.speakT = Math.max(this.speakT, this.clipEl.duration + 0.3);
      };
      return;
    }
    this.tts(q);
  }

  private tts(q: Queued) {
    const ss = window.speechSynthesis;
    if (!ss || typeof SpeechSynthesisUtterance === 'undefined') return;
    try {
      ss.cancel();
      const khalasi = q.who === 'conductor';
      const voice = khalasi ? this.conductorVoice : this.passengerVoice;
      const nepali = !!voice && /^ne/i.test(voice.lang);
      // a Hindi voice gets the text respelled so it says it the Nepali way
      const u = new SpeechSynthesisUtterance(nepali ? q.ne : nepaliForHindi(q.ne));
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? 'hi-IN';
      u.volume = Math.min(1, this.volume);
      if (khalasi) {
        // khalasis call out quick and loud; if we only have a female voice, drop it well down
        u.rate = 1.08;
        u.pitch = voice && isMale(voice) ? 0.9 : 0.55;
      } else {
        u.rate = 1.0;
        u.pitch = 0.85 + Math.random() * 0.45;
      }
      u.onend = () => {
        if (this.speaking === q) this.speakT = Math.min(this.speakT, 0.6);
      };
      ss.speak(u);
      this.speakT = Math.max(this.speakT, 3); // TTS is slower than reading
    } catch {
      /* ignore */
    }
  }

  pause() {
    try {
      window.speechSynthesis?.pause();
    } catch {
      /* ignore */
    }
    this.clipEl?.pause();
  }

  resume() {
    try {
      window.speechSynthesis?.resume();
    } catch {
      /* ignore */
    }
  }
}

// ---------------- text-to-speech helpers ----------------
const MALE = /sagar|madhur|hemant|prabhat|ravi|aarav|kunal|rehaan|arjun|\bmale\b/i;
const FEMALE = /hemkala|swara|kalpana|heera|neerja|ananya|aarohi|kavya|lekha|female|google/i;
const isMale = (v: SpeechSynthesisVoice) => MALE.test(v.name) && !/female/i.test(v.name);

/** Best Nepali-ish voice: Nepali before Hindi; for the conductor, male before female. */
function bestVoice(vs: SpeechSynthesisVoice[], male: boolean): SpeechSynthesisVoice | null {
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const v of vs) {
    const ne = /^ne/i.test(v.lang);
    const hi = /^hi/i.test(v.lang);
    if (!ne && !hi) continue;
    let score = ne ? 100 : 10;
    if (male) score += isMale(v) ? 50 : FEMALE.test(v.name) ? 0 : 5;
    if (/natural|online|neural/i.test(v.name)) score += 3; // the newer voices sound far more human
    if (v.localService) score += 1;
    if (score > bestScore) {
      best = v;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Hindi voices read Devanagari the Hindi way. Nepali keeps the final "a" in
 * verbs (छ = chha, भएन = bhaena) and says ै as "ai" (सबै = sabai), not the
 * Hindi "æ". Respell those so a Hindi voice sounds like a Nepali speaker.
 */
const RESPELL: Record<string, string> = {
  'छ': 'छा',
  'हुन्छ': 'हुन्छा',
  'आउँदैछ': 'आउँदाइछा',
  'अब': 'अबा',
  'भएन': 'भएना',
  'पर्दैन': 'पर्दाइना',
  'मिलेर': 'मिलेरा',
  'पन्ध्र': 'पन्ध्रा',
  'भित्र': 'भित्रा',
  'ल': 'ला',
  'न': 'ना',
};
function nepaliForHindi(text: string): string {
  return text
    .split(/(\s+|[!?,।॥.]+)/)
    .map((w) => {
      if (RESPELL[w]) return RESPELL[w];
      // ै → "ai": सबै → सबाइ, कतै → कताइ, बिस्तारै → बिस्ताराइ
      return w.replace(/ै/g, 'ाइ');
    })
    .join('');
}
