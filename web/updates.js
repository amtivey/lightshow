// Compares the build of this page with the published one in version.json.
class Updates {
  static key = 'luma.updates';
  latest = null; // The published version, if it isn't this page's build.
  answered = []; // Builds that got Later or Refresh in this session.

  constructor(build,changed) {
    this.build = build;
    this.changed = changed;
    this.stamped = !!build && build!=='dev';
    try { this.answered = (sessionStorage.getItem(Updates.key) || '').split(' ').filter(b => b && b!==build); } catch {}
  }

  get offered() { return !!this.latest && !this.answered.includes(this.latest.build); }

  async check() {
    if (!this.stamped || this.checking || document.hidden) return;
    this.checking = true;
    try {
      const response = await fetch('version.json',{cache:'no-store',signal:AbortSignal.timeout(30000)});
      const {version,build} = await response.json();
      if (response.ok && typeof version==='string' && version.trim() &&
          typeof build==='string' && /^\S+$/.test(build) && build!=='dev') {
        const known = this.latest?.build;
        this.latest = build===this.build ? null : {version,build};
        if (this.latest?.build!==known) this.changed();
      }
    } catch {} // Offline, opened from disk, or a damaged file. The next check tries again.
    this.checking = false;
  }

  // Stops offering this build, even if a refresh brings back the old page.
  answer() {
    if (!this.offered) return;
    this.answered.push(this.latest.build);
    try { sessionStorage.setItem(Updates.key,this.answered.join(' ')); } catch {}
    this.changed();
  }
}
