// Game flow: title, story, stages, pause, relic pop-up, death and respawn, stage tally, ending and credits.
import { VIEW_W, VIEW_H, SAVE_KEY } from './config.js';
import { World } from './world.js';
import { Hud } from './hud.js';
import { LEVELS, TESTROOM } from './levels/index.js';
import { RELICS } from './objects.js';
import './enemies/index.js';
import { text, wrap, drawFrame, glow, frameSize } from '../engine/gfx.js';
import { clamp, ease, fmtTime } from '../engine/util.js';

const STORY = [
  { img: 'story_1', lines: ['Emberwick was a city of ten thousand lamps.', 'Every dusk the Lamplighters walked its streets, and no shadow outlived the night.'] },
  { img: 'story_2', lines: ['Then the moon went black.', 'Something climbed the bell tower with a snuffer as tall as a steeple and put the lamps out, one street at a time.'] },
  { img: 'story_3', lines: ['The Gloam came up from the crypts, and the Lamplighters fell.', 'You are the last. Your blade still burns.'] },
];

const TOUCH_CONTROLS = [
  ['Move', 'stick left / right'], ['Jump', 'JUMP'], ['Blade', 'BLADE'], ['Flare pistol', 'PISTOL (hold to charge)'], ['Dash', 'DASH'],
  ['Aim up', 'stick up'], ['Plunge', 'stick down + BLADE in the air'], ['Drop down', 'stick down + JUMP'], ['Pause', 'button top right'],
];

const CONTROLS = [
  ['Move', 'A / D  or  arrows'], ['Jump', 'Space'], ['Blade', 'J'], ['Flare pistol', 'K'], ['Dash', 'L  or  Shift'],
  ['Aim up', 'hold W'], ['Plunge', 'S + J in the air'], ['Drop down', 'S + Space'], ['Pause', 'Esc'], ['Mute', 'M'], ['Fullscreen', 'F'],
];

// Xbox controller (standard mapping, see PADMAP in src/engine/input.js); shown while the controller is in use.
const PAD_CONTROLS = [
  ['Move', 'left stick  or  d-pad'], ['Jump', 'A'], ['Blade', 'X'], ['Flare pistol', 'B  or  RT'], ['Dash', 'RB, LB  or  LT'],
  ['Aim up', 'hold up'], ['Plunge', 'down + X in the air'], ['Drop down', 'down + A'], ['Pause', 'Start'],
];

const CREDITS = [
  ['EMBERWICK', ''],
  ['Art', 'Painted with Google Nano Banana 3'],
  ['Music', 'Composed with Google Lyria 3.5'],
  ['Sound', 'Recorded effects under CC0 (see assets/audio/CREDITS.md)'],
  ['Design and code', 'Claude'],
  ['For', 'Matt'],
];

// easy = "Apprentice" mode: more flames, more healing drops, pits cost nothing.
function newRun(easy = false) {
  return { easy, maxHp: easy ? 9 : 6, relics: { horn: false, mantle: false, edge: false }, stage: 0, deaths: 0, time: 0, kills: 0, lamps: 0, lampsTotal: 0, breaks: 0, fullLamps: 0 };
}

export class Game {
  constructor({ input, audio, assets, params }) {
    this.input = input; this.audio = audio; this.assets = assets; this.params = params || new URLSearchParams();
    this.run = newRun();
    this.world = null;
    this.hud = new Hud();
    this.mode = 'title';
    this.t = 0;                 // time in the current mode
    this.fade = null;           // {t, dur, out:boolean, cb}
    this.fadeA = 0;
    this.menu = 0;
    this.storyI = 0;
    this.stageState = { lit: [], checkpoint: null };
    this.tally = null;
    this.relicId = null;
    this.deadT = 0;
    this.save = this.loadSave();
    this.titleItems = [];
    this.time = 0;
    this.pauseItems = ['Resume', 'Music', 'Sound', 'Restart from last lamp', 'Quit to title'];
    this.easy = false;
    try { this.easy = localStorage.getItem('emberwick-easy') === '1'; } catch (e) { /* ignore */ }
    this.setMode('title');
    // debug / test entry points
    if (this.params.has('stage')) {
      const s = this.params.get('stage');
      let i = LEVELS.findIndex((l) => l.id === s); if (i < 0) i = clamp(parseInt(s, 10) || 0, 0, LEVELS.length - 1);
      this.run = newRun(this.params.has('easy')); this.run.stage = i;
      if (s === 'test') { this.customLevel = { ...TESTROOM, theme: this.params.get('theme') || TESTROOM.theme }; this.run.relics = { horn: true, mantle: true, edge: true }; }
      if (this.params.has('relics')) this.run.relics = { horn: true, mantle: true, edge: true };
      else { if (i >= 1) this.run.relics.horn = true; if (i >= 2) this.run.relics.mantle = true; if (i >= 3) this.run.relics.edge = true; }
      if (this.params.has('cp')) this.stageState.checkpoint = parseInt(this.params.get('cp'), 10);
      this.startStage(i, true);
    }
  }

  // ------------------------------------------------------------------ saves
  loadSave() { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { return null; } }
  writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.run)); this.save = JSON.parse(JSON.stringify(this.run)); } catch (e) { /* ignore */ } }
  clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } this.save = null; }

  setMode(m) {
    this.mode = m; this.t = 0; this.menu = 0;
    if (m === 'title') {
      this.titleItems = this.save && this.save.stage > 0 ? ['Continue', 'New Game', 'Mode'] : ['New Game', 'Mode'];
      this.audio.clearAmb();
      this.audio.playMusic('title');
      this.audio.setAmb('rain_street', 0.5);
    }
  }

  fadeTo(cb, dur = 0.45) { if (this.fade) return; this.fade = { t: 0, dur, out: true, cb }; }

  // ------------------------------------------------------------------ stage flow
  startStage(i, fresh) {
    this.run.stage = i;
    // later stages are built around earlier relics (stage 3 needs the double jump): never arrive without them
    if (!this.customLevel) for (let k = 0; k < i; k++) if (LEVELS[k].relic) this.run.relics[LEVELS[k].relic] = true;
    if (fresh) this.stageState = { lit: [], checkpoint: this.stageState && this.params.has('cp') ? this.stageState.checkpoint : null };
    else this.carryStats();
    const level = this.customLevel || LEVELS[i];
    this.world = new World(this, level, this.stageState);
    if (this.params.has('god')) this.world.player.god = true;
    if (this.params.has('debug')) this.world.debug = true;
    this.hud = new Hud();
    if (fresh && level.card !== false) this.hud.showCard(level.name, level.subtitle);
    const th = this.world.theme;
    this.audio.clearAmb();
    for (const [n, v] of Object.entries(th.amb || {})) this.audio.setAmb(n, v);
    if (level.music !== undefined) this.audio.playMusic(level.music); else this.audio.playMusic(th.music);
    this.mode = 'play'; this.t = 0;
    if (fresh) this.writeSave();
  }

  // A respawn or a restart rebuilds the world: keep the stage's clock and tallies counting across it.
  carryStats() {
    const w = this.world;
    if (!w || w.done) return;
    const c = this.stageState.carry || (this.stageState.carry = { time: 0, kills: 0, breaks: 0, hits: 0 });
    c.time += w.time; c.kills += w.stats.kills; c.breaks += w.stats.breaks; c.hits += w.stats.hits;
  }

  onLampLit(world, lamp) {
    this.stageState.lit = world.lamps.filter((l) => l.lit).map((l) => l.id);
    this.stageState.checkpoint = lamp.id;
  }

  onRelic(world, id) { this.relicId = id; this.mode = 'relic'; this.t = 0; }

  onPlayerDeath(world) { this.run.deaths++; this.mode = 'dead'; this.t = 0; this.audio.playMusic('game_over', { fade: 0.4 }); }

  onStageComplete(world) {
    const s = world.stats, r = this.run, c = this.stageState.carry || { time: 0, kills: 0, breaks: 0, hits: 0 };
    const time = world.time + c.time, kills = s.kills + c.kills, breaks = s.breaks + c.breaks, hits = s.hits + c.hits;
    r.time += time; r.kills += kills; r.lamps += s.lamps; r.lampsTotal += s.lampsTotal; r.breaks += breaks;
    const all = s.lampsTotal > 0 && s.lamps === s.lampsTotal;
    const last = r.stage >= LEVELS.length - 1;
    this.tally = { name: world.level.name, time, kills, lamps: s.lamps, lampsTotal: s.lampsTotal, breaks, hits, all, bonus: false };
    if (all && r.maxHp < 9 && !last) { r.maxHp++; r.fullLamps++; this.tally.bonus = true; }
    if (last) {
      this.fadeTo(() => { this.setMode('ending'); this.audio.clearAmb(); this.audio.playMusic('ending'); this.clearSave(); }, 1.6);
    } else {
      this.audio.playMusic('stage_clear');
      this.fadeTo(() => { this.mode = 'clear'; this.t = 0; }, 0.7);
    }
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    const inp = this.input;
    this.time += dt; this.t += dt;
    if (inp.pressed('mute')) this.audio.toggleMute();
    if (this.fade) {
      const f = this.fade;
      f.t += dt;
      this.fadeA = f.out ? Math.min(1, f.t / f.dur) : 1 - Math.min(1, f.t / f.dur);
      if (f.t >= f.dur) {
        if (f.out) { const cb = f.cb; this.fade = { t: 0, dur: f.dur, out: false }; if (cb) cb(); } else { this.fade = null; this.fadeA = 0; }
      }
      if (this.mode === 'play' && this.world && this.world.done) this.world.update(dt);
      return;
    }
    switch (this.mode) {
      case 'title': this.updateTitle(inp); break;
      case 'story':
        if (this.t > 0.5 && inp.pressed('confirm')) {
          this.audio.sfx('ui_select');
          if (this.storyI >= STORY.length - 1) this.fadeTo(() => this.startStage(0, true), 0.7);
          else this.fadeTo(() => { this.storyI++; this.t = 0; }, 0.4);
        } else if (inp.pressed('back')) this.fadeTo(() => this.startStage(0, true), 0.5);
        break;
      case 'play': this.updatePlay(dt, inp); break;
      case 'pause': this.updatePause(inp); break;
      case 'relic':
        this.world.fx.update(dt);
        if (this.t > 0.9 && inp.pressed('confirm')) { this.audio.sfx('ui_select'); this.mode = 'play'; inp.consume('jump'); inp.consume('slash'); }
        break;
      case 'dead':
        this.world.update(dt);
        // the fallen-lantern painting holds for a moment; any button skips once it is up
        if (this.t > 3.0 || (this.t > 1.2 && (inp.pressed('confirm') || inp.pressed('jump') || inp.pressed('slash')))) {
          this.fadeTo(() => { this.startStage(this.run.stage, false); }, 0.45);
        }
        break;
      case 'clear':
        if (this.t > 1.2 && inp.pressed('confirm')) { this.audio.sfx('ui_select'); this.fadeTo(() => this.startStage(this.run.stage + 1, true), 0.6); }
        break;
      case 'ending':
        if (this.t > 4 && inp.pressed('confirm')) this.fadeTo(() => { this.mode = 'credits'; this.t = 0; }, 0.8);
        break;
      case 'credits':
        if (this.t > 2 && inp.pressed('confirm')) this.fadeTo(() => { this.run = newRun(); this.world = null; this.setMode('title'); }, 0.8);
        break;
    }
  }

  updateTitle(inp) {
    const n = this.titleItems.length;
    if (inp.pressed('down')) { this.menu = (this.menu + 1) % n; this.audio.sfx('ui_move'); }
    if (inp.pressed('up')) { this.menu = (this.menu + n - 1) % n; this.audio.sfx('ui_move'); }
    const item0 = this.titleItems[this.menu];
    if (item0 === 'Mode' && (inp.pressed('left') || inp.pressed('right') || (this.t > 0.4 && inp.pressed('confirm')))) {
      this.easy = !this.easy; this.audio.sfx('ui_select');
      try { localStorage.setItem('emberwick-easy', this.easy ? '1' : '0'); } catch (e) { /* ignore */ }
      return;
    }
    if (this.t > 0.4 && inp.pressed('confirm')) {
      this.audio.sfx('ui_start');
      const item = this.titleItems[this.menu];
      if (item === 'Continue') {
        this.run = Object.assign(newRun(), this.save);
        this.fadeTo(() => this.startStage(this.run.stage, true), 0.7);
      } else {
        this.run = newRun(this.easy); this.storyI = 0;
        this.fadeTo(() => { this.mode = 'story'; this.t = 0; }, 0.7);
      }
    }
  }

  updatePlay(dt, inp) {
    const w = this.world;
    if (inp.pressed('pause') && !w.done) { this.mode = 'pause'; this.menu = 0; this.audio.sfx('ui_move'); return; }
    if (inp.pressed('debug') && this.params.has('debug')) w.debug = !w.debug;
    if (w.debug) {
      if (inp.keys.has('KeyN') && !this._n) { this._n = true; w.completeStage(); }
      if (!inp.keys.has('KeyN')) this._n = false;
      if (inp.keys.has('KeyH')) w.player.refill();
      if (inp.keys.has('KeyG') && !this._g) { this._g = true; w.player.god = !w.player.god; }
      if (!inp.keys.has('KeyG')) this._g = false;
      if (inp.keys.has('KeyR')) this.run.relics = { horn: true, mantle: true, edge: true };
    }
    w.update(dt);
    this.hud.update(dt, w);
  }

  updatePause(inp) {
    const n = this.pauseItems.length, a = this.audio;
    if (inp.pressed('pause') || inp.pressed('back')) { this.mode = 'play'; inp.consume('shoot'); return; }   // pad B is back and shoot: closing the menu must not fire
    if (inp.pressed('down')) { this.menu = (this.menu + 1) % n; a.sfx('ui_move'); }
    if (inp.pressed('up')) { this.menu = (this.menu + n - 1) % n; a.sfx('ui_move'); }
    const dx = (inp.pressed('right') ? 1 : 0) - (inp.pressed('left') ? 1 : 0);
    if (dx && this.menu === 1) { a.vol.music = clamp(Math.round((a.vol.music + dx * 0.1) * 10) / 10, 0, 1); a.saveVolumes(); }
    if (dx && this.menu === 2) { a.vol.sfx = clamp(Math.round((a.vol.sfx + dx * 0.1) * 10) / 10, 0, 1); a.saveVolumes(); a.sfx('ui_move'); }
    if (inp.pressed('confirm')) {
      a.sfx('ui_select');
      if (this.menu === 0) { this.mode = 'play'; inp.consume('jump'); inp.consume('slash'); }
      if (this.menu === 3) this.fadeTo(() => this.startStage(this.run.stage, false));
      if (this.menu === 4) this.fadeTo(() => { this.world = null; this.setMode('title'); });
    }
  }

  // ------------------------------------------------------------------ draw
  draw(ctx, frameDt) {
    ctx.fillStyle = '#05060a'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    switch (this.mode) {
      case 'title': this.drawTitle(ctx); break;
      case 'story': this.drawStory(ctx); break;
      case 'play': case 'pause': case 'relic': case 'dead':
        this.world.draw(ctx, this.mode === 'play' || this.mode === 'dead' ? frameDt : 0);
        if (!this.hideHud) this.hud.draw(ctx, this.world, this.mode !== 'pause');   // hideHud: clean footage for the trailer
        else if (this.showCards) this.hud.drawCard(ctx);
        if (this.mode === 'pause') this.drawPause(ctx);
        if (this.mode === 'relic') this.drawRelic(ctx);
        if (this.mode === 'dead') this.drawDead(ctx);
        break;
      case 'clear': this.drawClear(ctx); break;
      case 'ending': this.drawEnding(ctx); break;
      case 'credits': this.drawCredits(ctx); break;
    }
    if (this.fadeA > 0) { ctx.fillStyle = `rgba(4,4,8,${this.fadeA})`; ctx.fillRect(0, 0, VIEW_W, VIEW_H); }
    if (this.audio.muted) text(ctx, 'MUTED  (M)', 24, VIEW_H - 18, { size: 13, color: '#9aa0b8', spacing: 2 });
  }

  // 'Press Enter' on a keyboard, 'Tap to continue' on a phone
  pressText(verb = 'continue') { return this.input.touchActive ? `Tap to ${verb}` : `Press ${this.input.label('confirm')}`; }

  cover(ctx, name, zoom = 1, ox = 0, oy = 0, alpha = 1) {
    const img = this.assets.img(name);
    if (!img) return false;
    const s = Math.max(VIEW_W / img.width, VIEW_H / img.height) * zoom;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.drawImage(img, (VIEW_W - img.width * s) / 2 + ox, (VIEW_H - img.height * s) / 2 + oy, img.width * s, img.height * s);
    ctx.restore();
    return true;
  }

  panel(ctx, x, y, w, h, a = 0.8) {
    ctx.save();
    ctx.fillStyle = `rgba(8,9,16,${a})`; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(214,170,98,0.55)'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 6.5, y + 6.5, w - 13, h - 13);
    const c = frameSize('ui', 'corner');
    const sc = 0.5;
    drawFrame(ctx, 'ui', 'corner', x + c.w * sc / 2 + 2, y + c.h * sc / 2 + 2, { scale: sc });
    drawFrame(ctx, 'ui', 'corner', x + w - c.w * sc / 2 - 2, y + c.h * sc / 2 + 2, { scale: sc, flip: true });
    drawFrame(ctx, 'ui', 'corner', x + c.w * sc / 2 + 2, y + h - c.h * sc / 2 - 2, { scale: sc, sy: -1 });
    drawFrame(ctx, 'ui', 'corner', x + w - c.w * sc / 2 - 2, y + h - c.h * sc / 2 - 2, { scale: sc, flip: true, sy: -1 });
    ctx.restore();
  }

  drawTitle(ctx) {
    const t = this.time;
    this.cover(ctx, 'title', 1.06, Math.sin(t * 0.12) * 14, Math.cos(t * 0.1) * 8);
    // darken the top-left for the logo and the lower right for the menu
    let g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, 'rgba(4,5,10,0.5)'); g.addColorStop(0.35, 'rgba(4,5,10,0)'); g.addColorStop(1, 'rgba(4,5,10,0.6)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    g = ctx.createRadialGradient(300, 400, 30, 300, 400, 330);
    g.addColorStop(0, 'rgba(4,5,10,0.62)'); g.addColorStop(1, 'rgba(4,5,10,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 120, 680, 600);
    // embers drifting up from the street below
    for (let i = 0; i < 46; i++) {
      const sp = 22 + (i * 37) % 41, ph = (i * 0.618) % 1;
      const k = (t * sp / VIEW_H + ph) % 1;
      const ex = ((i * 211) % VIEW_W) + Math.sin(t * 0.8 + i) * 26 + k * 40;
      const ey = VIEW_H + 20 - k * (VIEW_H + 60);
      glow(ctx, ex, ey, 3 + (i % 3), '255,170,80', (1 - k) * (0.35 + 0.35 * Math.sin(t * 5 + i)));
    }
    const logo = this.assets.img('logo');
    const a = Math.min(1, this.t / 1.2);
    const lx = 40, lw = 540, ly = 94;
    if (logo) {
      const h = (logo.height / logo.width) * lw;
      glow(ctx, lx + lw / 2, ly, 340, '255,140,60', (0.2 + 0.05 * Math.sin(t * 2)) * a);
      ctx.save();
      ctx.globalAlpha = a; ctx.drawImage(logo, lx, ly - h / 2, lw, h);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a * (0.22 + 0.06 * Math.sin(t * 2.3)); ctx.drawImage(logo, lx, ly - h / 2, lw, h);
      ctx.restore();
    } else text(ctx, 'EMBERWICK', lx + lw / 2, 150, { size: 92, align: 'center', color: '#ffcf8a', spacing: 8, weight: 700, alpha: a });
    text(ctx, 'The last lamplighter', lx + lw / 2, 196, { size: 24, align: 'center', color: '#e8d4b0', alpha: a * 0.9, font: 'text', italic: true, spacing: 2 });
    const mx = 300;
    const y0 = 352 - (this.titleItems.length - 2) * 28;
    this.titleItems.forEach((it, i) => {
      const sel = i === this.menu;
      const y = y0 + i * 56;
      if (sel) glow(ctx, mx, y - 8, 130, '255,170,80', 0.22);
      const label = it === 'Mode' ? (this.easy ? 'Apprentice' : 'Lamplighter') : it;
      text(ctx, label, mx, y, { size: sel ? 36 : 28, align: 'center', color: sel ? '#ffe2a8' : '#b9b3c6', spacing: 4, weight: sel ? 700 : 400 });
      if (it === 'Mode') text(ctx, this.easy ? 'easier: nine flames, more healing, pits forgive' : 'the game as designed: six flames', mx, y + 24, { size: 15, align: 'center', color: '#b9b3c6', font: 'text', italic: true, alpha: sel ? 0.95 : 0.6 });
      if (sel) { drawFrame(ctx, 'ui', 'hp_full', mx - 160, y - 8, { scale: 0.9 }); drawFrame(ctx, 'ui', 'hp_full', mx + 160, y - 8, { scale: 0.9 }); }
    });
    if (!document.hasFocus()) text(ctx, 'Click here to play', mx, y0 - 70, { size: 22, align: 'center', color: '#ffe2a8', alpha: 0.6 + 0.4 * Math.sin(t * 4), font: 'text', italic: true });
    text(ctx, this.pressText('start'), mx, y0 + this.titleItems.length * 56 + 30, { size: 18, align: 'center', color: '#d9cdb8', alpha: 0.55 + 0.35 * Math.sin(t * 3), font: 'text' });
    const footer = this.input.touchActive ? 'Stick to move      JUMP      BLADE      PISTOL (hold to charge)      DASH'
      : this.input.usingPad ? 'Move  left stick      Jump  A      Blade  X      Pistol  B      Dash  RB      Pause  Start'
      : 'Move  A D      Jump  Space      Blade  J      Pistol  K      Dash  L      Pause  Esc';
    text(ctx, footer, VIEW_W / 2, VIEW_H - 26, { size: 17, align: 'center', color: '#c9c2d4', alpha: 0.8, font: 'text' });
  }

  drawStory(ctx) {
    const s = STORY[this.storyI];
    const k = Math.min(1, this.t / 9);
    this.cover(ctx, s.img, 1.04 + k * 0.05, -k * 18, 0);
    const g = ctx.createLinearGradient(0, VIEW_H * 0.55, 0, VIEW_H);
    g.addColorStop(0, 'rgba(4,5,10,0)'); g.addColorStop(0.55, 'rgba(4,5,10,0.85)'); g.addColorStop(1, 'rgba(4,5,10,0.95)');
    ctx.fillStyle = g; ctx.fillRect(0, VIEW_H * 0.5, VIEW_W, VIEW_H * 0.5);
    let y = VIEW_H - 150;
    s.lines.forEach((ln, i) => {
      const a = clamp((this.t - 0.4 - i * 1.4) / 1.0, 0, 1);
      for (const l of wrap(ctx, ln, 980, { size: 28, font: 'text' })) {
        text(ctx, l, VIEW_W / 2, y, { size: 28, font: 'text', align: 'center', color: '#f1e7d2', alpha: a });
        y += 38;
      }
      y += 6;
    });
    text(ctx, `${this.input.label('confirm')}  continue        ${this.input.label('back')}  skip`, VIEW_W - 40, VIEW_H - 24, { size: 15, align: 'right', color: '#b8b2c4', alpha: 0.7, font: 'text' });
  }

  drawPause(ctx) {
    ctx.fillStyle = 'rgba(4,5,10,0.6)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const x = 170, y = 150, w = 430, h = 420;
    this.panel(ctx, x, y, w, h);
    text(ctx, 'PAUSED', x + w / 2, y + 70, { size: 38, align: 'center', color: '#ffe2a8', spacing: 8, weight: 700 });
    drawFrame(ctx, 'ui', 'divider', x + w / 2, y + 96, { scale: 0.8 });
    const a = this.audio;
    this.pauseItems.forEach((it, i) => {
      const sel = i === this.menu, yy = y + 156 + i * 50;
      let label = it;
      if (i === 1) label = `Music   ${'■'.repeat(Math.round(a.vol.music * 10))}${'□'.repeat(10 - Math.round(a.vol.music * 10))}`;
      if (i === 2) label = `Sound   ${'■'.repeat(Math.round(a.vol.sfx * 10))}${'□'.repeat(10 - Math.round(a.vol.sfx * 10))}`;
      text(ctx, label, x + w / 2, yy, { size: sel ? 25 : 22, align: 'center', color: sel ? '#ffe2a8' : '#b9b3c6', spacing: 2, font: i === 1 || i === 2 ? 'text' : 'display' });
      if (sel) glow(ctx, x + w / 2, yy - 8, 110, '255,170,80', 0.14);
    });
    const cx = 660, cw = 450;
    this.panel(ctx, cx, y, cw, h);
    text(ctx, 'CONTROLS', cx + cw / 2, y + 62, { size: 26, align: 'center', color: '#ffe2a8', spacing: 6 });
    (this.input.touchActive ? TOUCH_CONTROLS : this.input.usingPad ? PAD_CONTROLS : CONTROLS).forEach((c, i) => {
      text(ctx, c[0], cx + 46, y + 112 + i * 29, { size: 19, color: '#d8b77a', font: 'text' });
      text(ctx, c[1], cx + cw - 46, y + 112 + i * 29, { size: 19, align: 'right', color: '#efe6d4', font: 'text' });
    });
  }

  drawRelic(ctx) {
    const r = RELICS[this.relicId];
    const a = Math.min(1, this.t / 0.4);
    ctx.fillStyle = `rgba(4,5,10,${0.62 * a})`; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const w = 720, h = 330, x = (VIEW_W - w) / 2, y = (VIEW_H - h) / 2 - 20 + (1 - ease.outCubic(a)) * 30;
    ctx.save(); ctx.globalAlpha = a;
    this.panel(ctx, x, y, w, h, 0.9);
    glow(ctx, VIEW_W / 2, y + 96, 110 + Math.sin(this.time * 3) * 8, '255,200,120', 0.6);
    drawFrame(ctx, 'common', r.frame, VIEW_W / 2, y + 96 + 30, { scale: 1.5 + Math.sin(this.time * 2.2) * 0.04 });
    text(ctx, 'RELIC FOUND', VIEW_W / 2, y + 52, { size: 16, align: 'center', color: '#d8b77a', spacing: 6 });
    text(ctx, r.name, VIEW_W / 2, y + 190, { size: 40, align: 'center', color: '#ffe2a8', spacing: 3, weight: 700 });
    let yy = y + 232;
    for (const l of wrap(ctx, this.world.keys(r.text), w - 110, { size: 22, font: 'text' })) { text(ctx, l, VIEW_W / 2, yy, { size: 22, font: 'text', align: 'center', color: '#f1e7d2' }); yy += 30; }
    if (this.t > 0.9) text(ctx, this.pressText(), VIEW_W / 2, y + h - 24, { size: 16, align: 'center', color: '#c9c2d4', alpha: 0.6 + 0.3 * Math.sin(this.time * 4), font: 'text' });
    ctx.restore();
  }

  drawDead(ctx) {
    // the world dims, then the fallen lantern fades in
    const dim = clamp((this.t - 0.3) / 0.6, 0, 1);
    ctx.fillStyle = `rgba(4,4,10,${dim * 0.6})`; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const pa = clamp((this.t - 0.7) / 0.7, 0, 1);
    if (pa > 0) this.cover(ctx, 'gameover', 1.04 + this.t * 0.012, 0, 0, ease.inOut(pa));
    const a = clamp((this.t - 1.0) / 0.7, 0, 1);
    text(ctx, 'THE LIGHT GOES OUT', VIEW_W / 2, VIEW_H * 0.27, { size: 46, align: 'center', color: '#c7d9ff', alpha: a, spacing: 8, weight: 700 });
    const cp = this.stageState.checkpoint !== null && this.stageState.checkpoint !== undefined;
    const start = this.world.level.theme === 'street' ? 'You wake where the street began.' : 'You wake where you came in.';   // the crypt, the tower and the crown have no street
    text(ctx, cp ? 'You wake by the last lamp you lit.' : start, VIEW_W / 2, VIEW_H * 0.27 + 44, { size: 22, align: 'center', color: '#d9cdb8', alpha: a * 0.9, font: 'text', italic: true });
  }

  drawClear(ctx) {
    const T = this.tally;
    this.cover(ctx, 'story_3', 1.1, 0, 0, 0.35);
    ctx.fillStyle = 'rgba(4,5,10,0.6)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const w = 640, h = 470, x = (VIEW_W - w) / 2, y = 110;
    this.panel(ctx, x, y, w, h, 0.85);
    text(ctx, 'STAGE CLEARED', VIEW_W / 2, y + 56, { size: 18, align: 'center', color: '#d8b77a', spacing: 8 });
    text(ctx, T.name, VIEW_W / 2, y + 112, { size: 46, align: 'center', color: '#ffe2a8', spacing: 4, weight: 700 });
    drawFrame(ctx, 'ui', 'divider', VIEW_W / 2, y + 142, {});
    const rows = [['Time', fmtTime(T.time)], ['Lamps lit', `${T.lamps} / ${T.lampsTotal}`], ['Gloam destroyed', `${T.kills}`], ['Flashbreaks', `${T.breaks}`], ['Wounds taken', `${T.hits}`]];
    rows.forEach((r, i) => {
      const a = clamp((this.t - 0.3 - i * 0.22) / 0.3, 0, 1);
      text(ctx, r[0], x + 110, y + 200 + i * 42, { size: 24, color: '#d9cdb8', font: 'text', alpha: a });
      text(ctx, r[1], x + w - 110, y + 200 + i * 42, { size: 26, align: 'right', color: '#fff3d6', alpha: a, weight: 600 });
    });
    if (this.t > 1.5) {
      const msg = T.bonus ? 'Every lamp burns. Your lantern grows brighter: one more flame.' : T.all ? 'Every lamp burns.' : `${T.lampsTotal - T.lamps} lamp${T.lampsTotal - T.lamps === 1 ? '' : 's'} left dark.`;
      text(ctx, msg, VIEW_W / 2, y + h - 62, { size: 21, align: 'center', color: T.all ? '#ffd98a' : '#aab0c8', font: 'text', italic: true });
      text(ctx, this.pressText(), VIEW_W / 2, y + h - 26, { size: 16, align: 'center', color: '#c9c2d4', alpha: 0.6 + 0.3 * Math.sin(this.time * 4), font: 'text' });
    }
  }

  rank() {
    const r = this.run;
    if (r.deaths === 0 && r.lamps === r.lampsTotal) return 'S';
    if (r.deaths <= 2) return 'A';
    if (r.deaths <= 6) return 'B';
    return 'C';
  }

  drawEnding(ctx) {
    const k = Math.min(1, this.t / 14);
    this.cover(ctx, 'ending', 1.12 - k * 0.08, 0, k * 16);
    const g = ctx.createLinearGradient(0, VIEW_H * 0.45, 0, VIEW_H);
    g.addColorStop(0, 'rgba(4,5,10,0)'); g.addColorStop(1, 'rgba(4,5,10,0.82)');
    ctx.fillStyle = g; ctx.fillRect(0, VIEW_H * 0.4, VIEW_W, VIEW_H * 0.6);
    const lines = ['The Snuffer fell, and the moon came back.', 'By morning every lamp in Emberwick was burning.'];
    lines.forEach((ln, i) => text(ctx, ln, VIEW_W / 2, VIEW_H - 210 + i * 40, { size: 28, font: 'text', align: 'center', color: '#fff0d2', alpha: clamp((this.t - 1 - i * 1.6) / 1.2, 0, 1) }));
    const r = this.run, a = clamp((this.t - 4.5) / 1, 0, 1);
    text(ctx, `Time ${fmtTime(r.time)}      Deaths ${r.deaths}      Lamps ${r.lamps} / ${r.lampsTotal}      Flashbreaks ${r.breaks}      Rank ${this.rank()}`, VIEW_W / 2, VIEW_H - 96, { size: 21, align: 'center', color: '#ffe2a8', alpha: a, spacing: 1 });
    if (this.t > 4) text(ctx, this.pressText(), VIEW_W / 2, VIEW_H - 40, { size: 16, align: 'center', color: '#e0d6c4', alpha: 0.5 + 0.3 * Math.sin(this.time * 4), font: 'text' });
  }

  drawCredits(ctx) {
    this.cover(ctx, 'title', 1.05, 0, 0, 0.3);
    ctx.fillStyle = 'rgba(4,5,10,0.55)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    CREDITS.forEach((c, i) => {
      const a = clamp((this.t - i * 0.35) / 0.6, 0, 1), y = 170 + i * 74;
      if (i === 0) { text(ctx, c[0], VIEW_W / 2, y, { size: 58, align: 'center', color: '#ffcf8a', spacing: 10, alpha: a, weight: 700 }); return; }
      text(ctx, c[0], VIEW_W / 2, y, { size: 16, align: 'center', color: '#d8b77a', spacing: 6, alpha: a });
      text(ctx, c[1], VIEW_W / 2, y + 30, { size: 24, align: 'center', color: '#f1e7d2', alpha: a, font: 'text' });
    });
    if (this.t > 2) text(ctx, 'Thank you for playing.', VIEW_W / 2, VIEW_H - 50, { size: 20, align: 'center', color: '#c9c2d4', alpha: 0.8, font: 'text', italic: true });
  }
}
