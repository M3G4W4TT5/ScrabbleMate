// Local replay of desktop debug bursts. No camera, server or uploads.
// Usage: node scripts/benchmark_camera.cjs extracted-log [index.html] [--all]
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright');

const args=process.argv.slice(2);
const [dir,file=path.resolve(__dirname,'../index.html')]=args.filter(a=>a!=='--all');
if(!dir)throw Error('Provide a directory containing an extracted camera log.');
const html=fs.readFileSync(file,'utf8');
const {scans,outcomes}=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
const confirmed=new Set(outcomes.filter(o=>o.status==='confirmed').map(o=>o.attempt));
const bursts=scans.filter(s=>s.source==='desktop'&&(args.includes('--all')||confirmed.has(s.attempt)));
if(!bursts.length)throw Error('No matching desktop bursts in this log.');
const root='https://scrabblemate.test/';
const hash=createHash('sha256').update(html.match(/<script>([\s\S]*?)<\/script>/)[1]).digest('base64');
const headers={'content-type':'text/html; charset=utf-8','content-security-policy':
 "default-src 'none'; script-src 'sha256-"+hash+"'; worker-src blob:; style-src 'unsafe-inline'; font-src data:; img-src 'self' data: blob:; media-src blob:"};

async function prepare(page){
 // All requests are fulfilled from local files, including the test page.
 await page.route('**/*',route=>{
  const url=route.request().url();
  if(url===root)return route.fulfill({body:html,headers});
  const name=url.slice(root.length);
  if(url.startsWith(root)&&/^turn-\d+\/scan-\d+-frame-\d+\.(jpg|png)$/.test(name))
   return route.fulfill({path:path.join(dir,name)});
  return route.abort();
 });
 await page.goto(root);
 await page.evaluate(()=>{
  if(modal.open)modal.close();
  s.cfg.mode='camera';s.cfg.cameraOff=false;s.sound=false;
  // A real camera keeps streaming after a failed scan. The replay has
  // exactly three frames and no video between recorded bursts.
  scheduleMonitor=()=>{};
  stream={active:true,getVideoTracks:()=>[{readyState:'live'}],getTracks:()=>[]};
  const replay=window.replay={};
  Object.defineProperties(video,{paused:{value:false},readyState:{value:4},
   videoWidth:{get:()=>replay.width},videoHeight:{get:()=>replay.height}});
  video.play=async()=>{};
  video.getVideoPlaybackQuality=()=>({totalVideoFrames:replay.used+1});
  const draw=CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage=function(src,...args){
   if(src===video){
    // A retry is a separate recorded burst. Never duplicate frames for it.
    if(replay.used===replay.images.length)throw Error('No more samples');
    src=replay.images[replay.used++];
   }
   return draw.call(this,src,...args);
  };
  const read=readPhoto,process=processFrame;
  readPhoto=(...args)=>replay.done=read(...args);
  processFrame=(...args)=>{
   replay.sent=performance.now();
   return process(...args).then(r=>{
    replay.received=performance.now();replay.result=r;
    return r;
   });
  };
 });
}

async function measure(scan){
 const {attempt,boardBefore,tiles,width,height,frames,lock,accepted}=scan;
 if(reviewing())leaveReview(false);
 stopRecovery();resetDraft();
 const previous={};
 for(const [key,value] of Object.entries(boardBefore))
  previous[(Number(key.slice(1))-1)*15+key.charCodeAt(0)-65]=value;
 s.cfg.count=tiles;
 s.turns=Object.keys(previous).length?[{label:'previous',added:previous,points:0}]:[];
 s.end=0;refresh();phase='playing';boardLock=lock;
 // Decode before the timer, just as a live webcam supplies decoded frames.
 const images=await Promise.all(frames.map(async name=>{
  const img=new Image();
  img.src=name;
  await img.decode();
  if(img.naturalWidth!==width||img.naturalHeight!==height)throw Error('Unexpected image dimensions');
  return img;
 }));
 const replay=window.replay;
 Object.assign(replay,{width,height,images,used:0,result:null,done:null});
 await new Promise(requestAnimationFrame);
 const start=performance.now();
 $('scan').click();
 await replay.done;
 const end=performance.now(),r=replay.result;
 if(!r||replay.used!==frames.length)throw Error('Incomplete replay at attempt '+attempt);
 const cells=r.views?.[r.selected]?.cells||{},fresh={};
 for(const [i,c] of Object.entries(cells))if(!previous[i])fresh[pos(+i)]=c;
 const guesses=Object.fromEntries(Object.entries(r.guesses||{}).map(([i,c])=>[pos(+i),c]));
 // Only after measuring, mirror the acceptance of the recorded move.
 // Neither the running reader nor retries see the answer for this turn.
 if(accepted&&typeof rememberBoard==='function'){
  const added=Object.fromEntries(Object.entries(accepted.added).map(([p,v])=>
   [(Number(p.slice(1))-1)*15+p.charCodeAt(0)-65,v]));
  if(review?.result)review.rotation=accepted.rotation??review.rotation;
  rememberBoard(added);
 }
 replay.images=[];replay.result=null;replay.done=null;
 return {attempt,ms:end-start,workerMs:replay.received-replay.sent,gridMs:r.gridMs,ocrMs:r.ocrMs,
  compared:r.compared,parallel:r.parallel,decision:r.reason||r.consensus,fresh,guesses,
  points:r.views?draft.points:undefined};
}

async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:940},reducedMotion:'reduce',serviceWorkers:'block'});
  await prepare(page);
  const rows=[];
  for(const s of bursts){
   if(s.frames.length!==3||s.frames.some(f=>!f.file))
    throw Error('Expected three saved images at attempt '+s.attempt);
   const {attempt,boardBefore,tiles,width,height,lock}=s;
   const accepted=outcomes.find(o=>o.attempt===attempt&&o.status==='confirmed');
   const row=await page.evaluate(measure,{attempt,boardBefore,tiles,width,height,lock,accepted,frames:s.frames.map(f=>f.file)});
   rows.push(row);
   console.error(attempt,Math.round(row.ms)+' ms',row.decision);
  }
  const times=rows.map(r=>r.ms).sort((a,b)=>a-b),n=times.length;
  const medianMs=(times[n>>1]+times[(n-1)>>1])/2;
  const meanMs=times.reduce((a,b)=>a+b)/n,p95Ms=times[Math.ceil(.95*n)-1];
  console.log(JSON.stringify({scans:n,medianMs,meanMs,p95Ms,rows},null,2));
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
