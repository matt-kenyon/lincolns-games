// Emberwick: shared constants and tuning. Pure data, safe to import from Node tools.

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const TILE = 48;
export const STEP = 1 / 120;          // fixed simulation step (seconds)

// ---- player movement (pixels, seconds) --------------------------------------------------
export const P = {
  w: 26, h: 92,                        // collision box (feet-anchored: x = centre, y = feet)
  cornerSlide: 8,                      // a jump whose head clips a ceiling corner by up to this many px slides past it
  runSpeed: 340,
  groundAccel: 3600, groundDecel: 4200,
  airAccel: 2700, airDecel: 800,
  gravity: 2500, fallMul: 1.25, maxFall: 1150,
  jumpVel: 880, jumpCut: 0.45,         // releasing jump early multiplies upward speed by jumpCut
  doubleJumpVel: 800,
  coyote: 0.10, jumpBuffer: 0.13,
  dashSpeed: 780, dashTime: 0.17, dashCooldown: 0.40, dashIFrames: 0.22,
  maxHp: 6, maxEmbers: 6,
  hurtIFrames: 1.15, hurtLock: 0.30, hurtKnockX: 330, hurtKnockY: 430,
  pogoVel: 800,
};

// ---- player attacks ---------------------------------------------------------------------
// box = [x0, x1, y0, y1] relative to the feet point, x measured in the facing direction, y up is negative.
// active = [start, end] seconds within the attack when the hitbox is live. cancel = time after which the next attack/jump may start.
export const ATTACKS = {
  slash1: { dur: 0.27, active: [0.05, 0.15], cancel: 0.17, box: [-10, 156, -108, -6], dmg: 2, kx: 190, ky: -60, stop: 0.045, shake: 2.5, anim: 'slash1', arc: 'slash_a', sfx: 'slash1', lunge: 90 },
  slash2: { dur: 0.29, active: [0.05, 0.16], cancel: 0.19, box: [-14, 164, -150, -8], dmg: 2, kx: 210, ky: -170, stop: 0.05, shake: 3, anim: 'slash2', arc: 'slash_b', sfx: 'slash2', lunge: 110 },
  slash3: { dur: 0.50, active: [0.17, 0.30], cancel: 0.40, box: [-20, 190, -176, 6], dmg: 5, kx: 520, ky: -260, stop: 0.10, shake: 7, anim: 'slash3', arc: 'slash_c', sfx: 'slash3', lunge: 260, heavy: true },
  air:    { dur: 0.27, active: [0.04, 0.15], cancel: 0.20, box: [-16, 156, -118, 0],  dmg: 2, kx: 200, ky: -80, stop: 0.045, shake: 2.5, anim: 'air', arc: 'slash_a', sfx: 'slash1' },
  up:     { dur: 0.29, active: [0.05, 0.17], cancel: 0.20, box: [-84, 96, -222, -70], dmg: 2, kx: 60, ky: -260, stop: 0.045, shake: 2.5, anim: 'up', arc: 'slash_b', sfx: 'slash2' },
  down:   { dur: 1.30, active: [0.03, 1.30], cancel: 0.30, box: [-56, 56, -40, 58],   dmg: 2, kx: 0, ky: 120, stop: 0.05, shake: 3, anim: 'down', arc: 'slash_a', sfx: 'slash1', pogo: true },   // the plunge lasts until it lands or bounces
};

export const SHOT = {
  speed: 1080, life: 0.62, dmg: 3, pierce: 1, cost: 1, cooldown: 0.26, w: 34, h: 14,
  chargeTime: 0.62, chargeCost: 2, chargeDmg: 9, chargeSpeed: 1250, chargeLife: 0.8, chargeW: 64, chargeH: 30, blastR: 84, blastDmg: 4,
  recoil: 70, chargeRecoil: 300,
};

export const WAVE = { speed: 760, life: 0.55, dmg: 3, w: 44, h: 120 };   // Bellfounder's Edge blade wave

// Kindle: combo heat. Hits raise it, getting hurt empties it. Each tier adds damage.
export const KINDLE = { max: 100, perSlash: 8, perShot: 5, perBreak: 25, hold: 2.6, decay: 14, tiers: [34, 67, 100], dmgPerTier: 0.2 };

export const FLASHBREAK = { stun: 1.7, dmgMul: 2, stop: 0.13, refund: 1 };

// Render-layer names used by decor and effects.
export const LAYERS = { BACK: 'back', FRONT: 'front' };

export const SAVE_KEY = 'emberwick-save-v1';
