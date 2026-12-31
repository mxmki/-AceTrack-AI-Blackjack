'use strict';
(() => {
const $ = id=>document.getElementById(id), all = s=>[...document.querySelectorAll(s)];
const txt=(id,value)=>{$(id).textContent=value}, show=(id,yes)=>{$(id).hidden=!yes};
const token=document.querySelector('meta[name=ace-token]').content;
const hosted=location.protocol==='http:'&&location.hostname==='127.0.0.1'&&token!=='ACE_LOCAL_TOKEN';
const storageKey='acetrack.6.session',settingsKey='acetrack.6.options';
const paths={
 screen:'M3 4h18v13H3zM8 21h8m-4-4v4',
 video:'M3 5h13v14H3zM16 10l5-3v10l-5-3',
 play:'M8 4l12 8-12 8z', pause:'M7 4v16M17 4v16',
 history:'M3 11a9 9 0 1 1 2.4 7M3 4v7h7m2-5v6l4 2',
 reset:'M4 10a8 8 0 1 1 .5 6M4 4v6h6',
 settings:'M4 6h7m4 0h5M4 12h2m4 0h10M4 18h9m4 0h3M11 4h4v4h-4zM6 10h4v4H6zM13 16h4v4h-4z',
 plus:'M12 5v14M5 12h14',close:'M6 6l12 12M18 6 6 18',
 box:'M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5',
 pen:'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4',
 rescan:'M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5m3-4h12',
 check:'M4 12l5 5L20 6',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
 split:'M12 21V11L5 4M5 10V4h6M12 11l7-7m-6 0h6v6'
};
function icon(el,name,label=''){
 el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
 if(label)el.append(document.createTextNode(label));
}
all('[data-icon]').forEach(el=>icon(el,el.dataset.icon,el.textContent));
all('[data-close]').forEach(el=>el.onclick=()=>el.closest('dialog').close());
let toastTimer;
function toast(s){txt('toast',s);show('toast',true);clearTimeout(toastTimer);toastTimer=setTimeout(()=>show('toast',false),3900)}
function warn(s=''){txt('warn',s);show('warn',!!s)}
function read(k){try{return localStorage.getItem(k)}catch{return null}}
let options={};
try{options=JSON.parse(read(settingsKey)||'{}')}catch{}
let info={ready:false,session:'local',note:'Manual mode. Start the Windows launcher with a rank model to enable recognition.'};
let dirty=false,saveWarning=false,queue=Promise.resolve();
let referenceShoe='',demo=false,stageIndex=0,saved=read(storageKey),lockOk=true;
let feed=null,mediaURL='',mode='',drag=null,zones=false,paused=false,epoch=0;
let video=$('video'),stage=$('stage'),overlay=$('overlay'),pen=overlay.getContext('2d');
let lastDraw='',editId=0,chosen='',resumePlay=false;
const runCode=Math.random().toString(36).slice(2,12);
function event(row){
 dirty=true;
 if(!hosted||!lockOk)return;
 const body=JSON.stringify(row);
 queue=queue.then(async()=>{
  const r=await fetch('/event',{method:'POST',headers:{'X-Ace':token,'Content-Type':'application/json'},body,keepalive:body.length<50000});
  if(!r.ok)throw Error('log');
 }).catch(()=>warn('Session file could not be updated. Export the log before closing.'));
}
let real=new Ace.Tracker(options,event),tracker=real;
function save(force=false){
 if(saved||!lockOk||(!dirty&&!force))return;
 try{
  if(real.cards.length||real.hands.length||real.past.length||real.gate||real.pending.length)
   localStorage.setItem(storageKey,real.checkpoint());
  else localStorage.removeItem(storageKey);
  localStorage.setItem(settingsKey,JSON.stringify(real.z));
  dirty=false;
 }catch{if(!saveWarning){warn('Browser storage unavailable or full. Export your session before closing.');saveWarning=true}}
}
setInterval(()=>save(),1800);
window.addEventListener('pagehide',()=>save(true));
function restore(use){
 if(!saved)return;
 if(use){
  try{real=Ace.Tracker.restore(saved,event);real.log('resumed',{counts:real.stats()});toast('Previous shoe restored. Select the same table to continue.')}
  catch{warn('This saved shoe could not be opened. Start fresh to continue.');return}
 }else{
  if(!confirm('Clear the browser’s saved session and start fresh? Exported files are kept.'))return;
  try{localStorage.removeItem(storageKey)}catch{}
 }
 saved=null;show('resumeBar',false);switchTo(false);save(true);
}
$('restore').onclick=()=>restore(true);$('skip').onclick=()=>restore(false);
function sign(n,d=0){return n===null?'—':(n>0?'+':'')+n.toFixed(d)}
function tag(n){return String(n).padStart(2,'0')}
function small(text){const s=document.createElement('small');s.textContent=text;return s}
function button(text,fn,cl=''){
 const el=document.createElement('button');el.textContent=text;el.className=cl;el.onclick=fn;return el;
}
function render(){
 const t=tracker,m=t.stats(),pending=t.pending.length,review=t.cards.filter(c=>c.review).length;
 txt('shoeLabel',(demo?'PRACTICE  /  ':'')+'SHOE '+tag(t.shoe)+'  /  HAND '+tag(t.round));
 txt('rc',sign(m.rc));txt('tc',sign(m.tc,2));txt('seen',m.seen);
 txt('decks',(m.remaining/52).toFixed(2)+' decks left');
 txt('cut',m.used.toFixed(1)+'% dealt · '+(m.used>=t.z.cut?'Cut reached':'Cut '+t.z.cut+'%'));
 $('marker').style.left=Math.min(99.8,t.z.cut)+'%';$('fill').style.width=Math.min(100,m.used)+'%';
 txt('bet',m.bet===null?'Shuffle':pending+review?'Review cards':'$'+m.bet+' · '+m.bet/t.z.unit+'u');
 txt('actionLabel',t.split?'Hand A / B':'Basic strategy');
 txt('action',t.advice()+(t.split?' / '+t.advice('B'):''));
 $('split').disabled=t.split||t.cards.filter(c=>c.g==='A').length!==2;
 $('done').disabled=!t.cards.length;
 $('add').disabled=!!saved&&!demo;
 $('shoe').disabled=!!saved&&!demo;
 const list=t.tracks.filter(c=>!c.void);
 const key=JSON.stringify([t.split,t.up,list.map(c=>[c.id,c.r,c.g,c.locked,c.manual,c.review,c.visible,c.unplaced,Math.round(c.p*100)])]);
 if(key!==lastDraw){
  lastDraw=key;$('hands').replaceChildren();$('memory').replaceChildren();
  for(const g of t.split?['D','A','B']:['D','A']){
   const h=t.cards.filter(c=>c.g===g),v=Ace.hand(h.map(c=>c.r));
   const row=document.createElement('div');row.className='hand';
   const title=document.createElement('span');title.className='title';
   title.textContent=t.split&&g!=='D'?'Hand '+g:Ace.names[g];
   const faces=document.createElement('div');faces.className='faces';
   for(const c of h){
    const el=button(c.r,()=>edit(c.id),'face');
    el.setAttribute('aria-label','Edit '+c.r+' card '+c.id);
    if(t.dealer()?.id===c.id)el.title='Dealer upcard';faces.append(el)
   }
   if(!h.length)faces.append(small('No cards'));
   const sum=document.createElement('span');sum.className='total';
   sum.textContent=h.length?(v.soft&&v.total<21?'S ':'')+v.total:'–';sum.title=h.map(x=>x.r).join(' + ');
   row.append(title,faces,sum);$('hands').append(row);
  }
  txt('nCards',list.length+' cards'+(pending+review?' · '+(pending+review)+' to review':''));
  for(const c of list){
   const attention=c.review||!c.locked,covered=!c.visible&&!c.unplaced;
   const el=button('',()=>edit(c.id),'mem'+(attention?' review':covered?' lost':''));
   el.dataset.id=c.id;
   const rank=document.createElement('span');rank.className='face';rank.textContent=c.r;
   const meta=document.createElement('span');
   const label=t.split&&['A','B'].includes(c.g)?'Hand '+c.g:Ace.names[c.g]||'Check hand';
   meta.textContent=label;
   const state=attention?'Review':covered?'Covered':c.manual?'Manual':Math.round(100*c.p)+'%';
   meta.append(small('#'+tag(c.id)+' · '+state));
   const dot=document.createElement('i');dot.className='light '+(attention?'amber':covered?'grey':'');
   el.append(rank,meta,dot);el.title=c.review||'Edit rank or hand';$('memory').append(el)
  }
  if(!list.length){
   const p=document.createElement('p');p.className='tiny';p.textContent='Detected cards will appear here. Select a card to correct its rank or hand.';$('memory').append(p)
  }
 }
 txt('source',demo?'Practice replay':feed==='video'?'Video review':feed==='screen'?'Table capture':'Manual entry');
 $('dot').className='light'+(paused?' amber':!feed&&!demo?' grey':'');
 txt('provider',info.ready?(info.provider.includes('Dml')?'DirectML':'CPU')+(info.secondary?' · Dual model':' · Single model'):'Manual mode');
 $('provider').classList.toggle('ok',info.ready);
 txt('note',demo?'Simulated cards · Practice stays separate from your saved shoe.':
 (!info.ready?info.note:(info.note||'Local detection · Frames stay on this device. Session events are saved in sessions/.')));
 show('demoBar',demo);show('scrubBar',feed==='video');show('pause',!!feed);show('stop',!!feed);
 show('empty',!demo&&!feed&&!t.gate&&!mode&&!zones&&!t.cards.length);
 show('felt',!feed);show('video',!!feed);show('armed',!!t.gate);
 if(feed)icon($('pause'),paused?'play':'pause',paused?'Resume':'Pause');
 const p=demo?'Start session':'Practice replay';if($('practice').textContent!==p)icon($('practice'),demo?'plus':'play',p);
 document.querySelector('[data-mode=B]').hidden=!t.split;
 draw();
}
function point(e){
 const b=overlay.getBoundingClientRect();return [Ace.clip((e.clientX-b.left)/b.width,0,1),Ace.clip((e.clientY-b.top)/b.height,0,1)]
}
function rect(points){
 const [x,y]=points[0],[a,b]=points.at(-1);
 return [Math.min(x,a),Math.min(y,b),Math.abs(a-x),Math.abs(b-y)]
}
function draw(){
 const w=overlay.clientWidth,h=overlay.clientHeight;if(!w||!h)return;
 const scale=Math.min(devicePixelRatio||1,2);
 if(overlay.width!==Math.round(w*scale)||overlay.height!==Math.round(h*scale)){
  overlay.width=Math.round(w*scale);overlay.height=Math.round(h*scale)
 }
 pen.setTransform(scale,0,0,scale,0,0);pen.clearRect(0,0,w,h);
 function region(b,col,label){
  const [x,y,a,s]=[b[0]*w,b[1]*h,b[2]*w,b[3]*h];pen.strokeStyle=col;pen.fillStyle=col+'12';pen.fillRect(x,y,a,s);
  pen.lineWidth=1.6;pen.setLineDash([6,5]);pen.strokeRect(x,y,a,s);pen.setLineDash([]);
  pen.fillStyle=col;pen.font='600 12px system-ui';pen.fillText(label,x+6,y+16)
 }
 function line(points,col){
  if(!points.length)return;
  pen.beginPath();pen.lineCap='round';pen.lineJoin='round';pen.lineWidth=h*tracker.z.width;
  pen.strokeStyle=col+'B5';pen.moveTo(points[0][0]*w,points[0][1]*h);
  for(const [x,y] of points)pen.lineTo(x*w+.001,y*h);
  pen.stroke();
 }
 const z=tracker.z;
 if(zones||mode){
  region(z.table,'#91b1c5','Table');region(z.dealer,'#ffd184','Dealer');
  if(!z.A.length)region(z.seat,'#82f4c3','My seat');
  line(z.A,'#76edbc');if(tracker.split)line(z.B,'#92bfff');
  if(drag){if(['A','B'].includes(mode))line(drag,'#ffffff');else region(rect(drag),'#ffffff','')}
 }
 for(const c of tracker.tracks){
  if(c.void||c.unplaced||!c.visible)continue;
  const [x,y,a,s]=[c.b[0]*w,c.b[1]*h,c.b[2]*w,c.b[3]*h];
  const clr=c.locked&&!c.review?'#79f6b6':'#ffd070';
  pen.lineWidth=1.8;pen.strokeStyle=clr;pen.beginPath();pen.roundRect(x-2,y-2,a+4,s+4,5);pen.stroke();
  const label=w<570?'#'+c.id:c.r+'  #'+tag(c.id);
  pen.font='bold '+(w<570?10:11)+'px monospace';
  const tw=pen.measureText(label).width+10,bx=Ace.clip(x-2,0,w-tw),by=y>21?y-19:y+2;
  pen.fillStyle=clr;pen.beginPath();pen.roundRect(bx,by,tw,17,4);pen.fill();
  pen.fillStyle='#12271e';pen.fillText(label,bx+5,by+12);
 }
}
new ResizeObserver(draw).observe(stage);

function resetAspect(){stage.style.aspectRatio='16 / 9'}
function switchTo(practice){
 stopFeed(false);setMode('');zones=false;lastDraw='';$('zones').textContent='Show zones';
 $('scene').replaceChildren();resetAspect();demo=practice;warn();
 if(demo){tracker=new Ace.Tracker();stageIndex=0;replay()}
 else{tracker=real;render()}
}
function replay(){
 if(stageIndex===0){tracker=new Ace.Tracker();lastDraw=''}
 const t=tracker;
 if(stageIndex===3&&!t.split&&!t.confirmSplit()){
  toast('Replay restarted with an unedited pair.');stageIndex=0;replay();return
 }
 const scene=$('scene');scene.replaceChildren();
 const ds=[];
 function place(rank,suit,x,y,confidence=.98,hide=false){
  const el=document.createElement('div');el.className='playing'+(hide?' back':['♥','♦'].includes(suit)?' red':'');
  const b=[x,y,.09,.219];
  Object.assign(el.style,{left:x*100+'%',top:y*100+'%',width:'9%',height:'21.9%'});
  if(!hide){
   const a=document.createElement('b');a.textContent=rank;a.append(document.createElement('br'),suit);
   const tail=document.createElement('span');tail.innerHTML=a.innerHTML;el.append(a,suit,tail);
   ds.push({r:rank,p:confidence,b,f:Array(64).fill(suit.codePointAt(0)%233)})
  }
  scene.append(el);
 }
 place('6','♦',.405,.118);place('','',.503,.118,.9,true);
 const left=stageIndex<3?.404:.31,right=stageIndex<3?.504:.602;
 place('8','♠',left,.654,.98,stageIndex===1);place('8','♥',right,.654);
 place('K','♣',.128,.486);
 if(stageIndex===4)place('3','♦',.409,.655,.69);
 for(let j=0;j<9;j++)t.frame(ds,t.tick+80);
 const notes=['Two eights have separate IDs.','The left eight is covered. It still counts.','The same ID returned. The count stayed put.','Each eight now belongs to a separate hand.','Select the yellow card to confirm its rank.'];
 txt('demoStep','MEMORY TEST  '+(stageIndex+1)+' / 5');txt('caption',notes[stageIndex]);
 txt('step',['Cover card','Reveal card','Split pair','Deal a card','Restart'][stageIndex]);render()
}
$('step').onclick=()=>{stageIndex=(stageIndex+1)%5;replay()};
$('restart').onclick=()=>switchTo(true);
$('practice').onclick=()=>{
 if(demo&&saved){toast('Choose Resume or Start fresh above.');return}
 if(feed&&!confirm('Disconnect the source and open the practice replay? Your shoe stays saved.'))return;
 switchTo(!demo)
};
function setMode(m){
 mode=m;drag=null;
 for(const b of all('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
 const path=['A','B'].includes(mode);
 txt('guide',!mode?'':path?'Draw through the cards in this hand. Only cards touching the line join it.':'Drag a rectangle around the '+(mode==='dealer'?'dealer cards.':'whole playing area.'));
 show('guide',!!mode);overlay.style.cursor=mode?'crosshair':'pointer';show('empty',false);draw()
}
for(const b of all('[data-mode]'))b.onclick=()=>{setMode(mode===b.dataset.mode?'':b.dataset.mode);render()};
$('zones').onclick=()=>{zones=!zones;txt('zones',zones?'Hide zones':'Show zones');render()};
$('resetZones').onclick=()=>{
 if(!confirm('Restore the default table, dealer and seat areas?'))return;
 const d=Ace.defaults();Object.assign(tracker.z,{table:d.table,dealer:d.dealer,seat:d.seat,A:[],B:[]});
 epoch++;tracker.rezone();setMode('');save();render()
};
overlay.onpointerdown=e=>{
 const p=point(e);
 if(!mode){
  const hit=tracker.tracks.filter(t=>!t.void&&!t.unplaced&&t.visible&&Ace.inside(p,t.b))
   .sort((a,b)=>a.b[2]*a.b[3]-b.b[2]*b.b[3])[0];
  if(hit)edit(hit.id);return;
 }
 drag=[p];overlay.setPointerCapture(e.pointerId);draw()
};
overlay.onpointermove=e=>{if(drag){drag.push(point(e));draw()}};
overlay.onpointercancel=()=>{drag=null;draw()};
overlay.onpointerup=e=>{
 if(!mode||!drag)return;
 drag.push(point(e));
 if(['A','B'].includes(mode)){
  tracker.z[mode]=drag.filter((_,i)=>i%2===0||i===drag.length-1);
 }else{
  const b=rect(drag);
  if(b[2]<.035||b[3]<.035){toast('Draw a larger rectangle.');drag=null;draw();return}
  tracker.z[mode]=b;
 }
 tracker.z.aspect=overlay.clientWidth/overlay.clientHeight;
 epoch++;tracker.rezone();setMode('');save();render();toast('Calibration saved for this '+(demo?'practice replay.':'table.'))
};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mode)setMode('')});
function pick(r){
 chosen=r;
 for(const b of $('rankKeys').children)b.setAttribute('aria-pressed',String(b.textContent===r));
 $('saveCard').disabled=!chosen;
}
for(const r of Ace.ranks)$('rankKeys').append(button(r,()=>pick(r)));
function edit(id=0){
 if(!demo&&saved)return;
 const c=tracker.find(id);editId=id;
 txt('editorTitle',c?'Card #'+tag(c.id):'Add a card');
 show('remove',!!c);show('evidence',!!c);
 show('crop',!!c?.image);if(c?.image)$('crop').src=c.image;
 if(c){
  txt('details',[(c.review||(!c.locked?'Waiting for agreement':c.manual?'Manually locked':'Rank locked')),
   'Confidence '+Math.round(c.p*100)+'% · '+(c.visible?'Visible':c.unplaced?'Added manually':'Covered'),
   c.secondary?'Second model '+c.secondary.r+' · '+Math.round(c.secondary.p*100)+'%':'',
   c.hits?c.memory.recent.length+' recent views · '+c.memory.bank.length+' memory slots':'',
   c.memory.best?'Best observation '+c.memory.best.r+' · '+Math.round(100*c.memory.best.p)+'%':''].filter(Boolean).join('\n'))
 }
 $('group').value=c&&Ace.names[c.g]?c.g:'A';$('up').checked=!!c&&tracker.dealer()?.id===c.id;
 $('group').onchange=()=>show('upLabel',$('group').value==='D');$('group').onchange();
 const old=tracker.cards.filter(p=>!p.visible&&p.id!==id);
 $('old').replaceChildren(...old.map(p=>new Option('#'+tag(p.id)+'  '+p.r+' · '+(Ace.names[p.g]||'Unknown'),p.id)));
 if(c?.link&&old.some(p=>p.id===c.link))$('old').value=c.link;
 show('rebind',!!c?.visible&&old.length>0);
 pick(c?.r||'');resumePlay=feed==='video'&&!paused;
 if(resumePlay)pauseFeed(true);
 $('editor').showModal()
}
$('editor').onclose=()=>{if(resumePlay&&feed==='video')pauseFeed(false);resumePlay=false};
function commitEdit(){epoch++;$('editor').close();save();render()}
$('saveCard').onclick=()=>{
 const g=$('group').value;
 if(editId&&!tracker.edit(editId,chosen,g)){toast('The card is no longer available.');$('editor').close();return}
 const c=editId?tracker.find(editId):tracker.add(chosen,g);
 if(g==='D'&&$('up').checked)tracker.up=c.id;
 else if(tracker.up===c.id&&g!=='D')tracker.up=null;
 commitEdit()
};
$('link').onclick=()=>{
 if(tracker.linkTo(editId,+$('old').value))commitEdit();
 else{txt('details','Those detections changed. Close the editor and check their current positions.')}
};
$('remove').onclick=()=>{tracker.discard(editId);commitEdit()};
$('add').onclick=()=>edit();
$('split').onclick=()=>{
 if(!tracker.confirmSplit()){toast('Confirm two cards of equal value in your hand first.');return}
 epoch++;if(demo&&stageIndex<3){stageIndex=3;replay()}
 else{render();save();toast('Split confirmed. Draw a separate path through each hand.')}
};
$('rescan').onclick=()=>{
 epoch++;tracker.rescan();render();save();
 if(demo)replay();
 else if(feed)processFrame(true);
 toast('Pending boxes cleared. Confirmed IDs are still in memory.')
};
$('arm').onclick=()=>{epoch++;tracker.arm();save();render();if(feed&&paused)processFrame(true)};
$('done').onclick=()=>{
 if((tracker.pending.length||tracker.cards.some(c=>c.review))&&!confirm('Close the hand with unresolved cards? Pending cards will be excluded from the count.'))return;
 if(tracker.done(!!feed)){
  epoch++;save();if(demo){$('scene').replaceChildren();stageIndex=4;txt('caption','Practice hand saved. Restart for a new example.');txt('step','Restart');txt('demoStep','HAND COMPLETE')}
  render();toast('Hand saved. Running count retained.')
 }
};
$('shoe').onclick=()=>{
 if(!confirm('Start a new shoe? This closes the current hand and resets the count. History is kept.'))return;
 epoch++;tracker.newShoe(tracker.z.decks,!!feed);if(demo){stageIndex=4;$('scene').replaceChildren();txt('caption','Practice shoe reset.');txt('step','Restart');txt('demoStep','NEW SHOE')}
 save();render()
};
for(let n=10;n<=100;n+=5)$('cutN').add(new Option(n+'%',n));
$('settings').onclick=()=>{
 const z=real.z;
 for(const [k,id] of [['deckN','decks'],['cutN','cut'],['unit','unit'],['spread','spread'],['width','width']])$(k).value=z[id];
 for(const k of ['h17','das','auto'])$(k).checked=z[k];
 txt('setupNote',(demo?'Settings apply to your real session. ':'')+(info.ready?'Rank detection is ready. ':info.note));
 $('options').showModal()
};
$('apply').onclick=()=>{
 if(saved){txt('setupNote','Choose Resume or Start fresh before changing settings.');return}
 const d=Ace.clip(Math.round(+$('deckN').value||8),1,12);
 if(d!==real.z.decks&&(real.cards.length||real.hands.length||real.pending.length)){
  if(!confirm('Changing the number of decks starts a new shoe. Continue?'))return;
  epoch++;real.newShoe(d,!!feed)
 }
 Object.assign(real.z,{decks:d,cut:+$('cutN').value,unit:Ace.clip(Math.round(+$('unit').value||1),1,10000),
   spread:+$('spread').value,width:+$('width').value,h17:$('h17').checked,das:$('das').checked,auto:$('auto').checked});
 real.rezone();save(true);$('options').close();render()
};
function historyRows(){return [...tracker.past.flatMap(s=>s.hands),...tracker.hands]}
function download(ext,body){
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([body],{type:ext==='json'?'application/json':'text/csv'}));
 a.href=url;a.download='AceTrack-'+(demo?'practice-':'')+info.session+'-'+Date.now()+'.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)
}
$('compare').onclick=()=>{
 try{
  if(!tracker.hands.length)throw Error('Finish a hand in the current shoe first.');
  const v=Ace.checkReplay(tracker.hands,$('reference').value);
  const out=[v.exact+' of '+v.rows.length+' hands match · '+v.missing+' missing ranks · '+v.extra+' extra ranks',
   'Running count '+sign(v.observedCount)+' · Reference '+sign(v.expectedCount)+' · Includes '+v.corrections+' manually confirmed cards.'];
  for(const r of v.rows)if(!r.match){
   out.push('Hand '+r.round+' — '+[r.lost.length?'missing '+r.lost.join(' '):'',r.extra.length?'extra '+r.extra.join(' '):'',
     !r.groups&&!r.lost.length&&!r.extra.length?'wrong hand assignment':'','count difference '+sign(r.observedCount-r.expectedCount)].filter(Boolean).join(' · '));
  }
  txt('comparison',out.join('\n'))
 }catch(e){txt('comparison',e.message)}
};
$('history').onclick=()=>{
 txt('comparison','');
 if(referenceShoe!==String(demo)+tracker.shoe){$('reference').value='';referenceShoe=String(demo)+tracker.shoe}
 const rows=historyRows();$('past').replaceChildren();
 if(!rows.length)$('past').append(small('Use Hand done to save your first hand.'));
 for(const h of rows.reverse()){
  const el=document.createElement('div');el.className='logRow';
  el.textContent='Shoe '+h.shoe+' · Hand '+h.round+'   /   RC '+sign(h.counts.rc)+'   /   TC '+sign(h.counts.tc,2);
  const meta=document.createElement('div');meta.className='tiny';
  meta.textContent=Object.keys(Ace.names).map(g=>{const cards=h.cards.filter(c=>c.g===g);return cards.length?Ace.names[g]+'  '+cards.map(c=>c.r).join(' + '):''}).filter(Boolean).join('    ·    ');
  el.append(meta);if(h.unresolved.length||h.review.length)el.append(small('Review · '+h.unresolved.length+' pending, '+h.review.length+' flagged.'));
  $('past').append(el)
 }
 $('log').showModal()
};
$('json').onclick=$('export').onclick=()=>download('json',JSON.stringify({practice:demo,...tracker.ledger()},null,2));
$('csv').onclick=()=>{
 const rows=['shoe,hand,status,id,rank,hand_group,hi_lo,confidence,manual,hand_end_rc'];
 for(const h of [...historyRows(),{shoe:tracker.shoe,round:tracker.round,cards:tracker.cards,counts:tracker.stats()}]){
  for(const c of h.cards)rows.push([h.shoe,h.round,h.ended?'closed':'open',c.id,c.r,c.g,Ace.hilo(c.r),c.p,c.manual,h.counts.rc].join(','))
 }
 download('csv',rows.join('\r\n'))
};

// A new capture, seek, correction, calibration or hand boundary invalidates outstanding work.
const frameCanvas=document.createElement('canvas'),ctx=frameCanvas.getContext('2d',{alpha:false});
const thumb=document.createElement('canvas');thumb.width=96;thumb.height=126;
let busy=false,requestNo=0,callback=0,rateAt=0,samples=0,lastPump=-1000,reading=null,firstAspect=null;
function stopFeed(redraw=true){
 epoch++;requestNo++;feed=null;paused=false;
 if(video.cancelVideoFrameCallback&&callback)video.cancelVideoFrameCallback(callback);
 callback=0;
 if(reading){reading.cancel().catch(()=>{});reading=null}
 video.onended=video.ontimeupdate=video.onresize=null;
 const stream=video.srcObject;
 if(stream)for(const track of stream.getTracks()){track.onended=null;track.stop()}
 video.pause();video.srcObject=null;video.removeAttribute('src');video.load();
 if(mediaURL){URL.revokeObjectURL(mediaURL);mediaURL=''}
 resetAspect();txt('fps','');samples=0;firstAspect=null;
 if(redraw)render()
}
function markFrameSize(){
 if(!video.videoWidth||!video.videoHeight)return;
 const a=video.videoWidth/video.videoHeight;
 stage.style.aspectRatio=String(a);
 if(firstAspect!==null&&Math.abs(firstAspect-a)>.05){
  pauseFeed(true);warn('The video aspect ratio changed. Check your table and paths before resuming.')
 }
 firstAspect=a;
 if(!tracker.z.A.length&&!tracker.z.B.length)tracker.z.aspect=a;
 draw();
}
function timecode(s){
 if(!Number.isFinite(s))return '–';
 return Math.floor(s/60)+':'+tag(Math.floor(s%60))
}
function pauseFeed(yes){
 paused=yes;epoch++;
 if(yes)video.pause();
 else video.play().catch(e=>warn(e.message));
 render()
}
$('pause').onclick=()=>pauseFeed(!paused);
$('stop').onclick=()=>{stopFeed();toast('Source disconnected. Current cards stay in memory.')};
$('speed').onchange=()=>video.playbackRate=+$('speed').value;
$('seek').onchange=()=>{
 if(feed!=='video'||!Number.isFinite(video.duration))return;
 let target=video.duration*(+$('seek').value)/1000;
 if((tracker.cards.length||tracker.hands.length||tracker.pending.length)&&
    !confirm('Seeking changes the timeline. Archive this shoe and start a new count at that position?')){
  $('seek').value=1000*video.currentTime/video.duration;return
 }
 epoch++;if(tracker.cards.length||tracker.hands.length||tracker.pending.length)tracker.newShoe(tracker.z.decks,false);
 else tracker.reset(false);
 video.currentTime=target;video.onseeked=()=>{video.onseeked=null;processFrame(true)};save();render()
};
function cropView(c,d,b){
 if(c.image&&d.p<=c.imageScore)return;
 if(d.p<.45||c.locked&&c.r!==d.r)return;
 const [x,y,w,h]=b;
 const tx=thumb.getContext('2d');
 tx.drawImage(frameCanvas,x*frameCanvas.width,y*frameCanvas.height,w*frameCanvas.width,h*frameCanvas.height,0,0,96,126);
 c.image=thumb.toDataURL('image/jpeg',.85);c.imageScore=d.p;
}
async function processFrame(force=false,source=video){
 const now=performance.now();
 if(!feed||!info.ready||busy||mode||!lockOk||video.seeking||video.readyState<2||
    (!force&&(paused||now-lastPump<49||$('editor').open||$('options').open)))return;
 const stamp=epoch,zone=tracker.z.table.slice();
 const sw=source===video?video.videoWidth:source.displayWidth,sh=source===video?video.videoHeight:source.displayHeight;
 const [x,y,w,h]=[zone[0]*sw,zone[1]*sh,zone[2]*sw,zone[3]*sh];
 if(!w||!h)return;
 const k=Math.min(1,1600/w,1000/h);
 const cw=Math.max(16,Math.round(w*k)),ch=Math.max(16,Math.round(h*k));
 busy=true;lastPump=now;
 try{
  if(frameCanvas.width!==cw)frameCanvas.width=cw;
  if(frameCanvas.height!==ch)frameCanvas.height=ch;
  ctx.drawImage(source,x,y,w,h,0,0,cw,ch);
  const data=await new Promise(resolve=>frameCanvas.toBlob(resolve,'image/jpeg',.84));
  if(stamp!==epoch||!data)return;
  const response=await fetch('/frame',{method:'POST',headers:{'X-Ace':token,'X-Source':runCode+'-'+stamp},body:data,signal:AbortSignal.timeout(12000)});
  if(stamp!==epoch)return;
  if(response.status===429)return;
  const out=await response.json();
  if(stamp!==epoch)return;
  if(!response.ok)throw Error(out.error||'Frame processing failed.');
  const ds=out.detections.map(d=>({...d,b:[zone[0]+zone[2]*d.b[0],zone[1]+zone[3]*d.b[1],d.b[2]*zone[2],d.b[3]*zone[3]]}));
  tracker.frame(ds);
  for(const c of tracker.tracks){
   if(!c.visible||c.void||c.unplaced)continue;
   const j=ds.findIndex(d=>Ace.dist(d.b,c.b)<.29);
   if(j>=0)cropView(c,ds[j],out.detections[j].b);
  }
  if(out.note)info.note=out.note;
  dirty=true;samples++;
  const end=performance.now();
  if(end-rateAt>=1000){txt('fps',(samples*1000/(end-rateAt)).toFixed(1)+' fps · '+out.ms+' ms');rateAt=end;samples=0}
  render();
 }catch(err){
  if(stamp===epoch&&feed){pauseFeed(true);warn('Scanning paused. '+err.message+' Check the launcher or try START_CPU.bat.')}
 }finally{busy=false}
}
function pump(id){
 if(id!==requestNo||!feed||!info.ready)return;
 if(video.requestVideoFrameCallback){
  callback=video.requestVideoFrameCallback(()=>{if(id===requestNo){processFrame();pump(id)}})
 }else setTimeout(()=>{if(id===requestNo){processFrame();pump(id)}},65)
}
async function streamLoop(track,id){
 let reader;
 try{
  reader=new MediaStreamTrackProcessor({track,maxBufferSize:1}).readable.getReader();reading=reader;
  while(id===requestNo){
   const {value,done}=await reader.read();if(done)break;
   try{if(id===requestNo)processFrame(false,value)}finally{value.close()}
  }
 }catch{
  if(id===requestNo)pump(id)
 }finally{
  if(reading===reader)reading=null;
  if(reader)try{reader.releaseLock()}catch{}
 }
}
async function connect(type,input){
 if(saved||!lockOk){toast('Resume the saved session or choose Start fresh first.');return}
 if(!demo&&real.cards.length&& !confirm('Continue with the same hand? For a different table, start a new shoe first.'))return;
 let stream=null;
 try{
  if(type==='screen'){
   if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Open AceTrack from START.bat in Chrome or Edge to share a tab.');
   stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:20,max:30}},audio:false,selfBrowserSurface:'exclude'});
  }
  switchTo(false);feed=type;const id=requestNo;
  if(type==='screen'){
   video.srcObject=stream;
   stream.getVideoTracks()[0].onended=()=>{if(id===requestNo)stopFeed()};
  }else{
   mediaURL=URL.createObjectURL(input);video.src=mediaURL;
   video.playbackRate=+$('speed').value;
   video.ontimeupdate=()=>{
    txt('pos',timecode(video.currentTime)+' / '+timecode(video.duration));
    if(Number.isFinite(video.duration)&&video.duration)$('seek').value=video.currentTime/video.duration*1000
   };
   video.onended=()=>{pauseFeed(true);toast('Video complete. Review the final hand before replaying.')};
  }
  video.onresize=markFrameSize;render();await video.play();
  if(id!==requestNo)return;
  markFrameSize();rateAt=performance.now();render();
  if(!info.ready){warn('Manual review only. Automatic detection needs primary.onnx and the Windows launcher.');return}
  if(type==='screen'&&typeof MediaStreamTrackProcessor!=='undefined')streamLoop(stream.getVideoTracks()[0],id);
  else pump(id)
 }catch(e){
  if(e.name==='NotAllowedError'){toast('Sharing was cancelled or blocked.');return}
  if(stream)stream.getTracks().forEach(t=>t.stop());
  stopFeed();warn('Could not open source. '+e.message)
 }
}
$('videoBtn').onclick=()=>$('videoFile').click();
$('videoFile').onchange=e=>{const f=e.target.files[0];if(f)connect('video',f);e.target.value=''};
$('share').onclick=()=>connect('screen');
function begin(){
 if(saved){
  show('resumeBar',true);
  txt('resumeText','A previous shoe is saved on this device.');
 }
 if(info.ready||saved)switchTo(false);else switchTo(true);
 if(navigator.locks&&hosted){
  navigator.locks.request('acetrack-active',{ifAvailable:true},lock=>{
   if(!lock){lockOk=false;document.querySelector('main').inert=true;warn('AceTrack is open in another tab. Close that tab and refresh this page.');return}
   return new Promise(resolve=>window.addEventListener('pagehide',resolve,{once:true}))
  })
 }
}
async function boot(){
 if(hosted)try{
  const r=await fetch('/status',{cache:'no-store'});
  if(r.ok)info=await r.json()
 }catch{info.note='Server not reachable. Restart START.bat.'}
 begin()
}
boot()
})();
