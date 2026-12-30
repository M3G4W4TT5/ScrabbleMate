// Exercise the real inline worker with synthetic samples, never personal photos.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const files=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const worker=files('index.html').match(/<script type="text\/plain" id="readerSource">([\s\S]+?)<\/script>/)[1];
const {boardTexture,patchChange,compareBoard,stationaryOutlier,rotatePixels,checkAlternatives,
 printedRing,loadLetters,surfaceLight,luminance}=new Function('self',worker+`
 return {boardTexture,patchChange,compareBoard,stationaryOutlier,rotatePixels,
  checkAlternatives,printedRing,loadLetters,surfaceLight,luminance}`)({});
const {boardLight,exposureControl,adjustLight}=new Function(files('src/exposure.js')+
 ';return {boardLight,exposureControl,adjustLight}')();

test('turn comparison tolerates rotation and small lighting changes, not uniform white',()=>{
 const pattern=Uint8Array.from({length:768**2},(_,i)=>50+((i%768)*13+Math.floor(i/768)*7)%117);
 const previous={samples:boardTexture(pattern),rotation:0};
 assert.equal(previous.samples.length,225*144);
 for(let k=0;k<4;k++){
  const samples=boardTexture(rotatePixels(pattern.map(v=>v+8),768,(4-k)%4));
  const d=patchChange(previous,samples,38,k);
  assert.ok(d.similarity>.999);
  assert.equal(d.delta,8);
 }
 previous.samples.fill(253);
 assert.equal(patchChange(previous,previous.samples,38,0).similarity,0);
});

test('companion brightness matches full-frame luma at arbitrary subpixel offsets',()=>{
 const frame={width:64,height:48,data:Uint8Array.from({length:64*48*4},(_,i)=>(i*3217)%229)};
 const gray=luminance(frame);
 for(let i=0;i<400;i++){
  const xy=[(i*1.17)%68-2,(i*.61)%53-1];
  assert.equal(surfaceLight(frame,...xy),surfaceLight({...frame,gray},...xy));
 }
});

test('exclude only an unchanged, doubtful off-axis square with one legal remainder',()=>{
 const prior={112:'R',127:'I',142:'S'};
 const stale=()=>({old:22,current:21,delta:3,similarity:.97});
 const play=[113,114,141];
 assert.equal(stationaryOutlier(play,prior,[141],stale),141);
 assert.equal(stationaryOutlier(play,prior,[],stale),undefined);
 assert.equal(stationaryOutlier(play,prior,[141],()=>({...stale(),similarity:.32})),undefined);
 assert.equal(stationaryOutlier([113,114,115],prior,[114],stale),undefined);
 assert.equal(stationaryOutlier([113,128],prior,[128],stale),undefined);
 assert.equal(stationaryOutlier([113,114,130],{...prior,129:'A'},[130],
  ()=>({...stale(),delta:75})),undefined);
 // Both a horizontal and a vertical subset can legally connect.
 assert.equal(stationaryOutlier([113,114,128],prior,[128,114],stale),undefined);
});

test('washed-out end blanks require a changed patch, a stable perspective and available blanks',()=>{
 const previous={112:'R',127:'I',142:'S'};
 const samples=new Uint8Array(225*144).fill(254);
 const reference={rotation:0,shift:[0,.6],samples:samples.map((_,i)=>170+i%2*60)};
 function check(ref,used=0,washed=[114],shift=[0,.6]){
  const view={cells:{...previous,113:'A'},blanks:[],uncertain:[]};
  compareBoard({samples,best:0,plane:{shift},views:[view],washed},0,previous,ref,used);
  return view;
 }
 const blank=check(reference);
 assert.equal(blank.cells[114],'?');
 assert.deepEqual(blank.blanks,[114]);
 assert.deepEqual(check(null).blanks,[]);
 assert.deepEqual(check({...reference,samples}).blanks,[]);
 assert.deepEqual(check(reference,2).blanks,[]);
 assert.deepEqual(check(reference,0,[114,128]).blanks,[]);
 assert.deepEqual(check(reference,0,[114],[.5,.1]).blanks,[]);
});

test('Danish alternatives must explain the crossing and be unique',async()=>{
 const check=async(c,choices,prior={})=>{
  const view={cells:{111:'H',112:'A',113:c},uncertain:[]};
  await checkAlternatives(view,prior,{113:choices});
  return view.cells[113];
 };
 assert.equal(await check('I',['L','F']),'L');
 assert.equal(await check('I',['L','T']),'I');
 assert.equal(await check('L',['T']),'L');
 assert.equal(await check('I',['L'],{98:'X'}),'I');
 assert.equal(await check('I',['L'],{113:'I'}),'I');
});

test('a narrow one or long edge does not provide secondary evidence for Å',()=>{
 assert.equal(loadLetters(true).length,4);
 const t={level:254,low:170,pixels:new Uint8Array(4096).fill(254),ranks:[[{x:12,y:12}]]};
 const mark=x=>{for(let y=43;y<48;y++)t.pixels.fill(217,64*y+x-1,64*y+x+2)};
 mark(42);
 assert.equal(printedRing(t,0,4),false);
 t.pixels.fill(254);mark(46);
 assert.equal(printedRing(t,0,0),false);
 assert.equal(printedRing(t,0,4),true);
 for(let y=0;y<64;y++)t.pixels.fill(217,64*y+45,64*y+48);
 assert.equal(printedRing(t,0,4),false);
});

test('meter ignores everything outside the playing grid',()=>{
 const data=new Uint8ClampedArray(200*200*4),m=[8,0,40,0,8,40,0,0,1];
 function read(background){
  data.fill(background);
  for(let i=40;i<160;i++)for(let j=40;j<160;j++)
   data.set(i<48?[255,255,255,255]:[163,187,230,255],4*(i*200+j));
  return boardLight({data,width:200,height:200},m,200,200);
 }
 assert.deepEqual(read(255),read(0));
 assert.equal(read(0).hot,15);
});

test('exposure adapts within range, recovers in dim light and handles unsupported cameras',async()=>{
 const high={level:190,hot:30},dim={level:96,hot:0};
 const config={exposureMode:'continuous',exposureCompensation:0,exposureTime:60};
 const track={
  getCapabilities:()=>({exposureCompensation:{min:-2,max:2,step:.25},exposureTime:{min:10,max:200,step:1}}),
  getSettings:()=>config,
  applyConstraints:async v=>Object.assign(config,v.advanced[0])
 };
 assert.equal(exposureControl({}),undefined);
 assert.equal(exposureControl({...track,getCapabilities(){throw Error()}}),undefined);
 const c=exposureControl(track);
 await adjustLight(c,{level:145,hot:30});assert.equal(c.current,0);
 for(let i=0;i<8;i++)await adjustLight(c,high);
 assert.equal(c.current,-1.5);
 for(let i=0;i<8;i++)await adjustLight(c,dim);
 assert.equal(c.current,0);
 assert.equal(config.exposureTime,60);
 config.exposureMode='manual';
 const manual=exposureControl(track);
 await adjustLight(manual,high);
 assert.ok(config.exposureTime<60);
 assert.equal(config.exposureMode,'manual');
 for(const applyConstraints of [async()=>{},async()=>{throw Error('locked')}]){
  const d=exposureControl({...track,applyConstraints});
  await adjustLight(d,high);
  assert.ok(d.disabled);
 }
});

test('exposure changes preserve camera constraints and never stack while settling',async()=>{
 let active=-.5,finish,requests=[];
 const c=exposureControl({
  getSettings:()=>({exposureCompensation:active}),
  getCapabilities:()=>({exposureCompensation:{min:-2,max:2,step:.5}}),
  getConstraints:()=>({width:{ideal:1920},advanced:[{zoom:2,exposureCompensation:-.5}]}),
  applyConstraints:async v=>{requests.push(v);await new Promise(r=>finish=r);active=-1}
 });
 const high={level:190,hot:30};
 const pending=adjustLight(c,high);
 await adjustLight(c,high);
 assert.deepEqual(requests,[{width:{ideal:1920},advanced:[{zoom:2},{exposureCompensation:-1}]}]);
 finish();await pending;
 assert.equal(c.current,-1);
});
