// Heads-up display: flames (health), embers (shots), kindle bar, relics, lamp count, boss bar, toasts, hints, stage card.
import { VIEW_W, VIEW_H, KINDLE } from './config.js';
import { drawFrame, text, glow, frameSize, wrap } from '../engine/gfx.js';
import { RELICS } from './objects.js';
import { clamp, ease } from '../engine/util.js';

let vignette = null;
function getVignette() {
  if (vignette) return vignette;
  vignette = document.createElement('canvas');
  vignette.width = 320; vignette.height = 180;
  const g = vignette.getContext('2d');
  const gr = g.createRadialGradient(160, 90, 60, 160, 90, 200);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(0.7, 'rgba(0,0,0,0.16)');
  gr.addColorStop(1, 'rgba(0,0,0,0.6)');
  g.fillStyle = gr; g.fillRect(0, 0, 320, 180);
  return vignette;
}

export class Hud {
  constructor() {
    this.hpShown = 0; this.pop = []; this.lastHp = -1; this.lastEmbers = -1; this.emberPop = 0; this.kShown = 0; this.tierPop = 0; this.lastTier = 0;
    this.cardT = 99; this.card = null;
    this.bossShown = 1; this.bossLag = 1;
  }

  // dur = total seconds on screen (fades in over 0.6 s, out over the last second)
  showCard(title, sub, dur = 4.2) { this.card = { title, sub, dur }; this.cardT = 0; }

  update(dt, world) {
    const p = world.player;
    if (this.lastHp < 0) { this.lastHp = p.hp; this.lastEmbers = p.embers; this.kShown = p.kindle; }   // first frame: no pop
    if (this.lastHp !== p.hp) { this.hpPop = 0.35; this.lastHp = p.hp; }
    if (this.hpPop > 0) this.hpPop -= dt;
    if (p.embers > this.lastEmbers) this.emberPop = 0.2;
    this.lastEmbers = p.embers;
    if (this.emberPop > 0) this.emberPop -= dt;
    this.kShown += (p.kindle - this.kShown) * Math.min(1, dt * 10);
    if (p.tier > this.lastTier) this.tierPop = 0.5;
    this.lastTier = p.tier;
    if (this.tierPop > 0) this.tierPop -= dt;
    this.cardT += dt;
    if (world.boss) {
      const k = clamp(world.boss.hp / world.boss.maxHp, 0, 1);
      this.bossShown += (k - this.bossShown) * Math.min(1, dt * 12);
      this.bossLag += (k - this.bossLag) * Math.min(1, dt * 2.2);
    } else { this.bossShown = 1; this.bossLag = 1; }
  }

  // showCard false (the pause panels are up): keep the stage card and the hint line back. The card would show through the
  // panels (its timer waits meanwhile) and the hint line's top would sit under their bottom edge.
  draw(ctx, world, showCard = true) {
    const p = world.player;
    // vignette + low-health pulse
    ctx.drawImage(getVignette(), 0, 0, VIEW_W, VIEW_H);
    if (p.hp <= 2 && !p.dead) {
      const a = (p.hp <= 1 ? 0.22 : 0.12) * (0.6 + 0.4 * Math.sin(world.time * (p.hp <= 1 ? 7 : 4.5)));
      const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.35, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.9);
      g.addColorStop(0, 'rgba(150,10,20,0)'); g.addColorStop(1, `rgba(170,10,24,${a})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }

    // ---- flames
    const x0 = 34, y0 = 44;
    for (let i = 0; i < p.maxHp; i++) {
      const full = i < p.hp;
      const pop = this.hpPop > 0 && (i === p.hp || i === p.hp - 1) ? 1 + this.hpPop * 0.9 : 1;
      const fl = full ? 1 + Math.sin(world.time * 6 + i * 1.7) * 0.03 : 1;
      if (full) glow(ctx, x0 + i * 36, y0 - 4, 20, '255,180,90', 0.35);
      drawFrame(ctx, 'ui', full ? 'hp_full' : 'hp_empty', x0 + i * 36, y0, { scale: pop * fl });
    }
    // ---- embers
    const ey = y0 + 40;
    const red = p.emberFlash > 0 && Math.floor(world.time * 16) % 2 === 0;
    for (let i = 0; i < p.maxEmbers; i++) {
      const full = i < p.embers;
      const pop = this.emberPop > 0 && i === p.embers - 1 ? 1.5 : 1;
      if (full) glow(ctx, x0 - 4 + i * 23, ey, 12, '255,150,60', 0.4);
      drawFrame(ctx, 'ui', full ? 'ember_full' : 'ember_empty', x0 - 4 + i * 23, ey, { scale: pop, flash: red ? 0.8 : 0, flashColor: '#ff3030' });
    }
    // ---- kindle bar
    const kx = x0 - 14, ky = ey + 24, kw = 170, kh = 7;
    const k = clamp(this.kShown / KINDLE.max, 0, 1);
    ctx.fillStyle = 'rgba(8,8,16,0.65)'; ctx.fillRect(kx - 2, ky - 2, kw + 4, kh + 4);
    ctx.fillStyle = 'rgba(70,60,70,0.9)'; ctx.fillRect(kx, ky, kw, kh);
    const tier = p.tier;
    const col = tier >= 3 ? '255,246,214' : tier === 2 ? '255,214,120' : tier === 1 ? '255,160,70' : '200,96,50';
    if (k > 0.005) {
      const g = ctx.createLinearGradient(kx, 0, kx + kw, 0);
      g.addColorStop(0, 'rgb(180,60,30)'); g.addColorStop(1, `rgb(${col})`);
      ctx.fillStyle = g; ctx.fillRect(kx, ky, kw * k, kh);
      glow(ctx, kx + kw * k, ky + kh / 2, 12 + tier * 5 + this.tierPop * 30, col, 0.75);
    }
    ctx.fillStyle = 'rgba(8,8,16,0.9)';
    for (const t of KINDLE.tiers.slice(0, 2)) ctx.fillRect(kx + (kw * t) / KINDLE.max - 1, ky, 2, kh);
    if (tier > 0) text(ctx, tier >= 3 ? 'ABLAZE' : tier === 2 ? 'BURNING' : 'KINDLED', kx + kw + 12, ky + 8, { size: 13 + this.tierPop * 8, color: `rgb(${col})`, spacing: 2, weight: 700 });
    // ---- relics
    let rx = x0 - 6 + p.maxEmbers * 23 + 22;
    for (const id of ['horn', 'mantle', 'edge']) {
      if (!world.run.relics[id]) continue;
      drawFrame(ctx, 'common', RELICS[id].frame, rx, ey + 13, { scale: 0.5 });
      rx += 32;
    }
    // ---- lamps (top right)
    if (world.stats.lampsTotal > 0) {
      const lx = VIEW_W - 36;
      text(ctx, `${world.stats.lamps} / ${world.stats.lampsTotal}`, lx - 24, 50, { size: 22, align: 'right', color: world.stats.lamps === world.stats.lampsTotal ? '#ffd98a' : '#e9dcc4', weight: 600 });
      glow(ctx, lx, 40, 18, '255,190,110', 0.5);
      drawFrame(ctx, 'ui', 'hp_full', lx, 44, { scale: 0.9 });
    }

    // ---- boss bar
    const boss = world.boss;
    if (boss && boss.showBar) {
      const fs = frameSize('ui', 'bar_frame');
      const bw = 620, bx = (VIEW_W - bw) / 2, by = VIEW_H - 64;
      const win = { x: bx + bw * 0.045, w: bw * 0.91, y: by - 7, h: 14 };
      ctx.fillStyle = 'rgba(6,6,12,0.85)'; ctx.fillRect(win.x, win.y, win.w, win.h);
      ctx.fillStyle = 'rgba(235,235,255,0.75)'; ctx.fillRect(win.x, win.y, win.w * this.bossLag, win.h);
      const g = ctx.createLinearGradient(0, win.y, 0, win.y + win.h);
      g.addColorStop(0, '#7ff0ff'); g.addColorStop(1, '#2a7fb0');
      ctx.fillStyle = g; ctx.fillRect(win.x, win.y, win.w * this.bossShown, win.h);
      drawFrame(ctx, 'ui', 'bar_frame', VIEW_W / 2, by, { sx: bw / fs.w, sy: bw / fs.w });
      text(ctx, boss.title || 'THE SNUFFER', VIEW_W / 2, by - 28, { size: 20, align: 'center', color: '#e8f4ff', spacing: 4 });
    }

    // ---- toasts
    let ty = 96;
    for (const t of world.toasts) {
      const a = t.t < 0.25 ? t.t / 0.25 : t.t > 2.4 ? Math.max(0, (3 - t.t) / 0.6) : 1;
      text(ctx, t.str, VIEW_W / 2, ty - (1 - ease.outCubic(Math.min(1, t.t / 0.3))) * 14, { size: 24, align: 'center', color: '#ffe2a8', alpha: a, spacing: 3 });
      ty += 34;
    }

    // ---- hint line
    if (showCard && world.hintT > 0 && world.hintText) {
      const a = Math.min(1, world.hintT / 0.25);
      const lines = wrap(ctx, world.keys(world.hintText), world.input.touchActive ? 700 : 900, { size: 22, font: 'text' });   // narrower on phones: clear of the BLADE button
      const h = lines.length * 30 + 22;
      const y = boss && boss.showBar ? 112 : VIEW_H - 118 - h;      // in a boss fight the floor needs to stay clear
      ctx.save();
      ctx.globalAlpha = a * 0.62;
      const g = ctx.createLinearGradient(0, 0, VIEW_W, 0);
      g.addColorStop(0, 'rgba(6,7,14,0)'); g.addColorStop(0.25, 'rgba(6,7,14,1)'); g.addColorStop(0.75, 'rgba(6,7,14,1)'); g.addColorStop(1, 'rgba(6,7,14,0)');
      ctx.fillStyle = g; ctx.fillRect(0, y, VIEW_W, h);
      ctx.restore();
      lines.forEach((ln, i) => text(ctx, ln, VIEW_W / 2, y + 34 + i * 30, { size: 22, font: 'text', align: 'center', color: '#f1e7d2', alpha: a }));
    }

    // ---- stage card
    if (showCard) this.drawCard(ctx);
  }

  // The stage / boss title card on its own (the trailer capture hides the rest of the HUD but keeps this).
  drawCard(ctx) {
    if (this.card && this.cardT < this.card.dur) {
      const t = this.cardT, D = this.card.dur;
      const a = t < 0.6 ? t / 0.6 : t > D - 1 ? Math.max(0, (D - t)) : 1;
      const slide = (1 - ease.outCubic(Math.min(1, t / 0.8))) * 30;
      ctx.save();
      ctx.globalAlpha = a * 0.5;
      const g = ctx.createLinearGradient(0, VIEW_H * 0.26, 0, VIEW_H * 0.5);
      g.addColorStop(0, 'rgba(4,5,10,0)'); g.addColorStop(0.5, 'rgba(4,5,10,1)'); g.addColorStop(1, 'rgba(4,5,10,0)');
      ctx.fillStyle = g; ctx.fillRect(0, VIEW_H * 0.24, VIEW_W, VIEW_H * 0.28);
      ctx.restore();
      if (this.card.sub) text(ctx, this.card.sub, VIEW_W / 2, VIEW_H * 0.335 - slide, { size: 22, align: 'center', color: '#d8b77a', alpha: a, spacing: 8 });
      text(ctx, this.card.title, VIEW_W / 2, VIEW_H * 0.415 + slide * 0.4, { size: 62, align: 'center', color: '#f6ead2', alpha: a, spacing: 6, weight: 700 });
      drawFrame(ctx, 'ui', 'divider', VIEW_W / 2, VIEW_H * 0.46, { alpha: a });
    }
  }
}
