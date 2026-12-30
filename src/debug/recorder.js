// Temporary, opt-in camera diagnostics. The normal save only carries the
// session key, counters and compact turn outcomes. Images live in IndexedDB.
let database,lastEpoch,requestNumber;
const pending=new Set(),memory=new Map();
const squares=tiles=>Object.fromEntries(Object.entries(tiles).map(([p,t])=>[pos(+p),t]));
const pad=n=>String(n).padStart(3,'0');

function openStore(){
 return database??=new Promise((resolve,reject)=>{
  const req=indexedDB.open('scrabblemate-camera-debug',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('scans');
  req.onerror=req.onblocked=()=>reject(Error('Storage unavailable'));
  req.onsuccess=()=>{
   req.result.onversionchange=()=>{req.result.close();database=null};
   resolve(req.result);
  };
 });
}
async function store(mode,action){
 const db=await openStore();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('scans',mode),req=action(tx.objectStore('scans'));
  tx.oncomplete=()=>resolve(req.result);
  tx.onabort=()=>reject(tx.error);
 });
}
async function discard(d){
 if(!d)return;
 memory.clear();
 // Wait for earlier writes before deleting this game, including the last turn.
 await Promise.all([...pending]);
 if(d.scans&&(!d.memoryOnly||d.persisted))
  await store('readwrite',table=>table.delete(IDBKeyRange.bound([d.id,0],[d.id,Infinity])));
}
function indicator(){
 const button=$('historyBtn'),active=s.debug?.enabled&&!s.final&&s.cfg.mode==='camera';
 button.toggleAttribute('data-debug',!!active);
 const title=L('Historik','History')+(active?L(' · Kameralog aktiv',' · Camera debug on'):'');
 button.title=title;button.setAttribute('aria-label',title);
}
function warn(d){
 if(s.debug!==d||d.warning)return;
 d.warning=true;
 notice(L('Kameraloggen er begrænset. Se Historik.','Camera logging is limited. Check History.'));
}

// Copy the same pixels the worker is about to take ownership of. Encoding
// finishes asynchronously and cannot hold up the review or scoring clock.
function jpeg(frame){
 return new Promise(resolve=>{
  try{
   const image=canvas(frame.width,frame.height);
   image.getContext('2d').putImageData(frame,0,0);
   image.toBlob(blob=>resolve(blob),'image/jpeg',.94);
  }catch{resolve(null)}
 });
}
function reading({view,selected,guesses,ambiguous},before){
 const {raw,marked,start,dir,error}=proposedMove(view,before,guesses);
 return {rotation:selected,ambiguous,word:raw,start:raw?pos(start):undefined,
  direction:raw?(dir===1?'across':'down'):undefined,error,
  cells:squares(view.cells),uncertain:view.uncertain.map(pos),blanks:view.blanks.map(pos),
  verified:(view.verified||[]).map(pos),
  suppressed:view.suppressed?{square:pos(view.suppressed.p),letter:view.suppressed.letter}:undefined,
  guesses:squares(guesses),inferred:view.inferred===undefined?undefined:pos(view.inferred),
  blankOffsets:marked};
}
function describe(result,before){
 if(!result)return {reason:'interrupted'};
 const {ready,detected,reason,consensus,compared,samples,tracked,parallel,path,confidence,
  boardToImage,gridMs,ocrMs,selected,views}=result;
 const info={ready,detected,reason,consensus,compared,samples,tracked,parallel,path,confidence,boardToImage,gridMs,ocrMs};
 if(views){
  const view=views[selected],move=proposedMove(view,before,result.guesses);
  info.reading=reading({...result,view},before);
  if(move.raw){
   const scored=score(before,move.start,move.dir,move.raw,move.marked);
   info.proposal={word:move.raw,added:squares(scored.added),words:scored.words,points:scored.points,error:scored.error};
  }
 }
 return info;
}
async function persist(d,meta,images){
 const frames=await Promise.all(images);
 if(s.debug!==d)return;
 const record={meta,frames},key=[d.id,meta.attempt];
 const size=frames.reduce((n,blob)=>n+(blob?.size||0),0);
 // A browser with blocked storage can still produce a ZIP in the open tab.
 try{
  if(d.memoryOnly)throw Error('No persistent game save');
  await store('readwrite',table=>table.put(record,key));
  d.persisted=true;
 }catch{
  if(s.debug!==d)return;
  d.memoryOnly=true;
  if((d.memoryBytes||0)+size>128*1024*1024)throw Error('Memory limit');
  memory.set(meta.attempt,record);
  d.memoryBytes=(d.memoryBytes||0)+size;
  warn(d);
 }
 if(s.debug!==d)return;
 if(frames.includes(null))warn(d);
 d.frames+=frames.filter(Boolean).length;d.bytes+=size;save();
 updatePanel();
}
function capture(media,frame,companions,lock){
 const d=s.debug;
 if(!d?.enabled||!cameraEnabled())return;
 // Without a saved game key, disk records would be impossible to retrieve.
 if(!d.scans){
  try{d.memoryOnly=JSON.parse(localStorage.getItem(KEY))?.debug?.id!==d.id}
  catch{d.memoryOnly=true}
 }
 const before=board,attempt=++d.scans;
 if(camEpoch!==lastEpoch){requestNumber=attempt;lastEpoch=camEpoch}
 d.pending??=attempt;
 const meta={attempt,request:requestNumber,group:d.pending,turn:s.turns.length+1,seat:turn()+1,
  at:new Date().toISOString(),language:locale,tiles:s.cfg.count,readerVersion,
  source:media!==video?'photo':phone()?'phone':'desktop',
  width:frame.width,height:frame.height,lock,boardBefore:squares(before)};
 if(media===video){
  if(meter){
   const {key,start,current,disabled,last}=meter;
   meta.exposure={key,start,current,disabled:!!disabled,last};
  }else meta.exposure={key:null};
 }
 const images=[...companions,frame].map(jpeg);
 return result=>{
  const task=(async()=>{
   meta.result=describe(result,before);
   meta.frames=images.map((_,i)=>{
    const trace=result?.trace?.[i];
    if(!trace)return {status:meta.result.reason||'unread'};
    return trace.view?{status:trace.status,reading:reading(trace,before)}:trace;
   });
   await persist(d,meta,images);
  })().catch(()=>{
   if(s.debug!==d)return;
   d.enabled=false;warn(d);save();indicator();updatePanel();
  });
  pending.add(task);
  task.finally(()=>pending.delete(task));
 };
}

// Multiple retries can belong to one physical play. Never associate an
// earlier scan with a replacement play merely because its turn number matches.
function recordTurn(t,review){
 const d=s.debug;
 if(!d?.pending)return;
 if(d.enabled){
  const fromScan=t.input&&!t.input.manual&&review?.result;
  d.outcomes.push({group:d.pending,turn:s.turns.length+1,
   method:!t.input?'pass':t.input.manual?'points':fromScan?'camera':'manual',
   attempt:fromScan?d.scans:undefined,rotation:fromScan?review.rotation:undefined,
   omitted:fromScan?[...review.omitted].map(pos):undefined,
   words:t.words,added:squares(t.added),points:t.points});
 }
 delete d.pending;
}
function undoTurn(){
 const d=s.debug;
 if(!d)return;
 delete d.pending;
 for(const entry of d.outcomes)if(entry.turn===s.turns.length+1)entry.undone=true;
}

async function exportLog(d,progress){
 await Promise.all([...pending]);
 const zip=makeArchive(),scans=[],missingAttempts=[],summary=[];
 const outcomes=d.outcomes.map(entry=>({...entry,status:entry.undone?'undone':
  s.turns[entry.turn-1]?.challenge?.won?'reversed':'confirmed'}));
 const count=d.scans;
 for(let i=1;i<=count;i++){
  progress(i,count);
  const record=memory.get(i)||(d.persisted&&await store('readonly',table=>table.get([d.id,i])));
  if(!record){missingAttempts.push(i);continue}
  const {meta,frames}=record;
  const folder='turn-'+pad(meta.turn)+'/scan-'+pad(i);
  for(const [k,blob] of frames.entries()){
   if(!blob)continue;
   const file=folder+'-frame-'+(k+1)+(blob.type==='image/png'?'.png':'.jpg');
   await zip.add(file,blob);
   meta.frames[k].file=file;
  }
  scans.push(meta);
  const chosen=outcomes.find(o=>o.group===meta.group);
  const read=meta.result.reading?.word||meta.result.reason||meta.result.consensus||'unresolved';
  const outcome=chosen?(chosen.words.join(' + ')||chosen.method)+' ('+chosen.points+' pt, '+chosen.status+')':'unconfirmed';
  summary.push('Turn '+meta.turn+' / scan '+i+'    Read '+read+'    Final '+outcome);
 }
 if(!scans.length)throw Error('No scans available');
 const exported=new Date().toISOString();
 await zip.add('moves.txt',summary.join('\n')+'\n');
 await zip.add('manifest.json',JSON.stringify({format:'ScrabbleMate camera log v1',exported,
  notes:'Frames are in capture order. A request includes automatic retries. A group links scans to a turn outcome. A zero tile value means a blank.',
  missingAttempts,scans,outcomes},null,2));
 return {blob:zip.finish(),missing:missingAttempts.length,
  filename:'ScrabbleMate-'+exported.slice(0,19).replaceAll(':','-')+'.zip'};
}

function updatePanel(){
 const panel=$('debugLog'),d=s.debug;
 if(!panel||!d)return;
 const T=panel.lang==='da'?(a,b)=>a:(a,b)=>b;
 const size=(d.bytes/1048576).toFixed(1).replace('.',T(',','.'));
 const scans=d.scans+(d.scans===1?T(' aflæsning',' scan'):T(' aflæsninger',' scans'));
 const frames=d.frames+(d.frames===1?T(' billede',' frame'):T(' billeder',' frames'));
 $('debugSize').textContent=[scans,frames,size+' MB'].join(' · ');
 if(d.warning)$('debugMessage').textContent=T('Nogle billeder mangler eller findes kun i denne fane. Hent loggen inden du lukker fanen.','Some frames may be missing or only available in this tab. Download before closing it.');
}
function panel(T=L,fresh=false){
 const d=s.debug;
 if(!d?.scans)return;
 const section=document.createElement('section');
 section.id='debugLog';section.lang=T('da','en');
 section.innerHTML=`
  <div class="debugTitle">${icon('camera')}<strong>${T('Kameralog','Camera log')}</strong></div>
  <div class="note" id="debugSize"></div>
  <div class="debugActions">
   <button type="button" class="quiet" id="debugDownload">${T('Hent ZIP','Download ZIP')}</button>
   ${fresh?'':'<button type="button" id="debugDelete">'+T('Slet log','Delete log')+'</button>'}
  </div>
  <div class="note" id="debugMessage" role="status"></div>
  ${fresh?'<div class="note">'+T('Loggen slettes, når du starter et nyt spil.','Starting a new game clears this log.')+'</div>':''}`;
 if(fresh)$('setupSubmit').before(section);
 else if(modal.classList.contains('finish'))content.querySelector('.actions').before(section);
 else $('events').before(section);
 updatePanel();
 const get=$('debugDownload'),remove=$('debugDelete'),message=$('debugMessage');
 const restart=fresh?$('setupSubmit'):$('new');
 get.onclick=async()=>{
  get.disabled=true;
  if(remove)remove.disabled=true;
  if(restart)restart.disabled=true;
  const label=get.textContent;
  try{
   const {blob,filename,missing}=await exportLog(d,(i,n)=>get.textContent=T('Pakker ','Preparing ')+i+' / '+n);
   if(s.debug!==d)return;
   const a=document.createElement('a');
   a.download=filename;a.href=URL.createObjectURL(blob);
   document.body.append(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(a.href),60000);
   if(missing)message.textContent=T('Manglende aflæsninger i ZIP-filen · ','Scans missing from ZIP · ')+missing;
  }catch{
   message.textContent=T('Loggen kunne ikke hentes. Prøv igen i denne fane.','Could not download the log. Try again in this tab.');
  }finally{
   get.textContent=label;get.disabled=false;
   if(remove)remove.disabled=false;
   if(restart)restart.disabled=false;
  }
 };
 if(remove)remove.onclick=()=>{
  confirmBox(T('Slet kameralog?','Delete camera log?'),
   T('Alle gemte billeder og aflæsninger slettes, og logning slås fra. Stillingen bevares.',
     'This clears the saved frames and readings and turns off logging. Your scores stay the same.'),
   T('Slet log','Delete log'),async()=>{
    d.enabled=false;save();indicator();
    try{
     await discard(d);
     if(s.debug===d){delete s.debug;save();notice(T('Kameralog slettet.','Camera log deleted.'))}
    }catch{notice(T('Loggen kunne ikke slettes. Prøv igen.','Could not delete the log. Try again.'))}
   });
 };
}
function settings(fresh){
 const previous=s.debug;
 let checked=!fresh&&!!previous?.enabled;
 function mount(T){
  $('cameraChoice').insertAdjacentHTML('afterend',`
   <div id="debugChoice" hidden>
    <label class="check"><input type="checkbox" id="debugCheck" aria-describedby="debugHelp" ${checked?'checked':''}>
     ${T('Debug-tilstand · Gem aflæsninger','Debug mode · Save camera scans')}</label>
    <p class="note" id="debugHelp">${T('Hele billeder og aflæsninger gemmes på enheden. Hent ZIP-filen i Historik eller Slutstilling.',
      'Full frames and readings stay on this device. Download a ZIP from History or Final scores.')}</p>
   </div>`);
  $('debugCheck').onchange=e=>checked=e.target.checked;
  if(fresh)panel(T,true);
 }
 function apply(mode){
  if(fresh){
   lastEpoch=undefined;
   discard(previous).catch(()=>notice(L('Den gamle kameralog kunne ikke slettes.','Unable to clear the previous camera log.')));
  }
  const enabled=checked&&mode==='camera';
  if(enabled&&!s.debug)s.debug={id:Date.now()+'-'+Math.random(),scans:0,frames:0,bytes:0,outcomes:[]};
  if(s.debug){
   s.debug.enabled=enabled;
   if(!enabled)delete s.debug.pending;
  }
 }
 return {mount,mode:camera=>$('debugChoice').hidden=!camera,apply};
}
return {settings,indicator,panel,capture,recordTurn,undoTurn};
