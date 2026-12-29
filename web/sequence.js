// Refill each shuffled list independently, avoiding a repeat across the boundary.
class Shuffle {
  bag = [];
  first = true;

  // Without a list of what is on, everything is.
  pick(current,size,groups,on) {
    const contrasts = i => groups[i]!==groups[current];
    if (groups && !this.bag.some(contrasts)) this.bag.length=0;
    if (!this.bag.length) {
      for (let i=0;i<size;i++)
        if ((!on || on.includes(i)) && (!this.first || i!==current)) this.bag.push(i);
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
    // If no group contrasts, the index is -1, which takes the last one.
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
    // Keep the original web scale for scene and colour dynamics.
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

const DANCE={
  LOUD_ENTER:.08, LOUD_EXIT:.055, RELATIVE_ENTER:.25, RELATIVE_EXIT:.17,
  QUIET_HOLD:.8, KICK_PEAK:.09,
  TEMPO_MIN:1.4, TEMPO_MAX:2.65, TEMPO_SLACK:.05, TEMPO_STEP:1.015, TEMPO_KEEP:1.25,
  HITS_MIN:8, HITS_KEPT:13, GRID_ENTER:.80, GRID_EXIT:.55,
  COVER_ENTER:.64, COVER_EXIT:.56, COVER_WINDOW:.17, LOST_BEATS:2.5, FADE_OUT:.6
};

class DanceRhythm {
  clock=0;
  hits=[];
  quiet=10;
  pending=0;
  onset=0;
  tempo=2;
  active=false;
  get period() { return 1/this.tempo; }
  close() { this.active=false; this.hits.length=0; }

  // Fit an eighth-note grid only on hits. Aligned phases give a grid score near 1.
  measure() {
    const hits=this.hits, D=DANCE;
    if(hits.length<D.HITS_MIN) return 0;
    const slack=this.active ? D.TEMPO_SLACK : 0;
    const needGrid=this.active ? D.GRID_EXIT : D.GRID_ENTER;
    const needCover=this.active ? D.COVER_EXIT : D.COVER_ENTER;
    let best=1, tempo=0, kept=false;
    for(let f=D.TEMPO_MIN*(1-slack);f<=D.TEMPO_MAX*(1+slack);f*=D.TEMPO_STEP) {
      let x=0,y=0;
      for(const t of hits) {
        const p=4*Math.PI*f*(t-hits[0]);
        x+=Math.cos(p);
        y+=Math.sin(p);
      }
      const grid=Math.hypot(x,y)/hits.length;
      if(grid<needGrid) continue;
      // Either half can be the beat. Count distinct beats so slow pulses can't double up.
      const phase=Math.atan2(y,x)/(4*Math.PI);
      let covered=0;
      for(let side=0;side<=.5;side+=.5) {
        let count=0,last=-1;
        for(const t of hits) {
          const beat=(t-hits[0])*f-phase+side, k=Math.round(beat);
          if(Math.abs(beat-k)<D.COVER_WINDOW && k!==last) { count++; last=k; }
        }
        covered=Math.max(covered,count);
      }
      const cover=covered/((hits.at(-1)-hits[0])*f+1);
      const score=Math.min(grid/needGrid,cover/needCover);
      // The hold range can fit a beat and its half. Stay near the current tempo while it passes.
      const near=this.active && Math.max(f/this.tempo,this.tempo/f)<D.TEMPO_KEEP;
      if(score<1 || (kept && !near)) continue;
      if(score>=best || (near && !kept)) { best=score; tempo=f; kept=near; }
    }
    return tempo;
  }

  advance(dt,beat,level,reference) {
    const D=DANCE, active=this.active;
    this.clock+=dt;
    const loud=level>=Math.max(active ? D.LOUD_EXIT : D.LOUD_ENTER,
                               reference*(active ? D.RELATIVE_EXIT : D.RELATIVE_ENTER));
    this.quiet=loud ? 0 : this.quiet+dt;
    // Allow a kick to peak after detection, but time it from the onset.
    if(beat) { this.pending=D.KICK_PEAK; this.onset=this.clock; }
    if(this.pending>0 && loud) {
      this.pending=0;
      this.hits.push(this.onset);
      if(this.hits.length>D.HITS_KEPT) this.hits.shift();
      const tempo=this.measure();
      if(tempo) { this.tempo=tempo; this.active=true; }
      else if(active) this.close();
    }
    this.pending=Math.max(0,this.pending-dt);
    const lost=D.LOST_BEATS/(this.active ? this.tempo : D.TEMPO_MIN);
    if(this.quiet>=D.QUIET_HOLD || (this.hits.length && this.clock-this.hits.at(-1)>=lost)) this.close();
  }
}

class DanceDirector {
  mode=0;
  phase=0;
  opacity=0;
  groove=0;
  peak=0;
  last=0;
  pendingDrop=0;
  leaving=false; // No mode was on at the last pick.

  // Return the next mode that is on, or 0 if none are. Keep on in panel order.
  pick(drop,intensity,on) {
    const modes=drop ? [4,3,4,2] : intensity<.48 ? [5,1] : [2,3,5,2,1,5];
    // Skip the last pick so that no mode comes up twice in a row.
    const fits=mode=>on.includes(mode) && mode!==this.last;
    if(!modes.some(fits)) return on.find(mode=>mode>this.last) ?? on[0] ?? 0;
    let mode;
    do mode=modes[(drop ? this.peak++ : this.groove++)%modes.length];
    while(!fits(mode));
    return mode;
  }

  advance(dt,period,d,active,dancerShare=0.5,selection=6,on=[1,2,3,4,5]) {
    const beats=dt/period;
    this.pendingDrop=d.elapsed>0 && d.dropAge===0 ? 1.5 : Math.max(0,this.pendingDrop-dt);
    const drop=active && this.pendingDrop>0;
    if(drop) this.pendingDrop=0;
    if(!active || !selection || dancerShare<=0) {
      this.phase=0;
      this.opacity=Math.max(0,this.opacity-dt/DANCE.FADE_OUT);
      if(!this.opacity || !selection || dancerShare<=0) this.mode=this.opacity=0;
      return false;
    }
    // Keep short appearances legible even near the Patterns end of the slider.
    const duration=Math.max(4,16*dancerShare);
    const cycle=duration/dancerShare;
    this.phase+=beats;
    const restart=this.phase>=cycle || (drop && dancerShare>=.5);
    if(restart) this.phase=0;
    if(this.phase<duration) {
      if(selection!==6) {
        this.mode=selection;
        this.leaving=false;
      } else if(drop ? this.mode!==3 || !on.includes(3) : !this.mode || restart) {
        const next=this.pick(drop,d.intensity,on);
        this.leaving=!next;
        if(next) this.mode=this.last=next;
      }
    }
    const showing=this.phase<duration && !this.leaving;
    if(showing) {
      this.opacity=Math.min(1,this.opacity+beats*(drop ? 5 : 1.5));
    } else {
      this.opacity=Math.max(0,this.opacity-beats*1.5);
      if(!this.opacity) this.mode=0;
    }
    return drop && showing;
  }
}

// Read the same dance clock through short, beat-relative edits. The master
// clock keeps running so all three performers leave the edit in sync.
class DanceEffects {
  age=10;
  reverse=false;
  nextReverse=false;
  trail=0;
  blur=0;
  start=0;

  // Sample the edited timeline for both the dancer and its afterimages.
  sample(clock,lag=0) {
    const age=this.age-lag;
    if (age<0 || age>=1) return clock-lag;
    return this.start+(this.reverse ? -age : age%.25);
  }

  advance(dt,period,beat,d,levels,clock) {
    this.age+=dt/period;
    const drop=d.elapsed>0 && d.dropAge===0;
    const accent=beat && d.intensity>.58 && this.age>=3.7;
    if (drop || accent) {
      this.start=clock;
      this.reverse=!drop && this.nextReverse;
      this.nextReverse=!this.reverse;
      this.age=0;
    }
    const high=levels ? Math.min(1,2.2*(levels[4]+levels[5])/d.reference*5) : 0;
    const pulse=beat ? d.intensity : 0;
    this.trail=Math.min(1,Math.max(this.trail*Math.exp(-dt*3.6),d.burst,
      .7*pulse,Math.max(0,d.intensity-.48)*.68));
    const target=Math.min(1,d.burst*.82+high*d.intensity*.76+.25*pulse);
    this.blur+=(target-this.blur)*(1-Math.exp(-dt*(target>this.blur ? 27 : 7)));
  }
}

// Clip IDs follow the left-to-right order of the independent formation.
class DanceCast {
  mode=0;
  solo=1;
  previous=1;
  morph=0;
  rotation=0;
  soloBag=new Shuffle();
  soloBeats=0;
  popPhrase=-1;
  rippleBag=new Shuffle();
  ripple=-1;
  tileSync=0;
  tileDancer(slot,previous=false) {
    const phrase=this.popPhrase-(previous ? 1 : 0);
    return ((previous ? this.previous : this.solo)+(phrase%2===0 ? slot : 0))%3;
  }
  get tileScale() {
    return this.mode===3 && this.popPhrase%3===0 ? [2,4,8,4,2][this.soloBeats-3] ?? 1 : 1;
  }
  together=0;
  skipDrop=false;

  enter(mode) {
    if (mode===this.mode) return;
    this.mode=mode;
    this.tileSync=0;
    this.together=0;
    this.rotation=this.morph=0;
    this.soloBeats=0;
    if (mode===1 || mode===3 || mode===5) this.shuffleSolo();
    this.morph=0;
  }

  shuffleSolo() {
    if(this.mode===3) {
      this.popPhrase=(this.popPhrase+1)%6;
      this.ripple=this.rippleBag.pick(this.ripple,6);
    }
    this.previous=this.solo;
    this.solo=this.soloBag.pick(this.soloBag.first ? -1 : this.solo,3);
    this.morph=.42;
    this.soloBeats=0;
  }

  advance(mode,beats,beat,drop) {
    const entered=mode!==this.mode;
    this.enter(mode);
    this.morph=Math.max(0,this.morph-beats);
    if (mode===1 || mode===3 || mode===5) {
      if (!entered && beat && ++this.soloBeats===16) this.shuffleSolo();
      if(mode===3) {
        this.tileSync=drop ? 3 : Math.max(0,this.tileSync-beats);
        if(this.tileSync>0) this.morph=0;
      }
    } else if (mode===4) {
      const before=this.together;
      this.together=Math.max(0,before-beats);
      if (before>1 && this.together<=1) this.rotation=(this.rotation+1)%3;
      if (drop) {
        if (!this.skipDrop && this.together===0) this.together=8;
        this.skipDrop=!this.skipDrop;
      }
    }
  }
}

class Sequence {
  motion=1;
  sensitivity=1;
  glow=1;
  psychedelia=1;
  get danceStrength() { return this.psychedelia*this.sensitivity; }
  get danceBlur() { return Math.min(1,this.danceFX.blur*this.danceStrength); }
  get danceTrail() { return Math.min(1,this.danceFX.trail*this.danceStrength*this.glow); }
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
  dancers = 6; // Auto
  // What shuffle and Auto may pick. The constructor turns on every scene.
  danceOn = [1,2,3,4,5];
  mirrorsOn; // All until set.
  dancerShare = .5;
  rhythm = new DanceRhythm();
  director = new DanceDirector();
  danceFX = new DanceEffects();
  cast = new DanceCast();
  // Cycle the three brighter stops behind the dark silhouettes. Read both
  // endpoints from the live palette so its own fade can run independently.
  lightFrom=2;
  lightTo=2;
  lightProgress=1;
  lightMix=[0,0,0];
  get danceLight() {
    const u=this.lightProgress, t=u*u*(3-2*u);
    const from=this.colors[this.lightFrom], to=this.colors[this.lightTo];
    for(let i=0;i<3;i++) this.lightMix[i]=from[i]*(1-t)+to[i]*t;
    return this.lightMix;
  }
  get danceMode() { return this.dancers===6 ? this.director.mode : this.dancers; }
  get danceOpacity() { return this.dancers && this.dancerShare>0 ? this.director.opacity : 0; }
  danceBeat = 0;
  danceRate = 2;
  progress = 1;
  duration = 1;
  paused = false;

  constructor(sceneCount,colors) {
    this.palettes = colors;
    this.colors = colors[0].map(stop => stop.slice());
    this.weights = Array(sceneCount).fill(0);
    this.weights[0] = 1;
    this.scenesOn = [...this.weights.keys()];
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

  // Change to another scene that is on. Without one, only the colours change.
  shuffleScene(groups,tones,seconds=this.period*2) {
    const scene = this.scenesOn.some(i => i!==this.scene) ?
      this.sceneBag.pick(this.scene,this.weights.length,groups,this.scenesOn) : this.scene;
    const palette = this.nextPalette(tones);
    if (scene!==this.scene) this.transition(scene,palette,seconds);
    else if (palette!==this.palette) this.changePalette(palette,seconds);
  }

  advance(dt,beat,levels) {
    if (this.paused) return false;
    if (levels) this.dynamics.advance(levels,dt);
    if (this.colorProgress<1) this.fadeColors(dt);
    if (this.progress<1) this.fade(dt);
    // Measure both the raw level and its reference on the native FFT scale, before gain.
    this.rhythm.advance(dt,beat,levels ? 3.14*Math.hypot(...levels) : 0,3.14/2.2*this.dynamics.reference);
    this.lightProgress=Math.min(1,this.lightProgress+dt/.8);
    if(beat && this.rhythm.quiet===0 && this.lightProgress===1) {
      this.lightFrom=this.lightTo;
      this.lightTo=this.lightTo===4 ? 2 : this.lightTo+1;
      this.lightProgress=0;
    }
    const dancePeriod=this.rhythm.period;
    const danceDrop=this.director.advance(dt,dancePeriod,this.dynamics,this.rhythm.active,this.dancerShare,this.dancers,this.danceOn);
    if (this.motion>0) this.cast.advance(this.danceMode,dt/dancePeriod,beat,danceDrop);
    else this.cast.enter(this.danceMode);
    // Ease into tempo changes. Never jump to a different pose on a kick.
    let rate=this.rhythm.tempo;
    rate*=.65+.58*this.dynamics.intensity+.42*this.dynamics.burst;
    if (beat) rate+=.42*(Math.round(this.danceBeat)-this.danceBeat);
    this.danceRate+=(rate-this.danceRate)*(1-Math.exp(-dt*6));
    if(this.rhythm.active || this.director.opacity>0) this.danceBeat+=dt*this.danceRate*this.motion;
    this.danceFX.advance(dt,dancePeriod,beat,this.dynamics,levels,this.danceBeat);
    this.sinceBeat += dt;
    if (levels && this.sections.advance(levels,beat,dt) && this.cycle) {
      this.shuffleScene(families,warmth,Math.max(.18,Math.min(.42,this.period*.65)));
      this.restart();
      this.anchored=true;
      if (this.mirror?.mode===0) {
        const radial=this.mirror.current>=4 && this.mirror.current<=7;
        this.mirror.select(0,false,this.mirrorsOn,radial ? [1,3] : [4,5,6,7]);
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
    this.shuffleScene();
    return true;
  }

  get holdMirrors() {
    return this.dynamics.intensity<.24 || this.progress<1 || (this.cycle && this.sinceBeat<1.5 && this.count>=this.interval-2);
  }
}
