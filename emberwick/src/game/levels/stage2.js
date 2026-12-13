// Stage 2: The Undercroft. The catacombs under Lamplight Row. This is the dark stage: the hero sees by her own lantern,
// by the flares she fires into the dark, and by the lamps she lights. A few cold landmark lights (a street grate, a
// shaft of light over the relic, the glow far down in the abyss) are added by lights() below.
//
// Route: down the stair from the street, through the burial hall and the low tunnels (wraith, hound, moths over a
// crumbling chasm), into the relic chamber at the bottom (Mothwing Mantle), then up a shaft that needs the double jump,
// across the glowing abyss on moving platforms, over the gargoyle's bridge and through the pall knight's corridor to
// the door into the bell tower. A secret room with the sixth lamp opens off the top of the mantle shaft.
//
// The map is written as sections (one per beat) joined with hcat(); objects are written per section in local cells.
import { hcat, offset, starts } from './build.js';
import { TILE } from '../config.js';

// ---------------------------------------------------------------------------------------------- tuning
const COLD = '120,160,220';            // landmark light colour
const MOTE_RATE = 9;                   // glowing motes per second rising out of the abyss (while it is on screen)
const DUST_RATE = 5;                   // dust motes per second drifting down the relic shaft's light
const DRIZZLE_RATE = 22;               // rain drops per second falling through the street grate

// ---------------------------------------------------------------------------------------------- map
// The stair down from the street: first darkness, then an easy fight by the first lamp.
const descent = [
  '#####..###################',   // 0
  '#####..###################',   // 1
  '#..........###############',   // 2
  '#............#############',   // 3
  '#..............###########',   // 4
  '#................#########',   // 5
  '#....P....................',   // 6
  '#######...................',   // 7
  '#########.................',   // 8
  '###########...............',   // 9
  '#############.............',   // 10
  '###############...........',   // 11
  '#################.........',   // 12
  '###################.L.uu..',   // 13
  '##########################',   // 14
  '##########################',   // 15
  '##########################',   // 16
  '##########################',   // 17
  '##########################',   // 18
  '##########################',   // 19
  '##########################',   // 20
  '##########################',   // 21
  '##########################',   // 22
  '##########################',   // 23
  '##########################',   // 24
  '##########################',   // 25
  '##########################',   // 26
  '##########################',   // 27
];

// Burial hall: risers claw up between the sarcophagi; planks above, and a high shelf with a candle that a plunge-bounce off the urns reaches.
const hall = [
  '############################',   // 0
  '############################',   // 1
  '############..##############',   // 2
  '############..##############',   // 3
  '############..##############',   // 4
  '##..........................',   // 5
  '............................',   // 6
  '............................',   // 7
  '............................',   // 8
  '............................',   // 9
  '........................e.te',   // 10
  '........................####',   // 11
  '............................',   // 12
  'g...........................',   // 13
  '##...................uu.....',   // 14
  '##..====...=====...====.....',   // 15
  '##..........................',   // 16
  '##..uu...r.....r....r...b.L.',   // 17
  '############################',   // 18
  '############################',   // 19
  '############################',   // 20
  '############################',   // 21
  '############################',   // 22
  '############################',   // 23
  '############################',   // 24
  '############################',   // 25
  '############################',   // 26
  '############################',   // 27
];

// Low tunnels: a wraith across a spike trench, then a hound in the long gallery.
const tunnels = [
  '################################',   // 0
  '################################',   // 1
  '################################',   // 2
  '################################',   // 3
  '################################',   // 4
  '################################',   // 5
  '################################',   // 6
  '################################',   // 7
  '################################',   // 8
  '################################',   // 9
  '################################',   // 10
  '################################',   // 11
  '######..........################',   // 12
  '................................',   // 13
  '................................',   // 14
  '................................',   // 15
  '.............w..................',   // 16
  '.........#######.cc...........h.',   // 17
  '######...#######################',   // 18
  '######^^^#######################',   // 19
  '################################',   // 20
  '################################',   // 21
  '################################',   // 22
  '################################',   // 23
  '################################',   // 24
  '################################',   // 25
  '################################',   // 26
  '################################',   // 27
];

// The end of the gallery, then the moth chasm: one moth over solid ground first, two over a crumbling bridge.
const chasm = [
  '########################',   // 0
  '########################',   // 1
  '########################',   // 2
  '########################',   // 3
  '########################',   // 4
  '########################',   // 5
  '####....................',   // 6
  '####....................',   // 7
  '####....................',   // 8
  '####....................',   // 9
  '####....................',   // 10
  '####................m...',   // 11
  '####...m........m.......',   // 12
  '........................',   // 13
  '.................e......',   // 14
  '.............e.e....e...',   // 15
  '.....uu.................',   // 16
  '....########~.~....~.###',   // 17
  '############.........###',   // 18
  '############.........###',   // 19
  '############.........###',   // 20
  '############.........###',   // 21
  '############.........###',   // 22
  '############.........###',   // 23
  '############.........###',   // 24
  '############.........###',   // 25
  '############.........###',   // 26
  '############.........###',   // 27
];

// Relic chamber and the mantle shaft: the cache in cold light, ledges that need the double jump, a secret room.
const relic = [
  '##############..########',   // 0
  '##############..########',   // 1
  '##############..######..',   // 2
  '##############..######..',   // 3
  '##........#.............',   // 4
  '##......................',   // 5
  '##........e.............',   // 6
  '##.L.uu.t...............',   // 7
  '###########=======######',   // 8
  '###########.......######',   // 9
  '###########.....e.######',   // 10
  '###########.......######',   // 11
  '###########....#########',   // 12
  '###########.......######',   // 13
  '..#########.e.....######',   // 14
  '..........#.......######',   // 15
  '..........####....######',   // 16
  '##........#.......######',   // 17
  '##........#.....e.######',   // 18
  '##........#.......######',   // 19
  '####......#....#########',   // 20
  '####..............######',   // 21
  '####..............######',   // 22
  '####.L........R...######',   // 23
  '########################',   // 24
  '########################',   // 25
  '########################',   // 26
  '########################',   // 27
];

// Glowing abyss: moving platforms between stone islands, moths, a wraith across the gap; lamp 4 on the far ledge.
const abyss = [
  '#####################################',   // 0
  '#####################################',   // 1
  '.....................................',   // 2
  '............................m........',   // 3
  '......m..............................',   // 4
  '.....................................',   // 5
  '.........................w...........',   // 6
  '.....................######......uu..',   // 7
  '#....................######..~.######',   // 8
  '#..........####......######....######',   // 9
  '#..........####......######....######',   // 10
  '#..........####......######....######',   // 11
  '#..........####......######....######',   // 12
  '#..........####......######....######',   // 13
  '#..........####......######....######',   // 14
  '#..........####......######....######',   // 15
  '#..........####......######....######',   // 16
  '#..........####......######....######',   // 17
  '#..........####......######....######',   // 18
  '#..........####......######....######',   // 19
  '#..........####......######....######',   // 20
  '#..........####......######....######',   // 21
  '#..........####......######....######',   // 22
  '#..........####......######....######',   // 23
  '#..........####......######....######',   // 24
  '#..........####......######....######',   // 25
  '#..........####......######....######',   // 26
  '#..........####......######....######',   // 27
];

// Gargoyle crossing: a bridge with a tower in the middle; a statue sits on the tower roof.
const crossing = [
  '############################',   // 0
  '######......................',   // 1
  '............................',   // 2
  '.................G..........',   // 3
  '...............####.........',   // 4
  '............................',   // 5
  '............................',   // 6
  '.....L......................',   // 7
  '############################',   // 8
  '############################',   // 9
  '########.......####.........',   // 10
  '########.......####.........',   // 11
  '########.......####.........',   // 12
  '########.......####.........',   // 13
  '########.......####.........',   // 14
  '########.......####.........',   // 15
  '########.......####.........',   // 16
  '########.......####.........',   // 17
  '########.......####.........',   // 18
  '########.......####.........',   // 19
  '########.......####.........',   // 20
  '########.......####.........',   // 21
  '########.......####.........',   // 22
  '########.......####.........',   // 23
  '########.......####.........',   // 24
  '########.......####.........',   // 25
  '########.......####.........',   // 26
  '########.......####.........',   // 27
];

// Knight's corridor: a lamp, then the pall knight holding a flat corridor.
const knight = [
  '##############################',   // 0
  '##############################',   // 1
  '##############################',   // 2
  '##############################',   // 3
  '##############################',   // 4
  '..............................',   // 5
  '..............................',   // 6
  '..............................',   // 7
  '..............................',   // 8
  '#.............................',   // 9
  '##............................',   // 10
  '###.L.cb..........K...........',   // 11
  '##############################',   // 12
  '##############################',   // 13
  '##############################',   // 14
  '##############################',   // 15
  '##############################',   // 16
  '##############################',   // 17
  '##############################',   // 18
  '##############################',   // 19
  '##############################',   // 20
  '##############################',   // 21
  '##############################',   // 22
  '##############################',   // 23
  '##############################',   // 24
  '##############################',   // 25
  '##############################',   // 26
  '##############################',   // 27
];

// Exit hall: a lift rises to the door into the bell tower.
const exit = [
  '##########################',   // 0
  '..........................',   // 1
  '..........................',   // 2
  '..........................',   // 3
  '..........................',   // 4
  '...................E......',   // 5
  '................##########',   // 6
  '................##########',   // 7
  '................##########',   // 8
  '................##########',   // 9
  '................##########',   // 10
  '................##########',   // 11
  '##########################',   // 12
  '##########################',   // 13
  '##########################',   // 14
  '##########################',   // 15
  '##########################',   // 16
  '##########################',   // 17
  '##########################',   // 18
  '##########################',   // 19
  '##########################',   // 20
  '##########################',   // 21
  '##########################',   // 22
  '##########################',   // 23
  '##########################',   // 24
  '##########################',   // 25
  '##########################',   // 26
  '##########################',   // 27
];
const SECTIONS = [descent, hall, tunnels, chasm, relic, abyss, crossing, knight, exit];
const X = starts(...SECTIONS);
const [xDescent, xHall, xTunnels, xChasm, xRelic, xAbyss, xCrossing, xKnight, xExit] = X;
const rows = hcat(...SECTIONS);

// ---------------------------------------------------------------------------------------------- objects
const back = (prop, tx, ty, o = {}) => ({ type: 'decor', prop, tx, ty, layer: 'back', ...o });
const hang = (prop, tx, ty, o = {}) => ({ type: 'decor', prop, tx, ty, layer: 'back', hang: true, ...o });

const objects = [
  // the stair down from the street
  ...offset([
    { type: 'hint', tx: 1, ty: 2, w: 14, h: 8, text: 'It is dark below. Fire {shoot} into the dark to light the way ahead.' },
    back('grate', 5, 1, { ox: 24, dark: 0.15 }),
    hang('cobweb', 1, 2),
    back('coffin', 2, 6, { dark: 0.2 }),
    back('bones', 3, 6),
    hang('chain', 9, 2, { swing: 0.04 }),
    hang('stalactite', 13, 4),
    hang('roots', 16, 5),
    back('arch', 22, 13, { dark: 0.35 }),
    back('candelabra', 19, 13),
  ], xDescent),

  // burial hall
  ...offset([
    back('pillar', 3, 17, { dark: 0.3 }),
    back('pillar', 25, 17, { dark: 0.3 }),          // stands under the high shelf, as its support
    back('sarcophagus', 9, 17),
    back('sarcophagus', 15, 17),
    back('sarcophagus', 20, 17),
    back('grate', 12, 4, { ox: 24, dark: 0.1 }),
    hang('chain', 6, 5, { swing: 0.05 }),
    hang('chain', 25, 5, { swing: 0.04 }),
    hang('cobweb', 2, 5),
    back('candelabra', 27, 17),
  ], xHall),

  // low tunnels: wraith trench, hound gallery
  ...offset([
    hang('roots', 3, 13),
    hang('cobweb', 0, 13, { flip: true }),
    back('bones', 5, 17),
    hang('stalactite', 8, 12),
    back('bones', 12, 16),
    back('coffin', 20, 17, { dark: 0.25 }),
    hang('chain', 25, 13, { swing: 0.04 }),
    back('coffin', 31, 17, { dark: 0.25, flip: true }),
    back('bones', 28, 17),
  ], xTunnels),

  // moth chasm
  ...offset([
    back('pillar', 6, 16, { dark: 0.35 }),
    back('bones', 10, 16),
    hang('stalactite', 8, 6),
    hang('stalactite', 17, 6, { flip: true }),
    hang('roots', 14, 6),
    hang('chain', 15, 6, { swing: 0.06 }),
    hang('stalactite', 22, 6),
  ], xChasm),

  // relic chamber, mantle shaft, secret room
  ...offset([
    { type: 'hint', tx: 4, ty: 17, w: 14, h: 7, text: 'Press {jump} again in the air to leap a second time.', needs: 'mantle' },
    back('candelabra', 4, 23),
    back('angel', 8, 23),
    back('grate', 14, 3, { ox: 24, dark: 0.1 }),
    hang('chain', 11, 4, { swing: 0.03 }),
    hang('cobweb', 2, 4),
    back('coffin', 4, 7, { dark: 0.2 }),
    back('candelabra', 7, 7),
    back('bones', 8, 7),
  ], xRelic),

  // glowing abyss
  ...offset([
    { type: 'mover', tx: 1, ty: 8, w: 3, dx: 6, dy: 0, time: 2.6 },
    { type: 'mover', tx: 15, ty: 9, w: 3, dx: 3, dy: 0, time: 2.0, phase: 0.5 },
    hang('stalactite', 3, 2),
    hang('chain', 7, 2, { swing: 0.07 }),
    hang('stalactite', 11, 2, { flip: true }),
    hang('roots', 16, 2),
    hang('chain', 22, 2, { swing: 0.06 }),
    hang('stalactite', 26, 2),
    // two big stalactites in front, at the very top edge, for depth (clear of the moths' roosts)
    { type: 'decor', prop: 'stalactite', tx: 18, ty: 2, layer: 'front', hang: true, scale: 1.3, dark: 0.55 },
    { type: 'decor', prop: 'stalactite', tx: 33, ty: 2, layer: 'front', hang: true, scale: 1.15, dark: 0.55, flip: true },
  ], xAbyss),

  // gargoyle crossing
  ...offset([
    back('candelabra', 6, 7),
    hang('chain', 9, 1, { swing: 0.05 }),
    hang('stalactite', 13, 1),
    hang('cobweb', 15, 5),
    hang('chain', 22, 1, { swing: 0.05 }),
    hang('stalactite', 26, 1, { flip: true }),
  ], xCrossing),

  // knight's corridor
  ...offset([
    { type: 'hint', tx: 3, ty: 7, w: 8, h: 5, text: 'A shield stops blade and shot alike. Get behind it, or break its guard when it strikes.' },
    back('candelabra', 5, 11),
    back('pillar', 9, 11, { dark: 0.3 }),
    back('pillar', 15, 11, { dark: 0.3 }),
    back('pillar', 21, 11, { dark: 0.3 }),
    back('pillar', 27, 11, { dark: 0.3 }),
  ], xKnight),

  // exit hall: the lift up to the bell-tower door
  ...offset([
    { type: 'mover', tx: 13, ty: 11, w: 3, dx: 0, dy: -5.4, time: 2.4 },   // tops out a little above the door ledge, so you step off onto it
    back('arch', 4, 11, { dark: 0.3 }),
    back('angel', 9, 11, { dark: 0.2 }),
    hang('chain', 13, 1, { swing: 0.02 }),
    hang('chain', 15, 1, { swing: 0.02 }),
    hang('chain', 6, 1, { swing: 0.04 }),
    back('candelabra', 23, 5),
    back('candelabra', 25, 5),
  ], xExit),
];

// ---------------------------------------------------------------------------------------------- lights
// Static landmark lights: [cell x, cell y, radius px, colour, intensity, flicker]. Cells may be fractional.
const LIGHTS = [
  [5.5, 0.6, 300, '150,175,230', 0.55, 0],      // moonlight through the street grate
  [5.5, 4, 230, '130,160,225', 0.3, 0],
  [xHall + 13, 3.5, 340, COLD, 0.35, 0],        // grate high in the burial hall
  [xHall + 13, 9, 260, COLD, 0.18, 0],
  [xChasm + 16, 30, 560, '100,170,230', 0.5, 0.08],   // something glows far down the moth chasm
  [xRelic + 15, 1, 260, '175,205,255', 0.6, 0],       // the shaft of cold light over the relic
  [xRelic + 15, 6, 200, '175,205,255', 0.32, 0],
  [xRelic + 15, 11, 200, '175,205,255', 0.3, 0],
  [xRelic + 15, 16, 200, '175,205,255', 0.3, 0],
  [xRelic + 15, 21, 220, '185,210,255', 0.36, 0],
  [xRelic + 14.5, 23.6, 210, '200,220,255', 0.5, 0],
  [xAbyss + 5, 21, 580, '90,175,230', 0.5, 0.1],      // the glowing abyss
  [xAbyss + 15, 22, 580, '90,175,230', 0.5, 0.1],
  [xAbyss + 24, 21, 580, '90,175,230', 0.5, 0.1],
  [xCrossing + 10, 21, 580, '90,175,230', 0.45, 0.1],
  [xCrossing + 23, 22, 560, '90,175,230', 0.45, 0.1],
  [xAbyss + 12.5, 8.2, 160, COLD, 0.28, 0],            // a cold gleam on each island
  [xAbyss + 23.5, 6.2, 170, COLD, 0.28, 0],
  [xExit + 19, 2.5, 380, '255,214,160', 0.5, 0.05],   // warm light through the bell-tower door
  [xExit + 12, 1, 420, '140,165,220', 0.3, 0],        // the hall opens up toward the tower
];
const ABYSS = [[xAbyss + 1, xAbyss + 30], [xCrossing + 8, xCrossing + 14], [xCrossing + 19, xCrossing + 27]];   // cell ranges with the glow below
const SHAFT = [xRelic + 14, xRelic + 16];                                       // cell range of the light column
const GRATE = [5, 7];                                                           // street grate columns

function lights(world, L) {
  const c = world.cam, t = world.time;
  for (const [cx, cy, r, color, k, fl] of LIGHTS) {
    const x = cx * TILE + TILE / 2, y = cy * TILE;
    if (x < c.x - r || x > c.x + c.w + r || y < c.y - r || y > c.y + c.h + r) continue;
    L.add(x, y, r, color, k * (1 + fl * Math.sin(t * 1.7 + cx)));
  }
}

// ---------------------------------------------------------------------------------------------- ambience
// How bright the dark is in each stretch, as a multiple of the theme's ambient: a little moonlight near the street,
// darkest in the low tunnels and the knight's corridor, a cold tint over the abyss.
const ZONES = [
  { to: 8, mul: [1.25, 1.25, 1.2] },
  { to: xTunnels, mul: [1, 1, 1] },
  { to: xRelic, mul: [0.8, 0.8, 0.82] },
  { to: xAbyss, mul: [0.9, 0.95, 1.05] },
  { to: xKnight, mul: [0.88, 0.96, 1.1] },
  { to: xExit, mul: [0.8, 0.8, 0.82] },
  { to: Infinity, mul: [1.05, 1.05, 1.05] },
];
let zone = -1, acc = { mote: 0, dust: 0, rain: 0 };

function zoneAt(x) { const cx = x / TILE; return ZONES.findIndex((z) => cx < z.to); }
function zoneAmbient(world, i) { const a = world.theme.ambient || [88, 96, 134]; return a.map((v, k) => Math.round(v * ZONES[i].mul[k])); }

function setup(world) {
  zone = zoneAt(world.player.x);
  world.light.setAmbient(zoneAmbient(world, zone), true);
  acc = { mote: 0, dust: 0, rain: 0 };
}

const rnd = (a, b) => a + Math.random() * (b - a);
const onScreen = (c, x0, x1) => x1 > c.x && x0 < c.x + c.w;

function update(world, dt) {
  const p = world.player, c = world.cam, fx = world.fx;
  // ambient light follows the hero between areas
  const z = zoneAt(p.x);
  if (z !== zone) { zone = z; world.light.setAmbient(zoneAmbient(world, z)); }

  // glowing motes drift up out of the abyss
  for (const [a, b] of ABYSS) {
    const x0 = a * TILE, x1 = (b + 1) * TILE;
    if (!onScreen(c, x0, x1)) continue;
    acc.mote += dt * MOTE_RATE;
    while (acc.mote >= 1) {
      acc.mote -= 1;
      const x = rnd(Math.max(x0, c.x), Math.min(x1, c.x + c.w)), y = c.y + c.h + 10;
      if (world.map.solidAt(x, y - 30)) continue;
      fx.add({ kind: 'dot', x, y, vx: rnd(-8, 8), vy: rnd(-110, -55), life: rnd(2.6, 4.2), size: rnd(1.4, 2.8), size2: 0.6, color: '140,215,255', alpha: 0.7, glow: true, fadeIn: 0.6 });
    }
  }
  // dust turning in the shaft of light over the relic
  const sx0 = SHAFT[0] * TILE, sx1 = (SHAFT[1] + 1) * TILE;
  if (onScreen(c, sx0, sx1)) {
    acc.dust += dt * DUST_RATE;
    while (acc.dust >= 1) {
      acc.dust -= 1;
      fx.add({ kind: 'dot', x: rnd(sx0 + 20, sx1 - 20), y: rnd(c.y, c.y + c.h), vx: rnd(-6, 6), vy: rnd(8, 22), life: rnd(2.5, 4), size: rnd(1, 2), size2: 0.5, color: '205,225,255', alpha: 0.45, glow: true, fadeIn: 0.8 });
    }
  }
  // rain falling through the street grate
  const gx0 = GRATE[0] * TILE, gx1 = GRATE[1] * TILE;
  if (onScreen(c, gx0, gx1) && c.y < 6 * TILE) {
    acc.rain += dt * DRIZZLE_RATE;
    while (acc.rain >= 1) {
      acc.rain -= 1;
      fx.add({ kind: 'spark', x: rnd(gx0 + 6, gx1 - 6), y: rnd(-20, 30), vx: rnd(-30, -10), vy: rnd(760, 900), life: rnd(0.3, 0.36), size: 1.3, color: '170,195,235', alpha: 0.5 });
    }
  }
}

export default {
  id: 'stage2', name: 'The Undercroft', subtitle: 'STAGE II', theme: 'crypt', relic: 'mantle',
  rows, objects, setup, update, lights,
};
