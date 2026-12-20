"use strict";
const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const icon = id => '<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
const viewer = $('#viewer'), player = $('#player'), diagram = $('#diagramViewer');
const groups = {
  'Robot manipulation': [
    ['ur','UR7e grasping a cup'],['bowls','Stacking bowls'],['fridge','Closing the refrigerator'],
    ['sink','Dropping a cup into the sink'],['microwave','Closing the microwave'],['drawer','Opening a drawer']
  ],
  'Physical interactions': [
    ['cradle','Newton’s cradle'],['cloth','Draping silk'],['whisky','Swirling liquid'],
    ['springs','Sweeping across three springs'],['lotus','A lotus bud in the wind'],['frog','Soft-body impact in slow motion']
  ],
  'Legged robots': [
    ['h1','Unitree H1 lifting a box'],['sand','Digging sand'],['river','Following a quadruped'],
    ['meadow','Crossing a meadow'],['forest','Walking through a forest'],['farm','Walking on a farm track']
  ],
  'Moving cameras': [
    ['orbit','Orbiting the UR7e'],['lift','Lifting a towel'],['fold','Folding fabric'],['plant','Brushing past leaves']
  ]
};
const titles = Object.fromEntries(Object.values(groups).flat());
const selections = ['ur','cradle','h1','bowls','cloth','river','sand','whisky','springs','orbit','lotus','forest'];
const featured = selections.map(key=>[key,titles[key]]);
const chapters = [
  [0,'Overview'],[16.42,'Scene lifting'],[54.71,'Newton’s cradle'],[72.30,'Rendering'],
  [95.38,'Humanoid'],[100.96,'Real vs. generated'],[115.96,'Gallery']
];
const formatTime = s => Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');

// Keep previews silent and load only the ones currently on screen.
const visible = new Set();
let updateViews=()=>{}, updateViewPlayer=()=>{}, updateLift=()=>{};
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
const previewsPaused = () => paused || viewer.open || diagram.open || document.hidden;
function update(video) {
  if (previewsPaused() || !visible.has(video)) {
    video.pause();
    return;
  }
  if (!video.hasAttribute('src')) video.src=video.dataset.src;
  video.muted=true;
  video.play().catch(()=>{});
}
function refresh(){ visible.forEach(update); updateViews(); updateLift(); }
const observer = new IntersectionObserver(entries=>{
  for (const {target,isIntersecting} of entries) {
    if(!target.isConnected) continue;
    if(isIntersecting) visible.add(target);
    else visible.delete(target);
    update(target);
  }
});
function replace(container,html) {
  for(const video of container.querySelectorAll('video')){
    observer.unobserve(video);
    visible.delete(video);
    video.pause();
  }
  container.innerHTML=html;
  if(container.id!=='views') container.querySelectorAll('video').forEach(v=>observer.observe(v));
}
function video(key) {
  return '<video muted loop playsinline preload="none" poster="media/'+key+'.jpg" data-src="media/'+key+'.mp4"></video>';
}
function render(id,items,offset=0,limit=items.length) {
  const container = $('#'+id);
  const markup=items.slice(offset,offset+limit).map(([key,title,description])=>{
    const media=key.endsWith('-input')?'<img src="media/'+key+'.jpg" alt="'+title+'">':video(key);
    const tile='<button class="tile" aria-label="Enlarge '+title+'">'+media+'<span class="zoom">'+icon('expand')+'</span></button>';
    const caption=description?'<strong>'+title+'</strong><p>'+description+'</p>':title;
    return '<figure>'+tile+'<figcaption>'+caption+'</figcaption></figure>';
  });
  replace(container,markup.join(''));
  container.querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>openMedia(items,i+offset));
}
function motionState(){
  const btn=$('#motion');
  const label=paused?'Play previews':'Pause previews';
  btn.setAttribute('aria-label',label);
  btn.title=label;
  btn.innerHTML=icon(paused?'play':'pause')+'<span>'+label+'</span>';
  refresh();
}
$('#motion').onclick=()=>{paused=!paused; motionState()};
motionState();
document.addEventListener('visibilitychange',refresh);

// Correct drift when media streams finish buffering at different times.
setInterval(()=>{
  if (previewsPaused()) return;
  for (const group of ['#pair','#bench','#pipeline']) {
    const [first,...others]=all(group+' video').filter(v=>visible.has(v)&&v.readyState>=2);
    if(!first) continue;
    for(const v of others) {
      if(!v.seeking && Math.abs(first.duration-v.duration)<0.05 && Math.abs(v.currentTime-first.currentTime)>0.085) v.currentTime=first.currentTime;
    }
  }
},180);

let current=[], index=0;
const photo=document.createElement('img');
player.after(photo);
function displayMedia(){
  const [key,title]=current[index];
  $('#videoTitle').textContent=title;
  const film=key==='worldlifter', still=key.endsWith('-input') || key.startsWith('rebuild/');
  $('#chapters').hidden=!film;
  $('#browse').hidden=current.length<2;
  $('#browse span').textContent=(index+1)+' / '+current.length;
  player.hidden=still;
  photo.hidden=!still;
  player.pause();
  player.loop=!film;
  if(still){
    photo.src='media/'+key+'.jpg';
    photo.alt=title;
  }else{
    player.poster='media/'+(film?'film':key)+'.jpg';
    player.src='media/'+key+'.mp4';
    player.play().catch(()=>{});
  }
  updateViewPlayer();
}
function openMedia(items,i=0) {
  current=items;
  index=i;
  viewer.showModal();
  refresh();
  displayMedia();
}
function go(delta){
  index=(index+delta+current.length)%current.length;
  displayMedia();
}
$('#before').onclick=()=>go(-1);
$('#after').onclick=()=>go(1);
$('#dismiss').onclick=()=>viewer.close();
viewer.addEventListener('keydown',e=>{
  if(current.length<2 || e.target===player) return;
  if(e.key==='ArrowRight') go(1);
  if(e.key==='ArrowLeft') go(-1);
});
for (const modal of [viewer,diagram]) {
  modal.onclick=e=>{
    const r=modal.getBoundingClientRect();
    if(e.target===modal && (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom))modal.close();
  };
}
// Keep the point the reader selected in view when enlarging the diagram.
$('#architecture a').onclick=e=>{
  if(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const rect=e.currentTarget.getBoundingClientRect();
  const x=e.detail ? (e.clientX-rect.left)/rect.width : 0;
  const y=e.detail ? (e.clientY-rect.top)/rect.height : 0;
  diagram.showModal();
  refresh();
  const pan=$('.diagram-pan');
  pan.focus({preventScroll:true});
  pan.scrollTo(x*pan.scrollWidth-pan.clientWidth/2,y*pan.scrollHeight-pan.clientHeight/2);
};
$('#diagramViewer button').onclick=()=>diagram.close();
diagram.onclose=refresh;
viewer.onclose=()=>{
  player.pause();
  player.removeAttribute('src');
  player.load();
  refresh();
};
function openFilm(start=0) {
  openMedia([['worldlifter','Project video']]);
  player.currentTime=start;
}
$('#watch').onclick=e=>{e.preventDefault();openFilm()};
chapters.forEach(([start,label])=>{
  const btn=document.createElement('button');
  btn.textContent=formatTime(start)+' '+label;
  btn.onclick=()=>{player.currentTime=start;player.play().catch(()=>{})};
  $('#chapters').append(btn);
});
player.ontimeupdate=()=>{
  if($('#chapters').hidden) return;
  const i=chapters.findLastIndex(([s])=>player.currentTime+0.02>=s);
  all('#chapters button').forEach((btn,j)=>{
    if(i===j)btn.setAttribute('aria-current','true');
    else btn.removeAttribute('aria-current');
  });
};

let page=0;
const count=()=>matchMedia('(max-width:700px)').matches?1:matchMedia('(max-width:850px)').matches?2:3;
function drawFeatured() {
  const size=count(), n=featured.length/size;
  page=(page+n)%n;
  render('featured',featured,page*size,size);
}
$('#prev').onclick=()=>{page--;drawFeatured()};
$('#forward').onclick=()=>{page++;drawFeatured()};
let swipe;
$('#featured').addEventListener('touchstart',e=>swipe=e.touches[0],{passive:true});
$('#featured').addEventListener('touchend',e=>{
  const t=e.changedTouches[0],dx=swipe.clientX-t.clientX;
  if(Math.abs(dx)>55 && Math.abs(dx)>Math.abs(t.clientY-swipe.clientY)){
    page+=Math.sign(dx);
    drawFeatured();
  }
});
drawFeatured();
[700,850].forEach(w=>matchMedia('(max-width:'+w+'px)').onchange=()=>{page=0;drawFeatured()});

function options(id,fn) {
  const buttons=all('#'+id+' button');
  buttons.forEach(b=>b.onclick=()=>{
    buttons.forEach(other=>other.setAttribute('aria-pressed',other===b));
    fn(b.dataset.value,b.textContent);
  });
  buttons[0].click();
}
options('pipelineOptions',key=>{
  const arm=key==='ur';
  render('pipeline',[
    [key+'-input','Input image',arm?'The robot model and initial joint angles help estimate the camera pose and metric scale.':'A single photograph captures the frame, strings, and suspended balls.'],
    [key+'-lift','Lifted scene',arm?'An agent fits task objects to the image and checks their projected outlines.':'The reconstructed scene places the balls and supports relative to the camera.'],
    [key+'-sim','Simulation',arm?'An IPC solver computes contact between the gripper and the rim of the cup.':'An impulse model computes how a collision transfers momentum along the row.'],
    [key,'Generated video','A fine-tuned Wan2.2 model renders the motion using the original appearance and simulated geometry.']
  ]);
});
const cases={
  ur:['The UR7e grips the cup by its rim. The simulation determines how the cup moves, and WorldLifter renders its red surface and reflections on the table.',72.30],
  cradle:['The simulator determines when the balls collide. WorldLifter renders the moving reflections on each sphere and the shadows below.',85.30],
  h1:['The camera moves toward the Unitree H1 as it lifts the carton. Both videos follow the same camera path and simulated body motion.',95.38]
};
options('compareOptions',key=>{
  const [text,start]=cases[key];
  replace($('#pair'),video(key)+video(key+'-sim'));
  $('#caseText').textContent=text;
  $('#chapter').textContent='Project video ('+formatTime(start)+')';
  $('#chapter').onclick=()=>openFilm(start);
});
$('#divider').oninput=e=>{
  const v=e.target.value;
  $('#wipe').style.setProperty('--cut',v+'%');
  e.target.setAttribute('aria-valuetext',v+'% simulation');
  $('.tag.left').hidden=v<19;
  $('.tag.right').hidden=v>81;
};
for(const group of ['Highlights',...Object.keys(groups)]) {
  const b=document.createElement('button');
  b.dataset.value=group;
  b.textContent=group;
  $('#filters').append(b);
}
options('filters',key=>render('clips',groups[key]||['bowls','sand','cloth','springs','river','whisky'].map(k=>[k,titles[k]])));
options('baselineOptions',(key,title)=>render('bench',[['real','Real recording'],[key,title],['ours','WorldLifter']]));
render('policy',[['cylinder','OMX · Move cylinder'],['drop','OMX · Pick and drop'],['stack','UR7e · Stack cups']]);
$('#failure').onclick=()=>openMedia([['slip','OMX · The tape roll slips during transport']]);

// Success counts per 50 trials, in paper Table 3, ordered by training visuals.
const trials=[
  ['OMX · Move cylinder',31,0,47,43],
  ['OMX · Pick and drop',8,0,42,40],
  ['UR7e · Stack cups',22,1,49,46],
  ['SO-101 · Move cylinder',41,9,49,49],
  ['SO-101 · Pick and drop',36,0,50,50]
];
options('domain',key=>{
  const offset=key==='real'?1:3;
  const bar=(v,label)=>'<div style="width:'+v+'%" aria-label="'+label+' '+v+'%"><span>'+v+'%</span></div>';
  $('#chart').innerHTML=trials.map(r=>'<div class="metric"><b>'+r[0]+'</b>'+bar(r[offset]*2,'WorldLifter')+bar(r[offset+1]*2,'MuJoCo')+'</div>').join('');
});

let reset;
$('#copyBib').onclick=async()=>{
  const code=$('#bib');
  let ok=false;
  try {await navigator.clipboard.writeText(code.textContent);ok=true}
  catch{
    const selection=window.getSelection();
    selection.selectAllChildren(code);
    ok=document.execCommand('copy');
    if(ok) selection.removeAllRanges();
  }
  const label=$('#copyBib span');
  label.textContent=ok?'Copied':'Select and copy';
  clearTimeout(reset);
  reset=setTimeout(()=>label.textContent='Copy BibTeX',2200);
};
const links=all('nav a');
function locationChanged(){
  let active=links.filter(a=>$(a.hash).getBoundingClientRect().top<150).pop() || links[0];
  if(innerHeight+scrollY>=document.documentElement.scrollHeight-2)active=links.at(-1);
  for(const a of links){
    if(a===active)a.setAttribute('aria-current','location');
    else a.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll',locationChanged,{passive:true});
window.addEventListener('resize',locationChanged);
locationChanged();
