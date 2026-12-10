# Bus Simulator 3D — पहाडी बाटोको यात्रा

A 3D bus driving game on Nepal's mountain roads. Vite + TypeScript + Three.js, no game engine, no asset files (every model, texture and sound is generated in code).

## Run it

```bash
npm install
npm run dev            # desktop: http://localhost:5173
npm run dev -- --host  # also prints a Network URL for your phone
npm run build          # production build in dist/ (relative paths, Capacitor-ready)
```

### Test on a phone (same Wi-Fi)
1. `npm run dev -- --host`
2. Open the `Network: http://192.168.x.x:5173/` URL on the phone. If it won't load, allow Node through Windows Firewall on Private networks.
3. Turn the phone sideways and tap **Start Route** (this also starts the audio and goes fullscreen where allowed).
4. On a desktop you can force the touch UI with `?touch=1` and force desktop controls with `?touch=0`.

## Controls
| | Desktop | Mobile |
|---|---|---|
| Accelerate / brake (hold to reverse in auto) | W / S or ↑ / ↓ (hold Shift for gentle gas) | GAS / BRAKE pedals (right) |
| Gear up / down | X / Z (switches to manual) | ▲ ▼ (manual only) |
| Pick gear | 1–5, R reverse, N neutral | — |
| Auto / manual gears | M, or click the gear display | tap the gear display |
| Steer | A / D or ← / → | ◀ ▶ buttons, or a draggable wheel (Settings) |
| Handbrake | Space | HANDBRAKE |
| Horn (also hurries passengers back after a break) | H | 📯 |
| Doors | E | 🚪 |
| Radio (Off → Bus FM → your songs) | G | 📻 (top right) |
| Call passengers back early from a tea/khana break | F | ⏩ on the break panel |
| Camera (chase → cabin → cinematic) | C | 🎥 (top right) |
| Pause | P / Esc | ⏸ (top right) |
| Autopilot: the AI drives the whole route while you watch (I again to take over) | I | 🤖 (top right) |

Multi-touch works: you can steer and press the gas at the same time.

**Watch the AI play:** open the game with `?autopilot=1` (e.g. `http://localhost:5173/?autopilot=1`) and press Start, or press I during a run. The bot keeps left, slows for bends, honks before blind corners, crawls past check posts and speed breakers, stops in every bus-stop box, opens the doors, waits for passengers and tea breaks, then drives on. Press C for the cinematic camera.

## What to test per phase
1. **Road + driving.** The bus is heavy (0→50 km/h in about 11 s). It slows uphill and speeds up downhill. Brake before hairpins. Scrape the hillside (right), bump the stone walls (left), or drive off an unguarded edge to see the fall and crash.
2. **Scenery.** Hill on the right, valley and river on the left, snow peaks on the horizon. Also look for waterfalls with mist at gully heads, terraces, rhododendrons, villages (stupa, shrine, chautara, tea shop), prayer flags, milestones, landslide patches and utility poles.
3. **UI.** Start menu, Settings (quality, steering mode, day/evening, volume, FPS), How to drive, pause menu, HUD (speedometer, money, passengers, health, comfort, next stop, route bar). Try a phone, or `?touch=1` in a narrow landscape window.
4. **Gameplay.** Stop inside the yellow BUS STOP box, open the doors, watch passengers get off (fares and tips) and on, then close the doors. Oncoming trucks, jeeps and bikes use the right lane. Honk 15–70 m before a yellow HORN sign for a bonus. Reach Pokhari Bazaar to see the score screen. The best score and total money are saved.
5. **Audio + performance.** Engine pitch follows the gearbox revs (5 gears + R + N, automatic or manual). Also listen for the air-brake hiss, the two-tone horn, the door, the river roar near waterfalls and birds in the forest. Turn on the FPS counter in Settings (always on in dev).

## Real routes
Pick one from the title screen (🗺 **Route**). Switching reloads the page so the world is rebuilt. Every real route has about 25 km of road (25–35 min of play). The real towns come in their real order and at real distances. The milestones show the real km left to the destination, and fares are charged by real km (Pokhara → Kathmandu ≈ रु 700, like a real ticket).

| Route | Stops | Breaks |
|---|---|---|
| Pokhara → Kathmandu (Prithvi Highway, departs 7:00 AM) | Prithvi Chowk, Khairenitar, Damauli, Dumre, Abu Khaireni, Muglin, Kurintar, Malekhu, Galchhi, Naubise, Nagdhunga, Kalanki | ☕ Dumre · 🍛 Muglin · 🐟 Malekhu |
| Kathmandu → Chitwan | Kalanki, Nagdhunga, Naubise, Galchhi, Malekhu, Kurintar, Muglin, Jugedi, Narayanghat | ☕ Malekhu · 🍛 Muglin |
| Pokhara → Beni | Baglung Buspark, Hemja, Naudanda, Lumle, Nayapul, Kusma, Baglung, Beni | ☕ Naudanda · 🍛 Nayapul |
| Kathmandu → Butwal | Kalanki, Naubise, Malekhu, Muglin, Narayanghat, Kawasoti, Bardaghat, Butwal | ☕ Malekhu · 🍛 Muglin · 🐟 Kawasoti |

Routes live in `src/game/routes.ts`. Each stop has a name, its real km, a village style and an optional `break: 'tea' | 'khana' | 'snack'`. Each route also has a base landscape (from `maps.ts`), a departure time and its real driving hours (these set the in-game clock). Copy an entry to add a route.

### A day on the bus
- **Clock and hunger.** The HUD shows the time (🕖). It moves with the real distance you cover, plus time spent waiting and on breaks. Passengers get hungry as the hours pass (🍛 bar). Above 60 they start asking for food, and above 75 comfort drops.
- **Tea and khana breaks.** Break stops have a HOTEL box and a row of roadside eateries (*Muglin Khana Ghar*, *Malekhu fried fish*…).
  1. Stop and open the doors. After the normal exchange the conductor shouts *"La hai, Dumre aayo! Chiya khana jharnus, pandhra minet!"* and everyone walks over to the hotel.
  2. The clock jumps 15–30 min.
  3. He calls *"Hidnus hidnus, gaadi chhutyo!"* and they walk back. Honk to hurry them, keep the doors open, then close them when he says *"La jaam!"*
  4. Drive off early and you leave passengers behind (no fare, score penalty). Skip a break stop and hungry passengers get grumpy.
- **Conductor (खलासी).** He calls every place as it comes (*"Muglin, Muglin! jharne kohi?"*), announces arrivals, slaps the side of the bus (*"jaam jaam!"*) and tells you off for hard braking (*"sustari dai!"*). Passengers chip in too, asking for food, asking for music, or shouting when you miss their stop. He speaks with the browser's text-to-speech (a Nepali voice if the device has one, otherwise Hindi), always with subtitles. Settings → *Conductor voice* switches to subtitles only. To use real recordings, see `src/assets/voice/README.txt`.
- **Radio (📻 / G).** Off → **Bus FM**, a built-in madal + bansuri tune → **your own songs**. Add songs in the game with Settings → *My songs* (➕ Add songs, ▶ play, ✕ remove) or by dropping audio files onto the game window. They are kept in the browser (IndexedDB) and survive reloads. You can also bundle songs by putting `.mp3`/`.ogg`/`.m4a` files in `src/assets/music/` and restarting `npm run dev`. The music plays through a "bus speaker" sound: clear in the cabin camera, muffled outside. It ducks under the conductor and keeps passengers a little happier. *Bus music* in Settings sets its volume. Songs in that folder are ignored by git.

## Practice landscapes
The original 5 km routes are listed under *Practice landscapes* in the Route picker.
- **Mid-Hills**: green terraces, waterfalls, rhododendron and pine forest, brick villages, asphalt road. Bhanjyang Bazaar → Pokhari Bazaar.
- **High Himalaya**: modelled on the Beni–Jomsom–Kagbeni road. A dusty track on a ledge just above the Kali Gandaki's wide gravel riverbed (braided channels), a gentle steady climb upstream, long sweeping bends, rock cuts blasted into the conglomerate, streams that run straight across the road, dust behind the bus, steel suspension footbridges, stone field walls, huge valley walls, Dhaulagiri and Nilgiri. Also a dry Mustang-style valley, dirt and gravel road, a wide gravel riverbed with braided channels, juniper, poplars and apple orchards, whitewashed flat-roof villages with firewood on the roofs, chortens, mani walls and huge snow peaks close by. Tukuche → Kagbeni.

- **Terai Plains** (Mahendra Highway, Narayanghat → Butwal): flat country with long straights, sal forest, a paddy and mustard patchwork, Tharu thatched mud houses with painted motifs, banana and bamboo, Shiva temples, and wide sandy rivers on long concrete bridges.
- **Ilam Tea Hills** (Mechi Highway, Ilam → Pashupatinagar): misty ridges covered in rows of tea bushes, silver-oak shade trees, pastel-painted houses and Kanchenjunga.
- **Kathmandu Valley Rim** (Bhaktapur → Nagarkot): dense Newar brick streets with carved windows and pagodas, mustard terraces, a pine-forest climb with ghumtis, and the Nagarkot ridge with its view tower and a Langtang–Everest panorama.

Everything that differs between landscapes lives in `src/game/maps.ts`. Copy an entry to add another.

## Every stretch is different
Each leg between two stops has its own character, defined in `src/game/maps.ts` (`legs`) with presets in `src/game/legs.ts`:
- **climb** (उकालो): steep with hairpin ghumtis
- **descent** (ओरालो)
- **forest**: narrow and shaded
- **ridge**: the ground drops on both sides
- **riverside**: river flats with the river close by
- **gorge**: rock cut, narrow, landslides
- **terraces**

A leg's character sets grades, bend tightness, road width, guard walls, forest, terraces, landslides, valley depth and the shape of the hillside. A short intro appears when each leg starts.

Each leg type also drives differently: S-bend chicanes in forest and gorge, rolling blind crests on ridges, and bends that keep turning the same way along rivers and on the plains.

### One set piece per stretch
Every stretch between two stops gets its own set piece, so no two stretches on a route drive the same. Each is picked to suit the leg (`FEATURE_PREFS` in `legs.ts`), and it is never repeated on a route (on long routes, never on two stretches in a row). A warning toast and road signs come before each one.

| Set piece | What you get |
|---|---|
| 🚧 Road works | one narrow lane of loose gravel, cones, excavator, flagman, workers. Speed hurts comfort and the bus rattles |
| ⛰ Landslide (पहिरो) | mud and boulders spilling onto the road, narrow and rough |
| 🚓 Police check post | booth, raised barrier, policeman. Pass the booth faster than 12 km/h and you pay a रु 300 fine |
| 🪨 Rock overhang | the road is blasted under an overhanging cliff |
| 🌳 Tree tunnel | trees arching over the road |
| ↩ Ghumti ladder | up to 700 m of stacked hairpins, numbered signs (घुम्ती नं. १, २…), chevron boards |
| 🏫 School zone | school, children, zebra crossing, two speed breakers (hit them fast and passengers fly out of their seats) |
| 🌉 Khola bridge | a concrete bridge over a side stream, with its name board |
| 🧺 Haat bazaar | market day: stalls, shoppers and goats on both sides. Slow down and honk |

To force a set piece on a stretch, add `feature: 'checkpost'` (or `'none'`) to that leg in `maps.ts` or `routes.ts`. The scenery is in `src/scenery/setpieces.ts`, the gameplay in `src/game/hazards.ts`, and placement and road shaping in `RoadPath.planSetPieces()`.

Each village has its own style too (`villages`):
- **bazaar**: packed shop fronts with painted signs and market stalls
- **pass**: a saddle village with a welcome gate and many prayer flags
- **forest**
- **riverside**: on the flats, with a suspension bridge and a dhara
- **hamlet**: thatched roofs
- **orchard**
- **town**: with a school (Pokhari Bazaar also has its pokhari)

## Buses
Choose from the title screen (🚌 **Choose bus**). The choice is saved.
| Bus | Look | Feel |
|---|---|---|
| Pahadi Yatayat | Classic red hill bus, luggage on the roof | Balanced |
| Tata Road King | Old bonnet-nosed Tata, painted grille, green windshield banner | Slow, tough, bumpy (comfort drops faster) |
| Tourist Coach | Modern white/orange, "TOURIST" windshield, bug-eye mirrors | Fastest, smoothest, big tips, wide turning |
| Hill Tourist | Blue/green midi with mountain decals | Short and nimble, 30 seats |

Bus looks and stats live in `src/bus/busTypes.ts`. Each type's `physics` block overrides `CONFIG.bus` when that bus is selected.

## Tuning
Everything you might want to tweak lives in **`src/game/config.ts`**: seed, road length, width, bend radius and grades, bus power, brakes, steering and roll, camera, traffic density and speeds, fares, comfort thresholds, and the Low/Medium/High graphics presets. Change `seed` to get a different road.

## Code map
```
src/main.ts               entry
src/game/                 Game (state machine + loop), config, input, cameras, stops, people, save
src/road/                 RoadPath (procedural spline, queries), roadMesh
src/scenery/              World (chunk manager), terrain, sky, mountains, trees, water, village, props, textures
src/bus/                  Bus (physics), busModel (procedural mesh), busTypes (4 buses: looks + stats)
src/traffic/              Traffic (AI), vehicles (models)
src/ui/                   hud, menus, touch, fps, styles.css
src/audio/                AudioEngine (Web Audio synthesis), Radio (Bus FM synth + your songs)
src/game/routes.ts        real routes (stops, real km, tea/khana breaks)
src/game/conductor.ts     conductor + passenger lines, TTS / recorded clips, subtitles
src/assets/music|voice/   drop-in songs and conductor recordings (optional)
src/utils/                rng, noise, geo (merged vertex-colour builder)
```

### How the world works
- The road is generated by integrating a curvature profile, so it follows a mountain contour. It swings into gullies (waterfalls) and around spurs (blind corners), with near-hairpins, steep grades and narrow sections. Villages force straight, flat stretches.
- The terrain has two layers per 100 m chunk. A near ribbon hugs the road: cut hillside, ditch, valley drop, terraces, village ledges. A far layer sits around a smoothed valley axis: the big mountainside, the river gorge and the opposite bank. Heights use `min(own profile, profile of the nearest road point)`, so overlapping hairpin arms carve consistently.
- Chunks are built a step at a time (about 5 ms per frame) and hidden beyond the draw distance. Chunks far behind are destroyed: their geometry, materials and textures are reference-counted and freed, so memory stays flat on the 25 km routes. They are rebuilt if you drive back. Trees, rocks, walls, posts and poles use `InstancedMesh`. Village buildings are merged into one draw call per chunk.

### Swapping in real models later
`busModel.ts`, `vehicles.ts`, `trees.ts`, `village.ts` and `people.ts` each return plain `Object3D`s or `BufferGeometry`s. Load a `.glb` with `GLTFLoader`, then attach it in place of (or under) the procedural mesh. Physics only uses the dimensions in `config.ts`.

### Packaging for Android/iOS (later)
`vite.config.ts` uses `base: './'`, there are no external assets, and there are no server calls. To package:
```bash
npm i @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npx cap init "Pahadi Bus" com.example.pahadibus --web-dir dist
npm run build && npx cap add android && npx cap open android
```
Then lock the orientation to landscape in the native project.
