// tools/trace.py emits shared frames for Direct2D and Canvas. A dot
// separates closed contours, including holes between arms and torso.
const studioFrames=[], stageFrames=[], windowFrames=[];
function windowFrame(path) { windowFrames.push(path); }
function danceFrame(path) { studioFrames.push(path); }
function stageFrame(path) { stageFrames.push(path); }

function silhouette(ctx,frames,beat,motion=0) {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const phase=beat/16-Math.floor(beat/16);
  const path=frames[Math.floor(phase*frames.length)];
  const coord=i=>(64*alphabet.indexOf(path[i])+alphabet.indexOf(path[i+1]))*.25;
  const x=i=>coord(i)+motion*(alphabet.indexOf(path[i+4])-32);
  const y=i=>coord(i+2)+motion*(alphabet.indexOf(path[i+5])-32);
  ctx.beginPath();
  let i=0;
  while (i<path.length) {
    ctx.moveTo(x(i),y(i));
    i+=6;
    while (i<path.length && path[i]!=='.') {
      ctx.lineTo(x(i),y(i));
      i+=6;
    }
    ctx.closePath();
    i++;
  }
  ctx.fill('evenodd');
}

function danceColor(color,scale=1) {
  const [r,g,b]=color;
  return `rgb(${255*Math.sqrt(r*scale)},${255*Math.sqrt(g*scale)},${255*Math.sqrt(b*scale)})`;
}

// Rasterize once per frame, then reuse the mask for every reflection and tile.
function dancerMask(canvasOnly=false) {
  const canvas=document.createElement('canvas');
  canvas.width=960;
  canvas.height=540;
  const ctx=canvas.getContext('2d');

  const clips=[windowFrames,stageFrames,studioFrames];
  return (show,ratio)=>{
    const frames=show.danceMode===2 ? studioFrames : clips[show.cast.solo];
    ctx.clearRect(0,0,960,540);
    const mode=show.danceMode, fx=show.danceFX, d=show.dynamics;
    const {cast,danceStrength:strength,danceBlur:blur,danceTrail:trail}=show;
    const amount=Math.min(1,.32+show.sensitivity*(.57*d.intensity+.46*d.burst));
    const smooth=t=>t*t*(3-2*t);
    const ease=v=>smooth(Math.min(1,Math.max(0,v)));
    const follow=mode===3 ? ease(cast.tileSync) : ease(Math.min((8-cast.together)/.45,cast.together/.72));
    const leader=mode===3 ? cast.solo : cast.leader;
    const overlap=strength>0 && cast.together<=7 && cast.together>1;
    const fan=overlap ? 1 : 0;
    function draw(clip,x,y,scale,lag,layer,alpha,id=-1,slot=0) {
      ctx.save();
      if(mode===3) {
        ctx.translate(slot%3*320,Math.floor(slot/3)*270);
        ctx.beginPath();
        ctx.rect(0,0,320,270);
        ctx.clip();
        ctx.scale(1/3,.5);
      }
      ctx.translate(x,y);
      ctx.scale(scale,scale);
      ctx.globalAlpha=alpha;
      if (!canvasOnly) ctx.fillStyle=['#f00','#0f0','#00f'][layer];
      else ctx.fillStyle=layer===1 ? danceColor(show.danceLight,.36) : layer===2 ? '#79ecff' : '#100e16';
      if (canvasOnly && blur>.04) ctx.filter='blur('+(blur*(layer===2 ? 6 : 2.2)*(mode===3 ? .4 : 1))+'px)';
      const beat=(strength>0 && show.motion>0 ? fx.sample(show.danceBeat,lag) : show.danceBeat)-slot*.1*(1-follow);
      const wave=.62*Math.sin(beat*2.09+show.time*.16)+.38*Math.sin(beat*Math.PI+show.time*.22);
      if (id>=0 && id!==leader && follow>0) {
        // Keep the independent clip running underneath the retargeted motion.
        if(follow<1) {
          ctx.globalAlpha=alpha*(1-follow);
          silhouette(ctx,clip,beat,amount*wave);
        }
        ctx.globalAlpha=alpha*follow;
        unison(ctx,id,clip,leader,beat,amount*wave*6,follow,fan,fx);
      } else if ((mode===3 || id<0) && cast.morph>0 && strength>0) {
        const from=mode===3 ? cast.tileDancer(slot,true) : cast.previous;
        morphPose(ctx,clips[from],clip,beat,smooth(1-cast.morph/.42));
      } else {
        silhouette(ctx,clip,beat,amount*wave);
      }
      ctx.restore();
    }
    if (mode===3) ratio*=2/Math.max(1,Math.min(8,Math.round(1.55*ratio)));
    if (mode===2 && (show.mirror.current===1 || (show.mirror.blend<1 && show.mirror.from===1))) ratio*=.5;
    const tight=mode!==3 && frames===stageFrames && cast.morph<=0;
    const zoom=Math.max(1,Math.min(tight ? 1.56 : 1.44,(540*ratio-40)/(tight ? 384 : 414)));
    const x=480-180*zoom, y=(zoom-1)*(tight ? -172 : -72);
    function formation(lag,layer,alpha) {
      if(mode===3) {
        for(let slot=0;slot<6;slot++) {
          const id=cast.tileDancer(slot);
          draw(clips[id],x,y,zoom,lag,layer,alpha,id,slot);
        }
      } else if (mode===4 || mode===5) {
        for (let id=0;id<3;id++) {
          const lane=(id+cast.rotation)%3;
          const back=strength>0 ? 0 : Math.min(1,cast.crossing+(cast.crossing>0 ? lag : 0));
          const travel=smooth(back);
          const position=lane+(((lane+2)%3)-lane)*travel;
          const depth=4*travel*(1-travel);
          const shrink=id===cast.leader ? 0 : id===2 ? .12 : .05;
          const scale=1-(1-fan)*(follow*shrink+depth*(lane===0 ? .22 : .06));
          // Leave room for fully extended wrists at the edges of the mask.
          const laneX=184+296*position;
          const center=id===2 ? Math.max(212,Math.min(746,laneX)) : id===0 ? Math.max(208,laneX) : laneX;
          const foot=id===0 ? 508 : 514, leadFoot=cast.leader===0 ? 508 : 514;
          draw(clips[id],(overlap ? 480 : center)-180*scale,514-(overlap ? leadFoot : foot)*scale,scale,lag,layer,alpha,id);
        }
      } else {
        draw(frames,x,y,zoom,lag,layer,alpha);
      }
    }
    // An inward wave crosses the cut. Only the light travels between lanes.
    if ((mode===4 || mode===5) && strength>0) {
      ctx.save();
      ctx.strokeStyle=canvasOnly ? '#79ecff' : '#00f';
      for(let i=0;i<3;i++) {
        const t=(7.36-cast.together-i*.08)/.58;
        if(t<=0 || t>=1) continue;
        const radius=485*(1-ease(t))+18;
        ctx.globalAlpha=Math.min(1,strength)*Math.sin(Math.PI*t)*(.8-.2*i);
        ctx.lineWidth=3+i*3;
        ctx.beginPath();
        ctx.ellipse(480,235,radius,radius*.56,0,0,2*Math.PI);
        ctx.stroke();
      }
      if(cast.together>0 && cast.together<=1) {
        // The green mask channel carries the split light behind the silhouettes.
        const age=1-cast.together;
        const power=Math.min(1,strength*(.55+.45*show.glow))*(1-age);
        ctx.fillStyle=ctx.strokeStyle=canvasOnly ? '#fff7dc' : '#0f0';
        const front=18+560*age*(2-age);
        for(let i=1;i<=48;i++) {
          ctx.globalAlpha=power*.085*(1-i/52);
          ctx.beginPath();
          ctx.arc(480,235,(155+front*.73)*i/48,0,2*Math.PI);
          ctx.fill();
        }
        for(let i=0;i<36;i++) {
          const angle=i*2.39996, end=front*(.76+.24*Math.sin(i*13.7));
          const start=end*(.23+.65*age);
          ctx.globalAlpha=power*(.9-.15*(i%4));
          ctx.lineWidth=1+i%3;
          ctx.beginPath();
          ctx.moveTo(480+start*Math.cos(angle),235+start*Math.sin(angle));
          ctx.lineTo(480+end*Math.cos(angle),235+end*Math.sin(angle));
          ctx.stroke();
        }
        for(let i=0;i<3;i++) {
          const t=age-i*.09;
          if(t<0) continue;
          const r=18+560*t*(2-t);
          ctx.globalAlpha=power*(1-.24*i);
          ctx.lineWidth=3+3*i;
          ctx.beginPath();
          ctx.ellipse(480,235,r,r*.56,0,0,2*Math.PI);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    if (trail>.12) formation(.34,2,.34*trail);
    if (trail>.04) formation(.16,2,.64*trail);
    if (mode===1 && strength>0) draw(frames,x+9,y-9,zoom,.24,1,Math.min(1,strength*show.glow));
    formation(0,0,1);
    return canvas;
  };
}

// Match the six mask samples in both GPU shaders. A 2x2 has only one radius.
function rippleSlot(x,y,cols,rows,direction) {
  if(direction>=4 && (cols>2 || rows>2)) {
    const r=Math.hypot(2*x+1-cols,2*y+1-rows);
    const near=Math.hypot((cols+1)%2,(rows+1)%2);
    const far=Math.hypot(cols-1,rows-1);
    const slot=Math.floor(.5+5*(r-near)/(far-near));
    return direction===4 ? slot : 5-slot;
  }
  if(direction%2===1) x=cols-1-x;
  if(direction>=2) y=rows-1-y;
  return (x+2*y)%6;
}

function drawDancers(ctx,mask,show,w,h) {
  const pop=show.danceMode===3, mirror=show.danceMode===2, stage=show.danceMode===5;
  const mode=show.mirror.current;
  const cols=pop ? Math.max(1,Math.min(8,Math.round(1.55*w/h)))*show.cast.tileScale :
    mirror && (mode===1 || mode===3) ? 2 : 1;
  const rows=pop ? 2*show.cast.tileScale : (mirror && mode===3) ? 2 : 1;
  const cw=w/cols, ch=h/rows;
  const size=((show.danceMode===4 || show.danceMode===5) ? Math.min(ch,cw/1.78) : Math.min(ch,cw/.80))*(stage ? .78 : 1);
  const colors=show.colors.map(c=>'rgb('+c.map(x=>Math.round(255*Math.sqrt(x))).join(',')+')');
  ctx.save();
  ctx.globalCompositeOperation='source-over';
  // Batch tiles by ink colour so even a 24x16 wall only tints the mask five times.
  const inks=pop ? 5 : 1;
  for(let ink=0;ink<inks;ink++) {
    if(pop) {
      const paint=mask.getContext('2d');
      paint.save();
      paint.globalCompositeOperation='source-in';
      paint.fillStyle=colors[(ink+4)%5];
      paint.fillRect(0,0,960,540);
      paint.restore();
    }
    for(let y=0;y<rows;y++) for(let x=(ink+2*y)%inks;x<cols;x+=inks) {
      drawTile(x,y);
    }
  }
  function drawTile(x,y) {
    ctx.save();
    ctx.translate((x+.5)*cw,(y+.5)*ch);
    ctx.beginPath();
    ctx.rect(-cw/2,-ch/2,cw,ch);
    ctx.clip();
    const i=x+3*y;
    if (pop && i%2) ctx.scale(-1,1);
    if (show.danceMode===6) {
      const light=show.danceLight;
      const fog=ctx.createRadialGradient(0,0,0,0,0,ch*.65);
      fog.addColorStop(0,danceColor(light));
      fog.addColorStop(.55,danceColor(light,.48));
      fog.addColorStop(1,danceColor(light,.006));
      ctx.fillStyle=fog;
      ctx.globalAlpha=.91*show.danceOpacity;
      ctx.fillRect(-cw/2,-ch/2,cw,ch);
    } else {
      const wash=ctx.createLinearGradient(-cw/2,-ch/2,cw/2,ch/2);
      if(show.danceMode===1 || show.danceMode===4) {
        const light=show.danceLight;
        wash.addColorStop(0,show.danceMode===1 ? colors[4] : danceColor(light,.45));
        wash.addColorStop(1,danceColor(light));
      } else {
        wash.addColorStop(0,pop ? colors[i%5] : stage ? '#000' : '#efeeda');
        wash.addColorStop(1,pop ? colors[(i+2)%5] : stage ? '#000' : '#d5e628');
      }
      ctx.globalAlpha=show.danceOpacity*(mirror ? .18 : .72);
      ctx.fillStyle=wash;
      ctx.fillRect(-cw/2,-ch/2,cw,ch);
    }
    ctx.globalAlpha=show.danceOpacity;
    if (stage) {
      for (const pos of [-1,0,1]) {
        ctx.save();
        ctx.translate(pos*size*288/540,size*.14);
        ctx.scale(.47,1);
        const beam=ctx.createRadialGradient(0,0,0,0,0,size*.56);
        beam.addColorStop(0,'white');
        beam.addColorStop(1,'transparent');
        ctx.fillStyle=beam;
        ctx.fillRect(-size,-size,size*2,size*2);
        ctx.restore();
      }
    }
    if(pop) {
      const slot=rippleSlot(x,y,cols,rows,show.cast.ripple);
      ctx.drawImage(mask,slot%3*320,Math.floor(slot/3)*270,320,270,-size*8/9,-size/2,size*16/9,size);
    } else ctx.drawImage(mask,-size*8/9,-size/2,size*16/9,size);
    if (stage) {
      ctx.globalAlpha=.35*show.danceOpacity;
      ctx.scale(1,-1);
      ctx.drawImage(mask,-size*8/9,-size*1.404,size*16/9,size);
    }
    ctx.restore();
  }
  ctx.restore();
}
