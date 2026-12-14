// Keep released contacts alive briefly so a quick tap still sends out a wave.
class Interaction {
  points=[];

  input(id,x,y,down) {
    let p=this.points.find(point=>point.id===id);
    if (!p || (down && !p.down)) {
      if (p) p.id=null;
      if (this.points.length===4) {
        const free=this.points.findIndex(point=>!point.down);
        if (free<0) return;
        this.points.splice(free,1);
      }
      p={id,x,y,down,age:down ? 0 : -1,strength:down ? .7 : 0};
      this.points.push(p);
    }
    p.tx=x;
    p.ty=y;
    p.idle=0;
  }

  release(id) {
    for (const p of this.points) if (id===undefined || p.id===id) {
      p.down=false;
      p.id=null;
    }
  }

  advance(dt) {
    for (const p of this.points) {
      p.idle+=dt;
      if (p.age>=0) p.age+=dt;
      const follow=1-Math.exp(-dt/.038);
      p.x+=(p.tx-p.x)*follow;
      p.y+=(p.ty-p.y)*follow;
      const target=p.down ? 1 : p.id!==null && p.idle<.13 ? .29 : 0;
      p.strength+=(target-p.strength)*(1-Math.exp(-dt/(target ? .06 : .32)));
    }
    this.points=this.points.filter(p=>p.down || p.strength>.004 || (p.age>=0 && p.age<1.1));
  }

  bind(canvas,enabled) {
    const track=(e,down)=>{
      const rect=canvas.getBoundingClientRect();
      this.input(e.pointerId,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height,down);
    };
    canvas.onpointerdown=e=>{
      if (e.button!==0 || !enabled()) return;
      canvas.setPointerCapture(e.pointerId);
      track(e,true);
    };
    canvas.onpointermove=e=>{
      if (!enabled()) return;
      // Touchscreens can implicitly capture a pointer even when the initial
      // press only closed a menu. Only continue drags we actually started.
      if (this.points.some(p=>p.id===e.pointerId && p.down)) track(e,true);
      else if (e.pointerType==='mouse' && !e.buttons) track(e,false);
    };
    canvas.onpointerleave=e=>{
      if (!canvas.hasPointerCapture(e.pointerId)) this.release(e.pointerId);
    };
    canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>this.release(e.pointerId);
  }
}
