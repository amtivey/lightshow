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
const show = Object.assign(new Sequence(scenes.length,Object.values(palettes)),{
  time:0,age:2,glow:1,motion:1,sensitivity:1,psychedelia:1,mirror:new Mirrors()
});
const sound = new Sound($('#music'));
show.interaction=new Interaction();
window.addEventListener('blur',()=>show.interaction.release());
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
    if (!menu && !show.paused && (document.fullscreenElement || sound.mode !== 'idle'))
      document.body.classList.add('clean');
  },3200);
}
function openMenu(name='') {
  menu = menu === name ? '' : name;
  for (const panel of all('.panel')) panel.hidden = panel.id !== menu;
  for (const b of all('[data-menu]')) b.setAttribute('aria-expanded',b.dataset.menu === menu);
  wake();
}
for (const b of all('[data-menu]')) b.onclick = () => openMenu(b.dataset.menu);
document.addEventListener('pointerdown',e => {
  if (!e.target.closest('.panel,[data-menu]')) openMenu();
});
document.addEventListener('pointermove',wake);
document.addEventListener('focusin',wake);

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
  all('#palettes button').forEach((b,k)=>b.setAttribute('aria-pressed',k===show.palette));
}
function scene(i) {
  show.sceneBag = new Shuffle();
  show.transition((i+scenes.length)%scenes.length,show.palette);
  show.restart();
  updateSelections();
  openMenu();
}
function palette(i) {
  show.paletteBag = new Shuffle();
  show.transition(show.scene,i%paletteNames.length);
  show.restart();
  updateSelections();
  openMenu();
}
choices('#scenes',scenes,name => '<svg class="accent"><use href="#'+name.toLowerCase()+'"/></svg>',scene);
choices('#palettes',paletteNames,name => '<span class="swatch">'+palettes[name].map(color =>
  '<i style="background:rgb('+color.map(c=>Math.round(255*Math.sqrt(c))).join(',')+')"></i>').join('')+'</span>',palette);
updateSelections();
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
  el.oninput = () => {
    show[el.id] = Number(el.value)/100;
    el.previousElementSibling.value = el.value+'%';
  };
  el.oninput();
}
function shuffle(enabled,interval=show.interval) {
  show.cycle = $('#cycle').checked = enabled;
  show.interval = interval;
  show.restart();
  for (const button of all('[data-beats]'))
    button.setAttribute('aria-pressed',enabled && +button.dataset.beats===interval);
}
for (const button of all('[data-beats]')) button.onclick = () => shuffle(true,+button.dataset.beats);
$('#cycle').onchange = () => shuffle($('#cycle').checked);
shuffle(true);
function chooseMirror(mode) {
  if (show.psychedelia === 0) {
    $('#psychedelia').value = '100';
    $('#psychedelia').oninput();
  }
  show.mirror.select(mode,show.paused);
  $('#mirror').textContent = Mirrors.names[show.mirror.mode];
}
$('#prevMirror').onclick = () => chooseMirror(show.mirror.mode-1);
$('#nextMirror').onclick = () => chooseMirror(show.mirror.mode+1);
$('#mirror').onclick = () => chooseMirror(0);
$('#reset').onclick = () => {
  for (const el of sliders) { el.value='100'; el.oninput(); }
  show.mirror = new Mirrors();
  $('#mirror').textContent = 'Auto';
  shuffle(true,8);
};
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { notice('Full screen is unavailable in this browser window.'); }
}
$('#fullscreen').onclick = fullscreen;
function bindCanvas(canvas) {
  show.interaction.bind(canvas,()=>!menu && !show.paused);
  canvas.ondblclick = e=>{ if (!e.sourceCapabilities?.firesTouchEvents) fullscreen(); };
}
bindCanvas($('#visual'));
document.onfullscreenchange = () => {
  $('#fullscreen use').setAttribute('href',document.fullscreenElement?'#exit':'#full');
  wake();
};
const bars = Array.from({length:8},() => $('#meter').appendChild(document.createElement('i')));
sound.changed = () => {
  if (sound.mode!=='idle') show.dynamics=new Dynamics();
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
  if (e.dataTransfer.files.length) play(e.dataTransfer.files[0]);
});
window.addEventListener('pagehide',() => sound.stop());
document.addEventListener('keydown',e => {
  if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.target.matches('input') && (e.key.startsWith('Arrow') || e.key===' ')) return;
  if (e.key===' ' && e.target.matches('button:focus-visible')) return;
  const key = e.key.toLowerCase();
  if (key === 'h') {
    clearTimeout(idleTimer);
    if (menu) openMenu();
    document.body.classList.toggle('clean');
    return;
  }
  wake();
  const actions = {
    ' ': () => pause(!show.paused), arrowleft: () => scene(show.scene-1), arrowright: () => scene(show.scene+1),
    p: () => palette(show.palette+1), f: fullscreen, s: () => openMenu('settings'), d: () => openMenu('sources'),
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
    show.interaction.advance(dt);
    if (show.advance(dt,beat,sound.levels)) updateSelections();
    show.mirror.advance(dt,beat,show.holdMirrors);
    show.age = beat ? 0 : show.age + dt;
    const d=show.dynamics;
    show.time += dt * show.motion * (.085+.63*d.intensity+show.sensitivity*
      (d.drive*(.44*sound.energy+.56*sound.bass+1.45*sound.kick)+3.7*d.burst));
    bars.forEach((bar,i) => bar.style.height = (2+17*sound.spectrum[i*7+4])+'px');
  }
  render(show,sound);
  requestAnimationFrame(animate);
}
function useCanvas(error) {
  console.warn(error);
  const old = $('#visual');
  const canvas = old.cloneNode();
  old.replaceWith(canvas);
  show.interaction.release();
  bindCanvas(canvas);
  render = fallback(canvas);
  $('#renderer').textContent = 'Canvas 2D';
  $('#renderer').title = error.message;
  if (error.message !== 'WebGPU unavailable') notice(error.message.slice(0,160));
}
webGPU($('#visual'),useCanvas).then(draw => render=draw).catch(useCanvas)
  .finally(()=>requestAnimationFrame(animate));
