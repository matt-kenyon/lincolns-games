// Pall Knight: a hulking armoured acolyte behind a coffin-lid tower shield, swinging a bell-headed mace. Marker 'K'.
// Level option: { type: 'enemy', name: 'knight', tx, ty, dir: 1 | -1 } (the way it faces before it notices the hero; default -1).
//
// The knight is the game's lesson in getting past a guard. While it walks or stands guard its shield covers the side
// it faces, so blade strikes and shots from that side clang off. Five ways through:
//   (a) get BEHIND it: it notices the hero behind it only after BEHIND_DELAY and takes TURN_TIME to turn round,
//       so a dash through it opens its back for two or three blows;
//   (b) PLUNGE on its helmet: a pogo whose feet are above its shoulders is never blocked
//       (after a few in a row it shrugs the hero off: see 'shrug');
//   (c) FLASHBREAK the slam: during the wind-up the shield swings open; a shot then stuns it longer than most (BREAK_MUL);
//   (d) a HEAVY blow (third combo hit) or a charged shot / Daybreak blast on the shield is still blocked, but it
//       GUARD-CRUSHES: the knight skids back and its guard stays open for CRUSH_TIME;
//   (e) after the slam its mace is stuck in the floor, then it hauls it back up: open from every side.
// Two rules keep a hero from beating it by hammering the shield: a blow on the shield makes it press forward faster
// (PRESS_MUL), so poking it from just outside its reach draws the slam; and after a guard crush its guard is braced
// against another crush until it has swung its mace (CRUSH_BRACED).
// Ordinary blows never interrupt it (no hitstun). Touching it hurts (CONTACT) except from behind its back, and a hero
// already overlapping it when it turns round or recovers is not hurt until they step out and walk into it again.
//
// States (this.state):
//   idle -> alert -> hunt (walks with its guard up, or stands guard) -> windup -> slam -> stuck -> recover -> hunt
//   hunt -> turn (hero behind it for BEHIND_DELAY)        hunt -> shrug -> shove -> shrugged -> hunt (hero camping on its helmet)
//   guard states -> crushed -> rearm -> hunt (guard crush)  stunned (flashbreak, timed by Enemy) -> rearm -> hunt
//   hunt -> home (lost the hero for LOSE_TIME) -> idle
// Guard is up (front only) in idle, alert, hunt, home and shrug. Every other state is open from every side.
import { Enemy, registerEnemy } from '../entity.js';
import { Anim, glow, drawFrame } from '../../engine/gfx.js';
import { approach, overlap, TAU } from '../../engine/util.js';
import { Shock } from '../projectiles.js';

// ---- body and stats ----------------------------------------------------------------------------------
const BOX_W = 62, BOX_H = 128;
const HP = 16, EMBERS = 4, HEAL_CHANCE = 0.25, WEIGHT = 4, CONTACT = 1;
const SHOULDER = 98;              // px above the feet: a plunge from higher than this always lands
const BEHIND_SLACK = 12;          // px: the hero counts as behind it only this far past its centre
const EDGE_REACH = 26;            // px: never slides further than this past the last floor tile

// ---- senses and walking ------------------------------------------------------------------------------
const SIGHT = 480;                // notices the hero within this many px (with a clear line of sight)
const SIGHT_DY = 260;             // ... and not further above or below than this
const LOSE_RANGE = 720, LOSE_TIME = 3.0;   // walks home after this long without seeing the hero
const ALERT_TIME = 0.4;           // raising its shield after it notices the hero
const SPEED = 58;                 // px/s
const WALK_FPS = 5;
const STEP_PULSE = [0.9, 0.65, 1.45, 0.9, 0.65, 1.45];   // speed per walk frame: a lumbering surge, averages 1
const WALK_ACCEL = 700;           // px/s^2. Low, so a knockback or a block shove reads before it plods on
const STAND_DIST = 96;            // stops and stands guard when the hero is this close in front
const WALK_DIST = 112;            // walks again when the hero is further than this
const STEP_SHAKE = 1.5, STEP_SHAKE_RANGE = 420;
const STOP_DECEL = 900;           // px/s^2 when it stops to stand, wind up or turn
const HALT_DECEL = 1200;          // px/s^2 while it slams, is stuck or recovers
const BEHIND_DELAY = 0.55;        // hero behind it this long before it starts to turn
const TURN_TIME = 0.25;
const FLINCH_TIME = 0.14;         // hurt pose shown when a blow lands while it walks or stands

// ---- the slam -----------------------------------------------------------------------------------------
const ATTACK_RANGE = 132;         // hero within this many px in front (centre to centre) starts the wind-up
const ATTACK_DY_UP = 120, ATTACK_DY_DOWN = 40;   // hero's feet at most this far above / below its own
const WINDUP = 0.7;               // attack_0 then attack_1, telegraphing (a shot now flashbreaks it)
const SLAM_TIME = 0.12;           // strike box live
const SLAM_IMPACT = 0.05;         // into the slam: the bell-head hits the floor (attack_2 -> attack_3): sound, shake, shockwave
const STUCK_TIME = 0.85;          // mace in the floor: open from every side
const RECOVER_TIME = 0.3;         // hauling it back up: still open
const ATTACK_COOLDOWN = 1.2;      // guard time after a recovery before the next wind-up
const SLAM_REACH = 128, SLAM_BACK = 22, SLAM_HEIGHT = 150, SLAM_DMG = 2;
const SLAM_LURCH = 150;           // px/s forward lurch as the mace comes down
const HEAD_X = 88;                // px in front of its centre where the bell-head lands
const SHOCK_SPEED = 440, SHOCK_LIFE = 0.95, SHOCK_DMG = 1;

// ---- the guard ------------------------------------------------------------------------------------------
const BLOCK_SHOVE = 30;           // px/s the knight is nudged back when it blocks (the sprite also jolts BLOCK_JOLT px)
const BLOCK_JOLT = 4;
const BLOCK_FLASH = 0.12;         // white-blue flash on the shield
const BRACE_TIME = 0.22;          // shows the braced guard pose after a block (when it is not walking)
const PRESS_TIME = 1.2;           // after a blow on its shield it presses forward behind it for this long ...
const PRESS_MUL = 2.8;            // ... at this many times its walking pace, so poking its shield from afar draws the slam
const CRUSH_TIME = 0.6;           // guard open after a guard crush
const CRUSH_SKID = 60;            // px skidded back
const CRUSH_SKID_TIME = 0.3;
const CRUSH_BRACED = 3.0;         // after a crush its guard braces: no second crush until it has swung its mace or this
                                  // many seconds pass (stops a mashing hero locking it in crushes, out of its own reach)
const REARM_TIME = 0.3;           // after a crush or a flashbreak: raising the shield again, still open
const REARM_COOLDOWN = 0.5;       // earliest next wind-up after a crush or a flashbreak, counted from the rearm
const BREAK_MUL = 1.4;            // flashbreak stun is this many times the normal length

// ---- the shrug (so the hero cannot camp on its helmet) ----------------------------------------------------
const POGO_LIMIT = 3;             // unblocked plunges in a row before it shrugs
const POGO_RESET = 0.9;           // streak forgotten after this long without a plunge
const ABOVE_LIMIT = 0.9;          // ... or the hero hovering over its head this long
const ABOVE_HALF_W = 64, ABOVE_HEIGHT = 200;
const ABOVE_DECAY = 1.5;          // the hover timer drains this many times faster than it fills
const SHRUG_ZONE_HALF_W = 90;     // only shrugs while the hero is still within this many px of its centre, above it
const SHRUG_TELL = 0.42;          // crouches, telegraphing: the cue to get off its helmet
const SHRUG_SHOVE = 0.14;         // strike box above its head
const SHRUG_RECOVER = 0.35;       // open
const SHRUG_HEIGHT = 190, SHRUG_HALF_W = 58, SHRUG_DMG = 1;
const SHRUG_HOP = 260;            // px/s upward bounce as it shoves
const SHRUG_COOLDOWN = 0.4;       // earliest next wind-up after a shrug

const PROJECTILE_HITS = new Set(['shot', 'charged', 'wave', 'blast']);

const ANIMS = {
  stand: { frames: ['walk_0'], fps: 1 },
  walk: ['walk', 6, WALK_FPS, true],
  guard: { frames: ['guard_0'], fps: 1 },
  windup: { frames: ['attack_0', 'attack_1'], fps: 1, loop: false },     // frames picked by time in think()
  slam: { frames: ['attack_2', 'attack_3'], fps: 1, loop: false },
  stuck: { frames: ['attack_3'], fps: 1 },
  recover: { frames: ['attack_4'], fps: 1 },
  crushed: { frames: ['stagger_0'], fps: 1 },
  stagger: { frames: ['stagger_0', 'stagger_1'], fps: 3, loop: true },
};

// Visor position per frame (logical px from the feet, facing right), measured from the art. Drives the eye glow,
// the warning glint and the stun stars so they sit on the helmet whatever the pose.
const VISOR = {
  walk_0: [-1, -113], walk_1: [2, -107], walk_2: [-1, -115], walk_3: [0, -114], walk_4: [1, -108], walk_5: [-1, -115],
  guard_0: [7, -94], attack_0: [3, -111], attack_1: [-10, -115], attack_2: [16, -106], attack_3: [28, -89], attack_4: [-2, -113],
  stagger_0: [-38, -117], stagger_1: [-52, -114], hurt_0: [-22, -118],
};

export class PallKnight extends Enemy {
  constructor(world, x, y, opts = {}) {
    super(world, x, y);
    this.w = BOX_W; this.h = BOX_H;
    this.hp = this.maxHp = HP;
    this.contact = CONTACT; this.embers = EMBERS; this.healChance = HEAL_CHANCE; this.weight = WEIGHT;
    this.hitstunTime = 0;              // poise: ordinary blows never interrupt it
    this.breakMul = BREAK_MUL;
    this.facing = opts.dir || -1;
    this.homeFacing = this.facing;
    this.anim = new Anim('knight', ANIMS);
    this.atkCd = 0;                    // time until it may start another wind-up
    this.behindT = 0;                  // how long the hero has been behind it
    this.lost = 0;                     // how long it has not seen the hero
    this.walking = false;
    this.pogoStreak = 0; this.pogoT = 0; this.aboveT = 0;
    this.blockT = 0; this.braceT = 0; this.flinchT = 0; this.joltT = 0; this.pressT = 0;
    this.bracedT = 0;                  // > 0: a heavy blow on the shield cannot crush it (it was crushed recently)
    this.touchSafe = false;           // hero overlapping it since a moment when touching it was harmless
    this.lastWalkFrame = -1;
    this.turned = false; this.impacted = false;
    this.setState('idle');
    this.anim.play('stand');
  }

  // ------------------------------------------------------------------ guard rules
  guardUp() {
    if (this.stun > 0) return false;
    const s = this.state;
    return s === 'idle' || s === 'alert' || s === 'hunt' || s === 'home' || s === 'shrug';
  }

  // Did this blow come at the shield side? Projectiles by their travel direction, blade strikes by where the hero stands.
  fromFront(hit) {
    if (PROJECTILE_HITS.has(hit.type) && hit.dir) return hit.dir === -this.facing;
    return (this.world.player.x - this.x) * this.facing > -BEHIND_SLACK;
  }

  blocks(hit) {
    if (!this.guardUp()) return false;
    if (hit.type === 'pogo' && this.world.player.y < this.y - SHOULDER) return false;   // came down on the helmet
    return this.fromFront(hit);
  }

  onBlock(hit) {
    const heavy = (hit.heavy || hit.type === 'charged' || hit.type === 'blast') && hit.type !== 'pogo';
    if (heavy && this.bracedT <= 0) { this.guardCrush(); return; }
    this.blockT = BLOCK_FLASH; this.braceT = BRACE_TIME; this.joltT = 0.1;
    if (hit.type !== 'pogo') { this.vx = -this.facing * BLOCK_SHOVE; this.pressT = PRESS_TIME; }
    if (heavy) {
      // the braced shield holds against a second heavy blow: a deeper clang
      this.blockT = BLOCK_FLASH * 1.5;
      this.world.sfx('shield_block', this.x, { vol: 0.8, rate: 0.8 });
      this.world.shake(2.5, 0.12);
    }
  }

  guardCrush() {
    const w = this.world, f = this.facing;
    this.telegraphing = false;
    this.walking = false;
    this.bracedT = CRUSH_BRACED;
    this.setState('crushed');
    this.vx = -f * (2 * CRUSH_SKID / CRUSH_SKID_TIME);       // decelerates to a stop after CRUSH_SKID px
    this.blockT = BLOCK_FLASH * 1.5;
    w.sfx('shield_block', this.x, { vol: 1, rate: 0.7 });
    w.sfx('stone_slam', this.x, { vol: 0.35, rate: 1.5 });
    w.hitstop(0.08); w.shake(5, 0.2);
    const sx = this.x + f * 36, sy = this.y - 70;
    w.fx.sprite({ atlas: 'fx', frames: ['hitcold_0', 'hitcold_1', 'hitcold_2'], fps: 16, x: sx, y: sy, add: true, scale: 1.4 });
    w.fx.burst(sx, sy, 20, { kind: 'spark', color: '220,236,255', speed: [220, 640], life: [0.2, 0.5], size: [2, 4], glow: true, angle: f > 0 ? 0 : Math.PI, spread: 2.4, grav: 500 });
    w.lightPulse(sx, sy, 320, '200,230,255', 0.8, 0.25);
    w.floatText(this.x, this.top - 26, 'GUARD BROKEN', '#d8ecff', 22);
  }

  takeHit(hit) {
    const vx = this.vx;
    const r = super.takeHit(hit);
    // a guard-crush skid carries on through the blows that land on it
    if (r === 'hit' && this.state === 'crushed' && Math.abs(vx) > Math.abs(this.vx)) this.vx = vx;
    return r;
  }

  onHurt(hit) {
    if (this.onGround) this.vy = 0;           // heavy armour: knockback never lifts it
    this.flinchT = FLINCH_TIME;
    if (hit.type === 'pogo') { this.pogoStreak++; this.pogoT = 0; }
    this.world.sfx('knight_step', this.x, { vol: 0.3, rate: 1.6, minGap: 0.06 });   // armour clank under the blow
  }

  onBreak() {
    // flashbroken in the wind-up: it reels, shield flung wide (Enemy runs the stun timer)
    this.walking = false;
    this.setState('stunned');
    this.anim.play('stagger', true);
    this.world.sfx('boss_roar1', this.x, { vol: 0.3, rate: 1.9 });
  }

  stunned(dt) { this.anim.play('stagger'); this.trackBehind(dt); }
  recover() { this.startRearm(); }             // Enemy calls this when the flashbreak stun runs out

  onDeath() {
    const w = this.world;
    // the empty armour sags and fades into the smoke
    w.fx.sprite({ atlas: 'knight', frames: ['stagger_1'], fps: 1 / 0.5, x: this.x, y: this.y, flip: this.facing < 0, vy: 40, alpha: 0.85 });
    w.sfx('shield_block', this.x, { vol: 0.8, rate: 0.6 });
    w.sfx('big_bell', this.x, { vol: 0.22, rate: 1.6 });
    w.shake(6, 0.3);
    w.fx.burst(this.x, this.y - 60, 16, { kind: 'rect', color: '58,62,78', speed: [120, 460], life: [0.5, 1.0], size: [4, 9], angle: -Math.PI / 2, spread: 2.6, grav: 1500, spin: 12 });
    w.fx.burst(this.x, this.y - 80, 14, { kind: 'dot', color: '140,230,255', speed: [30, 150], life: [0.8, 1.5], size: [2, 4], glow: true, grav: -120 });
  }

  // ------------------------------------------------------------------ helpers
  heroBehind() { return (this.world.player.x - this.x) * this.facing < -BEHIND_SLACK; }
  trackBehind(dt) { if (this.heroBehind()) this.behindT += dt; else this.behindT = 0; }
  notices() {
    const p = this.world.player;
    return this.canSeePlayer(SIGHT) && Math.abs(p.y - this.y) < SIGHT_DY;
  }
  heroAbove(halfW = ABOVE_HALF_W) {
    const p = this.world.player;
    return !p.dead && !p.onGround && Math.abs(p.x - this.x) < halfW && p.y < this.top + 6 && p.y > this.top - ABOVE_HEIGHT;   // a hero standing on a ledge above is not camping on the helmet
  }
  blockedAhead(dir) {
    const m = this.world.map;
    return m.wallAhead(this.x, this.y, dir, BOX_W / 2 + 5, 100) || !m.groundAhead(this.x, this.y, dir, EDGE_REACH);
  }
  pose(name, frame) {
    this.anim.play(name);
    if (frame !== undefined) this.anim.setFrame(frame);
  }

  stomp() {
    const w = this.world, p = w.player;
    w.sfx('knight_step', this.x, { vol: 0.6, minGap: 0.1 });
    if (Math.abs(p.x - this.x) < STEP_SHAKE_RANGE && Math.abs(p.y - this.y) < 300) w.shake(STEP_SHAKE, 0.1);
    w.fx.burst(this.x + this.facing * 8, this.y - 2, 3, { kind: 'smoke', color: '120,125,150', speed: [20, 70], life: [0.25, 0.5], size: [5, 10], alpha: 0.3, angle: -Math.PI / 2, spread: 2.6 });
  }
  footsteps() {
    const i = this.anim.index;
    if (i !== this.lastWalkFrame) { if (i === 1 || i === 4) this.stomp(); this.lastWalkFrame = i; }
  }

  // Never slides off a ledge, whatever pushed it (walking, knockback, a guard-crush skid).
  physics(dt) {
    if (this.onGround && this.vx !== 0 && !this.world.map.groundAhead(this.x, this.y, Math.sign(this.vx), EDGE_REACH)) this.vx = 0;
    super.physics(dt);
  }

  update(dt) {
    if (this.blockT > 0) this.blockT -= dt;
    if (this.braceT > 0) this.braceT -= dt;
    if (this.flinchT > 0) this.flinchT -= dt;
    if (this.joltT > 0) this.joltT -= dt;
    if (this.pressT > 0) this.pressT -= dt;
    if (this.bracedT > 0 && this.state !== 'crushed' && this.state !== 'rearm') this.bracedT -= dt;
    // Contact damage is done here instead of in Enemy.update. Its turned back does not hurt to touch, so a hero who
    // dashed through it can turn and combo its back even when the slash lunges carry them into it. And a hero who was
    // already overlapping it while that was harmless (back turned, stunned) is not hurt when it turns round or
    // recovers: only walking into it hurts. Like every enemy, it is also harmless to touch just after a blow lands on it
    // (struckRecently), so a combo whose lunges carry the hero into its open front does not hurt the hero.
    const c = this.contact;
    this.contact = 0;
    super.update(dt);
    this.contact = c;
    const p = this.world.player;
    const touching = c > 0 && !this.dead && !p.dead && overlap(this.box, p.box);
    const harmful = this.stun <= 0 && !this.struckRecently && !this.heroBehind() && (this.aggro || this.awake());
    if (!touching) this.touchSafe = false;
    else if (!harmful) this.touchSafe = true;
    else if (!this.touchSafe) this.strike(this.box, c);
  }

  // ------------------------------------------------------------------ AI
  think(dt) {
    const w = this.world;
    if (this.atkCd > 0) this.atkCd -= dt;
    this.pogoT += dt; if (this.pogoT > POGO_RESET) this.pogoStreak = 0;
    if (this.heroAbove()) this.aboveT += dt; else this.aboveT = Math.max(0, this.aboveT - dt * ABOVE_DECAY);

    switch (this.state) {
      case 'idle':
        this.vx = approach(this.vx, 0, STOP_DECEL * dt);
        this.pose('stand');
        if (this.notices()) {
          this.aggro = true; this.lost = 0;
          if (this.heroBehind()) this.setState('hunt');
          else {
            // it raises its shield and its visor flares
            this.setState('alert');
            this.pose('guard');
            const v = this.visor();
            w.lightPulse(v.x, v.y, 160, '120,230,255', 0.7, 0.4);
            w.fx.burst(v.x, v.y, 6, { kind: 'dot', color: '140,235,255', speed: [30, 110], life: [0.25, 0.5], size: [2, 3], glow: true });
            w.sfx('shield_block', this.x, { vol: 0.45, rate: 0.75 });
            w.sfx('boss_roar1', this.x, { vol: 0.22, rate: 1.8 });
          }
        }
        break;

      case 'alert':
        this.vx = approach(this.vx, 0, STOP_DECEL * dt);
        this.pose('guard');
        if (this.st >= ALERT_TIME) this.setState('hunt');
        break;

      case 'hunt': this.hunt(dt); break;

      case 'turn':
        this.vx = approach(this.vx, 0, STOP_DECEL * dt);
        this.pose('stand');
        if (!this.turned && this.st >= TURN_TIME / 2) { this.turned = true; this.facing = -this.facing; }
        if (this.st >= TURN_TIME) { this.behindT = 0; this.walking = false; this.setState('hunt'); this.stomp(); }
        break;

      case 'windup':
        this.vx = approach(this.vx, 0, STOP_DECEL * dt);
        this.pose('windup', this.st < WINDUP / 2 ? 0 : 1);
        if (this.st >= WINDUP) this.startSlam();
        break;

      case 'slam':
        this.vx = approach(this.vx, 0, HALT_DECEL * dt);
        this.pose('slam', this.st < SLAM_IMPACT ? 0 : 1);
        this.strike(this.frontBox(SLAM_REACH, -SLAM_HEIGHT, 0, SLAM_BACK), SLAM_DMG);
        if (!this.impacted && this.st >= SLAM_IMPACT) this.impact();
        if (this.st >= SLAM_TIME) this.setState('stuck');
        break;

      case 'stuck':
        this.vx = approach(this.vx, 0, HALT_DECEL * dt);
        this.pose('stuck');
        this.trackBehind(dt);
        if (this.st >= STUCK_TIME) { this.setState('recover'); w.sfx('knight_step', this.x, { vol: 0.5, rate: 0.7 }); }
        break;

      case 'recover':
        this.vx = approach(this.vx, 0, HALT_DECEL * dt);
        this.pose('recover');
        this.trackBehind(dt);
        if (this.st >= RECOVER_TIME) { this.atkCd = ATTACK_COOLDOWN; this.walking = false; this.setState('hunt'); }
        break;

      case 'crushed': {
        // skidding back with its guard flung open
        this.vx = approach(this.vx, 0, (2 * CRUSH_SKID / CRUSH_SKID_TIME / CRUSH_SKID_TIME) * dt);
        if (Math.abs(this.vx) > 60 && Math.random() < dt * 30) {
          w.fx.add({ kind: 'smoke', x: this.x + this.facing * 20, y: this.y - 4, vx: this.vx * 0.3, vy: -30, life: 0.4, size: 9, size2: 3, color: '120,125,150', alpha: 0.35 });
        }
        this.pose('crushed');
        this.trackBehind(dt);
        if (this.st >= CRUSH_TIME) this.startRearm();
        break;
      }

      case 'stunned':                     // the stun ran out between frames: Enemy.recover() normally moves it on
      case 'rearm':
        this.vx = approach(this.vx, 0, HALT_DECEL * dt);
        this.pose('recover');
        this.trackBehind(dt);
        if (this.state === 'stunned' || this.st >= REARM_TIME) {
          this.walking = false;
          this.setState('hunt');
          w.sfx('shield_block', this.x, { vol: 0.35, rate: 0.9 });
        }
        break;

      case 'shrug':
        this.vx = approach(this.vx, 0, STOP_DECEL * dt);
        this.pose('guard');
        if (this.st >= SHRUG_TELL) this.startShove();
        break;

      case 'shove':
        this.vx = 0;
        this.pose('stand');
        this.strike({ x: this.x - SHRUG_HALF_W, y: this.top - SHRUG_HEIGHT, w: SHRUG_HALF_W * 2, h: SHRUG_HEIGHT + 24 }, SHRUG_DMG);
        if (this.st >= SHRUG_SHOVE) this.setState('shrugged');
        break;

      case 'shrugged':
        this.vx = approach(this.vx, 0, HALT_DECEL * dt);
        this.pose('recover');
        this.trackBehind(dt);
        if (this.st >= SHRUG_RECOVER && this.onGround) {
          this.atkCd = Math.max(this.atkCd, SHRUG_COOLDOWN);
          this.walking = false;
          this.setState('hunt');
          this.stomp();
        }
        break;

      case 'home': {
        if (this.notices()) { this.aggro = true; this.lost = 0; this.setState('hunt'); break; }
        const d = this.home.x - this.x;
        if (Math.abs(d) < 6 || this.blockedAhead(Math.sign(d))) {
          this.vx = 0; this.facing = Math.abs(d) < 6 ? this.homeFacing : this.facing;
          this.setState('idle');
          break;
        }
        this.facing = Math.sign(d);
        this.vx = approach(this.vx, this.facing * SPEED * 0.8 * STEP_PULSE[this.anim.index % 6], WALK_ACCEL * dt);
        this.pose('walk'); this.anim.speed = 0.8;
        this.footsteps();
        break;
      }

      default: this.setState('hunt');
    }
    if (this.anim.name !== 'walk') this.anim.speed = 1;
  }

  // Aggro behaviour: plod toward the hero with the shield up, stand guard when close, slam when in reach.
  hunt(dt) {
    const p = this.world.player;
    if (!this.canSeePlayer(LOSE_RANGE)) {
      this.lost += dt;
      if (this.lost > LOSE_TIME) { this.aggro = false; this.walking = false; this.setState('home'); return; }
    } else this.lost = 0;

    // the hero is camping on its helmet: shrug them off
    if ((this.pogoStreak >= POGO_LIMIT || this.aboveT >= ABOVE_LIMIT) && this.heroAbove(SHRUG_ZONE_HALF_W) && this.onGround) { this.startShrug(); return; }

    // the hero slipped behind it: it stops, notices after a beat, then turns round
    if (this.heroBehind()) {
      this.behindT += dt;
      this.vx = approach(this.vx, 0, WALK_ACCEL * dt);
      this.pose(this.braceT > 0 ? 'guard' : 'stand');
      if (this.behindT >= BEHIND_DELAY) this.startTurn();
      return;
    }
    this.behindT = 0;

    // in reach: wind up the slam
    const dxf = (p.x - this.x) * this.facing;
    if (this.atkCd <= 0 && this.onGround && !p.dead && dxf < ATTACK_RANGE && p.y > this.y - ATTACK_DY_UP && p.y < this.y + ATTACK_DY_DOWN) {
      this.startWindup();
      return;
    }

    // walk closer (pressing forward faster just after a blow on its shield), or stand guard
    if (dxf > WALK_DIST) this.walking = true; else if (dxf < STAND_DIST) this.walking = false;
    const blocked = this.blockedAhead(this.facing);
    const go = this.walking && !blocked && this.onGround;
    const press = this.pressT > 0 ? PRESS_MUL : 1;
    const pulse = go ? STEP_PULSE[this.anim.index % 6] * press : 0;
    this.vx = approach(this.vx, this.facing * SPEED * pulse, WALK_ACCEL * press * dt);
    if (go) { this.pose('walk'); this.anim.speed = press; this.footsteps(); } else this.pose('guard');
  }

  startTurn() {
    this.setState('turn');
    this.turned = false;
    this.world.sfx('knight_step', this.x, { vol: 0.45, rate: 0.85 });
  }

  startWindup() {
    const w = this.world;
    this.setState('windup');
    this.telegraphing = true;
    this.walking = false;
    this.bracedT = 0;                  // swinging the mace opens its guard up to a crush again
    w.sfx('boss_roar1', this.x, { vol: 0.35, rate: 1.6 });
    w.sfx('knight_step', this.x, { vol: 0.4, rate: 0.8 });
  }

  startSlam() {
    this.telegraphing = false;
    this.setState('slam');
    this.impacted = false;
    this.vx = this.facing * SLAM_LURCH;
    this.world.sfx('slash3', this.x, { vol: 0.55, rate: 0.6 });
  }

  // The bell-head hits the floor: the boom, the dust and the shockwave the hero has to jump.
  impact() {
    const w = this.world, f = this.facing;
    this.impacted = true;
    const hx = this.x + f * HEAD_X;
    w.sfx('stone_slam', hx, { vol: 0.95 });
    w.sfx('big_bell', hx, { vol: 0.18, rate: 1.7 });
    w.shake(6, 0.25);
    w.fx.sprite({ atlas: 'fx', frames: ['dust_0', 'dust_1', 'dust_2'], fps: 12, x: hx, y: this.y, scale: 1.6 });
    w.fx.burst(hx, this.y - 4, 14, { kind: 'rect', color: '70,74,92', speed: [120, 420], life: [0.35, 0.7], size: [3, 7], angle: -Math.PI / 2, spread: 2.2, grav: 1500, spin: 10 });
    w.fx.burst(hx, this.y - 6, 10, { kind: 'smoke', color: '110,115,140', speed: [40, 160], life: [0.4, 0.9], size: [10, 22], alpha: 0.35, angle: -Math.PI / 2, spread: 2.8 });
    w.fx.burst(hx, this.y - 10, 10, { kind: 'spark', color: '200,230,255', speed: [150, 420], life: [0.15, 0.35], size: [2, 3], glow: true, angle: -Math.PI / 2, spread: 2.4, grav: 800 });
    w.lightPulse(hx, this.y - 30, 260, '180,220,255', 0.6, 0.25);
    if (w.map.groundAhead(this.x, this.y, f, HEAD_X + 8)) {
      w.addProjectile(new Shock(w, this.x + f * (HEAD_X + 10), this.y, f, { speed: SHOCK_SPEED, life: SHOCK_LIFE, dmg: SHOCK_DMG }));
    }
  }

  startRearm() {
    this.setState('rearm');
    this.atkCd = Math.max(this.atkCd, REARM_COOLDOWN);
  }

  startShrug() {
    this.setState('shrug');
    this.telegraphing = true;
    this.walking = false;
    this.pogoStreak = 0; this.aboveT = 0;
    this.world.sfx('boss_roar1', this.x, { vol: 0.3, rate: 1.8 });
  }

  startShove() {
    const w = this.world;
    this.telegraphing = false;
    this.setState('shove');
    if (this.onGround) this.vy = -SHRUG_HOP;
    w.sfx('shield_block', this.x, { vol: 0.8, rate: 0.6 });
    w.shake(3, 0.15);
    w.fx.burst(this.x, this.top + 10, 14, { kind: 'spark', color: '200,230,255', speed: [220, 560], life: [0.15, 0.4], size: [2, 3], glow: true, angle: -Math.PI / 2, spread: 1.4 });
    w.fx.burst(this.x, this.top + 20, 8, { kind: 'smoke', color: '120,125,150', speed: [60, 200], life: [0.3, 0.6], size: [8, 16], alpha: 0.3, angle: -Math.PI / 2, spread: 1.8 });
  }

  // ------------------------------------------------------------------ drawing
  // Horizontal / vertical squash: the paper-flip turn, the crouch before a shrug, the spring up of the shove, breathing.
  squash() {
    switch (this.state) {
      case 'turn': return { sx: 0.45 + 0.55 * Math.abs(Math.cos((Math.PI * Math.min(this.st, TURN_TIME)) / TURN_TIME)), sy: 1 };
      case 'shrug': { const k = Math.min(1, this.st / 0.15); return { sx: 1 + 0.04 * k, sy: 1 - 0.08 * k }; }
      case 'shove': { const k = 1 - this.st / SHRUG_SHOVE; return { sx: 1 - 0.05 * k, sy: 1 + 0.1 * k }; }
      case 'idle': case 'hunt': case 'alert': return { sx: 1, sy: 1 + Math.sin(this.age * 2.2) * 0.008 };
      default: return { sx: 1, sy: 1 };
    }
  }

  draw(ctx) {
    if (!this.anim) return;
    let flash = this.flash > 0 ? Math.min(1, this.flash / 0.08) : 0, color = '#fff', dx = 0;
    if (flash <= 0 && this.blockT > 0) { flash = 0.22 * Math.min(1, this.blockT / BLOCK_FLASH); color = '#9ccfff'; }
    if (flash <= 0 && this.telegraphing) { flash = 0.28 + 0.28 * Math.sin(this.age * 38); color = '#aef4ff'; }
    if (this.stun > 0) { dx = Math.sin(this.age * 60) * 1.6; if (flash <= 0) { flash = 0.22 + 0.12 * Math.sin(this.age * 20); color = '#ffe6a8'; } }
    if (this.state === 'crushed') dx += Math.sin(this.age * 70) * 1.5 * Math.max(0, 1 - this.st / 0.3);
    if (this.state === 'shrug') dx += Math.sin(this.age * 55) * 1.3;       // trembling as it gathers itself to shove
    if (this.joltT > 0) dx -= this.facing * BLOCK_JOLT * (this.joltT / 0.1);
    const { sx, sy } = this.squash();
    const opts = { flip: this.facing < 0, flash, flashColor: color, sx, sy };
    // a brief flinch pose when a blow lands while it walks or stands
    const n = this.anim.name;
    if (this.flinchT > 0 && (n === 'stand' || n === 'walk' || n === 'guard')) drawFrame(ctx, 'knight', 'hurt_0', this.x + dx, this.y, opts);
    else this.anim.draw(ctx, this.x + dx, this.y, opts);
  }

  // Where the visor is right now, in world px.
  visor() {
    const n = this.anim.name;
    const frame = this.flinchT > 0 && (n === 'stand' || n === 'walk' || n === 'guard') ? 'hurt_0' : this.anim.frame;
    const v = VISOR[frame] || VISOR.walk_0;
    const { sx, sy } = this.squash();
    return { x: this.x + v[0] * this.facing * sx, y: this.y + v[1] * sy };
  }

  drawGlow(ctx) {
    const v = this.visor();
    glow(ctx, v.x + this.facing * 3, v.y, 11, '120,235,255', 0.5 * (0.8 + 0.2 * Math.sin(this.age * 4)));
    if (this.blockT > 0) {
      // white-blue flare along the shield face
      const k = Math.min(1, this.blockT / BLOCK_FLASH), sx = this.x + this.facing * 34;
      for (const oy of [-28, -62, -96]) glow(ctx, sx, this.y + oy, 38 * (0.8 + 0.4 * k), '205,232,255', 0.75 * k);
    }
    if (this.telegraphing) {
      // the warning glint: the cue to shoot for a flashbreak
      const gx = v.x, gy = Math.min(v.y - 40, this.top - 14);
      const s = 0.7 + 0.3 * Math.sin(this.age * 30);
      glow(ctx, gx, gy, 26 * s, '170,245,255', 0.9);
      drawFrame(ctx, 'fx', 'flashbreak_0', gx, gy, { scale: 0.16 * s, add: true, alpha: 0.9, rot: this.age * 3 });
    }
    if (this.stun > 0) {
      // orbiting sparks over the helmet: it is open, hit it with the blade
      for (let i = 0; i < 3; i++) {
        const a = this.age * 5 + (i * TAU) / 3;
        glow(ctx, v.x + Math.cos(a) * 22, v.y - 30 + Math.sin(a) * 7, 9, '255,225,150', 0.9);
      }
    }
  }

  lights(L) {
    super.lights(L);
    const v = this.visor();
    L.add(v.x, v.y, 70, '120,230,255', 0.25);
  }
}

registerEnemy('knight', 'K', PallKnight);
