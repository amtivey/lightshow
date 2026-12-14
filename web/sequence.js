// Refill each shuffled list independently, avoiding a repeat across the boundary.
class Shuffle {
  bag = [];
  first = true;

  pick(current,size,groups) {
    const contrasts = i => groups[i]!==groups[current];
    if (groups && !this.bag.some(contrasts)) this.bag.length=0;
    if (!this.bag.length) {
      for (let i=0;i<size;i++) if (!this.first || i!==current) this.bag.push(i);
      this.first = false;
      for (let i=this.bag.length-1;i>0;i--) {
        const j = Math.floor(Math.random()*(i+1));
        [this.bag[i],this.bag[j]] = [this.bag[j],this.bag[i]];
      }
      if (this.bag.at(-1)===current) {
        const last = this.bag.length-1;
        [this.bag[0],this.bag[last]] = [this.bag[last],this.bag[0]];
      }
    }
    if (groups) return this.bag.splice(this.bag.findLastIndex(contrasts),1)[0];
    return this.bag.pop();
  }
}

// Keep these groups aligned with the scene and palette order.
const families = [0,1,2,0,3,2,4,3,0,1,1,0,4,2,3,1];
const warmth = [0,1,2,2,1,1,2];

// Average the balance across a phrase so individual notes don't change the grade.
class Mood {
  bass=0;
  brightness=0;
  energy=0;
  pace=0;
  candidate='';
  held=0;
  cooldown=0;

  advance(dt,beat,levels,dynamics) {
    const [sub,low,body,mid,high,air]=levels;
    const total=sub+low+body+mid+high+air;
    const a=1-Math.exp(-dt/.85);
    const audible=total>.0004;
    this.bass+=a*((audible ? (sub+.65*low)/total : 0)-this.bass);
    this.brightness+=a*((audible ? (high+air+.28*mid)/total : 0)-this.brightness);
    this.energy+=a*((audible ? dynamics.intensity : 0)-this.energy);
    this.pace=this.pace*Math.exp(-dt/1.5)+(beat ? 1/1.5 : 0);
    this.cooldown=Math.max(0,this.cooldown-dt);
    const drop=dynamics.burst>.6;
    const next=drop ? 'Ember'
      : this.energy<.24 ? 'Midnight'
      : this.brightness>.35 ? 'Glacier'
      : this.bass>.42 && this.energy>.67 ? 'Ember'
      : this.bass>.34 ? 'Orchid'
      : this.pace>1.8 && this.energy>.52 ? 'Honey'
      : this.brightness>.16 || this.energy<.43 ? 'Tidal' : 'Honey';
    if (next!==this.candidate) {
      this.candidate=next;
      this.held=0;
    }
    this.held+=dt;
    if (drop || (!this.cooldown && this.held>.85 && (beat || next==='Midnight' || this.held>1.45))) return next;
  }
}

class SectionDetector {
  baseline = new Float32Array(6);
  rhythm = [];
  age = 0;
  silence = 0;
  evidence = 0;
  gap = 2;
  cooldown = 0;

  advance(levels,beat,dt) {
    this.cooldown = Math.max(0,this.cooldown-dt);
    this.gap += dt;
    let level=0, reference=0;
    for (let i=0;i<6;i++) {
      level+=levels[i];
      reference+=this.baseline[i];
    }
    if (level<.0004) {
      this.silence+=dt;
      this.evidence=0;
      return false;
    }
    const resumed=this.silence>=.9 && this.age>1.4;
    this.silence=0;
    let tempo=false;
    if (beat) {
      if (this.gap>=.2 && this.gap<=1.2) {
        this.rhythm.push(this.gap);
        if (this.rhythm.length>7) this.rhythm.shift();
        if (this.rhythm.length===7) {
          const older=this.rhythm.slice(0,4).sort((a,b)=>a-b);
          const newer=this.rhythm.slice(4).sort((a,b)=>a-b);
          const ratio=newer[1]/older[2];
          tempo=older[3]<1.18*older[0] && newer[2]<1.18*newer[0] && (ratio<.74 || ratio>1.35);
        }
      } else this.rhythm.length=0;
      this.gap=0;
    }
    let distance=0;
    for (let i=0;i<6;i++)
      distance+=.5*Math.abs(levels[i]/level-this.baseline[i]/Math.max(.0001,reference));
    const ratio=level/Math.max(.0001,reference);
    const changed=ratio>3.4 || ratio<.23 || distance>.57 ||
      (distance>.34 && (ratio>1.95 || ratio<.48));
    this.evidence=Math.max(0,this.evidence+(changed ? dt : -dt*2));
    const jump=this.cooldown<=0 && (resumed || tempo || (this.age>1.4 && this.evidence>=.28));
    if (jump || resumed) {
      this.age=this.silence=this.evidence=0;
      this.gap=2;
      this.rhythm.length=0;
      this.cooldown=2.5;
    }
    const alpha=dt/(Math.min(this.age,2.5)+dt+.000001);
    for (let i=0;i<6;i++) this.baseline[i]+=alpha*(levels[i]-this.baseline[i]);
    this.age+=dt;
    return jump;
  }
}

class Dynamics {
  intensity=.55;
  reference=.15;
  bassPeak=0;
  elapsed=0;
  dropAge=10;
  burst=0;

  advance(levels,dt) {
    // Match the level scale of the native FFT before automatic gain.
    const rms=2.2*Math.hypot(...levels);
    if (!this.elapsed && rms<.0004) return;
    this.elapsed+=dt;
    this.reference=Math.max(.085,rms,this.reference*Math.exp(-dt/22));
    const target=Math.min(1,1.55*rms/this.reference)**.75;
    this.intensity+=(target-this.intensity)*(1-Math.exp(-dt/(target>this.intensity ? .055 : .36)));
    const low=2.2*Math.hypot(levels[0],.55*levels[1]);
    this.dropAge+=dt;
    if (this.elapsed>1.1 && this.dropAge>1.8 && low>.31*this.reference &&
        low>.53*rms && low>2.15*this.bassPeak) this.dropAge=0;
    this.bassPeak=Math.max(low,this.bassPeak*Math.exp(-dt/1.45));
    this.burst=(1-Math.exp(-this.dropAge/.026))*Math.exp(-this.dropAge/.62);
  }

  get drive() { return .08+1.13*this.intensity+.33*this.burst; }
}

class Sequence {
  dynamics=new Dynamics();
  mood=new Mood();
  colorMode='shuffle';
  colorProgress=1;
  sections = new SectionDetector();
  scene = 0;
  palette = 0;
  sceneBag = new Shuffle();
  paletteBag = new Shuffle();
  interval = 8;
  cycle = true;
  period = .5;
  progress = 1;
  duration = 1;
  paused = false;

  constructor(sceneCount,colors) {
    this.palettes = colors;
    this.colors = colors[0].map(stop => stop.slice());
    this.weights = Array(sceneCount).fill(0);
    this.weights[0] = 1;
    this.restart();
  }

  restart() {
    this.count = 0;
    this.intervals = [];
    this.sinceBeat = 2;
    this.anchored = false;
  }

  changePalette(palette,seconds) {
    this.startColors=this.colors.map(stop=>stop.slice());
    this.palette=palette;
    this.colorDuration=seconds;
    this.colorProgress=this.paused ? 1 : 0;
    this.fadeColors(0);
  }

  fadeColors(dt) {
    const u=this.colorProgress=Math.min(1,this.colorProgress+dt/this.colorDuration);
    const amount=u*u*(3-2*u);
    const target=this.palettes[this.palette];
    for (let i=0;i<this.colors.length;i++) for (let j=0;j<3;j++)
      this.colors[i][j]=this.startColors[i][j]*(1-amount)+target[i][j]*amount;
  }

  transition(scene,palette,seconds=this.period*2) {
    // Start from the current mix, even if a manual choice interrupts a fade.
    this.startWeights = this.weights.slice();
    this.scene = scene;
    if (palette!==this.palette) this.changePalette(palette,seconds);
    this.progress = this.paused ? 1 : 0;
    this.duration = seconds;
    this.fade(0);
  }

  fade(dt) {
    const u = this.progress = Math.min(1,this.progress+dt/this.duration);
    const amount = u*u*(3-2*u);
    const mix = (a,b) => a*(1-amount)+b*amount;
    for (let i=0;i<this.weights.length;i++)
      this.weights[i] = mix(this.startWeights[i],i===this.scene ? 1 : 0);
  }

  nextPalette(groups) {
    return this.colorMode==='shuffle' ? this.paletteBag.pick(this.palette,this.palettes.length,groups) : this.palette;
  }

  advance(dt,beat,levels) {
    if (this.paused) return false;
    if (levels) this.dynamics.advance(levels,dt);
    if (this.colorProgress<1) this.fadeColors(dt);
    if (this.progress<1) this.fade(dt);
    this.sinceBeat += dt;
    if (levels && this.sections.advance(levels,beat,dt) && this.cycle) {
      this.transition(this.sceneBag.pick(this.scene,this.weights.length,families),
                      this.nextPalette(warmth),Math.max(.18,Math.min(.42,this.period*.65)));
      this.restart();
      this.anchored=true;
      if (this.mirror?.mode===0) {
        const radial=this.mirror.current>=4 && this.mirror.current<=7;
        this.mirror.select(radial ? 1+Math.floor(Math.random()*3) : 4+Math.floor(Math.random()*4));
        this.mirror.mode=0;
      }
      return true;
    }
    if (!beat) return false;
    if (this.sinceBeat>1.5) this.restart();
    // Median spacing rejects stray hits and missed beats.
    if (this.sinceBeat>=.20 && this.sinceBeat<=1.20) {
      this.intervals.push(this.sinceBeat);
      if (this.intervals.length>5) this.intervals.shift();
      const sorted = this.intervals.slice().sort((a,b)=>a-b);
      this.period = sorted[Math.floor(sorted.length/2)];
    }
    this.sinceBeat = 0;
    if (!this.cycle) return false;
    if (!this.anchored) { this.anchored = true; return false; }
    if (++this.count < this.interval) return false;
    this.count = 0;
    this.transition(this.sceneBag.pick(this.scene,this.weights.length),this.nextPalette());
    return true;
  }

  get holdMirrors() {
    return this.dynamics.intensity<.24 || this.progress<1 || (this.cycle && this.sinceBeat<1.5 && this.count>=this.interval-2);
  }
}
