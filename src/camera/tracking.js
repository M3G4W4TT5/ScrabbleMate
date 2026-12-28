// A desktop camera stays put between turns. Keep only the geometry, never
// a reference photo. Still images and phone captures always start fresh.
function calibration({width,height},{m,path,gain=1,confidence}){
 return {width,height,m,path,gain,confidence};
}

function obscuredEdge(inside){
 return inside.some(lines=>[lines.slice(0,3),lines.slice(-3)]
  .some(edge=>edge.every(strength=>strength<.12)));
}

function trackedGrid(frame,lock){
 if(!lock||frame.width!==lock.width||frame.height!==lock.height)return;
 const {m,path,gain,confidence}=lock;
 frame.locked=true;
 frame.inverted=path==='blue-dark';
 frame.gray=luminance(frame);
 if(frame.inverted)frame.gray=frame.gray.map(v=>255-v);
 const fit=evidence(frame,m,gain,path==='dense');
 if(Math.min(...fit.support)<.28||Math.min(...fit.counts)<10)return;
 // Tracking omits the perimeter. If the two adjacent lines are weak,
 // re-detect with full edge evidence before declaring the board hidden.
 if(obscuredEdge(fit.inside))return;

 // A whole-cell movement can still line up the internal rulings. Check
 // the premium pattern in board coordinates before trusting that fit.
 const blue=path.startsWith('blue');
 let marks=0;
 for(const [x,y] of premium){
  let hits=0;
  for(const dx of [-.22,0,.22])for(const dy of [-.22,0,.22]){
   const [u,v]=project(m,x+dx,y+dy);
   const channel=c=>sample(frame.data,frame.width,frame.height,u,v,4,c);
   const ink=channel(blue?2:0);
   if(ink>channel(1)+15&&ink>channel(blue?0:2)+6)hits++;
  }
  if(hits>=3)marks++;
 }
 if(marks<4&&!verifyLayout(chromaLayout(frame,m)))return;
 return {...fit,path,gain,confidence:Math.min(confidence,...fit.support.map(v=>v/.65))};
}

// Compare the playing area only. Isolated sensor noise is common in dim
// rooms. A moving hand or a tile being placed changes entire patches.
function stablePair(a,b,m){
 if(a.width!==b.width||a.height!==b.height)return false;
 let changed=0;
 for(let row=0;row<15;row++)for(let col=0;col<15;col++){
  let diff=0;
  for(let i=0;i<16;i++){
   const [x,y]=project(m,col+(i%4+.5)/4,row+(Math.floor(i/4)+.5)/4);
   const p=(Math.floor(y)*a.width+Math.floor(x))*4;
   const light=f=>f.data[p]+2*f.data[p+1]+f.data[p+2];
   diff+=Math.abs(light(a)-light(b))/64;
  }
  if(diff>60||(diff>30&&++changed>=3))return false;
 }
 return true;
}

// Pool the same projected samples, then run the expensive template bank
// once. Three frames suppress a transient outlier with the median.
function combineFrames(preview,companions,m,coeff,plane){
 const dst=preview.data;
 const a=raster(companions[0],m,coeff,plane).data;
 if(companions.length===1){
  for(let i=0;i<dst.length;i++)dst[i]=(dst[i]+a[i])*.5;
  return;
 }
 const b=raster(companions[1],m,coeff,plane).data;
 for(let i=0;i<dst.length;i++)dst[i]=clip(dst[i],Math.min(a[i],b[i]),Math.max(a[i],b[i]));
}
