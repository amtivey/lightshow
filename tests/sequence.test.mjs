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
