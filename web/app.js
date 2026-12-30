'use strict';
const $ = selector => document.querySelector(selector);
const all = selector => Array.from(document.querySelectorAll(selector));
const scenes = ['Silk','Halo','Rush','Terrain',
  'Julia','Plasma','Galaxy','Crystal','Aurora','Orbit','Hive','Ripple','Nebula','Laser','Coral','Torus'];
for (let i=4;i<scenes.length;i++) {
  const points = Array.from({length:64},(_,j)=>{
    const a=j*Math.PI/32, r=8+3*Math.cos(a*(3+i%6));
    return [12+r*Math.cos(a),12+r*Math.sin(a)].join(',');
  });
  $('svg').insertAdjacentHTML('beforeend','<symbol id="'+scenes[i].toLowerCase()+
    '" viewBox="0 0 24 24"><polygon points="'+points.join(' ')+'"/></symbol>');
}
const paletteNames = Object.keys(palettes);
const colorNames = ['Follow music','Shuffle',...paletteNames];
const danceNames = ['Off','Solo','Mirrors','Pop','Trio','Haze','Auto'];
// The groups of the picks panel. Each name is also the saved ID, and ids are its numbers in show.
const pickGroups = [
  {title:'Scenes', items:'scenes', off:'scenesOff', on:'scenesOn',
    names:scenes, ids:[...scenes.keys()], one:'Stays on ', none:'Keeps the current scene'},
  {title:'Dance', items:'dance modes', off:'danceOff', on:'danceOn',
    names:danceNames.slice(1,-1), ids:[...danceNames.keys()].slice(1,-1), one:'Only ', none:'No dancers'},
  {title:'Mirrors', items:'mirrors', off:'mirrorsOff', on:'mirrorsOn',
    names:Mirrors.names.slice(1,-1), ids:Mirrors.auto, one:'Stays on ', none:'No mirrors'}
];
const settings = new Settings({...Object.fromEntries(pickGroups.map(group => [group.off,group.names])),
  scene:scenes, palette:colorNames, dance:danceNames, mirror:Mirrors.names,
  shuffle:[true,false], beats:[8,16,32]});
const show = Object.assign(new Sequence(scenes.length,Object.values(palettes)),{
  time:0,age:2,glow:1,motion:1,sensitivity:1,psychedelia:1,mirror:new Mirrors()
});
const sound = new Sound($('#music'));
let menu = '', idleTimer, noticeTimer, render;
function notice(text) {
  $('#notice').textContent = text;
  $('#notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => $('#notice').hidden = true, 6200);
}
function wake() {
  document.body.classList.remove('clean');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!menu && !show.paused && !$('#update:focus-within') &&
        (document.fullscreenElement || sound.mode !== 'idle'))
      document.body.classList.add('clean');
  },3200);
}
function openMenu(name='') {
  menu = menu === name ? '' : name;
  for (const panel of all('.panel')) panel.hidden = panel.id !== menu;
  for (const b of all('[data-menu]')) b.setAttribute('aria-expanded',b.dataset.menu === menu);
  if (menu==='picks') $('#picks').focus();
  syncOffer();
  wake();
}
for (const b of all('[data-menu]')) b.onclick = () => openMenu(b.dataset.menu);
document.addEventListener('pointerdown',e => {
  if (!e.target.closest('.panel,[data-menu]')) openMenu();
});
document.addEventListener('pointermove',wake);
document.addEventListener('focusin',wake);

// Reset leaves this key alone. Without storage the warning returns on every start.
const warningKey='luma-warning-accepted';
const warning=$('#warning');
let accepted=false;
try { accepted=localStorage.getItem(warningKey)==='yes'; } catch {}
const started=new Promise(resolve=>{
  if(accepted) return resolve();
  $('#accept').onclick=()=>{
    accepted=true;
    try { localStorage.setItem(warningKey,'yes'); } catch {}
    warning.close();
    resolve();
  };
  // Escape or Back can still close the dialog in browsers without closedby="none".
  warning.onclose=()=>{ if(!accepted) warning.showModal(); };
  warning.showModal();
  // Loading a link with #about moves focus out of the dialog.
  window.addEventListener('load',()=>$('#warning-title').focus());
});

const about=$('#about');
const portraits=all('#about canvas').map(canvas=>canvas.getContext('2d'));
const performances=[windowFrames,stageFrames,studioFrames];
function drawCredits() {
  portraits.forEach((ctx,i)=>{
    ctx.clearRect(0,0,360,540);
    ctx.fillStyle='#100e1e';
    silhouette(ctx,performances[i],show.danceBeat);
  });
}
function openAbout() {
  openMenu();
  drawCredits();
  about.showModal();
}
$('#credits').onclick=openAbout;
about.onclick=e=>{
  const r=about.getBoundingClientRect();
  if(e.target===about && (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)) about.close();
};
about.onclose=()=>{
  if(location.hash==='#about') history.replaceState(null,'',location.href.split('#')[0]);
  wake();
};
started.then(()=>{ if(location.hash==='#about') openAbout(); });
window.addEventListener('hashchange',()=>{
  if(!accepted) return;
  if(location.hash==='#about') openAbout();
  else if(about.open) about.close();
});

const meta = name => $('meta[name="'+name+'"]')?.content;
function syncOffer() {
  $('#update').hidden = !!menu || !updates.offered;
}
const updates = new Updates(meta('app-version') && meta('app-build'),() => {
  const {latest,offered} = updates;
  $('#newer').hidden = !latest;
  if (latest) $('#newer span').textContent = 'Version '+latest.version+' ('+latest.build+') is available';
  if (offered || $('#update:focus-within')) wake();
  syncOffer();
});
$('#refresh').onclick = $('#refreshAbout').onclick = () => {
  updates.answer();
  location.reload();
};
$('#later').onclick = () => updates.answer();
if (updates.stamped) {
  $('#version').textContent = 'Version '+meta('app-version')+' ('+updates.build+')';
  started.then(() => {
    updates.check();
    setInterval(() => updates.check(),15*60*1000);
    document.addEventListener('visibilitychange',() => updates.check());
  });
}

const tick = '<svg class="tick"><use href="#check"/></svg>';
function choices(target,names,icon,select) {
  names.forEach((name,i) => {
    const b = document.createElement('button');
    b.innerHTML = icon(name) + name + tick;
    b.onclick = () => select(i);
    $(target).appendChild(b);
  });
}
function updateSelections() {
  $('#scene span').textContent = scenes[show.scene];
  $('#scene use').setAttribute('href','#'+scenes[show.scene].toLowerCase());
  all('#scenes button').forEach((b,k) => b.setAttribute('aria-pressed',k===show.scene));
  const selected=show.colorMode==='mood' ? 0 : show.colorMode==='shuffle' ? 1 : show.palette+2;
  all('#palettes button').forEach((b,k)=>b.setAttribute('aria-pressed',k===selected));
  const name=paletteNames[show.palette];
  $('#palettes h2').textContent='Color palette · '+name;
  $('#colors').title='Color palette · '+name+' (P)';
  const swatch=show.palettes[show.palette].map(rgb);
  $('#colors span').style.background='linear-gradient(135deg,'+swatch.join(',')+')';
}
function scene(i) {
  show.sceneBag = new Shuffle();
  show.transition((i+scenes.length)%scenes.length,show.palette);
  show.restart();
  settings.set('scene',scenes[show.scene]);
  updateSelections();
  openMenu();
}
function palette(i) {
  show.paletteBag = new Shuffle();
  show.colorMode=i===-2 ? 'mood' : i===-1 ? 'shuffle' : 'manual';
  if (i>=0) show.changePalette(i%paletteNames.length,show.period*2);
  else if (i===-2) show.mood.cooldown=0;
  else show.changePalette(show.nextPalette(),show.period*2);
  settings.set('palette',i>=0 ? paletteNames[show.palette] : colorNames[i+2]);
  updateSelections();
  openMenu();
}
choices('#scenes',scenes,name => '<svg class="accent"><use href="#'+name.toLowerCase()+'"/></svg>',scene);
function rgb(color) { return 'rgb('+color.map(c=>Math.round(255*Math.sqrt(c))).join(',')+')'; }
choices('#palettes',colorNames,name => palettes[name] ?
  '<span class="swatch">'+palettes[name].map(color=>'<i style="background:'+rgb(color)+'"></i>').join('')+'</span>' :
  '<svg class="accent"><use href="#'+(name==='Shuffle'?'rush':'signal')+'"/></svg>',i=>palette(i-2));
$('#prev').onclick = () => scene(show.scene-1);
$('#next').onclick = () => scene(show.scene+1);
function pause(value) {
  show.paused = value;
  $('#toggle use').setAttribute('href',value?'#play':'#pause');
  $('#toggle').title = value?'Resume (Space)':'Pause (Space)';
  if (sound.mode==='demo' || sound.mode==='file') {
    if (value) sound.player.pause();
    else sound.player.play().catch(() => notice('Could not resume playback.'));
  }
  wake();
}
$('#toggle').onclick = () => pause(!show.paused);
const sliders = all('input[type=range]');
for (const el of sliders) {
  el.oninput = event => {
    show[el.id] = Number(el.value)/100;
    settings.set(el.id,Number(el.value));
    el.previousElementSibling.value = el.value+'%';
    if(el.id==='dancerShare') {
      el.setAttribute('aria-valuetext',el.value+'%');
      if(event && show.dancers===0 && show.dancerShare>0) chooseDance(1);
    }
  };
}
function shuffle(enabled,interval=show.interval) {
  show.cycle = $('#cycle').checked = enabled;
  show.interval = interval;
  show.restart();
  settings.set('shuffle',enabled);
  settings.set('beats',interval);
  if (!enabled) settings.set('scene',scenes[show.scene]);
  for (const button of all('[data-beats]'))
    button.setAttribute('aria-pressed',enabled && +button.dataset.beats===interval);
}
for (const button of all('[data-beats]')) button.onclick = () => shuffle(true,+button.dataset.beats);
$('#cycle').onchange = () => shuffle($('#cycle').checked);
const danceOrder=[0,6,1,2,3,4,5];
function chooseDance(direction) {
  const index=danceOrder.indexOf(show.dancers);
  setDanceMode(direction ? danceOrder[(index+direction+7)%7] : 0);
}
function setDanceMode(mode) {
  show.dancers=mode;
  if (show.dancers===6) show.director=new DanceDirector();
  show.cast.enter(show.danceMode);
  $('#dance').textContent=danceNames[show.dancers];
  settings.set('dance',danceNames[show.dancers]);
}
$('#prevDance').onclick=()=>chooseDance(-1);
$('#nextDance').onclick=()=>chooseDance(1);
$('#dance').onclick=()=>chooseDance(0);

function chooseMirror(mode) {
  if (show.psychedelia === 0) {
    $('#psychedelia').value = '100';
    $('#psychedelia').oninput();
  }
  show.mirror.select(mode,show.paused,show.mirrorsOn);
  $('#mirror').textContent = Mirrors.names[show.mirror.mode];
  settings.set('mirror',Mirrors.names[show.mirror.mode]);
}
$('#prevMirror').onclick = () => chooseMirror(show.mirror.mode-1);
$('#nextMirror').onclick = () => chooseMirror(show.mirror.mode+1);
$('#mirror').onclick = () => chooseMirror(0);

// Changing the switches never changes what is on screen, only later picks.
function syncPicks(group) {
  const off = settings.values[group.off];
  const on = group.names.filter(name => !off.includes(name));
  show[group.on] = group.ids.filter((_,i) => !off.includes(group.names[i]));
  if (group.on==='scenesOn') show.sceneBag = new Shuffle();
  group.status.textContent = ' · '+(!on.length ? group.none : on.length===1 ? group.one+on[0] :
    on.length+' of '+group.names.length);
  group.switches.forEach((input,i) => input.checked = !off.includes(group.names[i]));
}
function setPicks(group,off) {
  settings.set(group.off,off);
  syncPicks(group);
}
for (const group of pickGroups) {
  const add = (parent,tag,text='',attributes={}) => {
    const el = document.createElement(tag);
    el.textContent = text;
    for (const name in attributes) el.setAttribute(name,attributes[name]);
    parent.appendChild(el);
    return el;
  };
  const box = add($('#picks'),'div','',{role:'group','aria-label':group.title});
  const head = add(box,'div','',{class:'pick-head'});
  group.status = add(add(head,'h3',group.title),'span');
  add(head,'button','All on',{'aria-label':'All '+group.items+' on'}).onclick = () => setPicks(group,[]);
  add(head,'button','All off',{'aria-label':'All '+group.items+' off'}).onclick = () => setPicks(group,[...group.names]);
  group.switches = group.names.map(name => {
    const input = add(add(box,'label',name),'input','',{type:'checkbox',role:'switch'});
    input.onchange = () => setPicks(group,group.names.filter((_,i) => !group.switches[i].checked));
    return input;
  });
}
function applySettings() {
  const {scene,palette,dance,mirror,shuffle:cycle,beats} = settings.values;
  const mode = Mirrors.names.indexOf(mirror);
  show.colorMode = palette==='Follow music' ? 'mood' : palette==='Shuffle' ? 'shuffle' : 'manual';
  show.mood.cooldown = 0;
  show.paletteBag = new Shuffle();
  pickGroups.forEach(syncPicks);
  let first = scenes.indexOf(scene);
  const on = show.scenesOn;
  if (cycle && on.length && !on.includes(first)) first = on[Math.floor(Math.random()*on.length)];
  show.transition(first,paletteNames.indexOf(show.colorMode==='manual' ? palette : 'Tidal'));
  for (const el of sliders) { el.value=settings.values[el.id]; el.oninput(); }
  setDanceMode(danceNames.indexOf(dance));
  show.mirror = new Mirrors();
  if (mode) show.mirror.select(mode,show.paused);
  else if (!show.mirrorsOn.includes(show.mirror.current)) show.mirror.select(0,true,show.mirrorsOn);
  $('#mirror').textContent = mirror;
  shuffle(cycle,beats);
  updateSelections();
}
// While paused, changes apply without a fade.
show.paused = true;
applySettings();
show.paused = false;
$('#reset').onclick = () => {
  settings.reset();
  applySettings();
  openMenu();
};
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { notice('Full screen is unavailable in this browser window.'); }
}
$('#fullscreen').onclick = fullscreen;
$('#visual').ondblclick = fullscreen;
document.onfullscreenchange = () => {
  $('#fullscreen use').setAttribute('href',document.fullscreenElement?'#exit':'#full');
  wake();
};
const bars = Array.from({length:8},() => $('#meter').appendChild(document.createElement('i')));
sound.changed = () => {
  // Forget the old beat, but let the director fade the current dancers out.
  show.rhythm=new DanceRhythm();
  if (sound.mode!=='idle') {
    show.dynamics=new Dynamics();
    show.mood=new Mood();
  }
  $('#stop').hidden = sound.mode==='idle';
  $('#demo').hidden = sound.mode!=='idle';
  $('#track').textContent = sound.title || '';
  $('#connect span').textContent = sound.mode==='idle'?'Connect audio':'Change audio';
  show.restart();
  if (show.paused) pause(false);
  wake();
};
async function play(file) {
  openMenu();
  try { await sound.play(file); }
  catch (e) {
    if (e.name==='AbortError') return;
    sound.stop();
    notice('Could not play this audio. Try an MP3 or WAV file.');
  }
}
$('#demo').onclick = () => play();
$('#stop').onclick = () => sound.stop();
$('#share').onclick = async () => {
  openMenu();
  try { await sound.share(); }
  catch (e) {
    if (e.name==='NotAllowedError' || e.name==='AbortError') notice('Sharing cancelled. You can also open an audio file.');
    else { if (sound.mode==='shared') sound.stop(); notice(e.message); }
  }
};
$('#open').onclick = () => $('#file').click();
$('#file').onchange = e => {
  const file = e.target.files[0];
  if (file) play(file);
  e.target.value = '';
};
window.addEventListener('dragover',e => e.preventDefault());
window.addEventListener('drop',e => {
  e.preventDefault();
  if (accepted && e.dataTransfer.files.length) play(e.dataTransfer.files[0]);
});
window.addEventListener('pagehide',() => {
  settings.flush();
  sound.stop();
});
document.addEventListener('visibilitychange',() => { if (document.hidden) settings.flush(); });
document.addEventListener('keydown',e => {
  if (!accepted || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  if (about.open) {
    if(e.key.toLowerCase()==='i') about.close();
    return;
  }
  if (e.target.matches('input') && (e.key.startsWith('Arrow') || e.key===' ')) return;
  if (menu==='picks' && e.key.startsWith('Arrow')) return;
  if (e.key===' ' && e.target.matches('button:focus-visible')) return;
  const key = e.key.toLowerCase();
  if (key === 'h') {
    clearTimeout(idleTimer);
    if (e.target.closest('#update')) e.target.blur();
    if (menu) openMenu();
    document.body.classList.toggle('clean');
    return;
  }
  wake();
  const actions = {
    ' ': () => pause(!show.paused), arrowleft: () => scene(show.scene-1), arrowright: () => scene(show.scene+1),
    p: () => palette(show.palette+1), f: fullscreen, s: () => openMenu('settings'), d: () => openMenu('sources'),
    t: () => openMenu('picks'),
    v: () => chooseDance(1),
    i: openAbout,
    m: () => chooseMirror(0),
    k: () => {
      $('#psychedelia').value = show.psychedelia ? '0' : '100';
      $('#psychedelia').oninput();
    },
    a: () => { shuffle(!show.cycle); notice(show.cycle?'Shuffling every '+show.interval+' beats':'Shuffle off'); },
    escape: () => openMenu()
  };
  if (/^[1-4]$/.test(key)) scene(Number(key)-1);
  else if (actions[key]) { e.preventDefault(); actions[key](); }
});

let last = 0;
function animate(now) {
  const dt = Math.min(.08,(now-last)*.001);
  last = now;
  if (!show.paused) {
    const beat = sound.update(dt);
    let changed=show.advance(dt,beat,sound.levels);
    if (sound.mode!=='idle') {
      const mood=show.mood.advance(dt,beat,sound.levels,show.dynamics);
      if (show.colorMode==='mood' && mood && mood!==paletteNames[show.palette]) {
        show.changePalette(paletteNames.indexOf(mood),show.dynamics.burst>.6 ? .32 : Math.max(1.2,show.period*3));
        show.mood.cooldown=2.8;
        changed=true;
      }
    }
    if (changed) updateSelections();
    show.mirror.advance(dt,beat,show.holdMirrors,show.mirrorsOn);
    show.age = beat ? 0 : show.age + dt;
    const d=show.dynamics;
    show.time += dt * show.motion * (.085+.63*d.intensity+show.sensitivity*
      (d.drive*(.44*sound.energy+.56*sound.bass+1.45*sound.kick)+3.7*d.burst));
    bars.forEach((bar,i) => bar.style.height = (2+17*sound.spectrum[i*7+4])+'px');
  }
  render(show,sound);
  if(about.open && !show.paused && show.motion>0) drawCredits();
  requestAnimationFrame(animate);
}
function useCanvas(error) {
  console.warn(error);
  const old = $('#visual');
  const canvas = old.cloneNode();
  old.replaceWith(canvas);
  canvas.ondblclick = fullscreen;
  render = fallback(canvas);
  $('#renderer').textContent = 'Canvas 2D';
  $('#renderer').title = error.message;
  if (error.message !== 'WebGPU unavailable') notice(error.message.slice(0,160));
}
webGPU($('#visual'),useCanvas).then(draw => render=draw).catch(useCanvas)
  .then(()=>started).then(()=>requestAnimationFrame(animate));
