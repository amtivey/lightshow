const palettes = {
  Prism:   [[.001,.98,1], [.035,.19,1], [.51,.05,1], [1,.018,.23], [1,.48,.021]],
  Tidal:   [[.004,.06,.13], [.008,.24,.31], [.015,.57,.54], [.18,.86,.68], [.72,1,.87]],
  Ember:   [[.22,.002,.012], [.65,.009,.006], [1,.062,.005], [1,.32,.02], [1,.78,.29]],
  Orchid:  [[.045,.009,.15], [.19,.035,.42], [.49,.09,.52], [.86,.24,.55], [1,.65,.71]],
  Glacier: [[.01,.07,.26], [.025,.26,.68], [.12,.59,.94], [.46,.86,1], [.9,.98,1]],
  Midnight:[[.009,.012,.075], [.026,.04,.18], [.072,.12,.37], [.16,.28,.53], [.4,.57,.81]],
  Honey:   [[.15,.034,.009], [.41,.12,.028], [.74,.32,.069], [.97,.62,.24], [1,.89,.59]],
};

async function webGPU(canvas, onFailure) {
  const adapter = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'});
  if (!adapter) throw Error('WebGPU unavailable');
  const device = await adapter.requestDevice();
  const format = navigator.gpu.getPreferredCanvasFormat();
  const code = document.querySelector('#wgsl')?.textContent ?? await (await fetch('light.wgsl')).text();
  const module = device.createShaderModule({code, label: 'Luma'});
  const details = await module.getCompilationInfo();
  const errors = details.messages.filter(m => m.type === 'error');
  if (errors.length) throw Error(errors.map(m => m.lineNum + ' ' + m.message).join('\n'));

  const floats = new Float32Array(116);
  const ids = new Uint32Array(floats.buffer,48,4);
  const sampler = device.createSampler({minFilter: 'linear', magFilter: 'linear'});
  const one = {srcFactor:'one', dstFactor:'one', operation:'add'};
  const pipeline = (vs, ps, add, target='rgba16float') => device.createRenderPipelineAsync({
    label: ps, layout: 'auto',
    vertex: {module, entryPoint: vs},
    fragment: {module, entryPoint: ps, targets: [{format: target, blend: add ? {color:one,alpha:one} : undefined}]},
    primitive: {topology: 'triangle-strip'}
  });
  const [field, dust, down, up, final, art] = await Promise.all([
    pipeline('fieldVS','fieldPS',true), pipeline('dustVS','dustPS',true),
    pipeline('screenVS','downPS',false), pipeline('screenVS','upPS',true),
    pipeline('screenVS','finalPS',false,format),
    pipeline('screenVS','artPS',true),
  ]);
  const context = canvas.getContext('webgpu');
  context.configure({device, format, alphaMode:'opaque'});
  device.lost.then(info => onFailure(new Error(info.message || 'Graphics device lost')));
  device.addEventListener('uncapturederror', e => onFailure(e.error), {once:true});
  const bind = (pipeline, resources) => device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: Object.entries(resources).map(([binding, resource]) => ({binding:+binding,resource})),
  });
  // Every live layer needs its own uniform buffer until the pass is submitted.
  const rowCounts = [192,192,2200,128];
  const layers = scenes.map(() => {
    const uniform = device.createBuffer({size:floats.byteLength,usage:GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
    return {uniform,threads:bind(field,{0:{buffer:uniform}}),stars:bind(dust,{0:{buffer:uniform}}),
            art:bind(art,{0:{buffer:uniform}})};
  });
  const pose=dancerMask();
  const figure=device.createTexture({
    size:[960,540],format:'rgba8unorm',
    usage:GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
  });
  let textures = [], passes, lights, combine;
  function resize(w,h) {
    for (const tex of textures) tex.destroy();
    textures = [];
    canvas.width = w;
    canvas.height = h;
    const views = Array.from({length:8}, (_, i) => {
      const texture = device.createTexture({
        size:[Math.max(1,w>>i),Math.max(1,h>>i)], format:'rgba16float',
        usage:GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT
      });
      textures.push(texture);
      return texture.createView();
    });
    lights = views[0];
    passes = [];
    function bloom(program, input, output) {
      passes.push([output, program === up, program, bind(program, {1:input,3:sampler})]);
    }
    for (let i=1;i<views.length;i++) bloom(down,views[i-1],views[i]);
    for (let i=views.length-2;i>0;i--) bloom(up,views[i+1],views[i]);
    combine = bind(final,{0:{buffer:layers[0].uniform},1:lights,2:views[1],3:sampler,4:figure.createView()});
  }
  return function render(show, s) {
    const pixelScale = Math.min(devicePixelRatio, Math.sqrt(4600000 / (innerWidth*innerHeight)));
    const w = Math.max(1, Math.floor(innerWidth*pixelScale));
    const h = Math.max(1, Math.floor(innerHeight*pixelScale));
    if (!lights || canvas.width !== w || canvas.height !== h) resize(w,h);
    const d=show.dynamics, burst=d.burst*show.sensitivity;
    const gain = show.sensitivity*d.drive;
    const glow=show.glow*(.24+.98*d.intensity+.6*burst);
    const fx=show.psychedelia*Math.min(1.35,.16+1.18*d.intensity+.44*burst);
    floats.set([w,h,show.time,0, s.bass*gain,s.mid*gain,s.treble*gain,s.energy*gain,
                s.kick*gain,glow,show.age,gain]);
    show.colors.forEach((color,i) => floats.set(color,16+i*4));
    floats.set(s.spectrum,36);
    floats.set([fx,show.mirror.from,show.mirror.current,show.mirror.blend],100);
    const danceMode=show.danceOpacity>0 ? show.danceMode : 0;
    floats.set([d.intensity,burst,d.dropAge,danceMode,show.danceOpacity,
                show.danceBlur,show.cast.tileScale,show.cast.ripple],104);
    floats.set(show.danceLight,112);
    if (danceMode) device.queue.copyExternalImageToTexture(
      {source:pose(show,w/h)},{texture:figure,premultipliedAlpha:true},[960,540]);
    const encoder = device.createCommandEncoder();
    function begin(view, load) {
      return encoder.beginRenderPass({colorAttachments:[{view,loadOp:load?'load':'clear',
        clearValue:[0,0,0,0],storeOp:'store'}]});
    }
    function draw(pass, pipeline, group, vertices, instances=1) {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,group);
      pass.draw(vertices,instances);
    }
    const geometry = begin(lights,false);
    let slot = 0;
    for (let i=0; i<show.weights.length; i++) {
      if (show.weights[i]<=0) continue;
      const layer = layers[slot++];
      const steps = i===2 ? 36 : 640;
      floats[3] = show.weights[i];
      ids.set([i,show.palette,steps,rowCounts[i] || 0]);
      device.queue.writeBuffer(layer.uniform,0,floats);
      if (i>=4) {
        draw(geometry,art,layer.art,3);
        continue;
      }
      draw(geometry,field,layer.threads,2*(steps+1),rowCounts[i]);
      draw(geometry,dust,layer.stars,4,64000);
    }
    geometry.end();
    for (const [view,load,program,group] of passes) {
      const pass = begin(view,load);
      draw(pass,program,group,3);
      pass.end();
    }
    const finish = begin(context.getCurrentTexture().createView(),false);
    draw(finish,final,combine,3);
    finish.end();
    device.queue.submit([encoder.finish()]);
  };
}
