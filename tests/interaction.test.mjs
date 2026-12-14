import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const Interaction=runInNewContext(readFileSync(new URL('../web/interaction.js',import.meta.url),'utf8')+'\nInteraction');
const tick=(input,n)=>{ for (let i=0;i<n;i++) input.advance(1/60); };

test('hover fades, a quick tap still ripples, and released contacts expire',()=>{
  const input=new Interaction();
  input.input(1,.1,.6,false);
  tick(input,5);
  assert.ok(input.points[0].strength>0 && input.points[0].age<0);
  tick(input,120);
  assert.equal(input.points.length,0);
  input.input(1,.4,.5,true);
  input.release(1);
  tick(input,30);
  assert.ok(Math.abs(input.points[0].age-.5)<.001);
  tick(input,100);
  assert.equal(input.points.length,0);
});

test('captured touch drags track independently, handle cancellation and respect open menus',()=>{
  const input=new Interaction();
  const canvas={getBoundingClientRect:()=>({left:20,top:10,width:400,height:200}),
    setPointerCapture(){},hasPointerCapture:()=>true};
  let enabled=false;
  input.bind(canvas,()=>enabled);
  const touch=pointerId=>({pointerId,button:0,clientX:120,clientY:110,pointerType:'touch'});
  canvas.onpointerdown(touch(1));
  assert.equal(input.points.length,0);
  enabled=true;
  canvas.onpointermove(touch(1));
  assert.equal(input.points.length,0,'closing a menu must not start a drag');
  for(let i=1;i<=5;i++) canvas.onpointerdown(touch(i));
  assert.equal(input.points.length,4);
  canvas.onpointermove({...touch(2),clientX:320});
  canvas.onpointercancel(touch(1));
  canvas.onpointermove(touch(5));
  tick(input,120);
  assert.equal(input.points.length,3);
  assert.ok(Math.abs(input.points[0].x-.75)<.001);
  assert.equal(input.points[1].x,.25);
  assert.equal(input.points[1].y,.5);
  input.release();
  tick(input,120);
  assert.equal(input.points.length,0);
});
