// Run the actual inline worker from the built, standalone app.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const source=html.match(/<script type="text\/plain" id="readerSource">([\s\S]+?)<\/script>/)[1];
const worker=new Function('self',source+`
return {analyseFrame,stablePair,checkStrokes,rotatePixels,detectBlanks,
 confirmedCells,connected,ABC,premium}`)({});

function board({rim=false,extraRow=false,offset=0,background=36,hand=false}={}){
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
  rect(left,top+i*cell-1,420,3,235);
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

test('one disturbed frame is dropped without discarding a steady pair',async()=>{
 const a=board(),b=board({background:250}),hand=board({hand:true});
 const lock=(await worker.analyseFrame(a)).calibration;
 const result=await worker.analyseFrame(a,{},false,false,lock,[hand,b]);
 assert.equal(result.ready,true);
 assert.equal(result.samples,2);
 assert.deepEqual(result.views[result.selected].cells,{});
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
