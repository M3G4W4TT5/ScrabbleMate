let stream=null,camEpoch=0;
const video=$('liveBoard'),cameraDialog=$('cameraDialog');
const cameraEnabled=()=>s.cfg.mode==='camera'&&!s.final;
let reader=null,readerURL=null,jobNumber=0,monitorTimer=0,phase='off',runningBefore=false;
let lastFrameTime=-1,stalledSince=0;
const liveStream=()=>stream?.active&&stream.getVideoTracks().some(t=>t.readyState==='live');
const jobs=new Map();
let previousCorners=null,review=null,boardLock=null,phonePreview;
// Only a committed move advances the reference. It lives for the
// current desktop camera session and never enters a saved game.
let lastBoard=null;
function rememberBoard(added){
 if(!Object.keys(added).length)return;
 const texture=review?.result?.texture;
 lastBoard=texture?{...texture,rotation:review.rotation,positions:Object.keys({...board,...added})}:null;
}
function matchingBoard(previous){
 if(!lastBoard||!previous)return;
 if(lastBoard.positions.length!==Object.keys(previous).length||
    lastBoard.positions.some(p=>!previous[p])){lastBoard=null;return}
 return lastBoard;
}
const reviewing=()=>phase==='reading'||phase==='review';
const cameraLayout=()=>s.cfg.mode==='camera'&&(phone()||!s.cfg.cameraOff||reviewing());
// A symmetric board can be returned with any starting corner. Compare
// cyclically so an arbitrary quarter turn doesn't restart the stability test.
function observeBoard(sample){
 if(!sample.ready){previousCorners=null;return false}
 const prior=previousCorners,now=sample.corners.map(c=>c.xy);
 previousCorners=now;
 if(!prior)return false;
 return prior.some((_,k)=>now.every(([x,y],i)=>{
  const [u,v]=prior[(i+k)%4],[a,b]=now[(i+1)%4];
  // Allow for small handheld shifts. The phone freezes the exact accepted frame.
  return Math.hypot(x-u,y-v)<Math.max(4,Math.hypot(x-a,y-b)*(phone() ? .04 : .025));
 }));
}
function releaseReader(){
 reader?.terminate();reader=null;
 if(readerURL)URL.revokeObjectURL(readerURL);
 readerURL=null;
 for(const job of jobs.values())job.reject();
 jobs.clear();
}
function captureFrame(media,surface){
 const w=media.videoWidth||media.naturalWidth,h=media.videoHeight||media.naturalHeight;
 if(!w||!h)throw Error('frame');
 const scale=Math.min(1,2200/Math.max(w,h)),width=Math.round(w*scale),height=Math.round(h*scale);
 const image=surface||canvas(width,height);
 if(image.width!==width)image.width=width;
 if(image.height!==height)image.height=height;
 const context=image.getContext('2d',{willReadFrequently:true});
 context.drawImage(media,0,0,image.width,image.height);
 return context.getImageData(0,0,image.width,image.height);
}
function processFrame(media,previous,companions=[],surface,photo){
 const frame=photo?.frame??captureFrame(media,surface);
 if(!reader){
  // Keep the blob alive for the optional second worker during a burst.
  readerURL=URL.createObjectURL(new Blob([$('readerSource').textContent],{type:'text/javascript'}));
  try{reader=new Worker(readerURL)}catch(err){releaseReader();throw err}
  reader.onmessage=({data:{id,result,error}})=>{
   const job=jobs.get(id);
   if(!job)return;
   jobs.delete(id);if(error)job.reject();else job.resolve(result);
  };
  const worker=reader;
  worker.onerror=worker.onmessageerror=()=>{if(reader===worker)releaseReader()};
 }
 const id=++jobNumber,lock=photo?.calibration??(media===video&&!phone()&&(previous||review?.recovering)?boardLock:null);
 const allowCrop=media!==video||!!(phone()&&previous);
 // Only move scans have a previous board. Never record the framing monitor.
 const record=previous&&cameraDebug?.capture(media,frame,companions,lock);
 // Transfer the actual buffers. Structured cloning ImageData itself can
 // copy its pixels even when its backing buffer is in the transfer list.
 const packet=({width,height,data})=>({width,height,data});
 const task=new Promise((resolve,reject)=>{
  jobs.set(id,{resolve,reject});
  const usedBlanks=previous?Object.values(board).filter(t=>t.v===0).length:0;
  const reference=companions.length?matchingBoard(previous):undefined;
  reader.postMessage({id,frame:packet(frame),previous,lock,reference,companions:companions.map(packet),usedBlanks,english:english(),allowCrop,trace:record?[]:undefined},
   [frame,...companions].map(f=>f.data.buffer));
 });
 if(record)task.then(record,()=>record());
 return task;
}
async function readBurst(previous,token){
 // Span several actual camera frames without depending on the refresh rate.
 // Keep the last frame as the reference so an early hand can drop out.
 const frameNumber=()=>video.getVideoPlaybackQuality?.().totalVideoFrames||video.currentTime;
 const surface=canvas(1,1);
 let retriedSplit=false;
 for(let attempt=0;attempt<3;attempt++){
  const companions=[];
  let last=-1;
  for(let i=0;i<5;i++){
   const start=performance.now();
   if(token!==camEpoch||!liveStream()||video.paused)throw Error('stale camera');
   if(video.readyState>=2&&frameNumber()!==last){
    if(companions.length===2)break;
    last=frameNumber();
    companions.push(captureFrame(video,surface));
   }
   // Keep the 90 ms separation, counting camera readback toward it.
   await new Promise(resolve=>setTimeout(resolve,Math.max(0,90-(performance.now()-start))));
  }
  if(token!==camEpoch||!liveStream()||video.paused||video.readyState<2)throw Error('stale camera');
  if(last===frameNumber())companions.pop();
  if(!companions.length)continue;
  const result=await processFrame(video,previous,companions,surface);
  if(token!==camEpoch||attempt===2)return result;
  if(result.reason==='disagreement'&&!retriedSplit){retriedSplit=true;continue}
  if(result.reason!=='motion')return result;
 }
 throw Error('stale camera');
}
// Framing, a scan, and the ensuing review share a single clock pause.
function holdCameraClock(){
 if(s.end){runningBefore=true;pause()}
}
function releaseCameraClock(resume){
 if(runningBefore&&resume&&s.left&&!s.final){
  s.end=Date.now()+s.left;save();tick();
 }
 runningBefore=false;
}
function closeCamera(){
 if(cameraDialog.open)cameraDialog.close();
 clearTimeout(monitorTimer);previousCorners=null;
 phase=stream?'playing':'off';
 releaseCameraClock(true);
}
function releaseStream(){
 stopMeter();
 boardLock=null;lastBoard=null;phonePreview=null;
 const old=stream;stream=null;
 old?.getTracks().forEach(t=>t.stop());
 video.srcObject=null;
}
function stopCam(){
 const pending=reviewing();
 stopRecovery();
 camEpoch++;releaseReader();releaseStream();
 review=null;closeCamera();hideTurnNotice();
 if(pending)resetDraft();
}
function disableCamera(){
 stopCam();s.cfg.cameraOff=true;save();refresh();word.focus();
}
function dismissCamera(){
 if(phone())return stopCam();
 if(['starting','setup','error'].includes(phase))return disableCamera();
 camEpoch++;closeCamera();
 if(!stream)releaseReader();
}
$('cameraClose').onclick=dismissCamera;
cameraDialog.oncancel=e=>{e.preventDefault();dismissCamera()};
function frameStatus(message,kind=''){
 const status=$(review?.recovering?'reframeStatus':'frameStatus');
 if(status.textContent!==message)status.textContent=message;
 status.dataset.kind=kind;
}
function showView(title,status,advice){
 holdCameraClock();
 const finder=phone()&&phase==='capture'&&!!stream;
 cameraDialog.classList.toggle('viewfinder',finder);
 $('cameraOutline').setAttribute('preserveAspectRatio',finder?'xMidYMid meet':'none');
 $('cameraTitle').textContent=title;
 if(!cameraDialog.open)cameraDialog.showModal();
 cameraDialog.scrollTop=0;
 const active=!!stream,checking=phase==='setup'||phase==='starting';
 $('cameraPlaceholder').hidden=active;
 video.hidden=!active;
 $('cameraOutline').style.display='none';
 $('cameraOutline').classList.toggle('found',false);
 $('camRetry').hidden=active||checking;
 $('camRetry').textContent=phase==='error'?L('Prøv igen','Try again'):L('Start kamera','Start camera');
 $('camNow').hidden=!active||checking;
 $('camHand').textContent=active?L('Sluk kamera','Turn off camera'):L('Skriv selv','Enter a word');
 $('pickImage').hidden=checking;
 $('nativeShot').hidden=!phone()||checking;
 $('nativeShot').innerHTML=finder?L('Kameraapp','Camera app')+icon('external'):L('Brug telefonens kamera','Use phone camera');
 $('pickImage').innerHTML=finder?icon('photo')+L('Fotos','Photos'):L('Vælg foto','Choose photo');
 if(phone()){
  $('camHand').innerHTML=finder?icon('edit')+L('Skriv selv','Enter word'):L('Skriv selv','Enter a word');
  $('camNow').innerHTML=icon('camera')+'<span>'+L('Tag foto','Take photo')+'</span>';
 }else $('camNow').textContent=L('Aflæs nu','Scan now');
 $('cameraAdvice').textContent=advice;
 frameStatus(status,phase==='error'?'warn':'');
}
function cameraFailure(message){
 stopCam();
 phase='error';
 showView(L('Kameraet er ikke klar','Camera unavailable'),message,L('Giv adgang til kameraet i browseren, vælg et foto, eller skriv ordet selv.','Allow camera access, choose a photo or enter the word manually.'));
}
function guide(){
 if(phone()){
  phase='capture';previousCorners=null;
  return showView(L('Scan brættet','Scan the board'),L('Autoscan','Auto scan'),
   L('Automatisk foto, når brættet er i ro','Auto-capture when steady'));
 }
 phase='setup';previousCorners=null;
 showView(L('Placér brættet','Position the board'),
  L('Leder efter hele brættet …','Looking for the board…'),
  L('Flyt kameraet eller brættet, så alle fire hjørner af spillefeltet er med. Hold billedet stille. Vi fortsætter automatisk.','Fit all four corners of the playing area in the picture. Hold still to continue automatically.')+
  (runningBefore||s.end?L(' Uret er sat på pause.',' The timer is paused.'):''));
}
async function startCamera(){
 if(!cameraEnabled())return;
 stopCam();
 if(s.cfg.cameraOff)resetDraft();
 s.cfg.cameraOff=false;save();refresh();
 const token=camEpoch;
 phase='starting';
 showView(L('Placér brættet','Position the board'),L('Starter kameraet …','Starting camera…'),L('Tillad kameraet i browseren. Billedet bliver på denne enhed.','Allow camera access. The image stays on this device.'));
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('unavailable');
  const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false});
  if(token!==camEpoch||!cameraEnabled()){next.getTracks().forEach(t=>t.stop());return}
  stream=next;video.srcObject=next;video.hidden=false;
  meter=exposureControl(next.getVideoTracks?.()[0]);
  watchLight();
  await video.play();
  if(token!==camEpoch)return;
  lastFrameTime=-1;stalledSince=0;
  guide();scheduleMonitor(0);
 }catch(e){
  if(token===camEpoch)cameraFailure(e?.name==='NotAllowedError'?L('Kameraadgang blev afvist.','Camera permission denied.'):L('Kameraet kunne ikke startes.','The camera could not start.'));
 }
}
function resumeCamera(){
 if(!phone()&&cameraEnabled()&&!s.cfg.cameraOff&&!stream&&phase==='off')startCamera();
}
window.addEventListener('pagehide',stopCam);
window.addEventListener('pageshow',e=>{if(e.persisted)resumeCamera()});
// Reuse the live picture and its detected outline only while a failed
// scan is being realigned. The clock stays held until the move is settled.
function recoverBoard(result){
 boardLock=result.reason==='motion'?result.calibration:null;
 beginReview(false);
 review.retry=review.recovering=true;
 previousCorners=null;lastFrameTime=-1;stalledSince=0;
 $('reframeView').append($('cameraView'));
 $('reframe').hidden=false;
 $('board').inert=true;
 video.play().catch(()=>{});
 showGuideResult(result);update();scheduleMonitor();
}
function stopRecovery(){
 if(!review?.recovering)return;
 clearTimeout(monitorTimer);camEpoch++;previousCorners=null;
 $('framing').append($('cameraView'));
 $('reframe').hidden=true;$('board').inert=false;
 review.recovering=false;
 if(stream)video.play().catch(()=>{});
}
const framingOpen=()=>cameraDialog.open||review?.recovering;
function scheduleMonitor(delay=320){
 clearTimeout(monitorTimer);
 if(stream&&framingOpen())
  monitorTimer=setTimeout(monitorBoard,delay);
}
function showGuideResult(result){
 const outline=$('cameraOutline');
 if(review?.recovering){
  review.message=result.ready?L('Brættet er fundet.','Board found.'):
   result.reason==='motion'?L('Aflæser …','Reading…'):L('Brættet er ude af syne.','Board out of view.');
  $('proposal').textContent=review.message;
 }
 outline.style.display=result.detected?'block':'none';
 if(result.detected){
  outline.setAttribute('viewBox','0 0 '+video.videoWidth+' '+video.videoHeight);
  const scale=Math.max(1,Math.max(video.videoWidth,video.videoHeight)/2200);
  $('detectedOutline').setAttribute('points',result.corners.map(c=>c.xy.map(x=>x*scale).join(',')).join(' '));
  if(phone()){
   // Project the thirds onto the detected surface, including perspective.
   const grid=result.intersections,point=(r,c)=>grid[r][c].map(x=>x*scale).join(',');
   $('detectedGuides').setAttribute('d',grid?[5,10].map(i=>
    'M'+point(0,i)+'L'+point(15,i)+'M'+point(i,0)+'L'+point(i,15)).join(''):'');
  }
 }
 outline.classList.toggle('found',!!result.ready);
 if(result.ready&&phone())frameStatus(L('Hold stille …','Hold still…'),'ok');
 else if(result.ready)frameStatus(L('Brættet er i billedet. Hold det stille …','Board in view. Hold still…'),'ok');
 else if(phone())frameStatus(L('Autoscan','Auto scan'));
 else if(result.reason==='cropped')frameStatus(L('Flyt kameraet lidt længere væk.','Move the camera back a little.'),'warn');
 else frameStatus(L('Leder efter hele brættet …','Looking for the board…'));
}
async function monitorBoard(){
 const token=camEpoch,started=phase;
 if(!stream||!cameraEnabled()||!framingOpen())return;
 if(document.hidden||modal.open||counting){previousCorners=null;scheduleMonitor();return}
 if(!liveStream())
  return cameraFailure(L('Forbindelsen til kameraet blev afbrudt.','Camera disconnected.'));
 if(video.readyState<2||video.currentTime===lastFrameTime||video.paused){
  stalledSince||=Date.now();
  if(Date.now()-stalledSince>4500)return cameraFailure(L('Kamerabilledet er gået i stå.','Camera image frozen.'));
  if(video.paused)video.play().catch(()=>{});
  return scheduleMonitor(400);
 }
 stalledSince=0;lastFrameTime=video.currentTime;
 try{
  const surface=started==='capture'?(phonePreview??=canvas(1,1)):undefined;
  const result=await processFrame(video,undefined,[],surface);
  if(token!==camEpoch||phase!==started)return;
  if(document.hidden||modal.open||counting){previousCorners=null;scheduleMonitor();return}
  showGuideResult(result);
  if(result.ready)meterBoard(result.calibration);
  if(observeBoard(result)){
   if(surface&&phone()){
    // The phone may have moved during detection. Read the very pixels
    // that passed the second check, never a later frame from the stream.
    const frame=surface.getContext('2d').getImageData(0,0,surface.width,surface.height);
    return readPhoto(video,{frame,calibration:{...result.calibration,sameFrame:true}});
   }
   if(!phone())boardLock=result.calibration;
   if(phase==='setup')return closeCamera();
   if(review?.recovering)return readPhoto(video);
   frameStatus(L('Hele brættet er i billedet.','The whole board is in view.'),'ok');
  }
  scheduleMonitor(started==='capture'?100:320);
 }catch{
  if(token===camEpoch&&phase===started)cameraFailure(L('Brættet kunne ikke kontrolleres i denne browser.','This browser could not check the board.'));
 }
}
function cameraSettings(msg=''){
 if(reviewing()){leaveReview(true);resetDraft()}
 lastFrameTime=-1;stalledSince=0;phase='settings';
 showView(L('Kamera og foto','Camera and photo'),msg||(stream?L('Kontrollerer brættet …','Checking the board…'):L('Kameraet er slukket.','Camera is off.')),
  L('Vis hele spillefeltet. Billederne behandles på enheden.','Show the entire grid. Images are processed on this device.'));
 previousCorners=null;scheduleMonitor();
}
$('camConfig').onclick=()=>cameraSettings();
$('camRetry').onclick=startCamera;
$('camHand').onclick=()=>{
 if(!phone())return disableCamera();
 stopCam();writeMove();
};
function choosePhoto(id){
 if(phone()&&phase==='capture'){
  // Stop auto-capture before opening the picker. The system camera
  // needs exclusive use of the lens, even on browsers that stay visible.
  camEpoch++;clearTimeout(monitorTimer);releaseStream();releaseReader();
  cameraSettings();
 }
 $(id).click();
}
$('pickImage').onclick=()=>choosePhoto('photoFile');
$('nativeShot').onclick=()=>choosePhoto('nativeFile');
$('nativeFile').onchange=$('photoFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 e.target.value='';
 const token=camEpoch,url=URL.createObjectURL(file),img=new Image();
 try{
  img.src=url;await img.decode();
  if(token===camEpoch&&cameraDialog.open&&['settings','error','capture'].includes(phase))readPhoto(img);
 }catch{
  if(token===camEpoch&&cameraDialog.open)frameStatus(L('Fotoet kunne ikke åbnes. Vælg JPEG eller PNG.','Unable to open the photo. Choose JPEG or PNG.'),'warn');
 }finally{URL.revokeObjectURL(url)}
};
$('camNow').onclick=()=>{if(cameraDialog.open&&stream)readPhoto(video)};
$('startCam').onclick=startCamera;
$('scan').onclick=event=>{
 // A double-click on Afslut Tur must not confirm a fast reading.
 if(counting||event?.detail>1||phase==='reading')return;
 if(s.final)return result();
 if(review?.editing&&!word.value.trim())return promptForMove($('scan'),$('proposal'));
 if(review&&!review.retry)return commit(false);
 if(phone())return startCamera();
 return stream?readPhoto(video):cameraSettings();
};

async function readPhoto(media,photo){
 if(counting||phase==='reading'||!cameraEnabled())return;
 hideTurnNotice();
 if(media===video&&(!liveStream()||video.readyState<2||video.paused))
  return cameraFailure(L('Kamerabilledet er ikke tilgængeligt.','Camera image unavailable.'));
 stopRecovery();clearTimeout(monitorTimer);holdCameraClock();
 if(cameraDialog.open)cameraDialog.close();
 const token=++camEpoch;
 phase='reading';review=null;$('editTiles').replaceChildren();resetDraft();
 try{
  const previous=Object.fromEntries(Object.entries(board).map(([p,t])=>[p,t.c]));
  // processFrame copies the pixels before returning its promise. A phone
  // needs no live camera while the worker reads the captured image.
  const desktop=media===video&&!phone();
  const task=desktop?readBurst(previous,token):processFrame(media,previous,[],undefined,photo);
  if(phone())releaseStream();
  const result=await task;
  if(token!==camEpoch||phase!=='reading')return;
  if(result.reason==='disagreement')return retryMove(L('Kameraet aflæste forskellige træk.','The camera read different moves.'));
  // A single photo can show all 225 playable centres even if a border
  // is clipped or obscured. Never propose a move with missing squares.
  if(phone()&&!result.ready&&(!result.views||result.cells?.length!==225||
     result.cells.some(c=>c.flags.includes('centre_outside'))))
   return retryMove(L('Brættet kunne ikke aflæses. Prøv et nyt foto.','Couldn’t read the board. Try another photo.'));
  if(desktop&&!result.ready)return recoverBoard(result);
  if(!result.detected)return retryMove(L('Gitteret blev ikke fundet. Prøv et andet foto.','Grid not found. Try another photo.'));
  if(desktop)boardLock=result.calibration;
  reviewPhoto(result);
 }catch{
  if(phone()&&token===camEpoch)releaseStream();
  if(token===camEpoch)retryMove(L('Billedet kunne ikke aflæses. Prøv igen eller skriv selv.','Unable to read the picture. Try again or enter a word.'));
 }
}

// Do not silently score a plausible subset when the new faces don't form
// one move. Always take previously confirmed letters and values from board.
function proposedMove(view,previous,guesses){
 const fresh=Object.keys(view.cells).map(Number).filter(i=>!previous[i]).sort((a,b)=>a-b);
 if(!fresh.length)return {error:L('Ingen nye brikker fundet.','No new tiles found.')};
 const choices=[];
 for(const direction of [1,15]){
  let first=fresh[0],last=fresh.at(-1);
  while(previous[step(first,-direction)])first=step(first,-direction);
  while(previous[step(last,direction)])last=step(last,direction);
  const coords=[];
  for(let i=first;i>=0&&i<=last;i=step(i,direction)){
   if(!previous[i]&&!view.cells[i])break;
   coords.push(i);
  }
  if(coords.at(-1)!==last||!fresh.every(i=>coords.includes(i)))continue;
  const raw=coords.map(i=>previous[i]?.c||guesses[i]||view.cells[i]).join('');
  const marked=coords.flatMap((p,k)=>!previous[p]&&view.blanks.includes(p)?[k]:[]);
  choices.push({coords,raw,marked,start:first,dir:direction});
 }
 return choices.sort((a,b)=>b.coords.length-a.coords.length)[0]||
  {error:L('De nye brikker danner ikke ét sammenhængende træk.','The new tiles do not form one connected move.')};
}
function reviewPhoto({selected,views,guesses,ready,ambiguous,texture}){
 beginReview(false);
 review.result={selected,views,guesses,ready,ambiguous,texture};
 review.rotation=selected;review.omitted=new Set();
 chooseReading();
}
function beginReview(editing){
 stopRecovery();
 hideTurnNotice();holdCameraClock();
 phase='review';review={editing};
 $('editTiles').replaceChildren();
}
function retryMove(message){
 beginReview(false);
 review.retry=true;review.message=message;update();
}
function leaveReview(resume){
 stopRecovery();
 if(phase==='reading')releaseReader();
 camEpoch++;review=null;phase=stream?'playing':'off';
 releaseCameraClock(resume);
 if(!stream)releaseReader();
}
function chooseReading(){
 const {result,rotation,omitted}=review,view=result.views[rotation],cells={...view.cells};
 const suppressed=view.suppressed;
 if(suppressed&&review.restored)cells[suppressed.p]=suppressed.letter;
 for(const i of omitted)delete cells[i];
 // A blank suggestion depends on the entire original reading.
 const guesses=rotation===result.selected&&!omitted.size&&!review.restored?result.guesses:{};
 if(view.inferred!==undefined&&!guesses[view.inferred])delete cells[view.inferred];
 const move=proposedMove({...view,cells},board,guesses);
 const fresh=Object.keys(cells).map(Number).filter(i=>!board[i]);
 const hints=[];
 if(!result.ready)hints.push(L('En del af brættet er ikke synlig på fotoet.','Part of the board is outside the picture.'));
 if(Object.keys(board).some(i=>board[i].v&&view.cells[i]!==board[i].c))
  hints.push(L('Tidligere brikker er bevaret, selv om nogle ikke kunne genkendes.','Previously confirmed tiles were kept where the photo was unclear.'));
 if(result.ambiguous)hints.push(L('Tjek læseretningen.','Check the reading direction.'));
 if(omitted.size)hints.push(L('Udeladt: ','Omitted · ')+[...omitted].map(pos).join(', ')+'.');
 if(suppressed&&!review.restored)hints.push(L('Udeladt: ','Omitted · ')+pos(suppressed.p)+'.');
 const doubtful=view.uncertain.filter(i=>!board[i]&&!omitted.has(i));
 if(doubtful.length)hints.push(L('Tjek især ','Check ')+doubtful.map(pos).join(', ')+'.');
 if(Object.keys(guesses).length)hints.push(L('Tjek de foreslåede bogstaver på blanke brikker.','Check the suggested letters on blank tiles.'));
 else if(move.marked?.length)hints.push(L('Blanke brikker giver 0 point.','Blank tiles score zero.'));
 review.retry=!fresh.length;
 review.message=move.error;
 review.conflicts=null;
 $('editTiles').replaceChildren();
 if(move.error&&fresh.length){
  review.conflicts={};
  if(!phone())hints.unshift(L('Tryk på en fejlaflæst brik for at udelade den.','Tap a misread tile to omit it.'));
  for(const i of fresh){
   const c=cells[i],joker=view.blanks.includes(i),button=document.createElement('button');
   review.conflicts[i]={c,v:joker?0:values[c]};
   button.textContent=pos(i)+' · '+(joker?'Blank':c)+' ×';
   button.setAttribute('aria-label',L('Udelad ','Omit ')+(joker?L('blank brik','blank'):c)+L(' på ',' at ')+pos(i));
   button.onclick=()=>omitTile(i);
   $('editTiles').append(button);
  }
 }
 review.hints=hints.join(' ');
 review.editing=!!move.raw?.includes('?');
 if(manual)changeMode(false);
 selected=move.start??112;dir=move.dir??1;chosen=!move.error;
 word.value=move.raw||'';blank=move.marked||[];tapped=null;
 caret=review.editing?word.value.indexOf('?'):word.value.length;
 delete review.touch;
 update();
}
function omitTile(i){
 review.omitted.add(i);chooseReading();
 // The old tile is now an empty button. Enter would activate it again
 // and relocate the move. Only hand off to Confirm for a valid play.
 if(!phone()&&!review.retry&&!$('scan').disabled)$('scan').focus({preventScroll:true});
 else if(document.activeElement===cells[i])cells[i].blur();
}
function renderCameraTurn(valid){
 const camera=cameraLayout(),busy=phase==='reading',pending=reviewing();
 document.body.classList.toggle('cameraMode',camera&&!phone());
 $('scanRow').hidden=s.final||s.cfg.mode!=='camera'||camera;
 $('next').hidden=camera;$('scan').hidden=!camera;
 $('pass').textContent=camera?L('PAS','PASS'):L('Pas','Pass');
 $('challenge').textContent=camera?L('Udfordre','Challenge'):L('Udfordr','Challenge');
 $('pass').disabled=!!s.final||busy;
 $('run').disabled=pending;
 $('toolbar').inert=busy;
 $('challenge').disabled=busy;
 $('turnDetails').hidden=!camera||!pending;
 $('cameraReview').hidden=!camera||!pending;
 if(!camera)return;
 $('scan').textContent=s.final?L('Resultat','Results'):busy?L('Aflæser …','Reading…'):review?.retry?L('Prøv igen','Try again'):review?L('Bekræft','Confirm'):L('Afslut Tur','End turn');
 const emptyEntry=review?.editing&&!word.value.trim();
 $('scan').disabled=busy||!!(review&&!review.retry&&!emptyEntry&&(!valid||review.conflicts));
 if(!pending)return;
 $('doubt').textContent=review?.hints||'';
 if(busy){
  $('retryRead').hidden=$('editRead').hidden=$('clearRead').hidden=$('reviewTools').hidden=true;
  $('proposal').textContent=L('Finder nye brikker …','Finding new tiles…');return;
 }
 $('retryRead').hidden=!!review.retry||!review.result;
 $('editRead').hidden=!review.result||!!review.message;
 $('clearRead').hidden=!review.editing||!word.value||manual;
 $('rotateRead').hidden=!review.result;
 const autoOmitted=review.result?.views[review.rotation]?.suppressed&&!review.restored;
 $('restoreRead').hidden=!review.omitted?.size&&!autoOmitted;
 $('writeRead').hidden=!review.message;
 $('reviewTools').hidden=!(review.message||review.result&&(phone()||review.editing||review.result.ambiguous||review.omitted.size||autoOmitted));
 $('proposal').textContent=review.message||(valid?'':!manual&&word.value.includes('?')?
  L('Tryk på ? og skriv bogstavet.','Tap ? and enter the letter.'):draft.error||'');
}
// Display unresolved blanks on the board without making them scoreable.
function showUnknownTiles(raw){
 let i=selected;
 for(const [k,c] of [...raw].entries()){
  if(i===-1)break;
  if(!board[i]&&(c==='?'||values[c]||c==='Q'))draft.added[i]={c,v:blank.includes(k)||forcedBlank(c)?0:values[c]};
  i=step(i,dir);
 }
}
function writeMove(){
 beginReview(true);resetDraft();if(!phone())focusLetter(0);
}
$('editRead').onclick=startCorrection;
$('writeRead').onclick=writeMove;
$('rotateRead').onclick=()=>{review.rotation=(review.rotation+1)%4;review.restored=false;review.omitted.clear();chooseReading()};
$('restoreRead').onclick=()=>{
 if(review.result.views[review.rotation].suppressed)review.restored=true;
 review.omitted.clear();chooseReading();
};
$('retryRead').onclick=()=>phone()?startCamera():stream?readPhoto(video):cameraSettings();
$('cancelRead').onclick=()=>{leaveReview(true);resetDraft();$('scan').focus()};

let turnTimer;
function hideTurnNotice(){
 clearTimeout(turnTimer);$('turnNotice').hidden=true;
}
function announcePlayer(){
 hideTurnNotice();
 const banner=$('turnNotice');
 banner.innerHTML=faces[turn()]+'<strong>'+esc(player())+'</strong>'+L('Din tur!','Your turn!');
 banner.hidden=false;turnTimer=setTimeout(hideTurnNotice,2600);
}
