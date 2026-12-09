# Pahadi Bus — पहाडी बस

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
| Accelerate / brake (hold to reverse) | W / S or ↑ / ↓ | GAS / BRAKE pedals (right) |
| Steer | A / D or ← / → | ◀ ▶ buttons, or a draggable wheel (Settings) |
| Handbrake | Space | HANDBRAKE |
| Horn | H | 📯 |
| Doors | E | 🚪 |
| Camera (chase → cabin → cinematic) | C | 🎥 (top right) |
| Pause | P / Esc | ⏸ (top right) |

Multi-touch works: you can steer and press the gas at the same time.

## What to test per phase
1. **Road + driving.** The bus is heavy (0→50 km/h in about 11 s). It slows uphill and speeds up downhill. Brake before hairpins. Scrape the hillside (right), bump the stone walls (left), or drive off an unguarded edge to see the fall and crash.
2. **Scenery.** Hill on the right, valley and river on the left, snow peaks on the horizon. Also look for waterfalls with mist at gully heads, terraces, rhododendrons, villages (stupa, shrine, chautara, tea shop), prayer flags, milestones, landslide patches and utility poles.
3. **UI.** Start menu, Settings (quality, steering mode, day/evening, volume, FPS), How to drive, pause menu, HUD (speedometer, money, passengers, health, comfort, next stop, route bar). Try a phone, or `?touch=1` in a narrow landscape window.
4. **Gameplay.** Stop inside the yellow BUS STOP box, open the doors, watch passengers get off (fares and tips) and on, then close the doors. Oncoming trucks, jeeps and bikes use the right lane. Honk 15–70 m before a yellow HORN sign for a bonus. Reach Pokhari Bazaar to see the score screen. The best score and total money are saved.
5. **Audio + performance.** Engine pitch follows speed with fake gear shifts. Also listen for the air-brake hiss, the two-tone horn, the door, the river roar near waterfalls and birds in the forest. Turn on the FPS counter in Settings (always on in dev).

## Landscapes
Pick one from the title screen (🗺 **Map**). Switching reloads the page so the world is rebuilt.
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
src/audio/                AudioEngine (Web Audio synthesis)
src/utils/                rng, noise, geo (merged vertex-colour builder)
```

### How the world works
- The road is generated by integrating a curvature profile, so it follows a mountain contour. It swings into gullies (waterfalls) and around spurs (blind corners), with near-hairpins, steep grades and narrow sections. Villages force straight, flat stretches.
- The terrain has two layers per 100 m chunk. A near ribbon hugs the road: cut hillside, ditch, valley drop, terraces, village ledges. A far layer sits around a smoothed valley axis: the big mountainside, the river gorge and the opposite bank. Heights use `min(own profile, profile of the nearest road point)`, so overlapping hairpin arms carve consistently.
- Chunks are built a step at a time (about 5 ms per frame) and hidden beyond the draw distance. Trees, rocks, walls, posts and poles use `InstancedMesh`. Village buildings are merged into one draw call per chunk.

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
