// Stage 3: The Belfry. A vertical climb up through the cathedral's bell tower, from the tower door at the bottom to the
// hatch under the Bell Crown at the top. The tower is 44 cells wide: a 40-cell interior with 2-cell stone walls on both
// sides. Each band below is one beat of the climb, written as a 40-cell-wide section; the bands are stacked with vcat
// (top of the tower first) and the walls are added by walled(). Objects are written per band in local cells and shifted
// into place by offset(). Full-width floors with a single opening act as safety nets, so a missed jump drops the hero one
// floor at most; there are no bottomless pits in this stage.
import { hcat, vcat, offset } from './build.js';

// ---- tuning --------------------------------------------------------------------------------------------------------
const WALL = 2;                 // stone wall thickness on each side (cells)
const GEAR_BIG_SPIN = 0.3;      // background gears (rad/s); the small gear turns the other way, fast enough to mesh
const GEAR_SMALL_SPIN = -0.6;
const GEAR_DARK = 0.35;         // background gears sit deep in the shadows
const BELL_SWING = 0.12;        // hanging bells
const ROPE_SWING = 0.05;
const PEND_LEN = 188;           // pendulum length (px): the blade's lowest point clears a running hero's ankles by a hand
const LIFT_W = 3;               // lift width (cells)
const LIFT_DWELL = 0.9;         // seconds a lift rests at each end of its travel, so the hero can step on and off
const FERRY_DWELL = 0.45;       // the same for side-to-side ferries
const WINDOW_GLOW_Y = 150, WINDOW_GLOW_R = 300, WINDOW_GLOW_RGB = '150,172,225', WINDOW_GLOW_I = 0.3;   // moonlight at windows

// ---- small helpers -------------------------------------------------------------------------------------------------
const walled = (sec) => { const w = sec.map(() => '#'.repeat(WALL)); return hcat(w, sec, w); };
const decor = (prop, tx, ty, o = {}) => ({ type: 'decor', prop, tx, ty, layer: 'back', ...o });
const hang = (prop, tx, ty, o = {}) => decor(prop, tx, ty, { hang: true, ...o });
const gearBig = (tx, ty, o = {}) => hang('gear_big', tx, ty, { spin: GEAR_BIG_SPIN, dark: GEAR_DARK, ...o });
const gearSmall = (tx, ty, o = {}) => hang('gear_small', tx, ty, { spin: GEAR_SMALL_SPIN, dark: GEAR_DARK, ...o });
const bell = (tx, ty, o = {}) => hang('bell', tx, ty, { swing: BELL_SWING, ...o });
const rope = (tx, ty, o = {}) => hang('rope', tx, ty, { swing: ROPE_SWING, ...o });
const banner = (tx, ty, o = {}) => hang('banner', tx, ty, { swing: 0.03, ...o });
const lift = (tx, ty, dy, time, phase = 0, w = LIFT_W) => ({ type: 'mover', tx, ty, w, dx: 0, dy, time, phase });
const ferry = (tx, ty, dx, time, phase = 0) => ({ type: 'mover', tx, ty, w: LIFT_W, dx, dy: 0, time, phase });
const pendulum = (tx, ty, amp, period, phase) => ({ type: 'pendulum', tx, ty, length: PEND_LEN, amp, period, phase });

// =====================================================================================================================
// THE HATCH (top): a last quiet floor under a low timber ceiling. Lamp, urns and a tallow candle, then the stair up
// through the hatch to the Bell Crown (E). The hero arrives through the opening at the left (c0-5). Keep the bell
// chamber's second-highest ledge (c3-5 below) under the opening: from under this floor the jump up hits its head.
// The top ledge (c2-5 below) runs to the opening's right edge, so a single jump that falls short lands back on it.
const HATCH = [
  '........................................',
  '........................................',
  '########################################',
  '........................................',
  '........................................',
  '........................................',
  '.......L...u.u.t..u...........E.........',
  '......##################################',
];
const HATCH_OBJ = [
  banner(10, 3), banner(24, 3), rope(35, 3, { scale: 0.5 }),
  decor('crate', 20, 6), decor('sack', 22, 6), decor('crate', 37, 6), decor('crate', 37, 5, { oy: -4, scale: 0.9 }),
];

// =====================================================================================================================
// THE BELL CHAMBER: the climax. Lift 2 ends in the floor (c29-31) beside the last lamp before the gauntlet, with urns
// and crates in the corner behind it. Then left under the great bell to a 5-cell crossing (c12-16: a double jump or a
// dash) with a gargoyle perched on the beam above it and a hound waiting on the far side (it cannot pounce that far).
// A knight guards the foot of the last climb up the left wall, where a wraith on a ledge and a moth harass the climb.
// A short jump at the crossing lands on a scaffold three rows below it (in the band underneath), so it costs a hop.
const BELLS = [
  '........................................',
  '..====..................................',
  '.......m................................',
  '........................................',
  '...===.....w............................',
  '..........===...........................',
  '........................................',
  '===...........G.........................',
  '.............===........................',
  '........................................',
  '....===.................................',
  '........................................',
  '....K....h................L.......u.u.cb',
  '############.....############...########',
];
const BELLS_OBJ = [
  hang('great_bell', 22, 0, { atlas: 'arena', swing: 0.03, swingRate: 0.7 }),
  bell(31, 0), bell(37, 0, { flip: true }), bell(11, 0, { scale: 0.8 }),
  rope(27, 0), rope(15, 0, { scale: 0.8 }), decor('window', 35, 12),
];

// =====================================================================================================================
// THE KNIGHT'S FLOOR and THE LIFT RIDE. The shaft from the pendulum gallery opens at the left (c0-4) next to a lamp.
// A pall knight walks the long timber floor alone. At the right, lift 1 (c35-37) rises to a small landing (c32-34),
// where lift 2 (c29-31) carries on up into the bell chamber, past a wraith's gallery on the left and moths that
// roost high over the gallery, so they strike during the second ride and not while the hero waits on the landing.
// The planks at c19-21 sit over the hidden loft of the pendulum gallery. The scaffold at the top (c12-16) hangs under
// the bell chamber's crossing to catch a short jump, three rows down.
const KNIGHT = [
  '...........................m............',
  '........................................',
  '............=====.......................',
  '........................m...............',
  '........................................',
  '........................................',
  '........................................',
  '...t....................w...............',
  '#############################...###.....',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '......L..cc.............K...............',
  '.....##############===#############...##',
];
const KNIGHT_OBJ = [
  lift(35, 16, -8, 2.8, 0),
  lift(29, 8, -9, 3.2, 0.5),
  { type: 'hint', tx: 4, ty: 10, w: 9, h: 6, text: 'Get behind the shield, plunge on its helmet, or shoot when it raises its mace.' },
  hang('clockface', 14, 4, { dark: 0.25 }),
  gearSmall(37, 0, { oy: 30 }), rope(34, 0, { scale: 0.9 }),
  banner(5, 9), banner(28, 9), decor('window', 12, 15),
];

// =====================================================================================================================
// THE PENDULUM GALLERY: a corridor of swinging blades. The gear-room lift arrives at c37-39 beside a lamp; the route
// runs left under three pendulums to a shaft (c0-4) that climbs to the knight's floor. SECRET: the middle blade hangs
// from a plank trapdoor; a plunge that bounces off it reaches the trapdoor and the hidden loft with a lamp above it
// (jump, double jump, plunge onto the blade as it passes the bottom, then double jump again at the top of the bounce).
// The loft's other way in is from above: drop through the planks in the knight's floor (down + jump); that is also the
// route the level checker uses, since it does not simulate the pendulum bounce.
const PENDULUMS = [
  '.....########.........##################',
  '..===########.........##################',
  '.....########.L.....t.##################',
  '.....###########===#####################',
  '===..............e......................',
  '.................e......................',
  '........................................',
  '..===...................................',
  '........................................',
  '..............................cu..L.....',
  '#####################################...',
];
const PENDULUMS_OBJ = [
  // amp / period chosen so a hero who sets off as a blade swings past the bottom has about 0.7 s of slack
  pendulum(26, 4, 0.9, 3.0, 0),
  pendulum(17, 4, 0.75, 3.2, 0.35),       // hangs from the trapdoor (c16-18): the pogo route into the loft
  pendulum(9, 4, 0.95, 2.8, 0.6),
  { type: 'hint', tx: 29, ty: 5, w: 11, h: 5, text: 'Plunge onto a swinging blade ({down} + {slash} in the air) to bounce off it.' },
  banner(13, 4), banner(22, 4), banner(31, 4), rope(1, 4, { scale: 0.8, oy: 12 }),   // tied under the shaft's c0-2 plank
  decor('sack', 18, 2), decor('crate', 16, 2, { scale: 0.8 }),
];

// =====================================================================================================================
// THE GEAR ROOM: the clockwork. Big gears turn behind a climb from the left: a step, a ferry across the gap (spikes
// wait on the floor below the middle of its run), a ledge, two crumbling slabs that hurry the hero on, a safe ledge,
// then a lift against the right wall up through the gallery floor (c37-39), out of the gallery's walking path. The safe
// ledge runs on under the lift to the wall (c34-39): a hero who steps on while the lift is up waits there and the deck
// picks him up, instead of dropping down the empty shaft to the gear-room floor. Two moths hunt in the open air.
const GEARS = [
  '........................................',
  '........................................',
  '........................................',
  '..........................m.............',
  '..................................======',
  '........................................',
  '..............................~.........',
  '........................................',
  '...........................~............',
  '........................................',
  '.......................===..............',
  '........................................',
  '.................m......................',
  '........................................',
  '........................................',
  '........===.............................',
  '........................................',
  '...............^^^^.....................',
  '#....###################################',
];
const GEARS_OBJ = [
  ferry(12, 13, 8, 2.4, 0),
  lift(37, 4, -5, 2.2, 0),
  // two meshing pairs: a small gear sits about 205 px from its big gear's centre and turns the other way
  gearBig(19, 8), gearSmall(22, 5),
  gearBig(7, 4, { spin: -GEAR_BIG_SPIN }), gearSmall(4, 7, { spin: -GEAR_SMALL_SPIN }),
  hang('clockface', 34, 1, { dark: 0.3 }),
  rope(29, 0), rope(33, 0), banner(13, 0),
];

// =====================================================================================================================
// THE BEAM HALL: the relic. The climb from the gargoyle floor continues up the right-hand column to a side gallery
// with a lamp and the Bellfounder's Edge. Then a long beam crosses the hall with three gloamlings lined up on it: the
// place to try the new blade wave. The landing at the far left leads up through the gear-room floor.
const BEAM = [
  '........................................',
  '........................................',
  '.............g..g..g.........R..L.......',
  '######======================######......',
  '........................................',
  '....................................===.',
  '........................................',
  '....................................e...',
  '..................................===...',
  '........................................',
  '....u.u.................................',
  '##################################...===',
];
const BEAM_OBJ = [
  { type: 'hint', tx: 20, ty: 0, w: 14, h: 4, text: 'The third blow of your combo now throws a blade of fire.', needs: 'edge' },
  banner(6, 0), banner(24, 0), rope(14, 0, { scale: 0.7 }),        // (c1-4 above is the hole up into the gear room)
  decor('window', 20, 10), decor('window', 9, 10),
];

// =====================================================================================================================
// THE FIRST LIFT: a wide lift rises from the ground floor through the opening (c19-22). A gargoyle sits as a statue on
// a plinth to the right, far enough from the lift that it wakes only once the hero has stepped off and walks over.
// Then the climb starts up the right-hand column of scaffolds. A high ledge at the far left holds a tallow candle for a
// hero who double-jumps up to it during the fight.
const GARGOYLE = [
  '........................................',
  '........................................',
  '..................................===...',
  '...t................................e...',
  '..====..................................',
  '...............................G.....===',
  '...............................##.......',
  '................uu.............##.......',
  '###################....#################',
];
const GARGOYLE_OBJ = [
  gearSmall(20, 1, { ox: 24 }), rope(18, 0), rope(23, 0),
  banner(8, 0), decor('window', 4, 7), decor('window', 27, 7),
];

// =====================================================================================================================
// THE TOWER DOOR (bottom): the hero steps in through the door. A calm ground floor with a lamp, then the lift (c19-22).
const DOOR = [
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '...P.....L..ccb.........................',
  '###################....#################',
  '########################################',
];
const DOOR_OBJ = [
  lift(19, 8, -9, 2.6, 0, 4),
  decor('gate', 3, 7, { atlas: 'props2' }),
  decor('window', 30, 7), banner(12, 0), gearSmall(20, 1, { ox: 24, spin: -GEAR_SMALL_SPIN }),
  decor('crate', 34, 7), decor('sack', 36, 7), decor('crate', 38, 7), decor('crate', 38, 6, { oy: -4, scale: 0.9 }),
];

// ---- assemble --------------------------------------------------------------------------------------------------------
const BANDS = [
  [HATCH, HATCH_OBJ], [BELLS, BELLS_OBJ], [KNIGHT, KNIGHT_OBJ], [PENDULUMS, PENDULUMS_OBJ],
  [GEARS, GEARS_OBJ], [BEAM, BEAM_OBJ], [GARGOYLE, GARGOYLE_OBJ], [DOOR, DOOR_OBJ],
];
const rows = vcat(...BANDS.map(([r]) => walled(r)));
const objects = [];
let top = 0;
for (const [r, objs] of BANDS) { objects.push(...offset(objs, WALL, top)); top += r.length; }

// ---- clockwork movers ------------------------------------------------------------------------------------------------
// A plain Mover glides back and forth without stopping, and a rising deck can only be boarded in the first few pixels of
// its climb. Here every mover rests for a moment at each end of its travel. Mover.update() adds dt to mover.t and places
// the deck from t (eased ping-pong, one trip = mover.time), so after each step this hook sets t for the NEXT step from a
// clock that includes the rests: rest at the start, travel, rest at the far end, travel back.
function moverT(m, clock) {
  const period = 2 * (m.time + m.dwell);
  const u = ((clock % period) + period) % period;
  if (u < m.dwell) return 0;
  if (u < m.dwell + m.time) return u - m.dwell;
  if (u < 2 * m.dwell + m.time) return m.time;
  return u - 2 * m.dwell;                                  // m.time .. 2 * m.time: the trip back
}
function setup(world) {
  for (const o of world.objects) {
    if (!(o.dyn && o.x0 !== undefined && o.time)) continue;  // movers only (crumbling slabs have no x0 / time)
    o.dwell = o.dy ? LIFT_DWELL : FERRY_DWELL;
    const t0 = ((o.t % (2 * o.time)) + 2 * o.time) % (2 * o.time);   // where the level's phase put it
    const eps = 1e-6;                                        // phase 0.5 gives t0 = time plus rounding: still the far end
    o.clock = t0 < eps ? 0 : t0 <= o.time + eps ? o.dwell + t0 : 2 * o.dwell + t0;
  }
  // moonlight falls in through the tall windows (the eclipsed moon outside)
  world.belfryWindows = world.decorBack.filter((d) => d.frame === 'window').map((d) => ({ x: d.x, y: d.y - WINDOW_GLOW_Y }));
}
function update(world, dt) {
  for (const o of world.objects) {
    if (o.clock === undefined) continue;
    o.clock += dt;
    o.t = moverT(o, o.clock + dt) - dt;                    // the mover adds dt back at the start of its next update
  }
}
function lights(world, L) {
  const c = world.cam;
  for (const w of world.belfryWindows || []) {
    if (Math.abs(w.x - (c.x + c.w / 2)) > c.w || Math.abs(w.y - (c.y + c.h / 2)) > c.h) continue;
    L.add(w.x, w.y, WINDOW_GLOW_R, WINDOW_GLOW_RGB, WINDOW_GLOW_I);
  }
}

export default { id: 'stage3', name: 'The Belfry', subtitle: 'STAGE III', theme: 'tower', relic: 'edge', rows, objects, setup, update, lights };
