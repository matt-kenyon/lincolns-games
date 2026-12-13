// Duskwing: a crow-sized moth-bat. Marker 'm' (place it in the air: it hovers around the centre of its cell).
//
// It drifts about its roost in a lazy figure-eight. When the Lamplighter comes within NOTICE_RANGE and it can see them,
// it stops and throws its wings up (the wind-up, `telegraphing`: a shot now FLASHBREAKS it) with a screech, then SWOOPS:
// a fast arc down through the spot where the hero was when the swoop began, and back up the other side to hover height.
// It hovers there for a moment (COOLDOWN), sliding to a good spot above the hero, and swoops again. If the hero leaves,
// it flutters home. Stunned, it flutters slowly down in place.
//
// Options: { dir: 1 | -1 } initial facing.
// Position: x, y is the centre of the body (anchorY 0.5). Map markers and level objects give the bottom of their cell,
// so the moth lifts itself to the cell centre; spawnEnemy('moth', x, y) from code uses y as the body centre.
import { Enemy, registerEnemy } from '../entity.js';
import { Anim, glow } from '../../engine/gfx.js';
import { approach, chance, clamp, rand, TAU } from '../../engine/util.js';
import { TILE } from '../config.js';

// ---- tuning -----------------------------------------------------------------------------------------------------
const BOX_W = 44, BOX_H = 34;           // hurt box, centred on the body
const HP = 2, EMBERS = 1, WEIGHT = 0.6;
const MIN_CLEAR = 80;                   // a roost placed lower than this above a floor is lifted to this height
const NOTICE_RANGE = 360;               // notices the hero this close (centre to centre, with line of sight)
const LOSE_RANGE = 640;                 // further than this, or out of sight for LOSE_TIME, and it gives up and flies home
const LOSE_TIME = 1.8;
const LEASH_X = 480, LEASH_UP = 260, LEASH_DOWN = 220;   // how far from its roost it will hunt (where it hovers)
const LEASH_SLACK = 40;                 // it starts a swoop only from inside its leash (give or take this); further out, it regroups
const SWOOP_REACH = 250;                // a swoop bottoms out no deeper than this below its lowest hover (home.y + LEASH_DOWN):
                                        // a hero deeper than that is out of its reach (it flies home instead of diving after them)
const REACT = [0.08, 0.32];             // pause between noticing and the first flare (a flock does not flare in unison)
const FLARE_TIME = 0.4;                 // the wind-up
const FLARE_LIFT = 30;                  // px/s it rises while flaring
const SWOOP_SPEED = 440;                // mean speed along the arc (px/s); see swoopSpeed() for the ease
const STRIKE_Y = 54;                    // the arc bottoms out this far above the hero's feet (chest height)
const MIN_DROP = 64;                    // it swoops only at a hero at least this far below it ...
const MIN_SIDE = 48;                    // ... and at least this far to the side (otherwise it slides into place first)
const CLIMB_HALF = [90, 300];           // the climb out mirrors the dive, its width clamped to this range
const COOLDOWN = [1.1, 1.6];            // hover time between swoops
const PREF_SIDE = [150, 230];           // while hunting it hovers this far to the side of the hero ...
const PREF_RISE = 150;                  // ... and this far above the hero's centre
const HUNT_SPEED = 170, HOME_SPEED = 150, HOVER_ACCEL = 620;
const BOB_X = 16, BOB_Y = 9, BOB_RATE = [1.15, 1.6];      // figure-eight bob: size (px) and rate (rad/s)
const STUN_FALL = 55;                   // px/s it flutters down while stunned
const TILT = 0.45, TILT_MAX = 0.6;      // the body leans along its flight path
const STAGGER = 0.55;                   // a moth will not flare within this long of another moth's flare (no double swoops)
const SPACE = 64, SPACE_PUSH = 160;     // moths closer than SPACE drift apart at up to SPACE_PUSH px/s

// world -> world.time of the last flare by any moth, so a flock takes turns
const lastFlare = new WeakMap();

const ANIMS = {
  fly: ['fly', 4, 11, true],
  flare: { frames: ['fly_0'], fps: 1 },                 // wings fully up: the wind-up pose
  dive: { frames: ['dive_0'], fps: 1 },
  hurt: { frames: ['hurt_0'], fps: 1 },
  stun: { frames: ['hurt_0', 'fly_3', 'fly_2', 'fly_3'], fps: 4 },   // weak, broken flutter
};
// Where the glowing eyes sit in each frame (logical px from the origin, facing right). hurt_0 has them shut.
const EYES = { fly_0: [12, -3], fly_1: [12, -4], fly_2: [12, -6], fly_3: [12, -4], dive_0: [15, 9] };
const HALF_PI = Math.PI / 2;

export class Duskwing extends Enemy {
  constructor(world, x, y, opts = {}) {
    super(world, x, y);
    this.anchorY = 0.5; this.gravity = 0; this.collides = false;
    this.w = BOX_W; this.h = BOX_H;
    this.hp = this.maxHp = HP; this.embers = EMBERS; this.weight = WEIGHT; this.contact = 1;
    this.hitstunTime = 0.22;
    if (opts.tx !== undefined && opts.ty !== undefined) this.y -= TILE / 2;     // placed by the map: hover at the cell centre
    this.liftClear();
    this.home = { x: this.x, y: this.y };
    this.ax = this.x; this.ay = this.y;                                       // the point it hovers around
    this.facing = opts.dir || (chance(0.5) ? 1 : -1);
    this.anim = new Anim('moth', ANIMS);
    this.anim.play('fly'); this.anim.t = rand(0, 1);
    this.flapRate = rand(0.9, 1.12);
    this.bobT = rand(0, TAU); this.bobRate = rand(BOB_RATE[0], BOB_RATE[1]);
    this.rise = PREF_RISE + rand(-24, 24);                                     // each moth likes its own height
    this.cool = 0; this.lost = 0; this.tilt = 0; this.stuckT = 0;
    this.arc = null; this.spot = null; this.spotT = 0; this.spotFound = false;
    this.setState('idle');
  }

  // ------------------------------------------------------------------ movement helpers
  blockedAt(x, y) { return this.world.map.rectSolid(x - this.w / 2, y - this.h / 2, this.w, this.h); }

  // A roost placed just above a floor would scrape it: lift it to MIN_CLEAR above that floor (if there is room).
  liftClear() {
    const floor = this.world.map.floorBelow(this.x, this.y, MIN_CLEAR);
    if (floor === null) return;
    const want = floor - MIN_CLEAR;
    if (want < this.y && !this.blockedAt(this.x, want)) this.y = want;
  }

  // Flyers move themselves: never into solid tiles (it stops on the blocked axis and slides along the other).
  physics(dt) {
    if (this.blockedAt(this.x, this.y)) { this.x += this.vx * dt; this.y += this.vy * dt; return; }   // spawned in a wall: let it out
    const nx = this.x + this.vx * dt;
    if (this.blockedAt(nx, this.y)) this.vx = 0; else this.x = nx;
    const ny = this.y + this.vy * dt;
    if (this.blockedAt(this.x, ny)) this.vy = 0; else this.y = ny;
  }

  // Ease toward a point: velocity proportional to the distance, capped at maxSpeed.
  steer(tx, ty, maxSpeed, dt) {
    let dvx = (tx - this.x) * 3, dvy = (ty - this.y) * 3;
    const s = Math.hypot(dvx, dvy);
    if (s > maxSpeed) { dvx *= maxSpeed / s; dvy *= maxSpeed / s; }
    this.vx = approach(this.vx, dvx, HOVER_ACCEL * dt);
    this.vy = approach(this.vy, dvy, HOVER_ACCEL * dt);
  }

  // Hovering moths keep a little space from each other, so a flock spreads out instead of stacking up.
  spaceOut(dt) {
    for (const e of this.world.enemies) {
      if (e === this || e.dead || !(e instanceof Duskwing)) continue;
      const dx = this.x - e.x, dy = this.y - e.y, d = Math.hypot(dx, dy);
      if (d >= SPACE) continue;
      const k = (1 - d / SPACE) * SPACE_PUSH * 4 * dt;
      if (d < 0.5) { this.vx += (chance(0.5) ? 1 : -1) * k; continue; }
      this.vx += (dx / d) * k; this.vy += (dy / d) * k;
    }
  }

  // The lazy figure-eight (a 1:2 Lissajous curve) as an offset from wherever it is hovering.
  bob(dt, k = 1) {
    this.bobT += dt * this.bobRate;
    return [Math.sin(this.bobT) * BOB_X * k, Math.sin(this.bobT * 2) * BOB_Y * k];
  }

  flap(rate = 1) { this.anim.play('fly'); this.anim.speed = this.flapRate * rate; }

  // ------------------------------------------------------------------ senses
  // The leash: the box around its roost where it hovers. slack widens it.
  inLeash(x, y, slack = 0) {
    const h = this.home;
    return Math.abs(x - h.x) <= LEASH_X + slack && y >= h.y - LEASH_UP - slack && y <= h.y + LEASH_DOWN + slack;
  }
  // Can a swoop from its leash reach this strike point (the bottom of the arc)?
  inReach(ty) { return ty <= this.home.y + LEASH_DOWN + SWOOP_REACH; }

  notices() {
    const p = this.world.player;
    return !p.dead && this.inReach(p.y - STRIKE_Y) && this.inLeash(this.x, this.y) && this.distToPlayer() <= NOTICE_RANGE && this.world.map.los(this.x, this.y, p.x, p.cy);
  }

  // True once the hero has been gone (too far, out of sight, out of its reach, dead) for LOSE_TIME.
  lostHero(dt) {
    const p = this.world.player;
    if (p.dead) return true;
    const seen = this.inReach(p.y - STRIKE_Y) && this.distToPlayer() < LOSE_RANGE && this.world.map.los(this.x, this.y, p.x, p.cy);
    this.lost = seen ? 0 : this.lost + dt;
    return this.lost > LOSE_TIME;
  }

  // Where it likes to hover between swoops: above the hero and to one side, inside its leash, somewhere it fits, can
  // see the hero and has a clear dive. It prefers the side it is already on (so it crosses over the hero with each
  // swoop) and spots near it. Re-chosen a few times a second; falls back to staying put.
  huntSpot(dt) {
    this.spotT -= dt;
    if (this.spot && this.spotT > 0) return this.spot;
    this.spotT = 0.25;
    const p = this.world.player, m = this.world.map;
    const tx = p.x, ty = p.y - STRIKE_Y;
    const near = this.x >= p.x ? 1 : -1;
    let best = null, bestScore = Infinity;
    for (const side of [near, -near]) {
      for (const rise of [this.rise, this.rise + 50, this.rise - 40]) {
        const x = clamp(p.x + side * clamp(Math.abs(this.x - p.x), PREF_SIDE[0], PREF_SIDE[1]), this.home.x - LEASH_X, this.home.x + LEASH_X);
        const y = clamp(p.cy - rise, this.home.y - LEASH_UP, this.home.y + LEASH_DOWN);
        if (ty - y < MIN_DROP || Math.abs(tx - x) < MIN_SIDE || this.blockedAt(x, y)) continue;
        if (!m.los(x, y, p.x, p.cy) || !this.planArc(tx, ty, x, y)) continue;
        const score = Math.hypot(x - this.x, y - this.y) + (side !== near ? 160 : 0) + Math.abs(rise - this.rise);
        if (score < bestScore) { bestScore = score; best = { x, y }; }
      }
    }
    this.spotFound = !!best;
    this.spot = best || { x: this.x, y: this.y };
    return this.spot;
  }

  // ------------------------------------------------------------------ the swoop arc
  // Two quarter-ellipses joined at the bottom point (cx, cy): the dive from the start (phi 0) to the bottom (phi PI/2),
  // then the climb to the far side (phi PI). x = cx - dir * a * cos(phi), y = cy - b * (1 - sin(phi)).
  arcPoint(arc, phi) {
    const down = phi <= HALF_PI;
    const a = down ? arc.a1 : arc.a2, b = down ? arc.b1 : arc.b2;
    return { x: arc.cx - arc.dir * a * Math.cos(phi), y: arc.cy - b * (1 - Math.sin(phi)) };
  }

  // Plan an arc from (sx, sy) (default: here) through (tx, ty). Returns null if the dive is not clear; the climb stops
  // short of walls.
  planArc(tx, ty, sx = this.x, sy = this.y) {
    if (ty - sy < 24) return null;
    let cx = null;
    for (const off of [0, -10, 10, -20, 20]) if (!this.blockedAt(tx + off, ty)) { cx = tx + off; break; }   // the hero may stand at a wall
    if (cx === null || Math.abs(cx - sx) < 12) return null;
    const dir = cx > sx ? 1 : -1;
    const a1 = Math.abs(cx - sx), b1 = ty - sy;
    const arc = { cx, cy: ty, dir, a1, b1, a2: clamp(a1, CLIMB_HALF[0], CLIMB_HALF[1]), b2: b1, phi: 0, end: Math.PI };
    const N = 14;
    for (let i = 1; i <= N; i++) { const q = this.arcPoint(arc, (i / N) * HALF_PI); if (this.blockedAt(q.x, q.y)) return null; }
    for (let i = 1; i <= N; i++) {
      const ph = HALF_PI + (i / N) * HALF_PI, q = this.arcPoint(arc, ph);
      if (this.blockedAt(q.x, q.y)) { arc.end = HALF_PI + ((i - 1) / N) * HALF_PI; break; }
    }
    return arc;
  }

  // Speed along the arc: quick off the mark, fastest at the bottom, slowing into the hover at the far side.
  swoopSpeed(phi) {
    return SWOOP_SPEED * (phi <= HALF_PI ? 0.75 + 0.55 * Math.sin(phi) : 0.5 + 0.8 * Math.sin(phi));
  }

  canSwoop() {
    const p = this.world.player;
    if (p.dead) return false;
    const tx = p.x, ty = p.y - STRIKE_Y;
    if (!this.inLeash(this.x, this.y, LEASH_SLACK) || !this.inReach(ty)) return false;   // never dives after a hero beyond its leash
    if (ty - this.y < MIN_DROP || Math.abs(tx - this.x) < MIN_SIDE) return false;
    if (Math.hypot(tx - this.x, ty - this.y) > NOTICE_RANGE + 30) return false;
    if (!this.world.map.los(this.x, this.y, p.x, p.cy)) return false;
    return !!this.planArc(tx, ty);
  }

  startFlare() {
    lastFlare.set(this.world, this.world.time);
    this.setState('flare');
    this.telegraphing = true;
    this.facePlayer();
    this.world.sfx(chance(0.5) ? 'moth_screech1' : 'moth_screech2', this.x, { vol: 0.65, rate: rand(0.95, 1.12) });
  }

  // The target is wherever the hero is now, at the END of the wind-up.
  startSwoop() {
    const p = this.world.player;
    if (p.dead || !this.inReach(p.y - STRIKE_Y)) return false;
    const arc = this.planArc(p.x, p.y - STRIKE_Y);
    if (!arc) return false;
    this.arc = arc; this.facing = arc.dir;
    this.setState('swoop');
    this.anim.play('dive');
    this.world.sfx('dash', this.x, { vol: 0.32, rate: 1.45 });
    return true;
  }

  swoop(dt) {
    const arc = this.arc, w = this.world;
    const down = arc.phi < HALF_PI;
    const a = down ? arc.a1 : arc.a2, b = down ? arc.b1 : arc.b2;
    const deriv = Math.max(8, Math.hypot(a * Math.sin(arc.phi), b * Math.cos(arc.phi)));     // |dP/dphi|
    const next = Math.min(arc.end, arc.phi + (this.swoopSpeed(arc.phi) * dt) / deriv);
    const q = this.arcPoint(arc, next);
    if (this.blockedAt(q.x, q.y)) { this.endSwoop(); return; }
    this.vx = (q.x - this.x) / dt; this.vy = (q.y - this.y) / dt;     // physics() moves it there
    arc.phi = next;
    if (next < HALF_PI - 0.1) this.anim.play('dive');
    else this.flap(1.8);
    // a faint trail: wing dust and a cold streak from the eyes
    if (chance(dt * 40)) w.fx.add({ kind: 'dot', x: this.x + rand(-8, 8), y: this.y + rand(-6, 6), vx: -this.vx * 0.08, vy: -this.vy * 0.08, life: rand(0.18, 0.3), size: 2.2, size2: 0, color: '130,230,255', glow: true });
    if (chance(dt * 30)) w.fx.add({ kind: 'smoke', x: this.x + rand(-10, 10), y: this.y + rand(-8, 8), vx: rand(-20, 20), vy: rand(-20, 20), life: 0.4, size: 9, size2: 3, color: '40,30,62', alpha: 0.45 });
    if (next >= arc.end) this.endSwoop();
  }

  endSwoop() {
    this.arc = null; this.spotT = 0;
    this.cool = rand(COOLDOWN[0], COOLDOWN[1]);
    this.setState('hunt');
  }

  // ------------------------------------------------------------------ AI
  think(dt) {
    if (this.cool > 0) this.cool -= dt;
    switch (this.state) {
      case 'idle': {
        const [bx, by] = this.bob(dt);
        this.steer(this.ax + bx, this.ay + by, HOME_SPEED, dt);
        this.spaceOut(dt);
        this.flap(1);
        if (Math.abs(this.vx) > 14) this.facing = Math.sign(this.vx);
        if (this.notices()) this.engage();
        break;
      }
      case 'hunt': {
        this.facePlayer();
        const spot = this.huntSpot(dt);
        const [bx, by] = this.bob(dt, 0.6);
        this.steer(spot.x + bx, spot.y + by, HUNT_SPEED, dt);
        this.spaceOut(dt);
        this.flap(1.1);
        if (this.cool <= 0 && this.canSwoop()) {
          if (this.world.time - (lastFlare.get(this.world) ?? -99) >= STAGGER) this.startFlare();
          else this.cool = rand(0.1, 0.3);         // another moth is going: wait a beat
        }
        // gave up, or left outside its leash (a swoop cut short by a wall) with nowhere to hover: fly home and regroup
        else if (this.lostHero(dt) || (!this.spotFound && !this.inLeash(this.x, this.y, LEASH_SLACK))) { this.aggro = false; this.stuckT = 0; this.setState('return'); }
        break;
      }
      case 'flare':
        // stop dead and rear up, wings high
        this.anim.play('flare');
        this.vx = approach(this.vx, 0, 1100 * dt);
        this.vy = approach(this.vy, -FLARE_LIFT, 1100 * dt);
        if (this.st >= FLARE_TIME) {
          this.telegraphing = false;
          if (!this.startSwoop()) { this.cool = 0.35; this.setState('hunt'); }
        }
        break;
      case 'swoop': this.swoop(dt); break;
      case 'return': {
        // flutter home; a roost it cannot get back to (walls in the way) is replaced by where it is
        const px = this.x, py = this.y;
        const [bx, by] = this.bob(dt, 0.5);
        this.steer(this.home.x + bx, this.home.y + by, HOME_SPEED, dt);
        this.flap(1);
        if (Math.abs(this.vx) > 14) this.facing = Math.sign(this.vx);
        this.stuckT = Math.hypot(this.vx, this.vy) < 20 ? this.stuckT + dt : 0;
        if (Math.hypot(this.x - this.home.x, this.y - this.home.y) < 18 || this.stuckT > 1.5) {
          if (this.stuckT > 1.5) { this.home.x = px; this.home.y = py; }
          this.ax = this.home.x; this.ay = this.home.y; this.setState('idle');
        } else if (this.notices()) this.engage();
        break;
      }
      default: this.setState('idle');
    }
  }

  engage() {
    this.aggro = true; this.lost = 0; this.spotT = 0;
    this.cool = rand(REACT[0], REACT[1]);
    this.setState('hunt');
  }

  // Flashbroken (or otherwise stunned): a broken flutter, sinking slowly where it is.
  stunned(dt) {
    this.arc = null;
    this.anim.play('stun'); this.anim.speed = 1;
    this.vy = approach(this.vy, STUN_FALL, 400 * dt);
    this.vx += Math.sin(this.age * 7) * 50 * dt;
    if (chance(dt * 5)) this.world.fx.add({ kind: 'dot', x: this.x + rand(-14, 14), y: this.y + rand(-6, 10), vx: rand(-15, 15), vy: rand(10, 40), life: rand(0.4, 0.8), size: 1.6, size2: 0, color: '170,160,190', alpha: 0.7 });
  }

  recover() {
    this.arc = null; this.aggro = true; this.lost = 0;
    this.cool = Math.max(this.cool, rand(0.45, 0.8));
    this.setState('hunt');
  }

  onHurt() {
    this.arc = null;
    if (this.stun > 0) this.vx *= 0.25;          // stunned: it barely drifts, it sinks where it was struck
    else this.anim.play('hurt', true);
    this.world.sfx('moth_screech2', this.x, { vol: 0.45, rate: 1.35 });
  }

  onBreak() { this.arc = null; this.vy = Math.min(this.vy, 0); }

  // The body tumbles away (it is light: WEIGHT < 1 flings it hard), shedding wing dust.
  onDeath(hit) {
    const w = this.world;
    const dir = hit && hit.dir ? hit.dir : -this.facing;
    const push = ((hit && hit.kx) || 160) / this.weight;
    w.fx.add({ kind: 'frame', atlas: 'moth', frame: 'hurt_0', x: this.x, y: this.y, vx: dir * Math.min(push, 520), vy: -rand(140, 230),
      grav: 1300, life: 0.55, size: 1, size2: 0.7, rot: this.tilt, spin: dir * rand(7, 11) });
    w.fx.burst(this.x, this.y, 12, { kind: 'dot', color: '160,150,180', speed: [40, 220], life: [0.35, 0.9], size: [1.5, 3], grav: 90, drag: 2.2, alpha: 0.8 });
    w.fx.burst(this.x, this.y, 6, { kind: 'dot', color: '130,235,255', speed: [60, 240], life: [0.2, 0.45], size: [1.5, 2.5], glow: true });
  }

  // ------------------------------------------------------------------ update + drawing
  update(dt) {
    super.update(dt);
    // lean along the flight path: nose down in the dive, nose up in the climb, a little with the hover drift
    let target = 0;
    if (this.stun <= 0 && this.hitstun <= 0) {
      const ang = Math.atan2(this.vy, Math.abs(this.vx) + 1);
      target = clamp(this.facing * ang * (this.state === 'swoop' ? TILT : TILT * 0.4), -TILT_MAX, TILT_MAX);
    }
    this.tilt += (target - this.tilt) * Math.min(1, dt * 12);
  }

  draw(ctx) {
    if (Math.abs(this.tilt) < 0.005) { super.draw(ctx); return; }
    ctx.save();
    ctx.translate(this.x, this.y); ctx.rotate(this.tilt); ctx.translate(-this.x, -this.y);
    super.draw(ctx);
    ctx.restore();
  }

  drawGlow(ctx) {
    const e = EYES[this.anim.frame];
    if (e) {
      const ex = e[0] * this.facing, ey = e[1];
      const c = Math.cos(this.tilt), s = Math.sin(this.tilt);
      const flick = 0.8 + 0.2 * Math.sin(this.age * 6 + this.bobT);
      glow(ctx, this.x + ex * c - ey * s, this.y + ex * s + ey * c, 10, '120,235,255', 0.6 * flick);
    }
    super.drawGlow(ctx);
  }

  lights(L) {
    super.lights(L);
    L.add(this.x, this.y, 70, '120,220,255', 0.16);     // a faint cold glow so it reads in the dark
  }
}

registerEnemy('moth', 'm', Duskwing);
