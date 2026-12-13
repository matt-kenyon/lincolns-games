// Parallax backgrounds and weather (rain, mist, lightning). Driven by the theme of the current stage (see themes.js).
import { VIEW_W, VIEW_H } from './config.js';
import { mulberry, rand } from '../engine/util.js';
import { glowSprite } from '../engine/gfx.js';

// A copy of a layer picture darkened toward a colour where it has pixels (so the layers behind it keep their light),
// made once and kept. Strip layers use it for `dark`.
const shadedCache = new Map();
function shaded(img, k, color) {
  if (!img || !(k > 0)) return img;
  const key = `${img.src}|${k}|${color}`;
  let c = shadedCache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = Math.min(1, k); g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
    shadedCache.set(key, c);
  }
  return c;
}

export class Backdrop {
  constructor(world, theme) {
    this.world = world;
    this.theme = theme;
    this.assets = world.assets;
    this.time = 0;
    this.flashT = 0; this.nextBolt = rand(5, 11);
    // rain: fixed pool of streaks in screen space, three depths
    this.drops = [];
    if (theme.weather === 'rain') {
      const r = mulberry(7);
      for (let i = 0; i < 230; i++) {
        const z = r();
        this.drops.push({ x: r() * (VIEW_W + 300), y: r() * VIEW_H, z, len: 10 + z * 26, sp: 760 + z * 900 });
      }
    }
    // drifting mist blobs
    this.mist = [];
    if (theme.mist) {
      const r = mulberry(11);
      for (let i = 0; i < 9; i++) this.mist.push({ x: r() * 2400, y: 0.45 + r() * 0.5, w: 500 + r() * 700, h: 120 + r() * 160, sp: 6 + r() * 16, a: 0.5 + r() * 0.5 });
    }
    // dust motes for interiors
    this.motes = [];
    if (theme.motes) {
      const r = mulberry(5);
      for (let i = 0; i < 46; i++) this.motes.push({ x: r() * VIEW_W, y: r() * VIEW_H, z: 0.3 + r() * 0.7, ph: r() * 6.28 });
    }
  }

  update(dt) {
    this.time += dt;
    if (this.flashT > 0) this.flashT -= dt;
    if (this.drops.length) {
      // rain splashes where drops meet the first surface below the top of the view
      const w = this.world, cam = w.cam;
      this.splashAcc = (this.splashAcc || 0) + dt * 46;
      while (this.splashAcc >= 1) {
        this.splashAcc -= 1;
        const x = cam.x + Math.random() * cam.w;
        const y = w.map.floorBelow(x, cam.y - 40, cam.h + 80);
        if (y === null || y < cam.y || y > cam.y + cam.h) continue;
        for (let i = 0; i < 2; i++) w.fx.add({ kind: 'spark', x, y: y - 1, vx: rand(-46, 46), vy: rand(-150, -70), life: rand(0.12, 0.24), size: 1.6, color: '170,195,235', alpha: 0.55, grav: 900 });
      }
    }
    if (this.theme.lightning) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = rand(7, 16);
        this.flashT = 0.5;
        const w = this.world;
        setTimeout(() => w.audio.sfx(Math.random() < 0.5 ? 'thunder1' : 'thunder2', { vol: 0.55, vary: 0.1 }), 350 + Math.random() * 900);
      }
    }
  }

  // Layers behind the world.
  draw(ctx, cam) {
    const th = this.theme, A = this.assets;
    const camRefY = Math.max(0, this.world.map.pxH - VIEW_H);       // camera y at the bottom of the level
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    for (const L of th.layers) {
      const img = A.img(L.img);
      if (!img) continue;
      ctx.globalAlpha = L.alpha === undefined ? 1 : L.alpha;
      if (L.mode === 'cover') {
        // full-screen picture with a little drift
        const s = Math.max(VIEW_W / img.width, VIEW_H / img.height) * (L.zoom || 1.08);
        const w = img.width * s, h = img.height * s;
        const maxX = w - VIEW_W, maxY = h - VIEW_H;
        const px = Math.min(maxX, Math.max(0, (cam.vx * (L.px || 0.02)) % Math.max(1, maxX)));
        const kx = this.world.map.pxW > VIEW_W ? cam.vx / (this.world.map.pxW - VIEW_W) : 0;
        const ky = camRefY > 0 ? cam.vy / camRefY : 1;
        ctx.drawImage(img, -maxX * Math.min(1, Math.max(0, kx)), -maxY * Math.min(1, Math.max(0, L.fromTop ? 1 - ky : ky)) * (L.py === 0 ? 0 : 1), w, h);
        void px;
      } else if (L.mode === 'wall') {
        // seamless texture filling the screen, scrolling at a fraction of the camera
        const s = (L.scale || 1) * 0.5;
        const tw = img.width * s, thh = img.height * s;
        let ox = -((cam.vx * (L.px === undefined ? 0.6 : L.px)) % tw); if (ox > 0) ox -= tw;
        let oy = -((cam.vy * (L.py === undefined ? 0.6 : L.py)) % thh); if (oy > 0) oy -= thh;
        for (let y = oy; y < VIEW_H; y += thh) for (let x = ox; x < VIEW_W; x += tw) ctx.drawImage(img, Math.floor(x), Math.floor(y), Math.ceil(tw) + 1, Math.ceil(thh) + 1);
        if (L.dark) { ctx.globalAlpha = L.dark; ctx.fillStyle = L.darkColor || '#06070f'; ctx.fillRect(0, 0, VIEW_W, VIEW_H); }
      } else {
        // horizontal strip (optionally also repeating vertically), bottom-aligned
        const s = (L.scale || 1) * 0.5;
        const dc = L.darkColor || '#06070f';
        const pic = shaded(img, L.dark, dc);                       // dark: darken this layer only (0..1)
        const w = pic.width * s, h = pic.height * s;
        const px = L.px === undefined ? 0.3 : L.px, py = L.py === undefined ? px * 0.5 : L.py;
        let ox = -((cam.vx * px + (L.offset || 0)) % w); if (ox > 0) ox -= w;
        if (L.tileY) {
          let oy = -((cam.vy * py) % h); if (oy > 0) oy -= h;
          for (let y = oy; y < VIEW_H; y += h) for (let x = ox; x < VIEW_W; x += w) ctx.drawImage(pic, Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h));
        } else {
          const bottom = (L.bottom === undefined ? VIEW_H : L.bottom) + (camRefY - cam.vy) * py;
          if (bottom - h < VIEW_H && bottom > 0) {
            const alt = L.alt ? shaded(A.img(L.alt), L.dark, dc) : null;
            let i = Math.floor((cam.vx * px + (L.offset || 0)) / w);
            for (let x = ox; x < VIEW_W; x += w, i++) ctx.drawImage(alt && (i & 1) ? alt : pic, Math.floor(x), Math.floor(bottom - h), Math.ceil(w) + 1, Math.ceil(h));
          }
          // solid colour under the strip so nothing shows through when the camera rises
          if (L.under && bottom < VIEW_H) { ctx.fillStyle = L.under; ctx.fillRect(0, Math.floor(bottom) - 1, VIEW_W, VIEW_H - bottom + 2); }
        }
      }
      if (L.haze) { ctx.globalAlpha = L.haze; ctx.fillStyle = L.hazeColor || '#39425f'; ctx.fillRect(0, 0, VIEW_W, VIEW_H); }
    }
    ctx.globalAlpha = 1;
    // lightning brightens the sky behind everything
    if (this.flashT > 0) {
      const k = this.flashT / 0.5;
      const a = (k > 0.8 ? 1 : k > 0.6 ? 0.25 : k > 0.5 ? 0.8 : k * 1.2) * 0.34;
      ctx.fillStyle = `rgba(190,215,255,${a})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    ctx.restore();
  }

  // Weather in front of the world (after lighting).
  drawFront(ctx, cam, dt) {
    const th = this.theme;
    ctx.save();
    if (this.mist.length) {
      ctx.globalCompositeOperation = 'screen';
      const spr = glowSprite(th.mistColor || '120,140,190');
      for (const m of this.mist) {
        const span = 2400 + m.w;
        let x = ((m.x + this.time * m.sp - cam.vx * 0.9) % span + span) % span - m.w;
        ctx.globalAlpha = 0.13 * m.a * (th.mist || 1);
        ctx.drawImage(spr, x, VIEW_H * m.y - m.h / 2 - (cam.vy - Math.max(0, this.world.map.pxH - VIEW_H)) * 0.6, m.w, m.h);
      }
    }
    if (this.motes.length) {
      ctx.globalCompositeOperation = 'lighter';
      const spr = glowSprite('200,210,255');
      for (const m of this.motes) {
        const x = ((m.x - cam.vx * m.z * 0.5 + Math.sin(this.time * 0.4 + m.ph) * 20) % VIEW_W + VIEW_W) % VIEW_W;
        const y = ((m.y - cam.vy * m.z * 0.5 + this.time * 8 * m.z) % VIEW_H + VIEW_H) % VIEW_H;
        ctx.globalAlpha = 0.16 * m.z * (0.6 + 0.4 * Math.sin(this.time * 1.3 + m.ph));
        ctx.drawImage(spr, x - 4, y - 4, 8 * m.z + 3, 8 * m.z + 3);
      }
    }
    if (this.drops.length) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(185,205,240,0.5)';
      ctx.lineCap = 'round';
      const slant = 0.24;
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        ctx.lineWidth = pass ? 1.6 : 1;
        ctx.globalAlpha = pass ? 0.42 : 0.24;
        for (const d of this.drops) {
          if ((d.z > 0.6) !== !!pass) continue;
          d.y += d.sp * dt * 0.5; d.x -= d.sp * slant * dt * 0.5;
          if (d.y > VIEW_H + 30) { d.y = -30; d.x = Math.random() * (VIEW_W + 300); }
          const x = ((d.x - cam.vx * (0.4 + d.z * 0.5)) % (VIEW_W + 300) + (VIEW_W + 300)) % (VIEW_W + 300) - 40;
          ctx.moveTo(x, d.y);
          ctx.lineTo(x - d.len * slant, d.y + d.len);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
