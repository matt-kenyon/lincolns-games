// Sound: short effects as decoded buffers, music and ambience streamed through <audio> elements with crossfades.
// Everything is a no-op until unlock() is called from a key press (browser autoplay rules) and when a file is missing.

// Per-effect gain, measured (RMS peak over 50 ms windows) and pulled toward a target level per category so no effect
// dominates the mix. Regenerate with: python3 tools/audio/mixgain.py
const SFX_GAIN = {"big_bell":1.07,"boss_die":1.06,"boss_roar1":0.67,"boss_roar2":0.9,"boss_slam":0.81,"boss_snuff":1.05,"brazier_ignite":0.95,"break_urn":1.8,"break_wood":1.32,"checkpoint_bell":1.01,"dash":0.79,"death":1.52,"double_jump":0.91,"ember_pickup":1.05,"enemy_die1":0.77,"enemy_die2":0.93,"flashbreak":1.21,"gargoyle_dive":0.89,"gargoyle_wake":1.6,"gate_open":1.2,"gloamling_growl1":0.86,"gloamling_growl2":0.82,"heal_pickup":1.3,"hound_bark":0.81,"hound_growl":0.85,"hurt":1.8,"jump":1.36,"knight_step":1.02,"lamp_light":1.48,"land":1.33,"moth_screech1":1.12,"moth_screech2":0.93,"orb_pop":1.8,"shield_block":0.93,"shot":0.58,"shot_charged":1.17,"shot_empty":1.8,"slash1":0.64,"slash2":1.04,"slash3":0.75,"slash_hit1":1.32,"slash_hit2":1.21,"slash_metal":1.38,"step1":1.59,"step2":1.4,"step3":1.61,"step4":1.15,"stone_slam":0.75,"thunder1":0.76,"thunder2":1.06,"ui_move":1.8,"ui_select":1.38,"ui_start":0.82,"wraith_cast":0.83};

export class AudioMan {
  constructor(base = 'assets/audio/') {
    this.base = base;
    this.ctx = null;
    this.buffers = {};
    this.manifest = { sfx: {}, amb: {}, music: {} };
    this.vol = { master: 0.9, sfx: 0.8, music: 0.5, amb: 0.45 };
    this.sfx0 = this.vol.sfx;  // the Sound row's default: ambience plays as mixed there and scales with the row like the effects do
    this.muted = false;
    this.music = null;       // {name, els:[a,b], cur, gain, target}
    this.ambs = {};          // name -> {el, gain, target}
    this.lastPlayed = {};
    this.unlocked = false;
    this._pendingMusic = null;
    this._pendingAmb = {};
    try {
      const s = JSON.parse(localStorage.getItem('emberwick-audio') || 'null');
      if (s) Object.assign(this.vol, s);
    } catch (e) { /* ignore */ }
  }

  saveVolumes() { try { localStorage.setItem('emberwick-audio', JSON.stringify(this.vol)); } catch (e) { /* ignore */ } }

  setManifest(m) { if (m) this.manifest = { sfx: m.sfx || {}, amb: m.amb || {}, music: m.music || {} }; }

  // Runs on every key press, click and controller connection. A browser can refuse sound until a click or key press
  // (not every browser counts a controller button), so after the first call each later one retries what was refused.
  async unlock() {
    if (this.unlocked) { this.wake(); return; }
    this.unlocked = true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.vol.master;
    // gentle limiter: many effects at once (a heavy hit, sparks, a kill) must not clip
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.18;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.vol.sfx;
    this.sfxBus.connect(this.master);
    this.loadSfx();
    if (this._pendingMusic) { const n = this._pendingMusic; this._pendingMusic = null; this.playMusic(n); }
    for (const n of Object.keys(this._pendingAmb)) this.setAmb(n, this._pendingAmb[n]);
    this._pendingAmb = {};
    // A refused resume() stays pending until a later wake() succeeds, so nothing may wait on it.
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  // Restart what the browser refused: the audio context, and the music track whose play() was blocked.
  wake() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const m = this.music, el = m && m.els[m.cur];
    if (el && el.paused && !el.ended && !el.error && m.target > 0) el.play().catch(() => {});
  }

  async loadSfx() {
    const entries = Object.entries(this.manifest.sfx);
    await Promise.all(entries.map(async ([name, info]) => {
      try {
        const r = await fetch(this.base + info.file);
        if (!r.ok) return;
        const arr = await r.arrayBuffer();
        this.buffers[name] = await this.ctx.decodeAudioData(arr);
      } catch (e) { /* missing or undecodable: stay silent */ }
    }));
  }

  // opts: vol (0..1), rate (playback speed), vary (random rate spread, default 0.06), pan (-1..1), minGap (seconds between repeats)
  sfx(name, opts = {}) {
    // while the browser holds sound back, skip effects: queued ones would all fire at once when it lets go
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const buf = this.buffers[name];
    if (!buf) return;
    const now = this.ctx.currentTime;
    const gap = opts.minGap === undefined ? 0.03 : opts.minGap;
    if (this.lastPlayed[name] !== undefined && now - this.lastPlayed[name] < gap) return;
    this.lastPlayed[name] = now;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const vary = opts.vary === undefined ? 0.06 : opts.vary;
    src.playbackRate.value = (opts.rate || 1) * (1 + (Math.random() * 2 - 1) * vary);
    const g = this.ctx.createGain();
    g.gain.value = (opts.vol === undefined ? 1 : opts.vol) * (SFX_GAIN[name] || 1);
    let node = g;
    if (opts.pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, opts.pan));
      g.connect(p); node = p;
    }
    src.connect(g);
    node.connect(this.sfxBus);
    src.start();
  }

  _el(file, loop) {
    const el = new Audio(this.base + file);
    el.loop = loop; el.preload = 'auto'; el.volume = 0;
    return el;
  }

  // Music: one track at a time; changing tracks crossfades. The track itself loops with a short self-crossfade so MP3 padding never clicks.
  playMusic(name, { fade = 1.2 } = {}) {
    if (!this.unlocked) { this._pendingMusic = name; return; }
    if (this.music && this.music.name === name) return;
    if (this.music) { const old = this.music; old.target = 0; old.fade = fade; old.dying = true; (this.oldMusic = this.oldMusic || []).push(old); }
    this.music = null;
    const info = name && this.manifest.music[name];
    if (!info) return;
    const loop = info.loop !== false && !/^(stage_clear|game_over|ending)$/.test(name);
    const a = this._el(info.file, false), b = loop ? this._el(info.file, false) : null;
    this.music = { name, els: [a, b], cur: 0, gain: 0, target: 1, fade, loop, xf: 0 };
    a.play().catch(() => {});
  }
  stopMusic(fade = 1.0) { this.playMusic(null, { fade }); }

  setAmb(name, level = 1) {
    if (!this.unlocked) { this._pendingAmb[name] = level; return; }
    let a = this.ambs[name];
    if (!a) {
      const info = this.manifest.amb[name];
      if (!info) return;
      a = this.ambs[name] = { els: [this._el(info.file, false), this._el(info.file, false)], cur: 0, gain: 0, target: 0, xf: 0 };
      a.els[0].play().catch(() => {});
    }
    a.target = level;
  }
  clearAmb() { for (const n of Object.keys(this.ambs)) this.ambs[n].target = 0; this._pendingAmb = {}; }

  _loopXf(m, baseVol, dt, xfLen) {
    // Self-crossfading loop over two elements of the same file.
    const cur = m.els[m.cur], other = m.els[1 - m.cur];
    if (!other) { cur.volume = clamp01(baseVol); return; }
    const d = cur.duration;
    if (d && isFinite(d) && cur.currentTime > d - xfLen && m.xf <= 0) {
      other.currentTime = 0; other.play().catch(() => {});
      m.xf = xfLen;
    }
    if (m.xf > 0) {
      m.xf -= dt;
      const t = 1 - Math.max(0, m.xf) / xfLen;
      cur.volume = clamp01(baseVol * Math.cos(t * Math.PI / 2));
      other.volume = clamp01(baseVol * Math.sin(t * Math.PI / 2));
      if (m.xf <= 0) { cur.pause(); m.cur = 1 - m.cur; }
    } else {
      cur.volume = clamp01(baseVol);
    }
  }

  update(dt) {
    if (!this.unlocked) return;
    const mv = this.muted ? 0 : this.vol.master;
    if (this.master) this.master.gain.value = mv;
    if (this.sfxBus) this.sfxBus.gain.value = this.vol.sfx;
    const step = (m) => { const f = m.fade || 1; m.gain += Math.sign(m.target - m.gain) * Math.min(Math.abs(m.target - m.gain), dt / f); };
    if (this.music) {
      step(this.music);
      const v = this.music.gain * this.vol.music * mv;
      if (this.music.loop) this._loopXf(this.music, v, dt, 1.6);
      else this.music.els[0].volume = clamp01(v);
    }
    if (this.oldMusic) {
      for (const m of this.oldMusic) {
        step(m);
        for (const el of m.els) if (el) el.volume = clamp01(Math.min(el.volume, m.gain * this.vol.music * mv));
        if (m.gain <= 0.001) { for (const el of m.els) if (el) { el.pause(); el.src = ''; } m.gone = true; }
      }
      this.oldMusic = this.oldMusic.filter((m) => !m.gone);
    }
    for (const n of Object.keys(this.ambs)) {
      const a = this.ambs[n];
      a.fade = 1.5; step(a);
      // faded out and not wanted: stop it (setAmb raising the target starts it again where it left off)
      if (a.target <= 0 && a.gain <= 0.001) { for (const el of a.els) if (!el.paused) el.pause(); a.xf = 0; continue; }
      if (a.els[a.cur].paused && !a.els[a.cur].error) a.els[a.cur].play().catch(() => {});
      this._loopXf(a, a.gain * this.vol.amb * (this.vol.sfx / this.sfx0) * mv, dt, 2.0);
    }
  }

  toggleMute() { this.muted = !this.muted; return this.muted; }
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
