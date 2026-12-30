// Saves the viewer's choices as one JSON object. Without storage, or with bad data, the defaults apply.
class Settings {
  static key = 'luma.settings';
  static version = 1;
  static defaults = {sensitivity:100, motion:100, glow:100, psychedelia:100, dancerShare:50,
    dance:'Auto', mirror:'Auto', scene:'Silk', palette:'Follow music', shuffle:true, beats:8,
    scenesOff:[], danceOff:[], mirrorsOff:[]};
  // Sliders are whole percentages from 0 to these limits.
  static limits = {sensitivity:200, motion:200, glow:200, psychedelia:200, dancerShare:100};
  values = {...Settings.defaults};
  pending = false;

  // Choices lists the valid values, or list entries, of every setting without a limit.
  constructor(choices) {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(Settings.key)); } catch {}
    if (saved?.version!==Settings.version) return;
    for (const key in this.values) {
      const value = saved[key], limit = Settings.limits[key];
      if (Array.isArray(this.values[key])) {
        if (Array.isArray(value)) this.values[key] = choices[key].filter(name => value.includes(name));
      } else if (limit ? Number.isInteger(value) && value>=0 && value<=limit : choices[key].includes(value))
        this.values[key] = value;
    }
  }

  set(key,value) {
    if (this.values[key]===value) return;
    this.values[key] = value;
    this.pending = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(),300);
  }

  flush() {
    if (!this.pending) return;
    this.pending = false;
    try { localStorage.setItem(Settings.key,JSON.stringify({version:Settings.version,...this.values})); } catch {}
  }

  reset() {
    this.pending = false;
    this.values = {...Settings.defaults};
    try { localStorage.removeItem(Settings.key); } catch {}
  }
}
