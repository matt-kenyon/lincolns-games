/* Lincoln's Arcade: the motion and interaction layer for the homepage.
   Plain modern JS, no libraries, loaded with defer. Every element is optional:
   each feature checks for its markup and quietly does nothing without it. */
(() => {
  'use strict';

  const doc = document;
  const root = doc.documentElement;
  const curtains = Array.from(doc.querySelectorAll('.curtain-left, .curtain-right'));
  // If the page already painted as no-js (curtains open), shut them without animating,
  // so the opening below reads as the show starting rather than a stutter.
  if (root.classList.contains('no-js')) {
    curtains.forEach((c) => { c.style.transition = 'none'; });
    root.classList.remove('no-js');
    root.classList.add('js');
    if (curtains.length) {
      void curtains[0].offsetWidth;
      requestAnimationFrame(() => curtains.forEach((c) => { c.style.transition = ''; }));
    }
  } else {
    root.classList.add('js');
  }

  /* ------------------------------------------------------------------ basics */

  const IDLE_LEVEL = 0.35;
  const SOUND_KEY = 'lincolns-arcade:sound';
  const POPCORN = ['#fff6dd', '#fff6dd', '#ffd76a'];
  const CONFETTI = ['#e9b949', '#c8102e', '#2ec4b6', '#e0368c'];
  const TAU = Math.PI * 2;
  const noop = () => {};

  const $ = (sel, ctx) => { try { return (ctx || doc).querySelector(sel); } catch (_) { return null; } };
  const $$ = (sel, ctx) => { try { return Array.from((ctx || doc).querySelectorAll(sel)); } catch (_) { return []; } };
  const byId = (id) => doc.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const safe = (label, fn) => {
    try { return fn(); } catch (err) { console.warn('[arcade] ' + label + ':', err); }
    return undefined;
  };
  const media = (q) => {
    try { return window.matchMedia(q); } catch (_) { return { matches: false, addEventListener: noop }; }
  };
  const reducedMQ = media('(prefers-reduced-motion: reduce)');
  let reduced = !!reducedMQ.matches;
  const canHover = !!media('(hover: hover)').matches;

  const store = {
    get(k) { try { return window.localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); } catch (_) { /* private mode */ } },
  };

  const isTextField = (el) => !!el && el.nodeType === 1 &&
    (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

  function tryPlay(v) {
    let p;
    try { p = v.play(); } catch (err) { return Promise.reject(err); }
    return p && typeof p.then === 'function' ? p : Promise.resolve();
  }
  const pause = (v) => { try { v.pause(); } catch (_) { /* ignore */ } };

  function readGames() {
    const el = byId('games');
    if (!el) return [];
    try {
      const data = JSON.parse(el.textContent || '[]');
      return Array.isArray(data) ? data.filter((g) => g && typeof g === 'object') : [];
    } catch (_) { return []; }
  }
  const games = readGames();
  const gameBySlug = new Map(games.map((g) => [String(g.slug || ''), g]));

  function stripFrames(g) {
    if (!g) return [];
    let s = g.strip;
    if (typeof s === 'string') s = s.split(',');
    if (!Array.isArray(s)) return [];
    return s.map((f) => (typeof f === 'string' ? f.trim() : (f && (f.src || f.url)) || '')).filter(Boolean);
  }

  /* ------------------------------------------------------------------- toast */

  let toastTimer = 0;
  function toastEl() {
    let t = byId('toast');
    if (!t && doc.body) {
      t = doc.createElement('div');
      t.id = 'toast';
      t.className = 'fx-toast-fallback';
      t.setAttribute('role', 'status');
      t.setAttribute('aria-live', 'polite');
      doc.body.appendChild(t);
    }
    return t;
  }
  function toast(msg, ms) {
    const t = toastEl();
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('is-on');
    void t.offsetWidth; // restart the pop animation
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-on'), ms || 2500);
  }

  /* --------------------------------------------------------- 1. the curtains */

  const cord = byId('cord');
  let curtainTimer = 0;
  let curtainMove = 0;
  let tugTimer = 0;

  function curtainOpen() {
    clearTimeout(curtainTimer);
    curtainMove++;
    if (!root.classList.replace('intermission', 'show-open')) root.classList.add('show-open');
  }

  function tugCord(distance) {
    if (!cord || reduced) return;
    cord.style.setProperty('--tug-from', distance + 'px');
    if (cord.classList.contains('fx-tug')) {
      const tug = cord.getAnimations?.({ subtree: true }).find((a) => a.animationName === 'fx-tug');
      if (tug) tug.currentTime = 0;
    } else cord.classList.add('fx-tug');
    clearTimeout(tugTimer);
    tugTimer = setTimeout(() => cord.classList.remove('fx-tug'), 700);
  }

  function intermission(distance = 0) {
    tugCord(distance);
    // The class names the destination, including while the curtains are moving.
    if (!root.classList.replace('show-open', 'intermission')) return curtainOpen();

    // Reversing a CSS transition shortens it. Hold only after both panels stop.
    // Reduced motion has no transitions, and a later pull invalidates this wait.
    const move = ++curtainMove;
    const slides = curtains.flatMap((el) => el.getAnimations?.() || [])
      .filter((a) => a.transitionProperty === 'transform');
    Promise.allSettled(slides.map((a) => a.finished)).then(() => {
      if (move === curtainMove) curtainTimer = setTimeout(curtainOpen, 600);
    });
  }

  function initCurtain() {
    if (reduced) curtainOpen();
    else curtainTimer = setTimeout(curtainOpen, 350);
    if (!cord) return;

    let drag = null;
    cord.addEventListener('pointerdown', (e) => {
      if (drag || !e.isPrimary || e.button !== 0) return;
      cord.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tap: true };
      cord.classList.add('is-dragging');
      cord.style.setProperty('--pull', '0px');
    });
    cord.addEventListener('pointermove', (e) => {
      if (e.pointerId !== drag?.id) return;
      const dy = e.clientY - drag.y;
      if (Math.hypot(e.clientX - drag.x, dy) >= 8) drag.tap = false;
      cord.style.setProperty('--pull', clamp(dy, 0, 40) + 'px');
    });
    function release(e) {
      if (e.pointerId !== drag?.id) return;
      const dy = e.clientY - drag.y;
      const tap = drag.tap && Math.hypot(e.clientX - drag.x, dy) < 8;
      drag = null;
      cord.classList.remove('is-dragging');
      cord.style.setProperty('--pull', '0px');
      if (e.type === 'pointerup' && (tap || dy >= 10)) intermission(clamp(dy, 0, 40));
    }
    cord.addEventListener('pointerup', release);
    cord.addEventListener('pointercancel', release);
    cord.addEventListener('lostpointercapture', release);
    cord.addEventListener('click', (e) => {
      e.preventDefault();
      // Pointer releases were handled above. Native keyboard and assistive clicks have no count.
      if (e.detail === 0 || !window.PointerEvent) intermission();
    });
  }

  /* --------------------------------------------------------- 2. the big reel */

  const allVideos = $$('video.reel-video, video.lc-clip');
  const reelDots = $$('#reel-dots [data-index]');
  const reel = {
    vids: allVideos.filter((v) => v.classList.contains('reel-video')),
    live: null, pending: null, i: -1, token: 0,
    visible: true, running: false, prefetched: -1, hideTimer: 0,
  };
  // A pausable countdown that moves the reel on.
  const cd = { t: 0, left: 0, at: 0, fn: null };
  function cdStop() { clearTimeout(cd.t); cd.t = 0; cd.fn = null; }
  function cdResume() {
    if (cd.t || !cd.fn) return;
    cd.at = performance.now();
    cd.t = setTimeout(() => { cd.t = 0; const f = cd.fn; cd.fn = null; if (f) f(); }, cd.left);
  }
  function cdPause() {
    if (!cd.t) return;
    clearTimeout(cd.t);
    cd.t = 0;
    cd.left = Math.max(0, cd.left - (performance.now() - cd.at));
  }
  function cdStart(ms, fn) { cdStop(); cd.fn = fn; cd.left = ms; if (reel.running) cdResume(); }

  function setReelTitle(text, animate) {
    const el = byId('reel-title');
    if (!el) return;
    text = String(text || '');
    if (!animate) { el.textContent = text; return; }
    // Changeable marquee letters: each one tumbles onto the rail in turn.
    const sr = doc.createElement('span');
    sr.className = 'fx-sr';
    sr.textContent = text;
    const vis = doc.createElement('span');
    vis.className = 'fx-flip';
    vis.setAttribute('aria-hidden', 'true');
    let n = 0;
    text.split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) { vis.appendChild(doc.createTextNode(' ')); return; }
      const w = doc.createElement('span');
      w.className = 'fx-word';
      for (const ch of part.toUpperCase()) { // letterboard letters are all capitals
        const c = doc.createElement('span');
        c.className = 'fx-ch';
        c.textContent = ch;
        c.style.setProperty('--i', String(n++));
        c.style.setProperty('--tilt', rand(-5, 5).toFixed(1) + 'deg');
        w.appendChild(c);
      }
      vis.appendChild(w);
    });
    el.textContent = '';
    el.appendChild(sr);
    el.appendChild(vis);
  }

  function reelLoad(v, url) {
    if (!v || !url || v.getAttribute('src') === url) return;
    v.preload = 'auto';
    v.src = url;
  }

  function reelPlay(v, token) {
    tryPlay(v).then(() => {
      if (token !== reel.token || !reel.running) return;
      if (reel.pending === v) reelGoLive(v);
      else if (audio.routed === v) wake(); // resumed after scrolling back
    }, (err) => {
      if (err && err.name === 'AbortError') return; // paused or swapped mid-load
      if (token === reel.token && reel.pending === v) { reel.pending = null; reelHideVideos(); }
    });
  }

  function reelGoLive(v) {
    const old = reel.live;
    reel.pending = null;
    reel.live = v;
    clearTimeout(reel.hideTimer);
    v.classList.add('is-live');
    reel.vids.forEach((o) => { if (o !== v) o.classList.remove('is-live'); });
    if (old && old !== v) {
      setTimeout(() => { if (reel.live !== old && reel.pending !== old) pause(old); }, 900);
    }
    applySound();
  }

  function reelHideVideos(except) {
    reel.vids.forEach((v) => { if (v !== except) v.classList.remove('is-live'); });
    const was = reel.live;
    reel.live = null;
    if (was) setTimeout(() => { if (reel.live !== was && reel.pending !== was) pause(was); }, 900);
    applySound();
  }

  function reelPrefetch(j) {
    const n = games.length;
    if (reduced || !n) return;
    j = ((j % n) + n) % n;
    if (reel.prefetched === j) return;
    reel.prefetched = j;
    const g = games[j];
    if (!g || !g.clip) return;
    const idle = reel.vids.find((v) => v !== reel.live && v !== reel.pending);
    if (idle) reelLoad(idle, g.clip);
  }

  const reelNext = () => reelShow(reel.i + 1);

  function reelShow(index, opts) {
    opts = opts || {};
    const n = games.length;
    if (!n) return;
    const i = ((index % n) + n) % n;
    const g = games[i];
    reel.i = i;
    reel.prefetched = -1;
    const token = ++reel.token;

    setReelTitle(g.title, opts.flip !== false && !reduced);
    const play = byId('reel-play');
    if (play) {
      if (g.href) play.setAttribute('href', g.href);
      play.setAttribute('aria-label', 'Play ' + (g.title || 'this game'));
    }
    reelDots.forEach((d) => {
      if (Number(d.dataset.index) === i) d.setAttribute('aria-current', 'true');
      else d.removeAttribute('aria-current');
    });
    if (g.accent) root.style.setProperty('--reel-accent', g.accent);
    const poster = byId('reel-poster');
    if (poster && g.poster) {
      if (poster.getAttribute('src') !== g.poster) {
        poster.removeAttribute('srcset');
        poster.src = g.poster;
      }
      poster.alt = g.alt || g.title || '';
    }

    cdStop();
    clearTimeout(reel.hideTimer);
    reel.pending = null;

    if (reduced || !g.clip || !reel.vids.length) {
      // Poster only: fade any clip away to reveal this game's poster.
      reelHideVideos();
      if (!reduced) {
        cdStart(6000, reelNext);
        setTimeout(() => { if (token === reel.token) reelPrefetch(i + 1); }, 3500);
      }
      return;
    }

    const nxt = reel.vids.find((v) => v !== reel.live) || reel.vids[0];
    reelLoad(nxt, g.clip);
    try { if (nxt.readyState > 0 && nxt.currentTime > 0) nxt.currentTime = 0; } catch (_) { /* ignore */ }
    nxt.muted = true; // the sound follows once it is live
    reel.pending = nxt;
    if (reel.running) reelPlay(nxt, token);
    cdStart(8500, reelNext); // safety net; the clip's own "ended" normally moves us on
    // A slow clip: show the new poster while it loads.
    reel.hideTimer = setTimeout(() => {
      if (token === reel.token && reel.pending === nxt && reel.live) reelHideVideos(nxt);
    }, 1200);
  }

  function reelSetRunning() {
    const run = !reduced && !doc.hidden && reel.visible && games.length > 0;
    const dust = $('.fx-dust');
    if (dust) dust.classList.toggle('is-paused', !run);
    if (run === reel.running) return;
    reel.running = run;
    if (run) {
      cdResume();
      const v = reel.pending || reel.live;
      if (v) reelPlay(v, reel.token);
    } else {
      cdPause();
      reel.vids.forEach(pause);
    }
  }

  function initReel() {
    if (!games.length) return;

    const dotsBox = byId('reel-dots');
    if (dotsBox && !reelDots.length) {
      games.forEach((g, i) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'fx-dot';
        b.dataset.index = String(i);
        b.setAttribute('aria-label', 'Show ' + (g.title || 'game ' + (i + 1)));
        dotsBox.appendChild(b);
        reelDots.push(b);
      });
    }
    if (dotsBox) {
      dotsBox.addEventListener('click', (e) => {
        const b = e.target && e.target.closest ? e.target.closest('[data-index]') : null;
        if (!b) return;
        const i = Number(b.dataset.index);
        if (Number.isFinite(i)) reelShow(i, { user: true });
      });
    }

    reel.vids.forEach((v) => {
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.addEventListener('ended', () => { if (v === reel.live && reel.running) reelNext(); });
      v.addEventListener('timeupdate', () => {
        if (v === reel.live && v.duration && v.duration - v.currentTime < 2.5) reelPrefetch(reel.i + 1);
      });
      v.addEventListener('error', () => {
        if (v === reel.pending || v === reel.live) { reel.pending = null; reelHideVideos(); }
      });
    });

    doc.addEventListener('visibilitychange', reelSetRunning);
    const screen = byId('screen');
    if (screen && 'IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        const e = entries[entries.length - 1];
        reel.visible = e.isIntersecting && e.intersectionRatio >= 0.1;
        reelSetRunning();
      }, { threshold: [0, 0.1, 0.25] }).observe(screen);
    }
    reelSetRunning();
    reelShow(0, { flip: false });
    // The first title tumbles in as the curtains part.
    if (!reduced) setTimeout(() => { if (reel.i === 0 && games[0]) setReelTitle(games[0].title, true); }, 650);
  }

  /* ------------------------------------------------------------- 4. sound */

  const audio = { ac: null, analyser: null, buf: null, bytes: null, nodes: new WeakMap(), routed: null, armed: false };
  let soundOn = false;
  let hoverClip = null; // the lobby clip that gets the sound while it is previewed

  function soundSource() {
    if (!soundOn) return null;
    return hoverClip || reel.live;
  }

  function unmute(v) {
    v.muted = false;
    // Some browsers pause a clip that is unmuted without a gesture: fall back to a muted clip.
    setTimeout(() => {
      if (v.muted || !v.paused) return;
      const wanted = (v === reel.live && reel.running) || v === hoverClip;
      if (!wanted) return;
      v.muted = true;
      tryPlay(v).catch(noop);
    }, 80);
  }

  function routeAudio(src) {
    const a = audio;
    if (!a.ac || !a.analyser || a.routed === src) return;
    if (a.routed) {
      const old = a.nodes.get(a.routed);
      if (old) { try { old.disconnect(); } catch (_) { /* ignore */ } }
    }
    a.routed = null;
    if (!src) return;
    let node = a.nodes.get(src);
    if (!node) {
      try { node = a.ac.createMediaElementSource(src); a.nodes.set(src, node); } catch (_) { return; }
    }
    try { node.connect(a.analyser); a.routed = src; } catch (_) { /* ignore */ }
  }

  function applySound() {
    const src = soundSource();
    allVideos.forEach((v) => {
      if (v === src) { if (v.muted) unmute(v); } else if (!v.muted) v.muted = true;
    });
    routeAudio(src);
    if (src) wake();
    else resetLevel();
  }

  // Must run inside a user gesture (the click on #sound, or a controller press).
  function ensureAudio() {
    const a = audio;
    if (!a.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { a.ac = new AC(); } catch (_) { return null; }
      a.analyser = a.ac.createAnalyser();
      a.ac.addEventListener('statechange', wake);
      a.analyser.fftSize = 2048;
      a.analyser.smoothingTimeConstant = 0;
      a.analyser.connect(a.ac.destination);
      if (typeof a.analyser.getFloatTimeDomainData === 'function') a.buf = new Float32Array(a.analyser.fftSize);
      else a.bytes = new Uint8Array(a.analyser.fftSize);
    }
    if (a.ac.state === 'suspended') {
      try { const p = a.ac.resume(); if (p && p.catch) p.catch(noop); } catch (_) { /* ignore */ }
    }
    return a.ac;
  }

  function waitRunning(ac, ms) {
    if (!ac || ac.state === 'running') return Promise.resolve(!!ac);
    return new Promise((resolve) => {
      const done = () => resolve(ac.state === 'running');
      const t = setTimeout(done, ms);
      try { ac.resume().then(() => { clearTimeout(t); done(); }, () => { clearTimeout(t); done(); }); } catch (_) { clearTimeout(t); done(); }
    });
  }

  function setButtonLabel(btn, text) {
    const label = $('[data-label], .sound-label', btn);
    if (label) { label.textContent = text; return; }
    if (!btn.children.length) { btn.textContent = text; return; }
    const walker = doc.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (/sound/i.test(n.nodeValue)) { n.nodeValue = n.nodeValue.replace(/sound(\s*(on|off))?/i, text); return; }
    }
  }
  function setSoundUI(on) {
    const b = byId('sound');
    if (!b) return;
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    setButtonLabel(b, on ? 'SOUND ON' : 'SOUND OFF');
  }

  function setSound(on, via) {
    if (!on) {
      soundOn = false;
      audio.armed = false;
      setSoundUI(false);
      store.set(SOUND_KEY, '0');
      applySound();
      return;
    }
    const ua = navigator.userActivation;
    if (via === 'pad' && ua && !ua.isActive && !ua.hasBeenActive) {
      // Nobody has clicked or tapped the page yet, and this browser does not count a
      // controller press as a gesture: audio cannot start, so say how to turn it on.
      toast('PRESS SOUND TO TURN IT ON');
      return;
    }
    const ac = ensureAudio();
    soundOn = true;
    audio.armed = false;
    setSoundUI(true);
    store.set(SOUND_KEY, '1');
    if (via === 'pad' && ac) {
      // A controller press may not count as a gesture: only unmute once the context really runs.
      waitRunning(ac, 350).then((ok) => {
        if (!soundOn) return;
        if (ok) { applySound(); return; }
        setSound(false);
        toast('PRESS SOUND TO TURN IT ON');
      });
      return;
    }
    applySound();
  }

  function initSound() {
    const b = byId('sound');
    if (b) b.addEventListener('click', (e) => { e.preventDefault(); setSound(!soundOn, 'click'); });
    setSoundUI(false);
    if (store.get(SOUND_KEY) !== '1') return;
    // Sound was on last time. Never autoplay it: the button reads SOUND ON, and the
    // first real tap, click or key press on the page turns it on.
    audio.armed = true;
    setSoundUI(true);
    const types = ['pointerdown', 'keydown', 'click', 'touchend'];
    const detach = () => types.forEach((t) => doc.removeEventListener(t, arm, true));
    function arm(e) {
      if (!audio.armed) { detach(); return; }
      const t = e.target;
      if (t && t.closest && t.closest('#sound')) return; // the button decides for itself
      const ua = navigator.userActivation;
      if (ua && !ua.isActive) return;
      detach();
      setSound(true, 'gesture');
    }
    types.forEach((t) => doc.addEventListener(t, arm, { capture: true, passive: true }));
  }

  /* --------------------------------------------- one animation loop for all */

  let rafId = 0;
  let lastT = 0;
  const levelTargets = $$('#theater, #now-showing, footer.credits');
  const lvl = { v: IDLE_LEVEL, written: null, at: -Infinity, boost: 0 };
  const pad = { count: 0, held: new Set(), dir: null, next: 0 };
  const P = []; // particles
  const fx = { cv: null, ctx: null, dpr: 1, w: 0, h: 0, dirty: true };
  const rainbow = { start: 0, until: 0, pts: null, pw: 0, ph: 0 };

  function wake() {
    if (rafId) return;
    lastT = performance.now();
    rafId = requestAnimationFrame(tick);
  }
  function tick(now) {
    rafId = 0;
    const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000));
    lastT = now;
    let busy = !!safe('level', () => stepLevel(now));
    if (pad.count > 0) { safe('pad', () => pollPads(now)); busy = busy || pad.count > 0; }
    if (P.length || now < rainbow.until) { safe('fx', () => stepFx(dt, now)); busy = true; } else if (fx.cv) dropCanvas();
    if (busy && !rafId) rafId = requestAnimationFrame(tick);
  }

  function resetLevel() {
    if (lvl.written !== null) levelTargets.forEach((el) => el.style.removeProperty('--level'));
    lvl.written = null;
    lvl.v = IDLE_LEVEL;
    lvl.boost = 0;
  }

  // Bulb glow follows the real loudness of whatever is playing (VU-like ballistics).
  function stepLevel(now) {
    const a = audio;
    const src = a.routed;
    const live = soundOn && a.analyser && a.ac.state === 'running' && src && !src.paused && !src.muted;
    // With no live sound, a boost (sign hover, ticket, LINCOLN) still glows and fades out.
    if (!live && lvl.boost <= 0) {
      resetLevel();
      return false;
    }
    // Cap both the analyser work and the style updates at about 30 Hz.
    if (now - lvl.at < 33) return true;
    const dt = Math.min(0.1, (now - lvl.at) / 1000);
    lvl.at = now;
    let sum = 0;
    let len = 0;
    if (!live) {
      // no analyser reading
    } else if (a.buf) {
      a.analyser.getFloatTimeDomainData(a.buf);
      len = a.buf.length;
      for (let i = 0; i < len; i++) sum += a.buf[i] * a.buf[i];
    } else if (a.bytes) {
      a.analyser.getByteTimeDomainData(a.bytes);
      len = a.bytes.length;
      for (let i = 0; i < len; i++) { const s = (a.bytes[i] - 128) / 128; sum += s * s; }
    }
    let target = IDLE_LEVEL;
    const rms = len ? Math.sqrt(sum / len) : 0;
    if (rms > 0.0015) {
      // Spread -32..-10 dB over the glow, with a little expansion so the beat shows.
      const db = 20 * Math.log10(rms);
      target = 0.15 + 0.85 * Math.pow(clamp((db + 32) / 22, 0, 1), 1.4);
    }
    if (lvl.boost > 0) {
      target = Math.max(target, lvl.boost);
      lvl.boost = Math.max(0, lvl.boost - dt * 1.1);
    }
    // About 300 ms to 99% on the way up (VU), a touch slower on the way down.
    const tau = target > lvl.v ? 0.065 : 0.13;
    lvl.v += (target - lvl.v) * (1 - Math.exp(-dt / tau));
    // Compare at the same precision we send to CSS.
    const value = Math.round(lvl.v * 1000);
    if (Math.abs(value - (lvl.written ?? IDLE_LEVEL * 1000)) > 10) {
      const css = String(value / 1000);
      levelTargets.forEach((el) => el.style.setProperty('--level', css));
      lvl.written = value;
    }
    return true;
  }

  /* ------------------------------------------------ particles on the #fx layer */

  function fxHost() {
    let host = byId('fx');
    if (!host && doc.body) {
      host = doc.createElement('div');
      host.id = 'fx';
      host.className = 'fx-fallback-layer';
      host.setAttribute('aria-hidden', 'true');
      doc.body.appendChild(host);
    }
    return host;
  }
  function ensureCanvas() {
    if (!fx.cv) {
      const host = fxHost();
      if (!host) return false;
      const cv = doc.createElement('canvas');
      cv.className = 'fx-canvas';
      cv.setAttribute('aria-hidden', 'true');
      host.appendChild(cv);
      fx.cv = cv;
      fx.ctx = cv.getContext('2d');
      fx.dirty = true;
    }
    if (fx.dirty) {
      fx.dirty = false;
      fx.dpr = Math.min(2, window.devicePixelRatio || 1);
      fx.w = fx.cv.clientWidth || window.innerWidth;
      fx.h = fx.cv.clientHeight || window.innerHeight;
      fx.cv.width = Math.round(fx.w * fx.dpr);
      fx.cv.height = Math.round(fx.h * fx.dpr);
      rainbow.pts = null;
    }
    return !!fx.ctx;
  }
  function dropCanvas() {
    if (fx.cv) fx.cv.remove();
    fx.cv = null;
    fx.ctx = null;
  }
  window.addEventListener('resize', () => { fx.dirty = true; }, { passive: true });

  function drawPopcorn(c, s) {
    c.beginPath();
    c.moveTo(s * 0.55, 0); c.arc(0, 0, s * 0.55, 0, TAU);
    c.moveTo(s * 0.87, -s * 0.2); c.arc(s * 0.45, -s * 0.2, s * 0.42, 0, TAU);
    c.moveTo(0, -s * 0.25); c.arc(-s * 0.4, -s * 0.25, s * 0.4, 0, TAU);
    c.moveTo(s * 0.48, -s * 0.55); c.arc(s * 0.1, -s * 0.55, s * 0.38, 0, TAU);
    c.fill();
    c.fillStyle = '#ffd76a';
    c.beginPath();
    c.arc(s * 0.12, s * 0.12, s * 0.2, 0, TAU);
    c.fill();
  }

  function stepFx(dt, now) {
    if (!ensureCanvas()) { P.length = 0; rainbow.until = 0; return; }
    const c = fx.ctx;
    const D = fx.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, fx.cv.width, fx.cv.height);
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.age += dt;
      if (p.age < 0) continue; // waiting to drop in
      if (p.age >= p.life) { P[i] = P[P.length - 1]; P.pop(); continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k + p.g * dt;
      p.x += (p.vx + (p.sway ? Math.sin(p.age * p.swayF + p.phase) * p.sway : 0)) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.flip += p.vf * dt;
      if (p.y > fx.h + 40 && p.vy > 0) { P[i] = P[P.length - 1]; P.pop(); continue; } // fell off screen
      const alpha = Math.min(1, (p.life - p.age) / (p.life * 0.35), p.age / 0.05);
      if (alpha <= 0) continue;
      const cs = Math.cos(p.rot);
      const sn = Math.sin(p.rot);
      c.setTransform(D * cs, D * sn, -D * sn, D * cs, p.x * D, p.y * D);
      c.globalAlpha = alpha;
      c.fillStyle = p.color;
      if (p.kind === 'pop') {
        drawPopcorn(c, p.size);
      } else {
        const f = Math.cos(p.flip);
        const h = p.size * 0.5 * Math.max(0.15, Math.abs(f));
        c.fillRect(-p.size / 2, -h / 2, p.size, h);
      }
    }
    c.globalAlpha = 1;
    if (now < rainbow.until) drawRainbow(c, now);
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  function accentOf(a) {
    if (!a) return null;
    if (a.id === 'reel-play') return games[reel.i] ? games[reel.i].accent : null;
    const g = gameBySlug.get((a.dataset && a.dataset.slug) || (a.closest('[data-slug]') || {}).dataset?.slug || '');
    return g ? g.accent : null;
  }

  function burst(el, accent) {
    if (reduced || !el || !el.getBoundingClientRect) return;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const colors = accent ? CONFETTI.concat([accent]) : CONFETTI;
    for (let i = 0; i < 40; i++) {
      const pop = i < 14;
      const ang = -Math.PI / 2 + rand(-1.2, 1.2);
      const sp = rand(280, 760);
      P.push({
        kind: pop ? 'pop' : 'conf',
        x: x + rand(-r.width * 0.3, r.width * 0.3), y: y + rand(-5, 5),
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, g: 1700, drag: 1.4,
        rot: rand(0, TAU), vr: rand(-14, 14), flip: rand(0, TAU), vf: rand(10, 22),
        sway: 0, swayF: 0, phase: 0,
        size: pop ? rand(6, 10) : rand(8, 12),
        color: pop ? pick(POPCORN) : pick(colors),
        age: 0, life: rand(0.55, 0.75),
      });
    }
    lvl.boost = Math.max(lvl.boost, 0.95);
    wake();
  }

  function confettiFall() {
    if (reduced) return;
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (let i = 0; i < 180; i++) {
      const pop = i % 6 === 0;
      P.push({
        kind: pop ? 'pop' : 'conf',
        x: rand(-20, W + 20), y: rand(-70, -10),
        vx: rand(-40, 40), vy: rand(140, 300), g: 230, drag: 0.7,
        rot: rand(0, TAU), vr: rand(-7, 7), flip: rand(0, TAU), vf: rand(5, 12),
        sway: rand(20, 70), swayF: rand(2, 4.5), phase: rand(0, TAU),
        size: pop ? rand(7, 11) : rand(9, 14),
        color: pop ? pick(POPCORN) : pick(CONFETTI),
        age: -rand(0, 1.2), life: (H + 120) / 260 + rand(0.4, 1.2),
      });
    }
    wake();
  }

  // A ring of rainbow bulbs chasing round the edge of the window.
  function rainbowPoints() {
    if (rainbow.pts && rainbow.pw === fx.w && rainbow.ph === fx.h) return rainbow.pts;
    const pts = [];
    const m = 12;
    const W = fx.w - m * 2;
    const H = fx.h - m * 2;
    const nx = Math.max(2, Math.round(W / 30));
    const ny = Math.max(2, Math.round(H / 30));
    for (let i = 0; i < nx; i++) pts.push([m + (W * i) / nx, m]);
    for (let i = 0; i < ny; i++) pts.push([m + W, m + (H * i) / ny]);
    for (let i = 0; i < nx; i++) pts.push([m + W - (W * i) / nx, m + H]);
    for (let i = 0; i < ny; i++) pts.push([m, m + H - (H * i) / ny]);
    rainbow.pts = pts;
    rainbow.pw = fx.w;
    rainbow.ph = fx.h;
    return pts;
  }
  function drawRainbow(c, now) {
    const t = (now - rainbow.start) / 1000;
    const total = (rainbow.until - rainbow.start) / 1000;
    const env = Math.max(0, Math.min(1, t / 0.25, (total - t) / 0.6));
    if (!env) return;
    const pts = rainbowPoints();
    const D = fx.dpr;
    c.setTransform(D, 0, 0, D, 0, 0);
    const step = Math.floor(t * 14);
    for (let i = 0; i < pts.length; i++) {
      const hue = (((i * 15 - t * 320) % 360) + 360) % 360;
      const lit = (i + step) % 3 === 0;
      const x = pts[i][0];
      const y = pts[i][1];
      c.globalAlpha = env * (lit ? 0.5 : 0.18);
      c.fillStyle = 'hsl(' + hue.toFixed(0) + ',100%,60%)';
      c.beginPath();
      c.arc(x, y, lit ? 11 : 8, 0, TAU);
      c.fill();
      c.globalAlpha = env * (lit ? 1 : 0.5);
      c.fillStyle = 'hsl(' + hue.toFixed(0) + ',100%,' + (lit ? 84 : 66) + '%)';
      c.beginPath();
      c.arc(x, y, lit ? 4.5 : 3.5, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  /* ------------------------------------------------------ 7. ticket bursts */

  let navigating = false;
  const TICKETS = 'a#reel-play, a.lobby-case, a.lc-ticket, a.ticket';
  const ticketOrigin = (a) => (a.classList.contains('lobby-case') ? ($('.lc-ticket', a) || a) : a);

  // The reel can advance during the burst. Remember the game that was selected.
  function launch(a) {
    if (!a || navigating || !a.getAttribute('href')) return;
    const href = a.href;
    if (!reduced) burst(ticketOrigin(a), accentOf(a));
    if (a.target === '_blank') { window.open(href, '_blank', 'noopener'); return; }
    if (reduced) { window.location.assign(href); return; }
    navigating = true;
    setTimeout(() => window.location.assign(href), 380);
  }

  function initTickets() {
    doc.addEventListener('click', (e) => {
      if (e.defaultPrevented) return;
      const t = e.target;
      const a = t && t.closest ? t.closest(TICKETS) : null;
      if (!a) return;
      const href = a.getAttribute('href');
      if (!href || href.charAt(0) === '#') return;
      const modified = e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
      if (navigating && !modified) { e.preventDefault(); return; }
      if (reduced) return;
      if (modified || (a.target && a.target !== '_self')) {
        burst(ticketOrigin(a), accentOf(a));
        return;
      }
      e.preventDefault();
      launch(a);
    });
    doc.addEventListener('auxclick', (e) => {
      if (e.button !== 1 || reduced) return;
      const a = e.target && e.target.closest ? e.target.closest(TICKETS) : null;
      if (a) burst(ticketOrigin(a), accentOf(a));
    });
    window.addEventListener('pageshow', (e) => {
      navigating = false;
      if (!e.persisted) return;
      // Back from a game (page restored from cache): clear old confetti, restart the reel.
      P.length = 0;
      rainbow.until = 0;
      reel.running = false;
      reelSetRunning();
    });
  }

  /* ---------------------------------------------------- 3. lobby previews */

  const lobby = { active: null, hovered: null, touchActive: null, token: 0 };
  const lobbyCases = $$('a.lobby-case');
  const stripState = new WeakMap();
  let inputMode = 'pointer'; // 'pointer' | 'keys' | 'pad'
  let focusedCase = null;

  function startStrip(c) {
    if (stripState.has(c)) return;
    const img = $('img.lc-poster', c);
    const frames = stripFrames(gameBySlug.get(c.dataset.slug || ''));
    if (!img || !frames.length) return;
    frames.forEach((f) => { const im = new Image(); im.decoding = 'async'; im.src = f; });
    const orig = { src: img.getAttribute('src'), srcset: img.getAttribute('srcset') };
    let k = 0;
    img.removeAttribute('srcset');
    img.src = frames[0];
    const timer = setInterval(() => { k = (k + 1) % frames.length; img.src = frames[k]; }, 900);
    stripState.set(c, { timer, orig, img });
  }
  function stopStrip(c) {
    const s = stripState.get(c);
    if (!s) return;
    clearInterval(s.timer);
    if (s.orig.src != null) s.img.setAttribute('src', s.orig.src);
    if (s.orig.srcset != null) s.img.setAttribute('srcset', s.orig.srcset);
    stripState.delete(c);
  }

  function startPreview(c) {
    if (!c || lobby.active === c) return;
    stopPreview(lobby.active);
    lobby.active = c;
    const v = $('video.lc-clip', c);
    const src = v && (v.getAttribute('src') || v.dataset.src);
    if (!v || !src) { startStrip(c); return; }
    if (!v.getAttribute('src')) { v.preload = 'auto'; v.src = v.dataset.src; }
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    const token = ++lobby.token;
    hoverClip = v;
    tryPlay(v).then(() => {
      if (lobby.active !== c) { pause(v); return; }
      if (token !== lobby.token) return;
      c.classList.add('is-playing');
      if (audio.routed === v) wake();
    }, () => {
      if (lobby.active !== c || token !== lobby.token) return;
      c.classList.remove('is-playing');
      if (hoverClip === v) hoverClip = null;
      startStrip(c);
      applySound();
    });
    applySound();
  }
  function stopPreview(c) {
    if (!c) return;
    if (lobby.active === c) lobby.active = null;
    c.classList.remove('is-playing');
    const v = $('video.lc-clip', c);
    if (v) {
      pause(v);
      v.muted = true;
      if (hoverClip === v) hoverClip = null;
    }
    stopStrip(c);
    applySound();
  }

  function setFocused(c) {
    if (focusedCase && focusedCase !== c) focusedCase.classList.remove('is-focused');
    focusedCase = c || null;
    if (c) c.classList.add('is-focused');
  }
  function currentCase() {
    const a = doc.activeElement;
    return a && a.classList && a.classList.contains('lobby-case') ? a : null;
  }

  function initLobby() {
    const cases = lobbyCases;
    if (!cases.length) return;
    cases.forEach((c) => {
      c.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'touch') return;
        lobby.hovered = c;
        startPreview(c);
      });
      c.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'touch') return;
        if (lobby.hovered === c) lobby.hovered = null;
        if (lobby.active !== c) return;
        stopPreview(c);
        const f = currentCase();
        if (f && f !== c) startPreview(f);
      });
      c.addEventListener('focus', () => {
        if (inputMode !== 'pointer') setFocused(c);
        startPreview(c);
      });
      c.addEventListener('blur', () => {
        c.classList.remove('is-focused');
        if (focusedCase === c) focusedCase = null;
        if (lobby.active === c && lobby.hovered !== c && lobby.touchActive !== c) stopPreview(c);
      });
    });

    // Phones and tablets: play a case while at least 60% of it is on screen, one at a
    // time. When several qualify, the one nearest the middle of the screen wins.
    if (!canHover && !reduced && 'IntersectionObserver' in window) {
      const ratios = new Map();
      const pickTouch = () => {
        const mid = window.innerHeight / 2;
        let best = null;
        let bestD = Infinity;
        cases.forEach((c) => {
          if ((ratios.get(c) || 0) < 0.6) return;
          const r = c.getBoundingClientRect();
          const d = Math.abs(r.top + r.height / 2 - mid);
          if (d < bestD) { bestD = d; best = c; }
        });
        if (best === lobby.touchActive) return;
        const prev = lobby.touchActive;
        lobby.touchActive = best;
        if (prev) stopPreview(prev);
        if (best) startPreview(best);
      };
      const io = new IntersectionObserver((entries) => {
        entries.forEach((e) => ratios.set(e.target, e.intersectionRatio));
        pickTouch();
      }, { threshold: [0, 0.6, 0.8, 1] });
      cases.forEach((c) => io.observe(c));
      let settle = 0;
      window.addEventListener('scroll', () => {
        clearTimeout(settle);
        settle = setTimeout(pickTouch, 160);
      }, { passive: true });
    }
  }

  /* -------------------------------------------------------- 5. the keyboard */

  function nearestCase(cur, dir, cases) {
    const r0 = cur.getBoundingClientRect();
    const cx = r0.left + r0.width / 2;
    const cy = r0.top + r0.height / 2;
    const horizontal = dir === 'left' || dir === 'right';
    let best = null;
    let bestScore = Infinity;
    cases.forEach((c) => {
      if (c === cur) return;
      const r = c.getBoundingClientRect();
      const dx = r.left + r.width / 2 - cx;
      const dy = r.top + r.height / 2 - cy;
      const main = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
      if (main <= 4) return;
      const cross = horizontal ? Math.abs(dy) : Math.abs(dx);
      const overlap = horizontal
        ? r.top < r0.bottom - 4 && r.bottom > r0.top + 4
        : r.left < r0.right - 4 && r.right > r0.left + 4;
      const score = main + cross * (overlap ? 0.25 : 2);
      if (score < bestScore) { bestScore = score; best = c; }
    });
    return best;
  }

  function focusCase(c, via) {
    inputMode = via || 'keys';
    try { c.focus({ preventScroll: true }); } catch (_) { c.focus(); }
    setFocused(c);
    try { c.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center', inline: 'nearest' }); } catch (_) { /* ignore */ }
  }

  function moveFocus(dir, via) {
    const cases = lobbyCases.filter((c) => c.getClientRects().length > 0);
    if (!cases.length) return false;
    const cur = currentCase();
    const next = cur && cases.includes(cur) ? nearestCase(cur, dir, cases) : cases[0];
    if (!next) return false;
    focusCase(next, via);
    return true;
  }

  function aboveLobby() {
    const box = $('ul.lobby') || byId('now-showing');
    if (!box) return false;
    const a = doc.activeElement;
    if (a && box.contains(a)) return false;
    return box.getBoundingClientRect().top > 8;
  }

  const ARROWS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  function onKey(e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (isTextField(e.target)) return;
    secretKey(e);
    const dir = ARROWS[e.key];
    if (dir) {
      inputMode = 'keys';
      if (currentCase()) { if (moveFocus(dir, 'keys')) e.preventDefault(); return; }
      if (dir === 'down' && aboveLobby() && moveFocus('down', 'keys')) e.preventDefault();
      return;
    }
    if (e.key === 'Tab') { inputMode = 'keys'; return; }
    if (e.key === ' ' || e.key === 'Spacebar') {
      const c = currentCase();
      if (c) { e.preventDefault(); launch(c); }
    }
    // Enter on a focused case is a native click: the ticket handler takes it from there.
  }
  function initKeys() {
    doc.addEventListener('pointerdown', () => { inputMode = 'pointer'; }, { capture: true, passive: true });
    doc.addEventListener('keydown', onKey);
  }

  /* -------------------------------------------------- 6. an Xbox controller */

  function readPads() {
    try { return navigator.getGamepads ? Array.from(navigator.getGamepads() || []) : []; } catch (_) { return []; }
  }
  function padSnapshot() {
    const pressed = new Set();
    let ax = 0;
    let ay = 0;
    let n = 0;
    readPads().forEach((gp) => {
      if (!gp || gp.connected === false) return;
      n++;
      const bs = gp.buttons || [];
      for (let i = 0; i < bs.length && i < 17; i++) {
        const b = bs[i];
        if (b && (b.pressed || b.value > 0.5)) pressed.add(i);
      }
      const axes = gp.axes || [];
      const x = Number(axes[0]) || 0;
      const y = Number(axes[1]) || 0;
      if (Math.abs(x) > Math.abs(ax)) ax = x;
      if (Math.abs(y) > Math.abs(ay)) ay = y;
    });
    return { n, pressed, ax, ay };
  }
  function padDir(s) {
    if (s.pressed.has(12)) return 'up';
    if (s.pressed.has(13)) return 'down';
    if (s.pressed.has(14)) return 'left';
    if (s.pressed.has(15)) return 'right';
    if (Math.max(Math.abs(s.ax), Math.abs(s.ay)) < 0.5) return null;
    return Math.abs(s.ax) > Math.abs(s.ay) ? (s.ax > 0 ? 'right' : 'left') : (s.ay > 0 ? 'down' : 'up');
  }
  function backToTop() {
    const a = doc.activeElement;
    if (a && a !== doc.body && typeof a.blur === 'function') a.blur();
    setFocused(null);
    try { window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' }); } catch (_) { window.scrollTo(0, 0); }
    intermission();
  }
  function padButton(b) {
    inputMode = 'pad';
    if (b === 0) { launch(currentCase() || byId('reel-play')); return; }
    if (b === 1) { backToTop(); return; }
    if (b === 2) { setSound(!soundOn, 'pad'); return; }
    if (b === 3 || b === 5) { reelShow(reel.i + 1, { user: true }); return; }
    if (b === 4) reelShow(reel.i - 1, { user: true });
  }
  function pollPads(now) {
    const s = padSnapshot();
    if (!s.n) { pad.count = 0; showLegend(false); return; }
    pad.count = s.n;
    for (let b = 0; b <= 5; b++) {
      if (s.pressed.has(b) && !pad.held.has(b)) safe('pad button', () => padButton(b));
    }
    pad.held = s.pressed;
    const d = padDir(s);
    if (d !== pad.dir) {
      pad.dir = d;
      if (d) { inputMode = 'pad'; moveFocus(d, 'pad'); pad.next = now + 350; }
    } else if (d && now >= pad.next) {
      moveFocus(d, 'pad');
      pad.next = now + 140;
    }
  }

  let legend = null;
  function showLegend(on) {
    if (!on) { if (legend) legend.classList.remove('is-on'); return; }
    if (!legend && doc.body) {
      legend = doc.createElement('div');
      legend.className = 'fx-pad-legend';
      legend.setAttribute('role', 'note');
      legend.setAttribute('aria-label', 'Controller buttons');
      [['a', 'A', 'PLAY'], ['b', 'B', 'CURTAIN'], ['x', 'X', 'SOUND'], ['y', 'Y', 'NEXT']].forEach(([k, letter, word]) => {
        const item = doc.createElement('span');
        item.className = 'fx-pad-key';
        const badge = doc.createElement('b');
        badge.className = 'fx-pad-badge fx-pad-' + k;
        badge.textContent = letter;
        item.appendChild(badge);
        item.appendChild(doc.createTextNode(word));
        legend.appendChild(item);
      });
      doc.body.appendChild(legend);
    }
    if (legend) requestAnimationFrame(() => legend.classList.add('is-on'));
  }

  function initPad() {
    if (!('getGamepads' in navigator)) return;
    const connect = () => {
      const s = padSnapshot();
      // Whatever is held right now (the press that woke the pad) is not a new press.
      pad.held = s.pressed;
      pad.dir = padDir(s);
      pad.next = performance.now() + 350;
      pad.count = Math.max(1, s.n);
      toast('CONTROLLER READY: PRESS A TO PLAY');
      showLegend(true);
      wake();
    };
    window.addEventListener('gamepadconnected', connect);
    window.addEventListener('gamepaddisconnected', () => {
      const s = padSnapshot();
      pad.count = s.n;
      toast('CONTROLLER UNPLUGGED');
      if (!s.n) { showLegend(false); pad.held = new Set(); pad.dir = null; }
    });
    if (padSnapshot().n) connect();
  }

  /* ------------------------------------------------------- 8. little delights */

  function initDust() {
    if (reduced) return;
    const screen = byId('screen');
    if (!screen || $('.fx-dust', screen)) return;
    const layer = doc.createElement('div');
    layer.className = 'fx-dust';
    layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 24; i++) {
      const m = doc.createElement('i');
      m.className = i % 4 === 0 ? 'fx-mote fx-glint' : 'fx-mote';
      const vars = {
        '--x': rand(3, 97).toFixed(1) + '%',
        '--y': rand(4, 92).toFixed(1) + '%',
        '--s': rand(1.8, 4).toFixed(1) + 'px',
        '--dx': rand(-46, 46).toFixed(0) + 'px',
        '--dy': rand(-60, 12).toFixed(0) + 'px',
        '--d': rand(6, 13).toFixed(1) + 's',
        '--delay': (-rand(0, 12)).toFixed(1) + 's',
        '--o': rand(0.5, 1).toFixed(2),
      };
      Object.keys(vars).forEach((k) => m.style.setProperty(k, vars[k]));
      layer.appendChild(m);
    }
    screen.appendChild(layer);
    layer.classList.toggle('is-paused', !reel.running && games.length > 0);
  }

  function setRate(anim, rate) {
    try { if (anim.updatePlaybackRate) anim.updatePlaybackRate(rate); else anim.playbackRate = rate; } catch (_) { /* ignore */ }
  }
  function signHost() { return $('.sign-frame') || byId('sign'); }

  function initSign() {
    const sign = byId('sign');
    const host = signHost();
    if (!sign && !host) return;
    let last = 0;
    let cool = 0;
    const excite = () => {
      const now = performance.now();
      if (now - last < 300) return;
      last = now;
      lvl.boost = Math.max(lvl.boost, 0.8);
      wake();
      if (reduced || !host || !host.getAnimations) return;
      host.classList.add('fx-excited');
      host.getAnimations({ subtree: true }).forEach((a) => setRate(a, 3));
      clearTimeout(cool);
      cool = setTimeout(() => {
        host.classList.remove('fx-excited');
        host.getAnimations({ subtree: true }).forEach((a) => setRate(a, 1));
      }, 1000);
    };
    [sign, host].filter((el, i, arr) => el && arr.indexOf(el) === i).forEach((el) => {
      el.addEventListener('pointerenter', excite, { passive: true });
      el.addEventListener('pointermove', excite, { passive: true });
    });
    // Tablets have no keyboard: five quick taps on the sign set off the secret too.
    let taps = [];
    if (sign) {
      sign.addEventListener('click', () => {
        const now = performance.now();
        taps = taps.filter((t) => now - t < 2500);
        taps.push(now);
        if (taps.length >= 5) { taps = []; celebrate(); }
      });
    }
  }

  // Every bulb that is on screen right now (the page has hundreds; off-screen ones sit it out).
  function findBulbs() {
    const vh = window.innerHeight;
    const out = [];
    let all = $$('.bulbs i');
    if (!all.length) all = $$('.bulb, [data-bulb]');
    for (const b of all) {
      if (out.length >= 280) break;
      const r = b.getBoundingClientRect();
      if (r.width && r.bottom > -60 && r.top < vh + 60) out.push(b);
    }
    return out;
  }

  function rainbowChase() {
    if (reduced) return;
    const now = performance.now();
    rainbow.start = now;
    rainbow.until = now + 3800;
    wake();
    const frames = [
      { filter: 'sepia(1) saturate(6) hue-rotate(0deg) brightness(1.2)' },
      { filter: 'sepia(1) saturate(6) hue-rotate(360deg) brightness(1.2)' },
    ];
    let bulbs = findBulbs();
    if (!bulbs.length) bulbs = [signHost(), byId('letterboard')].filter(Boolean);
    bulbs.forEach((b, i) => {
      if (!b.animate) return;
      try { b.animate(frames, { duration: 900, iterations: 3, delay: (i % 24) * 38, easing: 'linear' }); } catch (_) { /* ignore */ }
    });
    // ...and every chase on the page runs at triple speed for the party.
    const chases = [];
    $$('.chase').forEach((el) => { if (el.getAnimations) chases.push(...el.getAnimations({ subtree: true })); });
    chases.forEach((a) => setRate(a, 3));
    setTimeout(() => chases.forEach((a) => setRate(a, 1)), 3000);
  }

  function celebrate() {
    toast('HAPPY OPENING NIGHT, LINCOLN!', 3200);
    lvl.boost = 1;
    wake();
    rainbowChase();
    confettiFall();
  }

  let typed = '';
  function secretKey(e) {
    if (!e.key || e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-7);
    if (typed === 'lincoln') { typed = ''; celebrate(); }
  }

  /* ---------------------------------------------------------- 9. reveals */

  function initOffscreen() {
    if (!('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => e.target.classList.toggle('is-offscreen', !e.isIntersecting));
    });
    $$('#theater, .reel-band, .lobby li, .soon-slot, footer.credits').forEach((el) => io.observe(el));
  }

  function revealedEnough(e) {
    if (!e.isIntersecting) return false;
    if (e.intersectionRatio >= 0.14) return true;
    const vh = e.rootBounds ? e.rootBounds.height : window.innerHeight;
    return e.intersectionRect.height >= vh * 0.25;
  }

  function initReveal() {
    // The lobby's own cases light up in sequence (initLobbyLights), so leave them out here.
    const inLobby = (el) => !!(el.closest && el.closest('ul.lobby, .lobby-case'));
    const els = $$('.reveal').filter((el) => !inLobby(el));
    if (!('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('is-in')); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!revealedEnough(e)) return;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      });
    }, { threshold: [0, 0.15] });
    els.forEach((el) => io.observe(el));
  }

  // The first time the lobby comes into view, its cases light up one after another.
  function initLobbyLights() {
    // One stop per lobby slot (each case, plus anything else in the list like a
    // coming-soon card), in page order.
    let slots = $$('ul.lobby > li');
    lobbyCases.forEach((c) => { if (!slots.some((s) => s.contains(c))) slots.push(c); });
    if (!slots.length) return;
    const light = () => slots.forEach((slot, i) => {
      const on = () => {
        slot.classList.add('is-in');
        $$('.lobby-case, .reveal', slot).forEach((el) => el.classList.add('is-in'));
      };
      if (reduced) on(); else setTimeout(on, i * 90);
    });
    const box = $('ul.lobby') || byId('now-showing');
    if (!box || !('IntersectionObserver' in window)) { light(); return; }
    const io = new IntersectionObserver((entries) => {
      if (!entries.some(revealedEnough)) return;
      io.disconnect();
      light();
    }, { threshold: [0, 0.15] });
    io.observe(box);
  }

  /* ------------------------------------------------------------------ boot */

  function boot() {
    safe('curtain', initCurtain);
    safe('offscreen', initOffscreen);
    safe('reveal', initReveal);
    safe('lobby lights', initLobbyLights);
    safe('sound', initSound);
    safe('reel', initReel);
    safe('lobby', initLobby);
    safe('keys', initKeys);
    safe('controller', initPad);
    safe('tickets', initTickets);
    safe('dust', initDust);
    safe('sign', initSign);
    if (reducedMQ.addEventListener) {
      reducedMQ.addEventListener('change', (e) => {
        reduced = !!e.matches;
        reelSetRunning();
        if (reduced) reelHideVideos();
      });
    }
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
