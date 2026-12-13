// Dynamic darkness. A quarter-resolution light map starts at the stage's ambient colour, every light adds a soft disc,
// and the result is multiplied over the finished frame. Emissive things (flames, bolts, eyes) are drawn afterwards so they shine.
import { VIEW_W, VIEW_H } from './config.js';

const SCALE = 0.25;

// Light discs fall off more gently than the glow sprite: a bright plateau, then a long soft edge.
const lightCache = new Map();
function lightSprite(color) {
  let c = lightCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, `rgba(${color},1)`);
  gr.addColorStop(0.3, `rgba(${color},0.82)`);
  gr.addColorStop(0.6, `rgba(${color},0.4)`);
  gr.addColorStop(0.85, `rgba(${color},0.1)`);
  gr.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  lightCache.set(color, c);
  return c;
}

export class Lighting {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.ceil(VIEW_W * SCALE); this.canvas.height = Math.ceil(VIEW_H * SCALE);
    this.ctx = this.canvas.getContext('2d');
    this.list = [];
    this.pulses = [];
    this.ambient = [150, 155, 190];
    this.ambientTarget = [150, 155, 190];
    this.enabled = true;
  }

  setAmbient(rgb, instant = false) {
    this.ambientTarget = rgb.slice();
    if (instant) this.ambient = rgb.slice();
  }

  begin() { this.list.length = 0; }
  // radius in world pixels; color 'r,g,b'; intensity 0..1
  add(x, y, r, color = '255,200,130', intensity = 1) {
    if (intensity <= 0.01 || r <= 1) return;
    this.list.push(x, y, r, color, intensity);
  }
  // a light that flashes and fades by itself
  pulse(x, y, r, color, intensity, time) { this.pulses.push({ x, y, r, color, intensity, time, t: 0 }); }

  update(dt) {
    for (let i = 0; i < 3; i++) this.ambient[i] += (this.ambientTarget[i] - this.ambient[i]) * Math.min(1, dt * 2.5);
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t += dt;
      if (p.t >= p.time) this.pulses.splice(i, 1);
    }
  }

  render(ctx, cam) {
    if (!this.enabled) return;
    const c = this.ctx, a = this.ambient;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.fillStyle = `rgb(${a[0] | 0},${a[1] | 0},${a[2] | 0})`;
    c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    c.globalCompositeOperation = 'lighter';
    const ox = cam.vx, oy = cam.vy, L = this.list;
    for (let i = 0; i < L.length; i += 5) {
      const r = L[i + 2] * SCALE;
      const x = (L[i] - ox) * SCALE, y = (L[i + 1] - oy) * SCALE;
      if (x + r < 0 || y + r < 0 || x - r > this.canvas.width || y - r > this.canvas.height) continue;
      c.globalAlpha = Math.min(1, L[i + 4]);
      c.drawImage(lightSprite(L[i + 3]), x - r, y - r, r * 2, r * 2);
    }
    for (const p of this.pulses) {
      const k = 1 - p.t / p.time;
      const r = p.r * SCALE * (0.7 + 0.3 * (1 - k));
      c.globalAlpha = Math.min(1, p.intensity * k);
      c.drawImage(lightSprite(p.color), (p.x - ox) * SCALE - r, (p.y - oy) * SCALE - r, r * 2, r * 2);
    }
    c.globalAlpha = 1;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.canvas, 0, 0, VIEW_W, VIEW_H);
    ctx.restore();
  }
}
