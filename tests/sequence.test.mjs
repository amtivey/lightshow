import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = file => readFileSync(new URL('../web/'+file,import.meta.url),'utf8');
const {Sequence,colors} = runInNewContext(source('sequence.js')+'\n'+source('gpu.js')+
  '\n({Sequence, colors:Object.values(palettes)})');

test('Manual and automatic mirrors skip the single top/bottom reflection',()=>{
  const Mirrors=runInNewContext(source('mirrors.js')+'\nMirrors');
  const mirror=new Mirrors();
  const expected=[1,3,4,5,6,7,8,9];
  assert.equal(Mirrors.names.length,expected.length+1);
  for(const id of expected) {
    mirror.select(mirror.mode+1,true);
    assert.equal(mirror.current,id);
  }
  for(let i=0;i<100;i++) {
    mirror.select(0);
    assert.ok(expected.includes(mirror.current) && mirror.current!==9);
    assert.notEqual(mirror.current,mirror.from);
  }
  const show=new Sequence(16,colors);
  show.mirror=mirror;
  show.sections.advance=()=>true;
  for(let i=0;i<100;i++) {
    show.advance(.5,true,[.2,0,0,0,0,0]);
    const radial=mirror.from>=4 && mirror.from<=7;
    assert.ok((radial ? [1,3] : [4,5,6,7]).includes(mirror.current));
  }
});

test('Mood follows sustained tone and energy, with an immediate override for drops',()=>{
  for (const [band,intensity,expected] of [[3,.09,'Midnight'],[3,.33,'Tidal'],[0,.5,'Orchid'],
    [0,.9,'Ember'],[2,.65,'Honey'],[5,.75,'Glacier']]) {
    const show=new Sequence(16,colors);
    const levels=[0,0,0,0,0,0];
    levels[band]=.05;
    const d={intensity,burst:0};
    let result;
    for(let i=0;i<500;i++) result=show.mood.advance(.01,i%50===0,levels,d);
    assert.equal(result,expected);
    show.mood.cooldown=2;
    assert.equal(show.mood.advance(.01,true,levels,d),undefined);
    assert.equal(show.mood.advance(.01,true,levels,{...d,burst:.8}),'Ember');
  }
});

test('Scene changes leave fixed colours and ongoing mood fades alone',()=>{
  for (const mode of ['manual','mood']) {
    const show=new Sequence(16,colors);
    show.colorMode=mode;
    show.changePalette(4,2);
    show.interval=1;
    for(let i=0;i<4;i++) show.advance(.5,true);
    assert.notEqual(show.scene,0);
    assert.equal(show.palette,4);
    assert.deepEqual(show.colors,colors[4]);
  }
});

test('Quiet sections settle, a returning bass line bursts once and regular kicks stay steady',()=>{
  const show=new Sequence(16,colors);
  show.cycle=false;
  const play=(bass,mid)=>show.advance(.01,false,[bass,0,0,mid,0,0]);
  for(let i=0;i<200;i++) play(0,.001);
  assert.ok(show.dynamics.intensity<.1 && show.holdMirrors);
  for(let i=0;i<100;i++) play(0,.025);
  assert.ok(show.dynamics.intensity>.5 && show.dynamics.burst<.01);
  for(let i=0;i<400;i++) {
    play(i%50<12 ? .15 : 0,.025);
    if (i===10) assert.ok(show.dynamics.intensity>.9 && show.dynamics.burst>.7);
    if (i>=180) assert.ok(show.dynamics.burst<.1);
  }
});

test('Strong section changes preempt the count, ignore isolated hits and respect manual mode',()=>{
  for (const kind of ['level','balance','return','tempo','manual']) {
    const show=new Sequence(16,colors);
    show.interval=32;
    show.cycle=kind!=='manual';
    const play=(level,beat,band=0)=>{
      const levels=new Float32Array(6);
      levels[band]=level;
      return show.advance(.01,beat,levels);
    };
    for (let i=0;i<400;i++) assert.equal(play(i%50<8 ? .7 : .1,i%50===0),false);
    let jumps=0;
    for(let i=0;i<180;i++) {
      const volume=kind==='level' ? .005 : kind==='return' && i<110 ? 0 : .1;
      const treble=kind==='balance' || kind==='manual';
      if (play(volume,kind==='tempo' && i%30===0,treble ? 5 : 0)) jumps++;
    }
    assert.equal(jumps,kind==='manual'?0:1,kind);
    if (jumps) {
      assert.ok(![0,3,8,11].includes(show.scene));
      assert.notEqual(show.palette,0);
      assert.ok(show.duration<=.42);
    }
  }
});

test('Scene and palette shuffle cover their lists without consecutive repeats', () => {
  for (const interval of [8,16,32]) {
    const show = new Sequence(16,colors);
    show.interval = interval;
    const scenes = new Set([show.scene]), palettes = new Set([show.palette]);
    assert.equal(show.advance(.5,true),false);
    for (let i=1; i<40; i++) {
      const before = [show.scene,show.palette];
      for (let j=1; j<interval; j++) assert.equal(show.advance(.5,true),false);
      assert.equal(show.advance(.5,true),true);
      assert.notEqual(before[0],show.scene);
      assert.notEqual(before[1],show.palette);
      if (i<16) scenes.add(show.scene);
      if (i<colors.length) palettes.add(show.palette);
    }
    assert.equal(scenes.size,16);
    assert.equal(palettes.size,colors.length);
  }
});

test('Two-beat fades track tempo, preserve light and freeze when paused', () => {
  for (const period of [.25,.5,.75]) {
    const show = new Sequence(4,colors);
    for (let i=0; i<9; i++) show.advance(period,true);
    assert.equal(show.weights[0],1);
    assert.equal(show.holdMirrors,true);
    assert.equal(show.duration,2*period);
    show.advance(period,true);
    assert.equal(show.weights[0],.5);
    assert.equal(show.weights[show.scene],.5);
    assert.equal(show.colors[1][0],(colors[0][1][0]+colors[show.palette][1][0])/2);
    show.paused=true;
    show.advance(period,true);
    assert.equal(show.progress,.5);
    show.paused=false;
    show.advance(period,true);
    assert.equal(show.weights[show.scene],1);
    assert.deepEqual(show.colors,colors[show.palette]);
  }
});

test('Changing selection mid-fade starts at the visible mix and disabling shuffle holds the choice', () => {
  const show = new Sequence(4,colors);
  show.transition(1,2);
  show.advance(.35,false);
  const weights = show.weights.slice(), stops = show.colors.map(c=>c.slice());
  show.transition(2,3);
  assert.deepEqual(show.weights,weights);
  assert.deepEqual(show.colors,stops);
  show.cycle = false;
  for (let i=0;i<40;i++) show.advance(.5,true);
  assert.equal(show.scene,2);
  assert.equal(show.palette,3);
  assert.equal(show.weights[2],1);
});

test('Default Auto at 50% waits for a beat and starts without user input',()=>{
  const show=new Sequence(16,colors);
  assert.equal(show.dancers,6);
  assert.equal(show.dancerShare,.5);
  assert.equal(show.danceOpacity,0);
  for(let i=0;i<240;i++) show.advance(1/60,i%30===0,[.1,0,0,0,0,0]);
  assert.ok(show.danceMode>0 && show.danceOpacity>0);
});

test('Dancers ease into faster music, advance through kicks and freeze on pause',()=>{
  const show=new Sequence(16,colors);
  show.cycle=false;
  show.dancers=1;
  show.dynamics.intensity=.1;
  for(let i=0;i<120;i++) show.advance(1/60,i%30===0);
  const quiet=show.danceBeat;
  assert.equal(quiet,0);
  show.dynamics.intensity=1;
  const levels=[.1,0,0,0,0,0];
  for(let i=0;i<240;i++) show.advance(1/60,i%30===0,levels);
  for(let i=0;i<120;i++) {
    const before=show.danceBeat;
    show.advance(1/60,i%30===0,levels);
    assert.ok(show.danceBeat>before && show.danceBeat-before<.07);
  }
  const loud=show.danceBeat-quiet;
  assert.ok(loud>3);
  show.paused=true;
  const frozen=show.danceBeat;
  show.advance(.5,true);
  assert.equal(show.danceBeat,frozen);
});

test('All three traced performances decode into closed paths and wrap in either direction',()=>{
  const {studioFrames,stageFrames,windowFrames,silhouette}=runInNewContext(
    source('dance.js')+'\n'+source('pose.js')+'\n'+source('window.js')+'\n;({studioFrames,stageFrames,windowFrames,silhouette})');
  function draw(frames,beat,motion=0) {
    const points=[];
    function point(x,y) {
      const stage=frames===stageFrames;
      const zoom=stage ? 1.56 : 1.44;
      const top=(zoom-1)*(stage ? -172 : -72);
      assert.ok(Math.abs(x-180)<(stage ? 192 : 207) && y*zoom+top>9 && y<540);
      points.push([x,y]);
    }
    const ctx={beginPath(){},moveTo:point,lineTo:point,closePath(){},
      fill(rule){ assert.equal(rule,'evenodd'); }};
    silhouette(ctx,frames,beat,motion);
    return points;
  }
  for (const frames of [studioFrames,stageFrames,windowFrames]) {
    assert.ok(frames.length>400);
    frames.forEach((path,i)=>{
      for(const contour of path.split('.')) assert.match(contour,/^(?:[a-zA-Z0-9+/]{6}){3,}$/);
      for (const amount of [-1,1]) assert.ok(draw(frames,16*(i+.5)/frames.length,amount).length>20);
    });
    assert.deepEqual(draw(frames,-.24),draw(frames,15.76));
    assert.deepEqual(draw(frames,0),draw(frames,16));
  }
  assert.equal(new Set([studioFrames,stageFrames,windowFrames].map(frames=>JSON.stringify(draw(frames,0)))).size,3);
});

// Play a passage at 60 fps. Levels are on the native scale, before automatic gain.
function passage(show,seconds,bpm,peak=.4,between=.15) {
  const levels=[0,0,0,0,0,0], changes=[];
  let last=-Infinity, next=bpm ? 0 : Infinity;
  for(let i=0;i<seconds*60;i++) {
    const beat=i===Math.round(next);
    if(beat) { last=i; next+=3600/bpm; }
    levels[0]=(i-last<.12*60 ? peak : between)/3.14;
    const active=show.rhythm.active;
    show.advance(1/60,beat,levels);
    if(show.rhythm.active!==active) changes.push(i/60);
  }
  return changes;
}

test('Faint beats, ambient sound and silence never bring dancers on in any mode',()=>{
  for(let dancers=1;dancers<=6;dancers++) {
    const show=Object.assign(new Sequence(16,colors),{dancers,dancerShare:1});
    for(const [bpm,peak,between] of [[120,.04,.02],[120,.075,.03],[0,0,.2],[0,0,0]]) {
      assert.deepEqual(passage(show,15,bpm,peak,between),[]);
      assert.equal(show.danceOpacity,0);
    }
  }
});

test('Eight steady hits open the gate without flicker in Auto and every manual mode',()=>{
  for(let dancers=1;dancers<=6;dancers++) {
    const show=Object.assign(new Sequence(16,colors),{dancers,dancerShare:1});
    assert.deepEqual(passage(show,30,120),[3.5]);
    assert.ok(Math.abs(show.rhythm.tempo*60-120)<2);
    assert.equal(show.danceOpacity,1);
    assert.equal(show.dancers,dancers);
  }
});

test('Slow beats are not doubled, but fast hits count at half speed',()=>{
  for(const bpm of [60,75,80,84,159,174,240]) {
    const show=Object.assign(new Sequence(16,colors),{dancerShare:1});
    const changes=passage(show,30,bpm,.4,bpm===84 ? 0 : .15);
    if(bpm<84) assert.deepEqual(changes,[]);
    else {
      assert.equal(changes.length,1,bpm+' BPM');
      assert.ok(Math.abs(changes[0]-7*60/bpm)<.1);
      assert.ok(Math.abs(show.rhythm.tempo*60-(bpm>159 ? bpm/2 : bpm))<3);
    }
  }
});

test('Dancers never switch between full and half speed on a steady beat',()=>{
  for(const bpm of [159,163,164,166]) {
    const show=Object.assign(new Sequence(16,colors),{dancerShare:1}), {rhythm}=show;
    const advance=rhythm.advance.bind(rhythm);
    let jumps=0;
    rhythm.advance=(...args)=>{
      const {active,tempo}=rhythm;
      advance(...args);
      if(active && rhythm.active && Math.max(rhythm.tempo/tempo,tempo/rhythm.tempo)>1.25) jumps++;
    };
    assert.equal(passage(show,60,bpm).length,1,bpm+' BPM');
    assert.equal(jumps,0,bpm+' BPM');
  }
});

test('Level and reference both use the native scale',()=>{
  const level=new Sequence(16,colors);
  assert.deepEqual(passage(level,10,120,.085,.03),[3.5]);
  const reference=new Sequence(16,colors);
  passage(reference,1,0,0,.4);
  assert.deepEqual(passage(reference,10,120,.09,.03),[6]);
});

test('Silence closes the gate after 0.8 s, before the missing hits do',()=>{
  const show=new Sequence(16,colors);
  passage(show,15,84);
  // Stop just after a kick, when 2.5 missing beats would take about 1.7 s more.
  passage(show,.1,84);
  assert.equal(show.rhythm.active,true);
  const closed=passage(show,3,0,0,0);
  assert.equal(closed.length,1);
  assert.ok(Math.abs(closed[0]-.8)<.05);
});

test('A breakdown clears the hit history and a tempo change must qualify again',()=>{
  const show=Object.assign(new Sequence(16,colors),{dancerShare:1});
  passage(show,15+1/60,120); // Include the last kick at 15 s.
  const lost=passage(show,8,0,0,.2);
  assert.equal(lost.length,1);
  assert.ok(Math.abs(lost[0]-1.25)<.1);
  assert.equal(show.danceOpacity,0);
  assert.deepEqual(passage(show,15,120),[3.5]);
  assert.deepEqual(passage(show,15,100),[3.6,8.4]);
  const slow=new Sequence(16,colors);
  passage(slow,15,120);
  // With a kick exactly at the switch, the grid still covers 13 of 23 beats at 10 s.
  assert.deepEqual(passage(slow,15,60),[11]);
});

test('The gate times late peaks from onset, tolerates missing beats and rejects late noise',()=>{
  for(const delay of [5,6]) {
    const rhythm=new Sequence(16,colors).rhythm;
    for(let i=0;i<600;i++) {
      const kick=Math.floor(i/30)%4!==3;
      rhythm.advance(1/60,kick && i%30===0,kick && i%30<delay ? 0 : .15,.4);
      assert.equal(rhythm.active,delay===5 && i>=270+delay);
      if(i===270+delay && delay===5) assert.ok(Math.abs(rhythm.clock-rhythm.hits.at(-1)-delay/60)<1e-9);
    }
  }
});

test('The absolute and relative floors are lower once dancers are on',()=>{
  for(const [reference,enter,exit] of [[.2,.08,.055],[1,.25,.17]]) {
    const rhythm=new Sequence(16,colors).rhythm;
    const play=level=>{
      for(let i=0;i<240;i++) rhythm.advance(1/60,i%30===0,level,reference);
      return rhythm.active;
    };
    assert.equal(play(enter-.001),false);
    assert.equal(play(enter),true);
    assert.equal(play(exit),true);
    assert.equal(play(exit-.001),false);
  }
});

test('A 10 dB drop holds; a 20 dB drop fades moving dancers evenly in all modes',()=>{
  for(let dancers=1;dancers<=6;dancers++) {
    const show=Object.assign(new Sequence(16,colors),{dancers,dancerShare:1});
    passage(show,15,120);
    const quiet=[0,0,0,0,0,0];
    let fading=0;
    for(let i=0;i<100;i++) {
      quiet[0]=(i%30<8 ? .04 : .015)/3.14;
      const before=show.danceBeat;
      show.advance(1/60,i%30===0,quiet);
      if(!show.rhythm.active) fading++;
      if(fading===1) assert.ok(Math.abs(i/60-.8)<.1);
      const expected=Math.max(0,1-fading/36);
      assert.ok(Math.abs(show.danceOpacity-expected)<1e-9);
      if(expected>0) assert.ok(show.danceBeat>before);
    }
    assert.equal(show.danceOpacity,0);
    assert.equal(show.dancers,dancers);
    assert.deepEqual(passage(show,15,120),[3.5]);
    assert.deepEqual(passage(show,15,120,.126,.047),[]);
    assert.equal(show.danceOpacity,1);
  }
});

test('Pause freezes the fade, but Off and 0% hide dancers immediately',()=>{
  for(const setting of [{dancers:0},{dancerShare:0}]) {
    const show=new Sequence(16,colors);
    passage(show,5,120);
    passage(show,1,0,0,0);
    const opacity=show.danceOpacity;
    assert.ok(opacity>0 && opacity<1);
    show.paused=true;
    passage(show,1,0,0,0);
    assert.equal(show.danceOpacity,opacity);
    Object.assign(show,setting);
    assert.equal(show.danceOpacity,0);
  }
});

test('Fast subdivisions drive dance phrases, edits and motion at half the scene speed',()=>{
  const show=Object.assign(new Sequence(16,colors),{dancers:4,dancerShare:1,cycle:false});
  passage(show,5,240);
  assert.ok(Math.abs(show.period-.25)<.01);
  assert.ok(Math.abs(show.rhythm.period-.5)<.02);
  assert.ok(Math.abs(show.director.phase-6.5)<.2);
  show.cast.together=8;
  show.danceFX.age=0;
  passage(show,1,0);
  assert.ok(Math.abs(show.cast.together-6)<.1);
  assert.ok(Math.abs(show.danceFX.age-2)<.1);
  assert.ok(Math.abs(show.danceRate-show.rhythm.tempo*(.65+.58*show.dynamics.intensity))<.05);
});

test('All dancer modes require audible recurring beats and stop on quiet or sustained audio',()=>{
  for(let mode=1;mode<=6;mode++) {
    const show=new Sequence(16,colors);
    Object.assign(show,{dancers:mode,dancerShare:1,cycle:false});
    const play=(level,pulse,n=120)=>{
      for(let i=0;i<n;i++) show.advance(1/60,pulse && i%30===0,[level,0,0,0,0,0]);
    };
    play(.001,true);
    play(.1,false);
    play(.1,true,30);
    assert.equal(show.danceOpacity,0);
    assert.equal(show.danceBeat,0);
    play(.1,true,240);
    assert.equal(show.danceOpacity,1);
    play(.1,false);
    assert.equal(show.danceOpacity,0);
    play(.1,true,240);
    assert.equal(show.danceOpacity,1);
    play(.001,true,90);
    assert.equal(show.danceOpacity,0);
    const frozen=show.danceBeat;
    play(0,false);
    assert.equal(show.danceBeat,frozen);
  }
});

test('Dancers percentage increases screen time from zero to every rhythmic beat',()=>{
  for(const dancerShare of [0,.25,.5,.75,1]) {
    const d=new Sequence(16,colors).director;
    let visible=0;
    for(let i=0;i<1920;i++) {
      d.advance(1/60,.5,{elapsed:4,dropAge:8,intensity:.8},true,dancerShare);
      visible+=d.opacity;
    }
    assert.ok(Math.abs(visible/1920-dancerShare)<.02);
  }
});

test('Auto uses every mode in calm, lively and drop-heavy music without picking one twice in a row',()=>{
  for(const [intensity,gap,expected] of [[.2,0,[1,5]],[.8,0,[1,2,3,5]],[.2,207,[1,2,3,4,5]],[.8,207,[1,2,3,4,5]]]) {
    const d=new Sequence(16,colors).director;
    const seen=new Set();
    let picks=0, last;
    for(let i=0;i<20000;i++) {
      const before=d.peak+d.groove;
      d.advance(.1,.5,{elapsed:4,dropAge:gap && i%gap===0 ? 0 : 8,intensity},true);
      if(d.peak+d.groove===before) continue;
      assert.notEqual(d.mode,last);
      seen.add(last=d.mode);
      picks++;
    }
    assert.deepEqual([...seen].sort(),expected);
    assert.ok(picks>100);
  }
});

test('An isolated bass hit and irregular onsets do not start a dance',()=>{
  const show=Object.assign(new Sequence(16,colors),{dancerShare:1});
  show.advance(1/60,true,[.12,0,0,0,0,0]);
  assert.deepEqual(passage(show,2,0),[]);
  let seed=13, next=0, last=0;
  for(let i=0;i<600*60;i++) {
    const beat=i===next;
    if(beat) {
      last=i;
      seed=seed*16807%2147483647;
      next+=Math.round(15+51*seed/2147483647);
    }
    show.advance(1/60,beat,[(i-last<.12*60 ? .4 : .15)/3.14,0,0,0,0,0]);
    assert.equal(show.danceOpacity,0);
  }
});

test('Dance edits repeat and reverse a shared beat while trails follow the edited poses',()=>{
  const show=new Sequence(16,colors);
  const fx=show.danceFX;
  const d={elapsed:3,dropAge:0,intensity:.86,burst:.85,reference:.1};
  const hit=[.1,.03,0,0,.04,0];
  fx.advance(.01,.5,true,d,hit,7);
  assert.ok(fx.blur>0 && fx.trail>.7);
  d.dropAge=1;
  d.burst=0;
  fx.advance(.125,.5,false,d,hit,7.3);
  assert.equal(fx.sample(7.3),7);
  assert.equal(fx.sample(7.3,.125),7.125);
  fx.advance(.375,.5,false,d,hit,8.2);
  assert.equal(fx.sample(8.2),8.2);
  fx.advance(1.5,.5,true,d,hit,11);
  fx.advance(.25,.5,false,d,hit,11.5);
  assert.equal(fx.sample(11.5),10.5);
  assert.equal(fx.sample(11.5,.125),10.625);
  d.intensity=.1;
  fx.advance(2,.5,true,d,[0,0,0,0,0,0],15);
  assert.equal(fx.sample(15),15);
  assert.ok(fx.trail<.1 && fx.blur<.04);
});

test('Solo, Pop and Haze shuffle the cast without repeating or switching mid-phrase',()=>{
  const show=new Sequence(16,colors);
  const seen=new Set();
  for(const mode of [1,3,5]) {
    show.dancers=mode;
    show.advance(.01,false);
    const selected=show.cast.solo;
    seen.add(selected);
    for(let i=0;i<15;++i) show.advance(.5,true);
    assert.equal(show.cast.solo,selected);
  }
  assert.equal(seen.size,3);
  const previous=show.cast.solo;
  show.paused=true;
  show.advance(.5,true);
  assert.equal(show.cast.solo,previous);
  show.paused=false;
  show.advance(.5,true);
  assert.notEqual(show.cast.solo,previous);
});

test('Dancer light fades on audible beats, ignores retriggers and holds in silence',()=>{
  const show=new Sequence(16,colors);
  show.cycle=false;
  const hit=[.1,0,0,0,0,0], quiet=[0,0,0,0,0,0];
  const light=()=>Array.from(show.danceLight);
  const stop=i=>Array.from(colors[0][i]);
  show.advance(1,true,quiet);
  show.advance(1,false,hit);
  assert.deepEqual(light(),stop(2));
  show.advance(.01,true,hit);
  assert.deepEqual(light(),stop(2));
  show.advance(.4,true,hit);
  assert.deepEqual(light(),stop(2).map((v,i)=>(v+stop(3)[i])/2));
  show.advance(.4,false);
  assert.deepEqual(light(),stop(3));
  show.advance(5,false,quiet);
  assert.deepEqual(light(),stop(3));
  show.advance(.1,true,hit);
  show.advance(.8,false);
  assert.deepEqual(light(),stop(4));
});

test('A palette change during a beat fade moves both endpoints',()=>{
  const show=new Sequence(16,colors);
  show.advance(.01,true,[.1,0,0,0,0,0]);
  show.changePalette(5,.8);
  show.advance(.4,false);
  for(let i=0;i<3;i++) {
    assert.equal(show.danceLight[i],(show.colors[2][i]+show.colors[3][i])/2);
  }
  show.advance(.4,false);
  assert.deepEqual(show.danceLight,colors[5][3]);
});

test('Solo, Trio and Haze washes follow palette changes even while paused',()=>{
  const draw=runInNewContext(source('dance.js')+'\ndrawDancers');
  const show=new Sequence(16,colors);
  show.paused=true;
  show.mirror={current:0};
  const gradient=()=>({stops:[],addColorStop(t,color){this.stops.push(color);}});
  const ctx={save(){},restore(){},translate(){},beginPath(){},rect(){},clip(){},fillRect(){},drawImage(){},
    createLinearGradient:gradient,createRadialGradient:gradient};
  for(const mode of [1,4,5]) {
    show.dancers=mode;
    const washes=new Set();
    for(let i=0;i<colors.length;i++) {
      show.changePalette(i,1);
      draw(ctx,{},show,960,540);
      washes.add(ctx.fillStyle.stops.join());
    }
    assert.equal(washes.size,colors.length);
  }
});

test('Pop doubles both grid dimensions on beats and returns to the base grid',()=>{
  const draw=runInNewContext(source('dance.js')+'\ndrawDancers');
  const show=new Sequence(16,colors);
  show.dancers=3;
  show.mirror={current:0};
  show.advance(.01,false);
  let positions,paints;
  const ctx={save(){},restore(){},scale(){},beginPath(){},rect(){},clip(){},drawImage(){},
    createLinearGradient(){return {addColorStop(){}};},fillRect(){},
    translate(x,y){positions.add(x+','+y);}};
  const mask={getContext:()=>({save(){},restore(){},fillRect(){paints++;}})};
  for(const n of [1,1,2,4,8,4,2,...Array(43).fill(1),2]) {
    show.advance(.25,true);
    show.advance(.25,false);
    assert.equal(show.cast.tileScale,n);
    for(const cols of [2,3]) {
      positions=new Set();
      paints=0;
      draw(ctx,mask,show,cols===2 ? 720 : 960,540);
      assert.equal(positions.size,cols*2*n*n);
      assert.ok(paints<=5);
    }
  }
  show.dancers=1;
  show.advance(.01,false);
  assert.equal(show.cast.tileScale,1);
});

test('Pop alternates the cast and delays each sample by a tenth of a beat',()=>{
  const show=new Sequence(16,colors);
  show.dancers=3;
  show.time=0;
  show.advance(.01,false);
  show.glow=0; // Inspect the main poses without their afterimages.
  const samples=[];
  const ctx={save(){},restore(){},clearRect(){},translate(){},scale(){},beginPath(){},rect(){},clip(){}};
  const document={createElement:()=>({getContext:()=>ctx})};
  const render=runInNewContext(source('dance.js')+`
    silhouette=(ctx,clip,t)=>samples.push([[windowFrames,stageFrames,studioFrames].indexOf(clip),t]);
    dancerMask()`,{samples,document});
  for(const count of [3,1,3]) {
    samples.length=0;
    show.danceBeat=4;
    show.cast.morph=0;
    render(show,16/9);
    assert.equal(new Set(samples.map(s=>s[0])).size,count);
    assert.deepEqual(samples.map(s=>s[1]),[4,3.9,3.8,3.7,3.6,3.5]);
    for(let i=0;i<16;i++) show.cast.advance(3,1,true,false);
    assert.deepEqual(samples.map(s=>s[0]),samples.map((s,i)=>show.cast.tileDancer(i,true)));
  }
});

test('Pop shuffles six directions and radial ripples reverse symmetrically',()=>{
  const slot=runInNewContext(source('dance.js')+'\nrippleSlot');
  const cast=new Sequence(16,colors).cast;
  cast.enter(3);
  const directions=new Set();
  for(let i=0;i<6;i++) {
    directions.add(cast.ripple);
    for(let n=0;n<16;n++) cast.advance(3,1,true,false);
  }
  assert.equal(directions.size,6);
  for(const [w,h] of [[2,2],[3,2],[4,4],[6,4],[24,16]]) {
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const a=slot(x,y,w,h,4), b=slot(x,y,w,h,5);
      assert.ok(a>=0 && a<=5 && b>=0 && b<=5);
      if(w>2) {
        assert.equal(a+b,5);
        assert.equal(a,slot(w-x-1,h-y-1,w,h,4));
      }
    }
  }
  assert.equal(slot(1,0,3,2,4),0);
  assert.equal(slot(0,0,3,2,4),5);
});

test('Auto keeps Pop on a drop, snaps each tile’s own dancer onto one beat and restores delays',()=>{
  const show=new Sequence(16,colors);
  Object.assign(show,{dancers:6,time:0,danceBeat:4});
  Object.assign(show.director,{mode:3,phase:7.9});
  show.director.advance(.01,.5,{elapsed:2,dropAge:0},true);
  assert.equal(show.danceMode,3);
  assert.equal(show.director.phase,0);
  const samples=[];
  const ctx={save(){},restore(){},clearRect(){},translate(){},scale(){},beginPath(){},rect(){},clip(){}};
  const document={createElement:()=>({getContext:()=>ctx})};
  const render=runInNewContext(source('dance.js')+`
    silhouette=(ctx,clip,t)=>samples.push({id:[windowFrames,stageFrames,studioFrames].indexOf(clip),t,alpha:ctx.globalAlpha});
    dancerMask()`,{samples,document});
  const cast=show.cast;
  cast.enter(3);
  // Any other way to draw a tile, such as a morph, throws here.
  for(const psychedelia of [0,1]) for(const mixed of [true,false]) for(let solo=0;solo<3;solo++) {
    Object.assign(show,{psychedelia,glow:1});
    show.danceFX.trail=.8;
    Object.assign(cast,{solo,popPhrase:mixed ? 0 : 1,morph:.42});
    const tiles=delay=>{
      samples.length=0;
      render(show,16/9);
      assert.equal(samples.length,psychedelia ? 18 : 6);
      samples.forEach(({id,t,alpha},i)=>{
        const slot=i%6, first=samples[i-slot];
        assert.equal(id,mixed ? (solo+slot)%3 : solo,'Tile '+slot+' left her own footage');
        assert.equal(alpha,first.alpha,'Tile '+slot+' fades');
        assert.ok(Math.abs(first.t-t-slot*delay)<1e-9,'Tile '+slot+' is off the beat');
      });
      assert.equal(samples.at(-6).t,4);
      assert.equal(samples.at(-6).alpha,1);
    };
    cast.advance(3,.1,true,true);
    tiles(0);
    cast.advance(3,2,false,false);
    tiles(0);
    cast.advance(3,.5,false,false);
    tiles(.05);
    cast.advance(3,.5,false,false);
    tiles(.1);
  }
});

test('Every other big drop starts an eight-beat group part with one lane change',()=>{
  const show=new Sequence(16,colors);
  const cast=show.cast;
  cast.advance(3,.1,true,true);
  assert.equal(cast.together,0);
  cast.advance(4,.1,true,false);
  assert.equal(cast.together,0);
  cast.advance(4,.1,true,true);
  assert.equal(cast.together,8);
  cast.advance(4,7.75,true,false);
  assert.equal(cast.together,.25);
  assert.equal(cast.rotation,1);
  cast.advance(4,.25,false,false);
  assert.equal(cast.together,0);
  assert.equal(cast.rotation,1);
  cast.advance(4,.1,true,true);
  assert.equal(cast.together,0);
  cast.advance(4,5,true,true);
  assert.equal(cast.together,8);
  cast.enter(1);
  assert.equal(cast.together,0);
  assert.equal(cast.rotation,0);
});

test('Dancer effects respect Psychedelia, Sensitivity and Glow',()=>{
  const show=new Sequence(16,colors);
  Object.assign(show.danceFX,{blur:.4,trail:.5});
  Object.assign(show,{psychedelia:.5,sensitivity:1,glow:1});
  assert.equal(show.danceBlur,.2);
  assert.equal(show.danceTrail,.25);
  show.glow=0;
  assert.equal(show.danceTrail,0);
  assert.equal(show.danceBlur,.2);
  show.glow=1;
  show.psychedelia=0;
  assert.equal(show.danceBlur+show.danceTrail,0);
  show.psychedelia=1;
  show.sensitivity=0;
  assert.equal(show.danceBlur+show.danceTrail,0);
});

test('Extended hands stay inside the mask through every lane rotation',()=>{
  const code=['dance','pose','window'].map(n=>source(n+'.js')).join('\n');
  let origin,scale;
  const ctx={save(){origin=undefined;},restore(){},clearRect(){},beginPath(){},closePath(){},fill(){},arc(){},
    ellipse(){},stroke(){},translate(x){origin=x;},scale(x){scale=x;},moveTo(x){this.lineTo(x);},
    lineTo(x){
      if(origin===undefined) return; // The light rays use untransformed mask coordinates.
      const screenX=origin+x*scale;
      if(!(screenX>=0 && screenX<=960)) assert.fail('Hand outside mask at '+screenX);
    }};
  const document={createElement:()=>({getContext:()=>ctx})};
  const draw=runInNewContext(code+'\n;dancerMask()',{document});
  const show=new Sequence(16,colors);
  show.time=0;
  show.dancers=4;
  for(let rotation=0;rotation<3;rotation++) {
    for(let together=8;together>0;together-=.125) {
      show.danceBeat=4*(8-together);
      Object.assign(show.cast,{rotation,together});
      draw(show,16/9);
    }
  }
});

// Draws Trio and lists who was drawn in which lane, trails first and the dancers last.
function trioFrames(show) {
  const drawn=[],rings=[];
  let x,y,scale;
  const ctx={save(){},restore(){},clearRect(){},beginPath(){},fill(){},arc(){},moveTo(){},lineTo(){},stroke(){},
    ellipse(cx,cy,r){rings.push(r);},translate(...v){[x,y]=v;},scale(s){scale=s;}};
  const document={createElement:()=>({getContext:()=>ctx})};
  const add=(id,beat,motion)=>{
    const center=x+180*scale;
    const lane=[184,480,776].findIndex(lane=>Math.abs(lane-center)<=30);
    assert.notEqual(lane,-1,'Dancer '+id+' is between lanes at '+center);
    const last=drawn.at(-1);
    drawn.push({id,lane,beat,motion,x,y,scale,alpha:ctx.globalAlpha,layer:last ? last.layer+(id<last.id) : 0});
  };
  // Any way to draw a dancer other than her own footage throws here.
  const draw=runInNewContext(source('dance.js')+`
    silhouette=(ctx,clip,beat,motion)=>add([windowFrames,stageFrames,studioFrames].indexOf(clip),beat,motion);
    dancerMask()`,{document,add});
  return ()=>{
    drawn.length=rings.length=0;
    draw(show,16/9);
    const layers=drawn.at(-1).layer+1;
    const dancers=drawn.filter(d=>d.layer===layers-1);
    const lanes=[0,1,2].map(id=>{
      const used=new Set(drawn.filter(d=>d.id===id).map(d=>d.lane));
      assert.equal(used.size,1,'Dancer '+id+' or her trail is in '+used.size+' lanes');
      const alpha=dancers.filter(d=>d.id===id).reduce((sum,d)=>sum+d.alpha,0);
      assert.ok(Math.abs(alpha-1)<1e-9,'Dancer '+id+' is not fully visible');
      return [...used][0];
    });
    assert.equal(new Set(lanes).size,3,'Two dancers share a lane');
    return {lanes,layers,drawn:drawn.slice(),rings:rings.slice()};
  };
}

test('Every Trio dancer and trail keeps her own footage and size through a drop, in every lane order',()=>{
  const show=new Sequence(16,colors);
  Object.assign(show,{time:0,dancers:4,danceBeat:5.3});
  show.danceFX.trail=.8;
  const frame=trioFrames(show);
  for(const psychedelia of [0,1]) for(let rotation=0;rotation<3;rotation++) {
    show.psychedelia=psychedelia;
    Object.assign(show.cast,{rotation,together:0});
    const alone=frame().drawn;
    assert.deepEqual(alone.map(d=>d.id),psychedelia ? [0,1,2,0,1,2,0,1,2] : [0,1,2]);
    assert.ok(alone.every(d=>d.scale===1));
    assert.ok(alone.slice(-3).every(d=>d.beat===5.3));
    for(let together=8;together>0;together-=1/16) {
      show.cast.together=together;
      assert.deepEqual(frame().drawn,alone,'The dancers change at '+together);
    }
  }
});

test('Trio and its trails keep three separate lanes, and change them in one step at the flare',()=>{
  const show=new Sequence(16,colors);
  Object.assign(show,{time:0,dancers:4});
  show.danceFX.trail=.8;
  const {cast}=show, frame=trioFrames(show);
  for(const psychedelia of [0,.5,1]) for(let rotation=0;rotation<3;rotation++) {
    show.psychedelia=psychedelia;
    Object.assign(cast,{mode:4,rotation,together:8});
    let {lanes}=frame(), radius=Infinity;
    assert.deepEqual(lanes,[0,1,2].map(id=>(id+rotation)%3));
    while(cast.together>0) {
      const flare=cast.together>1 && cast.together<=1+1/32;
      cast.advance(4,1/32,false,false);
      const now=frame();
      assert.equal(now.layers,psychedelia ? 3 : 1);
      assert.deepEqual(now.lanes,flare ? lanes.map(lane=>(lane+1)%3) : lanes);
      lanes=now.lanes;
      // The rings contract at the start and burst outward with the lane change.
      const {together}=cast, rings=now.rings;
      if(!psychedelia || (together<6.6 && together>1)) assert.equal(rings.length,0);
      else if(together<7.3 && together>6.8) {
        assert.ok(rings[0]<radius);
        radius=rings[0];
      } else if(flare) radius=rings[0];
      else if(together<1 && together>0) {
        assert.ok(rings[0]>radius);
        radius=rings[0];
      }
    }
  }
});

test('A real bass drop never pulls Trio together, by hand or in Auto',()=>{
  for(const dancers of [4,6]) for(const psychedelia of [0,1]) {
    const show=new Sequence(16,colors);
    Object.assign(show,{time:0,dancers,psychedelia,dancerShare:1,cycle:false});
    const frame=trioFrames(show);
    let group=0, changes=0, lanes;
    for(let i=0;i<1000;i++) {
      // Four seconds of light kicks, then a heavy bass line with bright treble.
      const kick=i%50<12;
      show.advance(.01,i%50===0,i<400 ? [kick ? .004 : 0,0,0,.06,0,0] : [kick ? .15 : 0,0,0,.025,.05,.05]);
      if(show.danceMode!==4 || !show.danceOpacity) continue;
      const now=frame().lanes;
      if(show.cast.together>0) group++;
      if(lanes && now.join()!==lanes.join()) changes++;
      lanes=now;
    }
    assert.ok(group>350 && group<450,'The group part lasted '+group+' frames');
    assert.equal(changes,1);
  }
});

const warningText='Luma shows flashing lights and patterns that may trigger seizures in people with photosensitive epilepsy. '+
  'If you feel unwell, stop and seek medical advice.';

const sliderMarkup=()=>[...source('index.html')
  .matchAll(/type="range" id="(?<id>\w+)" min="0" max="(?<max>\d+)" value="(?<value>\d+)"/g)].map(match=>match.groups);

// Runs the real app against a stub page. Without navigator.gpu it takes the Canvas 2D path.
async function startApp({saved={},hash='',storage,build,session={},fetch}={}) {
  const elements=new Map(), listeners={}, frames=[], played=[];
  const listen=(type,fn)=>(listeners[type]??=[]).push(fn);
  const element=()=>({
    style:{},dataset:{},classList:{add(){},remove(){},toggle(){}},open:false,
    setAttribute(){},getAttribute(){},insertAdjacentHTML(){},replaceWith(){},pause(){},focus(){},
    appendChild:child=>child,cloneNode:element,getContext:()=>({}),
    showModal(){assert.equal(this.open,false);this.open=true;},
    close(){this.open=false;this.onclose?.();}
  });
  const $=selector=>elements.get(selector) || elements.set(selector,element()).get(selector);
  const sliders=sliderMarkup().map(({id,max,value})=>
    Object.assign($('#'+id),{id,max,value,previousElementSibling:{}}));
  if(build) {
    $('meta[name="app-build"]').content=build;
    $('meta[name="app-version"]').content='1.0.0';
  }
  // As in the markup, which the stub elements don't read.
  $('#version').textContent='Development build';
  $('#update').hidden=$('#newer').hidden=true;
  const timers=[], reloads=[];
  const location={hash,href:'http://localhost/'+hash,reload:()=>reloads.push(1)};
  const page={
    document:{querySelector:$,querySelectorAll:selector=>selector==='input[type=range]' ? sliders : [],
      createElement:element,addEventListener:listen,body:element()},
    window:{addEventListener:listen},navigator:{},console:{warn(){}},location,
    history:{replaceState(){location.hash='';}},setTimeout(){},clearTimeout(){},
    requestAnimationFrame:fn=>frames.push(fn),
    setInterval:(fn,ms)=>timers.push([fn,ms]),fetch,AbortSignal,
    sessionStorage:storage || {getItem:key=>session[key] ?? null,setItem(key,value){session[key]=value;}},
    localStorage:storage || {getItem:key=>saved[key] ?? null,setItem(key,value){saved[key]=value;},
      removeItem(key){delete saved[key];}}
  };
  const scripts=[...source('index.html').matchAll(/<script src="([\w-]+\.js)">/g)].map(match=>source(match[1]));
  const {show,sound,...app}=runInNewContext(scripts.join('\n')+
    '\n;({show,sound,sliders,settings,scene,palette,shuffle,chooseMirror,setDanceMode,pickGroups,setPicks,'+
    'hidePicture() { render=()=>{}; }})',page);
  sound.play=async file=>{played.push(file);};
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  await settle();
  return {...app,pickGroups:[...app.pickGroups],$,show,sound,frames,played,saved,settle,session,timers,reloads,document:page.document,
    fire(type,event={}) {
      for(const fn of listeners[type]) fn({preventDefault(){},target:{matches:()=>false,closest:()=>null},...event});
    }};
}

test('Changing source forgets the beat but keeps the current dancers for the fade',async()=>{
  const {show,sound}=await startApp();
  show.dancerShare=1;
  passage(show,5,120);
  const mode=show.danceMode;
  assert.ok(mode>0);
  sound.stop();
  sound.mode='file';
  sound.changed();
  assert.equal(show.rhythm.active,false);
  assert.equal(show.danceOpacity,1);
  passage(show,.3,120);
  assert.equal(show.danceMode,mode);
  assert.ok(Math.abs(show.danceOpacity-.5)<1e-9);
  passage(show,.7,0);
  assert.equal(show.danceOpacity,0);
});

test('The first start holds the visuals until the viewer continues',async()=>{
  const app=await startApp();
  assert.equal(app.$('#warning').open,true);
  assert.equal(app.frames.length,0);
  app.$('#accept').onclick();
  await app.settle();
  assert.equal(app.$('#warning').open,false);
  assert.equal(app.$('#about').open,false);
  assert.equal(app.frames.length,1);
});

test('Shortcuts, dropped files, Escape and #about cannot get past the warning',async()=>{
  const app=await startApp({hash:'#about'});
  const {scene,paused}=app.show;
  for(const key of ['i','f',' ','ArrowRight','2','v','h','Escape']) app.fire('keydown',{key});
  app.fire('drop',{dataTransfer:{files:['song.mp3']}});
  app.fire('hashchange');
  app.$('#warning').close(); // Browsers can close a dialog on Escape or Back.
  await app.settle();
  assert.equal(app.$('#warning').open,true);
  assert.equal(app.$('#about').open,false);
  assert.deepEqual([app.show.scene,app.show.paused],[scene,paused]);
  assert.equal(app.frames.length+app.played.length,0);
  assert.deepEqual(app.saved,{});
  app.$('#accept').onclick();
  await app.settle();
  assert.equal(app.$('#about').open,true);
  assert.equal(app.frames.length,1);
  app.$('#about').close();
  app.fire('keydown',{key:'2'});
  app.fire('drop',{dataTransfer:{files:['song.mp3']}});
  assert.equal(app.show.scene,1);
  assert.deepEqual(app.played,['song.mp3']);
});

test('Later starts skip the warning, even after Reset',async()=>{
  const first=await startApp();
  first.$('#accept').onclick();
  first.$('#reset').onclick();
  const later=await startApp({saved:first.saved,hash:'#about'});
  assert.equal(later.$('#warning').open,false);
  assert.equal(later.$('#about').open,true);
  assert.equal(later.frames.length,1);
});

test('Blocked storage shows the warning every time and the app still starts',async()=>{
  const blocked=()=>{throw Error('Access denied');};
  for(const getItem of [blocked,()=>null]) for(let start=0;start<2;start++) {
    const app=await startApp({storage:{getItem,setItem:blocked}});
    assert.equal(app.$('#warning').open,true);
    app.$('#accept').onclick();
    await app.settle();
    assert.equal(app.$('#warning').open,false);
    assert.equal(app.frames.length,1);
  }
});

test('The warning, About and README share the same text',()=>{
  const html=source('index.html');
  for(const id of ['warning','about']) {
    const dialog=html.match(new RegExp('<dialog id="'+id+'"[^]*?</dialog>'))?.[0];
    assert.ok(dialog?.includes(warningText),id);
  }
  assert.ok(source('../README.md').includes(warningText));
});

// Copies values out of the page's context so that deepEqual can compare them.
const plain=value=>JSON.parse(JSON.stringify(value));
// What the viewer sees: the picture and the controls.
function look({$,show,sliders}) {
  return plain({
    sliders:sliders.map(el=>[el.id,Number(el.value),show[el.id],el.previousElementSibling.value]),
    scene:[show.scene,$('#scene span').textContent,show.weights],
    palette:[show.colorMode,show.palette,$('#palettes h2').textContent,show.colors],
    dance:[show.dancers,$('#dance').textContent],
    mirror:[show.mirror.mode,show.mirror.current,show.mirror.blend,$('#mirror').textContent],
    shuffle:[show.cycle,show.interval,$('#cycle').checked],
    paused:show.paused
  });
}
const settingsIn=saved=>JSON.parse(saved['luma.settings']);
const stored=values=>({'luma.settings':JSON.stringify({version:1,...values})});
const custom={sensitivity:150,motion:40,glow:0,psychedelia:0,dancerShare:80,
  dance:'Pop',mirror:'Lotus',scene:'Galaxy',palette:'Ember',shuffle:false,beats:32,
  scenesOff:['Silk','Torus'],danceOff:['Haze'],mirrorsOff:['Tiles']};

test('The first visit starts with the defaults and saves nothing',async()=>{
  const app=await startApp();
  assert.deepEqual(look(app),{
    sliders:[['sensitivity',100,1,'100%'],['motion',100,1,'100%'],['glow',100,1,'100%'],
      ['psychedelia',100,1,'100%'],['dancerShare',50,.5,'50%']],
    scene:[0,'Silk',[1,...Array(15).fill(0)]],
    palette:['mood',1,'Color palette · Tidal',plain(colors[1])],
    dance:[6,'Auto'],mirror:[0,6,1,'Auto'],shuffle:[true,8,true],paused:false
  });
  const {defaults,limits}=app.settings.constructor;
  for(const {id,max,value} of sliderMarkup()) assert.deepEqual([limits[id],defaults[id]],[+max,+value]);
  app.fire('pagehide');
  assert.deepEqual(app.saved,{});
});

test('Every setting comes back after a reload, in the picture and in its control',async()=>{
  const app=await startApp();
  app.scene(6);
  app.palette(2);
  app.setDanceMode(3);
  app.chooseMirror(4);
  app.shuffle(false,32);
  for(const el of app.sliders) { el.value=String(custom[el.id]); el.oninput({}); }
  for(const group of app.pickGroups) app.setPicks(group,custom[group.off]);
  assert.deepEqual(app.saved,{}); // The save waits for the last change.
  app.fire('pagehide');
  assert.deepEqual(settingsIn(app.saved),{version:1,...custom});

  const later=await startApp({saved:app.saved});
  assert.deepEqual(look(later),{
    sliders:[['sensitivity',150,1.5,'150%'],['motion',40,.4,'40%'],['glow',0,0,'0%'],
      ['psychedelia',0,0,'0%'],['dancerShare',80,.8,'80%']],
    scene:[6,'Galaxy',Array.from({length:16},(_,i)=>+(i===6))],
    palette:['manual',2,'Color palette · Ember',plain(colors[2])],
    dance:[3,'Pop'],mirror:[4,5,1,'Lotus'],shuffle:[false,32,false],paused:false
  });
  assert.equal(later.played.length,0);
  for(const [index,name,mode] of [[-1,'Shuffle','shuffle'],[-2,'Follow music','mood']]) {
    later.palette(index);
    later.fire('pagehide');
    assert.equal(settingsIn(later.saved).palette,name);
    assert.equal((await startApp({saved:later.saved})).show.colorMode,mode);
  }
});

test('Only a scene that was chosen or held is saved, not one that shuffle picked',async()=>{
  const app=await startApp();
  app.scene(3);
  app.show.transition(8,app.show.palette);
  app.fire('pagehide');
  assert.equal(settingsIn(app.saved).scene,'Terrain');
  app.shuffle(false);
  app.fire('pagehide');
  assert.equal(settingsIn(app.saved).scene,'Aurora');
});

test('Reset restores the defaults now and after a reload',async()=>{
  const first=look(await startApp());
  const app=await startApp({saved:{...stored(custom),'luma-warning-accepted':'yes'}});
  app.scene(2); // This save is still waiting and must not come back.
  app.show.paused=true; // Skips the fade.
  app.$('#reset').onclick();
  app.show.paused=false;
  assert.deepEqual(look(app),first);
  app.fire('pagehide');
  assert.deepEqual(app.saved,{'luma-warning-accepted':'yes'});
  assert.deepEqual(look(await startApp({saved:app.saved})),first);
});

test('Damaged, outdated and incomplete data fall back to the defaults',async()=>{
  const first=look(await startApp());
  for(const text of ['','{','null','7','"x"','[]','{}',JSON.stringify(custom),JSON.stringify({...custom,version:0})])
    assert.deepEqual(look(await startApp({saved:{'luma.settings':text}})),first,text);
  const wrong={sensitivity:'150',motion:201,glow:-1,psychedelia:1.5,dancerShare:101,dance:3,mirror:'Top / bottom',
    scene:'toString',palette:null,shuffle:'no',beats:12,extra:1};
  assert.deepEqual(look(await startApp({saved:stored(wrong)})),first);
  const {settings}=await startApp({saved:stored({...wrong,scene:'Hive',glow:20})});
  assert.deepEqual(plain(settings.values),{...plain(settings.constructor.defaults),scene:'Hive',glow:20});
});

test('V cycles through the dance modes, and a saved Stage falls back to Auto',async()=>{
  const app=await startApp({saved:{...stored({...custom,dance:'Stage'}),'luma-warning-accepted':'yes'}});
  assert.deepEqual(look(app).dance,[6,'Auto']);
  assert.equal(app.show.scene,6); // The other saved settings still apply.
  const names=['Solo','Mirrors','Pop','Trio','Haze','Off','Auto'];
  for(const name of names) {
    app.fire('keydown',{key:'v'});
    assert.equal(app.$('#dance').textContent,name);
    app.fire('pagehide');
    assert.deepEqual(look(await startApp({saved:app.saved})).dance,look(app).dance);
  }
});

test('With blocked or full storage the settings still work until the page closes',async()=>{
  const fail=()=>{throw Error('Access denied');};
  const first=look(await startApp());
  for(const getItem of [fail,()=>null]) {
    const app=await startApp({storage:{getItem,setItem:fail,removeItem:fail}});
    assert.deepEqual(look(app),first);
    app.scene(6);
    app.fire('pagehide');
    assert.equal(app.show.scene,6);
    app.$('#reset').onclick();
    assert.equal(app.show.scene,0);
  }
});

// Plays scene changes on the beat count, or at sections, and lists the scenes.
function scenePicks(show,section,n=200) {
  Object.assign(show,{interval:1,anchored:true,sinceBeat:0});
  show.sections.advance=()=>section;
  return Array.from({length:n},()=>{ show.advance(.5,true,[.2,0,0,0,0,0]); return show.scene; });
}

test('Shuffle covers only the scenes that are on, on the count and at sections',()=>{
  for(const section of [false,true]) {
    // All of 0, 3 and 11 are one family, so sections can't always contrast.
    for(const on of [[1,2,5,9],[0,3,11],[4,12]]) {
      const show=new Sequence(16,colors);
      show.scenesOn=on;
      const seen=scenePicks(show,section);
      assert.deepEqual([...new Set(seen)].sort((a,b)=>a-b),on);
      seen.forEach((scene,i)=>assert.notEqual(scene,seen[i-1]));
    }
  }
});

test('A section change leaves the family if a scene that is on allows it',()=>{
  const family=[0,1,2,0,3,2,4,3,0,1,1,0,4,2,3,1];
  const show=new Sequence(16,colors);
  show.scenesOn=[0,3,8,11,1];
  let last=0;
  for(const scene of scenePicks(show,true)) {
    if(family[last]===0) assert.equal(scene,1);
    last=scene;
  }
});

test('One scene on is reached once and none on keeps the scene, while colours and mirrors change',()=>{
  const Mirrors=runInNewContext(source('mirrors.js')+'\nMirrors');
  for(const section of [false,true]) for(const [on,expected] of [[[5],5],[[],7]]) {
    const show=new Sequence(16,colors);
    show.mirror=new Mirrors();
    show.transition(7,0);
    show.advance(2,false);
    show.scenesOn=on;
    scenePicks(show,section,1);
    assert.equal(show.scene,expected);
    show.advance(2,false,section ? undefined : [.2,0,0,0,0,0]);
    assert.equal(show.progress,1);
    for(let i=0;i<20;i++) {
      const {palette}=show, mirror=show.mirror.current;
      scenePicks(show,section,1);
      assert.equal(show.scene,expected);
      assert.equal(show.progress,1); // No new fade.
      assert.notEqual(show.palette,palette);
      if(section) assert.notEqual(show.mirror.current,mirror);
    }
  }
});

// Lists Auto's picks, with a bass drop every gap steps.
function dancePicks(on,intensity,gap=0,n=20000) {
  const d=new Sequence(16,colors).director, picks=[];
  let phase=Infinity, mode=0;
  for(let i=0;i<n;i++) {
    d.advance(.1,.5,{elapsed:4,dropAge:gap && i%gap===0 ? 0 : 8,intensity},true,.5,6,on);
    if(d.mode && (d.mode!==mode || d.phase<phase)) picks.push(d.mode);
    ({phase,mode}=d);
  }
  return picks;
}

test('Auto never picks a dance mode that is off, in calm, lively and drop-heavy music',()=>{
  // Every set of modes, including those that miss a whole list, and one or none.
  for(let set=0;set<32;set++) {
    const on=[1,2,3,4,5].filter(mode=>set&1<<(mode-1));
    for(const [intensity,gap] of [[.2,0],[.8,0],[.2,207],[.8,207]]) {
      const picks=dancePicks(on,intensity,gap,4000);
      assert.ok(picks.every(mode=>on.includes(mode)),on.join());
      assert.equal(picks.length>20,on.length>0);
    }
  }
  // Without a mode from the list, go through the others in panel order.
  assert.deepEqual(dancePicks([2,3,4],.2).slice(0,5),[2,3,4,2,3]);
});

test('With no dance mode on the dancers finish, fade out and return when one is switched on',()=>{
  const calm={elapsed:4,dropAge:8,intensity:.2}, drop={...calm,dropAge:0};
  for(const share of [.5,1]) {
    const d=new Sequence(16,colors).director;
    const play=(beats,on,now=calm)=>d.advance(beats/2,.5,now,true,share,6,on);
    for(let i=0;i<4;i++) play(1,[1,2,3,4,5]);
    const {mode}=d;
    for(let i=0;i<3;i++) play(1,[]);
    assert.deepEqual([d.mode,d.opacity],[mode,1]); // Not cut off.
    for(let i=0;i<8;i++) play(1,[]);
    assert.equal(d.opacity,share===1 ? 1 : 0);
    while(d.phase!==0) play(1,[]);
    if(share===1) assert.equal(d.opacity,0);
    for(let i=0;i<40;i++) {
      assert.equal(play(1,[],i%5 ? calm : drop),false);
      assert.deepEqual([d.mode,d.opacity],[0,0]);
    }
    while(d.phase!==2) play(1,[]);
    play(1,[4]);
    assert.deepEqual([d.mode,d.phase,d.opacity],[4,3,1]); // The count goes on.
  }
});

test('A bass drop keeps Pop only while it is on',()=>{
  const drop={elapsed:4,dropAge:0,intensity:.8};
  for(const [on,expected] of [[[1,2,3,4,5],3],[[1,2,4,5],4],[[1],1]]) {
    const d=Object.assign(new Sequence(16,colors).director,{mode:3,last:3,phase:3,opacity:1});
    assert.equal(d.advance(.01,.5,drop,true,.5,6,on),true);
    assert.equal(d.mode,expected);
  }
  const d=Object.assign(new Sequence(16,colors).director,{mode:3,last:3,phase:3,opacity:1});
  assert.equal(d.advance(.1,.5,drop,true,.5,6,[]),false);
  assert.ok(d.mode===3 && d.opacity>.6 && d.opacity<.8); // Fades as usual.
});

test('Auto keeps to the mirrors that are on, on the timer and at sections',()=>{
  const Mirrors=runInNewContext(source('mirrors.js')+'\nMirrors');
  const run=(on,section)=>{
    const show=new Sequence(16,colors);
    show.mirrorsOn=on;
    show.mirror=new Mirrors();
    show.sections.advance=()=>section;
    return Array.from({length:300},()=>{
      show.advance(.5,true,[.2,0,0,0,0,0]);
      if(!section) show.mirror.advance(.5,true,false,on);
      return show.mirror.current;
    });
  };
  for(const section of [false,true]) {
    for(const on of [[1,3,8],[4,5],[8,6],section ? [1,3,4,5,6,7] : [1,3,4,5,6,7,8]]) {
      const seen=run(on,section).filter((id,i,all)=>i>20);
      assert.deepEqual([...new Set(seen)].sort(),[...on].sort());
      if(section) seen.forEach((id,i)=>assert.notEqual(id,seen[i-1]));
    }
    assert.ok(run([3],section).slice(20).every(id=>id===3));
    assert.ok(run([],section).slice(20).every(id=>id===9));
  }
  // At sections the usual ones come first, and staying doesn't cut a fade short.
  const mirror=new Mirrors();
  mirror.select(0,false,[1,4,8],[1,3]);
  assert.equal(mirror.current,1);
  mirror.advance(.31,false);
  mirror.select(0,false,[1]);
  assert.deepEqual([mirror.from,mirror.current,mirror.blend],[6,1,.5]);
  mirror.advance(1,false);
  mirror.select(0,false,[1]);
  assert.equal(mirror.blend,1);
});

const flip=(group,name)=>{
  const input=group.switches[group.names.indexOf(name)];
  input.checked=!input.checked;
  input.onchange();
};

test('Every scene, dance mode and mirror has a switch, and all are on at first',async()=>{
  const app=await startApp();
  const names=app.pickGroups.map(group=>plain(group.names));
  assert.deepEqual(names.map(list=>list.length),[16,5,7]);
  assert.deepEqual(names[1],['Solo','Mirrors','Pop','Trio','Haze']);
  assert.deepEqual(names[2],['Left / right','Four-way','Triad','Lotus','Sixfold','Octagon','Tiles']);
  for(const group of app.pickGroups) {
    assert.ok(group.switches.every(input=>input.checked));
    assert.deepEqual(plain(app.show[group.on]),plain(group.ids));
    assert.equal(group.status.textContent,' · '+group.names.length+' of '+group.names.length);
  }
});

test('Switches change later picks only, name the one or none case and leave choices by hand alone',async()=>{
  const app=await startApp({saved:{'luma-warning-accepted':'yes'}});
  const [scenes,dance,mirrors]=app.pickGroups, before=look(app);
  const heads=()=>app.pickGroups.map(group=>group.status.textContent);
  flip(scenes,'Silk');
  flip(dance,'Pop');
  flip(mirrors,'Sixfold');
  assert.deepEqual(heads(),[' · 15 of 16',' · 4 of 5',' · 6 of 7']);
  assert.deepEqual(look(app),before);
  app.setPicks(scenes,scenes.names.filter(name=>name!=='Julia'));
  app.setPicks(dance,dance.names.filter(name=>name!=='Pop'));
  app.setPicks(mirrors,mirrors.names.filter(name=>name!=='Left / right'));
  assert.deepEqual(heads(),[' · Stays on Julia',' · Only Pop',' · Stays on Left / right']);
  for(const group of app.pickGroups) app.setPicks(group,[...group.names]);
  assert.deepEqual(heads(),[' · Keeps the current scene',' · No dancers',' · No mirrors']);
  assert.deepEqual(look(app),before);
  app.scene(6);
  app.setDanceMode(4);
  app.chooseMirror(3);
  assert.deepEqual([app.show.scene,app.show.danceMode || app.show.dancers,app.show.mirror.current],[6,4,4]);
  app.fire('keydown',{key:'m'}); // An automatic pick.
  assert.equal(app.show.mirror.current,9);
  assert.equal(app.$('#mirror').textContent,'Auto');
});

// Runs the app's own frames at 120 beats a minute, half calm and half loud, and lists each new pick.
function playApp(app,seconds) {
  const {show,sound}=app, scenes=[], dance=[], mirrors=[];
  let opacity=0;
  app.hidePicture();
  app.step??=0;
  for(let i=0;i<seconds*50;i++) {
    const step=app.step++, kick=step%25<6, loud=step%1600>=800;
    const {scene,danceMode}=show, mirror=show.mirror.current;
    sound.update=()=>step%25===0;
    sound.levels=loud ? [kick ? .15 : .05,0,0,.025,.05,.05] : [kick ? .1 : .03,0,0,.02,0,0];
    app.frames.pop()(step*20);
    if(show.scene!==scene) scenes.push(show.scene);
    if(show.danceMode && show.danceMode!==danceMode) dance.push(show.danceMode);
    if(show.mirror.current!==mirror) mirrors.push(show.mirror.current);
    opacity=Math.max(opacity,show.danceOpacity);
  }
  return {scenes,dance,mirrors,opacity};
}

test('While music plays, what was just switched off is never picked',async()=>{
  const app=await startApp({saved:{'luma-warning-accepted':'yes'}});
  const [scenes,dance,mirrors]=app.pickGroups;
  playApp(app,20);
  // Switch off exactly the scenes still waiting in this round.
  const waiting=[...app.show.sceneBag.bag];
  assert.ok(waiting.length>0 && waiting.length<15);
  app.setPicks(scenes,scenes.names.filter((_,i)=>waiting.includes(i)));
  app.setPicks(dance,['Mirrors','Pop','Haze']);
  app.setPicks(mirrors,['Left / right','Four-way','Lotus','Sixfold','Octagon']);
  const picks=playApp(app,300), seen=list=>[...new Set(list)].sort((a,b)=>a-b);
  assert.deepEqual(seen(picks.scenes),[...scenes.names.keys()].filter(i=>!waiting.includes(i)));
  assert.deepEqual(seen(picks.dance),[1,4]);
  assert.deepEqual(seen(picks.mirrors),[4,8]);
});

test('A dance mode chosen by hand shows after Auto had none to pick',async()=>{
  const app=await startApp({saved:{'luma-warning-accepted':'yes'}});
  const dance=app.pickGroups[1];
  assert.equal(playApp(app,20).opacity,1);
  app.setPicks(dance,[...dance.names]);
  playApp(app,20);
  assert.equal(playApp(app,20).opacity,0);
  assert.equal(app.show.rhythm.active,true);
  app.setDanceMode(3);
  assert.equal(playApp(app,10).opacity,1);
});

test('The switches are saved when the page is hidden and come back after a reload',async()=>{
  const app=await startApp();
  const [scenes,dance,mirrors]=app.pickGroups;
  flip(scenes,'Hive');
  flip(scenes,'Halo');
  flip(dance,'Trio');
  app.setPicks(mirrors,[...mirrors.names]);
  flip(mirrors,'Lotus');
  app.fire('visibilitychange');
  assert.deepEqual(app.saved,{}); // The page is still visible.
  app.document.hidden=true;
  app.fire('visibilitychange');
  const {scenesOff,danceOff,mirrorsOff}=settingsIn(app.saved);
  assert.deepEqual([scenesOff,danceOff,mirrorsOff],[['Halo','Hive'],['Trio'],
    ['Left / right','Four-way','Triad','Sixfold','Octagon','Tiles']]);
  const later=await startApp({saved:app.saved});
  assert.deepEqual(later.pickGroups.map(group=>plain(group.switches.map(input=>input.checked))),
    app.pickGroups.map(group=>plain(group.switches.map(input=>input.checked))));
  assert.deepEqual(plain([later.show.danceOn,later.show.mirrorsOn]),[[1,2,3,5],[5]]);
  later.$('#reset').onclick();
  assert.ok(later.pickGroups.every(group=>group.switches.every(input=>input.checked)));
  assert.equal(later.show.scenesOn.length,16);
  assert.deepEqual(later.saved,{});
  assert.deepEqual(plain(later.settings.constructor.defaults.scenesOff),[]);
});

test('Damaged lists switch their own group on, and unknown names are dropped',async()=>{
  for(const bad of [undefined,null,'Silk',7,{0:'Silk'}]) {
    const app=await startApp({saved:stored({...custom,scenesOff:bad})});
    assert.deepEqual(plain(app.settings.values),{...custom,scenesOff:[]});
  }
  const app=await startApp({saved:stored({danceOff:['Stage',3,null,'Haze','Off','Auto','Haze',['Pop']]})});
  assert.deepEqual(plain(app.settings.values.danceOff),['Haze']);
  flip(app.pickGroups[1],'Solo');
  app.fire('pagehide');
  assert.deepEqual(settingsIn(app.saved).danceOff,['Solo','Haze']);
});

test('A first scene or Sixfold that is off is replaced at the start, without a fade or a save',async()=>{
  const all=(await startApp()).pickGroups.map(group=>plain(group.names));
  const without=(list,...names)=>list.filter(name=>!names.includes(name));
  for(let i=0;i<20;i++) {
    const app=await startApp({saved:stored({scene:'Halo',scenesOff:without(all[0],'Rush','Laser'),
      mirrorsOff:without(all[2],'Triad','Tiles')})});
    assert.ok([2,13].includes(app.show.scene));
    assert.ok([4,8].includes(app.show.mirror.current));
    assert.deepEqual([app.show.progress,app.show.mirror.blend],[1,1]);
    assert.equal(app.settings.values.scene,'Halo');
  }
  const none=await startApp({saved:stored({scene:'Halo',scenesOff:all[0],mirrorsOff:all[2]})});
  assert.deepEqual([none.show.scene,none.show.mirror.current,none.show.mirror.mode],[1,9,0]);
  const held=await startApp({saved:stored({scene:'Halo',scenesOff:['Halo'],shuffle:false})});
  assert.equal(held.show.scene,1);
});

test('T opens and closes the panel, and arrow keys keep the scene while it is open',async()=>{
  const app=await startApp({saved:{'luma-warning-accepted':'yes'}});
  const focused=[];
  app.$('#picks').focus=()=>focused.push(1);
  app.fire('keydown',{key:'t'});
  app.fire('keydown',{key:'ArrowRight'});
  app.fire('keydown',{key:'ArrowLeft'});
  assert.deepEqual([app.show.scene,focused.length],[0,1]);
  app.fire('keydown',{key:'t'});
  app.fire('keydown',{key:'ArrowRight'});
  assert.deepEqual([app.show.scene,focused.length],[1,1]);
});

// Serves version.json to a page with build aaa1111. Set build or reply to change the answer.
function publish(build) {
  const site={build,requests:[]};
  site.reply=async()=>({ok:true,json:async()=>({version:'1.1.0',build:site.build,builtAt:'2026-12-27T12:00:00Z'})});
  site.fetch=(...request)=>{site.requests.push(request);return site.reply();};
  site.open=async options=>{
    const app=await startApp({saved:{'luma-warning-accepted':'yes'},build:'aaa1111',fetch:site.fetch,...options});
    app.offer=()=>[!app.$('#update').hidden,!app.$('#newer').hidden];
    app.check=async()=>{app.fire('visibilitychange');await app.settle();};
    return app;
  };
  return site;
}

test('About shows the version, and an unstamped page never checks for another',async()=>{
  const site=publish('bbb2222');
  assert.equal((await site.open()).$('#version').textContent,'Version 1.0.0 (aaa1111)');
  site.requests.length=0;
  for(const build of [undefined,'dev']) {
    const app=await site.open({build});
    assert.equal(app.$('#version').textContent,'Development build');
    assert.equal(app.timers.length+site.requests.length,0);
    assert.deepEqual(app.offer(),[false,false]);
  }
});

test('Only a different build is offered, and the page never reloads by itself',async()=>{
  const site=publish('aaa1111'); // Its version number differs, but only the build counts.
  const app=await site.open();
  assert.deepEqual(app.offer(),[false,false]);
  site.build='bbb2222';
  await app.check();
  assert.deepEqual(app.offer(),[true,true]);
  assert.equal(app.$('#newer span').textContent,'Version 1.1.0 (bbb2222) is available');
  site.build='aaa1111';
  await app.check();
  assert.deepEqual(app.offer(),[false,false]);
  assert.equal(app.reloads.length,0);
});

test('The page checks after the warning, on return and every 15 minutes, one request at a time',async()=>{
  const site=publish('aaa1111');
  const app=await site.open({saved:{}});
  assert.equal(site.requests.length,0);
  app.$('#accept').onclick();
  await app.settle();
  assert.equal(site.requests.length,1);
  assert.equal(site.requests[0][0],'version.json');
  assert.equal(site.requests[0][1].cache,'no-store');
  const [[tick,ms]]=app.timers;
  assert.equal(ms,15*60*1000);
  app.document.hidden=true;
  tick();
  await app.check();
  assert.equal(site.requests.length,1);
  app.document.hidden=false;
  app.fire('visibilitychange');
  tick();
  assert.equal(site.requests.length,2);
  await app.settle();
  tick();
  assert.equal(site.requests.length,3);
});

test('Menus hide the offer without dismissing it, even when it arrives behind a panel',async()=>{
  const site=publish('aaa1111');
  const app=await site.open();
  app.fire('keydown',{key:'d'});
  site.build='bbb2222';
  await app.check();
  assert.deepEqual(app.offer(),[false,true]);
  app.fire('keydown',{key:'Escape'});
  assert.deepEqual(app.offer(),[true,true]);
  app.fire('keydown',{key:'s'});
  assert.deepEqual(app.offer(),[false,true]);
  app.fire('keydown',{key:'Escape'});
  assert.deepEqual(app.offer(),[true,true]);
});

test('Later hides the offer for that build only, and About keeps it',async()=>{
  const site=publish('bbb2222');
  const app=await site.open();
  app.$('#later').onclick();
  assert.deepEqual(app.offer(),[false,true]);
  await app.check();
  assert.deepEqual(app.offer(),[false,true]);
  assert.deepEqual((await site.open({session:app.session})).offer(),[false,true]);
  assert.deepEqual((await site.open()).offer(),[true,true]);
  site.build='ccc3333';
  await app.check();
  assert.deepEqual(app.offer(),[true,true]);
  app.$('#later').onclick();
  site.build='bbb2222';
  await app.check();
  assert.deepEqual(app.offer(),[false,true]);
  assert.equal(app.reloads.length,0);
});

test('Refresh reloads once and does not ask again if the old page comes back',async()=>{
  for(const button of ['#refresh','#refreshAbout']) {
    const site=publish('bbb2222');
    const app=await site.open();
    app.$(button).onclick();
    assert.equal(app.reloads.length,1);
    const {session}=app;
    assert.deepEqual((await site.open({session})).offer(),[false,true]);
    // The new page can be offered another build, and after that this one again.
    assert.deepEqual((await site.open({session,build:'bbb2222'})).offer(),[false,false]);
    site.build='ccc3333';
    const next=await site.open({session,build:'bbb2222'});
    assert.deepEqual(next.offer(),[true,true]);
    next.$('#refresh').onclick();
    site.build='bbb2222';
    assert.deepEqual((await site.open({session,build:'ccc3333'})).offer(),[true,true]);
  }
});

test('Failed and damaged version checks show nothing, and the next check still works',async()=>{
  const json=value=>async()=>({ok:true,json:async()=>value});
  const site=publish('bbb2222');
  const {reply}=site;
  for(const bad of [async()=>{throw TypeError('Failed to fetch');},()=>{throw Error('Blocked');},
    async()=>({ok:false,json:async()=>({version:'1.1.0',build:'bbb2222'})}),
    async()=>({ok:true,json:async()=>JSON.parse('<!doctype html>')}),
    ...[null,7,[],{},{version:'1.1.0'},{build:'bbb2222'}].map(json),
    ...[7,'','   ','abc def','abc\t','dev'].map(build=>json({version:'0.9.0',build})),
    ...[7,'',' \t '].map(version=>json({version,build:'ccc3333'}))]) {
    site.reply=bad;
    const app=await site.open();
    assert.deepEqual(app.offer(),[false,false]);
    assert.equal(app.frames.length,1);
    site.reply=reply;
    await app.check();
    assert.deepEqual(app.offer(),[true,true]);
    site.reply=bad; // A failure doesn't take back or replace a known update.
    await app.check();
    assert.deepEqual(app.offer(),[true,true]);
    assert.equal(app.$('#newer span').textContent,'Version 1.1.0 (bbb2222) is available');
  }
});

test('With blocked storage the offer and Later still work until the page closes',async()=>{
  const fail=()=>{throw Error('Access denied');};
  const app=await publish('bbb2222').open({storage:{getItem:fail,setItem:fail}});
  app.$('#accept').onclick();
  await app.settle();
  assert.deepEqual(app.offer(),[true,true]);
  app.$('#later').onclick();
  assert.deepEqual(app.offer(),[false,true]);
});
