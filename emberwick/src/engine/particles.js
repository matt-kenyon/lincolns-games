// Pooled particles + one-shot sprite effects. Two passes: 'lit' (drawn before the darkness overlay) and 'glow' (drawn after it, additive).
import { drawFrame, glowSprite } from './gfx.js';
import { rand, TAU } from './util.js';

const MAX = 1400;

export class Particles {
  constructor() {
    this.p = [];
    this.sprites = [];   // one-shot animated sprite effects
  }

  clear() { this.p.length = 0; this.sprites.length = 0; }

  // kind: 'dot' (soft round), 'spark' (streak along velocity), 'smoke' (soft dark puff), 'rect' (chunky debris), 'frame' (atlas frame)
  // o: x,y,vx,vy,life,size,size2 (end size),color 'r,g,b',alpha,grav,drag,glow (bool: additive, after lighting),rot,spin,atlas,frame
  add(o) {
    if (this.p.length >= MAX) this.p.shift();
    this.p.push({
      kind: o.kind || 'dot', x: o.x, y: o.y, vx: o.vx || 0, vy: o.vy || 0, life: o.life || 0.5, t: 0,
      size: o.size || 4, size2: o.size2 === undefined ? (o.size || 4) : o.size2, color: o.color || '255,190,110',
      alpha: o.alpha === undefined ? 1 : o.alpha, grav: o.grav || 0, drag: o.drag || 0, glow: !!o.glow,
      rot: o.rot || 0, spin: o.spin || 0, atlas: o.atlas, frame: o.frame, fadeIn: o.fadeIn || 0,
      homing: o.homing || null, homeAccel: o.homeAccel || 0, onDone: o.onDone || null, flip: !!o.flip,
    });
  }

  // n particles thrown out from a point. o: kind, color, speed [a,b], angle (centre), spread, life [a,b], size [a,b], grav, drag, glow, size2
  burst(x, y, n, o = {}) {
    const sp = o.speed || [60, 240], lf = o.life || [0.25, 0.6], sz = o.size || [2, 5];
    const ang = o.angle === undefined ? 0 : o.angle, spread = o.spread === undefined ? TAU : o.spread;
    for (let i = 0; i < n; i++) {
      const a = ang + (Math.random() - 0.5) * spread, s = rand(sp[0], sp[1]);
      const size = rand(sz[0], sz[1]);
      this.add({
        kind: o.kind || 'dot', x: x + rand(-1, 1) * (o.jitter || 0), y: y + rand(-1, 1) * (o.jitter || 0),
        vx: Math.cos(a) * s + (o.vx || 0), vy: Math.sin(a) * s + (o.vy || 0), life: rand(lf[0], lf[1]),
        size, size2: o.size2 === undefined ? 0 : o.size2 * size, color: o.color, alpha: o.alpha, grav: o.grav, drag: o.drag, glow: o.glow,
        spin: o.spin ? rand(-o.spin, o.spin) : 0, rot: o.spin ? rand(0, TAU) : 0, atlas: o.atlas, frame: o.frames ? o.frames[i % o.frames.length] : o.frame,
      });
    }
  }

  // Animated one-shot sprite. o: atlas, frames [names], fps, x, y, flip, scale, rot, add (additive + drawn after lighting), alpha, vx, vy, grow (scale per second), follow (object with x,y), ox, oy
  sprite(o) {
    this.sprites.push({ atlas: o.atlas, frames: o.frames, fps: o.fps || 16, x: o.x, y: o.y, flip: !!o.flip, scale: o.scale || 1, rot: o.rot || 0,
      add: !!o.add, alpha: o.alpha === undefined ? 1 : o.alpha, vx: o.vx || 0, vy: o.vy || 0, grow: o.grow || 0, t: 0, follow: o.follow || null, ox: o.ox || 0, oy: o.oy || 0,
      fade: o.fade !== false, sx: o.sx, sy: o.sy });
  }

  update(dt) {
    const ps = this.p;
    for (let i = ps.length - 1; i >= 0; i--) {
      const q = ps[i];
      q.t += dt;
      if (q.t >= q.life) { if (q.onDone) q.onDone(q); ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
      if (q.homing) {
        // accelerate toward a moving target (ember motes flying to the player)
        const dx = q.homing.x - q.x, dy = (q.homing.y - 50) - q.y, d = Math.hypot(dx, dy) || 1;
        const acc = q.homeAccel * (0.4 + q.t * 3);
        q.vx += (dx / d) * acc * dt; q.vy += (dy / d) * acc * dt;
        if (d < 26) { q.t = q.life; continue; }
      }
      q.vy += q.grav * dt;
      if (q.drag) { const k = Math.exp(-q.drag * dt); q.vx *= k; q.vy *= k; }
      q.x += q.vx * dt; q.y += q.vy * dt;
      q.rot += q.spin * dt;
    }
    const ss = this.sprites;
    for (let i = ss.length - 1; i >= 0; i--) {
      const s = ss[i];
      s.t += dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.t * s.fps >= s.frames.length) { ss.splice(i, 1); }
    }
  }

  // pass: false = lit particles (before lighting), true = glow particles (after lighting, additive)
  draw(ctx, glowPass, cam) {
    const x0 = cam.x - 80, x1 = cam.x + cam.w + 80, y0 = cam.y - 80, y1 = cam.y + cam.h + 80;
    ctx.save();
    if (glowPass) ctx.globalCompositeOperation = 'lighter';
    for (const q of this.p) {
      if (q.glow !== glowPass) continue;
      if (q.x < x0 || q.x > x1 || q.y < y0 || q.y > y1) continue;
      const k = q.t / q.life;
      let a = q.alpha * (1 - k * k);
      if (q.fadeIn && q.t < q.fadeIn) a *= q.t / q.fadeIn;
      const size = q.size + (q.size2 - q.size) * k;
      if (a <= 0.01 || size <= 0.05) continue;
      ctx.globalAlpha = a;
      if (q.kind === 'spark') {
        const sp = Math.hypot(q.vx, q.vy) || 1;
        const len = Math.min(26, sp * 0.035) + size;
        ctx.strokeStyle = `rgb(${q.color})`;
        ctx.lineWidth = Math.max(1, size * 0.6);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(q.x, q.y);
        ctx.lineTo(q.x - (q.vx / sp) * len, q.y - (q.vy / sp) * len);
        ctx.stroke();
      } else if (q.kind === 'rect') {
        ctx.save();
        ctx.translate(q.x, q.y); ctx.rotate(q.rot);
        ctx.fillStyle = `rgb(${q.color})`;
        ctx.fillRect(-size / 2, -size / 2, size, size * 0.7);
        ctx.restore();
      } else if (q.kind === 'frame') {
        drawFrame(ctx, q.atlas, q.frame, q.x, q.y, { rot: q.rot, scale: size, alpha: 1, flip: q.flip });
      } else if (q.kind === 'smoke') {
        ctx.drawImage(glowSprite(q.color), q.x - size, q.y - size, size * 2, size * 2);
      } else {
        ctx.drawImage(glowSprite(q.color), q.x - size * 1.6, q.y - size * 1.6, size * 3.2, size * 3.2);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    for (const s of this.sprites) {
      if (s.add !== glowPass) continue;
      const i = Math.min(s.frames.length - 1, Math.floor(s.t * s.fps));
      const k = (s.t * s.fps) / s.frames.length;
      const fx = s.follow ? s.follow.x + s.ox : s.x, fy = s.follow ? s.follow.y + s.oy : s.y;
      drawFrame(ctx, s.atlas, s.frames[i], fx, fy, { flip: s.flip, scale: s.scale * (1 + s.grow * s.t), rot: s.rot, add: s.add, alpha: s.alpha * (s.fade ? 1 - k * k * k : 1), sx: s.sx, sy: s.sy });
    }
  }
}
