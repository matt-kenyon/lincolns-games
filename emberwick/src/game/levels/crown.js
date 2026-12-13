// The Bell Crown: the boss arena on top of the belfry, and the staging of the final fight (the boss himself is
// enemies/snuffer.js). One screen: the camera is locked on the arena.
//
// Staging (setup / update / lights hooks, see world.js):
//   intro    the arena is dark, the hero walks in, the great bell tolls, the Snuffer descends with his smoke and roars,
//            then the 'boss' music starts and control returns (under 4 s; under 1 s on retries, run.bossSeen)
//   fight    the ambient light follows the braziers: 0 lit = nearly black, 3 lit = warm and bright
//   ending   when he dies: the bell tolls, the storm clears to a warm dawn, a white flash, then completeStage()
// The HUD's top-right counter shows how many braziers burn during the fight.

// 30 x 15 cells. Floor = top of row 12. Walls 2 cells thick at both ends. Scaffolds 4 cells above the floor.
const rows = [
  '##..........................##', //  0
  '##..........................##', //  1
  '##..........................##', //  2
  '##..........................##', //  3
  '##..........................##', //  4
  '##..........................##', //  5
  '##..........................##', //  6
  '##..........................##', //  7
  '##===....................===##', //  8  scaffolds
  '##..........................##', //  9
  '##..........................##', // 10
  '##uuP.F........F....B..F.uuu##', // 11  urns, hero, braziers, boss
  '##############################', // 12  floor
  '##############################', // 13
  '##############################', // 14
];

const objects = [
  // arches and parapets far back, the great bell hung over the middle of the arena
  { type: 'decor', atlas: 'arena', prop: 'arch', tx: 5, ty: 11, scale: 0.9, dark: 0.38 },
  { type: 'decor', atlas: 'arena', prop: 'arch', tx: 14, ty: 11, ox: 24, scale: 0.9, dark: 0.38 },
  { type: 'decor', atlas: 'arena', prop: 'arch', tx: 24, ty: 11, scale: 0.9, dark: 0.38 },
  { type: 'decor', atlas: 'arena', prop: 'parapet', tx: 9, ty: 11, ox: 24, dark: 0.3 },
  { type: 'decor', atlas: 'arena', prop: 'parapet', tx: 19, ty: 11, ox: 24, dark: 0.3 },
  { type: 'decor', atlas: 'arena', prop: 'great_bell', tx: 14, ty: 0, ox: 24, oy: -2, hang: true, scale: 0.78, dark: 0.12 },
];

// ---- tuning ---------------------------------------------------------------------------------------------------------
const AMBIENT = [[26, 28, 46], [66, 64, 88], [108, 102, 118], [150, 140, 150]];   // by braziers burning
const INTRO_DARK = [20, 22, 38];
const DAWN = [255, 235, 200];
const CAM_LOCK = { x0: 80, x1: 1360, y0: 0, y1: 720 };      // exactly one screen: the whole arena stays in view
const CEILING = 6;                                         // the hero's head never leaves the top of the screen
const INHALE_DIM = 0.55;                                   // how far the light drains while he inhales
const INTRO = { walk: 0.8, walkSpeed: 175, toll: 0.3, descend: 0.85, descendTime: 1.3, roar: 2.3, fight: 3.2 };
const QUICK = { walk: 0, walkSpeed: 0, toll: 0.05, descend: 0.05, descendTime: 0.5, roar: -1, fight: 0.75 };
const END = { toll: 2.0, dawn: 2.2, done: 3.4 };           // seconds into his death
const HINT = 'Light the braziers. He is weak in the light.';
const HINT_TIME = 3.6;

function litCount(world) { let n = 0; for (const o of world.objects) if (o.isBrazier && o.lit) n++; return n; }
function once(A, key) { if (A.events[key]) return false; A.events[key] = true; return true; }
function mix(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }

// The great bell: a deep toll and a slow swing that settles.
function toll(world, A, k = 1) {
  world.sfx('big_bell', 720, { vol: Math.min(1, 0.85 * k) });
  A.swing = Math.max(A.swing, 0.06 * k);
  world.shake(2 + 2 * k, 0.35);
  world.lightPulse(720, 180, 520, '150,200,255', 0.35 * k, 0.7);
}

function setup(world) {
  const p = world.player;
  const boss = world.enemies.find((e) => e.isSnuffer) || null;
  const A = world.arena = {
    t: 0, step: 'intro', quick: !!world.run.bossSeen, boss, events: {},
    bell: world.decorBack.find((d) => d.frame === 'great_bell') || null, swing: 0,
    hintT: 0, everLit: false, ft: 0, dawn: 0, vt: 0,
  };
  world.cam.lock = { ...CAM_LOCK };
  world.cam.snap(p);
  world.light.setAmbient(INTRO_DARK, true);
  world.onBrazier = (b, isLit) => onBrazier(world, b, isLit);
  world.stats.lampsTotal = 3; world.stats.lamps = 0;       // the HUD counter shows braziers burning
  p.control = false;
  if (boss) boss.hold();
  // test hook: tools/shot.mjs can skip straight to the fight with w.arena.skip()
  A.skip = () => { if (A.step !== 'intro') return; if (boss) { boss.x = boss.home.x; boss.y = boss.floatY(); boss.setState('poised'); } startFight(world, A); };
}

function startFight(world, A) {
  A.step = 'fight'; A.ft = 0;
  world.player.control = true;
  if (A.boss) A.boss.startFight();
  world.audio.playMusic('boss');
  if (!world.run.bossSeen) A.hintT = HINT_TIME;
  world.run.bossSeen = true;
}

function onBrazier(world, b, isLit) {
  const A = world.arena;
  if (!A) return;
  world.stats.lamps = litCount(world);
  const boss = A.boss;
  if (isLit && boss && !boss.dying && A.step === 'fight') {
    // the light tears at his shroud
    A.everLit = true;
    world.fx.burst(boss.x, boss.cy, 18, { kind: 'smoke', color: '14,8,28', speed: [80, 300], life: [0.5, 1.0], size: [16, 30], alpha: 0.6, drag: 1.4 });
    boss.flash = Math.max(boss.flash, 0.1);
    world.sfx('gloamling_growl2', boss.x, { vol: 0.45, rate: 0.5 });
  }
}

function update(world, dt) {
  const A = world.arena;
  if (!A) return;
  A.t += dt;
  const p = world.player;
  // the hero cannot leave the top of the screen (a pogo off him at the top of the arena would)
  if (p.y - p.h < CEILING) { p.y = CEILING + p.h; if (p.vy < 0) p.vy = 0; }
  // the great bell swings after a toll and settles
  if (A.bell) { A.swing *= Math.exp(-0.5 * dt); A.bell.swing = A.swing; A.bell.swingRate = 2.1; }
  if (A.step === 'intro') intro(world, A);
  else if (A.step === 'fight') fight(world, A, dt);
  else if (A.step === 'end') ending(world, A, dt);
}

function intro(world, A) {
  const p = world.player, boss = A.boss, t = A.t;
  const S = A.quick ? QUICK : INTRO;
  if (t < S.walk) { p.vx = S.walkSpeed; p.facing = 1; }
  if (t >= S.toll && once(A, 'toll')) toll(world, A, 1);
  if (t >= S.descend && once(A, 'descend') && boss) boss.descend(S.descendTime);
  if (S.roar >= 0 && t >= S.roar && once(A, 'roar') && boss) {
    boss.introRoar();
    if (world.game && world.game.hud) world.game.hud.showCard('The Snuffer', 'WARDEN OF THE LONG NIGHT', 2.9);   // first visit only (QUICK has no roar)
  }
  if (t >= S.fight && once(A, 'fight')) startFight(world, A);
}

function fight(world, A, dt) {
  const boss = A.boss;
  A.ft += dt;
  const lit = Math.min(3, litCount(world));
  world.stats.lamps = lit;
  if (lit > 0) A.everLit = true;
  // the light follows the braziers, and drains while he inhales
  let amb = AMBIENT[lit];
  if (boss && boss.inhaleK > 0) amb = mix(amb, AMBIENT[0], boss.inhaleK * INHALE_DIM);
  world.light.setAmbient(amb);
  if (A.hintT > 0) { A.hintT -= dt; world.showHint(HINT); }
  else if (!A.everLit && A.ft > 14 && once(A, 'rehint')) A.hintT = 3.5;
  if (boss && boss.dying) {
    A.step = 'end'; A.hintT = 0;
    world.audio.stopMusic(1.4);                       // silence, then the bell
  }
}

function ending(world, A, dt) {
  const boss = A.boss, p = world.player;
  const t = boss ? boss.deathT : 99;
  if (t >= END.toll && once(A, 'toll2')) toll(world, A, 1.5);
  if (t >= END.dawn && once(A, 'dawn')) {
    // the storm breaks: warm dawn light, a white flash, the rain thins out
    world.light.setAmbient(DAWN);
    world.flash('255,250,235', 0.85, 1.1);
    if (world.backdrop) world.backdrop.nextBolt = 1e9;
  }
  if (A.events.dawn) {
    A.dawn = Math.min(1, A.dawn + dt * 0.8);
    const drops = world.backdrop && world.backdrop.drops;
    if (drops && drops.length) drops.length = Math.floor(drops.length * Math.exp(-dt * 2.2));
    // the Lamplighter stands in the light
    A.vt += dt;
    if (p.onGround && Math.abs(p.vx) < 20 && !p.atk && !p.dead) { p.anim.name = 'victory'; p.anim.t = A.vt; }
  }
  if (t >= END.done && once(A, 'done')) {
    world.stats.lamps = 0; world.stats.lampsTotal = 0;   // braziers are not street lamps: keep them out of the run's tally
    world.completeStage();
  }
}

function lights(world, L) {
  const A = world.arena;
  if (!A) return;
  const cam = world.cam;
  // the eclipse's cold corona
  L.add(cam.x + 800, cam.y + 228, 480, '110,140,200', 0.2);
  // lightning lights the whole arena for an instant
  const f = world.backdrop ? world.backdrop.flashT : 0;
  if (f > 0) {
    const k = f / 0.5, a = k > 0.8 ? 1 : k > 0.6 ? 0.25 : k > 0.5 ? 0.8 : k * 1.2;
    L.add(cam.x + 640, cam.y + 260, 1500, '185,210,255', 0.5 * a);
  }
  // dawn
  if (A.dawn > 0) L.add(cam.x + 640, cam.y + 120, 1600, '255,215,170', A.dawn);
}

// card: false: the boss's own title card (shown with his roar) replaces the stage card
export default { id: 'crown', name: 'The Bell Crown', subtitle: 'FINALE', theme: 'crown', relic: null, music: null, card: false, rows, objects, setup, update, lights };
