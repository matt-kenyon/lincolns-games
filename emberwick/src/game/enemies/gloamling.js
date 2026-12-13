// Gloamling: the basic shambling shadow. Walks its patch, notices the Lamplighter, closes in, rears back (the telegraph)
// and lunges with its claws. Marker 'g'. A second marker 'r' places a buried one that claws up out of the ground as an ambush.
//
// This file is the REFERENCE for how an Emberwick enemy is written: stats in the constructor, a small state machine in think(),
// `telegraphing = true` during the wind-up so a well-timed shot flashbreaks it, strike() for the attack hitbox.
import { Enemy, registerEnemy } from '../entity.js';
import { Anim } from '../../engine/gfx.js';
import { approach, chance, rand } from '../../engine/util.js';

const ANIMS = {
  walk: ['walk', 6, 7, true],
  idle: { frames: ['walk_0'], fps: 1 },
  windup: { frames: ['attack_0'], fps: 1 },
  lunge: { frames: ['attack_1', 'attack_2'], fps: 11, loop: false },
  recover: { frames: ['attack_3'], fps: 1 },
  hurt: { frames: ['hurt_0'], fps: 1 },
  stun: { frames: ['hurt_0'], fps: 1 },
  rise: { frames: ['rise_0', 'rise_1', 'rise_2'], fps: 6, loop: false },
};

export class Gloamling extends Enemy {
  constructor(world, x, y, opts = {}) {
    super(world, x, y);
    this.w = 40; this.h = 96;
    this.hp = this.maxHp = 6;
    this.contact = 1; this.embers = 2; this.weight = 1;
    this.speed = 84 + rand(-8, 10);
    this.facing = opts.dir || (chance(0.5) ? 1 : -1);
    this.anim = new Anim('gloamling', ANIMS);
    this.glowEyes = { dx: 26, dy: -94, r: 13, a: 0.55 };
    this.lost = 0;
    if (opts.ch === 'r' || opts.buried) {
      this.setState('buried');
      this.invuln = 1e9; this.contact = 0; this.hidden = true;
    } else this.setState('patrol');
    this.anim.play('walk');
  }

  recover() { this.setState('chase'); }
  onHurt() { this.anim.play('hurt', true); if (chance(0.35)) this.world.sfx('gloamling_growl2', this.x, { vol: 0.5, rate: 1.2 }); }

  think(dt) {
    const w = this.world, m = w.map, p = w.player;
    switch (this.state) {
      case 'buried':
        this.vx = 0;
        if (Math.abs(p.x - this.x) < 230 && Math.abs(p.y - this.y) < 150) {
          this.setState('rise'); this.hidden = false; this.facePlayer();
          this.anim.play('rise', true);
          w.sfx('gloamling_growl1', this.x, { vol: 0.7 });
          w.fx.burst(this.x, this.y, 12, { kind: 'smoke', color: '26,16,48', speed: [20, 120], life: [0.4, 0.9], size: [10, 22], alpha: 0.7, angle: -Math.PI / 2, spread: 2.4 });
        }
        break;
      case 'rise':
        this.vx = 0;
        if (this.st > 0.55) { this.invuln = 0; this.contact = 1; this.aggro = true; this.setState('chase'); }
        break;
      case 'patrol':
        this.anim.play('walk'); this.anim.speed = 0.7;
        if (m.wallAhead(this.x, this.y, this.facing, 26, 50) || !m.groundAhead(this.x, this.y, this.facing, 26) || Math.abs(this.x - this.home.x) > 190) {
          this.facing = Math.abs(this.x - this.home.x) > 190 ? Math.sign(this.home.x - this.x) : -this.facing;
        }
        this.vx = approach(this.vx, this.facing * this.speed * 0.55, 600 * dt);
        if (this.canSeePlayer(430) && Math.abs(p.y - this.y) < 170) {
          this.setState('chase'); this.aggro = true;
          w.sfx(chance(0.5) ? 'gloamling_growl1' : 'gloamling_growl2', this.x, { vol: 0.6 });
        }
        break;
      case 'chase': {
        this.anim.play('walk'); this.anim.speed = 1.15;
        this.facePlayer();
        const dx = Math.abs(p.x - this.x);
        const blocked = m.wallAhead(this.x, this.y, this.facing, 26, 50) || !m.groundAhead(this.x, this.y, this.facing, 26);
        this.vx = approach(this.vx, blocked || dx < 60 ? 0 : this.facing * this.speed, 700 * dt);
        if (blocked || dx < 60) this.anim.play('idle');
        if (dx < 112 && Math.abs(p.y - this.y) < 90 && this.onGround) { this.setState('windup'); this.telegraphing = true; w.sfx('gloamling_growl1', this.x, { vol: 0.5, rate: 1.35 }); }
        if (!this.canSeePlayer(620)) { this.lost += dt; if (this.lost > 2.5) { this.lost = 0; this.aggro = false; this.setState('patrol'); } } else this.lost = 0;
        break;
      }
      case 'windup':
        this.anim.play('windup');
        this.vx = approach(this.vx, 0, 900 * dt);
        if (this.st > 0.5) {
          this.telegraphing = false;
          this.setState('lunge'); this.anim.play('lunge', true);
          this.vx = this.facing * 470;
          w.sfx('slash3', this.x, { vol: 0.45, rate: 0.75 });
        }
        break;
      case 'lunge':
        this.vx = approach(this.vx, 0, 1300 * dt);
        if (this.st > 0.04 && this.st < 0.24) this.strike(this.frontBox(92, -104, -14, 8), 1);
        if (this.st > 0.3) this.setState('recover');
        break;
      case 'recover':
        this.anim.play('recover');
        this.vx = approach(this.vx, 0, 900 * dt);
        if (this.st > 0.6) this.setState('chase');
        break;
      default: this.setState('patrol');
    }
  }

  draw(ctx) { if (!this.hidden) super.draw(ctx); }
  drawGlow(ctx) { if (!this.hidden) super.drawGlow(ctx); }
}

registerEnemy('gloamling', 'g', Gloamling);
registerEnemy('riser', 'r', Gloamling);
