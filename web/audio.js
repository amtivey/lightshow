// Stereo FFT analysis. Each power bin adds the two channels independently.
class Sound {
  constructor(player) {
    this.player = player;
    this.demoURL = player.getAttribute('src');
    this.mode = 'idle';
    this.spectrum = new Float32Array(64);
    this.levels = new Float32Array(6);
    this.left = new Float32Array(1024);
    this.right = new Float32Array(1024);
    this.power = new Float32Array(1024);
    this.clear();
  }
  clear() {
    this.power.fill(0);
    this.levels.fill(0);
    this.spectrum.fill(0);
    this.bass = this.mid = this.treble = this.energy = this.kick = 0;
    this.meanFlux = this.meanLow = 0;
    this.peak = .025;
    this.since = 1;
  }
  init() {
    if (!this.context) {
      const ctx = this.context = new AudioContext({latencyHint:'interactive'});
      const split = this.split = ctx.createChannelSplitter(2);
      this.channels = [0,1].map(i => {
        const analyzer = ctx.createAnalyser();
        analyzer.fftSize = 2048;
        analyzer.smoothingTimeConstant = 0;
        split.connect(analyzer,i);
        return analyzer;
      });
      const music = ctx.createMediaElementSource(this.player);
      music.connect(ctx.destination);
      music.connect(split);
    }
    return this.context.resume();
  }
  stop() {
    this.player.pause();
    this.input?.disconnect();
    this.input = null;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    if (this.objectURL) URL.revokeObjectURL(this.objectURL);
    this.objectURL = null;
    this.mode = 'idle';
    this.clear();
    this.changed?.();
  }
  async play(file) {
    this.stop();
    const ready = this.init();
    this.player.src = file ? (this.objectURL = URL.createObjectURL(file)) : this.demoURL;
    this.mode = file ? 'file' : 'demo';
    this.title = file?.name || 'Luma demo';
    this.changed();
    await Promise.all([ready, this.player.play()]);
  }
  async share() {
    if (!navigator.mediaDevices?.getDisplayMedia)
      throw Error('Audio sharing is unavailable here. Try Edge or Chrome on HTTPS or localhost, or open a file.');
    const ready = this.init();
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video:{displaySurface:'monitor',frameRate:1},
      audio:{suppressLocalAudioPlayback:false,echoCancellation:false,noiseSuppression:false,autoGainControl:false},
      systemAudio:'include',selfBrowserSurface:'exclude',monitorTypeSurfaces:'include'
    });
    const [video] = stream.getVideoTracks();
    const tab = video?.getSettings().displaySurface === 'browser';
    stream.getVideoTracks().forEach(t => t.stop());
    const [audio] = stream.getAudioTracks();
    if (!audio || audio.readyState === 'ended')
      throw Error('No sound was shared. Select a tab or your entire screen and turn on audio sharing.');
    this.stop();
    this.stream = stream;
    // Only the analysis graph hears the shared audio. Never replay it.
    this.input = this.context.createMediaStreamSource(new MediaStream([audio]));
    this.input.connect(this.split);
    this.mode = 'shared';
    this.title = tab ? 'Tab audio' : 'System audio';
    audio.onended = () => { if (stream === this.stream) this.stop(); };
    this.changed();
    await ready;
  }
  update(dt) {
    if (this.mode === 'idle') return false;
    this.channels[0].getFloatFrequencyData(this.left);
    this.channels[1].getFloatFrequencyData(this.right);
    const hz = this.context.sampleRate / 2048;
    let low=0, mid=0, high=0, flux=0;
    this.levels.fill(0);
    for (let i=1; i<1024 && i*hz<18000; i++) {
      const p = 10**(this.left[i]/10) + 10**(this.right[i]/10);
      const freq = i*hz;
      const region = (freq>=100)+(freq>=250)+(freq>=650)+(freq>=1600)+(freq>=4500);
      this.levels[region] += p;
      flux += Math.max(0,p-this.power[i]) * (freq<180 ? 2 : .35);
      this.power[i] = p;
      if (freq<180) low += p;
      else if (freq<2400) mid += p;
      else high += p;
    }
    const total = Math.sqrt(low+mid+high);
    for (let i=0;i<6;i++) this.levels[i] = Math.sqrt(this.levels[i]);
    this.peak = Math.max(.001,total,this.peak*Math.exp(-dt/1.2));
    const follow = (v,target,decay=.12) => {
      const level = Math.min(1, Math.sqrt(Math.max(0,target-.00002)/this.peak));
      return v + (level-v)*(1-Math.exp(-dt/(level > v ? .012 : decay)));
    };
    this.bass = follow(this.bass, Math.sqrt(low), .155);
    this.mid = follow(this.mid, 1.3*Math.sqrt(mid));
    this.treble = follow(this.treble, 2.3*Math.sqrt(high), .075);
    this.energy = follow(this.energy, total, .14);
    for (let i=0;i<64;i++) {
      const bin = Math.min(1023, Math.max(1, 35*(16000/35)**(i/63)/hz));
      let p = 0;
      for (let b=Math.round(bin*.95); b<=Math.min(1023,Math.round(bin*1.05)); b++)
        p = Math.max(p,this.power[b]);
      this.spectrum[i] = follow(this.spectrum[i], Math.sqrt(p)*(1.4+.055*i));
    }
    this.since += dt;
    this.kick *= Math.exp(-dt/.135);
    const beat = this.since>=.21 && total>.00025 && flux>Math.max(3.1*this.meanFlux,.017*this.peak**2)
                 && (low>this.meanLow*1.18 || flux>.1*this.peak**2);
    if (beat) { this.kick=1; this.since=0; }
    this.meanFlux += (flux-this.meanFlux)*(1-Math.exp(-dt/.3));
    this.meanLow += (low-this.meanLow)*(1-Math.exp(-dt/.23));
    return beat;
  }
}
