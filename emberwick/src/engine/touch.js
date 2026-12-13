// Touch controls for phones and tablets.
//   Left thumb: a stick that comes to the thumb. Left / right move; up aims the pistol up and cuts upward (and enters
//   the exit gate); down plunges in the air and, with JUMP, drops through a scaffold.
//   Right thumb: JUMP (the largest, in the corner), BLADE, PISTOL (hold to charge) and DASH on an arc around it.
//   A small pause button sits top right, clear of the lamp counter; on the story screens it becomes SKIP.
//   Menus: a tap is confirm on every screen. On the title and pause menus a tap on an item picks it (the left or right
//   half of the Music and Sound rows turns them down or up; a tap outside the pause panel resumes).
//   Portrait: index.html's "Turn your phone sideways to play" cover shows and the game pauses.
// Built only where touchCapable() is true, so a desktop never creates any of this. The controls feed
// src/engine/input.js the way keys do: input.touchHeld[action] while a finger is down, input.tap(action) for a press
// that must count however short the touch, input.touchActive so hints name the buttons. Audio unlocks on the first
// touch that lifts: to the browser a touch's pointerdown is not a user gesture, its touchend is.
import { VIEW_W, VIEW_H, SHOT } from '../game/config.js';
import { clamp } from './util.js';

const DIRS = ['left', 'right', 'up', 'down'];
const STICK_ZONE = 0.45;           // a touch that starts in the left 45% of the screen drives the stick
const RING_LEN = 295.3;            // circumference of the charge ring (r = 47 in a 100 x 100 box)

// The title and pause menus in game pixels, as game.js draws them (drawTitle, drawPause). Keep in step with it.
const TITLE = { x: 300, halfW: 250, gap: 56 };                       // item i's text sits on y0 + i * 56, y0 = 352 - (n - 2) * 28
const PAUSE = { x: 170, y: 150, w: 430, h: 420, item0: 306, gap: 50, items: 5 };

export function touchCapable() {
  return 'ontouchstart' in window || (!!window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
}

const svg = (body, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON = {
  jump: '<path d="M5.6 14.2 12 7.8l6.4 6.4"/><path class="dim" d="M8.4 19.2h7.2"/>',
  slash: '<path d="M20 4c-2.5 4.1-5.8 7.4-9.7 10.2"/><path d="m7.3 11.4 5.3 5.3"/><path d="m9 15.1-4 4"/>',
  shoot: '<path class="fill" d="M4.6 7.8h16.2c.4 0 .7.3.7.7v2.4c0 .4-.3.7-.7.7H11l-1.2 1.6-1.9 6.9c-.1.5-.5.8-1 .8H4.2c-.7 0-1.1-.6-1-1.2l1.6-6.1c-.6-.3-1-1-1-1.7V8.6c0-.5.4-.8.8-.8z"/><path d="M10.6 12.3c.2 1.5 1.1 2.2 2.6 2"/><path d="M5.7 7.6 5 5.5l1.9-.4"/>',
  dash: '<path d="m4.8 6.6 5.4 5.4-5.4 5.4"/><path d="m12.4 6.6 5.4 5.4-5.4 5.4"/>',
  pause: '<path d="M9 6.5v11M15 6.5v11"/>',
  resume: '<path class="fill" d="M8.4 6.1v11.8c0 .6.7 1 1.2.7l9-5.9c.5-.3.5-1 0-1.3l-9-5.9c-.5-.4-1.2 0-1.2.6z"/>',
  skip: '<path d="m5 7 5 5-5 5"/><path d="m12 7 5 5-5 5"/>',
};

const CSS = `
#tc { position: fixed; inset: 0; z-index: 5; pointer-events: none; display: none; --u: 1; }
#tc.on { display: block; }
#tc .grp { opacity: 0; transition: opacity .2s; }
#tc .grp.show { opacity: 1; }
#tc .b { position: absolute; box-sizing: border-box; border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center;
  color: #f6e7c8; border: 1.5px solid rgba(228,192,128,.58);
  background: radial-gradient(circle at 50% 34%, rgba(52,42,56,.52), rgba(10,10,18,.44) 74%);
  box-shadow: 0 3px 12px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,232,190,.12), inset 0 -10px 18px rgba(0,0,0,.28);
  transition: transform .08s ease-out, border-color .08s, box-shadow .08s, background .08s; }
#tc .b .ico { width: 42%; height: 42%; overflow: visible; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; filter: drop-shadow(0 1px 1.5px rgba(0,0,0,.75)); }
#tc .b .ico .fill { fill: currentColor; stroke: none; }
#tc .b .ico .dim { opacity: .5; }
#tc .b b { margin-top: calc(3px * var(--u)); font: 700 calc(9.5px * var(--u))/1 Cinzel, EmberDisplay, Georgia, serif; letter-spacing: .16em; text-indent: .16em;
  color: #e8c88a; text-shadow: 0 1px 2px #000, 0 0 8px rgba(0,0,0,.7); }
#tc .b.jump .ico { width: 44%; height: 44%; }
#tc .b.jump b { font-size: calc(10.5px * var(--u)); }
#tc .b.on { transform: scale(.92); border-color: rgba(255,226,170,.98); color: #fffaf0;
  background: radial-gradient(circle at 50% 40%, rgba(255,178,90,.55), rgba(140,56,20,.42) 74%);
  box-shadow: 0 0 calc(20px * var(--u)) rgba(255,146,52,.62), inset 0 0 14px rgba(255,214,150,.4); }
#tc .b.on b { color: #fff3d6; }
#tc .b.empty .ico, #tc .b.empty b { opacity: .45; }
#tc .ring { position: absolute; left: -6%; top: -6%; width: 112%; height: 112%; transform: rotate(-90deg); fill: none; stroke: #ffc66a; stroke-width: 4.5;
  stroke-linecap: round; opacity: 0; transition: opacity .12s; filter: drop-shadow(0 0 3px rgba(255,160,60,.9)); }
#tc .ring.go { opacity: 1; }
#tc .ring.ready { stroke: #fff1c8; animation: tc-glow .42s ease-in-out infinite alternate; }
@keyframes tc-glow { from { filter: drop-shadow(0 0 2px rgba(255,190,100,.8)); } to { filter: drop-shadow(0 0 9px rgba(255,226,160,1)); } }
#tc .stick { position: absolute; box-sizing: border-box; border-radius: 50%; border: 1.5px solid rgba(228,192,128,.45);
  background: radial-gradient(circle, rgba(10,10,18,.1) 30%, rgba(10,10,18,.4) 74%); box-shadow: 0 3px 14px rgba(0,0,0,.3), inset 0 0 0 1px rgba(255,232,190,.05);
  opacity: .78; transition: opacity .15s; }
#tc .stick.live { opacity: 1; }
#tc .dirs { position: absolute; opacity: .8; }
#tc .dirs.live { opacity: 1; }
#tc .dirs svg { display: block; width: 100%; height: 100%; fill: none; stroke: rgba(240,212,160,.6); stroke-width: 3.2; stroke-linecap: round; stroke-linejoin: round; overflow: visible; }
#tc .dirs svg .on { stroke: #fff0cc; stroke-width: 4; filter: drop-shadow(0 0 3px rgba(255,170,80,.95)) drop-shadow(0 1px 1px rgba(0,0,0,.6)); }
#tc .knob { position: absolute; box-sizing: border-box; border-radius: 50%; border: 1.5px solid rgba(255,226,172,.7); opacity: .62;
  background: radial-gradient(circle at 40% 32%, rgba(255,236,196,.6), rgba(214,136,62,.42) 52%, rgba(80,36,18,.48));
  box-shadow: 0 0 12px rgba(255,150,60,.25), 0 3px 8px rgba(0,0,0,.45); transition: opacity .12s; }
#tc .knob.live { opacity: .95; border-color: rgba(255,230,180,.9); box-shadow: 0 0 20px rgba(255,150,60,.55), 0 3px 8px rgba(0,0,0,.45); }
#tc .pause { opacity: 0; transition: opacity .2s, transform .08s; }
#tc .pause.show { opacity: .92; }
#tc .pause .ico { width: 46%; height: 46%; }
#tc .pause.skip { border-radius: 999px; flex-direction: row; gap: calc(3px * var(--u)); }
#tc .pause.skip b { margin: 0; font-size: calc(11px * var(--u)); }
#tc .pause.skip .ico { width: calc(15px * var(--u)); height: calc(15px * var(--u)); }
`;

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export class TouchControls {
  constructor({ input, canvas, audio }) {
    this.input = input; this.canvas = canvas; this.audio = audio;
    this.game = null; this.pauseGame = null;
    this.touches = new Map();      // touch id -> what that finger holds: {kind: 'stick' | 'btn' | 'pause' | 'menu' | 'cover' | 'none', a}
    this.stick = null;             // while a thumb is on the stick: {id, bx, by (base centre), nx, ny (knob, -1..1), dir}
    this.active = false;           // controls on screen: a touch screen is in use
    this.portrait = false;
    this.pauseKind = '';           // what the pause button shows: 'pause' | 'resume' | 'skip' | '' (hidden)
    this.fsAsked = false;
    this.shown = {};               // last charge state written to the DOM
    const mq = (q) => (window.matchMedia ? window.matchMedia(q) : { matches: false });
    this.coarseMq = mq('(pointer: coarse)');           // a phone or tablet (the portrait cover is only for those)
    this.portraitMq = mq('(orientation: portrait)');
    document.documentElement.classList.add('touch');
    this.build();
    this.layout();
    this.setActive(!!this.coarseMq.matches);           // a laptop with a touch screen shows them from its first touch
    const opt = { passive: false };
    document.addEventListener('touchstart', (e) => this.onStart(e), opt);
    document.addEventListener('touchmove', (e) => this.onMove(e), opt);
    document.addEventListener('touchend', (e) => this.onEnd(e), opt);
    document.addEventListener('touchcancel', (e) => this.onEnd(e), opt);
    document.addEventListener('gesturestart', (e) => e.preventDefault(), opt);             // Safari's pinch zoom
    document.addEventListener('dblclick', (e) => e.preventDefault(), opt);
    document.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });   // long press
    window.addEventListener('keydown', () => this.setActive(false));                         // a keyboard took over
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseAll(); });
    const tick = () => { this.sync(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  // main.js hands over the game once everything has loaded. pause(): pauses a stage in play (turning to portrait).
  attach(game, { pause } = {}) { this.game = game; this.pauseGame = pause || null; this.layout(); }

  // ------------------------------------------------------------------ DOM
  build() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const root = this.root = el('div');
    root.id = 'tc';
    const play = this.playGrp = el('div', 'grp');
    // the stick: its base, the knob, then the four direction marks on top (a lit mark shows over the knob)
    this.stickEl = el('div', 'stick');
    this.knobEl = el('div', 'knob');
    this.dirsEl = el('div', 'dirs', '<svg viewBox="0 0 100 100" aria-hidden="true"><path data-d="up" d="M41 17 50 8.5 59 17"/><path data-d="down" d="M41 83 50 91.5 59 83"/><path data-d="left" d="M17 41 8.5 50 17 59"/><path data-d="right" d="M83 41 91.5 50 83 59"/></svg>');
    this.dirEl = {};
    for (const p of this.dirsEl.querySelectorAll('path')) this.dirEl[p.getAttribute('data-d')] = p;
    play.append(this.stickEl, this.knobEl, this.dirsEl);
    this.btnEl = {};
    for (const [a, name] of [['jump', 'JUMP'], ['slash', 'BLADE'], ['shoot', 'PISTOL'], ['dash', 'DASH']]) {
      const ring = a === 'shoot' ? '<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="47"/></svg>' : '';
      this.btnEl[a] = el('div', `b ${a}`, `${ring}${svg(ICON[a])}<b>${name}</b>`);
      play.appendChild(this.btnEl[a]);
    }
    this.ringEl = this.btnEl.shoot.querySelector('.ring');
    this.pauseEl = el('div', 'b pause');
    root.append(play, this.pauseEl);
    document.body.appendChild(root);
  }

  safeArea() {
    if (!this.probe) {
      this.probe = el('div');
      this.probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
      document.body.appendChild(this.probe);
    }
    const s = getComputedStyle(this.probe);
    return { t: parseFloat(s.paddingTop) || 0, r: parseFloat(s.paddingRight) || 0, b: parseFloat(s.paddingBottom) || 0, l: parseFloat(s.paddingLeft) || 0 };
  }

  // Sizes follow the screen's short side (390 CSS px = a typical phone held sideways). Every thumb button stays at least
  // 64 px across. Controls hug the screen corners, so they sit over the letterbox bands wherever there is room.
  layout() {
    const W = window.innerWidth, H = window.innerHeight, sa = this.safeArea();
    const u = clamp(Math.min(W, H) / 390, 0.85, 1.4), pad = Math.round(14 * u);
    const L = { W, H, u, btns: [] };
    const sr = Math.max(50, Math.round(58 * u));
    L.stick = { x: sa.l + pad + sr, y: H - sa.b - pad - sr, r: sr, kr: Math.round(sr * 0.44) };
    const rj = Math.max(38, Math.round(44 * u)), rb = Math.max(34, Math.round(38 * u)), rs = Math.max(32, Math.round(34 * u)), gap = Math.round(10 * u);
    const jx = W - sa.r - pad - rj, jy = H - sa.b - pad - rj;
    const put = (a, deg, dist, r) => L.btns.push({ a, r, x: jx + Math.cos(deg * Math.PI / 180) * dist, y: jy - Math.sin(deg * Math.PI / 180) * dist, el: this.btnEl[a] });
    put('jump', 0, 0, rj);
    put('slash', 180, rj + rb + gap, rb);
    put('shoot', 134, rj + rs + gap + Math.round(14 * u), rs);
    put('dash', 88, rj + rs + gap, rs);
    // pause: in the right-hand letterbox band when it fits, else in the top band, else just under the lamp counter
    const ps = Math.max(40, Math.round(42 * u)), m = Math.round(10 * u), c = this.canvas.getBoundingClientRect();
    let px = W - sa.r - m - ps, py = sa.t + m;
    if (W - c.right - sa.r < ps + 2 * m) {
      const top = c.top - sa.t;
      if (top >= ps + m) py = sa.t + (top - ps) / 2;
      else { px = Math.min(px, c.right - m - ps); py = c.top + c.height * (78 / VIEW_H); }
    }
    L.pause = { x: px, y: py, w: ps, h: ps };
    this.L = L;
    this.root.style.setProperty('--u', u.toFixed(3));
    for (const b of L.btns) { const s = b.el.style; s.width = s.height = `${2 * b.r}px`; s.left = `${b.x - b.r}px`; s.top = `${b.y - b.r}px`; }
    const ss = this.stickEl.style, ds = this.dirsEl.style, ks = this.knobEl.style;
    ss.width = ss.height = ds.width = ds.height = `${2 * sr}px`;
    ks.width = ks.height = `${2 * L.stick.kr}px`;
    this.placeStick();
    this.placePause();
  }

  placeStick() {
    const h = this.L.stick, s = this.stick;
    const bx = s ? s.bx : h.x, by = s ? s.by : h.y, nx = s ? s.nx : 0, ny = s ? s.ny : 0;
    const st = this.stickEl.style, dt = this.dirsEl.style, kt = this.knobEl.style;
    st.left = dt.left = `${bx - h.r}px`; st.top = dt.top = `${by - h.r}px`;
    kt.left = `${bx + nx * h.r - h.kr}px`; kt.top = `${by + ny * h.r - h.kr}px`;
    for (const e of [this.stickEl, this.knobEl, this.dirsEl]) e.classList.toggle('live', !!s);
    for (const d of DIRS) this.dirEl[d].classList.toggle('on', !!(s && s.dir[d]));
  }

  pauseRect() {
    const P = this.L.pause, w = this.pauseKind === 'skip' ? Math.round(P.w * 2.3) : P.w;
    return { x: P.x + P.w - w, y: P.y, w, h: P.h };
  }

  placePause() {
    const b = this.pauseEl, k = this.pauseKind, r = this.pauseRect();
    b.classList.toggle('skip', k === 'skip');
    b.classList.toggle('show', !!k);
    b.innerHTML = k === 'skip' ? `<b>SKIP</b>${svg(ICON.skip)}` : k ? svg(ICON[k]) : '';
    const s = b.style;
    s.left = `${r.x}px`; s.top = `${r.y}px`; s.width = `${r.w}px`; s.height = `${r.h}px`;
  }

  // ------------------------------------------------------------------ touches
  onStart(e) {
    if (e.cancelable) e.preventDefault();
    this.input.usingPad = false;
    this.setActive(true);
    if (this.touches.size) {         // a touch the browser never ended (a system gesture took it) must not stay held
      const live = new Set(Array.from(e.touches, (t) => t.identifier));
      for (const id of [...this.touches.keys()]) if (!live.has(id)) this.release(id);
    }
    for (const t of e.changedTouches) this.begin(t);
    this.flush();
  }

  onMove(e) {
    if (e.cancelable) e.preventDefault();
    for (const t of e.changedTouches) this.move(t);
    this.flush();
  }

  onEnd(e) {
    if (e.cancelable) e.preventDefault();
    for (const t of e.changedTouches) this.release(t.identifier);
    this.flush();
    if (e.type === 'touchend') this.gesture();
  }

  begin(t) {
    const x = t.clientX, y = t.clientY, g = this.game;
    const c = { kind: 'none', a: null };
    if (this.portrait) c.kind = 'cover';
    else if (!g) c.kind = 'none';
    else if (this.pauseKind && this.inRect(this.pauseRect(), x, y, 10)) { c.kind = 'pause'; this.input.tap(this.pauseKind === 'skip' ? 'back' : 'pause'); }
    else if (g.mode === 'play') {
      if (x < this.L.W * STICK_ZONE) { if (!this.stick) { c.kind = 'stick'; this.stickStart(t.identifier, x, y); } }
      else { const b = this.buttonAt(x, y, 1.4); if (b) { c.kind = 'btn'; c.a = b.a; this.input.tap(b.a); } }
    } else { c.kind = 'menu'; this.menuTap(x, y); }
    this.touches.set(t.identifier, c);
  }

  move(t) {
    const c = this.touches.get(t.identifier);
    if (!c) return;
    if (c.kind === 'stick') this.stickMove(t.clientX, t.clientY);
    else if (c.kind === 'btn') {       // a thumb rolling onto another button presses that one instead
      const b = this.buttonAt(t.clientX, t.clientY, 0.95);
      if (b && b.a !== c.a) { c.a = b.a; this.input.tap(b.a); }
    }
  }

  release(id) {
    const c = this.touches.get(id);
    if (!c) return;
    this.touches.delete(id);
    if (c.kind === 'stick' && this.stick && this.stick.id === id) this.stick = null;
  }

  releaseAll() {
    this.touches.clear();
    this.stick = null;
    if (this.L) this.flush();
  }

  // held actions -> input, and the pressed look of every control
  flush() {
    const held = {};
    let pause = false;
    for (const c of this.touches.values()) { if (c.kind === 'btn') held[c.a] = true; else if (c.kind === 'pause') pause = true; }
    if (this.stick) for (const d of DIRS) if (this.stick.dir[d]) held[d] = true;
    this.input.touchHeld = held;
    for (const b of this.L.btns) b.el.classList.toggle('on', !!held[b.a]);
    this.pauseEl.classList.toggle('on', pause);
    this.placeStick();
  }

  buttonAt(x, y, reach) {
    let best = null, bd = Infinity;
    for (const b of this.L.btns) { const d = Math.hypot(x - b.x, y - b.y) / b.r; if (d <= reach && d < bd) { bd = d; best = b; } }
    return best;
  }

  inRect(r, x, y, m = 0) { return x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.h + m; }

  // A thumb that lands on or near the stick works it from its home spot (so a touch right of centre moves right at
  // once); one that lands farther off brings the stick to it. A thumb that runs past the rim drags the stick along,
  // so turning back never needs a long slide.
  stickStart(id, x, y) {
    const h = this.L.stick;
    this.stick = { id, bx: h.x, by: h.y, nx: 0, ny: 0, dir: {} };
    if (Math.hypot(x - h.x, y - h.y) > h.r * 1.5) { this.stick.bx = clamp(x, h.r, this.L.W - h.r); this.stick.by = clamp(y, h.r, this.L.H - h.r); }
    this.stickMove(x, y);
  }

  stickMove(x, y) {
    const s = this.stick, R = this.L.stick.r, far = R * 1.15;
    let dx = x - s.bx, dy = y - s.by, d = Math.hypot(dx, dy);
    if (d > far) { const k = (d - far) / d; s.bx += dx * k; s.by += dy * k; dx = x - s.bx; dy = y - s.by; d = far; }
    const m = Math.min(1, d / R);
    s.nx = d > 0 ? (dx / d) * m : 0; s.ny = d > 0 ? (dy / d) * m : 0;
    // up needs a clear push (a running thumb drifts); down needs a firmer one (down + JUMP on a scaffold drops through it)
    const dir = m < 0.22 ? {} : { left: s.nx < -0.32, right: s.nx > 0.32, up: s.ny < -0.5, down: s.ny > 0.62 };
    for (const k of DIRS) if (dir[k] && !s.dir[k]) this.input.tap(k);
    s.dir = dir;
  }

  // A tap on a menu screen (any mode but play): confirm, or the item under the finger.
  menuTap(x, y) {
    const g = this.game, inp = this.input, r = this.canvas.getBoundingClientRect();
    const gx = ((x - r.left) / r.width) * VIEW_W, gy = ((y - r.top) / r.height) * VIEW_H;
    if (g.mode === 'title') {
      const i = this.titleItemAt(g.titleItems.length, gx, gy);
      if (i >= 0) { g.menu = i; inp.tap('confirm'); }                    // the Mode row flips on confirm
      else if (g.titleItems[g.menu] !== 'Mode') inp.tap('confirm');      // a tap anywhere else starts, but never flips the mode
    } else if (g.mode === 'pause') {
      const i = this.pauseItemAt(gx, gy);
      if (i === 1 || i === 2) { g.menu = i; inp.tap(gx < PAUSE.x + PAUSE.w / 2 ? 'left' : 'right'); }   // Music / Sound: down / up
      else if (i >= 0) { g.menu = i; inp.tap('confirm'); }
      else if (!this.inRect(PAUSE, gx, gy)) inp.tap('pause');           // outside the menu panel: back to the game
    } else inp.tap('confirm');
  }

  titleItemAt(n, gx, gy) {
    if (Math.abs(gx - TITLE.x) > TITLE.halfW) return -1;
    const y0 = 352 - (n - 2) * 28, rel = gy - (y0 - 36);
    if (rel < 0) return -1;
    const i = Math.floor(rel / TITLE.gap);
    if (i < n) return i;
    return gy <= y0 + (n - 1) * TITLE.gap + 34 ? n - 1 : -1;            // the last row's line of small print
  }

  pauseItemAt(gx, gy) {
    if (gx < PAUSE.x + 10 || gx > PAUSE.x + PAUSE.w - 10) return -1;
    const i = Math.floor((gy - (PAUSE.item0 - 34)) / PAUSE.gap);
    return i >= 0 && i < PAUSE.items ? i : -1;
  }

  // ------------------------------------------------------------------ user gestures
  // Runs inside touchend, the event browsers accept as a user gesture.
  gesture() {
    if (this.game) {                 // main.js attaches the game after the sound list has loaded: unlock only then
      const a = this.audio;
      a.unlock();
      if (a.ctx && a.ctx.state !== 'running' && a.ctx.state !== 'closed') a.ctx.resume().catch(() => {});
      this.kickMedia();
    }
    if (!this.fsAsked || this.portrait) { this.fsAsked = true; this.fullscreen(); }
  }

  // iOS lets an <audio> element start only inside a touch handler: a track a game update tried to start (a new
  // stage's music, the loop's second copy) waits here for the next touch.
  kickMedia() {
    const a = this.audio, go = (e) => { if (e && e.paused && !e.ended && e.src) e.play().catch(() => {}); };
    if (a.music && a.music.els) go(a.music.els[a.music.cur]);
    for (const n of Object.keys(a.ambs || {})) { const m = a.ambs[n]; if (m.target > 0 && m.els) go(m.els[m.cur]); }
  }

  // Full screen hides the browser bars on Android and iPad; there the game also turns itself sideways.
  fullscreen() {
    const d = document, root = d.documentElement;
    const lock = () => { try { const o = window.screen && screen.orientation; if (o && o.lock) o.lock('landscape').catch(() => {}); } catch (e) { /* unsupported */ } };
    if (d.fullscreenElement || d.webkitFullscreenElement) { lock(); return; }
    const req = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!req) return;
    try {
      const r = req.call(root, { navigationUI: 'hide' });
      if (r && r.then) r.then(lock, () => {}); else lock();
    } catch (e) { /* not allowed here */ }
  }

  setActive(on) {
    if (on === this.active) return;
    this.active = on;
    this.input.touchActive = on;
    if (!on) this.releaseAll();
  }

  // ------------------------------------------------------------------ every frame
  sync() {
    const g = this.game;
    const portrait = !!this.portraitMq.matches && !!this.coarseMq.matches;    // the same test as index.html's cover
    if (portrait !== this.portrait) {
      this.portrait = portrait;
      if (portrait) { this.releaseAll(); if (this.pauseGame) this.pauseGame(); }
    }
    if (this.active && this.input.usingPad) this.setActive(false);       // a controller took over
    const on = this.active && !portrait && !!g;
    this.root.classList.toggle('on', on);
    if (!on) return;
    const mode = g.mode;
    this.playGrp.classList.toggle('show', mode === 'play');
    const pk = mode === 'play' ? 'pause' : mode === 'pause' ? 'resume' : mode === 'story' ? 'skip' : '';
    if (pk !== this.pauseKind) { this.pauseKind = pk; this.placePause(); }
    // the pistol: a ring that fills while a Daybreak shot charges, dim when there is no ember to fire
    const p = mode === 'play' && g.world ? g.world.player : null;
    let k = 0, ready = false;
    if (p && p.relics && p.relics.horn && p.chargeT > 0.1) { k = Math.min(1, p.chargeT / SHOT.chargeTime); ready = !!p.chargeReady; }
    const kk = Math.round(k * 60);
    if (kk !== this.shown.k || ready !== this.shown.ready) {
      this.shown.k = kk; this.shown.ready = ready;
      this.ringEl.style.strokeDasharray = `${(k * RING_LEN).toFixed(1)} ${RING_LEN}`;
      this.ringEl.classList.toggle('go', k > 0);
      this.ringEl.classList.toggle('ready', ready);
    }
    this.btnEl.shoot.classList.toggle('empty', !!p && p.embers < SHOT.cost);
  }
}
