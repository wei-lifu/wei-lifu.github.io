"use strict";
(() => {
  const cases={
    ur:{
      text:'We use the arm’s known dimensions and joint angles to estimate camera pose and scale. We then fit the cup and paper ball to their outlines on the tabletop.',
      parts:'The cup and paper ball are separate meshes. The cup rim matters for contact with the gripper, while the paper ball rests on the table.'
    },
    omx:{
      text:'On the crowded desk, the agent separates the robot, its base and the objects around it. Rotate the scene to see which tools lie flat on the desk.',
      parts:'The reconstruction includes eleven separate pieces. Thin objects such as the cutters are approximated by extruding their outlines.'
    },
    pot:{
      text:'Two arms surround a pot, a glass lid and an induction cooker. The hand hides most of the pot handle, so a simple box connects the rim to the grasp.',
      parts:'The lid, cooker and pot are fitted separately. Depth passes through the glass lid, so the agent uses its outline and the tabletop to place it.'
    },
    cabinet:{
      text:'The two filing cabinets have separate bodies, drawers and handles. This DROID example uses stereo depth and recorded joint angles to fit the scene.',
      parts:'Each drawer slides along a single axis. Its handle moves with the front panel while the cabinet body stays fixed.'
    }
  };
  const stages=[
    ['photo','Input','Input photograph'],
    ['masks','Masks','SAM 2 masks'],
    ['depth','Depth','Depth estimate'],
    ['plane','Plane','Support plane'],
    ['fit','Robot fit','Robot registration'],
    ['parts','Meshes','Object meshes'],
    ['aligned','Assembly','Assembly from the input camera'],
    ['side','Side view','Assembly from a new camera']
  ];
  const steps=$('#liftSteps'), pic=$('#liftImage'), turn=$('#liftOrbit'), angle=$('#turnAngle');
  let selected=0, rows=[], key, inView=false, spinning=true;
  const thumbs=stages.map(([,label],i)=>{
    const button=document.createElement('button');
    button.innerHTML='<img alt="" loading="lazy"><span>'+label+'</span>';
    button.onclick=()=>select(i);
    steps.append(button);
    return button;
  });
  function select(i){
    selected=i;
    const example=cases[key], [path,caption]=rows[i];
    const help=[
      'Select a thumbnail to inspect a reconstruction step. Drag across the assembled scene to change the viewing angle.',
      'The colored masks separate the robot, support surface and task objects. Their outlines guide the fit of the 3D models.',
      (key==='cabinet'?'Stereo matching supplies depth in this example.':'MoGe-2 estimates depth from the input image.')+' Warm colors indicate nearer surfaces and cool colors indicate more distant ones.',
      'The white outline marks the fitted support plane. It constrains the height and orientation of objects resting on the table.',
      'Green marks agreement between the projected robot and the image mask. Red marks the model alone and blue the mask alone.',
      example.parts,
      'Projecting the assembled meshes back into the original camera reveals errors in position, orientation and scale. Compare this view with the input.',
      'Changing the camera angle reveals gaps and overlaps that the original viewpoint can hide. The scene geometry stays fixed.'
    ];
    thumbs.forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
    pic.src='media/'+path+'.jpg';
    pic.alt=caption;
    $('#inspectLift').setAttribute('aria-label','Enlarge '+caption);
    $('#liftCaption').textContent=caption;
    $('#liftDetail').textContent=help[i];
  }
  $('#liftEnlarge').onclick=$('#inspectLift').onclick=()=>openMedia(rows,selected);
  updateLift=()=>{
    const active=spinning && !paused;
    $('#spinToggle').textContent=active?'Pause':'Rotate';
    if(inView && !turn.hasAttribute('src'))turn.src=turn.dataset.src;
    if(inView && spinning && !previewsPaused())turn.play().catch(()=>{});
    else turn.pause();
  };
  function readAngle(i){
    angle.value=i;
    angle.setAttribute('aria-valuetext',i*2+' degrees');
  }
  function seek(i){
    spinning=false;
    updateLift();
    readAngle(i);
    if(!turn.hasAttribute('src'))turn.src=turn.dataset.src;
    turn.currentTime=(i+.1)/15;
  }
  angle.oninput=()=>seek(+angle.value);
  turn.ontimeupdate=()=>{if(!turn.paused)readAngle(Math.min(179,Math.floor(turn.currentTime*15)))};
  $('#spinReset').onclick=()=>seek(0);
  $('#spinToggle').onclick=()=>{
    if(paused){paused=false;spinning=true;motionState()}
    else {spinning=!spinning;updateLift()}
  };
  options('liftCases',id=>{
    key=id;
    $('#liftSummary').textContent=cases[id].text;
    rows=stages.map(([file,,caption],i)=>{
      const path='rebuild/'+id+'-'+file;
      thumbs[i].querySelector('img').src='media/'+path+'.jpg';
      return [path,caption];
    });
    select(selected);
    turn.pause();
    turn.removeAttribute('src');
    turn.poster='media/rebuild/'+id+'.jpg';
    turn.dataset.src='media/rebuild/'+id+'.mp4';
    turn.load();
    readAngle(0);
    updateLift();
  });
  new IntersectionObserver(entries=>{
    inView=entries[0].isIntersecting;
    updateLift();
  }).observe(turn);
})();
