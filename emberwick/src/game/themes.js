// Stage looks: which art, light and sound each kind of place uses. Levels pick one with `theme: 'street'`.
// Layer modes: 'cover' = full-screen picture; 'wall' = seamless texture filling the screen; default = horizontal strip, bottom-aligned.
// px / py = how fast the layer scrolls compared with the world (0 = fixed, 1 = with the world).
// dark (0..1, colour darkColor) darkens a layer: a 'wall' and everything behind it, a strip only itself.
export const THEMES = {
  street: {
    props: 'props1',
    tiles: { fill: 's1_fill', cap: 's1_cap', under: 's1_under', plat: 's1_plat' },
    layers: [
      { img: 's1_sky', mode: 'cover' },
      { img: 's1_far', px: 0.08, py: 0.04, bottom: 640 },
      { img: 's1_mid', px: 0.22, py: 0.1, bottom: 648, haze: 0.06 },
      { img: 's1_near_a', alt: 's1_near_b', px: 0.6, py: 0.6, bottom: 640, under: '#0b0e18' },
    ],
    ambient: [172, 176, 208],
    weather: 'rain', lightning: true, mist: 1, mistColor: '120,140,190',
    music: 'stage1', amb: { rain_street: 1 },
    lampHead: 0.83,     // measured: the lantern glass centre
  },
  crypt: {
    props: 'props2',
    tiles: { fill: 's2_fill', cap: 's2_cap', under: 's2_under', plat: 's2_plat' },
    layers: [
      { img: 's2_back', mode: 'wall', px: 0.45, py: 0.45, dark: 0.22 },
      { img: 's2_far', px: 0.3, py: 0.3, bottom: 700, alpha: 0.85 },
      { img: 's2_mid_a', alt: 's2_mid_b', px: 0.72, py: 0.72, bottom: 660, dark: 0.55 },   // dark: its broken columns must not read as ledges over the pits
    ],
    ambient: [88, 96, 134],
    motes: true, mist: 0.7, mistColor: '90,120,150',
    music: 'stage2', amb: { crypt_drips: 1 },
    lampHead: 0.62,
  },
  tower: {
    props: 'props3',
    tiles: { fill: 's3_fill', cap: 's3_cap', under: 's3_under', plat: 's3_plat' },
    layers: [
      { img: 's3_back', mode: 'wall', px: 0.5, py: 0.5, dark: 0.3 },
      { img: 's3_far', px: 0.22, py: 0.22, tileY: true, alpha: 0.7, dark: 0.25 },
      { img: 's3_mid', px: 0.7, py: 0.7, tileY: true, dark: 0.5 },     // dark: its beams must not read as platforms
    ],
    ambient: [150, 152, 186],
    motes: true,
    music: 'stage3', amb: { tower_wind: 0.7 },
    lampHead: 0.75,
  },
  crown: {
    props: 'props3',
    tiles: { fill: 's3_fill', cap: 's3_cap', under: 's3_under', plat: 's3_plat' },
    layers: [
      { img: 'arena_sky', mode: 'cover', zoom: 1.04 },
    ],
    ambient: [120, 122, 160],
    weather: 'rain', lightning: true, mist: 0.6,
    music: null, amb: { tower_wind: 1, rain_street: 0.5 },
    lampHead: 0.75,
  },
};

// Every image file the game loads besides atlases. name -> path under assets/.
export const IMAGES = {
  s1_sky: 'bg/s1_sky.jpg', s1_far: 'bg/s1_far.webp', s1_mid: 'bg/s1_mid.webp', s1_near_a: 'bg/s1_near_a.webp', s1_near_b: 'bg/s1_near_b.webp',
  s1_fill: 'tiles/s1_fill.webp', s1_cap: 'tiles/s1_cap.webp', s1_under: 'tiles/s1_under.webp', s1_plat: 'tiles/s1_plat.webp',
  s2_back: 'bg/s2_back.webp', s2_far: 'bg/s2_far.webp', s2_mid_a: 'bg/s2_mid_a.webp', s2_mid_b: 'bg/s2_mid_b.webp',
  s2_fill: 'tiles/s2_fill.webp', s2_cap: 'tiles/s2_cap.webp', s2_under: 'tiles/s2_under.webp', s2_plat: 'tiles/s2_plat.webp',
  s3_back: 'bg/s3_back.webp', s3_far: 'bg/s3_far.webp', s3_mid: 'bg/s3_mid.webp',
  s3_fill: 'tiles/s3_fill.webp', s3_cap: 'tiles/s3_cap.webp', s3_under: 'tiles/s3_under.webp', s3_plat: 'tiles/s3_plat.webp',
  arena_sky: 'bg/arena_sky.jpg',
  title: 'ui/title.jpg', logo: 'ui/logo.webp', story_1: 'ui/story_1.jpg', story_2: 'ui/story_2.jpg', story_3: 'ui/story_3.jpg',
  ending: 'ui/ending.jpg', gameover: 'ui/gameover.jpg',
};

export const ATLASES = ['hero', 'heroc', 'gloamling', 'hound', 'knight', 'moth', 'wraith', 'gargoyle', 'boss', 'arena', 'props1', 'props2', 'props3', 'fx', 'common', 'ui'];
