// Numbers match mirrorPoint() in light.wgsl and the native renderer.
class Mirrors {
  static names = ['Auto','Left / right','Top / bottom','Four-way','Triad','Lotus','Sixfold','Octagon','Tiles','Off'];
  mode = 0;
  from = 6;
  current = 6;
  remaining = 4;
  elapsed = 0;
  blend = 1;

  select(choice,instant=false) {
    const n = Mirrors.names.length;
    this.mode = (choice+n)%n;
    let next = this.mode;
    if (!next) {
      do next = 1+Math.floor(Math.random()*(n-2)); while (next===this.current);
    }
    this.from = this.current;
    this.current = next;
    this.blend = instant || next===this.from ? 1 : 0;
    this.remaining = Math.random()<.5 ? 4 : 8;
    this.elapsed = 0;
  }

  advance(dt,beat,hold=false) {
    this.blend = Math.min(1,this.blend+dt/.62);
    if (this.mode) return;
    this.elapsed += dt;
    if (beat) --this.remaining;
    if (!hold && ((beat && this.remaining<=0) || this.elapsed>=9)) this.select(0);
  }
}
