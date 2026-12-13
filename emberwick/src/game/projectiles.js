// Projectiles: the player's flare bolt and blade wave, and hostile shots (orbs, ground shockwaves).
import { SHOT, WAVE } from './config.js';
import { Entity } from './entity.js';
import { drawFrame, glow } from '../engine/gfx.js';
import { overlap, rand, TAU } from '../engine/util.js';

export class Projectile extends Entity {
  constructor(world, x, y) {
    super(world, x, y);
    this.anchorY = 0.5; this.gravity = 0; this.collides = false;
    this.friendly = false;            // true: belongs to the player
    this.slashable = false;           // hostile shots the blade can cut down
    this.life = 1; this.dmg = 1;
    this.isProjectile = true;
  }
}

// ---------------------------------------------------------------------------------------- flare bolt
export class Bolt extends Projectile {
  constructor(world, x, y, dx, dy, charged, dmgMul = 1) {
    super(world, x, y);
    this.friendly = true;
    this.charged = charged;
    const sp = charged ? SHOT.chargeSpeed : SHOT.speed;
    this.vx = dx * sp; this.vy = dy * sp;
    this.ang = Math.atan2(dy, dx);
    this.w = this.h = charged ? 46 : 24;
    this.life = charged ? SHOT.chargeLife : SHOT.life;
    this.dmg = (charged ? SHOT.chargeDmg : SHOT.dmg) * dmgMul;
    this.pierce = charged ? 99 : SHOT.pierce;
    this.hit = new Set();
    this.facing = dx < 0 ? -1 : 1;
  }

  update(dt) {
    this.age += dt;
    this.life -= dt;
    const w = this.world;
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vy) * dt) / 14));
    for (let i = 0; i < steps && !this.remove; i++) {
      this.x += (this.vx * dt) / steps; this.y += (this.vy * dt) / steps;
      if (w.map.solidAt(this.x, this.y)) { this.burst(true); return; }
      const res = w.playerShot(this.box, {
        dmg: this.dmg, dir: this.vx === 0 ? (w.player.facing) : Math.sign(this.vx), kx: this.charged ? 420 : 130, ky: this.charged ? -160 : 0,
        type: this.charged ? 'charged' : 'shot',
      }, this.hit);
      if (res.blocked) { this.burst(true); return; }
      if (res.hits > 0) {
        this.pierce -= res.hits;
        w.fx.sprite({ atlas: 'fx', frames: ['hit_0', 'hit_1', 'hit_2', 'hit_3'], fps: 26, x: this.x, y: this.y, add: true, scale: this.charged ? 1.4 : 0.9 });
        if (this.pierce < 0) { this.burst(false); return; }
      }
    }
    if (Math.random() < dt * 60) {
      w.fx.add({ kind: 'dot', x: this.x, y: this.y, vx: rand(-30, 30) - this.vx * 0.05, vy: rand(-30, 30) - this.vy * 0.05, life: rand(0.15, 0.35), size: this.charged ? 5 : 3, size2: 0, color: '255,190,110', glow: true });
    }
    if (this.life <= 0) this.burst(false);
  }

  burst(wall) {
    const w = this.world;
    this.remove = true;
    w.fx.sprite({ atlas: 'fx', frames: ['hit_0', 'hit_1', 'hit_2', 'hit_3'], fps: 22, x: this.x, y: this.y, add: true, scale: this.charged ? 2.0 : 0.9 });
    w.fx.burst(this.x, this.y, this.charged ? 26 : 8, { kind: 'spark', color: '255,210,140', speed: [100, this.charged ? 620 : 340], life: [0.15, 0.45], size: [2, 4], glow: true, grav: 500 });
    w.lightPulse(this.x, this.y, this.charged ? 460 : 200, '255,205,140', this.charged ? 1 : 0.5, 0.25);
    if (this.charged) {
      // the Daybreak blast: a ring of fire around the impact
      const r = SHOT.blastR;
      w.playerShot({ x: this.x - r, y: this.y - r, w: r * 2, h: r * 2 }, { dmg: SHOT.blastDmg, dir: this.facing, kx: 300, ky: -220, type: 'blast' }, new Set());
      if (w.cam.onScreen(this.x, this.y, 40)) { w.shake(9, 0.28); w.hitstop(0.05); }   // a blast far off screen must not shake or freeze the view
      w.sfx('brazier_ignite', this.x, { vol: 0.6, rate: 1.3 });
    } else if (wall) w.sfx('orb_pop', this.x, { vol: 0.35, rate: 1.4 });
  }

  drawGlow(ctx) {
    const fr = this.charged ? ['boltbig_0', 'boltbig_1'] : ['bolt_0', 'bolt_1', 'bolt_2'];
    const f = fr[Math.floor(this.age * 24) % fr.length];
    const left = this.vx < 0;
    drawFrame(ctx, 'fx', f, this.x, this.y, { rot: left ? this.ang - Math.PI : this.ang, flip: left, add: true });
    glow(ctx, this.x, this.y, this.charged ? 70 : 34, '255,200,130', 0.7);
  }
  lights(L) { L.add(this.x, this.y, this.charged ? 330 : 190, '255,200,130', this.charged ? 1 : 0.8); }
}

// ---------------------------------------------------------------------------------------- blade wave (Bellfounder's Edge)
export class BladeWave extends Projectile {
  constructor(world, x, y, dir, dmg) {
    super(world, x, y);
    this.friendly = true;
    this.vx = dir * WAVE.speed; this.facing = dir;
    this.w = WAVE.w; this.h = WAVE.h;
    this.life = WAVE.life; this.dmg = dmg;
    this.hit = new Set();
  }
  update(dt) {
    this.age += dt; this.life -= dt;
    this.x += this.vx * dt;
    const w = this.world;
    if (w.map.solidAt(this.x + this.facing * 16, this.y) || this.life <= 0) {
      this.remove = true;
      w.fx.burst(this.x, this.y, 10, { kind: 'spark', color: '255,225,160', speed: [80, 320], life: [0.15, 0.4], size: [2, 3], glow: true });
      return;
    }
    const res = w.playerShot(this.box, { dmg: this.dmg, dir: this.facing, kx: 220, ky: -80, type: 'wave' }, this.hit);
    if (res.hits > 0) w.fx.sprite({ atlas: 'fx', frames: ['hit_0', 'hit_1', 'hit_2', 'hit_3'], fps: 26, x: this.x, y: this.y, add: true });
  }
  drawGlow(ctx) {
    const f = 'wave_' + (Math.floor(this.age * 20) % 3);
    drawFrame(ctx, 'fx', f, this.x, this.y, { flip: this.facing < 0, add: true, alpha: Math.min(1, this.life / 0.15) });
  }
  lights(L) { L.add(this.x, this.y, 200, '255,215,150', 0.8); }
}

// ---------------------------------------------------------------------------------------- hostile orb
// A slow dark orb. Hurts the player on touch. The blade (or a shot) destroys it, which kindles an ember.
export class Orb extends Projectile {
  // opts: speed (default 250), dmg, life, homing (turn rate rad/s, default 0), size, atlas/frames to draw
  constructor(world, x, y, dx, dy, opts = {}) {
    super(world, x, y);
    const sp = opts.speed || 250;
    const d = Math.hypot(dx, dy) || 1;
    this.vx = (dx / d) * sp; this.vy = (dy / d) * sp;
    this.speed = sp;
    this.w = this.h = opts.size || 26;
    this.life = opts.life || 4.5;
    this.dmg = opts.dmg || 1;
    this.homing = opts.homing || 0;
    this.slashable = opts.slashable !== false;
    this.atlas = opts.atlas || 'wraith';
    this.frames = opts.frames || ['orb_0', 'orb_1', 'orb_2', 'orb_3'];
    this.scale = opts.scale || 1;
    this.passWalls = !!opts.passWalls;
    this.gravityPull = opts.gravity || 0;
  }
  update(dt) {
    this.age += dt; this.life -= dt;
    const w = this.world, p = w.player;
    if (this.homing && !p.dead) {
      const want = Math.atan2(p.cy - this.y, p.x - this.x);
      let cur = Math.atan2(this.vy, this.vx);
      let d = ((want - cur + Math.PI * 3) % TAU) - Math.PI;
      cur += Math.max(-this.homing * dt, Math.min(this.homing * dt, d));
      this.vx = Math.cos(cur) * this.speed; this.vy = Math.sin(cur) * this.speed;
    }
    this.vy += this.gravityPull * dt;
    this.x += this.vx * dt; this.y += this.vy * dt;
    if ((!this.passWalls && w.map.solidAt(this.x, this.y)) || this.life <= 0) { this.pop(false); return; }
    if (w.strikePlayer(this.box, this.dmg, this.x - Math.sign(this.vx || 1) * 10)) { this.pop(false); return; }
    if (Math.random() < dt * 24) w.fx.add({ kind: 'smoke', x: this.x, y: this.y, vx: rand(-20, 20), vy: rand(-20, 20), life: 0.4, size: 8, size2: 2, color: '40,20,70', alpha: 0.5 });
  }
  // cut down by the blade or shot down
  takeHit(hit) { this.pop(true); return 'hit'; }
  pop(byPlayer) {
    if (this.remove) return;
    this.remove = true;
    const w = this.world;
    w.fx.sprite({ atlas: 'fx', frames: ['hitcold_0', 'hitcold_1', 'hitcold_2'], fps: 20, x: this.x, y: this.y, add: true, scale: 0.7 });
    w.fx.burst(this.x, this.y, 8, { kind: 'dot', color: '150,235,255', speed: [60, 240], life: [0.2, 0.45], size: [2, 4], glow: true });
    w.sfx('orb_pop', this.x, { vol: 0.5 });
  }
  drawGlow(ctx) {
    const f = this.frames[Math.floor(this.age * 12) % this.frames.length];
    drawFrame(ctx, this.atlas, f, this.x, this.y, { rot: this.age * 2.2, scale: this.scale });
    glow(ctx, this.x, this.y, this.w * 1.3, '120,225,255', 0.5);
  }
  lights(L) { L.add(this.x, this.y, 90, '120,220,255', 0.45); }
}

// ---------------------------------------------------------------------------------------- ground shockwave
// Runs along the floor, hurts on touch, dies at walls and ledges. Jump over it.
export class Shock extends Projectile {
  constructor(world, x, y, dir, opts = {}) {
    super(world, x, y);
    this.anchorY = 1;
    this.facing = dir;
    this.vx = dir * (opts.speed || 460);
    this.w = opts.w || 56; this.h = opts.h || 44;
    this.life = opts.life || 0.9;
    this.dmg = opts.dmg || 1;
  }
  update(dt) {
    this.age += dt; this.life -= dt;
    this.x += this.vx * dt;
    const w = this.world, m = w.map;
    if (this.life <= 0 || m.wallAhead(this.x, this.y, this.facing, 20, 30) || !m.groundAhead(this.x, this.y, this.facing, 8)) { this.remove = true; return; }
    w.strikePlayer(this.box, this.dmg, this.x - this.facing * 20);
    if (Math.random() < dt * 40) w.fx.add({ kind: 'rect', x: this.x + rand(-20, 20), y: this.y - 4, vx: rand(-60, 60), vy: rand(-260, -80), life: 0.4, size: rand(3, 6), color: '60,70,95', grav: 1400, spin: 8 });
  }
  draw(ctx) {
    const f = 'shock_' + (Math.floor(this.age * 14) % 3);
    drawFrame(ctx, 'fx', f, this.x, this.y + 4, { flip: this.facing < 0, alpha: Math.min(1, this.life / 0.2) });
  }
  drawGlow(ctx) { glow(ctx, this.x, this.y - 18, 46, '120,225,255', 0.35); }
  lights(L) { L.add(this.x, this.y - 20, 110, '120,220,255', 0.4); }
}

export { overlap };
