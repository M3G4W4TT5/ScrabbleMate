// Each request owns its frames until the read finishes. No storage or network.
function describeGrid(frame,result){
 const {width,height}=frame,{m,values,support,counts,path,confidence,votes}=result;
 if(!m)return {detected:false,ready:false,confidence:0,reason:result.reason};
 const inside=([x,y])=>x>=0&&x<width&&y>=0&&y<height;
 const point=(x,y)=>project(m,x,y);
 const line=(axis,n,k)=>values[axis*540+(n+1)*30+k];
 const boundary=corners.map(([x,y])=>{
  const xy=point(x,y);
  const supported=[0,1].every(d=>{
   const samples=range(3,i=>line(d,d?y:x,(d?x:y)?29-i:i));
   return samples[0]>.12&&mean(samples)>=.35;
  });
  return {xy,status:!inside(xy)?'outside':supported?'supported':'inferred'};
 });
 const intersections=range(16,y=>range(16,x=>point(x,y)));
 const cells=range(225,i=>{
  const col=i%15,row=Math.floor(i/15);
  const boundary=[[0,0],[1,0],[1,1],[0,1]].map(([x,y])=>intersections[row+y][col+x]);
  const centre=point(col+.5,row+.5);
  const edges=[0,1].flatMap(d=>[0,1].map(j=>{
   const n=(d?row:col)+j,k=2*(d?col:row);
   return (line(d,n,k)+line(d,n,k+1))/2;
  }));
  const flags=[];
  if(!boundary.every(inside))flags.push('cropped');
  if(!inside(centre))flags.push('centre_outside');
  if(edges.filter(v=>v<.18).length>=2)flags.push('weak_edges');
  if(mean(edges)<.28&&inside(centre))flags.push('possible_occlusion');
  return {row,col,boundary,centre,flags};
 });
 const cropped=boundary.some(p=>p.status==='outside');
 // Recovery from internal evidence is useful for stills. During live
 // play, keep asking for a clear view if two whole edge rows/columns
 // are hidden, even if the remaining lattice predicts their location.
 const reason=cropped?'cropped':obscuredEdge(result.inside)?'obscured':null;
 return {detected:true,ready:!reason,reason,confidence,path,corners:boundary,
  diagnostics:{support,counts,votes},boardToImage:m,imageToBoard:inverse(m),intersections,cells};
}
function alignReading({views,best},previous){
 let max=-1,selected=best??0;
 for(let k=0;k<4;k++){
  const cells=views[k].cells;
  let agreement=k===best ? .5 : 0;
  for(const [i,c] of Object.entries(previous))if(cells[i])agreement+=cells[i]===c?3:1;
  if(agreement>max){max=agreement;selected=k}
 }
 return selected;
}
// Use the offline lexicon for new blanks and close optical alternatives.
// Word frequency is never used to change a printed letter.
let dictionary;
async function wordData(){
 async function lines(base64){
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(base64):Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  const decoded=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return (await new Response(decoded).text()).trim().split('\n');
 }
 const [entries,frequencies]=await Promise.all([lines('@@da-cor@@'),lines('@@da-frequency@@')]);
 const words=new Set(entries);
 const counts=new Map(frequencies.map(line=>line.split(/\s+/)));
 return {words,counts};
}
async function getDictionary(){
 try{return await (dictionary??=wordData())}catch{return null}
}
async function inferBlanks(view,previous){
 const pending=view.blanks.filter(i=>!previous[i]),guesses={};
 if(!pending.length||pending.length>2)return guesses;
 const cells={...view.cells,...previous},lines=[];
 for(const p of pending)for(const d of [1,15]){
  const line=lineThrough(cells,p,d);
  if(line.length>1&&!lines.some(a=>a[0]===line[0]&&a[1]===line[1]))lines.push(line);
 }
 if(!lines.length)return guesses;
 const data=await getDictionary();
 if(!data)return guesses;
 const groups=lines.some(line=>pending.every(p=>line.includes(p)))?[pending]:pending.map(p=>[p]);
 for(const group of groups){
  const across=lines.filter(line=>group.some(p=>line.includes(p)));
  if(!across.length)continue;
  const valid=[];
  for(const a of ABC)for(const b of (group.length===2?ABC:' ')){
   const letters=a+b;
   group.forEach((p,j)=>cells[p]=letters[j]);
   const words=across.map(line=>line.map(i=>cells[i]).join(''));
   if(words.every(w=>data.words.has(w)))
    valid.push({letters,weight:Math.min(...words.map(w=>Number(data.counts.get(w)||30)))});
  }
  if(!valid.length)continue;
  const top=valid.sort((a,b)=>b.weight-a.weight)[0];
  group.forEach((p,j)=>{
   const other=valid.find(v=>v.letters[j]!==top.letters[j]);
   if(!other||(across.every(line=>line.length>=5)&&top.weight>=20*other.weight))guesses[p]=top.letters[j];
  });
 }
 return guesses;
}
// The first two steady frames are always needed. Use one extra core when
// available. Keep a local copy so a failed helper can be retried serially.
// The helper only reads faces. Dictionary loading and voting stay here.
let helper,helperBusy=false;
function parallelFaces(frame,m,previous,english,geometry){
 if(helperBusy||helper===null||typeof Worker==='undefined'||
    !(self.navigator?.hardwareConcurrency>=2)||self.location?.protocol!=='blob:')return;
 try{helper??=new Worker(self.location.href)}catch{helper=null;return}
 helperBusy=true;
 return new Promise(resolve=>{
  const timer=setTimeout(()=>finish(null),15000);
  function finish(result){
   clearTimeout(timer);
   helper.onmessage=helper.onerror=helper.onmessageerror=null;
   if(!result){helper.terminate();helper=null}
   helperBusy=false;
   resolve(result);
  }
  helper.onmessage=e=>finish(e.data?.result);
  helper.onerror=helper.onmessageerror=e=>{e.preventDefault();finish(null)};
  try{helper.postMessage({frame,m,previous,english,geometry})}catch{finish(null)}
 });
}
async function readPosition(frame,fit,previous,english,usedBlanks,geometry,parallel,reference){
 const reading=parallel||readFaces(frame,fit,english,geometry,previous);
 const selected=alignReading(reading,previous);
 const view=reading.views[selected];
 compareBoard(reading,selected,previous,reference,usedBlanks);
 if(!english&&selected===reading.best&&!reading.ambiguous)
  await checkAlternatives(view,previous,reading.alternatives);
 delete reading.alternatives;
 const guesses=english?{}:await inferBlanks(view,previous);
 if(!english){
  const letter=await bridgeBlank(view,previous,usedBlanks);
  if(letter)guesses[view.inferred]=letter;
 }
 return {...reading,selected,guesses};
}
async function analyseFrame(frame,previous,allowCrop=false,english=false,lock=null,companions=[],usedBlanks=0,trace,reference){
 const start=performance.now(),tracked=trackedGrid(frame,lock);
 const fit=tracked||locate(frame,english),grid=describeGrid(frame,fit);
 if(grid.ready)grid.calibration=calibration(frame,fit);
 grid.tracked=!!tracked;
 if(trace)grid.trace=trace;
 grid.gridMs=Math.round(performance.now()-start);
 if(!previous||!grid.detected||(!grid.ready&&!allowCrop))return grid;
 const steady=companions.slice(-2).reverse().filter(other=>stablePair(frame,other,fit.m));
 // Optional diagnostics follow capture order, even though OCR runs newest first.
 // Keep the selected letters only, never the large preview buffers.
 if(trace)for(const sample of [...companions,frame])
  trace.push({status:sample===frame||steady.includes(sample)?'unused':'motion'});
 if(companions.length&&!steady.length)return {...grid,ready:false,reason:'motion'};
 async function read(sample,geometry,parallel){
  const result=await readPosition(sample,fit,previous,english,usedBlanks,geometry,parallel,reference);
  if(trace){
   const {selected,views,guesses,ambiguous}=result;
   trace[sample===frame?companions.length:companions.indexOf(sample)]=
    {status:'read',selected,view:views[selected],guesses,ambiguous};
  }
  return result;
 }
 let reading;
 if(steady.length){
  // All stable frames use the same physical grid. Only the transform is
  // shared. Read letters and blanks from each frame's own pixels.
  const geometry={coeff:surfaceFit(frame,fit.m),plane:facePlane(fit.m),burst:true,reference:!!reference};
  const companion=parallelFaces(steady[0],fit.m,previous,english,geometry);
  reading=await compareMoves([frame,...steady],async(sample,index)=>{
   // Spend the full template search on the deciding frame when the two
   // newest readings could not establish a complete move.
   const parallel=index===1&&await companion;
   if(index===1)grid.parallel=!!parallel;
   return read(sample,{...geometry,full:index===2},parallel);
  },previous,english,usedBlanks);
 }else reading=await read(frame);
 const texture=reading.samples?{samples:reading.samples,shift:reading.plane.shift}:undefined;
 delete reading.washed;
 return {...grid,...reading,texture,samples:steady.length+1,ocrMs:Math.round(performance.now()-start-grid.gridMs)};
}
self.onmessage=async({data:{id,frame,previous,allowCrop,english,lock,companions,usedBlanks,trace,m,geometry,reference}})=>{
 try{
  if(geometry){
   const result=readFaces(frame,{m},english,geometry,previous);
   delete result.preview;
   self.postMessage({result});
   return;
  }
  const result=await analyseFrame(frame,previous,allowCrop,english,lock,companions,usedBlanks,trace,reference);
  // Keep the small in-memory board reference, never the full raster.
  delete result.preview;
  self.postMessage({id,result});
  // Use the time between a successful framing check and the first move.
  if(!previous&&result.ready)bank??=makeBank();
 }catch{
  self.postMessage({id,error:true});
 }
};
