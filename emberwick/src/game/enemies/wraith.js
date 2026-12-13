// Tallow Wraith: a floating spectre of melted candle wax. Marker 'w' (put it in the cell above a floor).
// It hovers with its lowest drip just above the floor it was placed on, bobbing gently, and drifts to keep a casting
// distance from the Lamplighter (it never crosses a wall or leaves its floor). Every few seconds, when it can see the
// hero, it raises a hand and grows a dark orb there: that is the wind-up (it flashes pale blue; a shot now flashbreaks
// it). Then it hurls the orb at the hero's chest. The blade cuts orbs down, which kindles an ember.
// Options: { volley: 3 } throws a three-orb fan instead (automatic in the 'tower' and 'crown' themes); dir: 1 | -1.
import { Enemy, registerEnemy } from '../entity.js';
import { Orb } from '../projectiles.js';
import { Anim, drawFrame, glow } from '../../engine/gfx.js';
import { approach, ease, rand } from '../../engine/util.js';

// ---- tuning -----------------------------------------------------------------------------------------------
const HOVER = 22;                    // gap between the lowest drip and the floor (px)
const STUN_HOVER = 8;                // it sags towards the floor while flashbroken
const BOB_AMP = 5, BOB_RATE = 2.1;   // gentle bob: amplitude (px), speed (rad/s)
const DRIFT_SPEED = 70;              // px/s
const DRIFT_ACCEL = 240;             // px/s per second: floaty starts and stops
const TOO_CLOSE = 200;               // closer than this: back away...
const BACK_UNTIL = 290;              // ...until this far
const TOO_FAR = 480;                 // further than this: come closer...
const NEAR_UNTIL = 400;              // ...until this close
const IDLE_ROAM = 36;                // idle sway around its home (px)
const NOTICE_X = 600, NOTICE_Y = 320;   // notices the hero inside this range (with line of sight)
const LOSE = 1150;                   // forgets the hero beyond this distance
const FIRST_CAST = [0.9, 1.3];       // seconds from noticing the hero to the first wind-up
const CAST_GAP = [2.4, 3.0];         // seconds from the start of one cast to the start of the next
const CAST_RANGE_X = 760, CAST_RANGE_Y = 460;
const RETRY = 0.25;                  // no clear shot: look again this often
const WINDUP = 0.7;                  // cast_0: the orb grows (telegraphing)
const THROW = 0.16;                  // cast_1: the throw
const RECOVER = 0.5;                 // cast_2: open
const HIT_DELAY = 0.9;               // a hit pushes the next cast back to at least this far away
const BREAK_DELAY = 1.0;             // ...and so does recovering from a flashbreak
const ORB_SPEED = 250;
const FAN = (16 * Math.PI) / 180;    // angle between orbs in a volley
const CHEST = 56;                    // aim this far above the hero's feet
// Points on the art (facing right), relative to the lowest drip.
const HAND_RAISED = { x: -34, y: -99 };   // the raised hand in cast_0 where the orb grows
const HAND_THROW = { x: 50, y: -97 };     // where the orb leaves in cast_1
const EYES = {                            // the cold flame inside the hood, per frame
  float_0: [9, -100], float_1: [9, -100], float_2: [9, -100], float_3: [9, -100],
  cast_0: [2, -110], cast_1: [16, -102], cast_2: [9, -101], hurt_0: [-3, -100],
};
const PALM = [34, -92];                   // the little flame held in the open palm (float frames)

const ANIMS = {
  float: ['float', 4, 6, true],
  windup: { frames: ['cast_0'], fps: 1 },
  throw: { frames: ['cast_1'], fps: 1 },
  recover: { frames: ['cast_2'], fps: 1 },
  hurt: { frames: ['hurt_0'], fps: 1 },
  stun: { frames: ['hurt_0'], fps: 1 },
};

export class Wraith extends Enemy {
  constructor(world, x, y, opts = {}) {
    super(world, x, y);
    this.w = 46; this.h = 104;
    this.hp = this.maxHp = 8;
    this.contact = 1; this.embers = 3; this.weight = 1.6;
    this.gravity = 0; this.collides = false;            // it floats: physics() below moves it by hand
    this.anim = new Anim('wraith', ANIMS);
    this.anim.play('float');
    this.anim.t = rand(0, 1);
    const theme = world.level && world.level.theme;
    this.volley = opts.volley || (theme === 'tower' || theme === 'crown' ? 3 : 1);
    // the floor it haunts: the one under its cell (or straight below if it was placed in the air)
    const f = world.map.floorBelow(x, y - 2, 48 * 8);
    this.floorY = f === null ? y : f;
    this.hover = HOVER;
    this.bobT = rand(0, 6.28);
    this.y = this.floorY - HOVER;
    this.home = { x, y: this.y };
    this.facing = opts.dir || (Math.random() < 0.5 ? 1 : -1);
    this.roam = this.facing;
    this.moveDir = 0;            // -1 / 0 / 1 while keeping its distance
    this.castT = 0;              // counts down to the next wind-up
    this.charge = 0;             // 0..1 orb growth during the wind-up
    this.flare = 0;              // eye flare when it notices the hero
    this.setState('idle');
  }

  // ------------------------------------------------------------------ movement
  // Blocked when a wall is ahead at body height or its floor ends (it never leaves the floor it haunts).
  blocked(dir) {
    const m = this.world.map, f = this.floorY, ax = this.x + dir * (this.w / 2 + 4);
    if (m.solidAt(ax, f - 30) || m.solidAt(ax, f - 75) || m.solidAt(ax, f - 120)) return true;
    return !m.groundAhead(this.x, f, dir, 12);
  }

  // Runs every frame (also while hurt or stunned): drift sideways with wall / ledge checks, hover and bob over the floor.
  physics(dt) {
    if (this.vx !== 0) {
      if (this.blocked(Math.sign(this.vx))) this.vx = 0;
      else this.x += this.vx * dt;
    }
    const want = this.stun > 0 ? STUN_HOVER : HOVER;
    this.hover += (want - this.hover) * Math.min(1, dt * 4);
    this.bobT += dt * BOB_RATE * (this.stun > 0 ? 0.4 : 1);
    this.y = this.floorY - this.hover - Math.sin(this.bobT) * BOB_AMP;
  }

  // ------------------------------------------------------------------ senses
  notices() {
    const p = this.world.player;
    if (p.dead) return false;
    if (Math.abs(p.x - this.x) > NOTICE_X || Math.abs(p.y - this.floorY) > NOTICE_Y) return false;
    return this.world.map.los(this.x, this.y - 90, p.x, p.y - 60);
  }
  canCast() {
    const p = this.world.player;
    if (p.dead) return false;
    const hy = this.y + HAND_THROW.y;
    if (Math.abs(p.x - this.x) > CAST_RANGE_X || Math.abs(p.y - CHEST - hy) > CAST_RANGE_Y) return false;
    return this.world.map.los(this.x, hy, p.x, p.y - CHEST);
  }

  engage() {
    this.aggro = true;
    this.setState('drift');
    this.castT = rand(FIRST_CAST[0], FIRST_CAST[1]);
    this.facePlayer();
    this.flare = 0.6;
    const e = this.eye();
    this.world.fx.burst(e.x, e.y, 8, { kind: 'dot', color: '150,235,255', speed: [30, 120], life: [0.3, 0.6], size: [2, 3], glow: true, grav: -60 });
    this.world.lightPulse(e.x, e.y, 180, '140,230,255', 0.6, 0.4);
  }

  // ------------------------------------------------------------------ AI
  think(dt) {
    const w = this.world, p = w.player;
    const dx = p.x - this.x, adx = Math.abs(dx);
    this.castT -= dt;
    if (this.flare > 0) this.flare -= dt;
    // now and then a cold mote rises from the flame in its palm
    if (this.anim.name === 'float' && Math.random() < dt * 3) {
      w.fx.add({ kind: 'dot', x: this.x + PALM[0] * this.facing + rand(-3, 3), y: this.y + PALM[1] - 6, vx: rand(-8, 8), vy: rand(-50, -25), life: rand(0.5, 0.9), size: 2, size2: 0, color: '150,235,255', glow: true });
    }
    switch (this.state) {
      case 'idle':
        this.anim.play('float');
        // a slow sway around home, turning at walls and ledges
        if (Math.abs(this.x - this.home.x) > IDLE_ROAM) this.roam = Math.sign(this.home.x - this.x);
        if (this.blocked(this.roam)) this.roam = -this.roam;
        this.vx = approach(this.vx, this.roam * DRIFT_SPEED * 0.3, DRIFT_ACCEL * dt);
        if (Math.abs(this.vx) > 4) this.facing = Math.sign(this.vx);
        if (this.notices()) this.engage();
        break;

      case 'drift': {
        this.anim.play('float');
        this.facePlayer();
        // keep a casting distance: back off when crowded, close in when the hero is far
        const away = -(Math.sign(dx) || this.facing);
        if (adx < TOO_CLOSE) this.moveDir = away;
        else if (adx > TOO_FAR) this.moveDir = -away;
        else if ((this.moveDir === away && adx >= BACK_UNTIL) || (this.moveDir === -away && adx <= NEAR_UNTIL)) this.moveDir = 0;
        let want = this.moveDir * DRIFT_SPEED;
        if (want !== 0 && this.blocked(this.moveDir)) want = 0;
        this.vx = approach(this.vx, want, DRIFT_ACCEL * dt);
        if (this.castT <= 0) {
          if (this.canCast()) this.startCast();
          else this.castT = RETRY;
        }
        if (p.dead || this.distToPlayer() > LOSE) { this.aggro = false; this.moveDir = 0; this.setState('idle'); }
        break;
      }

      case 'windup': {
        this.anim.play('windup');
        this.facePlayer();
        this.vx = approach(this.vx, 0, DRIFT_ACCEL * 2 * dt);
        this.charge = Math.min(1, this.st / WINDUP);
        // cold motes and shadow drawn into the raised hand
        if (Math.random() < dt * 40) {
          const h = this.hand(HAND_RAISED), a = rand(0, 6.28), r = rand(26, 46);
          w.fx.add({ kind: 'dot', x: h.x + Math.cos(a) * r, y: h.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 4.5, vy: -Math.sin(a) * r * 4.5, life: 0.2, size: 2.5, size2: 0.5, color: '150,235,255', glow: true });
        }
        if (Math.random() < dt * 14) {
          const h = this.hand(HAND_RAISED);
          w.fx.add({ kind: 'smoke', x: h.x + rand(-14, 14), y: h.y + rand(-14, 14), vx: rand(-20, 20), vy: rand(-40, -10), life: 0.45, size: 9, size2: 3, color: '40,20,70', alpha: 0.55 });
        }
        if (this.st >= WINDUP) this.release();
        break;
      }

      case 'throw':
        this.anim.play('throw');
        this.vx = approach(this.vx, 0, DRIFT_ACCEL * dt);
        if (this.st >= THROW) this.setState('recover');
        break;

      case 'recover':
        this.anim.play('recover');
        this.vx = approach(this.vx, 0, DRIFT_ACCEL * dt);
        if (this.st >= RECOVER) this.setState('drift');
        break;

      default: this.setState(this.aggro ? 'drift' : 'idle');
    }
  }

  startCast() {
    this.setState('windup');
    this.anim.play('windup', true);
    this.telegraphing = true;
    this.charge = 0;
    this.castT = rand(CAST_GAP[0], CAST_GAP[1]);
    this.world.sfx('wraith_cast', this.x, { vol: 0.85 });
  }

  release() {
    const w = this.world, p = w.player;
    this.telegraphing = false;
    this.charge = 0;
    this.setState('throw');
    this.anim.play('throw', true);
    let h = this.hand(HAND_THROW);
    // the hero is right in its face: let go in front of the chest instead of behind them
    if ((p.x - this.x) * this.facing < HAND_THROW.x + 8) h = { x: this.x + this.facing * 12, y: h.y };
    const ang = Math.atan2(p.y - CHEST - h.y, p.x - h.x);
    for (let i = 0; i < this.volley; i++) {
      const a = ang + (i - (this.volley - 1) / 2) * FAN;
      w.addProjectile(new Orb(w, h.x, h.y, Math.cos(a), Math.sin(a), { speed: ORB_SPEED }));
    }
    w.fx.burst(h.x, h.y, 10, { kind: 'dot', color: '150,235,255', speed: [60, 240], life: [0.2, 0.45], size: [2, 4], glow: true, angle: ang, spread: 1.2 });
    w.fx.burst(h.x, h.y, 5, { kind: 'smoke', color: '40,20,70', speed: [20, 90], life: [0.3, 0.6], size: [8, 14], alpha: 0.5, angle: ang, spread: 1.6 });
    w.lightPulse(h.x, h.y, 220, '140,230,255', 0.7, 0.25);
    w.sfx('orb_pop', h.x, { vol: 0.45, rate: 0.7 });
    this.vx = -this.facing * 45;        // the throw pushes it back a little
  }

  // ------------------------------------------------------------------ hurt / stun / death
  onHurt(hit) {
    this.anim.play('hurt', true);
    this.charge = 0;
    this.castT = Math.max(this.castT, HIT_DELAY);
    this.world.fx.burst(this.x, this.y - 60, 6, { kind: 'dot', color: '215,220,232', speed: [60, 220], life: [0.3, 0.6], size: [2, 4], grav: 900, angle: hit.dir > 0 ? -0.5 : Math.PI + 0.5, spread: 1.6 });
  }
  onBreak() {
    // the orb in its hand gutters out
    const h = this.hand(HAND_RAISED);
    this.charge = 0;
    this.setState('stunned');
    this.world.fx.burst(h.x, h.y, 10, { kind: 'smoke', color: '40,20,70', speed: [20, 120], life: [0.3, 0.7], size: [8, 16], alpha: 0.6 });
  }
  recover() {
    // after a hit or a flashbreak: an interrupted cast is lost, the next one comes later
    if (this.state === 'stunned') this.castT = Math.max(this.castT, BREAK_DELAY);
    this.telegraphing = false;
    this.charge = 0;
    if (this.aggro) { this.setState('drift'); this.castT = Math.max(this.castT, 0.5); } else this.setState('idle');
  }
  onDeath() {
    const w = this.world;
    w.fx.burst(this.x, this.y - 55, 16, { kind: 'dot', color: '215,220,232', speed: [80, 320], life: [0.4, 0.8], size: [2, 4], grav: 1000, angle: -Math.PI / 2, spread: 2.8 });
    const e = this.eye();
    w.fx.sprite({ atlas: 'fx', frames: ['coldflame_0', 'coldflame_1', 'coldflame_2', 'coldflame_3'], fps: 12, x: e.x, y: e.y + 10, add: true, scale: 0.8, vy: -40 });
    w.lightPulse(e.x, e.y, 260, '140,230,255', 0.8, 0.4);
  }

  // ------------------------------------------------------------------ drawing
  hand(pt) { return { x: this.x + pt.x * this.facing, y: this.y + pt.y }; }
  eye() {
    const e = EYES[this.anim.frame] || EYES.float_0;
    return { x: this.x + e[0] * this.facing, y: this.y + e[1] };
  }

  draw(ctx) {
    // a faint shadow on the floor shows how high it floats
    const gap = this.floorY - this.y;
    if (gap < 60) {
      ctx.save();
      ctx.globalAlpha = 0.28 * (1 - gap / 60);
      ctx.fillStyle = '#05060c';
      ctx.beginPath();
      ctx.ellipse(this.x, this.floorY - 2, 26, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    super.draw(ctx);
  }

  drawGlow(ctx) {
    super.drawGlow(ctx);       // the flashbreak glint while winding up, stun sparks
    const e = this.eye();
    const fl = 0.85 + 0.15 * Math.sin(this.age * 9) + (this.flare > 0 ? this.flare : 0);
    glow(ctx, e.x, e.y, 15 * fl, '120,225,255', 0.55);
    if (this.anim.name === 'float') glow(ctx, this.x + PALM[0] * this.facing, this.y + PALM[1], 13 * fl, '120,225,255', 0.4);
    if (this.state === 'windup') {
      // the dark orb swelling in the raised hand
      const k = ease.outCubic(this.charge), h = this.hand(HAND_RAISED);
      glow(ctx, h.x, h.y, 16 + 34 * k, '120,225,255', 0.3 + 0.45 * k);
      drawFrame(ctx, 'wraith', 'orb_' + (Math.floor(this.age * 12) % 4), h.x, h.y, { scale: 0.3 + 0.85 * k, rot: this.age * 3 });
    }
  }

  lights(L) {
    super.lights(L);
    const e = this.eye();
    L.add(e.x, e.y + 20, 150 + (this.state === 'windup' ? 80 * this.charge : 0), '140,220,255', 0.35);
  }
}

registerEnemy('wraith', 'w', Wraith);
