// Drawing helpers on top of Canvas 2D: atlas frames with origin / flip / rotation / flash, animation players, text.

let ASSETS = null;
let scratch = null, sctx = null;
export function initGfx(assets) {
  ASSETS = assets;
  scratch = document.createElement('canvas');
  scratch.width = 64; scratch.height = 64;
  sctx = scratch.getContext('2d');
}
export function assets() { return ASSETS; }

// Draw one atlas frame with its origin at (x, y) in the current coordinate space.
// opts: flip (bool, mirror horizontally), scale (number), sx/sy (non-uniform scale), rot (radians), alpha (0..1),
//       flash (0..1 strength) + flashColor (css, default white), add (bool, additive blend), dx/dy (offset in logical px after flipping)
export function drawFrame(ctx, atlasName, frameName, x, y, opts) {
  const at = ASSETS.atlases[atlasName];
  const f = at && at.frames[frameName];
  if (!f) { missing(ctx, x, y, atlasName, frameName); return false; }
  const o = opts || NOOPTS;
  const s = at.scale * (o.scale === undefined ? 1 : o.scale);
  const sx = s * (o.sx === undefined ? 1 : o.sx) * (o.flip ? -1 : 1);
  const sy = s * (o.sy === undefined ? 1 : o.sy);
  ctx.save();
  ctx.translate(x + (o.dx || 0), y + (o.dy || 0));
  if (o.rot) ctx.rotate(o.rot);
  ctx.scale(sx, sy);
  if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;
  if (o.add) ctx.globalCompositeOperation = 'lighter';
  if (o.flash > 0.01) {
    // tint through a scratch canvas: frame, then colour only where the frame has pixels
    if (scratch.width < f[2] || scratch.height < f[3]) { scratch.width = Math.max(scratch.width, f[2]); scratch.height = Math.max(scratch.height, f[3]); }
    sctx.globalCompositeOperation = 'source-over';
    sctx.globalAlpha = 1;
    sctx.clearRect(0, 0, f[2], f[3]);
    sctx.drawImage(at.img, f[0], f[1], f[2], f[3], 0, 0, f[2], f[3]);
    sctx.globalCompositeOperation = 'source-atop';
    sctx.globalAlpha = Math.min(1, o.flash);
    sctx.fillStyle = o.flashColor || '#fff';
    sctx.fillRect(0, 0, f[2], f[3]);
    ctx.drawImage(scratch, 0, 0, f[2], f[3], -f[4], -f[5], f[2], f[3]);
  } else {
    ctx.drawImage(at.img, f[0], f[1], f[2], f[3], -f[4], -f[5], f[2], f[3]);
  }
  ctx.restore();
  return true;
}
const NOOPTS = {};

// Logical size of a frame: {w, h, ax, ay} in game pixels.
export function frameSize(atlasName, frameName) {
  const at = ASSETS.atlases[atlasName];
  const f = at && at.frames[frameName];
  if (!f) return { w: 32, h: 32, ax: 16, ay: 32 };
  return { w: f[2] * at.scale, h: f[3] * at.scale, ax: f[4] * at.scale, ay: f[5] * at.scale };
}

const warned = new Set();
function missing(ctx, x, y, a, f) {
  const k = a + '/' + f;
  if (!warned.has(k)) { warned.add(k); console.warn('[gfx] missing frame', k); }
  ctx.save();
  ctx.fillStyle = 'rgba(255,0,200,0.55)';
  ctx.fillRect(x - 14, y - 60, 28, 60);
  ctx.restore();
}

// Animation player. defs: {name: {frames: ['walk_0', ...] | 'walk' + n: 6, fps: 10, loop: true}}
// A def may also be given as ['prefix', count, fps, loop] for brevity.
export class Anim {
  constructor(atlas, defs) {
    this.atlas = atlas;
    this.defs = {};
    for (const [k, d] of Object.entries(defs)) {
      if (Array.isArray(d)) {
        const [prefix, n, fps, loop] = d;
        this.defs[k] = { frames: Array.from({ length: n }, (_, i) => `${prefix}_${i}`), fps: fps || 10, loop: loop !== false };
      } else {
        this.defs[k] = { frames: d.frames, fps: d.fps || 10, loop: d.loop !== false, atlas: d.atlas };
      }
    }
    this.name = null; this.t = 0; this.done = false; this.speed = 1;
  }
  play(name, restart = false) {
    if (!this.defs[name]) return this;
    if (this.name !== name || restart) { this.name = name; this.t = 0; this.done = false; }
    return this;
  }
  update(dt) {
    const d = this.defs[this.name];
    if (!d) return;
    this.t += dt * this.speed;
    if (!d.loop && this.t * d.fps >= d.frames.length) this.done = true;
  }
  get index() {
    const d = this.defs[this.name];
    if (!d) return 0;
    const i = Math.floor(this.t * d.fps);
    return d.loop ? i % d.frames.length : Math.min(i, d.frames.length - 1);
  }
  get frame() { const d = this.defs[this.name]; return d ? d.frames[this.index] : null; }
  // progress 0..1 through a non-looping animation
  get progress() { const d = this.defs[this.name]; return d ? Math.min(1, (this.t * d.fps) / d.frames.length) : 1; }
  setFrame(i) { const d = this.defs[this.name]; if (d) this.t = (i + 0.001) / d.fps; }
  draw(ctx, x, y, opts) {
    const d = this.defs[this.name];
    if (!d) return;
    drawFrame(ctx, d.atlas || this.atlas, d.frames[this.index], x, y, opts);
  }
}

// Text with a soft dark outline. opts: size, font ('display' | 'text'), color, align, alpha, stroke, weight, italic, spacing
export function text(ctx, str, x, y, opts = {}) {
  const size = opts.size || 22;
  const fam = opts.font === 'text' ? '"EmberText", "IM Fell English", Georgia, serif' : '"EmberDisplay", "Cinzel", Georgia, serif';
  ctx.save();
  ctx.font = `${opts.italic ? 'italic ' : ''}${opts.weight || 400} ${size}px ${fam}`;
  ctx.textAlign = opts.align || 'left';
  ctx.textBaseline = opts.baseline || 'alphabetic';
  if (opts.spacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${opts.spacing}px`;
  if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
  if (opts.stroke !== false) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = opts.strokeWidth || Math.max(3, size * 0.16);
    ctx.strokeStyle = opts.strokeColor || 'rgba(8,8,16,0.85)';
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = opts.color || '#f2e6cf';
  ctx.fillText(str, x, y);
  ctx.restore();
}

export function measure(ctx, str, opts = {}) {
  const size = opts.size || 22;
  const fam = opts.font === 'text' ? '"EmberText", "IM Fell English", Georgia, serif' : '"EmberDisplay", "Cinzel", Georgia, serif';
  ctx.save();
  ctx.font = `${opts.italic ? 'italic ' : ''}${opts.weight || 400} ${size}px ${fam}`;
  const w = ctx.measureText(str).width;
  ctx.restore();
  return w;
}

// Word-wrap into lines no wider than maxW.
export function wrap(ctx, str, maxW, opts = {}) {
  const out = [];
  for (const para of String(str).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const test = line ? line + ' ' + word : word;
      if (measure(ctx, test, opts) > maxW && line) { out.push(line); line = word; } else line = test;
    }
    out.push(line);
  }
  return out;
}

// Soft round glow sprite cache (white core fading out), tinted per colour. Used for lights and additive glows.
const glowCache = new Map();
export function glowSprite(color = '255,200,120') {
  let c = glowCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, `rgba(${color},1)`);
  grad.addColorStop(0.25, `rgba(${color},0.55)`);
  grad.addColorStop(0.6, `rgba(${color},0.16)`);
  grad.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glowCache.set(color, c);
  return c;
}
// Additive glow blob centred at x,y with the given radius.
export function glow(ctx, x, y, r, color = '255,200,120', alpha = 1) {
  if (alpha <= 0.003 || r <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha *= Math.min(1, alpha);
  ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
  ctx.restore();
}
