// Stage 1: "Lamplight Row". The rain-soaked night streets of Emberwick, and the stage that teaches the game.
//
// The street floor is the top of row 15 (markers for things standing on it go in row 14). The upper tier
// (rooftops, balconies, scaffolds) sits around rows 7-12. The map is 18 rows tall, so the camera rises a
// little when the hero climbs.
//
// Beats, left to right (cell ranges are absolute):
//   0-25    OPEN      calm opening street, first crates, lamp 1, lessons 1-2
//   26-51   FIGHTS    first gloamling (lesson 3), a moth overhead (lesson 4), kept clear of the canal
//   52-81   CANAL     a broken street over a canal: dash gap (lesson 5), lamp 2, flashbreak lane (lesson 6)
//   82-113  ROOFS     rooftop detour: moths over a dip, urns in a trench (lesson 7), a tallow on a chimney
//   114-143 MARKET    scaffold drop (lesson 8), lamp 3, kindle (lesson 9), the fountain square, the first hound,
//                     balconies up to the hidden lamp on the gatehouse roof (a short dash jump)
//   144-167 COURT     the relic cache (Powder Horn); once it is taken, buried gloamlings claw up in a line toward the arcade (lesson 10)
//   168-193 CLIMB     lamp 4, a scaffold climb over a pit with moths
//   194-217 BALCONY   a wraith on a balcony across a gap (Daybreak shot or a dash jump), a gloamling below
//   218-241 GAUNTLET  lamp 5, then the final street, wave one (gloamling, moth, hound); a tallow on a scaffold
//   242-265 FINALE    wave two (a buried gloamling, moth, hound), then the gate down into the crypts
import { hcat, offset, starts } from './build.js';
import { TILE } from '../config.js';

// ---- tuning ---------------------------------------------------------------------------------------
const AMBUSH_DELAYS = [0, 0.3, 0.6];   // seconds after the relic is taken before each buried gloamling may rise
const AMBUSH_SHAKE = 4;                 // screen shake when the courtyard ambush starts

// ================================================================================================
// SECTIONS (18 rows each). Row 0 is the top.
// ================================================================================================

// OPEN: a calm street. Hero at cell 3. Two crates to strike, a low plinth to jump, the first lamp, a barrel and a crate.
const OPEN = [
  '..........................', //  0
  '..........................', //  1
  '..........................', //  2
  '..........................', //  3
  '..........................', //  4
  '..........................', //  5
  '..........................', //  6
  '..........................', //  7
  '..........................', //  8
  '..........................', //  9
  '..........................', // 10
  '..........................', // 11
  '..........................', // 12
  '..........................', // 13
  '...P....cc..###.L...bc....', // 14
  '##########################', // 15
  '##########################', // 16
  '##########################', // 17
];

// FIGHTS: flat street. The first gloamling (placed as an object below, facing the hero), then a moth hovering overhead.
const FIGHTS = [
  '..........................', //  0
  '..........................', //  1
  '..........................', //  2
  '..........................', //  3
  '..........................', //  4
  '..........................', //  5
  '..........................', //  6
  '..........................', //  7
  '..........................', //  8
  '..........................', //  9
  '..........................', // 10
  '..................m.......', // 11  moth, 4 cells above the street
  '..........................', // 12
  '..........................', // 13
  '..........................', // 14
  '##########################', // 15
  '##########################', // 16
  '##########################', // 17
];

// CANAL: the street breaks over a canal, 5 cells wide, far side one step higher (dash lesson). Embers trace the jump.
// Lamp 2 waits on the far bank; then a clear lane with one gloamling facing the hero (flashbreak lesson).
const CANAL = [
  '..............................', //  0
  '..............................', //  1
  '..............................', //  2
  '..............................', //  3
  '..............................', //  4
  '..............................', //  5
  '..............................', //  6
  '..............................', //  7
  '..............................', //  8
  '..............................', //  9
  '..............................', // 10
  '........ee....................', // 11  embers over the gap
  '..............................', // 12
  '..............L.bc............', // 13  lamp 2, barrel, crate
  '...........###################', // 14  far bank, one step up
  '######.....###################', // 15
  '######.....###################', // 16
  '######.....###################', // 17
];

// ROOFS: the street is walled off, so the way goes up a balcony onto the rooftops.
// Roof A, a dip where two moths hover, Roof B, a trench with three urns (plunge lesson), Roof C with a chimney and a tallow.
const ROOFS = [
  '................................', //  0
  '................................', //  1
  '................................', //  2
  '................................', //  3
  '................................', //  4
  '................m...............', //  5  high moth over Roof B
  '.............................t..', //  6  tallow on the chimney
  '............m................#..', //  7  low moth over the dip; chimney
  '.............................#..', //  8
  '.....######....######.....######', //  9  Roof A | dip | Roof B | trench | Roof C
  '.....######....######.....######', // 10
  '..===######....######.uuu.######', // 11  balcony up from the street; three urns in the trench
  '.....###########################', // 12  dip and trench floors
  '.....###########################', // 13
  '################################', // 14
  '################################', // 15
  '################################', // 16
  '################################', // 17
];

// MARKET: a scaffold runs off Roof C over the square (drop through it to lamp 3). A fountain, one hound, and two balconies
// that climb toward the gatehouse; a short dash jump from the upper balcony reaches the hidden lamp on the gatehouse roof.
// The street passes under the gatehouse through an archway into the courtyard.
const MARKET = [
  '..............................', //  0
  '..............................', //  1
  '..............................', //  2
  '..............................', //  3
  '..............................', //  4
  '..............................', //  5
  '.......................e...L..', //  6  hidden lamp on the gatehouse roof; an ember on the jump
  '.....................e...#####', //  7  gatehouse
  '.........................#####', //  8
  '======...........===.....#####', //  9  scaffold off Roof C | upper balcony | gatehouse
  '.........................#####', // 10
  '..............................', // 11  archway (rows 11-14)
  '..............===.............', // 12  lower balcony
  '..............................', // 13
  '...L.bc...............h.......', // 14  lamp 3, barrel, crate, the hound
  '##############################', // 15
  '##############################', // 16
  '##############################', // 17
];

// COURT: a small yard behind the gatehouse with the relic cache, then a covered arcade. Three buried gloamlings wait in
// a line toward the arcade; the level script keeps them asleep until the Powder Horn is taken. The yard is 11 cells wide
// so nobody can leap from the gatehouse roof onto the arcade and miss the relic. A crate and a barrel at the far end.
const COURT = [
  '........................', //  0
  '........................', //  1
  '........................', //  2
  '........................', //  3
  '........................', //  4
  '........................', //  5
  '........................', //  6
  '...........#########....', //  7  arcade building over the passage
  '...........#########....', //  8
  '...........#########....', //  9
  '...........#########....', // 10
  '........................', // 11
  '........................', // 12
  '........................', // 13
  '......R.r.r.r.......cb..', // 14  relic cache, three buried gloamlings in a line, crate, barrel
  '########################', // 15
  '########################', // 16
  '########################', // 17
];

// CLIMB: lamp 4, then a building site: a pit crossed by climbing scaffolds and a stone pier, two moths on the way up,
// to a high ledge on the right.
const CLIMB = [
  '..........................', //  0
  '..........................', //  1
  '..........................', //  2
  '..........................', //  3
  '..................m.......', //  4  high moth
  '..........................', //  5
  '...........m..............', //  6  low moth
  '..........................', //  7
  '.............====...######', //  8  top scaffold | high ledge
  '....................######', //  9
  '.........##.........######', // 10  stone pier
  '.........##.........######', // 11
  '....===..##.........######', // 12  first scaffold
  '.........##.........######', // 13
  '.L.......##.........######', // 14  lamp 4
  '####.....##.........######', // 15
  '####.....##.........######', // 16
  '####.....##.........######', // 17
];

// BALCONY: the high ledge ends; across a 5-cell gap a wraith floats on a balcony, one step higher.
// Shoot it from the ledge, dash across, or drop to the street below where a gloamling waits.
const BALCONY = [
  '........................', //  0
  '........................', //  1
  '........................', //  2
  '........................', //  3
  '........................', //  4
  '.....e.e................', //  5  embers on the dash jump
  '..........w.............', //  6  the wraith
  '........======..........', //  7  balcony
  '###.....................', //  8  end of the high ledge
  '###.....................', //  9
  '###.....................', // 10
  '###.....................', // 11
  '###.....................', // 12
  '###.....................', // 13
  '###.........g...........', // 14  gloamling on the street
  '########################', // 15
  '########################', // 16
  '########################', // 17
];

// GAUNTLET: lamp 5 with a crate and a barrel, then the last street, wave one: gloamling, moth, hound.
// A scaffold at the end of the wave holds a tallow for whoever can reach it mid-fight.
const GAUNTLET = [
  '........................', //  0
  '........................', //  1
  '........................', //  2
  '........................', //  3
  '........................', //  4
  '........................', //  5
  '........................', //  6
  '........................', //  7
  '........................', //  8
  '........................', //  9
  '...............m........', // 10  moth
  '......................t.', // 11  tallow on the scaffold
  '....................====', // 12  scaffold (runs on into the next section)
  '........................', // 13
  '.L.cb.......g....h......', // 14  lamp 5, crate, barrel, gloamling, hound
  '########################', // 15
  '########################', // 16
  '########################', // 17
];

// FINALE: wave two, nine cells on: a buried gloamling claws up mid-street with a second moth and hound behind it.
// Then a quiet end of the street and the gate down into the crypts.
const FINALE = [
  '........................', //  0
  '........................', //  1
  '........................', //  2
  '........................', //  3
  '........................', //  4
  '........................', //  5
  '........................', //  6
  '........................', //  7
  '........................', //  8
  '.....m..................', //  9  moth
  '........................', // 10
  '........................', // 11
  '=.......................', // 12  end of the scaffold
  '........................', // 13
  '..r......h........E.....', // 14  buried gloamling, hound, exit gate
  '########################', // 15
  '########################', // 16
  '########################', // 17
];

const SECTIONS = [OPEN, FIGHTS, CANAL, ROOFS, MARKET, COURT, CLIMB, BALCONY, GAUNTLET, FINALE];
const [X_OPEN, X_FIGHTS, X_CANAL, X_ROOFS, X_MARKET, X_COURT, X_CLIMB, X_BALCONY, X_GAUNTLET, X_FINALE] = starts(...SECTIONS);
const rows = hcat(...SECTIONS);

// ================================================================================================
// OBJECTS, per section (tile coordinates relative to the section, shifted with offset()).
// ================================================================================================
const back = (prop, tx, ty, o = {}) => ({ type: 'decor', prop, tx, ty, layer: 'back', ...o });
const front = (prop, tx, ty, o = {}) => ({ type: 'decor', prop, tx, ty, layer: 'front', dark: 0.82, ...o });   // dark silhouettes on the bottom edge
const hint = (tx, ty, w, h, text, o = {}) => ({ type: 'hint', tx, ty, w, h, text, ...o });

const objects = [
  // OPEN
  ...offset([
    hint(0, 9, 11, 6, 'Move with {left} {right}. Jump with {jump}. Strike with {slash}.'),
    hint(15, 9, 7, 6, 'Strike a dark lamp to light it. A lit lamp saves your progress and restores you.'),
    back('fence', 1, 14),
    back('bench', 6, 14),
    back('statue', 13, 13),
    back('tree', 23, 14, { dark: 0.15 }),
    front('fence', 9, 17),
    front('fence', 11, 17),
  ], X_OPEN),

  // FIGHTS
  ...offset([
    hint(-4, 9, 16, 6, 'Each blow kindles an ember. Embers are shots: fire with {shoot}.'),
    { type: 'enemy', name: 'gloamling', tx: 6, ty: 14, dir: -1 },
    hint(12, 7, 11, 8, 'Hold {up} and strike to cut overhead. Hold {up} and fire to shoot upward.'),
    back('cart', 2, 14),
    back('fence', 13, 14),
    back('bench', 21, 14),
    front('fence', 16, 17),
  ], X_FIGHTS),

  // CANAL
  ...offset([
    hint(-1, 8, 12, 7, 'Dash with {dash}, on the ground or in the air. Nothing can hurt you mid-dash.'),
    hint(18, 7, 12, 7, 'When an enemy flashes pale blue it is about to strike. Shoot it then to FLASHBREAK it. Your blade then cuts twice as deep.'),
    { type: 'enemy', name: 'gloamling', tx: 27, ty: 13, dir: -1 },
    back('fence', 2, 14),
    back('fence', 13, 13),
    back('statue', 20, 13, { dark: 0.1 }),
    back('bench', 23, 13),
  ], X_CANAL),

  // ROOFS
  ...offset([
    hint(18, 5, 8, 7, 'In the air, hold {down} and strike to plunge. A plunge that lands bounces you back up.'),
    back('sign', 3, 12, { hang: true }),
    back('statue', 7, 8),
    back('fence', 17, 8),
    back('fence', 27, 8),
  ], X_ROOFS),

  // MARKET
  ...offset([
    hint(-2, 6, 8, 3, 'Hold {down} and press {jump} to drop through a scaffold.'),
    hint(0, 10, 10, 5, 'Every hit feeds the kindle bar. The hotter it burns, the harder you hit. Getting hurt puts it out.'),
    back('sign', 2, 10, { hang: true }),
    back('fountain', 10, 14),
    back('bench', 15, 14),
    back('cart', 19, 14),
    back('arch', 27, 14, { atlas: 'arena', scale: 0.86, dark: 0.12 }),   // the gatehouse passage
    front('fence', 7, 17),
    front('fence', 9, 17),
  ], X_MARKET),

  // COURT
  ...offset([
    hint(2, 9, 12, 6, 'Hold {shoot} to charge a Daybreak shot. It passes through everything in its path.', { needs: 'horn' }),
    back('tree', 2, 14, { dark: 0.25 }),
    back('gravestone_a', 4, 14),
    back('gravestone_b', 9, 14, { dark: 0.15 }),
    back('arch', 13, 14, { atlas: 'arena', scale: 0.78, dark: 0.12, ox: -12 }),   // the arcade passage, two bays
    back('arch', 17, 14, { atlas: 'arena', scale: 0.78, dark: 0.12, ox: 14 }),
  ], X_COURT),

  // CLIMB
  ...offset([
    back('fence', 2, 14),
    back('chain', 16, 9, { atlas: 'props2', hang: true, dark: 0.2, oy: -26 }),   // a crane chain off the top scaffold
    back('statue', 23, 7),
  ], X_CLIMB),

  // BALCONY
  ...offset([
    back('sign', 11, 8, { hang: true }),
    back('bench', 16, 14),
    back('cart', 20, 14),
  ], X_BALCONY),

  // GAUNTLET
  ...offset([
    back('statue', 5, 14, { dark: 0.1 }),
    back('fence', 9, 14),
    back('sign', 22, 13, { hang: true }),
    front('fence', 15, 17),
  ], X_GAUNTLET),

  // FINALE
  ...offset([
    back('bench', 3, 14),
    back('cart', 7, 14),
    back('tree', 13, 14, { dark: 0.2 }),
    back('gravestone_a', 14, 14),
    back('gravestone_b', 23, 14),
    front('fence', 5, 17),
  ], X_FINALE),
];

// ================================================================================================
// LEVEL SCRIPT: the courtyard ambush.
// The buried gloamlings in the courtyard are taken out of the world until the Powder Horn is picked up, so walking to the
// cache never wakes them. Once the relic is taken they are put back one by one; each claws up as soon as the hero is
// within its usual reach. If the stage is reloaded after the relic was taken, they stay ordinary buried gloamlings.
// ================================================================================================
const ambush = new WeakMap();   // world -> { held: [buried gloamlings, left to right], t: seconds since release began (-1 = waiting), n: released so far }

function inCourt(e) {
  const tx = Math.floor(e.home.x / TILE);
  return tx >= X_COURT && tx < X_COURT + COURT[0].length;
}

function setup(world) {
  if (world.run.relics.horn) return;
  const held = world.enemies.filter((e) => inCourt(e) && (e.state === 'buried' || e.hidden));
  if (!held.length) return;
  held.sort((a, b) => a.x - b.x);
  for (const e of held) world.enemies.splice(world.enemies.indexOf(e), 1);
  ambush.set(world, { held, t: -1, n: 0 });
}

function update(world, dt) {
  const a = ambush.get(world);
  if (!a || a.n >= a.held.length) return;
  if (a.t < 0) {
    // start once the relic is taken and its card has been closed (the world keeps running for one frame under the card)
    if (!world.run.relics.horn || (world.game && world.game.mode !== 'play')) return;
    a.t = 0;
    world.shake(AMBUSH_SHAKE, 0.35);
    world.sfx('stone_slam', a.held[0].x, { vol: 0.5, rate: 0.7 });
  }
  a.t += dt;
  while (a.n < a.held.length && a.t >= AMBUSH_DELAYS[Math.min(a.n, AMBUSH_DELAYS.length - 1)]) {
    world.spawn(a.held[a.n]);
    a.n++;
  }
}

export default {
  id: 'stage1', name: 'Lamplight Row', subtitle: 'STAGE I', theme: 'street', relic: 'horn',
  rows, objects, setup, update,
};
