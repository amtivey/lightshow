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
