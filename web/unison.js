// Split the original contour at manually fitted joints in a clear, open pose.
// Keep the head, sleeves, shoes and trouser outlines from each performance.
const danceKeys=[];
function danceKey(...values) { danceKeys.push(values); }
const rigs=[];
// Match closed outlines by perimeter distance and the least-displaced seam.
// Hole topology can change, so only the outside edge travels between poses.
function morphPose(ctx,from,to,beat,t) {
  const count=128, phase=beat/16-Math.floor(beat/16);
  function outline(clip) {
    const path=clip[Math.floor(phase*clip.length)].split('.').sort((a,b)=>b.length-a.length)[0];
    const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const coord=i=>16*alphabet.indexOf(path[i])+.25*alphabet.indexOf(path[i+1]);
    const vertices=[], distance=[0];
    for(let i=0;i<path.length;i+=6) vertices.push([coord(i),coord(i+2)]);
    vertices.push(vertices[0]);
    for(let i=1;i<vertices.length;i++)
      distance.push(distance[i-1]+Math.hypot(vertices[i][0]-vertices[i-1][0],vertices[i][1]-vertices[i-1][1]));
    let j=1;
    return Array.from({length:count},(_,i)=>{
      const d=distance.at(-1)*i/count;
      while(j+1<distance.length && distance[j]<d) j++;
      const f=(d-distance[j-1])/Math.max(.001,distance[j]-distance[j-1]);
      return vertices[j-1].map((v,k)=>v+(vertices[j][k]-v)*f);
    });
  }
  const a=outline(from), b=outline(to);
  let best=Infinity, shift=0;
  for(let s=0;s<count;s++) {
    let error=0;
    for(let i=0;i<count;i+=4) {
      const q=b[(i+s)%count];
      error+=(q[0]-a[i][0])**2+(q[1]-a[i][1])**2;
    }
    if(error<best) {best=error;shift=s;}
  }
  ctx.beginPath();
  for(let i=0;i<count;i++) {
    const p=a[i], q=b[(i+shift)%count];
    ctx.lineTo(p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t);
  }
  ctx.closePath();
  ctx.fill('evenodd');
}

function makeRig(id,clip) {
  const ref=[
    [202,164,206,94,207,46,202,141,310,134,401,122,486,220,201,269,194,315,185,179,310,213,398,251,484],
    [108,144,203,99,218,77,261,173,314,144,397,121,485,204,205,255,225,284,264,212,314,228,397,235,483],
    [404,125,193,70,194,21,191,141,309,128,399,116,486,185,193,242,191,311,180,177,309,188,399,196,486]
  ][id];
  const joints=Array.from({length:12},(_,i)=>ref.slice(1+2*i,3+2*i));
  const path=clip[ref[0]].split('.').sort((a,b)=>b.length-a.length)[0];
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const coord=i=>16*alphabet.indexOf(path[i])+.25*alphabet.indexOf(path[i+1]);
  const body=[],arms=[[],[]],legs=[[],[]];
  const hipX=(joints[3][0]+joints[9][0])/2;
  for(let i=0;i<path.length;i+=6) {
    const j=(i+6)%path.length;
    const dx=coord(j)-coord(i),dy=coord(j+2)-coord(i+2);
    const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/2));
    for(let k=0;k<steps;k++) {
      const x=coord(i)+dx*k/steps,y=coord(i+2)+dy*k/steps;
      let torso=y<334;
      for(let side=0;side<2;side++) {
        const sign=2*side-1;
        const [sx,sy]=joints[side*6], [ex,ey]=joints[side*6+1];
        const u=(x-sx)*sign, v=y-sy;
        const mid=hipX+(id===0 ? Math.min(21,Math.max(0,(y-325)*.32)) : 0);
        if(y>=316 && (x-mid)*sign>=0) legs[side].push([x,y]);
        const arm=id===1 ? y>187 && y<303 && u>Math.max(0,(y-222)*.46-5)
                         : y>155 && y<235 && u>=0;
        const across=Math.abs((x-sx)*(ey-sy)-v*(ex-sx))/Math.hypot(ex-sx,ey-sy);
        if(arm && (u>38 || across<(id===1 ? 16 : 12))) arms[side].push([x,y]);
        if(v>-50 && v<42 && u>Math.max(2,v*.24)) torso=false;
        if(id===1 && y>=240 && (x<112 || x>259)) torso=false;
      }
      if(torso) body.push([x,y]);
    }
  }
  // Each cut leaves a gap in the perimeter. Close it through the joint,
  // otherwise a chord across the cut can detach a raised arm or open a hip.
  function seam(points,anchors) {
    const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    let index=0;
    for (let i=1;i<points.length;i++)
      if (dist(points[i-1],points[i])>dist(points.at(index-1),points[index])) index=i;
    if (dist(points.at(index-1),anchors[0])>dist(points.at(index-1),anchors.at(-1))) anchors.reverse();
    points.splice(index,0,...anchors);
  }
  for(let side=0;side<2;side++) {
    const [s,e]=joints.slice(side*6);
    const scale=(id===1 ? 15 : 11)/Math.hypot(e[0]-s[0],e[1]-s[1]);
    seam(arms[side],[-scale,scale].map(r=>[s[0]-r*(e[1]-s[1]),s[1]+r*(e[0]-s[0])]));
    seam(legs[side],[[hipX,316]]);
  }
  return {joints,body,arms,legs};
}

function recordedPose(id,beat) {
  const t=beat*16, i=Math.floor(t);
  const a=danceKeys[id*256+(i&255)], b=danceKeys[id*256+((i+1)&255)];
  return a.map((v,j)=>v+(b[j]-v)*(t-i));
}

function unison(ctx,id,clip,leader,beat,variation,follow=1,fan=0,fx) {
  const {joints,body,arms,legs}=rigs[id]??=makeRig(id,clip);
  const own=recordedPose(id,beat);
  const pose=recordedPose(leader,beat).map((v,j)=>own[j]+follow*(v-own[j]));
  if(fan) {
    // Delay only the arms. Keep both pairs pinned to the current shoulders.
    const order=(id+3-leader)%3;
    const delayed=recordedPose(leader,beat-order*fx.armDelay);
    for(let j=4;j<8;j+=2) {
      // Rotate the whole limb away from the head or hip without changing elbow flexion.
      const axis=(delayed[j]+delayed[j+1])*.5;
      const bias=Math.sign(axis)*Math.max(0,Math.abs(axis)-40)*.76;
      const arc=(order===1 ? -fx.armSpread : fx.armSpread)-bias;
      pose[j]=delayed[j]+arc;
      pose[j+1]=delayed[j+1]+arc;
    }
  }
  const [shift,dip,lean,roll]=pose;
  const smooth=v=>{v=Math.min(1,Math.max(0,v));return v*v*(3-2*v);};
  const hipX=(joints[3][0]+joints[9][0])/2;
  const hipY=joints[3][1], shoulderY=(joints[0][1]+joints[6][1])/2;
  const root=180+shift+variation;
  function torso([x,y]) {
    const top=smooth((hipY-y)/(hipY-shoulderY));
    const center=hipX+top*((joints[0][0]+joints[6][0])/2-hipX);
    return [root+x-center+top*lean,y+dip+top*(x-center)*roll/52];
  }
  function fill(points,transform) {
    ctx.beginPath();
    for(const p of points) ctx.lineTo(...transform(p));
    ctx.closePath();
    ctx.fill();
  }
  function bone(a,b,s,e) {
    const dx=b[0]-a[0],dy=b[1]-a[1], vx=e[0]-s[0],vy=e[1]-s[1];
    const len=Math.hypot(dx,dy), scale=len*Math.hypot(vx,vy);
    return ([x,y])=>{
      const along=((x-a[0])*dx+(y-a[1])*dy)/(len*len);
      const across=((y-a[1])*dx-(x-a[0])*dy)/scale;
      return [s[0]+vx*along-vy*across,s[1]+vy*along+vx*across];
    };
  }
  function limb(points,a,b,c,s,e,w,leg) {
    const upper=bone(a,b,s,e),lower=bone(b,c,e,w);
    const dx=c[0]-a[0],dy=c[1]-a[1];
    const mix=(p,q,f)=>[p[0]+f*(q[0]-p[0]),p[1]+f*(q[1]-p[1])];
    fill(points,p=>{
      const projection=((p[0]-b[0])*dx+(p[1]-b[1])*dy)/Math.hypot(dx,dy);
      const v=mix(upper(p),lower(p),smooth((projection+12)/24));
      return leg ? mix(torso(p),v,smooth((p[1]-320)/34)) : v;
    });
  }
  const opacity=ctx.globalAlpha;
  ctx.globalAlpha=opacity*(1-fan);
  if(fan<1) fill(body,torso);
  for(let side=0;side<2;side++) {
    const [s,e,w,h,k,f]=joints.slice(6*side);
    const sign=2*side-1, lift=pose[8+side];
    function reach(start,a,b,degrees) {
      const angle=degrees*Math.PI/180, length=Math.hypot(a[0]-b[0],a[1]-b[1]);
      return [start[0]+sign*length*Math.cos(angle),start[1]+length*Math.sin(angle)];
    }
    const start=torso(s);
    start[0]+=fan*(pose[14]+sign*12-start[0]);
    start[1]+=fan*(pose[15]-start[1]);
    const elbow=reach(start,s,e,pose[4+2*side]);
    ctx.globalAlpha=opacity;
    limb(arms[side],s,e,w,start,elbow,reach(elbow,e,w,pose[5+2*side]),false);
    ctx.beginPath();
    ctx.arc(...start,12,0,Math.PI*2);
    ctx.fill();
    ctx.globalAlpha=opacity*(1-fan);
    if(fan<1) limb(legs[side],h,k,f,torso(h),
      [180+pose[10+side],k[1]+dip*.53-lift*.57],
      [180+pose[12+side],f[1]-lift],true);
  }
  ctx.globalAlpha=opacity;
}
