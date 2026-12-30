// Test the mobile controls with numbered frames and a controllable worker.
// The real grid detector and the still-photo fit are tested in camera.cjs.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
let chromium;
try{({chromium}=require('playwright'))}catch{}
const executablePath=process.env.CHROMIUM_PATH||chromium?.executablePath();
const skip=!chromium||!executablePath||!fs.existsSync(executablePath)?'Requires Playwright and Chromium':false;
const body=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');

async function setup(t){
 const browser=await chromium.launch({executablePath});
 t.after(()=>browser.close());
 const url='https://scrabblemate.test/';
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 t.after(()=>assert.deepEqual(errors,[]));
 await page.route('**/*',route=>route.request().url()===url?
  route.fulfill({contentType:'text/html; charset=utf-8',body}):route.abort());
 await page.goto(url);
 await page.evaluate(()=>{
  if(modal.open)modal.close();
  s.cfg.mode='camera';s.sound=false;refresh();
  const sim=window.sim={frame:0,offset:0,shots:[],stops:0};
  scheduleMonitor=()=>{}; // Explicitly advance each framing check.
  Object.defineProperties(video,{
   videoWidth:{value:300},videoHeight:{value:400},readyState:{value:4},
   paused:{value:false},currentTime:{get:()=>sim.frame+1}
  });
  const draw=CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage=function(src,...args){
   if(src!==video)return draw.call(this,src,...args);
   this.fillStyle='rgb('+(++sim.frame)+',0,0)';this.fillRect(0,0,300,400);
  };
  window.Worker=class{
   terminate(){}
   postMessage({id,frame,previous,allowCrop,lock}){
    const reply=result=>this.onmessage({data:{id,result}});
    if(!previous){
     const corners=[[20,24],[220,24],[220,224],[20,224]].map(([x,y])=>({xy:[x+sim.offset,y]}));
     const done=()=>reply({ready:!sim.lost,detected:!sim.lost,corners,calibration:{width:300,height:400}});
     if(sim.defer)sim.done=done;else done();
     return;
    }
    sim.shots.push([frame.data[0],frame.width,frame.height,allowCrop,!!lock?.sameFrame]);
    const view={cells:{112:'M',113:'E',114:'N'},blanks:[],uncertain:[]};
    reply({detected:true,ready:!sim.crop,selected:0,views:[view],guesses:{},
     cells:Array.from({length:225},(_,i)=>({flags:sim.outside&&i===0?['centre_outside']:[]}))});
   }
  };
  sim.open=()=>{
   stream={active:true,getVideoTracks:()=>[{readyState:'live'}],getTracks:()=>[{stop(){sim.stops++}}]};
   lastFrameTime=-1;guide();
  };
  sim.open();
 });
 return page;
}

test('phone auto-capture requires two steady frames and reads the accepted pixels once',{skip},async t=>{
 const page=await setup(t);
 for(const [width,height]of [[390,844],[844,390],[320,568]]){
  await page.setViewportSize({width,height});
  const size=await page.locator('#liveBoard').boundingBox();
  assert.deepEqual(size,{x:0,y:0,width,height});
  assert.equal(await page.locator('#liveBoard').evaluate(el=>getComputedStyle(el).objectFit),'contain');
  for(const id of ['#camNow','#pickImage','#nativeShot','#camHand','#cameraClose']){
   assert.ok(await page.locator(id).evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&
     el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   }),id);
  }
 }
 await page.evaluate(async()=>{
  await monitorBoard();
  sim.offset=32;await monitorBoard();
  sim.lost=true;await monitorBoard();
  sim.lost=false;await monitorBoard();
 });
 assert.equal(await page.evaluate(()=>phase),'capture');
 const result=await page.evaluate(async()=>{
  sim.offset=38;await monitorBoard();await monitorBoard();
  return [sim.shots,sim.stops,phase,word.value,s.turns.length,!!phonePreview];
 });
 assert.deepEqual(result,[[[5,300,400,true,true]],1,'review','MEN',0,false]);
});

test('manual phone shutter takes a picture without a lock and beats a late automatic check',{skip},async t=>{
 const page=await setup(t);
 await page.evaluate(async()=>{
  await monitorBoard();sim.defer=true;sim.crop=true;sim.inFlight=monitorBoard();
 });
 await page.locator('#camNow').tap();
 const result=await page.evaluate(async()=>{
  sim.done();await sim.inFlight;
  return [sim.shots,sim.stops,word.value,s.turns.length];
 });
 assert.deepEqual(result,[[[3,300,400,true,false]],1,'MEN',0]);
 await page.evaluate(async()=>{
  leaveReview(true);resetDraft();sim.outside=true;sim.open();await readPhoto(video);
 });
 assert.deepEqual(await page.evaluate(()=>[review.retry,word.value,s.turns.length]),[true,'',0]);
});

test('opening the phone camera app or gallery cancels pending automatic capture',{skip},async t=>{
 const page=await setup(t);
 for(const id of ['nativeShot','pickImage']){
  await page.evaluate(async()=>{
   sim.defer=false;await monitorBoard();sim.defer=true;sim.inFlight=monitorBoard();
  });
  const [dialog]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#'+id).tap()]);
  assert.equal(await dialog.element().getAttribute('capture'),id==='nativeShot'?'environment':null);
  assert.deepEqual(await page.evaluate(async()=>{
   sim.done();await sim.inFlight;
   return [phase,!!stream,sim.shots.length];
  }),['settings',false,0]);
  await dialog.setFiles([]);
  await page.evaluate(()=>sim.open());
 }
 await page.locator('#cameraClose').tap();
 assert.deepEqual(await page.evaluate(()=>[sim.stops,phase,s.turns.length]),[3,'off',0]);
});
