// Run the actual inline worker from the built, standalone app.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const source=html.match(/<script type="text\/plain" id="readerSource">([\s\S]+?)<\/script>/)[1];
const worker=new Function('self',source+`
return {analyseFrame,stablePair,checkStrokes,rotatePixels,detectBlanks,coversSquare,extreme,
 confirmedCells,connected,ABC,premium,classifyGlyph,readGlyph,acrossGlare,shadowLink,
 coarse,readFaces,luminance,sample,rotateCell,oneTurn,bridgeBlank,lineThrough,moveKey,compareMoves,
 init:()=>bank??=makeBank()}`)({});

function board({rim=false,extraRow=false,offset=0,background=36,hand=false,faded=false}={}){
 const width=576,height=576,data=new Uint8ClampedArray(width*height*4);
 const left=78+offset,top=78,cell=28,end=top+cell*15;
 function rect(x,y,w,h,r,g=r,b=r){
  for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
   const k=(j*width+i)*4;
   data[k]=r;data[k+1]=g;data[k+2]=b;data[k+3]=255;
  }
 }
 rect(0,0,width,height,background,background*.6,background*.6);
 rect(left,top,420,420,62,70,92);
 for(const [x,y] of worker.premium)rect(left+x*cell-11,top+y*cell-11,22,22,214,58,50);
 for(let i=0;i<16;i++){
  rect(left+i*cell-1,top,3,420+(extraRow?cell:0),235);
  if(!faded||(i!==1&&i!==2))rect(left,top+i*cell-1,420,3,235);
 }
 if(rim||extraRow)rect(left,end+cell-1,420,3,235);
 if(hand)rect(left+200,top+200,80,40,255,225,209);
 return {width,height,data};
}

test('the 15×15 grid can have a reflective rim but not a sixteenth row',async()=>{
 const rim=await worker.analyseFrame(board({rim:true}));
 assert.equal(rim.ready,true);
 const extra=await worker.analyseFrame(board({extraRow:true}));
 assert.equal(extra.ready,false);
 assert.equal(extra.reason,'extent');
});

test('ignore changes outside the playing area and re-detect a shifted board',async()=>{
 const a=board(),b=board({background:250});
 const lock=(await worker.analyseFrame(a)).calibration;
 assert.ok(lock);
 assert.ok(worker.stablePair(a,b,lock.m));
 const same=await worker.analyseFrame(b,null,false,false,lock);
 assert.equal(same.tracked,true);
 assert.deepEqual(same.boardToImage,lock.m);
 for(const offset of [11,28]){
  const moved=await worker.analyseFrame(board({offset}),null,false,false,lock);
  assert.equal(moved.tracked,false);
  assert.ok(moved.ready);
  assert.notDeepEqual(moved.boardToImage,lock.m);
 }
});

test('a moving obstruction on the board blocks a read',async()=>{
 const clear=board(),hand=board({hand:true});
 const lock=(await worker.analyseFrame(clear)).calibration;
 assert.equal(worker.stablePair(clear,hand,lock.m),false);
 const result=await worker.analyseFrame(hand,{},false,false,lock,[clear,clear]);
 assert.equal(result.reason,'motion');
 assert.equal(result.ready,false);
 assert.equal(result.views,undefined);
});

test('a frozen phone photo keeps the same perimeter evidence as a still',async()=>{
 const direct=await worker.analyseFrame(board(),{},true);
 const frozen=board();
 const automatic=await worker.analyseFrame(frozen,{},true,false,{...direct.calibration,sameFrame:true});
 assert.equal(automatic.ready,true);
 assert.equal(automatic.tracked,true);
 assert.equal(frozen.locked,false);
 assert.deepEqual(automatic.coeff,direct.coeff);
 assert.deepEqual(automatic.views,direct.views);
});

test('a visible outer edge can confirm a tracked board with faded inner lines',async()=>{
 const lock=(await worker.analyseFrame(board())).calibration;
 const frame=await worker.analyseFrame(board({faded:true}),null,false,false,lock);
 assert.ok(frame.ready);
 assert.equal(frame.tracked,false);
});

test('one disturbed frame is dropped without discarding a steady pair',async()=>{
 const a=board(),b=board({background:250}),hand=board({hand:true});
 const lock=(await worker.analyseFrame(a)).calibration;
 const result=await worker.analyseFrame(a,{},false,false,lock,[hand,b],0,[]);
 assert.deepEqual(result.trace.map(t=>t.status),['motion','read','read']);
 assert.equal(result.ready,true);
 assert.equal(result.samples,2);
 assert.equal(result.compared,2);
 assert.equal(result.consensus,'unchanged');
 assert.deepEqual(result.views[result.selected].cells,{});
});

function reading(cells,blanks=[],guesses={}){
 return {selected:0,views:[{cells,blanks}],guesses};
}
const compare=(reads,previous={},english=false,used=0)=>
 worker.compareMoves(reads,x=>x,previous,english,used);

test('a vote uses every new position, assigned letter and zero-point flag',async()=>{
 const previous={112:'L',111:'U',126:'N'};
 const blank=reading({112:'E',127:'?',142:'V'},[127],{127:'I'});
 const printed=reading({127:'I',142:'V'});
 const agreed=reading({111:'U',127:'?',142:'V'},[127],{127:'I'});
 const split=await compare([blank,printed],previous);
 assert.equal(split.reason,'disagreement');
 assert.equal(split.views,undefined);
 const majority=await compare([printed,blank,agreed],previous);
 assert.equal(majority.consensus,'move');
 assert.equal(majority.compared,3);
 assert.equal(majority.views,blank.views);
 assert.deepEqual(majority.guesses,{127:'I'});
 assert.equal(worker.moveKey(blank,previous,false,2),null);
 assert.equal(worker.moveKey(reading({127:'Q'}),previous,false,2),null);
 assert.ok(worker.moveKey(reading({127:'Q'}),previous,true,2));
 assert.equal(worker.moveKey(reading({127:'?'}),previous,false,0),null);
 assert.equal(worker.moveKey(reading({113:'E',127:'I'}),previous,false,0),null);
});

test('one frame cannot extend, shorten, move or invent a play',async()=>{
 const word=reading({112:'M',127:'E',142:'N'});
 for(const outlier of [reading({112:'M',127:'E',142:'N',157:'S'}),
  reading({112:'M',127:'E'}),reading({97:'M',112:'E',127:'N'}),reading({})]){
  const result=await compare([outlier,word,word]);
  assert.equal(result.consensus,'move');
  assert.equal(result.views,word.views);
 }
 const unchanged=await compare([word,reading({}),reading({})]);
 assert.equal(unchanged.consensus,'unchanged');
 const early=await worker.compareMoves([word,word,null],r=>{
  assert.ok(r,'no need to read a third frame after two agree');return r;
 },{},false,0);
 assert.equal(early.compared,2);
});

test('three different readings cannot manufacture MEN by per-letter majority',async()=>{
 const result=await compare([reading({112:'M',127:'E',142:'D'}),
  reading({112:'M',127:'A',142:'N'}),reading({112:'T',127:'E',142:'N'})]);
 assert.equal(result.ready,false);
 assert.equal(result.reason,'disagreement');
 assert.equal(result.compared,3);
 assert.equal(result.views,undefined);
 const unresolved=reading({112:'M',127:'?',142:'N'},[127]);
 const editable=await compare([unresolved,unresolved,unresolved]);
 assert.equal(editable.consensus,'incomplete');
 assert.equal(editable.views,unresolved.views);
});

test('a washed-out confirmed tile connects new letters only after orientation is known',()=>{
 const tiles=Array.from({length:225},(_,p)=>({p}));
 for(const [p,c] of [[112,'A'],[113,'N'],[115,'E']]){
  tiles[p].ranks=Array.from({length:4},(_,k)=>[{score:k===0 ? .9 : .65,j:worker.ABC.indexOf(c)}]);
 }
 const read=previous=>worker.connected(tiles,t=>t.ranks,worker.confirmedCells(tiles,previous)).map(t=>t.p);
 assert.deepEqual(read({112:'A',114:'D'}),[112,113]);
 assert.deepEqual(read({112:'A',113:'N',114:'D'}),[112,113,115]);
});

test('a shifted bonus cannot impersonate a blank, and a real blank still counts',()=>{
 const tile={peak:0,level:220,chroma:[1,1,1],low:218,edge:55,brightEdge:75,
  flat:true,pixels:new Uint8Array(64*64).fill(220)};
 const cells=[{...tile,p:0,peak:.92},{...tile,p:1},{...tile,p:2}];
 worker.detectBlanks(cells,p=>p===1?135:218);
 assert.ok(!cells[1].blank);
 assert.ok(cells[2].blank);
});

test('a tile edge over bare board and a bright bonus are not faces',()=>{
 const frame={width:64,height:64,data:new Uint8ClampedArray(64*64*4)};
 const coeff=[Array(16).fill(0),Array(16).fill(0)];
 const stock=[.95,.95,.95],faint={level:245,low:190,peak:.89};
 function covered(p,rgb,t=faint){
  // Map the square to the miniature frame. A projecting white tile edge
  // covers only the top strip. The centre shows what is underneath it.
  const m=[60,0,2-60*(p%15),0,60,2-60*Math.floor(p/15),0,0,1];
  for(let i=0;i<64*64;i++)frame.data.set(i<64*22?[250,250,250]:rgb,i*4);
  return worker.coversSquare(frame,m,coeff,{p,...t},240,stock);
 }
 assert.equal(covered(113,[105,132,174]),false);
 assert.equal(covered(113,[230,232,231]),true);
 assert.equal(covered(32,[250,232,210]),false);
 assert.equal(covered(32,[238,240,240]),true);
 assert.equal(covered(32,[250,232,210],{...faint,peak:0,low:240}),false);
});

test('a bright rim can hide a blank between two real faces only with full coverage',()=>{
 function blank({hidden=-1,base=226,level=225,indices=[111,113]}={}){
  const tile={peak:0,level,chroma:[1,1,1],low:level-4,edge:.8*level,brightEdge:level,
   flat:true,pixels:new Uint8Array(64*64).fill(level)};
  const tiles=Array.from({length:225},(_,p)=>({...tile,p,unseen:true}));
  for(const p of indices)tiles[p]={...tile,p,peak:.93,ranks:[]};
  tiles[112]={...tile,p:112};
  worker.detectBlanks(tiles,()=>base,t=>t.p!==hidden);
  return !!tiles[112].blank;
 }
 assert.equal(blank(),true);
 assert.equal(blank({indices:[97,127]}),true);
 assert.equal(blank({hidden:112}),false);
 assert.equal(blank({hidden:113}),false);
 assert.equal(blank({base:205}),false);
 assert.equal(blank({indices:[111,127]}),false);
 assert.equal(blank({level:253,base:254}),false);
});

// Isolate the tie-break from template scores and exercise all orientations.
function glyph(first,other,strokes,k,margin=.01){
 const ink=new Uint8Array(64*64).fill(250);
 for(const [x,y,w,h,dark] of strokes)
  for(let j=y;j<y+h;j++)ink.fill(250-dark,j*64+x,j*64+x+w);
 const choice=(c,score)=>({j:worker.ABC.indexOf(c),x:16,y:16,score});
 const ranks=[];
 ranks[k]=[choice(first,.87),choice(other,.87-margin)];
 return worker.checkStrokes({pixels:worker.rotatePixels(ink,64,(4-k)%4),level:250,ranks},k,first);
}
test('a faint foot distinguishes L from I without overruling a clear match',()=>{
 const stem=[28,20,3,22,150],foot=[30,39,11,3,50];
 for(let k=0;k<4;k++){
  assert.equal(glyph('I','L',[stem],k),'I');
  assert.equal(glyph('I','L',[stem,foot],k),'L');
  assert.equal(glyph('I','L',[stem,foot],k,.10),'I');
 }
});
test('a right upright distinguishes B from a faded E',()=>{
 const bars=[[23,20,3,23,160],[26,20,14,3,90],[26,30,11,3,95],[26,40,14,3,90]];
 for(let k=0;k<4;k++){
  assert.equal(glyph('B','E',bars,k),'E');
  assert.equal(glyph('B','E',[...bars,[37,22,3,19,130]],k),'B');
 }
});

test('only two closed bowls justify promoting a close B over E or H',()=>{
 const uprights=[[23,20,3,23,160],[37,20,3,23,130]];
 const crossbar=[26,30,11,3,100],caps=[[26,21,11,3,90],[26,39,11,3,90]];
 const closed=[...uprights,crossbar,...caps];
 assert.equal(glyph('H','B',[...uprights,crossbar],0),'H');
 assert.equal(glyph('E','B',[uprights[0],crossbar,...caps],0),'E');
 assert.equal(glyph('H','B',closed,0),'B');
 assert.equal(glyph('E','B',closed,0),'B');
});

const masks=fs.readFileSync(path.join(__dirname,'../assets/dm-masks.bin'));
function letterPixels(letter,size=1,blur=0){
 const base=(3*worker.ABC.indexOf(letter)+size)*1024;
 const pixels=new Float32Array(64*64).fill(240);
 for(let y=0;y<32;y++)for(let x=0;x<32;x++){
  let amount=0,total=0;
  for(let d=-9;d<=9;d++){
   const weight=blur?Math.exp(-.5*(d/blur)**2):Number(d===0);
   if(y+d>=0&&y+d<32)amount+=masks[base+32*(y+d)+x]*weight;
   total+=weight;
  }
  pixels[64*(16+y)+x+16]-=.8*amount/total;
 }
 return pixels;
}

test('the bundled network recognises three sizes of each glyph with and without vertical blur',()=>{
 for(const letter of worker.ABC)for(let size=0;size<3;size++)for(const blur of [0,4]){
  const result=worker.classifyGlyph(letterPixels(letter,size,blur),16,16);
  assert.equal(result?.letter,letter,`${letter}, size ${size}, blur ${blur}`);
 }
 assert.equal(worker.classifyGlyph(new Uint8Array(4096).fill(180),16,16),null);
});

test('the second reading respects board rotation and the selected alphabet',()=>{
 for(let k=0;k<4;k++){
  const tile={pixels:worker.rotatePixels(letterPixels('Ø'),64,(4-k)%4),ranks:[]};
  tile.ranks[k]=[{x:8,y:8}];
  assert.equal(worker.readGlyph(tile,k,false,2).letter,'Ø');
  assert.equal(worker.readGlyph(tile,k,true,2),undefined);
 }
});

function candidate(p,c){
 worker.init();
 const pixels=letterPixels(c),ink=pixels.map(v=>240-v);
 return {p,pixels,ink,ranks:worker.coarse(ink,false)};
}

test('a saturated gap can reveal a letter without creating a blank or crossing an empty cell',()=>{
 const tiles=Array.from({length:225},(_,p)=>({p}));
 const anchor=tiles[112];
 const gap=Object.assign(tiles[127],{level:254,low:254,edge:245,peak:0,flat:true});
 const read=light=>worker.acrossGlare(tiles,[anchor],0,false,()=>light);
 tiles[142]=candidate(142,'V');
 assert.deepEqual(read(90),[]);
 gap.low=190;
 assert.deepEqual(read(254),[]);
 gap.low=254;
 const letters=read(254);
 assert.deepEqual(letters.map(t=>t.p),[142]);
 assert.equal(worker.ABC[letters[0].ranks[0][0].j],'V');
 assert.ok(letters[0].recovered);
 assert.equal(letters[0].gap,127);
 assert.ok(!gap.blank);
});

test('shadow recovery needs two opposing neighbours and independent agreement',()=>{
 const tiles=Array.from({length:225},(_,p)=>({p}));
 const dark=tiles[112]={...candidate(112,'D'),shadow:true};
 tiles[111]=candidate(111,'U');
 tiles[97]=candidate(97,'A');
 assert.equal(worker.shadowLink(tiles,dark,0,false),false);
 tiles[113]=candidate(113,'S');
 assert.equal(worker.shadowLink(tiles,dark,0,false),true);
 assert.equal(worker.shadowLink(tiles,dark,0,false,[97,82]),true);
 assert.equal(worker.shadowLink(tiles,dark,0,false,[96,97]),false);
 dark.pixels.fill(120);
 assert.equal(worker.shadowLink(tiles,dark,0,false),false);
});

test('a repair must cover the centre or touch the saved board in a single turn',()=>{
 assert.ok(worker.oneTurn([111,112,113],{}));
 assert.ok(!worker.oneTurn([111,113],{}));
 assert.ok(!worker.oneTurn([96,97],{}));
 assert.ok(worker.oneTurn([111,113],{112:'A'}));
 assert.ok(worker.oneTurn([96,97],{112:'A'}));
 assert.ok(!worker.oneTurn([111,127],{112:'A'}));
 assert.ok(!worker.oneTurn([111,114],{112:'A'}));
 assert.ok(!worker.oneTurn([110,111,112,113,114,115,116,117],{}));
 assert.ok(!worker.oneTurn([120],{119:'A'}));
 assert.deepEqual(worker.lineThrough({119:'A',121:'B'},120,1),[120,121]);
});

function washedFace(){
 // An isolated V below BYL, with an N beside the missing square.
 return {cells:{82:'B',97:'Y',111:'U',112:'L',126:'N',142:'V'},
  bridges:[{gap:127,end:142}],blanks:[]};
}
test('an isolated letter and two uniquely agreeing Danish words suggest a physical blank',async()=>{
 const previous={111:'U',112:'L',126:'N'};
 const view=washedFace();
 view.cells[112]='E'; // the saved L is authoritative
 assert.equal(await worker.bridgeBlank(view,previous,1),'I');
 assert.equal(view.cells[127],'?');
 assert.equal(view.inferred,127);
 assert.deepEqual(view.blanks,[127]);
 assert.deepEqual(previous,{111:'U',112:'L',126:'N'});
});

test('a gap cannot be filled on word frequency, geometry or glare alone',async()=>{
 const refuse=async(edit,previous={},used=0)=>{
  const view=washedFace();edit(view);
  const before=structuredClone(view);
  assert.equal(await worker.bridgeBlank(view,previous,used),undefined);
  assert.deepEqual(view,before);
 };
 await refuse(v=>v.bridges=[]);
 await refuse(v=>v.bridges.push({gap:113,end:114}));
 await refuse(v=>delete v.cells[126]); // just one word
 await refuse(v=>{delete v.cells[82];delete v.cells[97];v.cells[112]='F';v.cells[142]='T'}); // FIT or FUT
 await refuse(v=>v.cells[126]='?');
 await refuse(v=>v.cells[127]='A');
 await refuse(v=>v.cells[141]='O'); // a second route already connects V
 await refuse(v=>v.cells[113]='S',{111:'U',112:'L',126:'N'}); // two axes
 await refuse(()=>{},{127:'I'});
 await refuse(()=>{},{142:'V'});
 await refuse(()=>{}, {},2);
});

// Draw a scene in board space, with a different offset and local rotation
// for each tile. No photos, camera, third-party renderer or word list needed.
function crookedFrame(items,turn=0){
 const width=768,data=new Uint8ClampedArray(width*width*4);
 for(let y=0;y<width;y++)for(let x=0;x<width;x++){
  const i=4*(y*width+x);
  data[i]=data[i+1]=data[i+2]=(x+25)%48<2||(y+25)%48<2?185:63;
  data[i+3]=255;
 }
 for(const [index,letter,dx,dy,degrees,size=1] of items){
  const p=worker.rotateCell(index,turn);
  let u=dx,v=dy;
  for(let i=0;i<turn;i++)[u,v]=[v,-u];
  const cx=48+p%15*48+u,cy=48+Math.floor(p/15)*48+v;
  const angle=(degrees-90*turn)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const start=(3*worker.ABC.indexOf(letter)+size)*1024,mask=masks.subarray(start,start+1024);
  for(let y=-29;y<29;y++)for(let x=-29;x<29;x++){
   const a=(x+.5)*c+(y+.5)*s,b=(y+.5)*c-(x+.5)*s;
   if(Math.max(Math.abs(a),Math.abs(b))>=20)continue;
   const ink=Math.abs(a-14)<1.4&&b>9&&b<15?145:worker.sample(mask,32,32,15.5+a,15.5+b);
   const i=4*((cy+y)*width+cx+x);
   data[i]=data[i+1]=data[i+2]=230-.72*ink;
  }
 }
 const frame={data,width,height:width};
 frame.gray=worker.luminance(frame);
 return frame;
}
function crookedRead(items,previous={},turn=0){
 const frame=crookedFrame(items,turn);
 const m=[48,0,23.5,0,48,23.5,0,0,1];
 const reading=worker.readFaces(frame,{m},false,undefined,previous);
 return reading.views[reading.best]?.cells;
}

test('the worker reads separate camera pixels and resolves an EL / EL / BI burst',async()=>{
 const previous={112:'S',127:'A',142:'N',157:'D',158:'A',173:'N'};
 const tiles=Object.entries(previous).map(([p,c])=>[Number(p),c,0,0,0]);
 function shot(a,b,tilt){
  const frame=crookedFrame([...tiles,[174,a,0,0,tilt],[189,b,0,0,-tilt]]);
  for(const [x,y] of worker.premium){
   const cx=Math.round(24+x*48),cy=Math.round(24+y*48);
   for(let j=cy-18;j<cy+18;j++)for(let i=cx-18;i<cx+18;i++)
    frame.data.set([210,42,38,255],4*(j*frame.width+i));
  }
  return frame;
 }
 const first=shot('E','L',2),second=shot('E','L',-1),last=shot('B','I',0);
 const lock={m:[48,0,23.5,0,48,23.5,0,0,1],path:'bright',confidence:1,width:768,height:768};
 const single=await worker.analyseFrame(last,previous,false,false,lock);
 assert.equal(single.trace,undefined);
 const cells=r=>r.views[r.selected].cells;
 assert.ok(single.ready);
 assert.deepEqual(cells(single),{...previous,174:'B',189:'I'});
 const burst=await worker.analyseFrame(last,previous,false,false,single.calibration,[first,second],0,[]);
 assert.equal(burst.compared,3);
 assert.equal(burst.consensus,'move');
 assert.deepEqual(cells(burst),{...previous,174:'E',189:'L'});
 assert.deepEqual(burst.trace.map(t=>t.view.cells[174]+t.view.cells[189]),['EL','EL','BI']);
 assert.ok(burst.trace.every(t=>!t.preview));
});

test('diagnostics distinguish skipped frames, individual stills and a failed grid',async()=>{
 const lock=(await worker.analyseFrame(board())).calibration;
 const still=await worker.analyseFrame(board(),{},true,false,null,[],0,[]);
 assert.deepEqual(still.trace.map(t=>t.status),['read']);
 const stable=await worker.analyseFrame(board(),{},false,false,lock,[board(),board()],0,[]);
 assert.deepEqual(stable.trace.map(t=>t.status),['unused','read','read']);
 assert.equal(stable.consensus,'unchanged');
 const failed=await worker.analyseFrame(board({extraRow:true}),{},false,false,null,[],0,[]);
 assert.equal(failed.reason,'extent');
 assert.deepEqual(failed.trace,[]);
});

test('a tilted H8 still anchors an off-centre opening in every orientation',()=>{
 const items=[[112,'M',-14,0,-17,1],[127,'E',-12,0,17,2],[142,'N',-14,0,-17,0]];
 for(let k=0;k<4;k++)assert.deepEqual(crookedRead(items,{},k),{112:'M',127:'E',142:'N'});
});
test('orientation uses the whole word and tilted A does not acquire a ring',()=>{
 assert.deepEqual(crookedRead([[110,'B',1,-1,-2,2],[111,'R',-1,-3,-12,0],[112,'O',1,-3,-11,0]]),
  {110:'B',111:'R',112:'O'});
 assert.deepEqual(crookedRead([[110,'V',1,9,0,2],[111,'A',0,11,-7,2],[112,'N',-2,9,-11],[113,'D',1,10,13]]),
  {110:'V',111:'A',112:'N',113:'D'});
 assert.deepEqual(crookedRead([[112,'N',2,1,-6],[113,'Å',-1,4,7]]),{112:'N',113:'Å'});
});
test('a previous word anchors a tilted crossing even with a hidden centre tile',()=>{
 const saved={82:'B',97:'Y',112:'L',127:'I',142:'V'};
 const cells=crookedRead([[82,'B',0,0,0],[97,'Y',0,0,0],[127,'I',0,0,0],[142,'V',0,0,0],
  [113,'U',0,-12,-17],[114,'N',0,-12,17,2],[115,'T',0,-14,-17,0]],saved,1);
 assert.deepEqual({...cells,...saved},{...saved,113:'U',114:'N',115:'T'});
});

test('block extrema equal a clipped square window, including partial edge blocks',()=>{
 for(const [w,h,r] of [[1,6,2],[5,11,0],[7,4,3],[35,28,8],[42,37,2]]){
  const image=Uint8Array.from({length:w*h},(_,i)=>(i*613+i*i*31+19)&255);
  for(const maximum of [true,false]){
   const actual=worker.extreme(image,w,h,r,maximum);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let ref=maximum?0:255;
    for(let v=Math.max(0,y-r);v<=Math.min(h-1,y+r);v++)
     for(let u=Math.max(0,x-r);u<=Math.min(w-1,x+r);u++)
      ref=(maximum?Math.max:Math.min)(ref,image[v*w+u]);
    assert.equal(actual[y*w+x],ref);
   }
  }
 }
});

test('history verifies only visible prior tiles, even after turning the board',()=>{
 const previous={112:'S',127:'A',142:'N',157:'D',158:'A',173:'N'};
 const items=Object.entries(previous).filter(([p])=>p!=='142').map(([p,c])=>[+p,c,0,0,0]);
 items.push([174,'E',-1,2,4],[189,'L',2,1,-6]);
 const m=[48,0,23.5,0,48,23.5,0,0,1];
 for(let k=0;k<4;k++){
  const reading=worker.readFaces(crookedFrame(items,k),{m},false,undefined,previous);
  assert.equal(reading.best,(4-k)%4);
  const {verified,cells}=reading.views[reading.best];
  assert.ok(verified.length>=3);
  assert.ok(verified.every(p=>previous[p]&&previous[p]===cells[p]));
  assert.equal(cells[142],undefined);
  assert.deepEqual({...previous,...cells},{...previous,174:'E',189:'L'});
 }
 const weak=worker.readFaces(crookedFrame(items),{m},false,undefined,{112:'S',127:'A'});
 assert.ok(weak.views.every(v=>!v.verified.length));
});

test('a failed companion worker retries the same pixels locally and stays disabled',async()=>{
 let starts=0,stops=0;
 class BrokenWorker{
  constructor(){starts++}
  postMessage(){queueMicrotask(()=>this.onerror({preventDefault(){}}))}
  terminate(){stops++}
 }
 const self={location:{protocol:'blob:',href:'blob:test'},navigator:{hardwareConcurrency:4}};
 const analyse=new Function('self','Worker',source+';return analyseFrame')(self,BrokenWorker);
 const lock=(await worker.analyseFrame(board())).calibration;
 for(let i=0;i<2;i++){
  const result=await analyse(board(),{},false,false,lock,[board(),board()],0,[]);
  assert.equal(result.parallel,false);
  assert.equal(result.consensus,'unchanged');
  assert.deepEqual(result.trace.map(t=>t.status),['unused','read','read']);
 }
 assert.equal(starts,1);assert.equal(stops,1);
});
