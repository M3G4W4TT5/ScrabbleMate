// One 12 x 12 grayscale sample per square, in camera grid order. The
// corrected board and the rotation accepted in review are authoritative.
// Neither the full raster nor the surrounding room needs to survive a scan.
const patchSize=12,area=patchSize**2;
function boardTexture(gray){
 const samples=new Uint8Array(225*area);
 for(let p=0,k=0;p<225;p++){
  const start=(30+48*(p/15|0))*768+30+48*(p%15);
  for(let y=0;y<36;y+=3)for(let x=0;x<36;x+=3){
   const j=start+y*768+x;
   samples[k++]=Math.round((gray[j]+gray[j+1]+gray[j+2]+
    gray[j+768]+gray[j+769]+gray[j+770]+gray[j+1536]+gray[j+1537]+gray[j+1538])/9);
  }
 }
 return samples;
}

function patchChange(before,now,p,rotation){
 const slice=(a,k)=>{
  const i=rotateCell(p,(4-k)%4)*area;
  return rotatePixels(a.subarray(i,i+area),patchSize,k);
 };
 const a=slice(before.samples,before.rotation),b=slice(now,rotation);
 let x=0,y=0,xx=0,yy=0,xy=0;
 for(let i=0;i<area;i++){
  x+=a[i];y+=b[i];xx+=a[i]*a[i];yy+=b[i]*b[i];xy+=a[i]*b[i];
 }
 const old=Math.sqrt(Math.max(0,xx/area-(x/area)**2));
 const current=Math.sqrt(Math.max(0,yy/area-(y/area)**2));
 // Uniform white areas contain no pattern. Never treat them as a match.
 const similarity=Math.min(old,current)<5?0:(xy/area-x*y/(area*area))/(old*current);
 return {old,current,delta:(y-x)/area,similarity};
}

// Remove a single off-axis mark only when the rest is the unique longest
// legal play, and that particular mark was already visible on empty board.
function stationaryOutlier(fresh,prior,uncertain,change){
 if(fresh.length<3||fresh.length>8||oneTurn(fresh,prior))return;
 const options=fresh.filter(p=>oneTurn(fresh.filter(q=>p!==q),prior));
 if(options.length!==1||!uncertain.includes(options[0]))return;
 const p=options[0],{old,current,delta,similarity}=change(p);
 if(similarity>.91&&Math.abs(delta)<22&&Math.abs(old-current)<.4*old)return p;
}

function compareBoard(reading,selected,previous,reference,usedBlanks){
 const {samples,views,washed,plane}=reading,view=views[selected];
 if(!samples||!reference||reading.ambiguous||selected!==reading.best)return;
 // Require recognition of the old board in the selected orientation.
 const matches=Object.keys(previous).filter(i=>view.cells[i]===previous[i]);
 if(matches.length<3)return;
 const change=p=>patchChange(reference,samples,p,selected);
 let fresh=Object.keys(view.cells).map(Number).filter(i=>!previous[i]);
 const out=stationaryOutlier(fresh,previous,view.uncertain,change);
 if(out!==undefined){
  view.suppressed={p:out,letter:view.cells[out]};
  delete view.cells[out];
  view.uncertain=view.uncertain.filter(i=>i!==out);
  view.blanks=view.blanks.filter(i=>i!==out);
  fresh=fresh.filter(p=>p!==out);
 }
 // A washed-out blank on the end of a word has no second neighbour.
 // Require the same perspective, a newly covered textured square and
 // physical coverage on both planes. The blank still has to be assigned.
 if(!washed?.length||usedBlanks>=2||fresh.length>=7||!oneTurn(fresh,previous)||
    view.blanks.some(p=>!previous[p])||reference.rotation!==selected||
    Math.hypot(...plane.shift.map((v,i)=>v-reference.shift[i]))>.04)return;
 const candidates=washed.map(p=>rotateCell(p,selected)).filter(p=>{
  if(previous[p]||view.cells[p]||!adjacent(p).some(q=>fresh.includes(q))||
     !oneTurn([...fresh,p],previous))return false;
  const {old,current,delta}=change(p);
  return old>12&&current<3&&delta>32;
 });
 if(candidates.length!==1)return;
 const p=candidates[0];
 view.cells[p]='?';view.blanks.push(p);view.uncertain.push(p);
}
