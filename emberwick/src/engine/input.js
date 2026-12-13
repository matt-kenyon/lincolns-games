// Keyboard + gamepad + touch -> named actions with held / pressed / released, plus short press buffers.

const KEYMAP = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  jump: ['Space', 'KeyZ'],
  slash: ['KeyJ', 'KeyX'],
  shoot: ['KeyK', 'KeyC'],
  dash: ['KeyL', 'ShiftLeft', 'ShiftRight', 'KeyV'],
  pause: ['Escape', 'KeyP'],
  confirm: ['Enter', 'Space', 'KeyJ', 'KeyZ', 'KeyX'],
  back: ['Escape', 'Backspace'],
  mute: ['KeyM'],
  debug: ['Backquote'],
};

// Standard gamepad mapping.
const PADMAP = {
  jump: [0], slash: [2], shoot: [1, 7], dash: [5, 6, 4], pause: [9], confirm: [0, 9], back: [1, 8],
  left: [14], right: [15], up: [12], down: [13],
};

export class Input {
  constructor(target = window) {
    this.keys = new Set();
    this.held = {};
    this.prev = {};
    this.pressedAt = {};   // action -> time of last press (for buffering)
    this.time = 0;
    this.anyPressed = false;
    this._any = false;
    this.usingPad = false;
    this.script = null;    // test harness: function(time) -> {action: bool}
    // On-screen touch controls (src/engine/touch.js) feed actions here: touchHeld[action] stays true while a finger is
    // on that control, and tap(action) is a press that counts for at least one step even when the finger lifts before
    // the next one. touchActive (controls on screen) makes label() name the touch buttons.
    this.touchHeld = {};
    this.touchTaps = new Set();
    this.touchActive = false;
    for (const a of Object.keys(KEYMAP)) { this.held[a] = false; this.prev[a] = false; this.pressedAt[a] = -99; }
    target.addEventListener('keydown', (e) => {
      if (e.repeat) { if (this._isGameKey(e.code)) e.preventDefault(); return; }
      this.keys.add(e.code);
      this._any = true;
      this.usingPad = false;
      if (this._isGameKey(e.code)) e.preventDefault();
    });
    target.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => this.keys.clear());
  }

  _isGameKey(code) {
    for (const a in KEYMAP) if (KEYMAP[a].includes(code)) return true;
    return false;
  }

  update(dt) {
    this.time += dt;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) if (p && p.connected && p.mapping === 'standard') { pad = p; break; }
    if (!pad) for (const p of pads) if (p && p.connected) { pad = p; break; }
    const scripted = this.script ? this.script(this.time) : null;
    for (const a of Object.keys(KEYMAP)) {
      this.prev[a] = this.held[a];
      let h = false;
      for (const c of KEYMAP[a]) if (this.keys.has(c)) { h = true; break; }
      if (!h && pad && PADMAP[a]) {
        for (const b of PADMAP[a]) if (pad.buttons[b] && (pad.buttons[b].pressed || pad.buttons[b].value > 0.5)) { h = true; this.usingPad = true; break; }
      }
      if (!h && pad && pad.axes && pad.axes.length >= 2) {
        const ax = pad.axes[0], ay = pad.axes[1];
        if (a === 'left' && ax < -0.4) h = true;
        if (a === 'right' && ax > 0.4) h = true;
        if (a === 'up' && ay < -0.55) h = true;
        if (a === 'down' && ay > 0.55) h = true;
        if (h) this.usingPad = true;
      }
      if (!h && (this.touchHeld[a] || this.touchTaps.has(a))) h = true;
      if (scripted && scripted[a]) h = true;
      this.held[a] = h;
      if (h && !this.prev[a]) this.pressedAt[a] = this.time;
    }
    this.touchTaps.clear();
    let padAny = false;
    if (pad) for (const b of pad.buttons) if (b.pressed) padAny = true;
    this.anyPressed = this._any || (padAny && !this._padAnyPrev);
    this._padAnyPrev = padAny;
    this._any = false;
  }

  // a touch press (see touchHeld above)
  tap(a) { this.touchTaps.add(a); this._any = true; }

  down(a) { return this.held[a]; }
  pressed(a) { return this.held[a] && !this.prev[a]; }
  released(a) { return !this.held[a] && this.prev[a]; }
  // pressed within the last `window` seconds and not yet consumed
  buffered(a, window = 0.12) { return this.time - this.pressedAt[a] <= window; }
  consume(a) { this.pressedAt[a] = -99; }
  axisX() { return (this.held.right ? 1 : 0) - (this.held.left ? 1 : 0); }
  axisY() { return (this.held.down ? 1 : 0) - (this.held.up ? 1 : 0); }

  // Controller rumble (ignored where unsupported). strength 0..1, ms duration.
  rumble(strength = 0.5, ms = 120) {
    if (!this.usingPad || !navigator.getGamepads) return;
    for (const p of navigator.getGamepads()) {
      const act = p && p.vibrationActuator;
      if (act && act.playEffect) { act.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.6) }).catch(() => {}); break; }
    }
  }

  label(a) {
    if (this.touchActive) {
      const touch = { jump: 'JUMP', slash: 'BLADE', shoot: 'PISTOL', dash: 'DASH', pause: 'PAUSE', confirm: 'TAP', back: 'SKIP', left: 'LEFT', right: 'RIGHT', up: 'UP', down: 'DOWN' };
      return touch[a] || a.toUpperCase();
    }
    const pad = { jump: 'A', slash: 'X', shoot: 'B', dash: 'RB', pause: 'Start', confirm: 'A', back: 'B', left: 'Left', right: 'Right', up: 'Up', down: 'Down' };
    const key = { jump: 'Space', slash: 'J', shoot: 'K', dash: 'L', pause: 'Esc', confirm: 'Enter', back: 'Esc', left: 'A', right: 'D', up: 'W', down: 'S' };
    return this.usingPad ? (pad[a] || a) : (key[a] || a);
  }
}
