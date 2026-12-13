// Base classes: Entity (anything in the world) and Enemy (shared hurt / stun / telegraph / death behaviour).
import { FLASHBREAK } from './config.js';
import { Anim, drawFrame, glow } from '../engine/gfx.js';
import { rand, TAU } from '../engine/util.js';

export class Entity {
  constructor(world, x, y) {
    this.world = world;
    this.x = x; this.y = y;            // x = centre. y = feet when anchorY is 1 (walkers, objects), box centre when anchorY is 0.5 (flyers)
    this.vx = 0; this.vy = 0;
    this.w = 30; this.h = 60;          // collision / hurt box size
    this.anchorY = 1;
    this.facing = 1;                   // 1 = right, -1 = left
    this.gravity = 2500; this.maxFall = 1150;
    this.collides = true;              // tile collision through map.moveBody (feet-anchored bodies only)
    this.onGround = false; this.hitWall = 0; this.hitCeil = false; this.ground = null; this.dropThrough = false;
    this.remove = false;               // set true to be deleted at the end of the frame
    this.age = 0;
    this.z = 0;                        // draw order within its list (higher = later = in front)
  }
  get box() { return { x: this.x - this.w / 2, y: this.y - this.h * this.anchorY, w: this.w, h: this.h }; }
  get cy() { return this.y - this.h * (this.anchorY - 0.5); }     // vertical centre of the box
  get top() { return this.y - this.h * this.anchorY; }

  // Gravity + movement. Feet-anchored bodies collide with tiles; others just integrate.
  physics(dt) {
    if (this.gravity) this.vy = Math.min(this.vy + this.gravity * dt, this.maxFall);
    if (this.collides && this.anchorY === 1) this.world.map.moveBody(this, dt);
    else { this.x += this.vx * dt; this.y += this.vy * dt; }
  }
  update(dt) { this.age += dt; }
  draw(ctx) {}          // normal pass (gets darkened by the lighting overlay)
  drawGlow(ctx) {}      // emissive pass, after lighting: eyes, flames, anything that should shine in the dark
  lights(L) {}          // L.add(x, y, radius, 'r,g,b', intensity 0..1)
  distToPlayer() { const p = this.world.player; return Math.hypot(p.x - this.x, p.cy - this.cy); }
  dxToPlayer() { return this.world.player.x - this.x; }
  facePlayer() { this.facing = this.world.player.x >= this.x ? 1 : -1; }
}

// ------------------------------------------------------------------------------------------------
// Enemy. Subclasses set stats in the constructor, define `this.anim = new Anim(atlas, defs)` and implement think(dt).
//
//   takeHit(hit)   hit = {dmg, dir (+1/-1 push direction), kx, ky, type: 'slash'|'shot'|'charged'|'wave'|'pogo'|'blast', heavy}
//                  returns 'hit', 'block' or 'ignore'. Override blocks(hit) to make a shield.
//   telegraphing   set true during an attack wind-up. A player shot that lands while it is true causes a FLASHBREAK:
//                  the enemy is stunned (this.stun seconds) and takes double blade damage. The base class draws the cyan warning.
//   contact        damage dealt when the player touches the body (0 = harmless). Stunned enemies never deal contact damage.
//   strike(box, dmg)   hurts the player if their box overlaps the given world-space box. Use it for attack hitboxes.
const CONTACT_GRACE = 0.4;     // seconds after being struck during which an enemy's touch does not hurt

export class Enemy extends Entity {
  constructor(world, x, y) {
    super(world, x, y);
    this.isEnemy = true;
    this.hp = 6; this.maxHp = 6;
    this.contact = 1;
    this.weight = 1;                   // knockback divisor: 1 = normal, 3 = heavy, Infinity = immovable
    this.embers = 2;                   // ember motes dropped on death (ammunition)
    this.healChance = 0.06;            // chance to drop a tallow candle when the player is hurt
    this.state = 'idle'; this.st = 0;
    this.flash = 0;                    // white hit flash timer
    this.hitstun = 0; this.hitstunTime = 0.2;
    this.stun = 0;                     // flashbreak stun timer
    this.telegraphing = false;
    this.noBreak = false;              // true: cannot be flashbroken
    this.invuln = 0;
    this.dead = false;
    this.anim = null;
    this.spriteDy = 0;                 // extra sprite offset (logical px) if the art origin needs nudging
    this.spriteScale = 1;
    this.glowEyes = null;              // optional {dx, dy, r} cold eye glow drawn in the emissive pass
    this.aggro = false;
    this.home = { x, y };
    this.sleepRange = 1100;            // enemies further than this from the camera centre do not think
  }

  setState(s) { this.state = s; this.st = 0; }
  // True for CONTACT_GRACE seconds after a blow landed on it: its touch does not hurt (enemies that run their own
  // contact damage check this too).
  get struckRecently() { return this.age - (this.lastHitAge ?? -9) < CONTACT_GRACE; }

  blocks(hit) { return false; }
  onBlock(hit) {}
  onHurt(hit) {}
  onBreak() {}
  onDeath(hit) {}

  takeHit(hit) {
    if (this.dead || this.invuln > 0) return 'ignore';
    if (this.blocks(hit)) { this.onBlock(hit); return 'block'; }
    let dmg = hit.dmg;
    // a flashbreak opens the enemy to the BLADE: only blade hits are doubled
    if (this.stun > 0 && (hit.type === 'slash' || hit.type === 'pogo' || hit.type === 'wave')) dmg *= FLASHBREAK.dmgMul;
    this.lastHitAge = this.age;
    this.hp -= dmg;
    this.flash = 0.13;
    this.aggro = true;
    const k = 1 / this.weight;
    if (k > 0) {
      this.vx = hit.dir * (hit.kx || 0) * k;
      if (hit.ky && this.gravity) this.vy = hit.ky * k;
    }
    if (this.stun <= 0) this.hitstun = this.hitstunTime;
    this.onHurt(hit);
    this.world.onEnemyHit(this, hit, dmg);
    if (this.hp <= 0) this.die(hit);
    return 'hit';
  }

  // Called by a player shot that connects. Returns true when the enemy was in a wind-up and got broken.
  tryFlashbreak() {
    if (this.dead || !this.telegraphing || this.noBreak) return false;
    this.telegraphing = false;
    this.stun = FLASHBREAK.stun * (this.breakMul || 1);
    this.hitstun = 0;
    this.vx *= 0.2;
    this.onBreak();
    return true;
  }

  die(hit) {
    if (this.dead) return;
    this.dead = true; this.remove = true;
    this.onDeath(hit);
    this.world.onEnemyKilled(this, hit);
  }

  // Hurt the player if they overlap a world-space box {x,y,w,h}. Returns true if damage landed.
  strike(box, dmg = 1) { return this.world.strikePlayer(box, dmg, this.x); }
  // Box in front of the enemy: reach forward from the body centre, vertical span relative to the feet/centre y.
  frontBox(reach, y0, y1, back = 0) {
    const x0 = this.facing > 0 ? this.x - back : this.x - reach;
    return { x: x0, y: this.y + y0, w: reach + back, h: y1 - y0 };
  }

  awake() {
    const c = this.world.cam;
    return Math.abs(this.x - (c.x + c.w / 2)) < this.sleepRange && Math.abs(this.cy - (c.y + c.h / 2)) < 760;
  }

  think(dt) {}                          // AI: set vx/vy, state, telegraphing, call strike()

  update(dt) {
    this.age += dt; this.st += dt;
    if (this.flash > 0) this.flash -= dt;
    if (this.invuln > 0) this.invuln -= dt;
    if (!this.awake() && !this.aggro) { if (this.anim) this.anim.update(dt); return; }
    if (this.stun > 0) {
      this.stun -= dt;
      this.telegraphing = false;
      this.vx *= Math.exp(-8 * dt);
      if (this.anchorY !== 1 || !this.gravity) this.vy *= Math.exp(-6 * dt);
      this.stunned(dt);
      this.physics(dt);
      if (this.stun <= 0) this.recover();
    } else if (this.hitstun > 0) {
      this.hitstun -= dt;
      this.telegraphing = false;
      this.vx *= Math.exp(-6 * dt);
      if (this.anchorY !== 1 || !this.gravity) this.vy *= Math.exp(-6 * dt);
      this.physics(dt);
      if (this.hitstun <= 0) this.recover();
    } else {
      this.think(dt);
      this.physics(dt);
    }
    if (this.anim) this.anim.update(dt);
    // contact damage, except just after the hero struck it (a sword lunge carries the hero into its target)
    if (this.contact > 0 && this.stun <= 0 && !this.dead && !this.struckRecently) this.strike(this.box, this.contact);
    // fell out of the world
    if (this.y > this.world.map.pxH + 400) { this.remove = true; this.dead = true; }
  }

  stunned(dt) { if (this.anim && this.anim.defs.stun) this.anim.play('stun'); else if (this.anim && this.anim.defs.hurt) this.anim.play('hurt'); }
  recover() { this.setState('idle'); }

  // Default sprite draw: flip to facing, white hit flash, pulsing cyan tint while telegraphing, shake + stars while stunned.
  draw(ctx) {
    if (!this.anim) return;
    let flash = this.flash > 0 ? Math.min(1, this.flash / 0.08) : 0;
    let color = '#fff';
    let dx = 0;
    if (flash <= 0 && this.telegraphing) { flash = 0.28 + 0.28 * Math.sin(this.age * 38); color = '#aef4ff'; }
    if (this.stun > 0) { dx = Math.sin(this.age * 60) * 1.6; if (flash <= 0) { flash = 0.22 + 0.12 * Math.sin(this.age * 20); color = '#ffe6a8'; } }
    this.anim.draw(ctx, this.x + dx, this.y + this.spriteDy, { flip: this.facing < 0, flash, flashColor: color, scale: this.spriteScale, rot: this.rot || 0 });
  }

  drawGlow(ctx) {
    if (this.glowEyes) {
      const e = this.glowEyes;
      glow(ctx, this.x + e.dx * this.facing, this.y + e.dy, e.r, e.color || '120,235,255', (e.a || 0.5) * (0.8 + 0.2 * Math.sin(this.age * 5)));
    }
    if (this.telegraphing) {
      // warning glint above the enemy: the cue to shoot for a flashbreak
      const gx = this.x, gy = this.top - 14;
      const s = 0.7 + 0.3 * Math.sin(this.age * 30);
      glow(ctx, gx, gy, 26 * s, '170,245,255', 0.9);
      drawFrame(ctx, 'fx', 'flashbreak_0', gx, gy, { scale: 0.16 * s, add: true, alpha: 0.9, rot: this.age * 3 });
    }
    if (this.stun > 0) {
      // orbiting sparks: this enemy is open, hit it with the blade
      for (let i = 0; i < 3; i++) {
        const a = this.age * 5 + (i * TAU) / 3;
        glow(ctx, this.x + Math.cos(a) * 22, this.top - 10 + Math.sin(a) * 7, 9, '255,225,150', 0.9);
      }
    }
  }

  lights(L) {
    if (this.telegraphing) L.add(this.x, this.cy, 90, '140,230,255', 0.5);
  }

  // Handy for subclasses.
  playerInFront(range, height = 90) {
    const p = this.world.player;
    const dx = (p.x - this.x) * this.facing;
    return dx > -10 && dx < range && Math.abs(p.cy - this.cy) < height;
  }
  canSeePlayer(range) {
    const p = this.world.player;
    if (p.dead) return false;
    if (Math.abs(p.x - this.x) > range || Math.abs(p.cy - this.cy) > range * 0.75) return false;
    return this.world.map.los(this.x, this.cy, p.x, p.cy);
  }
}

// Registry so levels can spawn enemies by marker character or by name.
export const ENEMIES = {};          // name -> class
export const ENEMY_MARKERS = {};    // map marker char -> name
export function registerEnemy(name, marker, cls) { ENEMIES[name] = cls; if (marker) ENEMY_MARKERS[marker] = name; if (!Object.prototype.hasOwnProperty.call(cls, 'typeName')) cls.typeName = name; }

export { Anim, rand };
