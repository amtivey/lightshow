const palettes = {
  Prism:   [[.001,.98,1], [.035,.19,1], [.51,.05,1], [1,.018,.23], [1,.48,.021]],
  Tidal:   [[.02,.12,1], [.003,.43,1], [.008,1,.91], [.035,.88,.48], [.47,1,.56]],
  Ember:   [[.66,.012,.14], [1,.04,.05], [1,.20,.015], [1,.51,.045], [1,.87,.33]],
  Orchid:  [[.25,.04,1], [.65,.04,1], [1,.04,.55], [1,.1,.24], [1,.44,.37]],
  Glacier: [[.018,.19,.8], [.13,.52,1], [.87,.97,1], [.15,.68,1], [.11,.22,.91]],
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

  const floats = new Float32Array(124);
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
    combine = bind(final,{0:{buffer:layers[0].uniform},1:lights,2:views[1],3:sampler});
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
    floats.set([d.intensity,burst,d.dropAge,0],104);
    floats.fill(0,108);
    show.interaction.points.forEach(({x,y,strength,age},i)=>
      floats.set([x,y,strength,age],108+4*i));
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
