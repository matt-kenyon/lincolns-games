// The Lamplighter: movement, blade combo, flare pistol, dash, pogo, kindle.
import { P, ATTACKS, SHOT, WAVE, KINDLE, TILE } from './config.js';
import { Entity } from './entity.js';
import { Anim, drawFrame, glow } from '../engine/gfx.js';
import { approach, clamp, rand, sign, TAU } from '../engine/util.js';
import { Bolt, BladeWave } from './projectiles.js';
import { T_ONEWAY } from './tilemap.js';

// Which sprite frame shows at which moment of an attack: [start time, frame index].
const ATTACK_FRAMES = {
  slash1: [0, 0.05, 0.10, 0.19],
  slash2: [0, 0.05, 0.11, 0.21],
  slash3: [0, 0.09, 0.17, 0.23, 0.40],
  air: [0, 0.05, 0.14],
  up: [0, 0.05, 0.13],
  down: [0, 0.09],
};

const HERO_ANIMS = {
  idle: ['idle', 4, 5, true],
  run: ['run', 8, 15, true],
  jump: { frames: ['jump_0'], fps: 1 },
  apex: { frames: ['jump_1'], fps: 1 },
  fall: { frames: ['fall_0', 'fall_1'], fps: 9, loop: true },
  land: { frames: ['land_0'], fps: 1 },
  dash: { frames: ['dash_0', 'dash_1'], fps: 14, loop: true },
  hurt: { frames: ['hurt_0', 'hurt_1'], fps: 9, loop: false },
  death: { frames: ['death_0', 'death_1', 'death_2', 'death_3'], fps: 6, loop: false },
  victory: { frames: ['victory_0', 'victory_1'], fps: 4, loop: true },
  slash1: { frames: ['slash1_0', 'slash1_1', 'slash1_2', 'slash1_3'], fps: 1 },
  slash2: { atlas: 'heroc', frames: ['slash2_0', 'slash2_1', 'slash2_2', 'slash2_3'], fps: 1 },
  slash3: { atlas: 'heroc', frames: ['slash3_0', 'slash3_1', 'slash3_2', 'slash3_3', 'slash3_4'], fps: 1 },
  air: { atlas: 'heroc', frames: ['air_0', 'air_1', 'air_2'], fps: 1 },
  up: { atlas: 'heroc', frames: ['up_0', 'up_1', 'up_2'], fps: 1 },
  down: { atlas: 'heroc', frames: ['down_0', 'down_1'], fps: 1 },
  shoot: { atlas: 'heroc', frames: ['shoot_0', 'shoot_1', 'shoot_2'], fps: 14, loop: false },
  shootup: { atlas: 'heroc', frames: ['shootup_0', 'shootup_1', 'shootup_0'], fps: 14, loop: false },
  shootdiag: { atlas: 'heroc', frames: ['shootdiag_0', 'shootdiag_1', 'shootdiag_0'], fps: 14, loop: false },
  charge: { atlas: 'heroc', frames: ['charge_0', 'charge_1'], fps: 10, loop: true },
};

export class Player extends Entity {
  constructor(world, x, y, run) {
    super(world, x, y);
    this.run = run;                      // persistent run state: {maxHp, relics:{horn,mantle,edge}}
    this.w = P.w; this.h = P.h; this.cornerSlide = P.cornerSlide;
    this.gravity = 0;                    // handled here (variable jump, hang time)
    this.maxHp = run.maxHp; this.hp = this.maxHp;
    this.maxEmbers = P.maxEmbers; this.embers = this.maxEmbers;
    this.kindle = 0; this.kindleHold = 0;
    this.anim = new Anim('hero', HERO_ANIMS);
    this.anim.play('idle');
    this.coyote = 0; this.jumping = false; this.dropT = 0;
    this.dashT = 0; this.dashCd = 0; this.dashDir = 1; this.airDash = false; this.airJump = false; this.hangUsed = false;
    this.iframes = 0; this.hurtLock = 0;
    this.dashIfr = 0;                    // the dash's own invulnerability (kept apart from iframes so it does not blink)
    this.atk = null; this.comboNext = 'slash1'; this.comboT = 0; this.atkCd = 0;
    this.shootCd = 0; this.chargeT = 0; this.chargeReady = false; this.chargePaid = 0; this.poseT = 0; this.pose = null;
    this.landT = 0; this.sx = 1; this.sy = 1;
    this.dead = false; this.deadT = 0;
    this.safe = { x, y }; this.safeT = 0;
    this.ghosts = [];
    this.stepT = 0;
    this.control = true;                 // false during cutscenes
    this.emberFlash = 0;
    this.god = false;
  }

  get relics() { return this.run.relics; }
  get tier() { const t = KINDLE.tiers; return this.kindle >= t[2] ? 3 : this.kindle >= t[1] ? 2 : this.kindle >= t[0] ? 1 : 0; }
  get dmgMul() { return 1 + this.tier * KINDLE.dmgPerTier; }
  get invulnerable() { return this.iframes > 0 || this.dashIfr > 0 || this.dead || this.god; }

  addEmbers(n) { this.embers = clamp(this.embers + n, 0, this.maxEmbers); }
  addKindle(n) {
    const before = this.tier;
    this.kindle = clamp(this.kindle + n, 0, KINDLE.max); this.kindleHold = KINDLE.hold;
    if (this.tier > before) {
      // the blade catches: a flare of light and a rising note
      const w = this.world, t = this.tier;
      w.sfx('lamp_light', this.x, { vol: 0.45, rate: 1.25 + t * 0.2 });
      w.fx.burst(this.x, this.y - 56, 10 + t * 6, { kind: 'dot', color: t >= 3 ? '255,245,215' : '255,190,100', speed: [80, 300 + t * 60], life: [0.25, 0.6], size: [2, 4], glow: true });
      w.lightPulse(this.x, this.y - 56, 300 + t * 70, '255,205,140', 0.8, 0.3);
      w.floatText(this.x, this.y - 130, t >= 3 ? 'ABLAZE' : t === 2 ? 'BURNING' : 'KINDLED', t >= 3 ? '#fff6d6' : '#ffd27a', 20);
    }
  }
  heal(n) { this.hp = clamp(this.hp + n, 0, this.maxHp); }
  refill() { this.hp = this.maxHp; this.embers = this.maxEmbers; }

  // ------------------------------------------------------------------ damage
  hurt(dmg, fromX, opts = {}) {
    if (this.invulnerable && !opts.force) return false;
    const w = this.world;
    this.hp -= dmg;
    this.kindle = 0;
    this.iframes = P.hurtIFrames;
    this.hurtLock = P.hurtLock;
    this.atk = null; this.dashT = 0; this.chargeT = 0; this.chargeReady = false; this.poseT = 0;
    const dir = fromX === undefined || fromX === this.x ? -this.facing : sign(this.x - fromX);
    this.vx = dir * P.hurtKnockX; this.vy = -P.hurtKnockY * (opts.spike ? 1.25 : 1);
    this.jumping = false;
    w.sfx('hurt', this.x, { vol: 0.9 });
    w.shake(7, 0.25); w.hitstop(0.09); w.flash('255,60,60', 0.28, 0.35);
    w.fx.sprite({ atlas: 'fx', frames: ['hitcold_0', 'hitcold_1', 'hitcold_2'], fps: 18, x: this.x, y: this.cy, add: true, scale: 1.1 });
    w.fx.burst(this.x, this.cy, 10, { kind: 'spark', color: '150,235,255', speed: [120, 380], life: [0.2, 0.45], size: [2, 4], glow: true });
    this.anim.play('hurt', true);
    if (this.hp <= 0) this.die();
    return true;
  }

  die() {
    if (this.dead) return;
    this.hp = 0; this.dead = true; this.deadT = 0;
    this.anim.play('death', true);
    this.world.sfx('death', this.x);
    this.world.onPlayerDeath();
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    const w = this.world, inp = w.input, map = w.map;
    this.age += dt;
    // timers
    if (this.iframes > 0) this.iframes -= dt;
    if (this.dashIfr > 0) this.dashIfr -= dt;
    if (this.dashCd > 0) this.dashCd -= dt;
    if (this.shootCd > 0) this.shootCd -= dt;
    if (this.atkCd > 0) this.atkCd -= dt;
    if (this.poseT > 0) this.poseT -= dt;
    if (this.landT > 0) this.landT -= dt;
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.comboNext = 'slash1'; }
    if (this.emberFlash > 0) this.emberFlash -= dt;
    if (this.dropT > 0) { this.dropT -= dt; }
    this.dropThrough = this.dropT > 0;
    if (this.kindleHold > 0) this.kindleHold -= dt; else if (this.kindle > 0) this.kindle = Math.max(0, this.kindle - KINDLE.decay * dt);
    this.sx += (1 - this.sx) * Math.min(1, dt * 14); this.sy += (1 - this.sy) * Math.min(1, dt * 14);
    for (const g of this.ghosts) g.t += dt;
    if (this.ghosts.length && this.ghosts[0].t > 0.28) this.ghosts.shift();

    const wasGround = this.onGround;

    if (this.dead) {
      this.deadT += dt;
      this.vx = approach(this.vx, 0, 1400 * dt);
      this.vy = Math.min(this.vy + P.gravity * dt, P.maxFall);
      map.moveBody(this, dt);
      this.anim.update(dt);
      return;
    }

    const ctl = this.control && this.hurtLock <= 0;
    const ax = ctl ? inp.axisX() : 0;
    const up = ctl && inp.down('up'), down = ctl && inp.down('down');

    if (this.hurtLock > 0) {
      this.hurtLock -= dt;
      this.vy = Math.min(this.vy + P.gravity * dt, P.maxFall);
      map.moveBody(this, dt);
      this.anim.update(dt);
      this.afterMove(wasGround, dt);
      return;
    }

    // ---- dash ---------------------------------------------------------------
    if (ctl && inp.buffered('dash', 0.1) && this.dashCd <= 0 && this.dashT <= 0 && (this.onGround || !this.airDash)) {
      inp.consume('dash');
      this.dashDir = ax !== 0 ? ax : this.facing;
      this.facing = this.dashDir;
      this.dashT = P.dashTime; this.dashCd = P.dashCooldown;
      this.dashIfr = P.dashIFrames;
      if (!this.onGround) this.airDash = true;
      this.atk = null; this.jumping = false;
      w.sfx('dash', this.x, { vol: 0.7 });
      w.fx.burst(this.x, this.y - 8, 6, { kind: 'smoke', color: '150,160,190', speed: [20, 90], life: [0.25, 0.5], size: [8, 16], alpha: 0.35, angle: Math.PI, spread: 1.2 });
      this.sx = 1.25; this.sy = 0.8;
    }
    if (this.dashT > 0) {
      this.dashT -= dt;
      if (this.coyote > 0) this.coyote -= dt;      // a dash off a ledge gets the same coyote time as a step off it
      this.vx = this.dashDir * P.dashSpeed; this.vy = 0;
      if (this.ghosts.length === 0 || this.ghosts[this.ghosts.length - 1].t > 0.028) {
        this.ghosts.push({ x: this.x, y: this.y, atlas: this.anim.defs[this.anim.name].atlas || 'hero', frame: this.anim.frame, flip: this.facing < 0, t: 0 });
      }
      // jump out of a dash keeps the speed: the long jump
      if (inp.buffered('jump', P.jumpBuffer) && (this.onGround || this.coyote > 0)) {
        inp.consume('jump');
        this.dashT = 0; this.vy = -P.jumpVel; this.jumping = true; this.coyote = 0;
        this.vx = this.dashDir * P.dashSpeed * 0.82;
        w.sfx('jump', this.x, { vol: 0.6 });
      } else if (this.dashT <= 0) {
        this.vx = this.dashDir * P.runSpeed * 0.95;
      } else if (ctl && this.relics.mantle && !this.airJump && inp.buffered('jump', P.jumpBuffer)) {
        inp.pressedAt.jump = inp.time;   // a double jump pressed in an air dash waits for the dash to end instead of expiring inside it
      }
      map.moveBody(this, dt);
      if (this.hitWall) this.dashT = 0;
      this.anim.play('dash'); this.anim.update(dt);
      this.afterMove(wasGround, dt);
      this.tryShoot(inp, up, ax, ctl, dt);
      return;
    }

    // ---- attacks -------------------------------------------------------------
    if (ctl && inp.buffered('slash', 0.16) && this.atkCd <= 0) {
      const canChain = !this.atk || this.atk.t >= this.atk.def.cancel;
      if (canChain) {
        inp.consume('slash');
        let type;
        if (!this.onGround) type = down ? 'down' : up ? 'up' : 'air';
        else if (up) type = 'up';
        else type = this.comboNext;
        this.startAttack(type);
      }
    }
    let hang = 1, moveMul = 1;
    if (this.atk) {
      const a = this.atk, d = a.def;
      a.t += dt;
      if (this.onGround && a.type !== 'up') moveMul = d.heavy ? 0.05 : 0.3;
      const active = a.t >= d.active[0] && a.t <= d.active[1];
      if (active && !a.started) {
        a.started = true;
        if (this.onGround && d.lunge) this.vx = this.facing * Math.max(Math.abs(this.vx), d.lunge);
        this.spawnArc(a);
        if (d.heavy) { w.shake(3, 0.12); if (this.relics.edge) this.spawnWave(); }
      }
      if (active) {
        // an air slash hangs a hero who is at the top of a jump or falling, once per jump: chained air slashes must not
        // turn into a glide, and a slash on the way up must not lighten gravity into a higher jump
        if ((a.type === 'air' || (a.type === 'up' && !this.onGround)) && (a.hang || !this.hangUsed) && this.vy >= 0) { hang = 0.35; a.hang = true; this.hangUsed = true; }
        if (a.type === 'down') { a.arcT = (a.arcT || 0.16) - dt; if (a.arcT <= 0) { a.arcT = 0.16; this.spawnArc(a); } }
        const bx = d.box, f = this.facing;
        const x0 = f > 0 ? this.x + bx[0] : this.x - bx[1];
        const box = { x: x0, y: this.y + bx[2], w: bx[1] - bx[0], h: bx[3] - bx[2] };
        const dir = a.type === 'up' || a.type === 'down' ? (ax || f) : f;
        const res = w.playerAttack(box, { dmg: d.dmg * this.dmgMul, dir, kx: d.kx, ky: d.ky, type: d.pogo ? 'pogo' : 'slash', heavy: !!d.heavy }, a.hit);
        if (res.hits > 0 || res.blocked) {
          if (!a.connected) {
            a.connected = true;
            w.hitstop(res.blocked ? 0.06 : d.stop);
            w.shake(d.shake, 0.14);
          }
          if (res.hits > 0) {
            const gain = Math.min(res.enemyHits, d.heavy ? 2 : 1) - (a.gained || 0);
            if (gain > 0) { this.addEmbers(gain); a.gained = (a.gained || 0) + gain; }
            this.addKindle(KINDLE.perSlash * res.enemyHits);
          }
          if (res.blocked && !d.pogo) { this.vx = -f * 260; }
        }
        if (d.pogo && (res.hits > 0 || res.pogo || res.blocked)) {
          // pogo: bounce off whatever the blade struck
          this.vy = -P.pogoVel; this.jumping = false;
          this.airDash = false; this.airJump = false; this.hangUsed = false;
          this.atk = null; this.atkCd = 0.08;
          w.fx.burst(this.x, this.y + 8, 8, { kind: 'spark', color: '255,210,130', speed: [120, 320], life: [0.15, 0.35], size: [2, 3], glow: true, angle: Math.PI / 2, spread: 2.2 });
        }
      }
      if (this.atk && a.t >= d.dur) this.endAttack();
    }

    // ---- horizontal movement -----------------------------------------------------
    const target = ax * P.runSpeed * moveMul;
    if (this.onGround) {
      const lunging = this.atk && this.atk.started && this.atk.def.lunge && this.atk.t < this.atk.def.active[1];
      if (lunging && Math.abs(this.vx) > Math.abs(target)) this.vx = approach(this.vx, target, 900 * dt);       // let the lunge carry
      else {
        const speedingUp = target !== 0 && sign(target) === sign(this.vx || target) && Math.abs(target) > Math.abs(this.vx);
        this.vx = approach(this.vx, target, (speedingUp ? P.groundAccel : P.groundDecel) * dt);
      }
    } else if (ax !== 0) {
      // keep dash-jump momentum when holding forward; otherwise steer normally
      if (sign(this.vx) === ax && Math.abs(this.vx) > P.runSpeed) this.vx = approach(this.vx, ax * P.runSpeed, P.airDecel * 0.5 * dt);
      else this.vx = approach(this.vx, ax * P.runSpeed, P.airAccel * dt);
    } else {
      this.vx = approach(this.vx, 0, P.airDecel * dt);
    }
    if (ax !== 0 && !this.atk && this.poseT <= 0) this.facing = ax;

    // ---- jump ---------------------------------------------------------------------
    if (this.coyote > 0) this.coyote -= dt;
    if (ctl && inp.buffered('jump', P.jumpBuffer)) {
      const standOneway = this.onGround && this.standingOnOneway();
      if (down && standOneway) {
        inp.consume('jump');
        this.dropT = 0.22; this.dropThrough = true; this.onGround = false; this.y += 2;
      } else if (this.onGround || this.coyote > 0) {
        inp.consume('jump');
        this.vy = -P.jumpVel; this.jumping = true; this.coyote = 0; this.onGround = false;
        if (this.atk && (this.atk.t >= this.atk.def.cancel || this.atk.type === 'down')) this.endAttack();   // a plunge would pin the jump down
        this.sx = 0.8; this.sy = 1.22;
        w.sfx('jump', this.x, { vol: 0.55 });
        w.fx.burst(this.x, this.y - 2, 5, { kind: 'smoke', color: '150,160,190', speed: [30, 110], life: [0.2, 0.45], size: [6, 12], alpha: 0.3, angle: -Math.PI / 2, spread: 2.6 });
      } else if (this.relics.mantle && !this.airJump) {
        inp.consume('jump');
        this.airJump = true; this.hangUsed = false;
        this.vy = -P.doubleJumpVel; this.jumping = true;
        if (this.atk && this.atk.type === 'down') this.endAttack();   // the plunge's forced fall would swallow the double jump
        this.sx = 0.82; this.sy = 1.2;
        w.sfx('double_jump', this.x, { vol: 0.7 });
        w.fx.burst(this.x, this.y - 6, 14, { kind: 'dot', color: '190,170,255', speed: [60, 220], life: [0.25, 0.55], size: [2, 4], glow: true, angle: Math.PI / 2, spread: 2.4 });
      }
    }
    if (this.jumping && this.vy < 0 && !inp.down('jump')) { this.vy *= P.jumpCut; this.jumping = false; }
    if (this.vy >= 0) this.jumping = false;

    // ---- gravity ------------------------------------------------------------------
    let g = P.gravity * (this.vy > 0 ? P.fallMul : 1) * hang;
    this.vy = Math.min(this.vy + g * dt, P.maxFall);
    if (this.atk && this.atk.type === 'down') this.vy = Math.max(this.vy, 620);
    if (hang < 1 && this.vy > 120) this.vy = 120;

    map.moveBody(this, dt);
    this.afterMove(wasGround, dt);
    this.tryShoot(inp, up, ax, ctl, dt);
    this.pickAnim(ax, dt);
  }

  standingOnOneway() {
    const map = this.world.map;
    if (this.ground) return true;      // dynamic platforms are one-way
    const ty = Math.floor((this.y + 1) / TILE);
    const x0 = Math.floor((this.x - this.w / 2) / TILE), x1 = Math.floor((this.x + this.w / 2 - 0.01) / TILE);
    let any = false;
    for (let tx = x0; tx <= x1; tx++) { const t = map.get(tx, ty); if (t === 1) return false; if (t === T_ONEWAY) any = true; }
    return any;
  }

  afterMove(wasGround, dt) {
    const w = this.world, map = w.map;
    if (this.onGround && !wasGround) {
      this.airDash = false; this.airJump = false;
      this.landT = 0.1; this.sx = 1.22; this.sy = 0.8;
      w.sfx('land', this.x, { vol: 0.5 });
      w.fx.sprite({ atlas: 'fx', frames: ['dust_0', 'dust_1', 'dust_2'], fps: 16, x: this.x, y: this.y, alpha: 0.7 });
      if (this.atk && this.atk.type === 'down') {
        // a plunge that reaches the floor lands hard
        this.atk = null; this.atkCd = 0.12;
        w.shake(3, 0.12);
        w.fx.burst(this.x, this.y, 8, { kind: 'spark', color: '255,200,120', speed: [120, 340], life: [0.12, 0.3], size: [2, 3], glow: true, angle: -Math.PI / 2, spread: 2.8 });
      }
      if (this.atk && this.atk.type === 'air') { this.atk = null; }
    }
    if (wasGround && !this.onGround && this.vy >= 0) this.coyote = P.coyote;
    if (this.onGround) this.hangUsed = false;
    // footsteps
    if (this.onGround && Math.abs(this.vx) > 120 && !this.atk) {
      this.stepT -= dt * Math.abs(this.vx) / P.runSpeed;
      if (this.stepT <= 0) { this.stepT = 0.25; w.sfx('step' + (1 + Math.floor(Math.random() * 4)), this.x, { vol: 0.28, vary: 0.1 }); }
    }
    // remember the last solid footing for pit recovery
    if (this.onGround && !this.ground && !this.standingOnOneway()) {
      this.safeT += dt;
      // only well inside a ledge: both sides must have floor, so waking here never drops you straight back in. While
      // running, the floor must also go on for a stride ahead: a hero who ran off an edge wakes a stride back from it,
      // not on its lip where the still-held direction would walk him straight back in.
      const ahead = Math.abs(this.vx) > 60 ? sign(this.vx) * 72 : 0;
      if (this.safeT > 0.25 && map.solidAt(this.x - 26, this.y + 4) && map.solidAt(this.x + 26, this.y + 4) && map.solidAt(this.x + ahead, this.y + 4) && !map.rectSpikes(this.x - 40, this.y - 40, 80, 40)) { this.safe.x = this.x; this.safe.y = this.y; }
    } else this.safeT = 0;
    // hazards
    const b = this.box;
    if (map.rectSpikes(b.x, b.y, b.w, b.h)) w.hurtPlayer(1, this.x - this.facing, { spike: true });
    if (this.y > map.pxH + 160) w.playerFell();
    if (this.x < this.w / 2) this.x = this.w / 2;
  }

  // ------------------------------------------------------------------ attacks
  startAttack(type) {
    const def = ATTACKS[type];
    this.atk = { type, def, t: 0, hit: new Set(), started: false, connected: false };
    this.poseT = 0;
    this.world.sfx(def.sfx, this.x, { vol: 0.75 });
    if (type === 'slash1') { this.comboNext = 'slash2'; }
    else if (type === 'slash2') { this.comboNext = 'slash3'; }
    else if (type === 'slash3') { this.comboNext = 'slash1'; }
    this.comboT = 0;
    const ax = this.world.input.axisX();
    if (ax !== 0 && this.control) this.facing = ax;
  }

  endAttack() {
    const a = this.atk;
    if (!a) return;
    this.atk = null;
    if (a.type === 'slash1' || a.type === 'slash2') this.comboT = 0.34; else this.comboNext = 'slash1';
    if (a.type === 'slash3') this.atkCd = 0.1;
    if (a.type === 'down') this.atkCd = 0.1;
  }

  spawnArc(a) {
    const f = this.facing, w = this.world, tier = this.tier;
    const sc = 1 + tier * 0.08;
    const base = { atlas: 'fx', add: true, follow: this, fps: 1 / 0.15, flip: f < 0 };
    if (a.type === 'slash1' || a.type === 'air') w.fx.sprite({ ...base, frames: ['slash_a'], ox: f * 86, oy: -58, rot: f * -0.18, scale: 1.0 * sc, grow: 1.6 });
    else if (a.type === 'slash2') w.fx.sprite({ ...base, frames: ['slash_b'], ox: f * 88, oy: -82, rot: f * -0.55, scale: 1.0 * sc, grow: 1.6 });
    else if (a.type === 'slash3') w.fx.sprite({ ...base, frames: ['slash_c'], ox: f * 104, oy: -86, rot: f * 0.12, scale: 1.08 * sc, grow: 1.3, fps: 1 / 0.2 });
    else if (a.type === 'up') w.fx.sprite({ ...base, frames: ['slash_b'], ox: f * 6, oy: -150, rot: f * -1.5, scale: 0.95 * sc, grow: 1.5 });
    else if (a.type === 'down') w.fx.sprite({ ...base, frames: ['slash_a'], ox: 0, oy: 22, rot: f * 1.57, scale: 0.8 * sc, grow: 1.0, fps: 1 / 0.22 });
    const n = 3 + tier * 2;
    w.fx.burst(this.x + f * 70, this.y - 60, n, { kind: 'spark', color: tier >= 2 ? '255,240,190' : '255,170,80', speed: [140, 420], life: [0.12, 0.3], size: [2, 3], glow: true, angle: f > 0 ? 0 : Math.PI, spread: 1.6 });
  }

  spawnWave() {
    const f = this.facing;
    this.world.addProjectile(new BladeWave(this.world, this.x + f * 70, this.y - 62, f, WAVE.dmg * this.dmgMul));
  }

  // ------------------------------------------------------------------ shooting
  tryShoot(inp, up, ax, ctl, dt) {
    if (!ctl) { this.chargeT = 0; this.chargeReady = false; return; }
    const w = this.world;
    if (inp.buffered('shoot', 0.12) && this.shootCd <= 0) {
      inp.consume('shoot');
      this.chargePaid = 0;
      if (this.embers >= SHOT.cost) {
        this.fire(up, ax, false);
        this.chargePaid = SHOT.cost;      // the press that starts a charge already spent this much of the charged shot
      } else {
        this.shootCd = 0.2; this.emberFlash = 0.5;
        w.sfx('shot_empty', this.x, { vol: 0.7 });
        w.hint('empty');
      }
      this.chargeT = 0; this.chargeReady = false;
    }
    if (this.relics.horn) {
      // a Daybreak shot burns SHOT.chargeCost embers in all, counting the shot fired by the press that began the charge
      const need = Math.max(0, SHOT.chargeCost - (this.chargePaid || 0));
      if (inp.down('shoot') && this.embers >= need) {
        this.chargeT += dt;
        if (!this.chargeReady && this.chargeT >= SHOT.chargeTime) {
          this.chargeReady = true;
          w.sfx('ember_pickup', this.x, { vol: 0.9, rate: 0.7 });
        }
        if (this.chargeT > 0.18 && Math.random() < dt * 40) {
          const a = rand(0, TAU), r = rand(26, 46), m = this.muzzle(up, ax);
          w.fx.add({ kind: 'dot', x: m.x + Math.cos(a) * r, y: m.y + Math.sin(a) * r, vx: -Math.cos(a) * r * 4, vy: -Math.sin(a) * r * 4, life: 0.22, size: 2.5, size2: 0.5, color: '255,210,130', glow: true });
        }
      } else if (!inp.down('shoot')) {
        if (this.chargeReady) {
          if (this.embers >= need) this.fire(up, ax, true, need);
          else { this.emberFlash = 0.5; w.sfx('shot_empty', this.x, { vol: 0.7 }); }
        }
        this.chargeT = 0; this.chargeReady = false; this.chargePaid = 0;
      }
    }
  }

  aim(up, ax) {
    if (up && ax === 0) return { dx: 0, dy: -1, pose: 'shootup' };
    if (up) return { dx: this.facing * 0.7071, dy: -0.7071, pose: 'shootdiag' };
    return { dx: this.facing, dy: 0, pose: 'shoot' };
  }
  muzzle(up, ax) {
    const a = this.aim(up, ax);
    if (a.pose === 'shootup') return { x: this.x + this.facing * 8, y: this.y - 118 };
    if (a.pose === 'shootdiag') return { x: this.x + this.facing * 44, y: this.y - 100 };
    return { x: this.x + this.facing * 52, y: this.y - 66 };
  }

  fire(up, ax, charged, cost = charged ? SHOT.chargeCost : SHOT.cost) {
    const w = this.world;
    if (ax !== 0 && !this.atk) this.facing = ax;
    const a = this.aim(up, ax), m = this.muzzle(up, ax);
    const ang = Math.atan2(a.dy, a.dx);
    this.embers -= cost;
    this.shootCd = SHOT.cooldown;
    const dashing = this.dashT > 0;      // mid-dash the dash pose stays (no one-frame pop, no stale recoil after it)
    if (!dashing) { this.pose = a.pose; this.poseT = 0.2; }
    if (this.atk && this.atk.t >= this.atk.def.active[1]) this.endAttack();
    w.addProjectile(new Bolt(w, m.x, m.y, a.dx, a.dy, charged, this.dmgMul));
    w.fx.sprite({ atlas: 'fx', frames: ['muzzle_0', 'muzzle_1', 'muzzle_2'], fps: 26, x: m.x, y: m.y, rot: a.dx < 0 ? ang - Math.PI : ang, flip: a.dx < 0, add: true, scale: charged ? 1.5 : 1 });
    w.fx.burst(m.x, m.y, charged ? 16 : 7, { kind: 'spark', color: '255,220,150', speed: [160, 520], life: [0.1, 0.3], size: [2, 3], glow: true, angle: ang, spread: 0.9 });
    w.sfx(charged ? 'shot_charged' : 'shot', this.x, { vol: charged ? 1 : 0.8 });
    w.shake(charged ? 7 : 2.5, charged ? 0.22 : 0.1);
    w.lightPulse(m.x, m.y, charged ? 420 : 260, '255,210,140', charged ? 0.9 : 0.6, 0.18);
    const rc = charged ? SHOT.chargeRecoil : SHOT.recoil;
    if (a.pose === 'shoot') this.vx -= this.facing * rc * (this.onGround ? 0.6 : 1);
    else if (!this.onGround && a.dy < 0) this.vy += rc * 0.4;
    if (!dashing) this.anim.play(a.pose, true);
  }

  // ------------------------------------------------------------------ animation + drawing
  pickAnim(ax, dt) {
    const an = this.anim;
    if (this.atk) {
      const fr = ATTACK_FRAMES[this.atk.type];
      an.play(this.atk.def.anim);
      let i = 0;
      if (this.atk.type === 'down') i = Math.floor(this.atk.t / 0.09) % 2;
      else for (let k = 0; k < fr.length; k++) if (this.atk.t >= fr[k]) i = k;
      an.setFrame(i);
      return;
    }
    if (this.cheer && this.onGround) { an.play('victory'); an.update(dt); return; }   // stage complete
    if (this.poseT > 0 && this.pose) { an.play(this.pose); an.update(dt); return; }
    if (this.chargeReady && this.onGround && ax === 0) { an.play('charge'); an.update(dt); return; }
    if (!this.onGround) {
      if (this.vy < -220) an.play('jump'); else if (this.vy < 160) an.play('apex'); else an.play('fall');
    } else if (this.landT > 0 && Math.abs(this.vx) < 60) an.play('land');
    else if (Math.abs(this.vx) > 40 || ax !== 0) { an.play('run'); an.speed = clamp(Math.abs(this.vx) / P.runSpeed, 0.5, 1.25); }
    else an.play('idle');
    an.update(dt);
    an.speed = 1;
  }

  draw(ctx) {
    // dash afterimages
    for (const g of this.ghosts) {
      drawFrame(ctx, g.atlas, g.frame, g.x, g.y, { flip: g.flip, alpha: 0.42 * (1 - g.t / 0.28), flash: 0.85, flashColor: '#ffb060' });
    }
    if (this.iframes > 0 && !this.dead && this.hurtLock <= 0 && this.dashT <= 0 && Math.floor(this.age * 22) % 2 === 0) return;
    const breathe = this.anim.name === 'idle' ? 1 + Math.sin(this.age * 2.4) * 0.006 : 1;
    this.anim.draw(ctx, this.x, this.y, { flip: this.facing < 0, sx: this.sx, sy: this.sy * breathe, flash: this.hurtLock > 0 ? 0.7 : 0, flashColor: '#ff5a5a' });
  }

  drawGlow(ctx) {
    if (this.dead && this.deadT > 0.6) return;
    const f = this.facing, t = this.tier;
    // the hip lantern
    glow(ctx, this.x - f * 4, this.y - 44, 34 + Math.sin(this.age * 9) * 2, '255,190,110', 0.55);
    if (t > 0) glow(ctx, this.x + f * 20, this.y - 56, 40 + t * 14, t >= 3 ? '255,240,200' : '255,160,70', 0.22 + t * 0.1);
    if (this.chargeT > 0.15) {
      const m = this.muzzle(this.world.input.down('up'), this.world.input.axisX());
      const k = Math.min(1, this.chargeT / SHOT.chargeTime);
      glow(ctx, m.x, m.y, 14 + k * 30 + (this.chargeReady ? Math.sin(this.age * 30) * 5 : 0), this.chargeReady ? '255,245,215' : '255,190,110', 0.5 + k * 0.5);
    }
  }

  lights(L) {
    const dying = this.dead ? Math.max(0, 1 - this.deadT / 1.0) : 1;
    L.add(this.x, this.y - 48, (330 + this.tier * 34 + Math.sin(this.age * 7) * 6) * (0.35 + 0.65 * dying), '255,200,140', 0.92 * dying);
  }
}
