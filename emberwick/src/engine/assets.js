// Asset loading: images, sprite atlases (webp + json), and the audio manifest.
// Missing files never throw: the game runs with whatever exists and reports the gaps once.

export class Assets {
  constructor(base = 'assets/') {
    this.base = base;
    this.images = {};     // name -> HTMLImageElement
    this.atlases = {};    // name -> {img, scale, frames: {frame: [x,y,w,h,ax,ay]}}
    this.audioManifest = null;
    this.missing = [];
    this.total = 0; this.done = 0;
    this.onProgress = null;
    this.bust = '';
  }

  _tick() { this.done++; if (this.onProgress) this.onProgress(this.done, this.total); }

  loadImage(name, path) {
    this.total++;
    return new Promise((res) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => { this.images[name] = img; this._tick(); res(img); };
      img.onerror = () => { this.missing.push(path); this._tick(); res(null); };
      img.src = this.base + path + this.bust;
    });
  }

  async loadAtlas(name) {
    this.total++;
    try {
      const r = await fetch(`${this.base}sprites/${name}.json${this.bust}`);
      if (!r.ok) throw new Error('no json');
      const meta = await r.json();
      const img = await new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = rej;
        im.src = `${this.base}sprites/${name}.webp${this.bust}`;
      });
      this.atlases[name] = { img, scale: meta.scale || 0.5, frames: meta.frames };
    } catch (e) {
      this.missing.push(`sprites/${name}`);
    }
    this._tick();
  }

  async loadAudioManifest() {
    try {
      const r = await fetch(`${this.base}audio/manifest.json${this.bust}`);
      if (r.ok) this.audioManifest = await r.json();
    } catch (e) { /* no audio yet */ }
  }

  // list = {atlases: [names], images: {name: path}}
  async loadAll(list) {
    const jobs = [];
    for (const a of list.atlases || []) jobs.push(this.loadAtlas(a));
    for (const [n, p] of Object.entries(list.images || {})) jobs.push(this.loadImage(n, p));
    jobs.push(this.loadAudioManifest());
    await Promise.all(jobs);
    if (this.missing.length) console.warn('[assets] missing:', this.missing.join(', '));
  }

  frame(atlas, name) {
    const a = this.atlases[atlas];
    return a ? a.frames[name] : undefined;
  }
  hasFrame(atlas, name) { return !!this.frame(atlas, name); }
  img(name) { return this.images[name] || null; }
}
