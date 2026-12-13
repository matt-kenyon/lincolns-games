// The Snuffer: the final boss of Emberwick (map marker 'B'; his arena and its staging live in levels/crown.js).
//
// A towering figure in funeral black who floats over the floor and fights with a giant bell-snuffer on a pole.
// THE CORE IDEA IS LIGHT. The arena has three braziers. The more of them burn, the more damage he takes (LIGHT_MUL)
// and the thinner the smoke shroud around him. His answer is the SNUFF: a long inhale that pulls the light out of
// every brazier. A shot that lands during the inhale flashbreaks him, and the braziers keep burning.
//
// Attacks. Each one: move into place, a wind-up pose with telegraphing = true, the strike, then a recovery in which he
// is low and open.
//   slam    raise_0 overhead, then slam_0: the bell hits the floor in front of him (2 damage) and throws two shockwaves
//   sweep   sweep_0 drawn back, then sweep_1: a low sweep across the floor (jump it or dash through it)
//   hands   cast: shadow hands erupt under the hero, each after a 0.6 s warning puddle on the floor (or on the scaffold
//           the hero stands on)
//   orbs    cast: a fan of slow orbs (the blade cuts them down for embers)
//   moths   cast (phase 2+): duskwings come down from the top of the screen
//   snuff   inhale_0 for 1.2 s, then every brazier goes out (only with 2+ braziers lit, 12 s apart)
//   bomb    (phase 3) he rises, glides across the top of the arena and hands erupt in a row under him
// Phases at 66% and 33% health: a roar, the braziers flare, then he snuffs them (that inhale can be broken too).
// After a flashbreak stun he is WARY for a while: his wind-ups cannot be broken then, except the inhale.
//
// Staging API used by the arena script: hold(), descend(seconds), introRoar(), startFight(); fields dying, deathT,
// inhaleK (0..1 while he inhales). Without an arena script (the test room) he starts the fight by himself.
// Test helpers: debugAttack('slam' | 'sweep' | 'hands' | 'orbs' | 'moths' | 'snuff' | 'bomb').
import { Enemy, registerEnemy } from '../entity.js';
import { Anim, drawFrame, glow } from '../../engine/gfx.js';
import { approach, chance, clamp, overlap, rand, TAU } from '../../engine/util.js';
import { Projectile, Orb, Shock } from '../projectiles.js';
import { EmberMote } from '../objects.js';
import { FLASHBREAK, TILE } from '../config.js';

// ---- tuning ---------------------------------------------------------------------------------------------------------
// Health. The brief suggested 300, but a flashbreak stun is worth about 100 damage (double blade damage, kindle up to
// +60%, the Bellfounder's wave, three braziers burning) and a scripted near-perfect hero killed 300 in 24 s. A
// human-paced bot (0.26 s reactions, tries some flashbreaks) deals about 8 per second, so 1200 makes a clean good run
// about 2.5 minutes (roughly 50 s per phase) and a run with a death or two longer.
const HP = 1200;
const LIGHT_MUL = [0.4, 0.65, 0.85, 1];      // damage he takes with 0, 1, 2, 3 braziers burning
const SHROUD = [1, 0.62, 0.32, 0.1];         // density of his smoke shroud by braziers burning
const HOVER = 10;                            // his hem floats this far above the floor when he is low
const FLOAT = 96;                            // extra height while he drifts between attacks: out of reach of the first
                                             // ground slashes (air, up and heavy slashes and shots still reach him);
                                             // he comes down low in every recovery
const BOB = 7;                               // idle bob (px)
const DRIFT_LIFT = 260;                      // px/s he rises off the floor after a recovery
const EDGE = 150;                            // closest his centre comes to the arena walls
const STUN_TIME = 2.4;                       // flashbreak stun (base FLASHBREAK.stun is scaled to this)
const WARY_TIME = 7;                         // after a stun: wind-ups cannot be broken (except the inhale)
const GAPS = { 1: [1.1, 1.6], 2: [0.85, 1.05], 3: [0.62, 0.85] };   // seconds of drifting between attacks
const WIND_MUL = { 1: 1, 2: 0.95, 3: 0.82 }; // phase 3 winds up faster...
const MIN_WIND = 0.4;                        // ...but never quicker than this
const HURT_PAUSE = 0.5;                      // extra breathing room after the hero takes a hit
const FIRST_GAP = 2.0;                       // calm at the start of the fight: time to read the hint and light a brazier

// Movement speeds (px/s) for gliding into place.
const SPEED = { drift: 170, backOff: 90, slamMove: 560, slamTrack: 240, sweepMove: 480, sweepTrack: 360, settle: 300, cast: 80,
  recover: 120, inhale: 160, roar: 200, bombRise: 700, stunSink: 900, hover: 60 };

const SLAM = { rise: 104, reach: 140, wind: 0.7, track: 0.55, active: 0.1, stuck: 0.9, stuck3: 0.62, dmg: 2,
  box: [55, 225, -96, 0], shock: { speed: 470, life: 1.05, w: 56, h: 44 } };
const SWEEP = { dist: 130, wind: 0.6, active: 0.14, rec: 0.6, dmg: 1, box: [-150, 172, -62, 0] };
const HANDS = { wind: 0.6, n1: 3, n2: 5, every: 0.36, lead: 0.15, maxLead: 60, rec: 0.5, warn: 0.6, up: 0.3, sink: 0.3 };
const ORBS = { wind: 0.6, rec: 0.55, n1: 3, n2: 5, spread1: 0.26, spread2: 0.21, speed: 255, homing2: 0.55 };
const MOTHS = { wind: 0.65, rec: 0.6, n: 3, max: 4, roost: 250, enter: -30 };   // roost: height above the floor
const SNUFF = { inhale: 1.2, rec: 0.85, every: 12, minLit: 2, forceAfter: 9 };
const BOMB = { rise: 0.75, top: 312, speed: 520, hands: 4, rec: 0.95 };
const ROAR = { time: 1.15 };

// Hurt box per frame [x0, x1, y0, y1] relative to his feet point, x measured in his facing direction (like ATTACKS in
// config.js), plus the points effects attach to: mask (the cyan slit), bell (the snuffer's mouth), hand (casting hand).
const IDLE = { body: [-58, 58, -262, -30], mask: [8, -256], bell: [80, -218] };
const POSE = {
  idle_0: IDLE, idle_1: IDLE, idle_2: IDLE, idle_3: IDLE,
  raise_0: { body: [-72, 44, -255, -28], mask: [-12, -243], bell: [44, -304] },
  slam_0: { body: [-50, 95, -205, -22], mask: [58, -179], bell: [140, -12] },
  sweep_0: { body: [-62, 70, -192, -18], mask: [11, -171], bell: [-112, -22] },
  sweep_1: { body: [-95, 66, -152, -16], mask: [42, -132], bell: [126, -20] },
  cast_0: { body: [-55, 55, -272, -30], mask: [16, -263], bell: [-56, -212], hand: [62, -306] },
  cast_1: { body: [-62, 58, -250, -30], mask: [32, -234], bell: [-52, -216], hand: [114, -212] },
  inhale_0: { body: [-60, 60, -268, -30], mask: [-7, -258], bell: [109, -212] },
  hurt_0: { body: [-62, 56, -246, -30], mask: [-13, -224], bell: [78, -194] },
  stun_0: { body: [-72, 58, -242, -12], mask: [2, -220], bell: [77, -202] },
  stun_1: { body: [-72, 58, -236, -12], mask: [2, -214], bell: [81, -196] },
  death_0: { body: [-60, 60, -250, -20], mask: [28, -223], bell: [93, -202] },
  death_1: { body: [-60, 60, -250, -20], mask: [53, -216], bell: [103, -112] },
  death_2: { body: [-60, 60, -110, -10], mask: [31, -84], bell: [63, -26] },
};

const ANIMS = {
  idle: ['idle', 4, 5, true],
  raise: { frames: ['raise_0'], fps: 1 },
  slam: { frames: ['slam_0'], fps: 1 },
  sweepWind: { frames: ['sweep_0'], fps: 1 },
  sweep: { frames: ['sweep_1'], fps: 1 },
  castWind: { frames: ['cast_0'], fps: 1 },
  cast: { frames: ['cast_1'], fps: 1 },
  inhale: { frames: ['inhale_0'], fps: 1 },
  hurt: { frames: ['hurt_0'], fps: 1 },
  stun: { frames: ['stun_0', 'stun_1'], fps: 2.6 },
  death0: { frames: ['death_0'], fps: 1 },
  death1: { frames: ['death_1'], fps: 1 },
  death2: { frames: ['death_2'], fps: 1 },
};

// States in which touching his body hurts. While he swings, only the weapon hurts; in a recovery or a stun, nothing does
// (punishing him must never cost a flame). Nor do the moves that bring him down onto a hero who stands still: the inhale
// (he sinks to the floor to draw breath, straight down onto a hero under him) and the glide into place for a sweep (a
// wall can stop him right beside the hero; the sweep itself is what hurts). A drift is harmless until he has risen off
// the floor again: see contactOn.
const CONTACT = new Set(['drift', 'slamWind', 'sweepWind', 'castWind', 'cast', 'bombRise', 'bombGlide']);
// States that are wind-ups (drawn with the cold glow so they read even in the dark).
const WINDUPS = new Set(['slamWind', 'sweepWind', 'castWind', 'inhale', 'bombRise']);

// --------------------------------------------------------------------------------------------------------------------
// Shadow hand: a dark puddle with a cyan rim (the warning), then a hand erupts from the floor, strikes and sinks.
// Hostile, not slashable. Added with world.addProjectile.
export class ShadowHand extends Projectile {
  constructor(world, x, floorY, opts = {}) {
    super(world, x, floorY);
    this.anchorY = 1;
    this.w = 70; this.h = 150;
    this.warn = opts.warn || HANDS.warn; this.up = opts.up || HANDS.up; this.sink = opts.sink || HANDS.sink;
    this.dmg = 1;
    this.t = 0;
    this.flip = Math.random() < 0.5;
    this.erupted = false;
    this.life = this.warn + this.up + this.sink + 0.25;
  }
  // height of the hand above the floor right now (it shoots up, holds, then sinks)
  get reach() {
    const u = this.t - this.warn;
    if (u < 0) return 0;
    if (u < 0.05) return 50;
    if (u < this.up) return 50 + 100 * Math.min(1, (u - 0.05) / 0.06);
    return Math.max(0, 120 * (1 - (u - this.up) / this.sink));
  }
  get striking() { const u = this.t - this.warn; return u >= 0 && u < this.up; }
  get box() {
    const r = this.striking ? this.reach : 12;
    return { x: this.x - this.w / 2, y: this.y - r, w: this.w, h: r };
  }
  update(dt) {
    this.age += dt; this.t += dt;
    const w = this.world;
    if (this.t < this.warn) {
      // the warning: the floor darkens and wisps of cold smoke curl up
      if (Math.random() < dt * 14) w.fx.add({ kind: 'smoke', x: this.x + rand(-30, 30), y: this.y - 4, vx: rand(-10, 10), vy: rand(-50, -20), life: rand(0.4, 0.7), size: rand(8, 14), size2: 4, color: '20,12,40', alpha: 0.5 });
      if (Math.random() < dt * 10) w.fx.add({ kind: 'dot', x: this.x + rand(-34, 34), y: this.y - 2, vx: 0, vy: rand(-60, -20), life: 0.4, size: 2, size2: 0, color: '130,235,255', glow: true });
    } else if (!this.erupted) {
      this.erupted = true;
      w.sfx('stone_slam', this.x, { vol: 0.45, rate: 1.5 });
      w.sfx('gloamling_growl2', this.x, { vol: 0.35, rate: 0.6 });
      w.shake(3, 0.12);
      w.fx.burst(this.x, this.y - 6, 9, { kind: 'frame', atlas: 'common', frames: ['debris_1', 'debris_2'], speed: [140, 380], life: [0.4, 0.8], size: [0.5, 0.9], size2: 1, grav: 1500, spin: 12, angle: -Math.PI / 2, spread: 1.6 });
      w.fx.burst(this.x, this.y - 10, 10, { kind: 'smoke', color: '18,10,36', speed: [40, 160], life: [0.4, 0.8], size: [14, 26], alpha: 0.7, angle: -Math.PI / 2, spread: 1.8, grav: -60 });
      w.fx.burst(this.x, this.y - 30, 8, { kind: 'spark', color: '140,235,255', speed: [120, 340], life: [0.15, 0.35], size: [2, 3], glow: true, angle: -Math.PI / 2, spread: 1.4 });
    }
    if (this.striking && this.t - this.warn >= 0.05) w.strikePlayer(this.box, this.dmg, this.x);
    if (this.t >= this.life) this.remove = true;
  }
  draw(ctx) {
    const t = this.t, end = this.warn + this.up + this.sink;
    const k = clamp(t / this.warn, 0, 1);
    const fade = t > end ? Math.max(0, 1 - (t - end) / 0.25) : 1;
    // the puddle
    ctx.save();
    ctx.globalAlpha = 0.85 * Math.min(1, t / 0.12) * fade;
    ctx.fillStyle = '#05030c';
    ctx.beginPath(); ctx.ellipse(this.x, this.y - 1, 22 + 26 * k, 5 + 4 * k, 0, 0, TAU); ctx.fill();
    ctx.restore();
    // the hand, clipped at the floor so it rises out of it and sinks back in
    const r = this.reach;
    if (t >= this.warn && r > 1) {
      const u = t - this.warn;
      const frame = u < 0.05 ? 'hand_0' : u < this.up ? 'hand_1' : 'hand_2';
      const full = frame === 'hand_0' ? 52 : frame === 'hand_1' ? 150 : 120;
      ctx.save();
      ctx.beginPath(); ctx.rect(this.x - 120, this.y - 400, 240, 402); ctx.clip();
      drawFrame(ctx, 'boss', frame, this.x, this.y + Math.max(0, full - r), { flip: this.flip });
      ctx.restore();
    }
  }
  drawGlow(ctx) {
    const t = this.t, end = this.warn + this.up + this.sink;
    if (t > end + 0.25) return;
    const k = clamp(t / this.warn, 0, 1);
    const pulse = t < this.warn ? 0.5 + 0.5 * Math.sin(t * (12 + 26 * k)) : 1;
    const a = t < this.warn ? (0.35 + 0.55 * k) * (0.6 + 0.4 * pulse) : Math.max(0, 1 - (t - this.warn) / (this.up + this.sink));
    // cyan rim around the puddle: the warning that reads in the dark
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, a);
    ctx.strokeStyle = 'rgb(120,230,255)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(this.x, this.y - 1, 22 + 26 * k, 5 + 4 * k, 0, 0, TAU); ctx.stroke();
    ctx.restore();
    glow(ctx, this.x, this.y - 4, 40 + 30 * k, '110,220,255', 0.35 * a);
    if (this.striking) glow(ctx, this.x, this.y - 40, 46, '120,230,255', 0.35);
  }
  lights(L) {
    const k = clamp(this.t / this.warn, 0, 1);
    if (this.t < this.warn + this.up) L.add(this.x, this.y - 30, 130, '120,220,255', 0.25 + 0.4 * k);
  }
}

// --------------------------------------------------------------------------------------------------------------------
export class Snuffer extends Enemy {
  constructor(world, x, y, opts = {}) {
    super(world, x, y);
    this.isSnuffer = true;
    this.floorY = y;                             // the B marker stands on the arena floor
    this.anchorY = 1; this.gravity = 0; this.collides = false;
    this.w = 120; this.h = 230;
    this.hp = this.maxHp = HP;
    this.contact = 1; this.weight = Infinity;
    this.embers = 0; this.healChance = 0;
    this.hitstunTime = 0;                        // hits never interrupt him
    this.breakMul = STUN_TIME / FLASHBREAK.stun;
    this.sleepRange = 1e9; this.aggro = true;
    this.title = 'THE SNUFFER'; this.showBar = false;
    this.anim = new Anim('boss', ANIMS); this.anim.play('idle');
    this.facing = -1;
    this.phase = 1; this.pendingPhase = 0;
    this.fighting = false;
    this.clock = 0;                              // fight time
    this.gap = 1.4;                              // seconds of drifting before the next attack
    this.lastSnuff = 0;
    this.hist = [];                              // recent attacks, newest first
    this.wary = 0; this.flinch = 0;
    this.inhaleK = 0;
    this.dying = false; this.deathT = 0; this.deathEv = 0;
    this.trail = [];                             // queued bombing-run hands
    this.fxBoxes = [];                           // attack boxes shown in debug view
    this.swoosh = 0;                             // sweep smear timer
    // the arena: free floor between the walls at his height
    const m = world.map, T = 48;
    const ty = Math.floor((y - 100) / T);
    let l = Math.floor(x / T), r = l;
    while (l > 0 && !m.solid(l - 1, ty)) l--;
    while (r < m.w - 1 && !m.solid(r + 1, ty)) r++;
    this.arenaL = l * T; this.arenaR = (r + 1) * T;
    world.boss = this;
    this.hold();
  }

  // ------------------------------------------------------------------ staging API (levels/crown.js)
  hold() { this.setState('wait'); this.x = this.home.x; this.y = -80; this.vx = this.vy = 0; this.invuln = 1e9; }
  descend(sec = 1.2) {
    this.setState('descend'); this.descT = Math.max(0.2, sec); this.descFrom = Math.min(this.y, -80);
    this.x = this.home.x; this.y = this.descFrom; this.facePlayerSafe();
    this.world.sfx('gargoyle_dive', this.x, { vol: 0.5, rate: 0.6 });
  }
  introRoar() {
    this.setState('introRoar'); this.anim.play('raise', true);
    const w = this.world;
    w.sfx('boss_roar1', this.x, { vol: 1 });
    w.shake(6, 0.6);
    w.flash('150,220,255', 0.18, 0.4);
    w.lightPulse(this.x, this.y - 240, 520, '150,225,255', 0.9, 0.6);
    w.fx.burst(this.x, this.y - 120, 26, { kind: 'smoke', color: '16,10,30', speed: [80, 320], life: [0.6, 1.2], size: [20, 40], alpha: 0.6, drag: 1.5 });
  }
  startFight() {
    this.fighting = true; this.showBar = true; this.invuln = 0;
    this.clock = 0; this.lastSnuff = 0; this.gap = FIRST_GAP;
    if (this.state !== 'drift') this.setState('drift');
  }

  // Test helper: start an attack right now (the fight must have started).
  debugAttack(kind) {
    if (!this.fighting) { this.y = this.floatY(); this.startFight(); }
    this.stun = 0; this.wary = 0;
    if (kind === 'snuff') { this.startInhale(); return; }
    this.beginAttack(kind);
  }

  // ------------------------------------------------------------------ helpers
  get lowY() { return this.floorY - HOVER; }
  floatY() { return this.floorY - HOVER - FLOAT + Math.sin(this.age * 1.7) * BOB; }
  get minX() { return this.arenaL + EDGE; }
  get maxX() { return this.arenaR - EDGE; }
  pose() { return POSE[this.anim.frame] || IDLE; }
  // a pose point in world space
  pt(name) {
    const q = this.pose()[name] || IDLE[name] || [0, -150];
    return { x: this.x + q[0] * this.facing, y: this.y + q[1] };
  }
  // a [x0, x1, y0, y1] box relative to his feet point, x in his facing direction, to world space
  rel(b) {
    const x0 = this.facing > 0 ? this.x + b[0] : this.x - b[1];
    return { x: x0, y: this.y + b[2], w: b[1] - b[0], h: b[3] - b[2] };
  }
  get box() { return this.rel(this.pose().body); }
  get cy() { const b = this.pose().body; return this.y + (b[2] + b[3]) / 2; }
  get top() { return this.y + this.pose().body[2]; }
  // touching him hurts only inside a slightly smaller box (the wispy hem and cloak edges are harmless)
  contactBox() { const b = this.pose().body; return this.rel([b[0] + 16, b[1] - 16, b[2] + 10, b[3] - 40]); }

  braziers() { return this.world.objects.filter((o) => o.isBrazier); }
  lit() { let n = 0; for (const o of this.world.objects) if (o.isBrazier && o.lit) n++; return Math.min(3, n); }
  mothsAlive() { let n = 0; for (const e of this.world.enemies) if (e !== this && !e.dead && e.constructor.typeName === 'moth') n++; return n; }
  facePlayerSafe() { const p = this.world.player; if (p) this.facing = p.x >= this.x ? 1 : -1; }
  windTime(base) { return Math.max(MIN_WIND, base * WIND_MUL[this.phase]); }

  // Glide toward (tx, ty) with a speed limit and an easy stop, so he floats rather than slides.
  moveTo(tx, ty, speed, dt, accel = 2200) {
    const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy);
    const want = Math.min(speed, d * 5);
    const vx = d > 0.5 ? (dx / d) * want : 0, vy = d > 0.5 ? (dy / d) * want : 0;
    this.vx = approach(this.vx, vx, accel * dt);
    this.vy = approach(this.vy, vy, accel * dt);
  }
  stop(dt, accel = 2400) { this.vx = approach(this.vx, 0, accel * dt); this.vy = approach(this.vy, 0, accel * dt); }

  // A wind-up: the pose, the cold flash (telegraphing) unless he is wary, and a sound cue.
  windup(state, anim, sfx, opts = {}) {
    this.setState(state);
    this.anim.play(anim, true);
    this.telegraphing = opts.always || this.wary <= 0;
    if (sfx) this.world.sfx(sfx[0], this.x, { vol: sfx[1], rate: sfx[2] || 1 });
  }

  // Back to drifting, with a gap before the next attack.
  enterDrift(extra = 0) {
    this.telegraphing = false;
    this.setState('drift');
    const g = GAPS[this.phase];
    this.gap = rand(g[0], g[1]) + extra;
  }

  // ------------------------------------------------------------------ damage
  takeHit(hit) {
    // a shot still in flight when the hero falls must not kill him: the stage reloads all the same, so his death
    // sequence would start under the game-over screen (and stop its music) only to be thrown away
    if (this.dying || this.invuln > 0 || !this.fighting || this.world.player.dead) return 'ignore';
    const lit = this.lit();
    const res = super.takeHit({ ...hit, dmg: hit.dmg * LIGHT_MUL[lit] });
    if (res === 'hit' && !this.dying) {
      const w = this.world;
      // the shroud soaks the blow: dark smoke bursts off him (less of it the more light there is)
      if (lit < 3) {
        const b = this.box;
        w.fx.burst(clamp(w.player.x, b.x, b.x + b.w), this.cy + rand(-40, 30), Math.round(8 * SHROUD[lit]) + 2, { kind: 'smoke', color: '14,8,28', speed: [40, 170], life: [0.4, 0.8], size: [12, 26], alpha: 0.65, grav: -40 });
      }
      if (hit.heavy || hit.type === 'charged') this.flinch = 0.24;
      this.checkPhase();
    }
    return res;
  }

  // Nor may such a shot flashbreak him (its bell and slow motion would play under the game-over screen, and a broken
  // inhale retires the 'Shoot him while he draws breath' hint for the rest of the run).
  tryFlashbreak() { return !this.world.player.dead && super.tryFlashbreak(); }

  checkPhase() {
    const k = this.hp / this.maxHp;
    if (this.phase < 3 && k <= 0.33) this.pendingPhase = 3;
    else if (this.phase < 2 && k <= 0.66 && !this.pendingPhase) this.pendingPhase = 2;
  }

  // A shot landed during a wind-up (Enemy.tryFlashbreak set this.stun). The inhale is the big one.
  onBreak() {
    const w = this.world;
    const wasInhale = this.state === 'inhale';
    this.trail.length = 0;
    this.inhaleK = 0;
    this.setState('stunned');
    this.anim.play('stun', true);
    this.vx *= 0.2; this.vy *= 0.2;
    if (wasInhale) {
      // the light he was drawing in bursts back out of him into the braziers
      w.run.snuffBroken = true;
      const m = this.pt('mask');
      for (const b of this.braziers()) {
        if (!b.lit) continue;
        b.pulse = 1.4;
        const bx = b.x, by = b.y - 100;
        for (let i = 0; i < 14; i++) {
          const life = rand(0.35, 0.6), sx = m.x + rand(-20, 20), sy = m.y + rand(-20, 20);
          w.fx.add({ kind: 'dot', x: sx, y: sy, vx: (bx - sx) / life + rand(-40, 40), vy: (by - sy) / life + rand(-40, 40), life, size: rand(2, 4), size2: 1, color: '255,210,140', glow: true });
        }
      }
      w.fx.burst(m.x, m.y, 30, { kind: 'spark', color: '255,225,170', speed: [200, 700], life: [0.25, 0.6], size: [2, 4], glow: true });
      w.lightPulse(m.x, m.y, 760, '255,215,160', 1, 0.7);
      w.sfx('lamp_light', this.x, { vol: 0.9, rate: 0.8 });
      w.sfx('big_bell', this.x, { vol: 0.45, rate: 1.4 });
      w.slowmo(0.35, 0.55);
    }
  }

  recover() {
    this.wary = WARY_TIME;
    this.enterDrift(0.2);
  }

  die(hit) {
    if (this.dying) return;
    const w = this.world;
    this.dying = true; this.hp = 0; this.deathT = 0; this.deathEv = 0; this.deathY = this.y;
    this.setState('dying');
    this.telegraphing = false; this.stun = 0; this.contact = 0; this.invuln = 1e9; this.inhaleK = 0;
    this.trail.length = 0;
    w.stats.kills++;
    w.player.god = true;                         // nothing can hurt the hero any more
    // every hostile thing in the arena burns away with him
    for (const q of w.projectiles) {
      if (q.friendly) continue;
      if (q.pop) q.pop(false); else q.remove = true;
      w.fx.burst(q.x, q.y - 10, 6, { kind: 'smoke', color: '20,12,40', speed: [20, 90], life: [0.3, 0.6], size: [10, 18], alpha: 0.6 });
    }
    for (const e of w.enemies) {
      if (e === this || e.dead) continue;
      if (e.takeHit) e.takeHit({ dmg: 999, dir: Math.sign(e.x - this.x) || 1, kx: 0, ky: 0, type: 'blast' });
      if (!e.dead) { e.dead = true; e.remove = true; w.fx.burst(e.x, e.cy, 12, { kind: 'smoke', color: '28,18,52', speed: [30, 160], life: [0.4, 0.9], size: [10, 22], alpha: 0.7 }); }
    }
    w.hitstop(0.22);
    w.slowmo(0.35, 2.3);
    w.shake(8, 0.5);
    w.sfx('boss_die', this.x, { vol: 1 });
    w.flash('255,240,210', 0.45, 0.35);
    this.lightBurst(1);
  }

  // A spray of warm light from his chest (the stolen lamplight escaping him).
  lightBurst(k) {
    const w = this.world, c = { x: this.x, y: this.cy };
    w.fx.burst(c.x, c.y, Math.round(26 * k), { kind: 'spark', color: '255,220,150', speed: [200, 760], life: [0.3, 0.8], size: [2, 4], glow: true, grav: 200 });
    w.fx.burst(c.x, c.y, Math.round(20 * k), { kind: 'dot', color: '255,190,110', speed: [60, 380], life: [0.6, 1.4], size: [2, 5], glow: true, grav: -60, drag: 1.2 });
    w.fx.sprite({ atlas: 'fx', frames: ['hit_0', 'hit_1', 'hit_2', 'hit_3'], fps: 14, x: c.x, y: c.y, add: true, scale: 1.6 + k });
    w.lightPulse(c.x, c.y, 500 + 400 * k, '255,215,160', 1, 0.5);
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    this.age += dt; this.st += dt;
    if (this.flash > 0) this.flash -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.flinch > 0) this.flinch -= dt;
    if (this.swoosh > 0) this.swoosh -= dt;
    for (const b of this.fxBoxes) b.t -= dt;
    this.fxBoxes = this.fxBoxes.filter((b) => b.t > 0);
    if (this.dying) { this.updateDeath(dt); return; }
    if (this.fighting) this.clock += dt;
    if (this.wary > 0) this.wary -= dt;

    if (this.stun > 0) {
      // slumped on his pole: he sinks to the floor, harmless and open
      this.stun -= dt;
      this.telegraphing = false;
      this.inhaleK = 0;
      this.moveTo(this.x, this.floorY, SPEED.stunSink, dt, 4000);
      this.anim.play('stun');
      if (this.stun <= 0) this.recover();
    } else {
      this.think(dt);
    }
    this.x += this.vx * dt; this.y += this.vy * dt;
    if (this.fighting) this.x = clamp(this.x, this.minX, this.maxX);
    if (this.y > this.floorY) { this.y = this.floorY; if (this.vy > 0) this.vy = 0; }
    this.anim.update(dt);
    this.emitShroud(dt);
    this.contactDamage();
  }

  // Touching his body hurts in CONTACT states. A drift starts low, where his recovery left him, and stays harmless until
  // he has lifted off the floor (about a third of a second): a punish combo next to him must not be hurt the instant the
  // recovery ends while nothing about him has changed yet.
  contactOn() {
    if (this.contact <= 0 || this.stun > 0 || !CONTACT.has(this.state)) return false;
    return !(this.state === 'drift' && this.y > this.floatY() + 30);
  }

  // When contact switches on while the hero is already inside him, it stays harmless until the hero steps out: no free
  // hits.
  contactDamage() {
    const p = this.world.player;
    const on = this.contactOn();
    const box = this.contactBox();
    const inside = overlap(box, p.box);
    if (on && !this.contactWasOn && inside) this.contactGrace = true;
    if (!inside) this.contactGrace = false;
    this.contactWasOn = on;
    if (on && !this.contactGrace) this.strike(box, 1);
  }

  // Dark smoke wreathing him; thinner the more braziers burn.
  emitShroud(dt) {
    if (this.state === 'wait') return;
    const w = this.world, dens = SHROUD[this.lit()];
    const b = this.box;
    if (Math.random() < dt * 70 * dens) {
      w.fx.add({ kind: 'smoke', x: rand(b.x - 10, b.x + b.w + 10), y: rand(b.y + 10, b.y + b.h + 30), vx: rand(-30, 30), vy: rand(-70, -20), life: rand(0.7, 1.4), size: rand(20, 36), size2: rand(36, 60), color: '10,7,22', alpha: 0.45 });
    }
    // his hem always trails a little smoke
    if (Math.random() < dt * 16) w.fx.add({ kind: 'smoke', x: this.x + rand(-40, 40), y: this.y - rand(0, 30), vx: rand(-20, 20) - this.vx * 0.2, vy: rand(-40, -10), life: rand(0.5, 1.0), size: rand(12, 22), size2: 30, color: '16,10,32', alpha: 0.5 });
  }

  think(dt) {
    const w = this.world, p = w.player;
    const st = this.st;
    switch (this.state) {
      // ---- staging
      case 'wait':
        this.vx = this.vy = 0;
        if (!w.arena && st > 0.3) this.descend(0.9);       // no arena script (test room): come down by himself
        break;
      case 'descend': {
        const k = Math.min(1, st / this.descT);
        const e = 1 - Math.pow(1 - k, 3);
        const to = this.floorY - HOVER - FLOAT;
        this.vx = this.vy = 0;
        this.y = this.descFrom + (to - this.descFrom) * e;
        this.anim.play('idle');
        if (Math.random() < dt * 40) w.fx.add({ kind: 'smoke', x: this.x + rand(-60, 60), y: this.y - rand(0, 200), vx: rand(-30, 30), vy: rand(-90, -30), life: rand(0.6, 1.2), size: rand(18, 34), size2: 50, color: '14,9,28', alpha: 0.55 });
        if (k >= 1) {
          this.setState('poised');
          w.fx.burst(this.x, this.floorY - 6, 16, { kind: 'smoke', color: '16,10,32', speed: [60, 260], life: [0.5, 1.0], size: [14, 30], alpha: 0.6, angle: -Math.PI / 2, spread: 3 });
          w.shake(3, 0.2);
        }
        break;
      }
      case 'poised':
        this.facePlayerSafe();
        this.moveTo(this.x, this.floatY(), SPEED.hover, dt, 600);
        this.anim.play('idle');
        if (!w.arena && st > 0.4) this.startFight();
        break;
      case 'introRoar':
        this.moveTo(this.x, this.floatY(), SPEED.hover, dt, 600);
        if (st > 0.9) this.anim.play('idle');
        break;

      // ---- between attacks
      case 'drift': this.thinkDrift(dt); break;

      // ---- slam
      case 'slamMove': {
        const ty = this.lowY - SLAM.rise;
        const tx = clamp(p.x - this.facing * SLAM.reach, this.minX, this.maxX);
        this.moveTo(tx, ty, SPEED.slamMove, dt, 2800);
        this.anim.play('idle');
        if ((Math.abs(this.x - tx) < 26 && Math.abs(this.y - ty) < 22) || st > 1.0) this.windup('slamWind', 'raise', ['slash3', 0.5, 0.5]);
        break;
      }
      case 'slamWind': {
        const T = this.windTime(SLAM.wind);
        const ty = this.lowY - SLAM.rise;
        if (st < T * SLAM.track) this.moveTo(clamp(p.x - this.facing * SLAM.reach, this.minX, this.maxX), ty, SPEED.slamTrack, dt, 1600);
        else this.stop(dt);
        if (st >= T) { this.telegraphing = false; this.setState('slamDrop'); this.anim.play('slam', true); this.vx = 0; }
        break;
      }
      case 'slamDrop':
        this.vx = 0; this.vy = 1900;
        if (this.y >= this.floorY - 1 || st > 0.15) { this.y = this.floorY; this.vy = 0; this.slamImpact(); this.setState('slamStuck'); }
        break;
      case 'slamStuck': {
        this.vx = this.vy = 0; this.y = this.floorY;
        if (st < SLAM.active) this.strikeBox(SLAM.box, SLAM.dmg);
        if (st >= (this.phase >= 3 ? SLAM.stuck3 : SLAM.stuck)) {
          if (this.phase >= 3 && !this.combo) {
            // phase 3: straight into the sweep (its wind-up is still there to read)
            this.combo = true;
            this.facePlayerSafe();
            this.windup('sweepWind', 'sweepWind', ['slash2', 0.5, 0.55]);
          } else this.enterDrift(0.15);
        }
        break;
      }

      // ---- sweep
      case 'sweepMove': {
        const tx = clamp(p.x - this.facing * SWEEP.dist, this.minX, this.maxX);
        this.moveTo(tx, this.floorY, SPEED.sweepMove, dt, 2600);
        this.anim.play('idle');
        if ((Math.abs(this.x - tx) < 26 && this.y > this.floorY - 14) || st > 0.95) this.windup('sweepWind', 'sweepWind', ['slash2', 0.5, 0.55]);
        break;
      }
      case 'sweepWind': {
        const T = this.windTime(SWEEP.wind);
        if (this.combo && st < T * 0.5) this.moveTo(clamp(p.x - this.facing * SWEEP.dist, this.minX, this.maxX), this.floorY, SPEED.sweepTrack, dt, 2400);
        else this.moveTo(this.x, this.floorY, SPEED.settle, dt, 2400);
        if (st >= T) {
          this.telegraphing = false; this.combo = false;
          this.vx = this.vy = 0; this.y = this.floorY;
          this.setState('sweepHit'); this.anim.play('sweep', true);
          this.swoosh = 0.3;
          w.sfx('slash3', this.x, { vol: 0.9, rate: 0.62 });
          w.sfx('stone_slam', this.x, { vol: 0.35, rate: 1.6 });
          w.shake(4, 0.18);
        }
        break;
      }
      case 'sweepHit': {
        this.vx = this.vy = 0; this.y = this.floorY;
        this.strikeBox(SWEEP.box, SWEEP.dmg);
        // the bell scrapes the floor
        const bx = this.x + this.facing * (SWEEP.box[0] + (SWEEP.box[1] - SWEEP.box[0]) * Math.min(1, st / SWEEP.active));
        if (Math.random() < dt * 90) w.fx.add({ kind: 'spark', x: bx, y: this.floorY - 4, vx: this.facing * rand(200, 500), vy: rand(-260, -60), life: rand(0.15, 0.35), size: 2.5, color: '255,210,140', glow: true, grav: 900 });
        if (st >= SWEEP.active) this.setState('sweepRec');
        break;
      }
      case 'sweepRec':
        this.vx = this.vy = 0;
        if (st >= SWEEP.rec) this.enterDrift();
        break;

      // ---- casts: hands, orbs, moths
      case 'castWind': {
        this.moveTo(this.x, this.floatY(), SPEED.cast, dt, 600);
        // cold light gathers in his raised hand
        const hnd = this.pt('hand');
        if (Math.random() < dt * 40) {
          const a = rand(0, TAU), r = rand(30, 60);
          w.fx.add({ kind: 'dot', x: hnd.x + Math.cos(a) * r, y: hnd.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 3, vy: -Math.sin(a) * r * 3, life: 0.3, size: 2.5, size2: 0.5, color: '140,235,255', glow: true });
        }
        if (st >= this.windTime(this.castKind === 'moths' ? MOTHS.wind : this.castKind === 'orbs' ? ORBS.wind : HANDS.wind)) {
          this.telegraphing = false;
          this.setState('cast'); this.anim.play('cast', true);
          this.castN = 0; this.castT = 0;
          w.sfx('wraith_cast', this.x, { vol: 0.9, rate: 0.7 });
          if (this.castKind === 'orbs') this.fireOrbs();
          else if (this.castKind === 'moths') this.summonMoths();
        }
        break;
      }
      case 'cast': {
        this.stop(dt, 1200);
        if (this.castKind === 'hands') {
          const n = this.phase >= 2 ? HANDS.n2 : HANDS.n1;
          this.castT -= dt;
          if (this.castN < n && this.castT <= 0) {
            const lead = clamp(p.vx * HANDS.lead, -HANDS.maxLead, HANDS.maxLead);
            this.spawnHand(p.x + lead, true);
            this.castN++; this.castT = HANDS.every;
          }
          if (this.castN >= n && this.castT <= 0) this.setState('castRec');
        } else if (st >= 0.35) this.setState('castRec');
        break;
      }
      case 'castRec':
        this.moveTo(this.x, this.lowY, SPEED.recover, dt, 900);
        if (st > 0.2) this.anim.play('idle');
        if (st >= (this.castKind === 'moths' ? MOTHS.rec : this.castKind === 'orbs' ? ORBS.rec : HANDS.rec)) this.enterDrift();
        break;

      // ---- the snuff
      case 'inhale': {
        this.telegraphing = true;                   // the inhale can always be broken
        this.moveTo(this.x, this.lowY, SPEED.inhale, dt, 1200);
        this.anim.play('inhale');
        this.inhaleK = Math.min(1, st / SNUFF.inhale);
        this.streamLight(dt);
        if (!w.run.snuffBroken) w.showHint('Shoot him while he draws breath.');
        if (st >= SNUFF.inhale) { this.telegraphing = false; this.inhaleK = 0; this.snuffAll(); this.setState('snuffRec'); this.anim.play('idle', true); }
        break;
      }
      case 'snuffRec':
        this.moveTo(this.x, this.lowY, SPEED.recover, dt, 900);
        if (st < 0.5 && Math.random() < dt * 30) {
          const m = this.pt('mask');
          w.fx.add({ kind: 'smoke', x: m.x, y: m.y + 10, vx: this.facing * rand(60, 200), vy: rand(-40, 40), life: rand(0.6, 1.1), size: rand(10, 18), size2: 40, color: '24,18,40', alpha: 0.55 });
        }
        if (st >= SNUFF.rec) this.enterDrift();
        break;

      // ---- phase change
      case 'roar':
        this.moveTo(this.x, this.lowY, SPEED.roar, dt, 1600);
        if (!this.roarFx && st > 0.12) {
          this.roarFx = true;
          w.sfx(this.phase >= 3 ? 'boss_roar2' : 'boss_roar1', this.x, { vol: 1 });
          w.shake(8, 0.7);
          w.flash('150,220,255', 0.22, 0.5);
          w.lightPulse(this.x, this.cy, 700, '150,225,255', 0.9, 0.7);
          w.fx.burst(this.x, this.cy, 34, { kind: 'smoke', color: '16,10,30', speed: [120, 420], life: [0.6, 1.2], size: [22, 44], alpha: 0.6, drag: 1.6 });
          if (this.phase >= 3) {
            // lightning splits the sky
            w.flash('225,238,255', 0.85, 0.55);
            if (w.backdrop) w.backdrop.flashT = 0.5;
            w.sfx('thunder1', null, { vol: 0.9 });
          }
        }
        if (!this.flared && st > 0.55) {
          this.flared = true;
          // the braziers flare up... and he means to swallow it all
          for (const b of this.braziers()) { b.ignite(); b.pulse = 1.2; }
        }
        if (st >= ROAR.time) this.startInhale();
        break;

      // ---- bombing run (phase 3)
      case 'bombRise':
        this.moveTo(this.x, BOMB.top, SPEED.bombRise, dt, 2200);
        this.anim.play('castWind');
        if (st >= this.windTime(BOMB.rise)) {
          this.telegraphing = false;
          const mid = (this.arenaL + this.arenaR) / 2;
          this.bombTo = this.x < mid ? this.maxX : this.minX;
          const from = this.x, dir = Math.sign(this.bombTo - from) || 1;
          this.bombDir = dir;
          this.trail = [];
          for (let i = 0; i < BOMB.hands; i++) this.trail.push(from + (this.bombTo - from) * (0.14 + 0.26 * i));
          this.setState('bombGlide'); this.anim.play('cast', true);
          w.sfx('gargoyle_dive', this.x, { vol: 0.8, rate: 0.7 });
          w.sfx('wraith_cast', this.x, { vol: 0.8, rate: 0.6 });
        }
        break;
      case 'bombGlide':
        this.moveTo(this.bombTo, BOMB.top, BOMB.speed, dt, 1600);
        while (this.trail.length && (this.trail[0] - this.x) * this.bombDir <= 0) this.spawnHand(this.trail.shift());
        if (Math.random() < dt * 30) w.fx.add({ kind: 'smoke', x: this.x + rand(-50, 50), y: this.y - rand(0, 60), vx: -this.vx * 0.3, vy: rand(-20, 20), life: rand(0.5, 1), size: rand(16, 28), size2: 44, color: '14,9,28', alpha: 0.5 });
        if (Math.abs(this.x - this.bombTo) < 24 || st > 3.5) { for (const x of this.trail) this.spawnHand(x); this.trail.length = 0; this.setState('bombDrop'); this.anim.play('idle'); }
        break;
      case 'bombDrop':
        // he drops like a stone and lands low: open
        this.vx = approach(this.vx, 0, 2000 * dt);
        this.vy = Math.min(this.vy + 3000 * dt, 1500);
        if (this.y >= this.lowY || st > 0.8) {
          this.y = this.lowY; this.vy = 0;
          this.setState('bombRec');
          w.sfx('stone_slam', this.x, { vol: 0.5, rate: 0.9 });
          w.fx.burst(this.x, this.floorY - 6, 14, { kind: 'smoke', color: '16,10,32', speed: [60, 240], life: [0.5, 0.9], size: [14, 28], alpha: 0.6, angle: -Math.PI / 2, spread: 3 });
          w.shake(3, 0.15);
        }
        break;
      case 'bombRec':
        this.moveTo(this.x, this.lowY, SPEED.recover, dt, 800);
        this.anim.play('idle');
        if (st >= BOMB.rec) this.enterDrift();
        break;

      case 'stunned': this.enterDrift(); break;        // (the stun itself is handled in update)
      default: this.enterDrift();
    }
  }

  thinkDrift(dt) {
    const p = this.world.player;
    if (this.pendingPhase) { this.startRoar(); return; }
    this.facePlayerSafe();
    const dx = p.x - this.x, adx = Math.abs(dx);
    let tx = this.x, sp = SPEED.drift;
    if (adx > 460) tx = p.x - Math.sign(dx) * 400;
    else if (adx < 150) { tx = p.x - (Math.sign(dx) || 1) * 210; sp = SPEED.backOff; }
    // drift: he lifts off the floor first (quickly), then wanders
    const fy = this.floatY();
    if (this.y > fy + 30) { this.vy = approach(this.vy, -DRIFT_LIFT, 2400 * dt); this.vx = approach(this.vx, 0, 900 * dt); }
    else this.moveTo(clamp(tx, this.minX, this.maxX), fy, sp, dt, 900);
    this.anim.play(this.flinch > 0 ? 'hurt' : 'idle');
    // count down to the next attack; never start one while the hero is reeling from a hit
    if (p.dead || p.hurtLock > 0) return;
    if (p.iframes > 0.6 && this.gap < HURT_PAUSE) this.gap = HURT_PAUSE;
    this.gap -= dt;
    if (this.gap <= 0) this.beginAttack(this.pickAttack());
  }

  pickAttack() {
    const p = this.world.player;
    const adx = Math.abs(p.x - this.x);
    const high = p.y < this.floorY - 120;            // the hero is up on a scaffold
    const lit = this.lit(), since = this.clock - this.lastSnuff;
    if (lit >= SNUFF.minLit && since >= SNUFF.every && (since >= SNUFF.every + SNUFF.forceAfter || chance(lit >= 3 ? 0.6 : 0.4))) return 'snuff';
    const opts = [
      ['slam', high ? 0.3 : adx < 460 ? 3 : 1.4],
      ['sweep', high ? 0.2 : adx < 340 ? 2.6 : 0.9],
      ['orbs', high ? 3 : adx > 280 ? 2.6 : 1.1],
      ['hands', 2],                                  // (they rise from a scaffold too: see spawnHand)
    ];
    if (this.phase >= 2 && this.mothsAlive() <= MOTHS.max - 2) opts.push(['moths', 1.3]);
    if (this.phase >= 3) opts.push(['bomb', 1.6]);
    for (const o of opts) {
      if (o[0] === this.hist[0]) o[1] *= 0.3;
      if (o[0] === this.hist[0] && o[0] === this.hist[1]) o[1] = 0;
    }
    let total = 0;
    for (const o of opts) total += o[1];
    let r = Math.random() * total;
    for (const o of opts) { r -= o[1]; if (r <= 0) return o[0]; }
    return 'orbs';
  }

  beginAttack(kind) {
    this.hist.unshift(kind); if (this.hist.length > 3) this.hist.length = 3;
    this.facePlayerSafe();
    this.combo = false;
    switch (kind) {
      case 'slam': this.setState('slamMove'); break;
      case 'sweep': this.setState('sweepMove'); break;
      case 'hands': case 'orbs': case 'moths':
        this.castKind = kind;
        this.windup('castWind', 'castWind', ['wraith_cast', 0.45, 1.3]);
        break;
      case 'snuff': this.startInhale(); break;
      case 'bomb': this.windup('bombRise', 'castWind', ['gargoyle_wake', 0.7, 0.8]); break;
      default: this.enterDrift();
    }
  }

  startRoar() {
    this.phase = this.pendingPhase; this.pendingPhase = 0;
    this.setState('roar'); this.anim.play('hurt', true);
    this.telegraphing = false; this.invuln = ROAR.time;
    this.roarFx = false; this.flared = false;
    this.trail.length = 0;
    if (this.phase >= 3 && this.world.backdrop) this.world.backdrop.nextBolt = Math.min(this.world.backdrop.nextBolt, 4);
  }

  startInhale() {
    this.setState('inhale'); this.anim.play('inhale', true);
    this.telegraphing = true;
    this.lastSnuff = this.clock;
    this.inhaleK = 0;
    this.world.sfx('boss_snuff', this.x, { vol: 1 });
  }

  // During the inhale: light streams out of every lit brazier into his mask.
  streamLight(dt) {
    const w = this.world, m = this.pt('mask');
    for (const b of this.braziers()) {
      if (!b.lit) continue;
      const bx = b.x + rand(-14, 14), by = b.y - 100 + rand(-10, 10);
      if (Math.random() < dt * 70) {
        const life = rand(0.35, 0.55);
        w.fx.add({ kind: Math.random() < 0.3 ? 'spark' : 'dot', x: bx, y: by, vx: (m.x - bx) / life, vy: (m.y - by) / life - 60, life, size: rand(2, 3.5), size2: 1, color: '255,200,120', glow: true, grav: 220 });
      }
    }
    // his own breath: cold motes pulled toward the mask from all around
    if (Math.random() < dt * 30) {
      const a = rand(0, TAU), r = rand(120, 220);
      w.fx.add({ kind: 'dot', x: m.x + Math.cos(a) * r, y: m.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 2.2, vy: -Math.sin(a) * r * 2.2, life: 0.42, size: 2, size2: 0.5, color: '150,230,255', glow: true });
    }
  }

  snuffAll() {
    const w = this.world;
    for (const b of this.braziers()) if (b.lit) { b.snuff(); w.sfx('orb_pop', b.x, { vol: 0.9, rate: 0.45 }); }
    w.shake(5, 0.3);
    w.flash('6,8,18', 0.45, 0.6);
    const m = this.pt('mask');
    w.fx.burst(m.x, m.y, 20, { kind: 'smoke', color: '20,14,36', speed: [60, 260], life: [0.6, 1.2], size: [14, 30], alpha: 0.6, drag: 1.2 });
  }

  // ------------------------------------------------------------------ attack pieces
  strikeBox(b, dmg) {
    const box = this.rel(b);
    this.fxBoxes.push({ box, t: 0.12 });
    return this.strike(box, dmg);
  }

  slamImpact() {
    const w = this.world, bx = this.x + this.facing * POSE.slam_0.bell[0], by = this.floorY;
    w.sfx('boss_slam', bx, { vol: 1 });
    w.sfx('big_bell', bx, { vol: 0.35, rate: 1.7 });
    w.shake(8, 0.35);
    w.hitstop(0.07);
    w.fx.sprite({ atlas: 'fx', frames: ['dust_0', 'dust_1', 'dust_2'], fps: 12, x: bx - 40, y: by, scale: 2.2, flip: true });
    w.fx.sprite({ atlas: 'fx', frames: ['dust_0', 'dust_1', 'dust_2'], fps: 12, x: bx + 40, y: by, scale: 2.2 });
    w.fx.burst(bx, by - 8, 14, { kind: 'frame', atlas: 'common', frames: ['debris_0', 'debris_1', 'debris_2', 'debris_3'], speed: [180, 560], life: [0.5, 1.0], size: [0.5, 1.0], size2: 1, grav: 1600, spin: 14, angle: -Math.PI / 2, spread: 2.2 });
    w.fx.burst(bx, by - 6, 12, { kind: 'rect', color: '70,74,92', speed: [120, 420], life: [0.4, 0.8], size: [3, 7], grav: 1500, spin: 10, angle: -Math.PI / 2, spread: 2.4 });
    w.fx.burst(bx, by - 20, 16, { kind: 'spark', color: '150,235,255', speed: [160, 520], life: [0.2, 0.45], size: [2, 3], glow: true, angle: -Math.PI / 2, spread: 2.6 });
    w.lightPulse(bx, by - 30, 380, '150,225,255', 0.85, 0.4);
    const s = SLAM.shock;
    w.addProjectile(new Shock(w, bx + 34, by, 1, { speed: s.speed, life: s.life, w: s.w, h: s.h }));
    w.addProjectile(new Shock(w, bx - 34, by, -1, { speed: s.speed, life: s.life, w: s.w, h: s.h }));
    this.strikeBox(SLAM.box, SLAM.dmg);
  }

  fireOrbs() {
    const w = this.world, p = w.player;
    const big = this.phase >= 2;
    const n = big ? ORBS.n2 : ORBS.n1, spread = big ? ORBS.spread2 : ORBS.spread1;
    const h = this.pt('hand');
    const base = Math.atan2(p.cy - h.y, p.x - h.x);
    for (let i = 0; i < n; i++) {
      const a = base + (i - (n - 1) / 2) * spread;
      w.addProjectile(new Orb(w, h.x, h.y, Math.cos(a), Math.sin(a), { speed: ORBS.speed, homing: big ? ORBS.homing2 : 0, life: 4.2, size: 28 }));
    }
    w.fx.burst(h.x, h.y, 14, { kind: 'spark', color: '140,235,255', speed: [120, 380], life: [0.15, 0.35], size: [2, 3], glow: true, angle: base, spread: 1.2 });
    w.lightPulse(h.x, h.y, 260, '140,225,255', 0.8, 0.3);
  }

  summonMoths() {
    const w = this.world, p = w.player;
    const n = Math.min(MOTHS.n, MOTHS.max - this.mothsAlive());
    const mid = (this.arenaL + this.arenaR) / 2;
    const xs = [p.x - 270, p.x + 270, p.x + (p.x < mid ? 460 : -460)];
    for (let i = 0; i < n; i++) {
      // the duskwing roosts at hunting height (its leash and notice range are measured from there) but enters from
      // above the top of the screen and flutters down to it
      const x = clamp(xs[i] + rand(-30, 30), this.arenaL + 80, this.arenaR - 80);
      const m = w.spawnEnemy('moth', x, this.floorY - MOTHS.roost + rand(-20, 20), { dir: x < p.x ? 1 : -1 });
      if (!m) continue;
      m.y = MOTHS.enter - i * 26;
      const y = Math.max(20, m.y + 40);
      w.fx.burst(x, y, 12, { kind: 'smoke', color: '20,14,40', speed: [40, 160], life: [0.4, 0.8], size: [12, 24], alpha: 0.6 });
      w.fx.burst(x, y, 8, { kind: 'dot', color: '150,230,255', speed: [60, 200], life: [0.3, 0.6], size: [2, 3], glow: true });
      w.lightPulse(x, y, 200, '150,225,255', 0.6, 0.3);
    }
    if (n > 0) w.sfx('moth_screech1', p.x, { vol: 0.7 });
  }

  // A hand under x. Cast at the hero (underHero), it rises from whatever the hero stands on there: the floor, or a
  // scaffold, which must not be a safe place to camp (orbs alone never reach a hero up there who cuts them down).
  spawnHand(x, underHero = false) {
    const w = this.world, m = w.map;
    x = clamp(x, this.arenaL + 40, this.arenaR - 40);
    let y = this.floorY;
    if (underHero) {
      // the highest footing under that spot or under either edge of the hero's feet: a hero on the very end of a
      // scaffold stands with its centre out past the planks, and must not be safe there
      const p = w.player, hw = p.w / 2;
      let f = null, fx = x;
      for (const sx of [x, p.x - hw, p.x + hw - 0.01]) {
        const g = m.floorBelow(sx, p.y - 4);
        if (g !== null && g < y && (f === null || g < f)) { f = g; fx = sx; }
      }
      if (f !== null) {
        y = f;
        // it stays over the planks (never rising out of the air past their end) and still reaches a hero at either end
        const ty = f / TILE, k = m.get(Math.floor(fx / TILE), ty);
        let l = Math.floor(fx / TILE), r = l;
        while (l > 0 && m.get(l - 1, ty) === k) l--;
        while (r < m.w - 1 && m.get(r + 1, ty) === k) r++;
        x = r > l ? clamp(x, l * TILE + 30, (r + 1) * TILE - 30) : clamp(x, l * TILE, (l + 1) * TILE);
      }
    }
    w.addProjectile(new ShadowHand(w, x, y));
  }

  // ------------------------------------------------------------------ death
  updateDeath(dt) {
    const w = this.world;
    const real = dt / (w.slowT > 0 && w.slowScale > 0 ? w.slowScale : 1);   // the sequence runs on real seconds
    this.deathT += real;
    const t = this.deathT;
    // he drifts to a stop and sinks to the floor on real seconds from wherever he died (a bombing run leaves him high
    // over the arena), landing as he crumbles at 2.0 s so that his remains lie on the floor
    this.vx = approach(this.vx, 0, 800 * dt);
    this.x += this.vx * dt;
    const fall = Math.min(1, t / 2.0);
    this.y = this.deathY + (this.floorY - this.deathY) * fall * fall;
    this.anim.play(t < 1.0 ? 'death0' : t < 2.0 ? 'death1' : 'death2');
    // cracks of light: hit-stop bursts while he comes apart
    const ev = [0.45, 0.8, 1.0, 1.55, 2.0];
    while (this.deathEv < ev.length && t >= ev[this.deathEv]) {
      const i = this.deathEv++;
      if (i < 2) { w.hitstop(0.07); w.shake(5, 0.2); this.lightBurst(0.6); w.sfx('slash_hit2', this.x, { vol: 0.8, rate: 0.7 }); }
      else if (i === 2) {
        // he breaks apart: the stolen light sprays out as embers and flies home to the lantern
        w.hitstop(0.14); w.shake(8, 0.4); this.lightBurst(1.4);
        w.sfx('enemy_die1', this.x, { vol: 1, rate: 0.6 });
        for (let k = 0; k < 18; k++) w.addObject(new EmberMote(w, this.x + rand(-40, 40), this.cy + rand(-60, 60)));
      } else if (i === 3) {
        // every brazier flares
        for (const b of this.braziers()) { b.ignite(); b.pulse = 1.6; }
      } else if (i === 4) {
        w.sfx('stone_slam', this.x, { vol: 0.8, rate: 0.8 });
        w.fx.sprite({ atlas: 'fx', frames: ['dust_0', 'dust_1', 'dust_2'], fps: 10, x: this.x, y: this.floorY, scale: 2.4 });
        w.shake(4, 0.25);
      }
    }
    // embers keep leaking out while he falls apart
    if (t < 2.2 && Math.random() < real * 30) w.fx.add({ kind: 'dot', x: this.x + rand(-50, 50), y: this.cy + rand(-80, 60), vx: rand(-60, 60), vy: rand(-160, -60), life: rand(0.6, 1.2), size: rand(2, 4), size2: 0, color: '255,190,110', glow: true });
    // smoke rises from the remains
    if (t > 2.0 && Math.random() < real * 12) w.fx.add({ kind: 'smoke', x: this.x + rand(-30, 30), y: this.floorY - 20, vx: rand(-10, 10), vy: rand(-80, -40), life: rand(1.2, 2), size: rand(8, 14), size2: 40, color: '60,58,72', alpha: 0.35 });
    if (t > 1.2) this.showBar = false;
    // with no arena script to run the ending, finish the stage here
    if (t >= 3.3 && !w.arena && !w.done) w.completeStage();
    this.anim.update(dt);
  }

  // ------------------------------------------------------------------ drawing
  draw(ctx) {
    if (this.state === 'wait') return;
    const fr = this.anim.frame;
    // a dark haze behind him: the shroud, thinner in the light
    if (!this.dying) {
      const dens = SHROUD[this.lit()];
      if (dens > 0.15) {
        ctx.save();
        ctx.globalAlpha = 0.5 * dens;
        const c = this.cy, r = 190;
        const g = ctx.createRadialGradient(this.x, c, 10, this.x, c, r);
        g.addColorStop(0, 'rgba(6,4,14,1)'); g.addColorStop(1, 'rgba(6,4,14,0)');
        ctx.fillStyle = g; ctx.fillRect(this.x - r, c - r, r * 2, r * 2);
        ctx.restore();
      }
    }
    // Hit flash capped at half strength and warm: a full white flash turned this huge black figure into a white ghost
    // during combos. The wind-up tint is light too: the cyan silhouette glow in drawGlow already signals the wind-up.
    let flash = this.flash > 0 ? Math.min(1, this.flash / 0.08) * 0.5 : 0, color = '#ffefd8', dx = 0;
    if (flash <= 0 && this.telegraphing) { flash = 0.14 + 0.12 * Math.sin(this.age * 38); color = '#aef4ff'; }
    if (this.stun > 0) { dx = Math.sin(this.age * 50) * 1.8; if (flash <= 0) { flash = 0.18 + 0.1 * Math.sin(this.age * 18); color = '#ffe6a8'; } }
    if (this.dying && this.deathT < 1.0) dx = Math.sin(this.age * 70) * 2.5 * (1 - this.deathT);
    if (this.dying && flash <= 0) { flash = Math.max(0, 0.5 - this.deathT * 0.3); color = '#ffe2b0'; }
    drawFrame(ctx, 'boss', fr, this.x + dx, this.y, { flip: this.facing < 0, flash, flashColor: color });
  }

  drawGlow(ctx) {
    if (this.state === 'wait') return;
    const fr = this.anim.frame, f = this.facing;
    const m = this.pt('mask'), bell = this.pt('bell');
    const flick = 0.85 + 0.15 * Math.sin(this.age * 9);
    // a faint cold outline so he reads even in total darkness (stronger the darker it is); bright and pulsing in a wind-up
    const wind = WINDUPS.has(this.state) && !this.dying && this.stun <= 0;
    const sil = wind ? (this.telegraphing ? 0.27 + 0.12 * Math.sin(this.age * 30) : 0.16) : 0.03 + 0.025 * (3 - this.lit());
    // (cyan only for a breakable wind-up; violet for a wary one; a deep blue otherwise)
    const silColor = wind ? (this.telegraphing ? '#6fd8ff' : '#8a7cc0') : '#4a78c8';
    drawFrame(ctx, 'boss', fr, this.x, this.y, { flip: f < 0, add: true, flash: 1, flashColor: silColor, alpha: sil * (this.dying ? Math.max(0, 1 - this.deathT) : 1) });
    if (!this.dying || this.deathT < 2.0) {
      // the cyan slit in his mask, and the cold light inside the snuffer's bell
      const k = this.stun > 0 ? 0.4 : this.dying ? Math.max(0, 1 - this.deathT / 1.6) : 1;
      glow(ctx, m.x + f * 2, m.y + 2, 22 * flick, '120,235,255', 0.75 * k);
      glow(ctx, m.x + f * 2, m.y + 2, 7, '230,255,255', 0.9 * k);
      glow(ctx, bell.x, bell.y, 26 * flick, '110,220,255', 0.4 * k);
    }
    if (this.state === 'castWind' || this.state === 'cast' || this.state === 'bombRise' || this.state === 'bombGlide') {
      const h = this.pt('hand');
      glow(ctx, h.x, h.y, 30 + Math.min(1, this.st * 2) * 20 + Math.sin(this.age * 20) * 4, '140,235,255', 0.85);
    }
    if (this.state === 'inhale') glow(ctx, m.x, m.y, 40 + 70 * this.inhaleK, '255,205,140', 0.35 + 0.4 * this.inhaleK);
    if (this.telegraphing) {
      // the flashbreak cue above his head: shoot now
      const gx = m.x, gy = this.top - 30, s = 0.75 + 0.25 * Math.sin(this.age * 30);
      glow(ctx, gx, gy, 34 * s, '170,245,255', 0.95);
      drawFrame(ctx, 'fx', 'flashbreak_0', gx, gy, { scale: 0.24 * s, add: true, alpha: 0.95, rot: this.age * 3 });
    }
    if (this.stun > 0) {
      // orbiting sparks: he is open, cut him down
      for (let i = 0; i < 4; i++) {
        const a = this.age * 4 + (i * TAU) / 4;
        glow(ctx, m.x + Math.cos(a) * 44, m.y - 20 + Math.sin(a) * 12, 12, '255,225,150', 0.9);
      }
    }
    // the sweep smear: shows exactly how far the bell reaches along the floor
    if (this.swoosh > 0) {
      const k = this.swoosh / 0.3, b = SWEEP.box, y = this.floorY;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = k;
      ctx.lineCap = 'round';
      for (const [lw, col] of [[22, 'rgba(90,200,255,0.25)'], [8, 'rgba(170,240,255,0.7)']]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(this.x + f * b[0], y - 34);
        ctx.quadraticCurveTo(this.x, y - 6, this.x + f * b[1], y - 26);
        ctx.stroke();
      }
      ctx.restore();
    }
    // dawn: the moon comes back as he dies
    if (this.dying && this.deathT > 2.2) {
      const k = Math.min(1, (this.deathT - 2.2) / 1.2);
      const cam = this.world.cam;
      glow(ctx, cam.x + 800, cam.y + 228, 260 * k, '255,244,220', 0.5 * k);
    }
    if (this.world.debug) {
      ctx.save();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ff4fd8';
      for (const b of this.fxBoxes) ctx.strokeRect(b.box.x, b.box.y, b.box.w, b.box.h);
      if (this.contactOn() && !this.dying) { ctx.strokeStyle = '#ffa040'; const c = this.contactBox(); ctx.strokeRect(c.x, c.y, c.w, c.h); }
      ctx.restore();
    }
  }

  lights(L) {
    if (this.state === 'wait') return;
    const m = this.pt('mask');
    if (!this.dying) {
      L.add(m.x, m.y + 30, 170, '130,215,255', 0.3);
      if (WINDUPS.has(this.state) && this.stun <= 0) L.add(this.x, this.cy, 330, this.telegraphing ? '150,230,255' : '140,130,200', 0.5 + 0.12 * Math.sin(this.age * 30));
      if (this.state === 'inhale') L.add(m.x, m.y, 200 + 260 * this.inhaleK, '255,200,140', 0.4 + 0.4 * this.inhaleK);
      if (this.stun > 0) L.add(this.x, this.cy, 300, '255,215,160', 0.5);
    } else {
      const k = Math.min(1, this.deathT / 1.0);
      L.add(this.x, this.cy, 300 + 400 * k, '255,205,140', 0.5 + 0.5 * k);
    }
  }
}

registerEnemy('snuffer', 'B', Snuffer);
