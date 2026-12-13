// Tile grid + collision. Pure logic (no DOM): the level checker in tools/ imports this from Node.
import { TILE } from './config.js';

export const T_EMPTY = 0, T_SOLID = 1, T_ONEWAY = 2, T_SPIKE = 3;

// Characters that become tiles. Every other character is a spawn marker (or '.'/' ' for nothing) and leaves an empty tile.
const TILE_CHARS = { '#': T_SOLID, '=': T_ONEWAY, '^': T_SPIKE };

export class TileMap {
  // rows: array of equal-length strings, row 0 = top.
  constructor(rows) {
    this.h = rows.length;
    this.w = rows.reduce((m, r) => Math.max(m, r.length), 0);
    this.grid = new Uint8Array(this.w * this.h);
    this.markers = [];                       // {ch, tx, ty}
    for (let ty = 0; ty < this.h; ty++) {
      const row = rows[ty];
      for (let tx = 0; tx < this.w; tx++) {
        const ch = row[tx] || '.';
        const t = TILE_CHARS[ch];
        if (t !== undefined) this.grid[ty * this.w + tx] = t;
        else if (ch !== '.' && ch !== ' ') this.markers.push({ ch, tx, ty });
      }
    }
    this.pxW = this.w * TILE;
    this.pxH = this.h * TILE;
    this.dynamic = [];                       // moving / crumbling platforms: {x, y, w, h, vx, vy, oneway:true, active:true}
  }

  get(tx, ty) {
    if (tx < 0 || tx >= this.w) return T_SOLID;        // the level's left and right edges are walls
    if (ty < 0 || ty >= this.h) return T_EMPTY;        // open sky above, bottomless below
    return this.grid[ty * this.w + tx];
  }
  set(tx, ty, t) { if (tx >= 0 && tx < this.w && ty >= 0 && ty < this.h) this.grid[ty * this.w + tx] = t; }
  solid(tx, ty) { return this.get(tx, ty) === T_SOLID; }
  solidAt(px, py) { return this.get(Math.floor(px / TILE), Math.floor(py / TILE)) === T_SOLID; }

  rectSolid(x, y, w, h) {
    const x0 = Math.floor(x / TILE), x1 = Math.floor((x + w - 0.01) / TILE);
    const y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 0.01) / TILE);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (this.get(tx, ty) === T_SOLID) return true;
    return false;
  }

  // Spikes hurt when a box reaches into the lower 60% of a spike tile.
  rectSpikes(x, y, w, h) {
    const x0 = Math.floor((x + 4) / TILE), x1 = Math.floor((x + w - 4.01) / TILE);
    const y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 0.01) / TILE);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (this.get(tx, ty) === T_SPIKE && y + h > ty * TILE + TILE * 0.4) return true;
    }
    return false;
  }

  // y of the first floor (solid or one-way top) at or below py in the column of px, or null within maxDist.
  floorBelow(px, py, maxDist = TILE * 30) {
    const tx = Math.floor(px / TILE);
    let ty = Math.floor(py / TILE);
    const end = Math.floor((py + maxDist) / TILE);
    for (; ty <= end && ty < this.h; ty++) {
      const t = this.get(tx, ty);
      if (t === T_SOLID) return ty * TILE;
      if (t === T_ONEWAY && ty * TILE >= py - 0.5) return ty * TILE;
    }
    return null;
  }

  // Is there something to stand on just ahead of a walker at feet (x,y) moving in dir? Used so walkers turn at ledges.
  groundAhead(x, y, dir, reach = 22) {
    const px = x + dir * reach;
    const t = this.get(Math.floor(px / TILE), Math.floor((y + 6) / TILE));
    if (t === T_SOLID || t === T_ONEWAY) return true;
    for (const d of this.dynamic) if (d.active && px >= d.x && px <= d.x + d.w && Math.abs(d.y - y) < 10) return true;
    return false;
  }
  wallAhead(x, y, dir, reach = 22, height = 40) {
    return this.solidAt(x + dir * reach, y - 6) || this.solidAt(x + dir * reach, y - height);
  }

  // Straight line free of solid tiles?
  los(x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.ceil(d / 14));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.solidAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
    }
    return true;
  }

  // A body overlapping solid tiles moves sideways to the nearest free spot no further away than its own width.
  // Returns false (and leaves it) when there is none.
  unstick(b) {
    const hw = b.w / 2, top = b.y - b.h;
    if (!this.rectSolid(b.x - hw, top, b.w, b.h)) return true;
    const c0 = Math.floor((b.x - hw) / TILE), c1 = Math.floor((b.x + hw - 0.01) / TILE);
    let best = null;
    for (let c = c0; c <= c1; c++) {
      for (const nx of [(c + 1) * TILE + hw, c * TILE - hw]) {
        const d = Math.abs(nx - b.x);
        if (d > b.w || (best !== null && d >= Math.abs(best - b.x))) continue;
        if (!this.rectSolid(nx - hw, top, b.w, b.h)) best = nx;
      }
    }
    if (best === null) return false;
    b.x = best;
    return true;
  }

  // Move a body by its velocity for dt with tile collision.
  // body: {x (centre), y (feet), w, h, vx, vy, onGround, hitWall, hitCeil, dropThrough, ground, cornerSlide?}
  // Sets onGround / hitWall (-1, 0, 1) / hitCeil / ground (the dynamic platform stood on, or null).
  // cornerSlide (px, optional): a rising head that clips the corner of a ceiling by no more than this slides past it.
  moveBody(b, dt) {
    b.hitWall = 0; b.hitCeil = false;
    const hw = b.w / 2;
    // moving platforms carry their riders without looking at the map: a rider pushed into a wall or into the edge of a
    // floor it passes through slides back out sideways, onto the deck
    if (b.ground) this.unstick(b);
    // ---- X
    let dx = b.vx * dt;
    if (dx !== 0) {
      b.x += dx;
      const top = b.y - b.h, bot = b.y - 0.01;
      const y0 = Math.floor(top / TILE), y1 = Math.floor(bot / TILE);
      if (dx > 0) {
        const tx = Math.floor((b.x + hw - 0.01) / TILE);
        for (let ty = y0; ty <= y1; ty++) if (this.get(tx, ty) === T_SOLID) { b.x = tx * TILE - hw; b.vx = 0; b.hitWall = 1; break; }
      } else {
        const tx = Math.floor((b.x - hw) / TILE);
        for (let ty = y0; ty <= y1; ty++) if (this.get(tx, ty) === T_SOLID) { b.x = (tx + 1) * TILE + hw; b.vx = 0; b.hitWall = -1; break; }
      }
    }
    // ---- Y
    const prevBottom = b.y;
    b.onGround = false; b.ground = null;
    const dy = b.vy * dt;
    b.y += dy;
    let x0 = Math.floor((b.x - hw) / TILE), x1 = Math.floor((b.x + hw - 0.01) / TILE);
    if (dy >= 0) {
      const ty = Math.floor(b.y / TILE);
      const tyPrev = Math.floor((prevBottom - 0.01) / TILE);
      // scan every row whose top edge was crossed this step (normally one)
      outer:
      for (let row = Math.max(tyPrev, 0); row <= ty; row++) {
        const topY = row * TILE;
        if (prevBottom > topY + 0.01 || b.y < topY) continue;
        for (let tx = x0; tx <= x1; tx++) {
          const t = this.get(tx, row);
          if (t === T_SOLID || (t === T_ONEWAY && !b.dropThrough)) {
            b.y = topY; b.vy = 0; b.onGround = true; break outer;
          }
        }
      }
      // dynamic one-way platforms. A deck that rises past the feet of a body standing on the floor beside it picks the
      // body up (instead of rising through its feet and leaving it behind).
      if (!b.dropThrough) {
        for (const d of this.dynamic) {
          if (!d.active || (b.onGround && d.y >= b.y)) continue;
          if (b.x + hw > d.x && b.x - hw < d.x + d.w && prevBottom <= d.y + 6 + Math.max(0, d.vy * dt) && b.y >= d.y) {
            b.y = d.y; b.vy = 0; b.onGround = true; b.ground = d; break;
          }
        }
      }
    } else {
      const ty = Math.floor((b.y - b.h) / TILE);
      if (b.cornerSlide && x1 > x0) {
        const l = this.get(x0, ty) === T_SOLID, r = this.get(x1, ty) === T_SOLID;
        const push = l && !r ? (x0 + 1) * TILE - (b.x - hw) : r && !l ? x1 * TILE - (b.x + hw) : 0;
        if (push !== 0 && Math.abs(push) <= b.cornerSlide && !this.rectSolid(b.x + push - hw, b.y - b.h, b.w, b.h)) {
          b.x += push; x0 = Math.floor((b.x - hw) / TILE); x1 = Math.floor((b.x + hw - 0.01) / TILE);
        }
      }
      for (let tx = x0; tx <= x1; tx++) {
        if (this.get(tx, ty) === T_SOLID) { b.y = (ty + 1) * TILE + b.h; b.vy = 0; b.hitCeil = true; break; }
      }
    }
  }
}

// Pixel helpers for placing things from tile coordinates.
export const tileCx = (tx) => tx * TILE + TILE / 2;
export const tileBottom = (ty) => (ty + 1) * TILE;
export const tileCy = (ty) => ty * TILE + TILE / 2;
