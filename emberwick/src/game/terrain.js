// Draws the tile map with the stage's textures: a world-aligned fill texture, a cap strip on every exposed top,
// an underside trim, soft edge shading, and deeper tiles darkened so masses read as solid.
import { TILE, VIEW_W, VIEW_H } from './config.js';
import { T_SOLID, T_ONEWAY, T_SPIKE } from './tilemap.js';
import { drawFrame } from '../engine/gfx.js';

export class Terrain {
  constructor(world, theme) {
    this.map = world.map;
    this.assets = world.assets;
    this.theme = theme;
    const t = theme.tiles || {};
    this.fill = this.assets.img(t.fill); this.cap = this.assets.img(t.cap);
    this.under = this.assets.img(t.under); this.plat = this.assets.img(t.plat);
    this.pattern = null;
    this.depth = this.computeDepth();
    this.fallback = theme.fillColor || '#232838';
  }

  // distance (in tiles, capped) from each solid tile to open air
  computeDepth() {
    const m = this.map, d = new Uint8Array(m.w * m.h).fill(255);
    const q = [];
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      if (m.grid[y * m.w + x] !== T_SOLID) { d[y * m.w + x] = 0; continue; }
      let open = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= m.w || ny < 0 || ny >= m.h) continue;
        if (m.grid[ny * m.w + nx] !== T_SOLID) open = true;
      }
      if (open) { d[y * m.w + x] = 1; q.push(x, y); }
    }
    for (let i = 0; i < q.length; i += 2) {
      const x = q[i], y = q[i + 1], v = d[y * m.w + x];
      if (v >= 5) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= m.w || ny < 0 || ny >= m.h) continue;
        if (d[ny * m.w + nx] === 255) { d[ny * m.w + nx] = v + 1; q.push(nx, ny); }
      }
    }
    return d;
  }

  // ctx is already translated to world space.
  draw(ctx, cam) {
    const m = this.map;
    const x0 = Math.max(0, Math.floor(cam.vx / TILE) - 1), x1 = Math.min(m.w - 1, Math.floor((cam.vx + VIEW_W) / TILE) + 1);
    const y0 = Math.max(0, Math.floor(cam.vy / TILE) - 1), y1 = Math.min(m.h - 1, Math.floor((cam.vy + VIEW_H) / TILE) + 1);
    ctx.save();
    // ---- fill, as horizontal runs
    if (this.fill && !this.pattern) {
      this.pattern = ctx.createPattern(this.fill, 'repeat');
      if (this.pattern.setTransform) this.pattern.setTransform(new DOMMatrix().scale(0.5, 0.5));
    }
    ctx.fillStyle = this.pattern || this.fallback;
    ctx.beginPath();
    for (let y = y0; y <= y1; y++) {
      let run = -1;
      for (let x = x0; x <= x1 + 1; x++) {
        const s = x <= x1 && m.grid[y * m.w + x] === T_SOLID;
        if (s && run < 0) run = x;
        if (!s && run >= 0) { ctx.rect(run * TILE, y * TILE, (x - run) * TILE + 0.5, TILE + 0.5); run = -1; }
      }
    }
    ctx.fill();
    // ---- depth darkening
    for (let lvl = 2; lvl <= 5; lvl++) {
      ctx.fillStyle = `rgba(4,5,12,${Math.min(0.78, (lvl - 1) * 0.2)})`;
      ctx.beginPath();
      let any = false;
      for (let y = y0; y <= y1; y++) {
        let run = -1;
        for (let x = x0; x <= x1 + 1; x++) {
          const v = x <= x1 ? this.depth[y * m.w + x] : 0;
          const s = v === lvl || (lvl === 5 && v > 5 && v !== 0);
          if (s && run < 0) run = x;
          if (!s && run >= 0) { ctx.rect(run * TILE, y * TILE, (x - run) * TILE + 0.5, TILE + 0.5); run = -1; any = true; }
        }
      }
      if (any) ctx.fill();
    }
    // ---- edges
    const capW = this.cap ? this.cap.width : 0, underW = this.under ? this.under.width : 0, platW = this.plat ? this.plat.width : 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = m.grid[y * m.w + x];
      const px = x * TILE, py = y * TILE;
      if (t === T_SOLID) {
        const up = m.get(x, y - 1) !== T_SOLID, dn = m.get(x, y + 1) !== T_SOLID && y + 1 < m.h;
        const lf = x > 0 && m.get(x - 1, y) !== T_SOLID, rt = x < m.w - 1 && m.get(x + 1, y) !== T_SOLID;
        if (lf) { const g = ctx.createLinearGradient(px, 0, px + 14, 0); g.addColorStop(0, 'rgba(3,4,10,0.7)'); g.addColorStop(1, 'rgba(3,4,10,0)'); ctx.fillStyle = g; ctx.fillRect(px, py, 14, TILE); }
        if (rt) { const g = ctx.createLinearGradient(px + TILE, 0, px + TILE - 14, 0); g.addColorStop(0, 'rgba(3,4,10,0.7)'); g.addColorStop(1, 'rgba(3,4,10,0)'); ctx.fillStyle = g; ctx.fillRect(px + TILE - 14, py, 14, TILE); }
        if (dn) {
          if (this.under) ctx.drawImage(this.under, (x * TILE * 2) % underW, 0, TILE * 2, this.under.height, px, py + TILE - 16, TILE, this.under.height / 2);
          else { const g = ctx.createLinearGradient(0, py + TILE, 0, py + TILE - 16); g.addColorStop(0, 'rgba(3,4,10,0.8)'); g.addColorStop(1, 'rgba(3,4,10,0)'); ctx.fillStyle = g; ctx.fillRect(px, py + TILE - 16, TILE, 16); }
        }
        if (up) {
          if (this.cap) ctx.drawImage(this.cap, (x * TILE * 2) % capW, 0, TILE * 2, this.cap.height, px, py - this.cap.height / 8, TILE, this.cap.height / 2);
          else { ctx.fillStyle = 'rgba(160,175,215,0.25)'; ctx.fillRect(px, py, TILE, 3); }
        }
      } else if (t === T_ONEWAY) {
        if (this.plat) ctx.drawImage(this.plat, (x * TILE * 2) % platW, 0, TILE * 2, this.plat.height, px, py - this.plat.height / 8, TILE, this.plat.height / 2);
        else { ctx.fillStyle = '#4a3d33'; ctx.fillRect(px, py, TILE, 10); }
      } else if (t === T_SPIKE) {
        drawFrame(ctx, 'common', 'spikes', px + TILE / 2, py + TILE);
      }
    }
    ctx.restore();
  }
}
