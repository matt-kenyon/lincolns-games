// Emberwick entry point: canvas sizing, asset loading, fixed-step loop.
import { VIEW_W, VIEW_H, STEP } from './game/config.js';
import { Input } from './engine/input.js';
import { TouchControls, touchCapable } from './engine/touch.js';
import { Assets } from './engine/assets.js';
import { AudioMan } from './engine/audio.js';
import { initGfx } from './engine/gfx.js';
import { ATLASES, IMAGES } from './game/themes.js';
import { Game } from './game/game.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
let pixelScale = 1;
let touch = null;          // on-screen controls, phones and tablets only (src/engine/touch.js)

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const css = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * css)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * css)}px`;
  const maxScale = parseFloat(params.get('res') || '2');
  pixelScale = Math.max(0.5, Math.min(maxScale, css * dpr));
  canvas.width = Math.round(VIEW_W * pixelScale);
  canvas.height = Math.round(VIEW_H * pixelScale);
  if (touch) touch.layout();
}
window.addEventListener('resize', resize);
resize();

const input = new Input(window);
const assets = new Assets('assets/');
if (params.has('fresh')) assets.bust = `?v=${Date.now()}`;
const audio = new AudioMan('assets/audio/');
if (params.has('mute')) audio.muted = true;
if (touchCapable()) {
  touch = new TouchControls({ input, canvas, audio });
  // some phones report their new size a moment after turning: measure again
  window.addEventListener('orientationchange', () => { setTimeout(resize, 150); setTimeout(resize, 600); });
}

const bar = document.getElementById('bootbar'), boot = document.getElementById('boot'), bootmsg = document.getElementById('bootmsg');
assets.onProgress = (d, t) => { bar.style.width = `${Math.round((d / t) * 100)}%`; };

async function start() {
  await assets.loadAll({ atlases: ATLASES, images: IMAGES });
  // local font files first; the same fonts from Google Fonts where the local files are not served
  try { await Promise.all(['28px EmberDisplay', '22px EmberText', 'italic 22px EmberText', '28px Cinzel', '22px "IM Fell English"', 'italic 22px "IM Fell English"'].map((f) => document.fonts.load(f))); } catch (e) { /* fonts optional */ }
  initGfx(assets);
  audio.setManifest(assets.audioManifest);
  const game = new Game({ input, audio, assets, params });
  // Hooks for tests and tinkering (see tools/shot.mjs).
  //   __ew.manual = true   stops the real-time simulation; then __ew.advance(seconds) steps it deterministically
  //   __ew.play([[t0, t1, 'right,jump'], ...])   scripted input, times in seconds from now
  //   __ew.state()         a JSON-able summary of the current stage
  const ew = window.__ew = { game, input, audio, assets, manual: false };
  ew.advance = (seconds) => { const n = Math.round(seconds / STEP); for (let i = 0; i < n; i++) { input.update(STEP); game.update(STEP); } return game.world ? game.world.time : 0; };
  //   __ew.capture = true  stops the frame loop from drawing too; then __ew.render(dt) draws one frame on demand (tools/capture.mjs)
  ew.capture = false;
  ew.render = (dt) => { ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; game.draw(ctx, dt); };
  ew.play = (timeline) => { const t0 = input.time; input.script = (t) => { const r = {}; const tt = t - t0; for (const s of timeline) if (tt >= s[0] && tt < s[1]) for (const a of s[2].split(',')) r[a.trim()] = true; return r; }; };
  ew.warp = (x, y) => { const w = game.world, pl = w.player; pl.x = x; pl.y = y; pl.vx = pl.vy = 0; pl.safe = { x, y }; w.cam.snap(pl); };
  ew.warpTile = (tx, ty) => ew.warp(tx * 48 + 24, (ty + 1) * 48);
  ew.state = () => {
    const w = game.world;
    if (!w) return { mode: game.mode };
    const pl = w.player, r = (v) => Math.round(v);
    return { mode: game.mode, time: +w.time.toFixed(2), player: { x: r(pl.x), y: r(pl.y), tile: [Math.floor(pl.x / 48), Math.floor((pl.y - 1) / 48)], vx: r(pl.vx), vy: r(pl.vy), hp: pl.hp, maxHp: pl.maxHp, embers: pl.embers, kindle: r(pl.kindle), onGround: pl.onGround, dead: pl.dead, anim: pl.anim.name, atk: pl.atk ? pl.atk.type : null, facing: pl.facing },
      enemies: w.enemies.map((e) => ({ type: e.constructor.typeName || e.constructor.name, x: r(e.x), y: r(e.y), hp: e.hp, state: e.state, stun: +e.stun.toFixed(2), tele: e.telegraphing })),
      projectiles: w.projectiles.map((q) => ({ type: q.constructor.name, x: r(q.x), y: r(q.y), friendly: q.friendly })),
      boss: w.boss ? { hp: w.boss.hp, maxHp: w.boss.maxHp, state: w.boss.state } : null,
      stats: w.stats, lamps: w.lamps.map((l) => l.lit), relics: game.run.relics, missing: assets.missing };
  };
  boot.style.display = 'none';
  canvas.focus();

  // F toggles fullscreen; losing focus pauses the game
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyF' || e.repeat) return;
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
    } catch (err) { /* not allowed here */ }
  });
  const pauseGame = () => { if (game.mode === 'play' && game.world && !game.world.done && !ew.manual) { game.mode = 'pause'; game.menu = 0; } };
  window.addEventListener('blur', pauseGame);
  if (touch) touch.attach(game, { pause: pauseGame });   // turning a phone to portrait pauses too

  const unlock = () => { audio.unlock(); };
  window.addEventListener('keydown', unlock, { once: false });
  // a touch's pointerdown is no user gesture to the browser, so on touch screens touch.js unlocks on the touchend
  window.addEventListener('pointerdown', (e) => { if (!touch || e.pointerType === 'mouse') audio.unlock(); canvas.focus(); });
  window.addEventListener('gamepadconnected', unlock);
  // A controller that drops out mid-run (flat battery, Bluetooth) pauses the game like a console does.
  window.addEventListener('gamepaddisconnected', () => {
    if (!input.usingPad) return;
    pauseGame();
    const pads = navigator.getGamepads ? [...navigator.getGamepads()] : [];
    if (!pads.some((p) => p && p.connected)) input.usingPad = false;   // hints and the Controls panel go back to keys
  });

  let last = performance.now(), acc = 0;
  function frame(now) {
    if (ew.capture) { last = now; requestAnimationFrame(frame); return; }
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;                     // tab was hidden: do not fast-forward
    acc += dt;
    let steps = 0;
    if (ew.manual) acc = 0;
    while (acc >= STEP && steps < 12) {
      input.update(STEP);
      game.update(STEP);
      acc -= STEP; steps++;
    }
    if (steps === 12) acc = 0;
    audio.update(dt);
    ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    game.draw(ctx, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
start().catch((e) => { console.error(e); bootmsg.textContent = 'Could not start: ' + e.message; });
