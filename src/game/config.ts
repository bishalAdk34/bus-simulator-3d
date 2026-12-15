/**
 * ALL tunable values live here. Tweak freely — the game reads these at startup
 * (and the bus/traffic read them every frame, so hot-reload picks up changes).
 */
export const CONFIG = {
  seed: 1857, // world seed: change for a different road

  road: {
    length: 5000, // playable route length (m)
    margin: 500, // extra road generated before start / after finish (scenery only)
    sampleStep: 1, // spline sample spacing (m)
    width: 7.0, // normal two-lane width (m)
    narrowWidth: 5.4, // narrow sections
    widthScale: 1.15, // × every route's road width (normal, narrow and squeezed sections)
    narrowChance: 0.22, // fraction of the route that is narrow
    minRadius: 22, // tightest bend radius (m)
    maxHeadingDeg: 72, // max swing of heading from the main valley direction
    hairpinChance: 0.18, // chance a bend is a near-hairpin
    maxGrade: 0.12, // 12% steepest climbs/descents
    chunkLength: 100, // world chunk size along road (m)
  },

  bus: {
    mass: 11000, // kg (only used for feel ratios)
    length: 10.5,
    width: 2.5,
    height: 3.2,
    wheelBase: 5.6,
    wheelRadius: 0.52,
    maxSpeed: 19, // m/s on flat (~68 km/h)
    speedScale: 1.2, // × every bus type's top speed (19 m/s → ~82 km/h)
    accelScale: 1.1, // × every bus type's pull, so the higher top speed is reachable
    maxReverse: 4,
    engineAccel: 1.75, // m/s² at standstill with full throttle
    brakeDecel: 5.2, // m/s² service brake
    handbrakeDecel: 6.5,
    rollingResist: 0.12, // m/s² constant drag
    airDrag: 0.0016, // * v²
    gravity: 9.81,
    maxSteerDeg: 36, // at standstill
    steerSpeedFalloff: 0.035, // steering angle shrinks with speed
    steerRate: 1.6, // rad/s how fast the wheel turns (heavy steering)
    steerReturn: 2.4, // rad/s self-centering
    maxLateralAccel: 4.2, // m/s² before understeer kicks in
    // gearbox (5 forward gears + R + N)
    gearTop: [0.24, 0.44, 0.64, 0.84, 1.1], // top speed of each gear as a fraction of maxSpeed (redline)
    gearTorque: [1.25, 1.05, 0.88, 0.74, 0.6], // pull of each gear (× engineAccel)
    engineBrake: 0.7, // m/s² of engine braking off-throttle in 1st at full revs (less in higher gears)
    shiftTime: 0.3, // s with no drive while the clutch is in
    autoUpRpm: 0.9, // auto box shifts up above this (0..1 of redline)
    autoDownRpm: 0.3, // and down below this
    bodyRollFactor: 0.022, // rad per m/s² lateral
    bodyPitchFactor: 0.012,
    hillScrapeDamage: 4, // per second while scraping hill
    collisionDamage: 18,
    impactThreshold: 2.2, // m/s closing speed before a hit does real damage
    impactDamage: 0.95, // health per (m/s over the threshold)²: 20 km/h ≈ 10, 40 km/h ≈ 80
    maxClimbSlope: 0.62, // steepest ground (rise/run) the bus can drive onto (~32°)
    tipThreshold: 0.66, // sin(side tilt) + lateral g that rolls it over
    offRoadGrip: 0.62, // cornering grip on dirt / grass vs tarmac
    offRoadDrag: 0.55, // extra rolling resistance off the road (m/s²)
    maxOffRoad: 45, // metres from the road before an invisible fence
    scrapeMoneyPerSec: 15,
    brakeHeat: 1, // × heat build-up in the brakes (brake upgrades lower it)
  },

  // wear and tear on the road: brake fade, engine heat, fuel, punctures
  mechanics: {
    brakeHeatRate: 0.0012, // heat per (m/s² of braking × m/s) per second
    brakeCoolRate: 0.012, // fraction of heat lost per second (more with airflow)
    brakeFadeStart: 0.6, // brakes start fading above this temperature (0..1)
    brakeFadeMin: 0.45, // braking force left when fully cooked
    engineHeatRate: 0.018, // heat per second at full throttle on a 10% climb (~1 min flat out before it boils; lugging ×3)
    engineLugHeat: 3, // × when lugging a high gear at low revs
    engineCoolRate: 0.012,
    engineOverheat: 0.92, // power is cut above this…
    engineRecover: 0.6, // …until it cools below this
    overheatPower: 0.5,
    tankRangeFrac: 0.6, // a full tank covers this fraction of a real route (min 8 km)
    tankMinRange: 8000, // m
    idleBurn: 0.25, // fuel used standing still, as a fraction of cruising burn per second-equivalent
    refuelPerSec: 0.14, // tank fraction pumped per second at a petrol pump
    fuelPrice: 2600, // रु for a full tank
    emptyRescueSec: 10, // stand still this long with an empty tank and a jeep brings a jerrycan
    rescueFuel: 0.18,
    rescueCost: 1200,
    punctureBreakerChance: 0.35, // per hard speed-breaker hit (severity > 0.5)
    punctureRoughRate: 0.004, // per second on rough road above 35 km/h (× roughness)
    tyreChangeSec: 12, // real seconds the conductor takes
    tyreChangeMin: 20, // clock minutes it costs
    mechanicPerSec: 4, // health points a roadside mechanic at a ⛽ stop patches per second
    mechanicCap: 70, // roadside patching stops here: full repairs are for the garage
    mechanicPrice: 50, // रु per health point (the garage charges less)
    mechanicMinPerPoint: 0.5, // clock minutes per health point patched
    flatPull: 0.1, // steering pull with a flat
    flatDrag: 0.5, // m/s² extra rolling resistance
    flatMaxKmh: 25, // the rim screams above this: comfort and damage
  },

  camera: {
    chaseDistance: 11, // closer behind the bus
    chaseHeight: 5.2, // slightly steeper angle: see over the roof down the street
    chaseLookAhead: 14, // aim further up the road so the bus sits lower in frame
    chaseStiffness: 4.0,
    recenterDelay: 2.5, // s after the last mouse orbit / head-look before the view eases back (0 = never)
    recenterRate: 1.5, // how fast it eases back
    roadLookBlend: 0.7, // 0 = look straight off the nose, 1 = look at the road further on (shows bends)
    roadHeadingBlend: 0.35, // how far the camera turns toward the road ahead before the bus does
    roadHeadingAhead: 12, // m ahead where that road direction is read
    fov: 62,
    cabinFov: 70,
  },

  traffic: {
    density: 1.0, // multiplier: 0 = no traffic, 2 = busy
    baseCount: 7, // vehicles alive around the bus at density 1
    spawnAhead: [220, 650] as [number, number],
    despawnBehind: 120,
    truckSpeed: 9,
    jeepSpeed: 13,
    bikeSpeed: 14,
    maxLateralAccel: 2.4,
    collisionPenalty: 300, // rupees
    // mix: the rest is oncoming trucks / jeeps / bikes
    animalChance: 0.1, // cows, goats, dogs on the road
    sameWayChance: 0.2, // tractors, laden trucks and rival micros going your way
    ladenTruckSpeed: 6,
    tractorSpeed: 4.2,
    microSpeed: 12.5,
    microDwell: 5, // s the rival micro sits at a stop
    yieldSec: 8, // a honked-at tractor / truck keeps to the edge this long
    oneLaneWidth: 5.8 * 1.15, // road narrower than this: big trucks can't pass, someone must back up (× road.widthScale)
    standoffWait: 2.5, // s both stopped before the truck reverses
    reverseSpeed: 2.5,
    animalPenalty: { cow: 2500, goat: 800, dog: 300 } as Record<string, number>,
  },

  markers: {
    range: 1500, // m ahead a yellow service pin (chai, khaja, petrol, mechanic) appears
    behind: 25, // m past it before it is gone
    height: 7, // m above the ground at the building
    size: 4, // m wide up close
    fullSizeAt: 28, // m from the camera: beyond this pins grow to keep their size on screen
    maxGrow: 30, // …up to this many times bigger
  },

  gameplay: {
    stopZoneLength: 16, // m
    stopMaxSpeed: 1.2, // m/s to count as stopped
    farePerKm: 40, // (legacy, unused) rupees per game km
    farePerRealKm: 3.3, // rupees per REAL km (Pokhara→Kathmandu ≈ रु 700, like a real ticket)
    baseFare: 30,
    maxTipFraction: 0.35, // tip at 100% comfort
    hornBonus: 10,
    hornWindow: [15, 70] as [number, number], // m before a blind corner
    capacity: 30, // seats; the conductor can pack in standing riders on top (overloadMul)
    startPassengers: 12,
    hillScrapePenalty: 0, // per second (money) — health handles it
    edgeFallPenalty: 2000,
    comfortRecoverPerSec: 1.2,
    brakeComfortThreshold: 2.6, // m/s² decel before comfort drops
    lateralComfortThreshold: 2.4, // m/s²
    doorsOpenMovingPenalty: 8, // comfort / s when driving with doors open
    overloadMul: 1.35, // standing room when the conductor packs them in (O)
    overloadFinePer: 120, // रु per extra rider at a police check post
    flaggerChance: 0.5, // chance someone waves the bus down on a stretch between stops
  },

  // tea / khana stops (src/game/routes.ts marks which stops have a hotel)
  breaks: {
    outSec: 3, // everyone walking off to the hotel
    restSec: 18, // real seconds the break lasts (the clock jumps 15–30 min)
    returnSec: 7, // boarding again after "hidnus hidnus!"
    skipSpeed: 8, // F / ⏩ speeds the rest up this much
    visibleWalkers: 8, // passengers you actually see walking to the hotel
  },

  // passengers get hungry as the clock runs; a meal stop resets it
  hunger: {
    perHour: 22, // hunger points per clock hour (0..100)
    complainAt: 60, // passengers start asking for food
    comfortDrainAt: 75, // and comfort starts to drop
    skippedMealPenalty: 18, // comfort lost when you drive past a hotel stop
  },

  weather: {
    rainChance: 0.3, // per run
    fogChance: 0.2,
    changeChance: 0.18, // at each stop, chance the weather turns
    wetGrip: 0.74, // tyre grip on a fully wet road
    rainFogMul: 0.55, // visibility in heavy rain
    fogFogMul: 0.3, // visibility in thick fog
    nightFogMul: 0.7,
    nightFareBonus: 0.2, // night bus tickets cost more
  },

  graphics: {
    // Per-quality presets (selected in settings, Low auto-picked on mobile)
    low: { pixelRatio: 1.0, shadows: false, shadowMapSize: 0, drawDistance: 420, treeDensity: 0.45, fogFar: 650 },
    medium: { pixelRatio: 1.5, shadows: true, shadowMapSize: 1024, drawDistance: 650, treeDensity: 0.75, fogFar: 950 },
    high: { pixelRatio: 2.0, shadows: true, shadowMapSize: 2048, drawDistance: 950, treeDensity: 1.0, fogFar: 1300 },
    mobilePixelRatioCap: 1.5,
  },

  audio: {
    master: 0.8,
    engine: 0.45,
    ambient: 0.5,
  },
};

export type Quality = 'low' | 'medium' | 'high';
