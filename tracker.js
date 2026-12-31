/* AceTrack 6 | local card identity and shoe ledger
   The detector supplies normalized boxes [x,y,w,h] and optional crop descriptors.
   This module has no DOM, network or model dependencies. */
var Ace = (() => {
'use strict';
const ranks = 'A 2 3 4 5 6 7 8 9 10 J Q K'.split(' ');
const names = {D:'Dealer',A:'My hand',B:'Split hand',T:'Table'};
const value = r => r==='A'?11:Math.min(10, Number(r)||10);
const hilo = r => value(r)<=6 ? 1 : value(r)>=10 ? -1 : 0;
const clip = (n,a,b)=>Math.min(b,Math.max(a,n));
const avg = a=>a.reduce((s,x)=>s+x,0)/Math.max(1,a.length);
const ctr = b=>[b[0]+b[2]/2,b[1]+b[3]/2];
const dist = (a,b)=>Math.hypot((ctr(a)[0]-ctr(b)[0])/Math.max(.005,(a[2]+b[2])/2),(ctr(a)[1]-ctr(b)[1])/Math.max(.005,(a[3]+b[3])/2));
const inside=([x,y],[l,t,w,h])=>x>=l && x<=l+w && y>=t && y<=t+h;
function iou(a,b){
 const w=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]));
 const h=Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
 return w*h/Math.max(1e-9,a[2]*a[3]+b[2]*b[3]-w*h);
}
// Distance in rendered pixels. Include the round ends and rounded joins of a drawn stroke.
function touches(b,path,width,aspect){
 if(!path?.length)return false;
 const L=b[0]*aspect, R=L+b[2]*aspect, T=b[1], B=T+b[3], r=width/2;
 for(let i=0;i<path.length;i++){
  let [x,y]=path[Math.max(0,i-1)], [X,Y]=path[i];
  x*=aspect; X*=aspect;
  const dx=X-x, dy=Y-y;
  if(Math.max(x,X)<L-r||Math.min(x,X)>R+r||Math.max(y,Y)<T-r||Math.min(y,Y)>B+r)continue;
  if(Math.hypot(x-clip(x,L,R),y-clip(y,T,B))<=r||Math.hypot(X-clip(X,L,R),Y-clip(Y,T,B))<=r)return true;
  let lo=0,hi=1;
  for(const [p,d,min,max] of [[x,dx,L,R],[y,dy,T,B]]){
   if(!d){if(p<min||p>max)lo=2;continue}
   const t=(min-p)/d,u=(max-p)/d;
   lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));
  }
  if(lo<=hi)return true;
  for(const a of [L,R])for(const c of [T,B]){
   const t=clip(((a-x)*dx+(c-y)*dy)/(dx*dx+dy*dy||1),0,1);
   if(Math.hypot(x+dx*t-a,y+dy*t-c)<=r)return true;
  }
 }
 return false;
}
function defaults(){return {decks:8,cut:50,unit:5,spread:1,table:[0,0,1,1],dealer:[.32,.015,.36,.335],seat:[.37,.46,.26,.48],A:[],B:[],width:.016,aspect:16/9,h17:false,das:true,auto:false}}
function owner(box,z,split){
 if(inside(ctr(box),z.dealer))return 'D';
 const b=split&&touches(box,z.B,z.width,z.aspect), a=touches(box,z.A,z.width,z.aspect);
 if(a&&b)return '?';
 if(b)return 'B';
 if(a||(!z.A.length&&inside(ctr(box),z.seat)))return 'A';
 return 'T';
}
function hand(rr){
 let total=rr.reduce((n,r)=>n+value(r),0), aces=rr.filter(r=>r==='A').length;
 while(total>21&&aces){total-=10;aces--}
 return {total,soft:aces>0};
}
// Multi-deck, no surrender. One split is tracked. Avoid giving advice for unresolved hands.
function strategy(rr,up,opts=defaults(),split=false,splitAces=false){
 if(!ranks.includes(up)||rr.length<2)return 'Wait';
 const d=value(up),{total:t,soft:s}=hand(rr),two=rr.length===2;
 if(t>21)return 'Bust';
 if(t===21)return two&&!split?'Blackjack':'Stand';
 if(splitAces)return 'Stand';
 const dbl=two&&(!split||opts.das);
 if(two&&!split&&rr[0]===rr[1]){
  const p=value(rr[0]);
  if(p===11||p===8||p===9&&(d<=6||d===8||d===9)||p===7&&d<=7||
     p===6&&d>=(opts.das?2:3)&&d<=6||p===4&&opts.das&&(d===5||d===6)||
     (p===2||p===3)&&d>=(opts.das?2:4)&&d<=7)return 'Split';
 }
 if(s){
  if(t>=19)return t===19&&opts.h17&&d===6&&dbl?'Double':'Stand';
  if(t===18){
   if(dbl&&d<7&&(d>2||opts.h17))return 'Double';
   return d<=8?'Stand':'Hit';
  }
  if(dbl&&d<=6&&d>=(t===17?3:t>=15?4:5))return 'Double';
  return 'Hit';
 }
 if(t>=17||t>=13&&d<=6||t===12&&d>=4&&d<=6)return 'Stand';
 if(dbl&&(t===11&&(opts.h17||d<11)||t===10&&d<=9||t===9&&d>=3&&d<=6))return 'Double';
 return 'Hit';
}
// Crop features are sampled in the card's own coordinate system. Source position is separate.
function gap(a,b){
 if(!a||!b||!a.length||a.length!==b.length)return null;
 let s=0;for(let i=0;i<a.length;i++)s+=(a[i]-b[i])**2;
 return Math.sqrt(s/a.length)/255;
}
// AceTrack's descriptor adaptation of Wu et al., WorldTrace, Algorithm 1
// https://arxiv.org/abs/2608.07408 . The detector has no latent transformer KV cache.
// Its grayscale patches are already canonical. Use the centered patch as K/Q and
// the unrotated grayscale values as V. All positions are relative to this read.
const RECENT=6, SLOTS=4;
const phases = new Map();
function rotation(age,n){
 const key=age+':'+n;
 if(!phases.has(key)){
  const pairs=[];
  for(let j=0;j<n;j+=2){
   const angle=-age*.075*Math.pow(10000,-j/n);
   pairs.push(Math.cos(angle),Math.sin(angle));
  }
  phases.set(key,pairs);
 }
 return phases.get(key);
}
function readField(q,slots,offset=0){
 if(!q||!slots.length)return null;
 const n=q.length;
 let sum=0,peak=-Infinity;
 const logits=[];
 for(let i=0;i<slots.length;i++){
  const k=slots[i].f,cs=rotation(offset+slots.length-i,n);
  let sq=0;
  for(let j=0;j<n-1;j+=2){
   const a=k[j]-127.5,b=k[j+1]-127.5;
   const x=a*cs[j]-b*cs[j+1]-(q[j]-127.5);
   const y=a*cs[j+1]+b*cs[j]-(q[j+1]-127.5);
   sq+=x*x+y*y;
  }
  if(n%2)sq+=(k[n-1]-q[n-1])**2;
  const score=-72*sq/(n*255*255);
  peak=Math.max(peak,score);logits.push(score);
 }
 const out=new Float64Array(n);
 for(let i=0;i<slots.length;i++){
  const weight=Math.exp(logits[i]-peak);sum+=weight;
  for(let j=0;j<n;j++)out[j]+=slots[i].f[j]*weight;
 }
 for(let j=0;j<n;j++)out[j]/=sum;
 return out;
}
function compact(bank,samples){
 // Compare query responses before and after each possible replacement. Losing
 // the only good view of a rank incurs a penalty. Incompatible views remain
 // intact: the two possible paired exemplars are covered by the eviction cases.
 const queries=samples.filter(s=>s?.f).map(s=>s.f);
 const ref=queries.map(q=>readField(q,bank,RECENT));
 let best=null,loss=Infinity;
 function consider(candidate,penalty){
  let error=penalty;
  if(error>=loss)return;
  for(let j=0;j<queries.length;j++){
   const response=readField(queries[j],candidate,RECENT);
   const delta=gap(ref[j],response);
   error+=delta*delta/queries.length;
   if(error>=loss)return;
  }
  best=candidate;loss=error;
 }
 for(let i=0;i<bank.length;i++){
  const a=bank[i];
  for(let j=i+1;j<bank.length;j++){
   const b=bank[j],g=gap(a.f,b.f);
   if(a.r!==b.r||g>.11)continue;
   const mass=a.n+b.n;
   const merged={...b,n:mass,p:Math.max(a.p,b.p),
     f:a.f.map((v,k)=>(a.n*v+b.n*b.f[k])/mass)};
   const next=bank.slice();next[j]=merged;next.splice(i,1);
   consider(next,.03*g*g);
  }
 }
 for(let i=0;i<bank.length;i++){
  const a=bank[i],next=bank.filter((_,j)=>i!==j);
  const nearest=Math.min(...next.map(b=>gap(a.f,b.f)+(b.r===a.r?0:.08)));
  consider(next,.24*nearest*nearest*a.p+.000001*Math.min(a.n,10));
 }
 return best;
}
function remember(t,d){
 const m=t.memory,s={f:d.f||null,r:d.r,p:d.p,b:d.b.slice()};
 m.recent.push(s);
 if(!m.best||d.p>m.best.p)m.best=s;
 if(m.recent.length<=RECENT)return;
 const old=m.recent.shift();
 if(!old.f||old.p<.65)return;
 m.bank.push({...old,n:1});
 if(m.bank.length>SLOTS){
  // Identical values have exactly the same attention output at every position.
  const a=m.bank[0];
  if(m.bank.every(b=>b.r===a.r&&gap(a.f,b.f)===0)){
   const last=m.bank.pop();a.n+=last.n;a.p=Math.max(a.p,last.p);
  }else{
   m.bank=compact(m.bank,[old,m.best,m.recent.at(-1)]);
  }
 }
}
function appearance(t,d){
 if(!d.f)return null;
 const m=t.memory,keys=[...m.bank,...m.recent].filter(s=>s.f?.length===d.f.length&&s.p>=.55);
 if(!keys.length)return null;
 let nearest=Infinity;
 for(const s of keys)nearest=Math.min(nearest,gap(s.f,d.f));
 if(m.best?.f?.length===d.f.length)nearest=Math.min(nearest,gap(m.best.f,d.f));
 const retrieved=readField(d.f,keys);
 return .6*nearest+.4*gap(d.f,retrieved);
}
// Minimum-cost one-to-one assignment with a separate no-match column for each box.
function assign(cost){
 const n=cost.length;if(!n)return [];
 const m=cost[0].length;
 const u=Array(n+1).fill(0),v=Array(m+1).fill(0),p=Array(m+1).fill(0),way=Array(m+1).fill(0);
 for(let i=1;i<=n;i++){
  p[0]=i;
  let j=0;
  const min=Array(m+1).fill(Infinity),used=Array(m+1).fill(false);
  do{
   used[j]=true;
   const r=p[j];let delta=Infinity,k=0;
   for(let c=1;c<=m;c++)if(!used[c]){
    const cur=cost[r-1][c-1]-u[r]-v[c];
    if(cur<min[c]){min[c]=cur;way[c]=j}
    if(min[c]<delta){delta=min[c];k=c}
   }
   for(let c=0;c<=m;c++){if(used[c]){u[p[c]]+=delta;v[c]-=delta}else min[c]-=delta}
   j=k;
  }while(p[j]);
  do{const k=way[j];p[j]=p[k];j=k}while(j);
 }
 const out=Array(n).fill(-1);
 for(let c=1;c<=m;c++)if(p[c])out[p[c]-1]=c-1;
 return out;
}
function vote(a){
 for(const [n,min,mean] of [[2,.92,.92],[3,.82,.86],[4,.75,.84]]){
  const w=a.slice(-n);if(w.length<n)continue;
  for(const r of new Set(w.map(e=>e.r))){
   const group=w.filter(e=>e.r===r);
   if(group.length<(n===4?3:n)||group.some(e=>e.p<min||e.conflict))continue;
   const p=avg(group.map(e=>e.p));
   if(p+1e-9>=mean)return {r,p};
  }
 }
 return null;
}
function valid(d){
 return d&&ranks.includes(d.r)&&Number.isFinite(d.p)&&d.p>=.18&&d.p<=1&&Array.isArray(d.b)&&
 d.b.length===4&&d.b.every(Number.isFinite)&&d.b[2]>.001&&d.b[3]>.001&&d.b[2]<=1&&d.b[3]<=1;
}
function clean(ds,z){
 const out=[];
 for(const d of ds.filter(valid).sort((a,b)=>b.p-a.p)){
  if(!inside(ctr(d.b),z.table))continue;
  if(out.some(a=>iou(a.b,d.b)>.65||dist(a.b,d.b)<.155))continue;
  out.push(d); if(out.length>=64)break;
 }
 return out;
}
function matchCost(t,d,now,z,split){
 if(t.unplaced)return 10;
 const a=dist(t.b,d.b),overlap=iou(t.b,d.b),same=t.r===d.r||(t.manual&&t.raw===d.r),age=now-t.seen;
 if(t.void)return (a<.30||overlap>.54) ? .09+a : 10;
 const near=a<.38||overlap>.49;
 const move=split&&(t.g==='A'||t.g==='B')&&same;
 if(!near&&a>2.4)return 10;
 const visual=appearance(t,d),good=visual!==null&&visual<.12;
 if(!near){
  if(!same&&t.locked&&a>.61)return 10;
  if(a>(move&&age<2000?2.4:good&&same?1.45:.87))return 10;
  if(age>1500&&(!same||!good)&&a>.5)return 10;
  if(owner(d.b,z,split)!==t.g&&!move&&a>.64)return 10;
 }
 return .49*Math.min(1.3,a)+.23*(1-overlap)+(same?0:(near ? .085 : .23))+
  (visual===null ? .045 : Math.min(.22,visual*.66))+(age>1200 ? .036 : 0)-(move&&good ? .12 : 0);
}
function cardView(t){
 const best=t.memory.best;
 return {id:t.id,r:t.r,g:t.g,p:+t.p.toFixed(3),manual:t.manual,b:t.b.slice(),hi:t.locked&&!t.void?hilo(t.r):0,
  observations:t.hits,flag:t.review||null,locked:t.locked,visible:t.visible,
  latest:t.raw?{rank:t.raw,confidence:t.rawP}:null,verification:t.secondary||null,
  best:best?{rank:best.r,confidence:best.p}:null,storedViews:t.memory.recent.length+t.memory.bank.length};
}

// Manual validation uses the final hand log, including any human corrections.
// A plain row compares all ranks. Four groups additionally check ownership.
function checkReplay(hands,text){
 const lines=text.trim().split(/\r?\n/).filter(s=>s.trim());
 if(!lines.length)throw Error('Enter the visible ranks for at least one hand.');
 if(lines.length!==hands.length)throw Error('Expected '+hands.length+' rows, one per finished hand in this shoe. Received '+lines.length+'.');
 let expectedCount=0,observedCount=0,exact=0,missing=0,extra=0,corrections=0;
 const rows=[];
 for(let i=0;i<lines.length;i++){
  const h=hands[i],groups=lines[i].trim().toUpperCase().split('|');
  if(groups.length!==1&&groups.length!==4)throw Error('Row '+(i+1)+' needs either all ranks together or four groups.');
  const expected=groups.map(g=>g.trim()==='-'?[]:g.split(/[\s,]+/).filter(Boolean));
  for(const r of expected.flat())if(!ranks.includes(r))throw Error('Unknown rank "'+r+'" on row '+(i+1)+'.');
  let correctGroups=true;
  if(groups.length===4)correctGroups=['D','A','B','T'].every((g,k)=>
   expected[k].slice().sort().join(',')===h.cards.filter(c=>c.g===g).map(c=>c.r).sort().join(','));
  const remain=h.cards.map(c=>c.r),lost=[];
  corrections+=h.cards.filter(c=>c.manual).length;
  for(const r of expected.flat()){
   expectedCount+=hilo(r);const j=remain.indexOf(r);
   if(j<0)lost.push(r);else remain.splice(j,1);
  }
  observedCount+=h.cards.reduce((v,c)=>v+hilo(c.r),0);
  const match=correctGroups&&!remain.length&&!lost.length;
  if(match)exact++;
  missing+=lost.length;extra+=remain.length;
  rows.push({round:h.round,match,lost,extra:remain,groups:correctGroups,expectedCount,observedCount});
 }
 return {rows,exact,missing,extra,corrections,expectedCount,observedCount};
}

class Tracker{
 constructor(options={},send=()=>{}){
  this.z=Object.assign(defaults(),options);this.send=send;
  this.shoe=1;this.nextId=1;this.hands=[];this.past=[];this.reset(false);
 }
 reset(gate){
  this.tracks=[];this.split=false;this.aces=false;this.gate=gate;this.clear=0;
  this.emptyAt=null;this.emptyFrames=0;this.tick=0;this.up=null;
 }
 get cards(){return this.tracks.filter(t=>t.locked&&!t.void)}
 get round(){return this.hands.length+1}
 get pending(){return this.tracks.filter(t=>!t.void&&!t.locked)}
 log(event,more={}){
  this.send({event,shoe:this.shoe,round:this.round,at:new Date().toISOString(),...more});
 }
 stats(){
  const c=this.cards;
  const rc=this.hands.reduce((n,h)=>n+h.delta,0)+c.reduce((n,t)=>n+hilo(t.r),0);
  const seen=this.hands.reduce((n,h)=>n+h.cards.length,0)+c.length;
  const remaining=Math.max(0,52*this.z.decks-seen),tc=remaining?rc*52/remaining:null;
  const used=seen*100/(52*this.z.decks);
  const bet=tc===null?null:this.z.unit*clip(Math.floor(tc),1,this.z.spread);
  return {seen,rc,tc,remaining,used,bet};
 }
 ledger(){
  return {version:6,shoe:this.shoe,settings:this.z,finishedShoes:this.past,hands:this.hands,
   current:{round:this.round,split:this.split,cards:this.cards.map(cardView),pending:this.pending.map(cardView)},counts:this.stats()};
 }
 checkpoint(){
  const {past,...rest}=this;
  return JSON.stringify({...rest,past:past.slice(-3),tracks:this.tracks.map(({image,...t})=>t)});
 }
 static restore(raw,send){
  const s=JSON.parse(raw);if(!s?.z||!Array.isArray(s.tracks)||!Array.isArray(s.hands))throw Error('Invalid save');
  const engine=new Tracker(s.z,send);Object.assign(engine,s);engine.send=send||(()=>{});
  for(const t of engine.tracks){t.visible=false;t.seen=0;t.misses=1}
  engine.emptyAt=null;engine.emptyFrames=0;engine.tick=0;return engine;
 }
 find(id){return this.tracks.find(t=>t.id===+id)}
 create(d,now,reason='',link=null){
  const t={id:this.nextId++,g:owner(d.b,this.z,this.split),b:d.b.slice(),r:d.r,p:d.p,seen:now,
   hits:0,misses:0,locked:false,manual:false,visible:true,void:false,review:reason,link,
   memory:{bank:[],recent:[],best:null},votes:[],conflict:0,unplaced:false};
  this.tracks.push(t);return t;
 }
 observe(t,d,now){
  t.seen=now;t.visible=true;t.misses=0;t.hits++;
  const delta=dist(t.b,d.b);
  if(delta>.075||!t.locked){
   const k=!t.locked||delta>.48?1:.35;
   t.b=t.b.map((v,i)=>i>=2&&t.locked&&Math.abs(v-d.b[i])<v*.22?v:v+k*(d.b[i]-v));
  }
  if(t.void)return;
  t.raw=d.r;t.rawP=d.p;t.secondary=d.secondary||null;
  if(!t.locked||d.r===t.r)remember(t,d);
  if(t.locked){
   if(!t.manual){
    t.conflict=d.r!==t.r&&d.p>.88?t.conflict+1:0;
    if(t.conflict>=3)t.review='Rank changed. Check the saved view.';
   }
   return;
  }
  t.r=d.r;t.p=d.p;
  t.votes.push({r:d.r,p:d.p,conflict:!!d.conflict});
  if(t.votes.length>6)t.votes.shift();
  const v=vote(t.votes);
  if(v&&!t.review){
   t.r=v.r;t.p=v.p;t.locked=true;
   t.g=owner(t.b,this.z,this.split);
   if(t.g==='?')t.review='Both paths touch this card.';
   this.log('lock',{card:cardView(t),counts:this.stats()});
  }
 }
 frame(incoming,now=Date.now()){
  if(!Array.isArray(incoming)||now<this.tick)return;
  this.tick=now;
  const ds=clean(incoming,this.z);
  if(this.gate){
   this.clear=ds.length?0:this.clear+1;
   if(this.clear>=3)this.arm();
   return;
  }
  const ts=this.tracks.slice();
  const used=new Set(),taken=new Set();
  // Associate confident detections before weaker ones so a faint neighbour cannot steal an ID.
  for(const group of [ds.filter(d=>d.p>=.55),ds.filter(d=>d.p<.55)]){
   const avail=ts.filter(t=>!used.has(t));
   const costs=group.map(d=>avail.map(t=>matchCost(t,d,now,this.z,this.split)).concat(group.map(()=>.94)));
   const links=assign(costs);
   for(let i=0;i<group.length;i++){
    const t=avail[links[i]],d=group[i];if(!t||costs[i][links[i]]>=.94)continue;
    const nearTie=avail.some((a,j)=>a!==t&&a.locked&&a.g!==t.g&&costs[i][j]<.94&&Math.abs(costs[i][j]-costs[i][links[i]])<.055);
    if(nearTie&&!t.manual)t.review='Close match between hands. Check ownership.';
    used.add(t);taken.add(d);this.observe(t,d,now);
   }
  }
  for(const t of ts)if(!used.has(t)){
   t.misses++;t.visible=false;
   if(t.misses===1&&!t.locked)t.votes=[];
  }
  for(const d of ds)if(!taken.has(d)){
   if(this.tracks.some(t=>t.visible&&!t.unplaced&&(iou(t.b,d.b)>.57||dist(t.b,d.b)<.23)))continue;
   const g=owner(d.b,this.z,this.split);
   const possible=ts.filter(t=>t.locked&&!t.visible&&!t.void&&
    (t.g===g||this.split&&['A','B'].includes(g)&&['A','B'].includes(t.g))&&
    (t.r===d.r||t.raw===d.r||(!t.unplaced&&dist(t.b,d.b)<.81)));
   possible.sort((a,b)=>dist(a.b,d.b)-dist(b.b,d.b));
   const prev=possible[0];
   const t=this.create(d,now,prev?'Possible return of #'+prev.id+'. Confirm or link.':'',prev?.id??null);
   this.observe(t,d,now);
  }
  this.tracks=this.tracks.filter(t=>t.void?t.misses<8:t.locked||t.misses<5);
  if(!ds.length&&this.cards.some(t=>!t.unplaced)){
   if(this.emptyAt===null)this.emptyAt=now;
   this.emptyFrames++;
   if(this.z.auto&&this.emptyFrames>=10&&now-this.emptyAt>=2200&&
      this.cards.some(t=>t.g==='D')&&this.cards.filter(t=>t.g==='A'||t.g==='B').length>=2&&
      !this.cards.some(t=>t.review))this.done(false,'auto');
  }else{this.emptyAt=null;this.emptyFrames=0}
 }
 edit(id,r,g){
  const t=this.find(id);if(!t||t.void||!ranks.includes(r)||!Object.hasOwn(names,g))return false;
  const before=cardView(t);Object.assign(t,{r,g,p:1,locked:true,manual:true,review:'',link:null,conflict:0});
  if(g==='B')this.split=true;
  this.log('edit',{before,card:cardView(t),counts:this.stats()});return true;
 }
 add(r,g,b=null){
  if(!ranks.includes(r)||!Object.hasOwn(names,g))return;
  if(this.gate)this.arm();
  const t=this.create({r,p:1,b:b||[0,0,0,0]},Date.now());
  t.unplaced=!b;t.visible=!!b;this.edit(t.id,r,g);return t;
 }
 discard(id){
  const t=this.find(id);if(!t||t.void)return;
  t.void=true;if(this.up===t.id)this.up=null;
  this.log('discard',{card:cardView(t),counts:this.stats()});
 }
 linkTo(id,previous){
  const t=this.find(id),p=this.find(previous);
  if(!t||!p||!p.locked||t===p||t.void||p.void||p.visible||!t.visible)return false;
  Object.assign(p,{b:t.b.slice(),seen:t.seen,visible:true,misses:0,unplaced:false});
  for(const s of t.memory.recent)if(s.r===p.r)remember(p,s);
  this.tracks=this.tracks.filter(a=>a!==t);
  if(this.up===t.id)this.up=p.id;
  this.log('link',{from:t.id,to:p.id,counts:this.stats()});return true;
 }
 rezone(){
  for(const t of this.cards)if(!t.manual&&!t.unplaced&&!t.splitRoot){
   t.g=owner(t.b,this.z,this.split);
   if(t.g==='?')t.review='Both paths touch this card.';
   else if(t.review==='Both paths touch this card.')t.review='';
  }
  this.log('calibrate',{zones:this.z,cards:this.cards.map(cardView)});
 }
 confirmSplit(){
  const a=this.cards.filter(t=>t.g==='A').sort((a,b)=>a.b[0]-b.b[0]||a.id-b.id);
  if(this.split||a.length!==2||value(a[0].r)!==value(a[1].r))return false;
  this.split=true;this.aces=a[0].r==='A';a[1].g='B';
  a[0].splitRoot=a[1].splitRoot=true;
  this.log('split',{a:a[0].id,b:a[1].id});return true;
 }
 rescan(){
  this.tracks=this.tracks.filter(t=>t.locked||t.void);
  this.emptyAt=null;this.emptyFrames=0;this.log('rescan',{kept:this.cards.map(t=>t.id)});
 }
 arm(){this.gate=false;this.clear=0;this.log('armed')}
 done(wait=true,reason='button'){
  if(!this.cards.length)return false;
  const h={shoe:this.shoe,round:this.round,ended:new Date().toISOString(),reason,split:this.split,
   dealerUp:this.dealer()?.id||null,cards:this.cards.map(cardView),delta:this.cards.reduce((a,t)=>a+hilo(t.r),0),
   counts:this.stats(),unresolved:this.pending.map(cardView),review:this.cards.filter(t=>t.review).map(t=>t.id)};
  this.log('hand_done',{hand:h});this.hands.push(h);this.reset(wait);return true;
 }
 newShoe(decks=this.z.decks,wait=true){
  if(this.cards.length)this.done(false,'shoe');
  if(this.hands.length){
   const closed={shoe:this.shoe,decks:this.z.decks,counts:this.stats(),hands:this.hands};
   this.past.push(closed);this.log('shoe_done',{counts:closed.counts});
  }
  this.shoe++;this.hands=[];this.z.decks=clip(Math.round(+decks||8),1,12);
  this.reset(wait);this.log('new_shoe',{decks:this.z.decks});
 }
 dealer(){
  const ds=this.cards.filter(t=>t.g==='D');
  return ds.find(t=>t.id===this.up)||ds[0];
 }
 advice(g='A'){
  if(this.gate)return 'Wait';
  if(this.tracks.some(t=>!t.void&&(t.g===g||t.g==='D'||t.g==='?')&&(!t.locked||t.review)))return 'Check';
  const rr=this.cards.filter(t=>t.g===g).map(t=>t.r);
  const dealers=this.cards.filter(t=>t.g==='D');
  if(dealers.length>1)return 'Dealer turn';
  return strategy(rr,this.dealer()?.r,this.z,this.split,this.aces);
 }
}
return {Tracker,checkReplay,readField,compact,appearance,defaults,hand,hilo,value,strategy,ranks,names,owner,touches,inside,ctr,dist,iou,assign,vote,clean,clip};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Ace;
