// Side-scroller camera: look-ahead, vertical dead zone, level bounds, optional lock region, screen shake.
import { VIEW_W, VIEW_H } from './config.js';
import { clamp, damp } from '../engine/util.js';

export class Camera {
  constructor(map) {
    this.map = map;
    this.w = VIEW_W; this.h = VIEW_H;
    this.x = 0; this.y = 0;            // top-left of the view in world pixels (without shake)
    this.look = 0; this.ty = 0;
    this.sx = 0; this.sy = 0;          // shake offset this frame
    this.trauma = 0; this.shakeT = 0; this.shakeDur = 0.2; this.shakeMag = 0;
    this.lock = null;                  // {x0, x1, y0, y1} world rectangle the view must stay inside (boss arenas)
    this.bounds = { x0: 0, y0: 0, x1: map.pxW, y1: map.pxH };
    this.focus = null;                 // optional {x, y, weight} point of interest blended into the target
  }

  target(p) {
    const tx = p.x + this.look - this.w / 2;
    return { tx, ty: p.y - this.h * 0.64 };
  }

  snap(p) {
    this.look = p.facing * 90;
    const t = this.target(p);
    this.x = t.tx; this.y = t.ty; this.ty = t.ty;
    this.clampToBounds();
  }

  clampToBounds() {
    const b = this.lock || this.bounds;
    const maxX = Math.max(b.x0, b.x1 - this.w), maxY = Math.max(b.y0, b.y1 - this.h);
    this.x = clamp(this.x, b.x0, maxX);
    this.y = clamp(this.y, b.y0, maxY);
    // maps shorter than the screen sit on the bottom edge
    if (b.y1 - b.y0 < this.h) this.y = b.y1 - this.h;
  }

  shake(mag, dur = 0.2) {
    if (mag >= this.shakeMag * (this.shakeT / this.shakeDur || 0)) { this.shakeMag = mag; this.shakeDur = dur; this.shakeT = dur; }
  }

  update(dt, p) {
    this.look = damp(this.look, p.facing * 100 + clamp(p.vx * 0.2, -80, 80), 2.6, dt);
    let { tx, ty } = this.target(p);
    // vertical: follow smoothly on the ground, and only when leaving a window in the air
    if (p.onGround || p.dead) this.ty = ty;
    else {
      const top = p.y - this.h * 0.36, bot = p.y - this.h * 0.80;
      if (this.ty > top) this.ty = top;
      if (this.ty < bot) this.ty = bot;
    }
    if (this.focus) {
      const k = this.focus.weight === undefined ? 0.5 : this.focus.weight;
      tx += (this.focus.x - this.w / 2 - tx) * k;
      this.ty += (this.focus.y - this.h / 2 - this.ty) * k * 0.5;
    }
    this.x = damp(this.x, tx, 7.5, dt);
    this.y = damp(this.y, this.ty, p.onGround ? 5 : 9, dt);
    this.clampToBounds();
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const k = Math.max(0, this.shakeT / this.shakeDur);
      const m = this.shakeMag * k * k;
      this.sx = (Math.random() * 2 - 1) * m; this.sy = (Math.random() * 2 - 1) * m;
    } else { this.sx = this.sy = 0; this.shakeMag = 0; }
  }

  // integer-ish view origin including shake, for drawing
  get vx() { return this.x + this.sx; }
  get vy() { return this.y + this.sy; }
  onScreen(x, y, margin = 200) {
    return x > this.x - margin && x < this.x + this.w + margin && y > this.y - margin && y < this.y + this.h + margin;
  }
}
