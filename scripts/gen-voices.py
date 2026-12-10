"""
Pre-records every conductor / passenger line with real Nepali neural voices
(Microsoft ne-NP-SagarNeural, ne-NP-HemkalaNeural) into src/assets/voice/tts/.

    pip install edge-tts        (ffmpeg must be on PATH)
    python scripts/gen-voices.py            # only makes clips that are missing
    python scripts/gen-voices.py --force    # remake everything (after editing lines)

Lines come straight from src/game/conductor.ts, place names from
src/game/routes.ts and src/game/maps.ts, so edit those and re-run.
Clip names: <line>.<variant>.mp3, or <line>.<variant>.<place-slug>.mp3 for
lines that say a place. Your own recordings in src/assets/voice/ still win.
"""
import asyncio, hashlib, os, re, subprocess, sys, tempfile

import edge_tts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src', 'assets', 'voice', 'tts')
FORCE = '--force' in sys.argv

SAGAR, HEMKALA = 'ne-NP-SagarNeural', 'ne-NP-HemkalaNeural'
# the khalasi: quick, pushed, a bit hoarse from shouting all day
KHALASI = (SAGAR, '+16%', '-4Hz', '+20%')
# passengers: a few different people so they don't all sound alike
PASSENGERS = [
    (HEMKALA, '+4%', '+0Hz', '+0%'),  # didi
    (SAGAR, '+6%', '+16Hz', '+0%'),  # young man
    (HEMKALA, '-8%', '-14Hz', '+0%'),  # aama
    (SAGAR, '-10%', '-18Hz', '+0%'),  # buwa / old man
]


def read(p):
    with open(os.path.join(ROOT, p), encoding='utf-8') as f:
        return f.read()


def slug(s):
    s = re.sub(r'\(.*?\)', '', s.lower()).strip()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')


def short(n):
    return re.sub(r'\s*\(.*?\)\s*', ' ', n).strip()


def parse_lines():
    src = read('src/game/conductor.ts')
    body = src[src.index('const LINES'):src.index('export type LineId')]
    heads = list(re.finditer(r"^  (\w+): \{\n    who: '(\w+)'", body, re.M))
    out = []
    for k, h in enumerate(heads):
        chunk = body[h.end():heads[k + 1].start() if k + 1 < len(heads) else len(body)]
        vs = re.findall(r"\['((?:[^'\\]|\\.)*)', '(?:[^'\\]|\\.)*'\]", chunk)
        out.append((h.group(1), h.group(2), vs))
    return out


def parse_places():
    places = {}
    for name, ne in re.findall(r"name: '([^']+)', nameNe: '([^']+)'", read('src/game/routes.ts')):
        places[slug(name)] = short(ne)
    maps = read('src/game/maps.ts')
    for block in re.findall(r'stops: \[(.*?)\n    \]', maps, re.S):
        for name, ne in re.findall(r"\['([^']+)', '([^']+)'\]", block):
            places[slug(name)] = short(ne)
    return places


def cast(line_id, who, n):
    if who == 'conductor':
        return KHALASI
    h = int(hashlib.md5(f'{line_id}{n}'.encode()).hexdigest(), 16)
    return PASSENGERS[h % len(PASSENGERS)]


async def make(text, voice, path, sem, khalasi):
    async with sem:
        fd, tmp = tempfile.mkstemp(suffix='.mp3')
        os.close(fd)
        try:
            v, rate, pitch, vol = voice
            await edge_tts.Communicate(text, v, rate=rate, pitch=pitch, volume=vol).save(tmp)
            # trim the silence at both ends; the khalasi gets a punchier, shouted-in-the-street edge
            fx = 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse'
            if khalasi:
                fx += ',highpass=f=140,equalizer=f=2500:t=q:w=1.2:g=4,acompressor=threshold=-22dB:ratio=4:attack=4:release=90:makeup=3'
            else:
                fx += ',highpass=f=90,acompressor=threshold=-24dB:ratio=2.5:attack=6:release=120:makeup=2'
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-af', fx, '-ac', '1', '-ar', '24000', '-b:a', '40k', path], check=True)
            print('ok ', os.path.basename(path), text)
        except Exception as e:  # keep going; that line falls back to the browser voice
            print('ERR', os.path.basename(path), e)
        finally:
            os.remove(tmp)


async def main():
    os.makedirs(OUT, exist_ok=True)
    lines, places = parse_lines(), parse_places()
    jobs = []
    for line_id, who, variants in lines:
        key = line_id.lower()
        for n, ne in enumerate(variants):
            todo = []
            if re.search(r'\{(place|dest)\}', ne):
                for ps, pne in places.items():
                    todo.append((ne.replace('{place}', pne).replace('{dest}', pne), f'{key}.{n}.{ps}.mp3'))
            else:
                todo.append((ne, f'{key}.{n}.mp3'))
            for text, name in todo:
                path = os.path.join(OUT, name)
                if FORCE or not os.path.exists(path):
                    jobs.append((text, cast(line_id, who, n), path, who == 'conductor'))
    print(f'{len(lines)} lines, {len(places)} places, {len(jobs)} clips to make')
    sem = asyncio.Semaphore(8)
    await asyncio.gather(*(make(t, v, p, sem, k) for t, v, p, k in jobs))


asyncio.run(main())
