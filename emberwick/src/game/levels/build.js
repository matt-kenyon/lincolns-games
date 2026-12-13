// Helpers for writing stages as small ASCII sections instead of one enormous grid. Pure data, no DOM.
//
// LEVEL FORMAT (the default export of each file in this folder):
//   { id, name, subtitle, theme: 'street' | 'crypt' | 'tower' | 'crown', relic: 'horn' | 'mantle' | 'edge' | null,
//     rows: [equal-length strings, row 0 = top], objects: [...], setup(world)?, update(world, dt)?, lights(world, L)?, music? }
//
// MAP CHARACTERS (one map cell = 48 px; things stand on the bottom edge of their cell, so put them in the cell ABOVE the floor):
//   #  solid block            =  one-way platform (jump up through it, S+Space drops down)     ^  spikes (hurt; sit on a floor)
//   .  empty                  P  player start (exactly one)        L  lamp = checkpoint       E  exit gate (press Up)
//   R  relic cache (gives level.relic)    c crate   b barrel   u urn (breakables: embers, sometimes a tallow candle)
//   t  tallow candle (heals 1)            e  ember (1 shot)          ~  crumbling slab, 2 cells wide (falls 0.5 s after you land)
//   F  brazier (boss arena)               B  boss
//   g  gloamling   r  gloamling buried in the ground (ambush)   m  duskwing moth (flies: put it in the air)   h  gloamhound
//   w  tallow wraith (floats just above a floor)   G  gargoyle (perched: needs a floor under it)   K  pall knight
//
// OBJECTS (things that need numbers). tx, ty are map cells:
//   { type: 'hint', tx, ty, w, h, text }                    help text shown while the hero is inside the cell rectangle. {jump} {slash} {shoot} {dash} {up} {down} {left} {right} become key names. Optional needs: 'horn' | 'mantle' | 'edge'
//   { type: 'mover', tx, ty, w: 3, dx: 0, dy: -4, time: 3, phase: 0 }   moving one-way platform: top-left cell, width in cells, travel in cells, seconds per one-way trip
//   { type: 'crumble', tx, ty }                             same as the ~ character
//   { type: 'pendulum', tx, ty, length: 260, amp: 1.0, period: 2.6, phase: 0 }   pivot at the top-centre of the cell; length in px; amp in radians
//   { type: 'enemy', name: 'moth', tx, ty, ... }            an enemy with options (dir: 1 | -1, and whatever that enemy's file documents)
//   { type: 'decor', prop: 'tree', tx, ty, layer: 'back' | 'front', flip, scale, alpha, dark: 0..1, ox, oy, hang: true (anchor at the TOP of the cell),
//     spin: rad/s (gears), swing: rad (bells, chains), atlas: 'common' | 'arena' | ... (default: the theme's props atlas) }

// Join sections side by side. Every section must have the same number of rows.
export function hcat(...sections) {
  const h = sections[0].length;
  sections.forEach((s, i) => {
    if (s.length !== h) throw new Error(`hcat: section ${i} has ${s.length} rows, expected ${h}`);
    const w = s[0].length;
    s.forEach((r, j) => { if (r.length !== w) throw new Error(`hcat: section ${i} row ${j} is ${r.length} wide, expected ${w}`); });
  });
  return Array.from({ length: h }, (_, y) => sections.map((s) => s[y]).join(''));
}

// Stack sections top to bottom. Every section must have the same width.
export function vcat(...sections) {
  const w = sections[0][0].length;
  const out = [];
  sections.forEach((s, i) => s.forEach((r, j) => { if (r.length !== w) throw new Error(`vcat: section ${i} row ${j} is ${r.length} wide, expected ${w}`); out.push(r); }));
  return out;
}

// Shift every object's tile coordinates (use when objects are written per section).
export function offset(objects, dx, dy = 0) { return objects.map((o) => ({ ...o, tx: (o.tx || 0) + dx, ty: (o.ty || 0) + dy })); }

// Width helper: x offset of each section in an hcat, for placing objects.
export function starts(...sections) { const out = []; let x = 0; for (const s of sections) { out.push(x); x += s[0].length; } return out; }
