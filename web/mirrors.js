// Numbers match mirrorPoint() in light.wgsl and the native renderer.
class Mirrors {
  static names = ['Auto','Left / right','Four-way','Triad','Lotus','Sixfold','Octagon','Tiles','Off'];
  static ids = [0,1,3,4,5,6,7,8,9];
  static auto = Mirrors.ids.slice(1,-1); // Everything Auto may pick.
  mode = 0;
  from = 6;
  current = 6;
  remaining = 4;
  elapsed = 0;
  blend = 1;

  // Pick another mirror that is on, a preferred one if possible. With none on, show no mirror.
  pick(on=Mirrors.auto,preferred=[]) {
    const others = on.filter(id => id!==this.current);
    const best = others.filter(id => preferred.includes(id));
    const list = best.length ? best : others;
    if (list.length) return list[Math.floor(Math.random()*list.length)];
    return on.length ? this.current : 9;
  }

  select(choice,instant=false,on,preferred) {
    const n = Mirrors.names.length;
    this.mode = (choice+n)%n;
    const next = Mirrors.ids[this.mode] || this.pick(on,preferred);
    // Staying on the same mirror lets a running fade finish.
    if (instant || next!==this.current) {
      this.from = this.current;
      this.current = next;
      this.blend = instant ? 1 : 0;
    }
    this.remaining = Math.random()<.5 ? 4 : 8;
    this.elapsed = 0;
  }

  advance(dt,beat,hold=false,on) {
    this.blend = Math.min(1,this.blend+dt/.62);
    if (this.mode) return;
    this.elapsed += dt;
    if (beat) --this.remaining;
    if (!hold && ((beat && this.remaining<=0) || this.elapsed>=9)) this.select(0,false,on);
  }
}
