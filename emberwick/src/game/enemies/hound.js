// Gloamhound: a lean shadow wolfhound. Marker 'h' (stands on the floor like any walker).
//
// It prowls a short patch at a slow walk, now and then sitting to watch. When it sees the Lamplighter within SIGHT on
// roughly its own level it growls, then RUNS at them. Close in, it crouches (the wind-up, `telegraphing`: a shot now
// FLASHBREAKS it), barks and POUNCES in a flat arc that bites whatever is in its path. It lands in a skid that carries it
// on, still facing away from where it came (open to the blade), then turns and comes again. A pounce that bites loses
// most of its speed, so it does not sail on through the hero and land on top of them.
// It never runs off a ledge: it leaves the ground only by pouncing, and only when a simulated leap (the map's own
// collision) lands on floor at about its own height. So it can pounce up a one-tile step or across a narrow pit, but
// never into one. It turns at walls and will not walk into spikes.
//
// Options: { dir: 1 | -1 } initial facing, { sit: true } starts sitting.
import { Enemy, registerEnemy } from '../entity.js';
import { Anim, glow } from '../../engine/gfx.js';
import { approach, chance, clamp, rand } from '../../engine/util.js';
import { TILE } from '../config.js';
import { T_SPIKE } from '../tilemap.js';

// ---- tuning -----------------------------------------------------------------------------------------------------
const BOX_W = 70, BOX_H = 62;             // body box (feet-anchored). Taller than the brief's ~52 on purpose: the hero's level
                                          // shot flies 54-78 px above the feet, so a 52-px box let every shot pass over its back
const HP = 4, EMBERS = 2, WEIGHT = 0.9;
const GRAVITY = 2500;
const WALK_SPEED = 70, PATCH = 150;       // prowling: speed, and how far either side of home
const PROWL_TIME = [2.2, 4.5], SIT_TIME = [1.2, 2.6];
const SIGHT = 520, SIGHT_BEHIND = 300;    // notices the hero this far ahead / behind ...
const SIGHT_DY = 110;                     // ... when their feet are within this of its own (roughly the same level)
const GROWL_TIME = 0.5;                   // the growl before it charges
const RUN_SPEED = 310, RUN_ACCEL = 1200, RUN_DECEL = 1800;
const CLOSE = 56;                         // stops running when the hero is this close (it would only shove into them)
const POUNCE_RANGE = 200;                 // crouches when the hero is this close ahead ...
const POUNCE_DY = 70;                     // ... and their feet are within this of its own
const CROUCH_TIME = 0.36;                 // the wind-up (house rule: at least 0.35 s)
const POUNCE_VX = 540, POUNCE_VY = -500;  // the standard pounce: a flat arc ~50 px high, ~215 px long
const POUNCE_HIGH = [430, -700];          // a steeper leap for a step up in the way
const POUNCE_SHORT = [0.8, 0.62];         // at the lip of a drop: shorter pounces that still land on floor
const MIN_LEAP = 50;                      // a pounce must carry it at least this far ...
const SNAP_RANGE = 90;                    // ... unless the hero is this close (cornered: it snaps where it stands)
const GAP_RANGE = 420;                    // stopped at the lip of a pit, it will pounce across at a hero this far away
const SKID_TIME = 0.45, SKID_VX = 320, SKID_DECEL = 700;
const TURN_TIME = 0.16;                   // after the skid: turns round, then runs again
const LOSE_TIME = 3.0;                    // out of sight (or off its level) this long and it goes back to prowling
const BITE = [-30, 56, -64, -6];          // pounce bite box [x0, x1, y0, y1] from the feet, x toward facing
const BITE_RECOIL = 0.3;                  // a pounce that bites keeps only this much of its forward speed (it does not sail
                                          // on through the hero and land on top of them)

const ANIMS = {
  run: ['run', 6, 14, true],
  idle: { frames: ['idle_0'], fps: 1 },
  growl: { frames: ['idle_0'], fps: 1 },                     // drawn with a shiver (see draw); idle_1 is kept for the wind-up
  crouch: { frames: ['idle_1'], fps: 1 },                    // the wind-up pose
  leap: { frames: ['leap_0'], fps: 1 },
  skid: { frames: ['idle_0'], fps: 1 },                     // braced legs, sliding on the dust
  hurt: { frames: ['hurt_0'], fps: 1 },
  stun: { frames: ['hurt_0', 'idle_0'], fps: 3.5, loop: false },
};
// The glowing eye in each frame (logical px from the origin, facing right).
const EYES = { idle_0: [44, -53], idle_1: [44, -48], run_0: [44, -62], run_1: [46, -63], run_2: [46, -59], run_3: [46, -60],
  run_4: [45, -63], run_5: [46, -68], leap_0: [41, -83], hurt_0: [-3, -106] };

export class Gloamhound extends Enemy {
  constructor(world, x, y, opts = {}) {
    super(world, x, y);
    this.w = BOX_W; this.h = BOX_H;
    this.hp = this.maxHp = HP; this.embers = EMBERS; this.weight = WEIGHT; this.contact = 1;
    this.gravity = GRAVITY;
    this.facing = opts.dir || (chance(0.5) ? 1 : -1);
    this.anim = new Anim('hound', ANIMS);
    this.lost = 0; this.timer = 0; this.growlT = 0; this.stepT = 0; this.snarlT = 0; this.planT = 0; this.leapVx = 0;
    if (opts.sit) this.sit(); else this.prowl();
    this.timer *= rand(0.3, 1);              // a pack does not change its mind in unison
  }

  // ------------------------------------------------------------------ helpers
  prowl() { this.setState('prowl'); this.timer = rand(PROWL_TIME[0], PROWL_TIME[1]); }
  sit() { this.setState('sit'); this.timer = rand(SIT_TIME[0], SIT_TIME[1]); }

  // Wall, spikes or a drop just ahead of its front feet?
  blockedAhead(dir = this.facing) {
    const m = this.world.map;
    const reach = BOX_W / 2 + 4;
    if (m.wallAhead(this.x, this.y, dir, reach, BOX_H - 8)) return true;
    if (!m.groundAhead(this.x, this.y, dir, BOX_W / 2 + 2)) return true;
    return m.get(Math.floor((this.x + dir * reach) / TILE), Math.floor((this.y - 6) / TILE)) === T_SPIKE;
  }

  // Can it see the hero on roughly its own level? range: how far ahead it looks (behind: SIGHT_BEHIND at most).
  seesHero(range = SIGHT, dy = SIGHT_DY) {
    const p = this.world.player;
    if (p.dead) return false;
    const dx = p.x - this.x;
    const reach = Math.sign(dx) === this.facing ? range : Math.min(range, SIGHT_BEHIND);
    if (Math.abs(dx) > reach || Math.abs(p.y - this.y) > dy) return false;
    return this.world.map.los(this.x, this.y - 40, p.x, p.cy);
  }

  // Simulate one leap with the map's own collision: where does it land? null if it falls off, lands far above or
  // below its own level, on spikes, or on the lip of a drop. Like the real pounce, it keeps driving forward in the air,
  // so a leap that meets a low step slides up its face and carries over onto it.
  simLeap(vx, vy) {
    const m = this.world.map, step = 1 / 60;
    const b = { x: this.x, y: this.y, w: this.w, h: this.h, vx, vy, onGround: false, hitWall: 0, hitCeil: false, ground: null, dropThrough: false };
    for (let t = 0; t < 1.2; t += step) {
      b.vx = vx;
      b.vy = Math.min(b.vy + GRAVITY * step, this.maxFall);
      m.moveBody(b, step);
      if (b.onGround) {
        if (Math.abs(b.y - this.y) > TILE + 4) return null;
        if (m.rectSpikes(b.x - this.w / 2, b.y - 30, this.w, 30)) return null;
        if (!m.groundAhead(b.x, b.y, 0, 0)) return null;
        return { x: b.x, y: b.y, progress: (b.x - this.x) * this.facing };
      }
    }
    return null;
  }

  // Choose the pounce ({vx, vy}) or null. The standard flat pounce when it reaches the hero; a steeper leap when a step
  // is in the way; shorter pounces at the lip of a drop; a snap on the spot only at a hero within biting reach.
  planPounce() {
    const f = this.facing, adx = Math.abs(this.world.player.x - this.x);
    const std = this.simLeap(f * POUNCE_VX, POUNCE_VY);
    if (std && (std.progress >= 150 || std.progress >= adx - 30)) return { vx: f * POUNCE_VX, vy: POUNCE_VY };
    const hi = this.simLeap(f * POUNCE_HIGH[0], POUNCE_HIGH[1]);
    if (hi && hi.progress >= MIN_LEAP && (!std || hi.progress > std.progress + 20)) return { vx: f * POUNCE_HIGH[0], vy: POUNCE_HIGH[1] };
    for (const k of POUNCE_SHORT) {
      const r = this.simLeap(f * POUNCE_VX * k, POUNCE_VY);
      if (r && r.progress >= MIN_LEAP) return { vx: f * POUNCE_VX * k, vy: POUNCE_VY };
    }
    if (std && (std.progress >= MIN_LEAP || adx <= SNAP_RANGE)) return { vx: f * POUNCE_VX, vy: POUNCE_VY };
    return null;
  }

  biteBox() {
    const f = this.facing;
    const x0 = f > 0 ? this.x + BITE[0] : this.x - BITE[1];
    return { x: x0, y: this.y + BITE[2], w: BITE[1] - BITE[0], h: BITE[3] - BITE[2] };
  }

  dust(n, spread = 2.4, angle = -Math.PI / 2) {
    this.world.fx.burst(this.x - this.facing * 10, this.y - 2, n, { kind: 'smoke', color: '120,125,150', speed: [30, 140], life: [0.25, 0.55], size: [6, 13], alpha: 0.35, angle, spread });
  }

  startGrowl() {
    this.aggro = true; this.lost = 0;
    this.facePlayer();
    this.setState('growl');
    this.snarlT = GROWL_TIME;
    this.world.sfx('hound_growl', this.x, { vol: 0.75 });
  }

  // ------------------------------------------------------------------ AI
  think(dt) {
    switch (this.state) {
      case 'prowl': {
        this.anim.play('run'); this.anim.speed = 0.36;
        const far = Math.abs(this.x - this.home.x) > PATCH;
        if (this.blockedAhead()) {
          if (far) this.home.x = this.x;                // a home it cannot walk back to moves here
          if (this.blockedAhead(-this.facing)) { this.sit(); break; }   // nowhere to walk: just watch
          this.facing = -this.facing; this.vx = 0;
        } else if (far && Math.sign(this.home.x - this.x) !== this.facing) this.facing = -this.facing;
        this.vx = this.blockedAhead() ? 0 : approach(this.vx, this.facing * WALK_SPEED, 500 * dt);
        if (this.st > this.timer && this.onGround) this.sit();
        if (this.seesHero()) this.startGrowl();
        break;
      }
      case 'sit':
        this.anim.play('idle');
        this.vx = approach(this.vx, 0, 900 * dt);
        if (this.st > this.timer) { if (chance(0.5)) this.facing = -this.facing; this.prowl(); }
        if (this.seesHero()) this.startGrowl();
        break;
      case 'growl':
        this.facePlayer();
        this.anim.play('growl');
        this.vx = approach(this.vx, 0, 1400 * dt);
        if (this.st > GROWL_TIME) this.setState('run');
        break;
      case 'run': this.run(dt); break;
      case 'crouch':
        this.anim.play('crouch');
        this.vx = approach(this.vx, 0, RUN_DECEL * dt);
        if (this.blockedAhead()) this.vx = 0;
        if (this.st >= CROUCH_TIME) { this.telegraphing = false; this.pounce(); }
        break;
      case 'pounce':
        this.anim.play('leap');
        if (this.onGround && this.st > 0.05) { this.land(); break; }
        this.vx = this.leapVx;                      // keeps driving forward (up and over a low step)
        this.strike(this.biteBox(), 1);
        break;
      case 'skid':
        // carried on by the leap, facing away from where it came: the opening
        this.anim.play('skid');
        this.vx = approach(this.vx, 0, SKID_DECEL * dt);
        if (this.blockedAhead(Math.sign(this.vx) || this.facing)) this.vx = 0;
        if (Math.abs(this.vx) > 60 && chance(dt * 30)) this.world.fx.add({ kind: 'smoke', x: this.x + this.facing * rand(0, 30), y: this.y - 3, vx: this.vx * 0.3, vy: rand(-50, -15), life: 0.4, size: 9, size2: 3, color: '120,125,150', alpha: 0.3 });
        if (this.st >= SKID_TIME) {
          const turn = this.world.player.x < this.x ? -1 : 1;
          if (turn !== this.facing) { this.facing = turn; this.dust(4, 1.6, -Math.PI / 2); }
          this.setState('turn');
        }
        break;
      case 'turn':
        this.anim.play('idle');
        this.vx = approach(this.vx, 0, 2000 * dt);
        if (this.st >= TURN_TIME) this.setState('run');
        break;
      case 'recover':                                // after a hit or a stun: find its feet, then chase
        this.anim.play('idle');
        this.vx = approach(this.vx, 0, 1400 * dt);
        if (this.onGround && this.st > 0.12) { this.facePlayer(); this.setState('run'); }
        break;
      default: this.prowl();
    }
  }

  run(dt) {
    const w = this.world, p = w.player;
    const dx = p.x - this.x, adx = Math.abs(dx);
    if (adx > 24 && Math.sign(dx) !== this.facing) this.facing = Math.sign(dx);    // swing round toward the hero
    const blocked = this.blockedAhead();
    const want = blocked || adx < CLOSE ? 0 : this.facing * RUN_SPEED;
    const speedingUp = want !== 0 && Math.sign(want) === Math.sign(this.vx || want) && Math.abs(want) > Math.abs(this.vx);
    this.vx = approach(this.vx, want, (speedingUp ? RUN_ACCEL : RUN_DECEL) * dt);
    if (blocked) this.vx = 0;                       // never over the edge
    const moving = Math.abs(this.vx) > 40;
    if (moving) { this.anim.play('run'); this.anim.speed = clamp(Math.abs(this.vx) / RUN_SPEED, 0.45, 1.1); }
    else this.anim.play('idle');
    // paws on stone
    if (moving && this.onGround) {
      this.stepT -= dt * Math.abs(this.vx) / RUN_SPEED;
      if (this.stepT <= 0) { this.stepT = 0.22; w.sfx('step' + (1 + Math.floor(Math.random() * 4)), this.x, { vol: 0.14, rate: 1.6, minGap: 0.08 }); }
    }
    // close enough, on its level, on the ground: wind up the pounce (if the leap lands on floor)
    this.planT -= dt;
    const atPit = blocked && !w.map.groundAhead(this.x, this.y, this.facing, BOX_W / 2 + 2);
    const reach = atPit ? GAP_RANGE : POUNCE_RANGE;
    if (this.planT <= 0 && this.onGround && !p.dead && adx <= reach && Math.abs(p.y - this.y) <= POUNCE_DY && Math.sign(dx) === this.facing) {
      this.planT = 0.08;                            // leap simulations are not free: a dozen checks a second is plenty
      if (this.planPounce()) { this.telegraphing = true; this.setState('crouch'); return; }
    }
    // stuck at a ledge or wall with the hero out of reach: snarl now and then
    if (blocked) {
      this.growlT -= dt;
      if (this.growlT <= 0) { this.growlT = rand(2.2, 3.4); this.snarlT = 0.5; w.sfx('hound_growl', this.x, { vol: 0.5, rate: rand(0.95, 1.1) }); }
    } else this.growlT = rand(0.6, 1.2);
    // lose interest when the hero has been gone (out of sight or off its level) for a while
    if (this.seesHero(SIGHT + 160, SIGHT_DY * 1.6)) this.lost = 0;
    else { this.lost += dt; if (this.lost > LOSE_TIME) { this.aggro = false; this.lost = 0; this.prowl(); } }
  }

  pounce() {
    const plan = this.planPounce();                // the floor (or the hero) may have moved during the crouch
    if (!plan) { this.setState('run'); return; }
    this.vx = this.leapVx = plan.vx; this.vy = plan.vy; this.onGround = false;
    this.setState('pounce');
    this.world.sfx('hound_bark', this.x, { vol: 0.85, rate: rand(0.95, 1.08) });
    this.dust(6, 1.4, this.facing > 0 ? -Math.PI * 0.85 : -Math.PI * 0.15);
  }

  land() {
    this.setState('skid');
    this.vx = (Math.sign(this.vx) || this.facing) * Math.min(Math.abs(this.vx), SKID_VX);
    this.world.sfx('land', this.x, { vol: 0.6, rate: 0.8 });
    this.world.shake(2, 0.1);
    this.dust(8, 1.8, this.facing > 0 ? -Math.PI * 0.3 : -Math.PI * 0.7);
  }

  recover() { this.aggro = true; this.setState('recover'); }

  // Any hit landed mid-pounce (the bite, or the body) checks the leap.
  strike(box, dmg) {
    const hit = super.strike(box, dmg);
    if (hit && this.state === 'pounce') { this.leapVx *= BITE_RECOIL; this.vx = this.leapVx; }
    return hit;
  }

  onHurt() {
    this.anim.play('hurt', true);
    this.world.sfx('hound_bark', this.x, { vol: 0.45, rate: 1.5 });
  }

  // It rears up and comes apart into smoke, pushed the way the killing blow went.
  onDeath(hit) {
    const w = this.world, dir = hit && hit.dir ? hit.dir : -this.facing;
    w.fx.sprite({ atlas: 'hound', frames: ['hurt_0'], fps: 2.4, x: this.x, y: this.y, flip: this.facing < 0, vx: dir * 70, vy: -26 });
    for (let i = 0; i < 3; i++) {
      w.fx.burst(this.x + (i - 1) * 30 * this.facing, this.y - 30 - i * 14, 6, { kind: 'smoke', color: '24,16,44', speed: [20, 110], life: [0.4, 0.9], size: [10, 20], alpha: 0.6, grav: -70 });
    }
  }

  update(dt) {
    if (this.snarlT > 0) this.snarlT -= dt;
    super.update(dt);
  }

  // ------------------------------------------------------------------ drawing
  // A growl shivers the whole body.
  draw(ctx) {
    if (this.snarlT <= 0 || this.stun > 0) { super.draw(ctx); return; }
    ctx.save();
    ctx.translate(Math.sin(this.age * 75) * 1.3, 0);
    super.draw(ctx);
    ctx.restore();
  }

  drawGlow(ctx) {
    const e = EYES[this.anim.frame];
    if (e && this.stun <= 0) glow(ctx, this.x + e[0] * this.facing, this.y + e[1], 10, '120,235,255', 0.55 * (0.85 + 0.15 * Math.sin(this.age * 5)));
    super.drawGlow(ctx);
  }

  lights(L) {
    super.lights(L);
    L.add(this.x, this.y - 34, 90, '120,220,255', 0.14);    // the cold glow between its ribs, so it reads in the dark
  }
}

registerEnemy('hound', 'h', Gloamhound);
