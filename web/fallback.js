// Lightweight renderer for browser profiles without access to a GPU adapter.
function fallback(canvas) {
  const screen = canvas.getContext('2d',{alpha:false});
  const source = document.createElement('canvas');
  const ctx = source.getContext('2d',{alpha:false});
  const {sin,cos,PI} = Math;
  const dust = Array.from({length:1700}, () => [Math.random(),Math.random(),Math.random()]);
  // Keep the CPU path bounded on high-DPI screens.
  const field = document.createElement('canvas');
  const pixels = field.getContext('2d');
  function procedural(scene,weight,w,h,show,s) {
    const t=show.time, g=show.sensitivity*show.dynamics.drive, b=s.bass*g, k=s.kick*g;
    const width=Math.round(220*Math.sqrt(w/h)), height=Math.round(220*Math.sqrt(h/w));
    if (field.width!==width || field.height!==height) { field.width=width; field.height=height; }
    const image=pixels.createImageData(width,height);
    const ridge = d => 1/(1+80*d*d);
    const wheel = Array.from({length:256},(_,i)=>{
      const v=i*4/256, j=Math.floor(v);
      return [0,1,2].map(c=>{
        const base=show.colors[j][c]*(1-v+j)+show.colors[j+1][c]*(v-j);
        const hue=.5+.5*cos(i*PI/128+t*.5-c*2.0944);
        return 255*(base+show.psychedelia*hue*hue)/(1+show.psychedelia);
      });
    });
    for(let i=0;i<width*height;i++){
      let x=(2*(i%width)-width)/height, y=2*Math.floor(i/width)/height-1;
      const r=Math.sqrt(x*x+y*y), a=Math.atan2(y,x);
      const amp=g*s.spectrum[Math.floor(Math.abs(a)*20)];
      let v=0;
      switch(scene){
        case 4: case 14: {
          x*=1.2-.2*b; y*=1.2-.2*b;
          for(let n=0;n<21 && x*x+y*y<4;n++) {
            const z=x*x-y*y;
            y=(scene===4?2*x*y+.15:Math.abs(2*x*y)-.54)+.06*sin(t*.4);
            x=z+(scene===4?-.75:-.51)+.04*cos(t*.6);
            v+=.028+.13*ridge(y);
          }
          break;
        }
        case 5: v=ridge(sin(5*a+5/(r+.1)+t)+.67*sin(11/(r+.1)-3*t+b)); break;
        case 6: v=(.2+ridge(sin(3*a+9*Math.log(r+.15)+t/(r+.4)+b)))*Math.exp(-r); break;
        case 7:
          for(let n=0;n<6;n++){
            const u=Math.abs(x), z=Math.abs(y);
            x=1.2*u-z-.63; y=u+1.2*z-.82+.08*sin(t*.6);
            v+=ridge(Math.abs(x)+Math.abs(y)-.6-.14*b)*.44;
          }
          break;
        case 8: v=ridge(y+.4*sin(4*x+t)+.16*cos(8*x-t)-amp*.25)*(.75+.25*cos(82*x+t)); break;
        case 9: v=ridge(4*(r-.62-.24*sin(6*a+t)-.12*b)); break;
        case 10: v=ridge(cos(17*x)+2*cos(8.5*x)*cos(14.72*y)+sin(5*r-t)); break;
        case 11: v=ridge(sin(16*r-t)+sin(17*Math.hypot(x+.74,y)-2*t)); break;
        case 12: v=ridge(sin(6*x+sin(t+5*y))+cos(6*y+sin(6*x-t))); break;
        case 13: v=ridge(sin(17*a+2*r+t)+.3*sin(x*8+t)); break;
        case 15: v=ridge(sin(15*r+5*a+t))*ridge(2*(r-.65-.12*b)); break;
      }
      const rgb=wheel[Math.floor(64*r+38*v+32*sin(a*3+t*.25))&255];
      for(let c=0;c<3;c++) image.data[i*4+c]=rgb[c]*v*(1.3+k+amp+.5*g*s.treble);
      image.data[i*4+3]=255;
    }
    pixels.putImageData(image,0,0);
    ctx.globalAlpha=weight;
    ctx.drawImage(field,0,0,w,h);
  }
  function reflect(w,h,mode,time,strength) {
    if (strength<=0) return;
    screen.save();
    screen.globalAlpha = strength;
    screen.translate(w/2,h/2);
    if (mode>=4 && mode<=7) {
      const n = [3,5,6,8][mode-4];
      const radius = Math.hypot(w,h)*.5;
      const arc = PI/n;
      screen.rotate(-time*.135);
      for (let i=0;i<2*n;i++) {
        screen.save();
        screen.rotate(i*arc);
        screen.beginPath();
        screen.moveTo(0,0);
        screen.arc(0,0,radius,-.001,arc+.001);
        screen.closePath();
        screen.clip();
        if (i%2) { screen.rotate(arc); screen.scale(1,-1); }
        screen.rotate(arc*.5+.16*sin(.5*time));
        screen.drawImage(source,-radius*.47,-radius,radius*1.6,radius*2);
        screen.restore();
      }
    } else if (mode===8) {
      for (const sx of [-1,1]) for(const sy of [-1,1]) {
        screen.save();
        screen.scale(sx,sy);
        screen.drawImage(source,0,0,w/2,h/2);
        screen.restore();
      }
    } else {
      const mx = mode===1 || mode===3, my = mode===2 || mode===3;
      const x = mx ? 0 : -w/2, y = my ? 0 : -h/2;
      const sw = mx ? w/2 : w, sh = my ? h/2 : h;
      for (const sx of mx ? [-1,1]:[1]) for (const sy of my ? [-1,1]:[1]) {
        screen.save();
        screen.scale(sx,sy);
        screen.drawImage(source,x+w/2,y+h/2,sw,sh,x,y,sw,sh);
        screen.restore();
      }
    }
    screen.restore();
  }
  return (show,s) => {
    const scale = Math.min(1.5,devicePixelRatio);
    const w = Math.floor(innerWidth*scale), h = Math.floor(innerHeight*scale);
    if (w !== canvas.width || h !== canvas.height) {
      source.width=canvas.width=w;
      source.height=canvas.height=h;
    }
    const gradient = ctx.createLinearGradient(0,0,w,0);
    show.colors.forEach((c,i) =>
      gradient.addColorStop(i/4,'rgb('+c.map(v=>Math.round(Math.sqrt(v)*255)).join(',')+')'));
    const [red,green,blue] = show.colors[0];
    const hueOffset = Math.atan2(1.732*(green-blue),2*red-green-blue)*180/PI;
    const time = show.time;
    const d=show.dynamics, burst=d.burst*show.sensitivity;
    const fx = show.psychedelia*Math.min(1.35,.16+1.18*d.intensity+.44*burst);
    const rainbow = ctx.createLinearGradient(0,0,w,h*.35);
    for (let i=0;i<=20;i++) {
      const hue = time*30 + i*37 + hueOffset + 38*sin(i*.56+time);
      rainbow.addColorStop(i/20,'hsl('+hue+' 100% 55%)');
    }
    const g = show.sensitivity*d.drive;
    const pulse = s.kick*g, bass = s.bass*g;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle='#070812';
    ctx.fillRect(0,0,w,h);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle=fx ? rainbow : gradient;
    for (const [x,y,z] of dust) {
      ctx.globalAlpha = z*z*(.38+.12*sin(time+x*67)+.25*g*s.treble);
      ctx.fillRect(x*w,((y+time*z*.017)%1)*h,2*z,2*z);
    }
    show.weights.forEach((weight,scene) => {
    if (weight<=0) return;
    if (scene>=4) return procedural(scene,weight,w,h,show,s);
    const lines = scene===2 ? 720 : 108;
    for(let i=0;i<lines;i++) {
      ctx.strokeStyle=(i%10 < fx*8) ? rainbow : gradient;
      const k=i/lines, phase=time*.55;
      ctx.beginPath();
      if (scene===2) {
        const a=i*2.4+phase*.5, r=.037/(1.04-((k+time*.17)%1));
        for(const distance of [r,r*(1.8+pulse)]) {
          ctx.lineTo(w*.5+cos(a)*distance*h,h*.5+sin(a)*distance*h);
        }
      } else {
        for(let j=0;j<=310;j++) {
          const u=j/310, x=2*u-1, f=s.spectrum[Math.floor(Math.abs(x)*63)]*g;
          const q=(i%27)/27-.5, b=Math.floor(i/27)-1.45;
          if(scene===1) {
            const a=u*PI*2;
            const r=(.23+.035*bass+.04*pulse+.1*f+.03*sin(3*a+phase+k*5)+.03*sin(7*a-time+k*3)+.02*q)*Math.min(w,h);
            ctx.lineTo(w*.5+r*cos(a),h*.5+r*sin(a));
          } else if(scene===3) {
            const z=(k+time*.056)%1;
            const y=.43+.64*z*z-(.075*sin(10*x+z*12+time)+.03*cos(21*x-z*20)+.18*f)*(.5+z);
            ctx.lineTo(w*u,h*y);
          } else {
            const y=(.12+.06*bass)*sin(5.2*x-phase+b*.95+q*1.14)
                +.075*sin(8.3*x+phase*1.24-b*.93+q*.78)
                +(.034+.04*f)*sin(x*13+phase*.34+b*2.4+q*2.5);
            ctx.lineTo(w*u,h*(.5+y*(1+pulse*.25)));
          }
        }
      }
      const br = .5+.5*sin(i*9.8+time*.41);
      ctx.lineWidth = .7+br;
      ctx.globalAlpha = weight*(.05+.22*br**5+.04*s.energy);
      ctx.stroke();
      ctx.lineWidth = 13+8*fx;
      ctx.globalAlpha = weight*(.0075+.003*fx)*show.glow;
      ctx.stroke();
    }
    });
    screen.globalCompositeOperation='source-over';
    screen.fillStyle='#070812';
    screen.fillRect(0,0,w,h);
    screen.globalCompositeOperation='lighter';
    const {from,current,blend} = show.mirror;
    const mix = blend*blend*(3-2*blend);
    const amount = Math.min(1,fx*2);
    reflect(w,h,9,time,1-amount);
    reflect(w,h,from,time,amount*(1-mix));
    reflect(w,h,current,time,amount*mix);
    const contacts=show.interaction.points;
    if (contacts.length) {
      // The mirror pass has finished, so reuse its source as a snapshot.
      ctx.globalAlpha=1;
      ctx.globalCompositeOperation='copy';
      ctx.drawImage(canvas,0,0);
    }
    for (const {x,y,strength,age} of contacts) {
      screen.save();
      screen.translate(x*w,y*h);
      screen.globalCompositeOperation='source-over';
      // Nested lenses approximate the continuous GPU twist.
      for (let i=10;i>0;i--) {
        const r=h*.034*i;
        screen.save();
        screen.beginPath();
        screen.arc(0,0,r,0,2*PI);
        screen.clip();
        screen.globalAlpha=Math.min(.65,strength);
        screen.rotate(strength*(2.7+.75*bass)*(1-i/11)**2);
        screen.scale(1+.35*strength,1+.35*strength);
        screen.drawImage(source,-x*w,-y*h);
        screen.restore();
      }
      screen.globalCompositeOperation='lighter';
      screen.strokeStyle='hsl('+(time*60+360*(x+y))+' 95% 65%)';
      screen.shadowColor=screen.strokeStyle;
      screen.shadowBlur=h*.02;
      screen.lineWidth=h*.005;
      screen.globalAlpha=.68*strength;
      for (let j=0;j<3;j++) {
        screen.rotate(2*PI/3);
        screen.beginPath();
        for (let i=0;i<=60;i++) {
          const a=i*.085+time, r=h*.003*i*strength;
          screen.lineTo(r*cos(a),r*sin(a));
        }
        screen.stroke();
      }
      if (age>=0 && age<1.1) {
        screen.globalAlpha=.8*(1-age/1.1)**2;
        screen.beginPath();
        screen.arc(0,0,h*.69*age,0,2*PI);
        screen.stroke();
      }
      screen.restore();
    }
    screen.save();
    screen.globalCompositeOperation='source-over';
    screen.globalAlpha=.8*(1-d.intensity)**2;
    screen.fillStyle='#070812';
    screen.fillRect(0,0,w,h);
    if (burst>.01) {
      screen.globalCompositeOperation='lighter';
      screen.globalAlpha=Math.min(1,burst);
      screen.strokeStyle=rainbow;
      screen.shadowColor='#88ccff';
      screen.shadowBlur=h*.04;
      screen.lineWidth=h*.012;
      screen.beginPath();
      screen.arc(w/2,h/2,d.dropAge*1.175*h,0,2*PI);
      screen.stroke();
    }
    screen.restore();
  };
}
