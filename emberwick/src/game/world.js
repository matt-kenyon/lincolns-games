// The World: one loaded stage. Owns the map, every entity, the camera, lighting and effects, and offers the
// services that the player, enemies and objects call (damage, sound, shake, loot, checkpoints).
import { TILE, VIEW_W, VIEW_H, KINDLE, FLASHBREAK } from './config.js';
import { TileMap, tileCx, tileBottom, tileCy } from './tilemap.js';
import { Camera } from './camera.js';
import { Lighting } from './lighting.js';
import { Backdrop } from './backdrop.js';
import { Terrain } from './terrain.js';
import { Particles } from '../engine/particles.js';
import { Player } from './player.js';
import { ENEMIES, ENEMY_MARKERS } from './entity.js';
import { Lamp, Breakable, EmberMote, Tallow, RelicCache, Gate, Mover, Crumble, Pendulum, Brazier, Hint, Decor } from './objects.js';
import { THEMES } from './themes.js';
import { text, glow, drawFrame } from '../engine/gfx.js';
import { chance, clamp, overlap, rand } from '../engine/util.js';

const TIPS = {
  empty: 'Out of embers. Strike with your blade to kindle more.',
};

export class World {
  // game: {input, audio, assets, run}. level: a level module's default export. state: {lit: [lamp ids], checkpoint: lamp id | null}
  constructor(game, level, state = {}) {
    this.game = game;
    this.input = game.input; this.audio = game.audio; this.assets = game.assets; this.run = game.run;
    this.level = level;
    this.theme = THEMES[level.theme] || THEMES.street;
    this.map = new TileMap(level.rows);
    this.cam = new Camera(this.map);
    this.fx = new Particles();
    this.light = new Lighting();
    this.light.setAmbient(this.theme.ambient || [150, 155, 190], true);
    this.backdrop = new Backdrop(this, this.theme);
    this.terrain = new Terrain(this, this.theme);
    this.enemies = []; this.projectiles = []; this.objects = [];
    this.decorBack = []; this.decorFront = [];
    this.lamps = [];
    this.boss = null;
    this.time = 0;
    this.stopT = 0;                    // hit-stop timer (world frozen)
    this.slowT = 0; this.slowScale = 1;
    this.flashes = [];
    this.texts = [];                   // floating world text
    this.prompts = [];
    this.hintText = null; this.hintT = 0;
    this.tipCount = {};
    this.toasts = [];
    this.stats = { kills: 0, lamps: 0, lampsTotal: 0, breaks: 0, hits: 0, time: 0 };
    this.done = false;                 // stage complete, waiting for the scene to take over
    this.dead = false;
    this.onBrazier = null;             // boss arena hook
    this.checkpoint = null;
    this.debug = false;
    this.cold = true;                  // the first draw warms up the stage's pictures (see warmUp)
    this.build(state);
  }

  // ------------------------------------------------------------------ construction
  build(state) {
    const lit = new Set(state.lit || []);
    let start = null;
    const lampMarks = [];
    for (const m of this.map.markers) {
      const x = tileCx(m.tx), y = tileBottom(m.ty);
      const en = ENEMY_MARKERS[m.ch];
      if (en) { this.spawnEnemy(en, x, y, m); continue; }
      switch (m.ch) {
        case 'P': start = { x, y }; break;
        case 'L': lampMarks.push({ x, y }); break;
        case 'E': this.objects.push(new Gate(this, x, y)); break;
        case 'R': if (this.level.relic) this.objects.push(new RelicCache(this, x, y, this.level.relic)); break;
        case 'c': this.objects.push(new Breakable(this, x, y, 'crate')); break;
        case 'b': this.objects.push(new Breakable(this, x, y, 'barrel')); break;
        case 'u': this.objects.push(new Breakable(this, x, y, 'urn')); break;
        case 't': this.objects.push(new Tallow(this, x, y)); break;
        case 'e': { const e = new EmberMote(this, x, tileCy(m.ty)); e.vx = e.vy = 0; e.delay = 0; e.rest = true; this.objects.push(e); break; }
        case '~': this.objects.push(new Crumble(this, m.tx * TILE, m.ty * TILE)); break;
        case 'F': this.objects.push(new Brazier(this, x, y)); break;
        default: console.warn(`[level ${this.level.id}] unknown marker '${m.ch}' at ${m.tx},${m.ty}`);
      }
    }
    lampMarks.sort((a, b) => a.x - b.x || a.y - b.y);
    lampMarks.forEach((l, i) => {
      const lamp = new Lamp(this, l.x, l.y, { id: i });
      if (lit.has(i)) lamp.light(true);
      this.lamps.push(lamp); this.objects.push(lamp);
    });
    this.stats.lampsTotal = this.lamps.length;
    this.stats.lamps = this.lamps.filter((l) => l.lit).length;

    for (const o of this.level.objects || []) this.addLevelObject(o);

    if (!start) { start = { x: TILE * 3, y: TILE * 3 }; console.warn(`[level ${this.level.id}] no P marker`); }
    this.startPos = start;
    let spawn = start;
    if (state.checkpoint !== null && state.checkpoint !== undefined && this.lamps[state.checkpoint]) {
      const l = this.lamps[state.checkpoint];
      spawn = { x: l.x + 40, y: l.y };
      this.checkpoint = l;
    }
    this.player = new Player(this, spawn.x, spawn.y, this.run);
    this.cam.snap(this.player);
    if (this.level.setup) this.level.setup(this);
  }

  // Level 'objects' entries. tx, ty are tile coordinates; things stand on the bottom of their cell.
  addLevelObject(o) {
    const x = tileCx(o.tx || 0), y = tileBottom(o.ty || 0);
    switch (o.type) {
      case 'hint': this.objects.push(new Hint(this, (o.tx || 0) * TILE, (o.ty || 0) * TILE, (o.w || 6) * TILE, (o.h || 4) * TILE, o.text, o)); break;
      case 'mover': this.objects.push(new Mover(this, o.tx * TILE, o.ty * TILE, (o.w || 3) * TILE, (o.dx || 0) * TILE, (o.dy || 0) * TILE, o.time || 3, o.phase || 0)); break;
      case 'pendulum': this.objects.push(new Pendulum(this, x, o.ty * TILE, o.length || 260, o.amp === undefined ? 1 : o.amp, o.period || 2.6, o.phase || 0)); break;
      case 'crumble': this.objects.push(new Crumble(this, o.tx * TILE, o.ty * TILE)); break;
      case 'brazier': this.objects.push(new Brazier(this, x, y)); break;
      case 'enemy': this.spawnEnemy(o.name, x, y, o); break;
      case 'decor': {
        const d = new Decor(o.atlas || this.theme.props, o.prop, x + (o.ox || 0), (o.hang ? o.ty * TILE : y) + (o.oy || 0), o);
        (d.layer === 'front' ? this.decorFront : this.decorBack).push(d);
        break;
      }
      default: console.warn(`[level ${this.level.id}] unknown object type '${o.type}'`);
    }
  }

  spawnEnemy(name, x, y, opts = {}) {
    const cls = ENEMIES[name];
    if (!cls) { console.warn(`[world] unknown enemy '${name}'`); return null; }
    const e = new cls(this, x, y, opts);
    this.enemies.push(e);
    return e;
  }
  spawn(e) { this.enemies.push(e); return e; }
  addProjectile(p) { this.projectiles.push(p); return p; }
  addObject(o) { this.objects.push(o); return o; }
  *bodies() { yield this.player; for (const e of this.enemies) yield e; for (const o of this.objects) if (o.collides) yield o; }

  // ------------------------------------------------------------------ services
  sfx(name, x, opts = {}) {
    let pan = 0, vol = opts.vol === undefined ? 1 : opts.vol;
    if (x !== undefined && x !== null) {
      const d = (x - (this.cam.x + VIEW_W / 2)) / (VIEW_W * 0.6);
      pan = clamp(d, -1, 1) * 0.7;
      const far = Math.abs(d) - 1.1;
      if (far > 0) vol *= Math.max(0, 1 - far * 1.4);
    }
    if (vol <= 0.01) return;
    this.audio.sfx(name, { ...opts, vol, pan });
  }
  shake(mag, dur = 0.2) { this.cam.shake(mag, dur); if (mag >= 4) this.input.rumble(Math.min(1, mag / 10), Math.round(dur * 1000)); }
  hitstop(sec) { this.stopT = Math.max(this.stopT, sec); }
  slowmo(scale, sec) { this.slowScale = scale; this.slowT = sec; }
  flash(color, alpha, time) { this.flashes.push({ color, alpha, time, t: 0 }); }
  lightPulse(x, y, r, color, intensity, time) { this.light.pulse(x, y, r, color, intensity, time); }
  floatText(x, y, str, color = '#ffe2a8', size = 22) { this.texts.push({ x, y, str, color, size, t: 0 }); }
  toast(str) { if (str) this.toasts.push({ str, t: 0 }); }
  showHint(str) { this.hintText = str; this.hintT = 0.25; }
  hint(key) {
    this.tipCount[key] = (this.tipCount[key] || 0) + 1;
    if (this.tipCount[key] <= 3 && TIPS[key]) { this.hintText = TIPS[key]; this.hintT = 2.6; }
  }
  prompt(x, y, str) { this.prompts.push({ x, y, str }); }
  keys(str) { return str.replace(/\{(\w+)\}/g, (_, a) => `[${this.input.label(a)}]`); }

  // ------------------------------------------------------------------ combat
  // The player's blade. hitSet remembers what this swing already struck.
  playerAttack(box, hit, hitSet) {
    const res = { hits: 0, enemyHits: 0, blocked: false, pogo: false };
    for (const e of this.enemies) {
      if (e.dead || hitSet.has(e) || !overlap(box, e.box)) continue;
      const r = e.takeHit(hit);
      if (r === 'ignore') continue;
      hitSet.add(e);
      if (r === 'hit') { res.hits++; res.enemyHits++; } else { res.blocked = true; this.blockFx(e, hit); }
    }
    for (const p of this.projectiles) {
      if (p.friendly || !p.slashable || p.remove || !overlap(box, p.box)) continue;
      p.takeHit(hit); res.hits++;
      this.player.addEmbers(1); this.player.addKindle(4);
    }
    for (const o of this.objects) {
      if (!o.hittable || o.remove || hitSet.has(o) || !overlap(box, o.box)) continue;
      const r = o.onHit(hit);
      if (r === 'ignore') continue;
      hitSet.add(o);
      if (r === 'hit') { res.hits++; res.pogo = true; } else res.blocked = true;
    }
    if (hit.type === 'pogo' && this.map.rectSpikes(box.x, box.y, box.w, box.h)) res.pogo = true;
    return res;
  }

  // The player's shots. A shot that lands during an enemy's wind-up flashbreaks it.
  playerShot(box, hit, hitSet) {
    const res = { hits: 0, blocked: false };
    for (const e of this.enemies) {
      if (e.dead || hitSet.has(e) || !overlap(box, e.box)) continue;
      const broke = hit.type !== 'wave' && e.tryFlashbreak();
      const r = e.takeHit(hit);
      if (r === 'ignore' && !broke) continue;
      hitSet.add(e);
      if (broke) this.flashbreak(e);
      if (r === 'block' && !broke) { res.blocked = true; this.blockFx(e, hit); continue; }
      res.hits++;
      this.player.addKindle(KINDLE.perShot);
    }
    for (const p of this.projectiles) {
      if (p.friendly || !p.slashable || p.remove || !overlap(box, p.box)) continue;
      p.takeHit(hit); res.hits++;
    }
    for (const o of this.objects) {
      if (!o.hittable || o.remove || hitSet.has(o) || !overlap(box, o.box)) continue;
      const r = o.onHit(hit);
      if (r === 'ignore') continue;
      hitSet.add(o);
      if (r === 'hit') res.hits++; else res.blocked = true;
    }
    return res;
  }

  flashbreak(e) {
    const p = this.player;
    this.hitstop(FLASHBREAK.stop);
    this.slowmo(0.4, 0.28);
    this.shake(6, 0.2);
    this.sfx('flashbreak', e.x, { vol: 1 });
    this.fx.sprite({ atlas: 'fx', frames: ['flashbreak_0', 'flashbreak_1'], fps: 9, x: e.x, y: e.cy, add: true, scale: 1.1, grow: 0.8 });
    this.fx.burst(e.x, e.cy, 22, { kind: 'spark', color: '255,245,210', speed: [180, 640], life: [0.2, 0.55], size: [2, 4], glow: true });
    this.lightPulse(e.x, e.cy, 520, '255,240,210', 1, 0.35);
    this.floatText(e.x, e.top - 24, 'FLASHBREAK', '#fff3c4', 24);
    p.addEmbers(FLASHBREAK.refund); p.addKindle(KINDLE.perBreak);
    this.stats.breaks++;
  }

  blockFx(e, hit) {
    const px = this.player.x;
    const x = e.x + (px < e.x ? -e.w / 2 : e.w / 2), y = e.cy - 10;
    this.sfx(hit.type === 'slash' || hit.type === 'pogo' ? 'slash_metal' : 'shield_block', x, { vol: 0.8 });
    this.fx.burst(x, y, 10, { kind: 'spark', color: '200,225,255', speed: [160, 480], life: [0.15, 0.35], size: [2, 3], glow: true, angle: px < e.x ? Math.PI : 0, spread: 2 });
    this.fx.sprite({ atlas: 'fx', frames: ['hitcold_0', 'hitcold_1'], fps: 20, x, y, add: true, scale: 0.6 });
  }

  onEnemyHit(e, hit, dmg) {
    const px = this.player.x;
    const x = clamp(px + Math.sign(e.x - px || 1) * 40, e.x - e.w / 2, e.x + e.w / 2), y = e.cy + rand(-14, 6);
    if (hit.type === 'slash' || hit.type === 'pogo') {
      this.sfx(chance(0.5) ? 'slash_hit1' : 'slash_hit2', x, { vol: 0.7, minGap: 0.04 });
      this.fx.sprite({ atlas: 'fx', frames: ['hit_0', 'hit_1', 'hit_2', 'hit_3'], fps: 24, x, y, add: true, scale: hit.heavy ? 1.5 : 1, rot: rand(0, 6) });
      this.fx.burst(x, y, hit.heavy ? 18 : 9, { kind: 'spark', color: '255,200,120', speed: [160, hit.heavy ? 720 : 480], life: [0.15, 0.4], size: [2, 4], glow: true, angle: hit.dir > 0 ? -0.3 : Math.PI + 0.3, spread: 1.9, grav: 600 });
    }
    // dark ichor flecks
    this.fx.burst(x, y, 5, { kind: 'dot', color: '30,16,60', speed: [80, 300], life: [0.25, 0.5], size: [3, 6], angle: hit.dir > 0 ? -0.4 : Math.PI + 0.4, spread: 1.6, grav: 900, alpha: 0.9 });
  }

  onEnemyKilled(e, hit) {
    this.stats.kills++;
    const big = e.maxHp >= 14;
    this.sfx(chance(0.5) ? 'enemy_die1' : 'enemy_die2', e.x, { vol: 0.75 });
    this.fx.sprite({ atlas: 'fx', frames: ['smoke_0', 'smoke_1', 'smoke_2', 'smoke_3'], fps: 11, x: e.x, y: e.cy, scale: Math.max(0.8, e.h / 90), vy: -30 });
    this.fx.burst(e.x, e.cy, big ? 26 : 14, { kind: 'smoke', color: '28,18,52', speed: [30, 200], life: [0.4, 1.0], size: [10, 26], alpha: 0.7, grav: -90, jitter: e.w / 3 });
    this.fx.burst(e.x, e.cy, big ? 16 : 8, { kind: 'dot', color: '140,230,255', speed: [60, 320], life: [0.3, 0.7], size: [2, 4], glow: true });
    if (hit && hit.heavy) { this.hitstop(0.06); this.shake(5, 0.18); }
    else { this.hitstop(0.035); this.shake(3, 0.12); }          // every kill lands with a little crunch
    this.dropLoot(e.x, e.cy, { embers: e.embers, heal: e.healChance });
    if (e === this.boss) this.boss = null;
  }

  dropLoot(x, y, { embers = 0, heal = 0 } = {}) {
    for (let i = 0; i < embers; i++) this.objects.push(new EmberMote(this, x + rand(-8, 8), y + rand(-8, 8)));
    const p = this.player;
    if (heal > 0 && p.hp < p.maxHp && chance(heal * (this.run.easy ? 2.5 : 1) * (1 + (p.maxHp - p.hp) * 0.5))) this.objects.push(new Tallow(this, x, y, true));
  }

  // Enemy attacks: hurt the player if their body overlaps the box.
  strikePlayer(box, dmg, fromX) {
    const p = this.player;
    if (p.dead || p.invulnerable) return false;
    if (!overlap(box, p.box)) return false;
    return this.hurtPlayer(dmg, fromX);
  }
  hurtPlayer(dmg, fromX, opts) {
    const ok = this.player.hurt(dmg, fromX, opts);
    if (ok) this.stats.hits++;
    return ok;
  }

  onPlayerDeath() { this.dead = true; this.game.onPlayerDeath(this); }

  // Fell into a pit: lose a flame and return to the last solid footing.
  playerFell() {
    const p = this.player;
    if (p.dead) return;
    if (!this.run.easy) { p.hp -= 1; this.stats.hits++; }
    p.kindle = 0;
    this.sfx('hurt', p.x, { vol: 0.8 });
    this.flash('10,10,20', 1, 0.5);
    if (p.hp <= 0) { p.y = this.map.pxH + 100; p.vy = 0; p.die(); return; }
    p.x = p.safe.x; p.y = p.safe.y; p.vx = p.vy = 0;
    p.iframes = 1.4; p.atk = null; p.dashT = 0; p.hurtLock = 0.4; p.onGround = true;
    p.airDash = false; p.airJump = false; p.hangUsed = false;   // set straight onto the ground, he never "lands": give the air moves back here
    p.anim.play('land', true);
    this.input.consume('jump'); this.input.consume('dash');
    this.cam.snap(p);
  }

  onLampLit(lamp) {
    this.stats.lamps = this.lamps.filter((l) => l.lit).length;
    this.toast(`LAMP LIT   ${this.stats.lamps} / ${this.stats.lampsTotal}`);
    this.game.onLampLit(this, lamp);
  }
  setCheckpoint(lamp) { this.checkpoint = lamp; }

  grantRelic(id, cache) {
    this.run.relics[id] = true;
    this.sfx('big_bell', cache.x, { vol: 0.7 });
    this.fx.burst(cache.x, cache.y - 80, 40, { kind: 'dot', color: '255,215,150', speed: [80, 520], life: [0.5, 1.3], size: [2, 5], glow: true, drag: 1.2 });
    this.lightPulse(cache.x, cache.y - 80, 700, '255,215,150', 1, 0.8);
    this.player.refill();
    this.game.onRelic(this, id);
  }

  completeStage() {
    if (this.done) return;
    this.done = true;
    this.stats.time = this.time;
    this.player.control = false;
    this.player.cheer = true; this.player.atk = null; this.player.dashT = 0;
    this.player.god = true;            // the stage is won: nothing may hurt the hero while the scene fades out
    this.game.onStageComplete(this);
  }

  // ------------------------------------------------------------------ update (fixed step)
  update(dt) {
    this.light.update(dt);
    for (let i = this.flashes.length - 1; i >= 0; i--) { const f = this.flashes[i]; f.t += dt; if (f.t >= f.time) this.flashes.splice(i, 1); }
    for (let i = this.texts.length - 1; i >= 0; i--) { const t = this.texts[i]; t.t += dt; t.y -= 34 * dt; if (t.t >= 1.1) this.texts.splice(i, 1); }
    for (let i = this.toasts.length - 1; i >= 0; i--) { const t = this.toasts[i]; t.t += dt; if (t.t >= 3) this.toasts.splice(i, 1); }
    if (this.hintT > 0) this.hintT -= dt;
    this.backdrop.update(dt);

    if (this.stopT > 0) {
      this.stopT -= dt;
      this.fx.update(dt * 0.15);
      this.cam.update(dt, this.player);
      return;
    }
    if (this.slowT > 0) { this.slowT -= dt; dt *= this.slowScale; }
    this.time += dt;
    this.prompts.length = 0;

    for (const o of this.objects) if (!o.remove) o.update(dt);
    this.player.update(dt);
    for (const e of this.enemies) if (!e.remove) e.update(dt);
    for (const p of this.projectiles) if (!p.remove) p.update(dt);
    this.separate(dt);
    if (this.level.update) this.level.update(this, dt);

    this.enemies = this.enemies.filter((e) => !e.remove);
    this.projectiles = this.projectiles.filter((p) => !p.remove);
    this.objects = this.objects.filter((o) => !o.remove);

    this.fx.update(dt);
    this.cam.update(dt, this.player);
  }

  // Ground enemies gently push apart so a crowd never stacks into one blob. Never off a ledge or into a wall.
  separate(dt) {
    const es = this.enemies, m = this.map;
    for (let i = 0; i < es.length; i++) {
      const a = es[i];
      if (a.dead || a.anchorY !== 1 || !a.onGround || a.weight === Infinity || a.noSeparate) continue;
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j];
        if (b.dead || b.anchorY !== 1 || !b.onGround || b.weight === Infinity || b.noSeparate) continue;
        const dx = b.x - a.x, need = (a.w + b.w) * 0.42;
        if (Math.abs(dx) >= need || Math.abs(a.y - b.y) > 30) continue;
        const dir = dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx);
        const push = Math.min(need - Math.abs(dx), 140 * dt) / 2;
        if (m.groundAhead(a.x, a.y, -dir, a.w / 2 + 4) && !m.wallAhead(a.x, a.y, -dir, a.w / 2 + 2)) a.x -= dir * push;
        if (m.groundAhead(b.x, b.y, dir, b.w / 2 + 4) && !m.wallAhead(b.x, b.y, dir, b.w / 2 + 2)) b.x += dir * push;
      }
    }
  }

  // ------------------------------------------------------------------ draw
  // The first frame that shows a picture the browser has not decoded yet stalls on it (14 to 24 ms measured in the first
  // seconds of stage 1, up to 21 ms when a new kind of enemy first walks on screen). On the stage's first frame, which the
  // fade-in still hides, draw every picture the stage can show once at full size; the rest of the frame paints over them.
  warmUp(ctx) {
    this.cold = false;
    const A = this.assets, th = this.theme, pics = new Set();
    const atlas = (n) => { const a = n && A.atlases[n]; if (a) pics.add(a.img); };
    for (const n of ['hero', 'heroc', 'fx', 'common', 'ui', th.props, ...Object.keys(ENEMIES)]) atlas(n);
    for (const e of this.enemies) if (e.anim) { atlas(e.anim.atlas); for (const k in e.anim.defs) atlas(e.anim.defs[k].atlas); }
    for (const d of this.decorBack.concat(this.decorFront)) atlas(d.atlas);
    if (this.objects.some((o) => o.isBrazier)) atlas('arena');
    for (const L of th.layers) { pics.add(A.img(L.img)); if (L.alt) pics.add(A.img(L.alt)); }
    for (const k in th.tiles || {}) pics.add(A.img(th.tiles[k]));
    for (const im of pics) if (im) ctx.drawImage(im, 0, 0);
  }

  draw(ctx, frameDt) {
    if (this.cold) this.warmUp(ctx);
    const cam = this.cam, L = this.light;
    const cx = cam.vx, cy = cam.vy;
    this.backdrop.draw(ctx, cam);

    ctx.save();
    ctx.translate(-cx, -cy);
    const vis = (o, m = 260) => o.x > cx - m && o.x < cx + VIEW_W + m && o.y > cy - m && o.y < cy + VIEW_H + m + 200;
    // decor can hang from its top, stand on its bottom or turn about its centre: allow its full size either way
    const decorVis = (d) => d.x + d.halfW > cx - 100 && d.x - d.halfW < cx + VIEW_W + 100 && d.y + d.halfW * 2 > cy - 100 && d.y - d.halfW * 2 < cy + VIEW_H + 100;

    for (const d of this.decorBack) if (decorVis(d)) d.draw(ctx, this.time);
    this.terrain.draw(ctx, cam);
    for (const o of this.objects) if (vis(o, 400)) o.draw(ctx);
    for (const e of this.enemies) if (vis(e)) e.draw(ctx);
    this.player.draw(ctx);
    for (const p of this.projectiles) if (vis(p)) p.draw(ctx);
    this.fx.draw(ctx, false, cam);
    for (const d of this.decorFront) if (decorVis(d)) d.draw(ctx, this.time);
    ctx.restore();

    // lights
    L.begin();
    for (const o of this.objects) if (vis(o, 700)) o.lights(L);
    for (const e of this.enemies) if (vis(e, 500)) e.lights(L);
    for (const p of this.projectiles) p.lights(L);
    this.player.lights(L);
    if (this.level.lights) this.level.lights(this, L);
    L.render(ctx, cam);

    // emissive pass
    ctx.save();
    ctx.translate(-cx, -cy);
    for (const o of this.objects) if (vis(o, 400)) o.drawGlow(ctx);
    for (const e of this.enemies) if (vis(e)) e.drawGlow(ctx);
    this.player.drawGlow(ctx);
    for (const p of this.projectiles) if (vis(p)) p.drawGlow(ctx);
    this.fx.draw(ctx, true, cam);
    for (const t of this.texts) {
      const k = t.t / 1.1;
      text(ctx, t.str, t.x, t.y, { size: t.size * (1 + 0.25 * Math.max(0, 1 - t.t * 6)), color: t.color, align: 'center', alpha: 1 - k * k, weight: 700, spacing: 2 });
    }
    for (const p of this.prompts) text(ctx, this.keys(p.str), p.x, p.y, { size: 20, align: 'center', color: '#ffe9c0' });
    this.prompts.length = 0;           // pushed while drawing (the gate's): never let them pile up while paused
    if (this.debug) this.drawDebug(ctx);
    ctx.restore();

    this.backdrop.drawFront(ctx, cam, frameDt);

    for (const f of this.flashes) {
      const k = 1 - f.t / f.time;
      ctx.fillStyle = `rgba(${f.color},${f.alpha * k})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }

  drawDebug(ctx) {
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#3f3';
    const b = this.player.box; ctx.strokeRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = '#f55';
    for (const e of this.enemies) { const q = e.box; ctx.strokeRect(q.x, q.y, q.w, q.h); text(ctx, `${e.state} ${e.hp}`, e.x, q.y - 6, { size: 12, align: 'center', font: 'text' }); }
    ctx.strokeStyle = '#ff3';
    for (const o of this.objects) { const q = o.box; ctx.strokeRect(q.x, q.y, q.w, q.h); }
    for (const p of this.projectiles) { const q = p.box; ctx.strokeRect(q.x, q.y, q.w, q.h); }
    const a = this.player.atk;
    if (a && a.t >= a.def.active[0] && a.t <= a.def.active[1]) {
      const bx = a.def.box, f = this.player.facing;
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(f > 0 ? this.player.x + bx[0] : this.player.x - bx[1], this.player.y + bx[2], bx[1] - bx[0], bx[3] - bx[2]);
    }
    ctx.restore();
  }
}

export { glow, drawFrame };
