// Belfry Grotesque: a stone gargoyle. Marker 'G' (put it in the cell above a floor: it sits on that ledge).
// It starts as a STATUE: harmless, and blades and shots clang off it. When the Lamplighter comes close (or strikes it)
// it WAKES (the wind-up: a shot now flashbreaks it on its perch), takes wing, climbs to hover high above the hero and
// follows loosely. Then it hangs still (wind-up: flashes pale blue and screeches; a shot now drops it stunned to the
// floor) and DIVES straight at the spot where the hero stood. It lands with a stone slam, sits open for a moment, and
// takes off again. If the hero leaves it far behind it flies home and turns back to stone.
// Options: dir: 1 | -1 (which way the statue faces).
//
// Anchoring: anchorY = 1, y = the bottom of the 64x84 box. The perch / wake / land art has its origin at the feet and is
// drawn at y; the fly / dive / hurt art has its origin at the body centre and is drawn at the box centre (y - 42).
import { Enemy, registerEnemy } from '../entity.js';
import { Anim, drawFrame, glow } from '../../engine/gfx.js';
import { approach, clamp, rand } from '../../engine/util.js';

// ---- tuning -----------------------------------------------------------------------------------------------
const GRAVITY = 2500;
const WAKE_RANGE = 300;              // the hero this close (centre to centre) wakes the statue
const WAKE_TIME = 0.6;               // wake_0, telegraphing
const LIFT = 30;                     // px it hops up at takeoff so the hanging feet clear the floor
const TAKEOFF_VY = -420;
const HOVER_HEIGHT = 230;            // its feet (box bottom) hover this far above the floor the hero stands on:
                                     // out of reach of a grounded up-slash (222 px), so hitting it in the air takes a jump
const TOP_MARGIN = 100;              // never hover with the box bottom higher than this (stays on screen)
const TRACK_SPEED = 220;             // loose horizontal tracking speed (px/s)
const CLIMB_SPEED = 320;             // vertical speed limit while flying
const FLY_ACCEL = 760;               // how fast it changes speed (eased steering)
const HOVER_TIME = [1.0, 1.6];       // seconds of tracking before a dive
const CLIMB_OVER = 180, CLIMB_TIME = 0.7;   // flew into a wall while tracking: aim this much higher for a while to get over it
const DIVE_WINDUP = 0.45;            // hangs still, telegraphing
const DIVE_SPEED = 780;
const DIVE_MIN_DROP = 50;            // the target must be at least this far below
const DIVE_MAX_SLOPE = 1.5;          // and no more than this many px sideways per px down
const DIVE_MISS = 70;                // a dive that would land further than this from the target is not taken
const LAND_SEARCH = 48;              // how far beside the hero it looks for room to land (px)
const DIVE_MAX_TIME = 1.2;           // safety: a dive never lasts longer than this
const SLAM_W = 150, SLAM_H = 40, SLAM_TIME = 0.1;
const SIT_TIME = 0.95;               // open after the slam: its body is harmless to touch while it sits
const CONTACT_DELAY = 0.2;           // after takeoff its body hurts again once it has risen clear of the hero
const AIR_BREAK_MUL = 1.3;           // flashbroken in the air: longer stun (part of it is spent falling)
const HURT_FLASH = 0.16;             // stone does not flinch: a hit shows hurt_0 this long but never interrupts it
const LEASH = 900, LEASH_TIME = 2.5; // hero further than this for this long: fly home
const LOST_SIGHT = 3.5;              // no line of sight to the hero for this long while hovering: fly home too
                                     // (it cannot find a way round walls); after that it wakes only when it sees the hero
const HOME_GIVEUP = 6;               // cannot get home in this many seconds: become a statue where it lands
const HALF = 42;                     // half the box height: centred art is drawn this far above y
const DIVE_ART_ANGLE = 0.26;         // the dive_0 art already points about 15 degrees below horizontal
const GROUND_FRAMES = new Set(['perch_0', 'wake_0', 'land_0']);
// eye positions (facing right) relative to each frame's own origin
const EYES = {
  perch_0: null, wake_0: [35, -70], land_0: [32, -66],
  fly_0: [24, -33], fly_1: [24, -33], fly_2: [24, -33], fly_3: [24, -32], dive_0: [38, -6], hurt_0: [6, -45],
};

const ANIMS = {
  perch: { frames: ['perch_0'], fps: 1 },
  wake: { frames: ['wake_0'], fps: 1 },
  fly: ['fly', 4, 11, true],
  aim: { frames: ['fly_0'], fps: 1 },
  dive: { frames: ['dive_0'], fps: 1 },
  land: { frames: ['land_0'], fps: 1 },
  hurt: { frames: ['hurt_0'], fps: 1 },
  stun: { frames: ['hurt_0'], fps: 1 },
};

export class Gargoyle extends Enemy {
  constructor(world, x, y, opts = {}) {
    super(world, x, y);
    this.w = 64; this.h = 84;
    this.hp = this.maxHp = 10;
    this.embers = 3; this.weight = 2;
    this.hitstunTime = 0;                               // hits never interrupt it: only a flashbreak stops a wind-up
    this.hurtT = 0;
    this.gravity = GRAVITY; this.collides = true;       // tile collision through map.moveBody, also while flying
    this.anim = new Anim('gargoyle', ANIMS);
    this.facing = opts.dir || (x > world.map.pxW / 2 ? -1 : 1);
    this.faceOnce = !opts.dir;                          // no dir given: the statue faces the hero when first seen
    this.home = { x, y, facing: this.facing };
    this.hoverT = 0; this.farT = 0; this.wasGround = true; this.contactT = 0; this.climbT = 0;
    this.blindT = 0;                                    // time hovering without line of sight to the hero
    this.needSight = false;                             // gave up on an unreachable hero: wake only on sight
    this.dive = null;                                   // {tx, ty, ux, uy} locked at the start of the wind-up
    this.diveRot = 0;
    this.toStatue();
  }

  // ------------------------------------------------------------------ helpers
  get flying() { return this.gravity === 0; }

  toStatue() {
    this.setState('perch');
    this.anim.play('perch', true);
    this.contact = 0; this.aggro = false; this.telegraphing = false;
    this.gravity = GRAVITY; this.dropThrough = false;
    this.vx = this.vy = 0;
  }

  // The floor under the hero (their feet when standing, else the first floor below them).
  heroFloor() {
    const p = this.world.player;
    if (p.onGround) return p.y;
    const f = this.world.map.floorBelow(p.x, p.y - 4, 48 * 10);
    return f === null ? p.y : f;
  }

  // Its body is wider than the hero's: the x nearest the hero where its box fits on the hero's floor
  // (next to a wall the hero hugs, say). It hovers above this spot and dives at it.
  landingX(hx, fy) {
    const m = this.world.map, hw = this.w / 2;
    for (let i = 0; i <= LAND_SEARCH / 8; i++) {
      for (const s of i === 0 ? [0] : [1, -1]) {
        const x = hx + s * i * 8;
        if (!m.rectSolid(x - hw, fy - this.h, this.w, this.h - 1)) return x;
      }
    }
    return hx;
  }

  sees(p) { return this.world.map.los(this.x, this.y - HALF, p.x, p.cy); }

  // Eased steering of the box bottom towards (tx, ty).
  steer(dt, tx, ty, maxVx) {
    const wantVx = clamp((tx - this.x) * 2.2, -maxVx, maxVx);
    const wantVy = clamp((ty - this.y) * 2.6, -CLIMB_SPEED, CLIMB_SPEED);
    this.vx = approach(this.vx, wantVx, FLY_ACCEL * dt);
    this.vy = approach(this.vy, wantVy, FLY_ACCEL * dt);
  }

  // Where would a dive at the hero end? Simulates the real collision code. Returns {tx, ty, ux, uy} or null.
  planDive() {
    const w = this.world, m = w.map, p = w.player;
    if (p.dead) return null;
    const ty = this.heroFloor(), tx = this.landingX(p.x, ty);
    const dx = tx - this.x, dy = ty - this.y;
    if (dy < DIVE_MIN_DROP || Math.abs(dx) > dy * DIVE_MAX_SLOPE) return null;
    if (!m.los(this.x, this.y - HALF, p.x, p.y - 50)) return null;
    const d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d;
    const b = { x: this.x, y: this.y, w: this.w, h: this.h, vx: 0, vy: 0, onGround: false, dropThrough: false };
    for (let i = 0; i < 240 && !b.onGround; i++) {
      b.vx = ux * DIVE_SPEED; b.vy = uy * DIVE_SPEED;
      b.dropThrough = b.y < ty - 12;                    // drop through scaffolds above the hero's floor
      m.moveBody(b, 1 / 120);
    }
    if (!b.onGround || Math.abs(b.x - tx) > DIVE_MISS || Math.abs(b.y - ty) > 30) return null;
    return { tx, ty, ux, uy };
  }

  // Leave the ground: switch to flying and hop up so the hanging feet of the flying art clear the floor
  // (moveBody keeps it out of the ceiling).
  liftOff() {
    const w = this.world;
    this.gravity = 0; this.dropThrough = true;
    if (!this.onGround) return;
    const y0 = this.y;
    this.vy = -LIFT * 120; this.vx = 0;
    w.map.moveBody(this, 1 / 120);
    this.vy = TAKEOFF_VY;
    w.sfx('dash', this.x, { vol: 0.45, rate: 0.55 });
    w.fx.burst(this.x, y0 - 4, 10, { kind: 'smoke', color: '130,130,145', speed: [40, 200], life: [0.3, 0.6], size: [10, 20], alpha: 0.35, angle: -Math.PI / 2, spread: 3.0 });
  }

  takeOff() {
    this.setState('hover');
    this.anim.play('fly', true);
    this.contact = 0; this.contactT = CONTACT_DELAY;
    this.aggro = true; this.telegraphing = false;
    this.liftOff();
    this.hoverT = rand(HOVER_TIME[0], HOVER_TIME[1]);
  }

  // ------------------------------------------------------------------ hits
  blocks(hit) { return this.state === 'perch'; }      // a statue: everything clangs off
  onBlock(hit) { if (this.state === 'perch') this.wake(); }

  wake() {
    const w = this.world;
    this.setState('wake');
    this.anim.play('wake', true);
    this.telegraphing = true; this.aggro = true;
    this.contact = 0;                                   // still harmless while it shakes off the stone
    this.facePlayer();
    w.sfx('gargoyle_wake', this.x, { vol: 0.9 });
    w.shake(2, 0.2);
    w.fx.burst(this.x, this.y - 60, 16, { kind: 'rect', color: '105,110,122', speed: [40, 200], life: [0.4, 0.8], size: [2, 5], grav: 1300, spin: 10, angle: -Math.PI / 2, spread: 2.6 });
    w.fx.burst(this.x, this.y - 50, 8, { kind: 'smoke', color: '140,140,155', speed: [20, 90], life: [0.4, 0.8], size: [10, 18], alpha: 0.35, grav: -30 });
  }

  onHurt(hit) {
    if (this.flying && this.state !== 'dive' && this.state !== 'aim') this.hurtT = HURT_FLASH;
    if (!this.flying) this.vy = 0;                          // stone: it does not hop when struck on the ground
    if (this.state === 'aim') this.vx *= 0.3;               // the wind-up holds its line
    if (this.state === 'wake') { this.telegraphing = false; this.takeOff(); }   // struck awake: up it goes
    if (this.state === 'home') { this.setState('hover'); this.hoverT = rand(0.6, 1.0); }   // struck on the way home: fight
  }

  onBreak() {
    const w = this.world;
    this.dive = null;
    if (this.flying) {
      // flashbroken in the air: it drops like a stone and sits stunned where it lands
      this.stun *= AIR_BREAK_MUL;
      this.gravity = GRAVITY; this.dropThrough = false;
      this.vy = -120;
      this.setState('falling');
    } else this.setState('stunned');
    w.fx.burst(this.x, this.y - HALF, 10, { kind: 'rect', color: '105,110,122', speed: [60, 240], life: [0.4, 0.8], size: [2, 5], grav: 1300, spin: 10 });
  }

  // stun pose: flailing while it falls, crouched once it is down; a thud when it hits the floor
  stunned(dt) {
    const w = this.world;
    if (this.onGround) {
      this.anim.play(this.state === 'stunned' ? 'wake' : 'land');
      if (!this.wasGround) {
        w.sfx('stone_slam', this.x, { vol: 0.7, rate: 1.15 });
        w.shake(3, 0.15);
        w.fx.sprite({ atlas: 'fx', frames: ['dust_0', 'dust_1', 'dust_2'], fps: 14, x: this.x, y: this.y, scale: 1.4, alpha: 0.8 });
      }
    } else this.anim.play('stun');
    this.wasGround = this.onGround;
  }

  // Only reached after a flashbreak stun (hits never cause hitstun here): shake it off and take wing again.
  recover() {
    this.telegraphing = false;
    if (this.state !== 'perch') this.takeOff();
  }

  onDeath() {
    const w = this.world;
    w.sfx('stone_slam', this.x, { vol: 0.6, rate: 0.8 });
    w.fx.burst(this.x, this.y - HALF, 14, { kind: 'frame', atlas: 'common', frames: ['debris_1', 'debris_2'], speed: [120, 420], life: [0.5, 0.9], size: [0.7, 1.2], size2: 1, grav: 1500, spin: 12, angle: -Math.PI / 2, spread: 2.8 });
    w.fx.burst(this.x, this.y - HALF, 10, { kind: 'smoke', color: '130,130,145', speed: [30, 160], life: [0.4, 0.9], size: [12, 24], alpha: 0.45, grav: -40 });
  }

  // ------------------------------------------------------------------ AI
  think(dt) {
    const w = this.world, p = w.player;
    if (this.hurtT > 0) this.hurtT -= dt;
    // its body hurts while it flies (statue, waking and sitting bodies are set to 0 where those states begin)
    if (this.contactT > 0) this.contactT -= dt;
    if (this.flying) this.contact = this.contactT > 0 ? 0 : 1;
    // leash: left far behind, or unable to see the hero for a long while, it goes home
    if (this.aggro && this.state !== 'home') {
      if (p.dead || Math.hypot(p.x - this.x, p.y - this.y) > LEASH) this.farT += dt; else this.farT = 0;
      if (this.state === 'hover' && !this.sees(p)) this.blindT += dt; else this.blindT = 0;
      if (this.blindT > LOST_SIGHT) { this.needSight = true; this.goHome(); }
      else if (this.farT > LEASH_TIME && (this.state === 'hover' || this.state === 'land')) this.goHome();
    }
    switch (this.state) {
      case 'perch':
        this.vx = 0;
        this.anim.play('perch');
        if (this.faceOnce && !p.dead) { this.faceOnce = false; this.facePlayer(); this.home.facing = this.facing; }
        if (this.onGround) this.home = { x: this.x, y: this.y, facing: this.facing };   // home is wherever the statue rests
        if (!p.dead) {
          const d = Math.hypot(p.x - this.x, p.cy - (this.y - HALF));
          if (d > WAKE_RANGE + 120) this.needSight = false;          // the hero left: back to waking on distance alone
          if (d < WAKE_RANGE && (!this.needSight || this.sees(p))) this.wake();
        }
        break;

      case 'wake':
        this.vx = 0;
        this.anim.play('wake');
        this.facePlayer();
        if (Math.random() < dt * 30) w.fx.add({ kind: 'rect', x: this.x + rand(-30, 30), y: this.y - rand(30, 90), vx: rand(-40, 40), vy: rand(-80, 0), life: 0.6, size: rand(2, 4), color: '105,110,122', grav: 1300, spin: 8 });
        if (this.st >= WAKE_TIME) { this.telegraphing = false; this.takeOff(); }
        break;

      case 'hover': {
        this.anim.play('fly');
        const fy = this.heroFloor(), ty = Math.max(TOP_MARGIN, fy - HOVER_HEIGHT);
        if (this.hitWall) this.climbT = CLIMB_TIME;
        if (this.climbT > 0) this.climbT -= dt;
        this.steer(dt, this.landingX(p.x, fy), this.climbT > 0 ? ty - CLIMB_OVER : ty, TRACK_SPEED);
        if (Math.abs(this.vx) > 30) this.facing = Math.sign(this.vx); else this.facePlayer();
        this.hoverT -= dt;
        if (this.hoverT <= 0 && Math.abs(this.y - ty) < 60) {
          const plan = this.planDive();
          if (plan) {
            this.dive = plan;
            this.setState('aim');
            this.anim.play('aim', true);
            this.telegraphing = true;
            if (Math.abs(plan.ux) > 0.08) this.facing = Math.sign(plan.ux);
            w.sfx('moth_screech2', this.x, { vol: 0.6, rate: 0.6 });
          } else this.hoverT = 0.15;                      // keep tracking and look again shortly
        }
        break;
      }

      case 'aim':
        // hangs still, rising a touch: the cue to dodge (or shoot it)
        this.vx = approach(this.vx, 0, 2400 * dt);
        this.vy = approach(this.vy, -25, 2400 * dt);
        if (this.st >= DIVE_WINDUP) this.startDive();
        break;

      case 'dive': {
        const d = this.dive;
        this.vx = d.ux * DIVE_SPEED; this.vy = d.uy * DIVE_SPEED;
        this.dropThrough = this.y < d.ty - 12;
        this.strike(this.box, 1);
        if (Math.random() < dt * 50) w.fx.add({ kind: 'smoke', x: this.x + rand(-16, 16), y: this.y - HALF + rand(-16, 16), vx: -this.vx * 0.1, vy: -this.vy * 0.1, life: 0.35, size: 10, size2: 3, color: '120,125,140', alpha: 0.35 });
        if (this.st > DIVE_MAX_TIME) { this.dive = null; this.setState('hover'); this.hoverT = 0.6; this.dropThrough = true; }
        break;
      }

      case 'land':
        this.vx = approach(this.vx, 0, 2000 * dt);
        this.anim.play('land');
        if (this.st < SLAM_TIME) this.strike({ x: this.x - SLAM_W / 2, y: this.y - SLAM_H, w: SLAM_W, h: SLAM_H }, 1);
        if (this.st >= SLAM_TIME + SIT_TIME) this.takeOff();
        break;

      case 'home': {
        this.anim.play('fly');
        if (!p.dead && Math.hypot(p.x - this.x, p.y - this.y) < WAKE_RANGE && this.sees(p)) { this.setState('hover'); this.hoverT = 0.5; break; }   // the hero came back
        this.steer(dt, this.home.x, this.home.y - 6, TRACK_SPEED);
        if (Math.abs(this.vx) > 30) this.facing = Math.sign(this.vx);
        const near = Math.abs(this.x - this.home.x) < 14 && Math.abs(this.y - this.home.y) < 30;
        if (near || this.st > HOME_GIVEUP) {
          // settle on its ledge (or, if it cannot get there, drop onto whatever is below) and turn back to stone
          if (near) { this.x = this.home.x; this.y = this.home.y; this.facing = this.home.facing; }
          this.toStatue();
        }
        break;
      }

      default: this.takeOff();
    }
  }

  startDive() {
    const w = this.world, d = this.dive;
    this.telegraphing = false;
    // lock the line from where it hangs now to the spot the hero stood on
    const dx = d.tx - this.x, dy = d.ty - this.y, l = Math.hypot(dx, dy) || 1;
    d.ux = dx / l; d.uy = dy / l;
    if (Math.abs(d.ux) > 0.08) this.facing = Math.sign(d.ux);
    this.diveRot = this.facing * (Math.atan2(d.uy, Math.abs(d.ux)) - DIVE_ART_ANGLE);
    this.setState('dive');
    this.anim.play('dive', true);
    w.sfx('gargoyle_dive', this.x, { vol: 0.9 });
  }

  land() {
    const w = this.world;
    this.dive = null;
    this.setState('land');
    this.anim.play('land', true);
    this.contact = 0;                                   // the slam box below is the landing's attack; then it sits open
    this.gravity = GRAVITY; this.dropThrough = false;
    this.vx *= 0.2; this.vy = 0;
    w.sfx('stone_slam', this.x, { vol: 0.95 });
    w.shake(4, 0.22);
    w.fx.sprite({ atlas: 'fx', frames: ['dust_0', 'dust_1', 'dust_2'], fps: 14, x: this.x, y: this.y, scale: 1.9, alpha: 0.85 });
    w.fx.burst(this.x, this.y - 6, 14, { kind: 'smoke', color: '140,140,155', speed: [80, 300], life: [0.3, 0.7], size: [10, 22], alpha: 0.4, angle: -Math.PI / 2, spread: 3.0, grav: -30 });
    w.fx.burst(this.x, this.y - 4, 10, { kind: 'rect', color: '105,110,122', speed: [120, 360], life: [0.4, 0.8], size: [2, 5], grav: 1500, spin: 12, angle: -Math.PI / 2, spread: 2.4 });
  }

  goHome() {
    this.setState('home');
    this.telegraphing = false; this.dive = null;
    this.farT = 0; this.blindT = 0;
    this.anim.play('fly');
    this.liftOff();
  }

  // Movement with tile collision (moveBody), also while flying. Lands a dive on the first floor it reaches.
  physics(dt) {
    if (this.gravity) this.vy = Math.min(this.vy + this.gravity * dt, this.maxFall);
    this.world.map.moveBody(this, dt);
    if (this.state === 'dive' && this.onGround) this.land();
    else if (this.flying && this.onGround) this.vy = Math.min(this.vy, 0);    // brushed a floor while flying: lift off it
  }

  update(dt) {
    super.update(dt);
    if (this.stun <= 0) this.wasGround = this.onGround;
  }

  // ------------------------------------------------------------------ drawing
  // the frame on screen: hurt_0 briefly after a hit in the air, else the animation's frame
  get frame() { return this.hurtT > 0 && this.flying && this.stun <= 0 ? 'hurt_0' : this.anim.frame; }

  draw(ctx) {
    const fr = this.frame;
    if (!fr) return;
    let flash = this.flash > 0 ? Math.min(1, this.flash / 0.08) : 0;
    let color = '#fff', dx = 0;
    if (flash <= 0 && this.telegraphing) { flash = 0.28 + 0.28 * Math.sin(this.age * 38); color = '#aef4ff'; }
    if (this.stun > 0) { dx = Math.sin(this.age * 60) * 1.6; if (flash <= 0) { flash = 0.22 + 0.12 * Math.sin(this.age * 20); color = '#ffe6a8'; } }
    const oy = GROUND_FRAMES.has(fr) ? 0 : -HALF;
    const rot = this.state === 'dive' ? this.diveRot : 0;
    drawFrame(ctx, 'gargoyle', fr, this.x + dx, this.y + oy, { flip: this.facing < 0, flash, flashColor: color, rot });
  }

  eyePos() {
    const fr = this.frame, e = EYES[fr];
    if (!e) return null;
    const oy = GROUND_FRAMES.has(fr) ? 0 : -HALF;
    let ex = e[0], ey = e[1];
    if (this.state === 'dive') {        // follow the dive rotation
      const r = this.diveRot * this.facing, c = Math.cos(r), s = Math.sin(r);
      [ex, ey] = [ex * c - ey * s, ex * s + ey * c];
    }
    return { x: this.x + ex * this.facing, y: this.y + oy + ey };
  }

  drawGlow(ctx) {
    super.drawGlow(ctx);       // flashbreak glint while winding up, stun sparks
    const e = this.eyePos();
    if (e) glow(ctx, e.x, e.y, 12 + Math.sin(this.age * 7) * 1.5, '120,225,255', this.state === 'aim' ? 0.9 : 0.55);
    if (this.state === 'aim' && this.dive) {
      // a cold glint on the floor where it will strike
      const k = Math.min(1, this.st / DIVE_WINDUP);
      glow(ctx, this.dive.tx, this.dive.ty - 4, 34 + 30 * k, '150,230,255', 0.25 + 0.45 * k);
    }
  }

  lights(L) {
    super.lights(L);
    const e = this.eyePos();
    if (e) L.add(e.x, e.y, 120, '120,215,255', 0.3);
  }
}

registerEnemy('gargoyle', 'G', Gargoyle);
