"use strict";
(() => {
  const map=$('#viewMap'), ctx=map.getContext('2d'), rig=$('#rig'), paths=$('#showPaths');
  const slider=$('#shotTime'), stamp=$('#shotStamp'), play=$('#shotPlay'), speed=$('#shotSpeed');
  const movie=$('#moviePath'), desc=$('#viewDescription'), orbitText=desc.textContent;
  const colors=['#235fa5','#cc5417','#007c64'], names=['A','B','W'];
  const tau=Math.PI*2, deg=180/Math.PI;
  const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
  const pose=(i,j)=>data.cam[i].pose[j]||data.cam[i].pose[0];
  let key, data, videos=[], rows, trace, labels, metrics, frame=0, moving=false;
  let inView=false, playing=true, rate=1, raf=0, last=-1, yaw, tilt, view, drag, cloud;
  const cloudFiles=new Map();

  // Geometry is sampled on the source camera grid and compressed as inter-frame XOR deltas.
  // Decode only the active clip, and keep the small compressed files for offline replay.
  window.loadViewPoints=(id,bytes)=>cloudFiles.set(id,bytes);
  async function loadCloud(id) {
    if(!('DecompressionStream' in window)) return;
    if(!cloudFiles.has(id)){
      const script=document.createElement('script');
      script.src='media/poses/'+id+'.js';
      await new Promise((ok,fail)=>{
        script.onload=ok;script.onerror=fail;
        document.head.append(script);
      });
      script.remove();
    }
    if(id!==key) return;
    const packed=Uint8Array.from(atob(cloudFiles.get(id)),c=>c.charCodeAt(0));
    const stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const raw=new Uint32Array(await new Response(stream).arrayBuffer());
    if(id!==key) return;
    const {stride,nx,ny}=data, count=nx*ny, a=pose(0,0), [fx,fy,cx,cy]=data.cam[0].K;
    if(raw.length!==count*data.n) return;
    for(let j=count;j<raw.length;j++) raw[j]^=raw[j-count];
    // X_world = camera center + depth * R^T K^-1 (u,v,1).
    const rays=new Float32Array(count*3);
    for(let i=0;i<count;i++){
      const x=(1+(i%nx)*stride-cx)/fx, y=(1+Math.floor(i/nx)*stride-cy)/fy;
      for(let k=0;k<3;k++) rays[i*3+k]=(a[3+k]*x+a[6+k]*y+a[9+k])/1000;
    }
    cloud={raw,rays,count,screen:new Float32Array(3*count)};
    if(paths.checked && inView) drawMap();
  }

  // Render calibrated source samples into a depth buffer in the independent 3D viewport.
  const width=map.width, height=map.height;
  const image=ctx.createImageData(width,height), pixels=new Uint32Array(image.data.buffer);
  const zbuf=new Float32Array(width*height);
  function splat(u,v,depth,rgb){
    for(let dy=-2;dy<=2;dy++){
      const k=(v+dy)*width+u, r=Math.abs(dy)===2?1:2;
      for(let p=k-r;p<=k+r;p++){
        if(zbuf[p]<depth){pixels[p]=rgb;zbuf[p]=depth}
      }
    }
  }
  function points(){
    if(!cloud) return;
    const {raw,rays,count,screen}=cloud, start=count*frame, a=pose(0,frame);
    const {right,up,front,project}=view;
    const [x0,y0,z0]=project(a);
    const stride=data.nx*3;
    pixels.fill(0); zbuf.fill(-Infinity);
    for(let j=0,i=0;j<count;j++,i+=3){
      const value=raw[start+j], d=value>>>16;
      screen[i]=-1;
      if(!d) continue;
      const x=rays[i]*d, y=rays[i+1]*d, z=rays[i+2]*d;
      const u=Math.round(x0+right[0]*x+right[1]*y+right[2]*z);
      const v=Math.round(y0+up[0]*x+up[1]*y+up[2]*z);
      if(u<2 || u>=width-2 || v<2 || v>=height-2) continue;
      const depth=z0+front[0]*x+front[1]*y+front[2]*z;
      const rgb=0xff000000|((value&31)<<19)|((value&2016)<<5)|((value>>8)&248);
      screen[i]=u;screen[i+1]=v;screen[i+2]=depth;
      splat(u,v,depth,rgb);
      // At grazing angles adjacent rows of a continuous surface project far apart.
      // Resample only short spans and never bridge a depth edge.
      const k=i-stride;
      if(k<0 || screen[k]<0 || Math.abs((raw[start+j-data.nx]>>>16)-d)>45) continue;
      const dx=screen[k]-u,dy=screen[k+1]-v,dz=screen[k+2]-depth;
      const steps=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/3);
      for(let s=1;s<steps;s++){
        const f=s/steps;
        splat(Math.round(u+f*dx),Math.round(v+f*dy),depth+f*dz,rgb);
      }
    }
    cloudCanvas.getContext('2d').putImageData(image,0,0);
    ctx.globalAlpha=.83;
    ctx.drawImage(cloudCanvas,0,0);
    ctx.globalAlpha=1;
  }
  const cloudCanvas=document.createElement('canvas');
  cloudCanvas.width=width;cloudCanvas.height=height;
  function dot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]}
  function projectScene(){
    const c=data.center, base=data.ground;
    const right=[-Math.sin(yaw),Math.cos(yaw),0];
    const up=[Math.cos(yaw)*Math.sin(tilt),Math.sin(yaw)*Math.sin(tilt),-Math.cos(tilt)];
    const front=[Math.cos(yaw)*Math.cos(tilt),Math.sin(yaw)*Math.cos(tilt),Math.sin(tilt)];
    // Hold framing constant during each shot. Fit the entire camera path and working area.
    const bounds=data.cam.flatMap(cam=>cam.pose);
    for(const x of [-.58,.58]) for(const y of [-.49,.49]) bounds.push([c[0]+x,c[1]+y,base]);
    bounds.push([c[0],c[1],base+.76]);
    const U=bounds.map(p=>dot(p,right)), V=bounds.map(p=>dot(p,up));
    const u0=Math.min(...U),u1=Math.max(...U),v0=Math.min(...V),v1=Math.max(...V);
    const scale=Math.min((width-140)/(u1-u0),(height-166)/(v1-v0));
    const dx=(width-scale*(u0+u1))/2,dy=(height-scale*(v0+v1))/2+14;
    for(let k=0;k<3;k++){right[k]*=scale;up[k]*=scale}
    const project=p=>[dx+dot(right,p),dy+dot(up,p),dot(front,p)];
    view={project,right,up,front,scale,tracks:data.cam.map(cam=>cam.pose.map(project))};
  }
  function line(g,pts,stroke,w,dash=[]){
    if(pts.length<2) return;
    g.beginPath();g.moveTo(pts[0][0],pts[0][1]);
    for(let k=1;k<pts.length;k++) g.lineTo(pts[k][0],pts[k][1]);
    g.strokeStyle=stroke;g.lineWidth=w;g.setLineDash(dash);g.stroke();g.setLineDash([]);
  }
  function dotAt(g,p,r,fill,stroke,w){
    g.beginPath();g.arc(p[0],p[1],r,0,tau);g.fillStyle=fill;g.fill();
    g.strokeStyle=stroke;g.lineWidth=w;g.stroke();
  }
  function camera(i){
    const p=pose(i,frame), color=colors[i], [fx,fy,cx,cy]=data.cam[i].K;
    const {project}=view, origin=project(p);
    const dist=(i===2 ? .11 : .21)*Math.min(1,fx/505);
    const plane=[[0,0],[data.w,0],[data.w,data.h],[0,data.h]].map(([u,v])=>
      project([0,1,2].map(k=>p[k]+dist*(p[k+3]*(u-cx)/fx+p[k+6]*(v-cy)/fy+p[k+9]))));
    for(const shade of ['#ffffffbf',color]){
      for(const q of plane) line(ctx,[origin,q],shade,shade===color?2.6:5.1);
      line(ctx,[...plane,plane[0]],shade,shade===color?3:5.6);
    }
    ctx.fillStyle=color+'27';ctx.fill();
    dotAt(ctx,origin,8,color,'white',3.5);
    const middle=project(data.center);
    let lx=origin[0]+(origin[0]<middle[0]?-26:26), ly=origin[1]-19;
    if(data.cm && i<2){
      // The orbit begins at A. Place the labels on opposite sides while they overlap.
      const a=view.tracks[0][0], b=view.tracks[1][frame];
      if(Math.hypot(a[0]-b[0],a[1]-b[1])<85){
        lx=origin[0]+(i===0?-26:26);
        ly=origin[1]+(i===0?24:-20);
      }
    }
    ctx.font='bold 25px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.lineWidth=6;ctx.strokeStyle='white';ctx.strokeText(names[i],lx,ly);
    ctx.fillStyle=color;ctx.fillText(names[i],lx,ly);
  }
  function drawMap(){
    if(!view || !paths.checked) return;
    const {project,tracks}=view, [x,y]=data.center, z=data.ground;
    ctx.clearRect(0,0,width,height);
    ctx.lineCap='round';ctx.lineJoin='round';
    for(let t=-.8;t<=.81;t+=.2){
      line(ctx,[project([x+t,y-.8,z]),project([x+t,y+.8,z])],'#dce2e6',1.45);
      line(ctx,[project([x-.8,y+t,z]),project([x+.8,y+t,z])],'#dce2e6',1.45);
    }
    points();
    for(let i=0;i<3;i++){
      const track=tracks[i], p=pose(i,frame);
      line(ctx,[project(p),project([p[0],p[1],z])],colors[i]+'88',1.8,[5,7]);
      if(track.length>1){
        line(ctx,track,'#ffffffb0',7);
        line(ctx,track,colors[i],3,[5,8]);
        line(ctx,track.slice(0,frame+1),colors[i],5.5);
      }
    }
    camera(0);camera(1);camera(2);
  }
  function reset(top=false){
    const p=pose(0,0), c=data.center;
    yaw=Math.atan2(p[1]-c[1],p[0]-c[0])+({sim:.67,simPush:.25,simDrawer:.62,droidDrawer:1.86,orbitDrawer:-1.50,orbitEgg:1.15,orbitCar:1.15,orbitBlocks:1.15}[key]??1.48);
    tilt=top?Math.PI/2:(data.orbit ? .38 : .5);
    projectScene();drawMap();
  }
  $('#planTop').onclick=()=>reset(true);
  $('#planReset').onclick=()=>reset();
  function nearest(e,only){
    const box=map.getBoundingClientRect();
    let delta=only?Infinity:14, match;
    view.tracks.forEach((track,i)=>{
      if(track.length===1 || (only && i!==only)) return;
      track.forEach(([x,y],j)=>{
        const d=Math.hypot(x*box.width/width+box.left-e.clientX,y*box.height/height+box.top-e.clientY);
        if(d<delta){delta=d;match={id:i,j}}
      });
    });
    return match;
  }
  map.onpointerdown=e=>{
    if(!e.isPrimary) return;
    map.setPointerCapture(e.pointerId);
    const point=nearest(e);
    if(point){
      drag={track:point.id};
      playing=false;
      updateViews();
      setTime(point.j);
      return;
    }
    drag={x:e.clientX,y:e.clientY,yaw,tilt};
  };
  map.onpointermove=e=>{
    if(!drag || !map.hasPointerCapture(e.pointerId)){
      map.style.cursor=nearest(e)?'pointer':'grab';
      return;
    }
    if(drag.track){
      const point=nearest(e,drag.track);
      if(point && frame!==point.j) setTime(point.j);
      return;
    }
    yaw=drag.yaw-(e.clientX-drag.x)*4/map.clientWidth;
    tilt=clamp(drag.tilt+(e.clientY-drag.y)*2/map.clientHeight,.04,Math.PI/2);
    projectScene();drawMap();
  };
  map.onlostpointercapture=()=>{drag=null};
  map.onkeydown=e=>{
    if(e.key==='Home') reset();
    else if(e.key==='ArrowLeft') yaw-=.13;
    else if(e.key==='ArrowRight') yaw+=.13;
    else if(e.key==='ArrowUp') tilt+=.1;
    else if(e.key==='ArrowDown') tilt-=.1;
    else return;
    e.preventDefault();
    tilt=clamp(tilt,.04,Math.PI/2);
    projectScene();drawMap();
  };

  // Project the wrist camera center into the calibrated, fixed source camera.
  function makeMetrics(){
    const a=pose(0,0), [fx,fy,cx,cy]=data.cam[0].K;
    let length=0;
    const start=pose(1,0), origin=data.orbit;
    return data.cam[2].pose.map((w,j)=>{
      const rel=[w[0]-a[0],w[1]-a[1],w[2]-a[2]];
      const [x,y,z]=[3,6,9].map(k=>dot(a.slice(k,k+3),rel));
      const prev=pose(2,Math.max(0,j-1));
      length+=Math.hypot(w[0]-prev[0],w[1]-prev[1],w[2]-prev[2]);
      let external='Fixed';
      if(origin){
        const b=pose(1,j);
        const az=p=>Math.atan2(p[1]-origin[1],p[0]-origin[0]);
        const radius=p=>Math.hypot(...origin.map((v,k)=>p[k]-v));
        const delta=az(b)-az(start);
        const angle=Math.atan2(Math.sin(delta),Math.cos(delta))*deg;
        const travel=(radius(start)-radius(b))*100;
        external='Orbit '+Math.abs(angle).toFixed(1)+'° · '+Math.abs(travel).toFixed(0)+' cm '+(travel>=0?'in':'out');
      }
      const control=data.cm ? data.metric+' '+data.cm[j].toFixed(1)+' cm' : 'Fixed';
      return {uv:[fx*x/z+cx,fy*y/z+cy],readouts:[control,external,'Travel '+Math.round(length*100)+' cm']};
    });
  }
  function wrist(canvas,j){
    const g=canvas.getContext('2d'), track=metrics.map(m=>m.uv);
    g.clearRect(0,0,canvas.width,canvas.height);
    g.lineCap='round';g.lineJoin='round';
    line(g,track,'#09252099',6);
    line(g,track,'#edfff8',2.3,[3,6]);
    line(g,track.slice(0,j+1),'#43f4b3',4.2);
    dotAt(g,track[j],10,'#082b23cc','#fff',2.4);
    dotAt(g,track[j],5.4,'#43f4b3','#143028',1);
  }
  function stampFrame(j){
    frame=clamp(j,0,data.n-1);
    if(frame===last) return;
    last=frame;
    slider.value=frame;
    const sec=frame/data.fps;
    stamp.value=sec.toFixed(2)+' / '+(data.n/data.fps).toFixed(2)+' s';
    slider.setAttribute('aria-valuetext','Frame '+(frame+1)+' of '+data.n+', '+sec.toFixed(2)+' seconds');
    if(!paths.checked) return;
    labels.forEach((el,i)=>el.textContent=metrics[frame].readouts[i]);
    wrist(trace,frame);drawMap();
  }
  function animate(){
    raf=0;
    if(!moving || !videos.length) return;
    const master=videos[0];
    if(master.readyState>=2 && !master.seeking){
      stampFrame(Math.floor(master.currentTime*data.fps));
      for(const other of videos.slice(1)){
        if(other.readyState>=2 && !other.seeking && Math.abs(other.currentTime-master.currentTime)>.065)
          other.currentTime=master.currentTime;
      }
    }
    raf=requestAnimationFrame(animate);
  }
  function ensureLoaded(){
    for(const v of videos) if(!v.hasAttribute('src')) {v.preload='auto';v.src=v.dataset.src}
    if(paths.checked && !cloud && rig.dataset.loading!==key){
      rig.dataset.loading=key;
      loadCloud(key).catch(()=>{delete rig.dataset.loading});
    }
  }
  function setTime(j){
    ensureLoaded();
    stampFrame(j);
    for(const v of videos) v.currentTime=(frame+.1)/data.fps;
  }
  updateViews=()=>{
    if(!videos.length) return;
    if(inView) ensureLoaded();
    const active=playing && !paused;
    const label=active?'Pause views':'Play views';
    play.setAttribute('aria-label',label);
    play.title=label;
    play.innerHTML=icon(active?'pause':'play');
    moving=inView && playing && !previewsPaused();
    for(const v of videos){
      v.playbackRate=rate;
      if(moving) v.play().catch(()=>{});
      else v.pause();
    }
    if(moving && !raf) raf=requestAnimationFrame(animate);
  };
  play.onclick=()=>{
    if(paused){playing=true;paused=false;motionState()}
    else {playing=!playing;updateViews()}
  };
  speed.onclick=()=>{
    rate=rate===1 ? .5 : 1;
    speed.setAttribute('aria-pressed',rate===.5);
    speed.textContent=rate+'×';
    updateViews();
  };
  slider.oninput=()=>{
    playing=false;
    updateViews();
    setTime(+slider.value);
  };
  paths.onchange=()=>{
    rig.classList.toggle('plain',!paths.checked);
    $('#pathNote').hidden=!paths.checked;
    last=-1;stampFrame(frame);updateViews();
  };

  // Keep the same overlay when opening a camera at full size.
  let playerLoop=0;
  updateViewPlayer=()=>{
    cancelAnimationFrame(playerLoop);
    player.playbackRate=current===rows?rate:1;
    movie.hidden=true;
    if(current!==rows) return;
    player.currentTime=(frame+.1)/data.fps;
    if(!playing || paused) player.pause();
    if(!paths.checked) return;
    movie.width=data.w;movie.height=data.h;movie.hidden=false;
    let prev=-1;
    function overlay(){
      if(!viewer.open || current!==rows) return;
      const j=clamp(Math.floor(player.currentTime*data.fps),0,data.n-1);
      if(j!==prev){
        const g=movie.getContext('2d');
        g.clearRect(0,0,data.w,data.h);
        if(index===0) wrist(movie,j);
        g.font='500 16px Arial';
        const msg=metrics[j].readouts[index];
        g.fillStyle='#102028b0';g.fillRect(12,12,g.measureText(msg).width+18,29);
        g.fillStyle='white';g.fillText(msg,21,32);
        prev=j;
      }
      playerLoop=requestAnimationFrame(overlay);
    }
    overlay();
  };
  function show(domain,action){
    const orbit=domain==='orbit';
    $('#orbitOptions').hidden=$('#shotInput').hidden=$('#orbitNote').hidden=!orbit;
    $('#taskOptions').hidden=orbit;
    key=domain+(action==='Pick'?'':action);
    data=cameraTracks[key];cloud=null;
    delete rig.dataset.loading;
    frame=0;last=-1;
    slider.max=data.n-1;
    desc.textContent=orbit?orbitText:domain==='sim'?
      'One RGB image supplies the appearance. Simulated geometry guides all three views as the external camera orbits the scene and the wrist camera moves with the gripper.':
      'The DROID examples use the first RGB frame from camera A and per-view depth derived from the recording. Both external cameras stay fixed while the wrist camera follows the gripper.';
    rig.style.setProperty('--aspect',data.w+'/'+data.h);
    rows=[[key+'A',orbit?'Fixed camera':'Source camera'],[key+'A2B',orbit?'Moving camera':'External camera'],[key+'A2W','Wrist camera']];
    render('views',rows);
    videos=all('#views video');
    labels=all('#views figcaption').map((cap,i)=>{
      cap.textContent=names[i]+' · '+rows[i][1];
      const m=document.createElement('span');
      m.className='readout';cap.append(m);
      return m;
    });
    trace=document.createElement('canvas');
    trace.width=data.w;trace.height=data.h;trace.setAttribute('aria-hidden','true');
    videos[0].after(trace);
    metrics=makeMetrics();
    reset();stampFrame(0);
    updateViews();
  }
  $('#shotInput').onclick=()=>openMedia([[key+'-input','Input frame · Camera A']]);
  function choose(){
    const active=id=>$('#'+id+' [aria-pressed=true]').dataset.value;
    const domain=active('viewOptions');
    show(domain,active(domain==='orbit'?'orbitOptions':'taskOptions'));
  }
  for(const group of ['viewOptions','taskOptions','orbitOptions']){
    const buttons=all('#'+group+' button');
    for(const el of buttons) {
      el.setAttribute('aria-pressed',el===buttons[0]);
      el.onclick=()=>{
        if(el.getAttribute('aria-pressed')==='true') return;
        for(const b of buttons) b.setAttribute('aria-pressed',b===el);
        choose();
      };
    }
  }
  choose();
  const visibility=new IntersectionObserver(entries=>{
    inView=entries[0].isIntersecting;
    updateViews();
  });
  visibility.observe(rig);
})();
