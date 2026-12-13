// World objects: lamps (checkpoints), breakables, pickups, relic caches, the exit gate, moving / crumbling platforms,
// pendulums, braziers, hint zones and plain decor. All are feet-anchored (x = centre, y = bottom) unless noted.
import { TILE } from './config.js';
import { Entity } from './entity.js';
import { drawFrame, frameSize, glow, assets } from '../engine/gfx.js';
import { chance, overlap, rand, TAU } from '../engine/util.js';

export class Obj extends Entity {
  constructor(world, x, y) {
    super(world, x, y);
    this.gravity = 0; this.collides = false;
    this.isObject = true;
    this.hittable = false;      // true: player attacks and shots reach onHit()
  }
  // return 'hit' (struck, counts for pogo), 'block', or 'ignore'
  onHit(hit) { return 'ignore'; }
}

// ------------------------------------------------------------------------------------------ lamp
export class Lamp extends Obj {
  constructor(world, x, y, opts = {}) {
    super(world, x, y);
    this.atlas = world.theme.props;
    this.lit = false;
    this.hittable = true;
    this.isLamp = true;
    this.id = opts.id || 0;
    const s = frameSize(this.atlas, 'lamp_off');
    this.w = Math.max(40, s.w * 0.9); this.h = s.h;
    this.headY = s.h * (world.theme.lampHead || 0.84);
    this.pulse = 0;
    this.hidden = !!opts.hidden;
  }
  onHit(hit) {
    // a shot that flew on past the edge of the screen must not light (and move the checkpoint to) a lamp the player cannot see
    if (!this.world.cam.onScreen(this.x, this.y - this.headY, 0)) return 'ignore';
    if (!this.lit) { this.light(); return 'hit'; }
    this.pulse = 0.25;
    return 'hit';
  }
  light(silent = false) {
    this.lit = true; this.pulse = 1;
    const w = this.world;
    if (silent) return;
    const hx = this.x, hy = this.y - this.headY;
    w.setCheckpoint(this);
    w.player.refill();
    w.sfx('lamp_light', this.x, { vol: 0.9 });
    w.sfx('checkpoint_bell', this.x, { vol: 0.6 });
    w.fx.burst(hx, hy, 34, { kind: 'dot', color: '255,200,120', speed: [60, 420], life: [0.4, 1.1], size: [2, 5], glow: true, grav: -60, drag: 1.5 });
    w.fx.burst(hx, hy, 16, { kind: 'spark', color: '255,235,180', speed: [200, 560], life: [0.2, 0.5], size: [2, 3], glow: true });
    w.lightPulse(hx, hy, 620, '255,205,140', 1, 0.6);
    w.shake(3, 0.2);
    w.onLampLit(this);
  }
  update(dt) {
    this.age += dt;
    if (this.pulse > 0) this.pulse -= dt * 1.4;
    if (this.lit && chance(dt * 5)) {
      this.world.fx.add({ kind: 'dot', x: this.x + rand(-6, 6), y: this.y - this.headY, vx: rand(-14, 14), vy: rand(-70, -30), life: rand(0.6, 1.3), size: rand(1.5, 3), size2: 0, color: '255,190,110', glow: true });
    }
  }
  draw(ctx) { drawFrame(ctx, this.atlas, this.lit ? 'lamp_on' : 'lamp_off', this.x, this.y); }
  drawGlow(ctx) {
    if (!this.lit) return;
    const fl = 0.9 + 0.1 * Math.sin(this.age * 11) + 0.05 * Math.sin(this.age * 27);
    glow(ctx, this.x, this.y - this.headY, (70 + this.pulse * 90) * fl, '255,190,110', 0.75);
    glow(ctx, this.x, this.y - this.headY, 22 * fl, '255,240,200', 0.9);
  }
  lights(L) {
    if (!this.lit) return;
    const fl = 0.94 + 0.06 * Math.sin(this.age * 11);
    L.add(this.x, this.y - this.headY, (460 + this.pulse * 220) * fl, '255,198,130', 1);
  }
}

// ------------------------------------------------------------------------------------------ breakables
const BREAK_DEFS = {
  crate: { frame: 'crate', sfx: 'break_wood', color: '120,90,60', debris: ['debris_0', 'debris_3'] },
  barrel: { frame: 'barrel', sfx: 'break_wood', color: '110,84,58', debris: ['debris_0', 'debris_3'] },
  urn: { frame: 'urn', sfx: 'break_urn', color: '130,140,150', debris: ['debris_2', 'debris_1'] },
};
export class Breakable extends Obj {
  constructor(world, x, y, kind = 'crate') {
    super(world, x, y);
    this.kind = kind; this.def = BREAK_DEFS[kind] || BREAK_DEFS.crate;
    const s = frameSize('common', this.def.frame);
    this.w = s.w * 0.9; this.h = s.h;
    this.hittable = true;
    this.flash = 0;
  }
  onHit(hit) {
    const w = this.world;
    this.remove = true;
    w.sfx(this.def.sfx, this.x, { vol: 0.7 });
    w.fx.burst(this.x, this.y - this.h / 2, 9, { kind: 'frame', atlas: 'common', frames: this.def.debris, speed: [120, 420], life: [0.5, 0.9], size: [0.7, 1.2], size2: 1, grav: 1500, spin: 12, angle: -Math.PI / 2, spread: 2.6 });
    w.fx.burst(this.x, this.y - this.h / 2, 6, { kind: 'smoke', color: '150,150,170', speed: [20, 90], life: [0.3, 0.6], size: [10, 20], alpha: 0.35 });
    w.dropLoot(this.x, this.y - this.h / 2, { embers: chance(0.7) ? (chance(0.3) ? 2 : 1) : 0, heal: 0.16 });
    w.stats.broken = (w.stats.broken || 0) + 1;
    return 'hit';
  }
  draw(ctx) { drawFrame(ctx, 'common', this.def.frame, this.x, this.y); }
}

// ------------------------------------------------------------------------------------------ pickups
export class EmberMote extends Obj {
  constructor(world, x, y) {
    super(world, x, y);
    this.anchorY = 0.5; this.w = this.h = 18;
    const a = rand(-Math.PI, 0);
    this.vx = Math.cos(a) * rand(120, 300); this.vy = Math.sin(a) * rand(160, 380);
    this.delay = rand(0.3, 0.5);
  }
  update(dt) {
    const p = this.world.player;
    if (this.rest) {                    // placed by the level: waits until the player comes near
      this.bob = (this.bob || 0) + dt;
      if (Math.hypot(p.x - this.x, p.cy - this.y) > 150) return;
      this.rest = false; this.age = this.delay;
    }
    this.age += dt;
    if (this.age < this.delay) {
      this.vy += 700 * dt; this.vx *= Math.exp(-3 * dt);
    } else {
      const dx = p.x - this.x, dy = p.cy - this.y, d = Math.hypot(dx, dy) || 1;
      const sp = Math.min(1500, 400 + (this.age - this.delay) * 2600);
      this.vx += ((dx / d) * sp - this.vx) * Math.min(1, dt * 12);
      this.vy += ((dy / d) * sp - this.vy) * Math.min(1, dt * 12);
      if (d < 30 && !p.dead) {
        this.remove = true;
        p.addEmbers(1);
        this.world.sfx('ember_pickup', this.x, { vol: 0.5, minGap: 0.05, rate: 1 + Math.random() * 0.3 });
        this.world.fx.burst(p.x, p.cy, 4, { kind: 'dot', color: '255,200,120', speed: [40, 140], life: [0.15, 0.3], size: [2, 3], glow: true });
        return;
      }
    }
    this.x += this.vx * dt; this.y += this.vy * dt;
    if (this.age > 8) this.remove = true;
  }
  drawGlow(ctx) {
    glow(ctx, this.x, this.y, 13 + Math.sin(this.age * 20) * 2, '255,180,90', 0.95);
    glow(ctx, this.x, this.y, 5, '255,245,220', 1);
  }
  lights(L) { L.add(this.x, this.y, 60, '255,190,110', 0.5); }
}

export class Tallow extends Obj {
  constructor(world, x, y, pop = false) {
    super(world, x, y);
    this.w = 30; this.h = 40;
    this.gravity = 1600; this.collides = true;
    if (pop) { this.vy = -420; this.vx = rand(-80, 80); }
  }
  update(dt) {
    this.age += dt;
    this.physics(dt);
    if (this.onGround) this.vx = 0;
    const p = this.world.player;
    if (this.age > 0.35 && !p.dead && overlap(this.box, p.box)) {
      this.remove = true;
      if (p.hp < p.maxHp) p.heal(1); else p.addEmbers(2);
      this.world.sfx('heal_pickup', this.x, { vol: 0.7 });
      this.world.fx.burst(this.x, this.y - 20, 14, { kind: 'dot', color: '255,225,160', speed: [40, 200], life: [0.3, 0.7], size: [2, 4], glow: true, grav: -120 });
      this.world.toast(p.hp >= p.maxHp ? null : null);
    }
    if (this.y > this.world.map.pxH + 200) this.remove = true;
  }
  draw(ctx) { drawFrame(ctx, 'common', 'tallow', this.x, this.y + Math.sin(this.age * 3) * 1.5); }
  drawGlow(ctx) { glow(ctx, this.x, this.y - 34, 22 + Math.sin(this.age * 12) * 2, '255,200,120', 0.8); }
  lights(L) { L.add(this.x, this.y - 30, 110, '255,200,130', 0.7); }
}

// ------------------------------------------------------------------------------------------ relic cache
export const RELICS = {
  horn: { name: 'Powder Horn', frame: 'relic_horn', text: 'Hold {shoot} to charge a Daybreak shot. Release to fire. It burns 2 embers.' },
  mantle: { name: 'Mothwing Mantle', frame: 'relic_mantle', text: 'Press {jump} again in the air to leap a second time.' },
  edge: { name: "Bellfounder's Edge", frame: 'relic_edge', text: 'The third blow of your combo throws a blade of fire.' },
};
export class RelicCache extends Obj {
  constructor(world, x, y, relic) {
    super(world, x, y);
    this.relic = relic;
    this.atlas = world.theme.props;
    this.w = 70; this.h = 90;
    this.taken = !!world.run.relics[relic];
  }
  update(dt) {
    this.age += dt;
    const p = this.world.player;
    if (!this.taken && !p.dead && p.onGround && overlap(this.box, p.box)) {
      this.taken = true;
      this.world.grantRelic(this.relic, this);
    }
    if (!this.taken && chance(dt * 6)) {
      this.world.fx.add({ kind: 'dot', x: this.x + rand(-20, 20), y: this.y - rand(40, 90), vx: rand(-10, 10), vy: rand(-50, -20), life: rand(0.6, 1.2), size: 2.5, size2: 0, color: '255,215,150', glow: true });
    }
  }
  draw(ctx) { drawFrame(ctx, this.atlas, 'cache', this.x, this.y); }
  drawGlow(ctx) {
    if (this.taken) return;
    const by = this.y - 92 + Math.sin(this.age * 2.4) * 6;
    glow(ctx, this.x, by, 60, '255,205,130', 0.55);
    drawFrame(ctx, 'common', RELICS[this.relic].frame, this.x, by + 28);
  }
  lights(L) { if (!this.taken) L.add(this.x, this.y - 80, 230, '255,205,140', 0.9); }
}

// ------------------------------------------------------------------------------------------ exit gate
export class Gate extends Obj {
  constructor(world, x, y) {
    super(world, x, y);
    this.atlas = world.theme.props;
    const s = frameSize(this.atlas, 'gate');
    this.w = Math.min(120, s.w * 0.5); this.h = Math.min(180, s.h * 0.7);
    this.near = false;
  }
  update(dt) {
    this.age += dt;
    const p = this.world.player;
    this.near = !p.dead && overlap(this.box, p.box);
    if (this.near && p.onGround && p.control && this.world.input.pressed('up')) this.world.completeStage();
  }
  draw(ctx) { drawFrame(ctx, this.atlas, 'gate', this.x, this.y); }
  drawGlow(ctx) { if (this.near) { const p = this.world.player; this.world.prompt(p.x, p.top - 26, '{up}  Enter'); } }
}

// ------------------------------------------------------------------------------------------ moving platform
// Glides between two points. Bodies standing on it are carried.
export class Mover extends Obj {
  // x,y = top-left corner of the platform's start position (pixels); w in pixels; dx,dy = travel in pixels; time = seconds per one-way trip
  constructor(world, x, y, w, dx, dy, time = 3, phase = 0) {
    super(world, x, y);
    this.x0 = x; this.y0 = y; this.dx = dx; this.dy = dy; this.w = w; this.h = 26;
    this.time = time; this.t = phase * time * 2;
    this.dyn = { x, y, w, h: this.h, vx: 0, vy: 0, active: true, owner: this };
    world.map.dynamic.push(this.dyn);
  }
  update(dt) {
    this.age += dt; this.t += dt;
    const k = (1 - Math.cos((this.t / this.time) * Math.PI)) / 2;       // eased ping-pong 0..1..0
    const nx = this.x0 + this.dx * k, ny = this.y0 + this.dy * k;
    const mx = nx - this.dyn.x, my = ny - this.dyn.y;
    this.dyn.vx = mx / dt; this.dyn.vy = my / dt;
    // carry riders
    for (const b of this.world.bodies()) {
      if (b.ground === this.dyn) { b.x += mx; b.y += my; }
    }
    this.dyn.x = nx; this.dyn.y = ny;
    this.x = nx + this.w / 2; this.y = ny + this.h;
  }
  draw(ctx) {
    const s = frameSize('common', 'plat_move');
    drawFrame(ctx, 'common', 'plat_move', this.dyn.x + this.w / 2, this.dyn.y + s.h - 4, { sx: this.w / s.w });
  }
}

// ------------------------------------------------------------------------------------------ crumbling slab
export class Crumble extends Obj {
  // x,y = top-left corner (pixels). Two tiles wide.
  constructor(world, x, y) {
    super(world, x, y);
    this.w = TILE * 2; this.h = 24;
    this.dyn = { x, y, w: this.w, h: this.h, vx: 0, vy: 0, active: true, owner: this };
    world.map.dynamic.push(this.dyn);
    this.state = 'idle'; this.t = 0;
    this.x = x + this.w / 2; this.y = y + this.h;
  }
  update(dt) {
    this.age += dt; this.t += dt;
    const w = this.world;
    if (this.state === 'idle') {
      for (const b of w.bodies()) if (b.ground === this.dyn && b === w.player) { this.state = 'shake'; this.t = 0; w.sfx('gargoyle_wake', this.x, { vol: 0.35, rate: 1.5 }); }
    } else if (this.state === 'shake') {
      if (this.t > 0.5) {
        this.state = 'gone'; this.t = 0; this.dyn.active = false;
        w.sfx('stone_slam', this.x, { vol: 0.4, rate: 1.3 });
        w.fx.burst(this.x, this.dyn.y + 10, 10, { kind: 'frame', atlas: 'common', frames: ['debris_1'], speed: [40, 200], life: [0.6, 1.0], size: [0.8, 1.4], size2: 1, grav: 1600, spin: 10, angle: Math.PI / 2, spread: 2 });
      }
    } else if (this.state === 'gone') {
      if (this.t > 3.2) { this.state = 'idle'; this.dyn.active = true; this.t = 0; }
    }
  }
  draw(ctx) {
    if (this.state === 'gone') { if (this.t > 2.7) drawFrame(ctx, 'common', 'crumble_0', this.x, this.dyn.y + this.h, { alpha: (this.t - 2.7) / 0.5 }); return; }
    const sh = this.state === 'shake' ? Math.sin(this.age * 70) * 2 : 0;
    drawFrame(ctx, 'common', this.state === 'shake' ? (this.t > 0.25 ? 'crumble_2' : 'crumble_1') : 'crumble_0', this.x + sh, this.dyn.y + this.h);
  }
}

// ------------------------------------------------------------------------------------------ pendulum
// Swings from a pivot. The bob hurts on touch. The blade can pogo off it.
export class Pendulum extends Obj {
  constructor(world, px, py, length = 260, amp = 1.0, period = 2.6, phase = 0) {
    super(world, px, py);
    this.px = px; this.py = py; this.len = length; this.amp = amp; this.period = period; this.phase = phase;
    this.anchorY = 0.5; this.w = 54; this.h = 54;
    this.hittable = true;
    this.ang = 0;
  }
  onHit(hit) { return hit.type === 'pogo' ? 'hit' : 'block'; }
  update(dt) {
    this.age += dt;
    this.ang = Math.sin(((this.age / this.period) + this.phase) * TAU) * this.amp;
    this.x = this.px + Math.sin(this.ang) * this.len;
    this.y = this.py + Math.cos(this.ang) * this.len;
    this.world.strikePlayer(this.box, 1, this.x - Math.sign(Math.cos(((this.age / this.period) + this.phase) * TAU)) * 20);
  }
  draw(ctx) {
    const s = frameSize(this.world.theme.props, 'pendulum');
    drawFrame(ctx, this.world.theme.props, 'pendulum', this.px, this.py, { rot: -this.ang, scale: (this.len + 30) / s.h });
  }
}

// ------------------------------------------------------------------------------------------ brazier (boss arena)
export class Brazier extends Obj {
  constructor(world, x, y) {
    super(world, x, y);
    this.w = 64; this.h = 110;
    this.lit = false; this.hittable = true; this.isBrazier = true;
    this.pulse = 0;
  }
  onHit(hit) {
    if (!this.lit) { this.ignite(); return 'hit'; }
    // a lit brazier has nothing more to give a shot: let it fly on to the boss. The blade still strikes it (the plunge bounces).
    return hit.type === 'slash' || hit.type === 'pogo' ? 'hit' : 'ignore';
  }

  ignite(silent) {
    if (this.lit) return;
    this.lit = true; this.pulse = 1;
    if (silent) return;
    const w = this.world;
    w.sfx('brazier_ignite', this.x, { vol: 0.9 });
    w.fx.burst(this.x, this.y - 100, 26, { kind: 'dot', color: '255,190,110', speed: [60, 380], life: [0.4, 1.0], size: [2, 5], glow: true, grav: -200 });
    w.lightPulse(this.x, this.y - 100, 560, '255,200,130', 1, 0.5);
    if (w.onBrazier) w.onBrazier(this, true);
  }
  snuff() {
    if (!this.lit) return;
    this.lit = false;
    const w = this.world;
    w.fx.burst(this.x, this.y - 100, 12, { kind: 'smoke', color: '60,60,80', speed: [20, 110], life: [0.6, 1.2], size: [12, 26], alpha: 0.6, grav: -120 });
    if (w.onBrazier) w.onBrazier(this, false);
  }
  update(dt) {
    this.age += dt;
    if (this.pulse > 0) this.pulse -= dt;
    if (this.lit && chance(dt * 14)) this.world.fx.add({ kind: 'dot', x: this.x + rand(-16, 16), y: this.y - 96, vx: rand(-20, 20), vy: rand(-140, -60), life: rand(0.5, 1.1), size: rand(2, 4), size2: 0, color: '255,180,90', glow: true });
  }
  draw(ctx) { drawFrame(ctx, 'arena', this.lit ? 'brazier_on' : 'brazier_off', this.x, this.y); }
  drawGlow(ctx) {
    if (!this.lit) return;
    const fl = 0.9 + 0.1 * Math.sin(this.age * 13);
    glow(ctx, this.x, this.y - 104, (100 + this.pulse * 80) * fl, '255,180,95', 0.8);
  }
  lights(L) { if (this.lit) L.add(this.x, this.y - 100, 400 * (0.95 + 0.05 * Math.sin(this.age * 12)), '255,196,128', 1); }
}

// ------------------------------------------------------------------------------------------ hint zone
// While the player stands inside, a line of help text shows at the bottom of the screen. {jump} {slash} {shoot} {dash} {up} {down} become key names.
export class Hint extends Obj {
  constructor(world, x, y, w, h, text, opts = {}) {
    super(world, x, y);
    this.anchorY = 0; this.w = w; this.h = h; this.text = text;
    this.once = !!opts.once; this.seen = false; this.needs = opts.needs || null;
  }
  get box() { return { x: this.x, y: this.y, w: this.w, h: this.h }; }
  update(dt) {
    const p = this.world.player;
    if (this.needs && !this.world.run.relics[this.needs]) return;
    if (overlap(this.box, p.box)) { this.world.showHint(this.text); this.seen = true; }
  }
}

// ------------------------------------------------------------------------------------------ decor
export class Decor {
  // layer: 'back' (behind actors) or 'front' (in front). parallax 1 = moves with the world.
  constructor(atlas, frame, x, y, opts = {}) {
    this.atlas = atlas; this.frame = frame; this.x = x; this.y = y;
    this.layer = opts.layer || 'back';
    this.flip = !!opts.flip; this.scale = opts.scale || 1; this.alpha = opts.alpha === undefined ? 1 : opts.alpha;
    this.rot = opts.rot || 0; this.spin = opts.spin || 0;        // spin: radians per second (gears)
    this.swing = opts.swing || 0; this.swingRate = opts.swingRate || 1.4;   // swing: radians amplitude (bells, chains)
    this.dark = opts.dark || 0;                                  // 0..1 extra darkening so it sits further back
    const s = frameSize(atlas, frame);
    this.halfW = (Math.max(s.w, s.h) * this.scale) / 2 + 20;
    this.phase = (x * 0.013) % 6.28;
  }
  draw(ctx, time) {
    let rot = this.rot + this.spin * time;
    if (this.swing) rot += Math.sin(time * this.swingRate + this.phase) * this.swing;
    drawFrame(ctx, this.atlas, this.frame, this.x, this.y, { flip: this.flip, scale: this.scale, alpha: this.alpha, rot, flash: this.dark, flashColor: '#070912' });
  }
}

export { assets };
