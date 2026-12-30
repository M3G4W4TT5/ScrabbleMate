// Port of ocr/field.py. The bundled masks are rendered from DM Sans, never
// from captures. Match at half size first, then retest five letters.
const ABC='ABCDEFGHIJKLMNOPQRSTUVWXYZÆØÅ';
const rotateCell=(p,k)=>{
 for(let j=0;j<k;j++)p=(14-p%15)*15+Math.floor(p/15);
 return p;
};
function rotatePixels(a,n,k){
 k&=3;
 if(!k)return a;
 const out=new a.constructor(a.length);
 const first=[0,n-1,n*n-1,n*(n-1)][k],dx=[1,n,-1,-n][k],dy=[n,-1,-n,1][k];
 for(let row=0,i=0;row<n;row++){
  let j=first+dy*row;
  for(let col=0;col<n;col++,j+=dx)out[i++]=a[j];
 }
 return out;
}
function half(a,n){
 const out=new Float32Array(n*n/4);
 for(let y=0,k=0;y<n;y+=2)for(let x=0;x<n;x+=2){
  const i=y*n+x;out[k++]=(a[i]+a[i+1]+a[i+n]+a[i+n+1])*.25;
 }
 return out;
}
function normalise(a){
 let total=0,square=0;
 for(let i=0;i<a.length;i++)total+=a[i];
 const avg=total/a.length;
 for(let i=0;i<a.length;i++)square+=(a[i]-avg)**2;
 const norm=Math.sqrt(square);
 for(let i=0;i<a.length;i++)a[i]=(a[i]-avg)/norm;
 return a;
}
const faceAngles=[0,-9,9,-18,18];
function makeBank(){
 const masks=Float32Array.from(atob('@@masks@@'),ch=>ch.charCodeAt(0));
 // All 87 masks use the same subpixel sampling coordinates.
 const transforms=[1,.9].map(height=>faceAngles.map(angle=>{
  const a=angle*Math.PI/180,s=Math.sin(a),c=Math.cos(a);
  const offsets=new Uint16Array(1024),dx=new Float64Array(1024),dy=new Float64Array(1024);
  for(let i=0;i<1024;i++){
   const x=i%32-15.5,y=((i>>5)-15.5)/height;
   const u=clip(15.5+c*x-s*y,0,32-1.001),v=clip(15.5+s*x+c*y,0,32-1.001);
   offsets[i]=(v|0)*32+(u|0);dx[i]=u-(u|0);dy[i]=v-(v|0);
  }
  return {offsets,dx,dy};
 }));
 return range(ABC.length,i=>range(3,j=>{
  const start=(i*3+j)*1024,raw=masks.subarray(start,start+1024);
  const variants=transforms.map(row=>row.map(({offsets,dx,dy})=>{
   const out=new Float32Array(1024);
   for(let p=0;p<1024;p++){
    const k=offsets[p],a=dx[p],b=dy[p];
    out[p]=(raw[k]*(1-a)+raw[k+1]*a)*(1-b)+(raw[k+32]*(1-a)+raw[k+33]*a)*b;
   }
   return normalise(out);
  }));
  return {small:normalise(half(raw,32)),variants};
 }));
}
let bank;
// All masks have 16 or 32 columns. Keep the four-product accumulation
// order, but walk a whole 16-pixel strip per iteration in the hot loop.
function correlate(a,t,p,n,size){
 let product=0;
 for(let j=0,k=0;j<size;j++,p+=n-size){
  for(let end=p+size;p<end;p+=16,k+=16){
   product+=a[p]*t[k]+a[p+1]*t[k+1]+a[p+2]*t[k+2]+a[p+3]*t[k+3];
   product+=a[p+4]*t[k+4]+a[p+5]*t[k+5]+a[p+6]*t[k+6]+a[p+7]*t[k+7];
   product+=a[p+8]*t[k+8]+a[p+9]*t[k+9]+a[p+10]*t[k+10]+a[p+11]*t[k+11];
   product+=a[p+12]*t[k+12]+a[p+13]*t[k+13]+a[p+14]*t[k+14]+a[p+15]*t[k+15];
  }
 }
 return product;
}
function matcher(a,n,size,cost){
 // Integral images give a shared normalizer at every possible displacement.
 const stride=n+1,S=new Float64Array(stride*stride),Q=new Float64Array(S.length);
 for(let y=0;y<n;y++){
  let total=0,square=0;
  for(let x=0;x<n;x++){
   const v=a[y*n+x],k=(y+1)*stride+x+1;
   total+=v;square+=v*v;S[k]=S[k-stride]+total;Q[k]=Q[k-stride]+square;
  }
 }
 const edge=n-size,r=edge*.5,width=edge+1;
 const norm=new Float32Array(width*width),penalty=new Float32Array(norm.length);
 for(let y=0,k=0;y<=edge;y++)for(let x=0;x<=edge;x++,k++){
  const i=y*stride+x,j=i+size*stride;
  const total=S[j+size]-S[j]-S[i+size]+S[i];
  const square=Q[j+size]-Q[j]-Q[i+size]+Q[i];
  norm[k]=1/Math.sqrt(Math.max(1,square-total*total/(size*size)));
  penalty[k]=cost*((x-r)**2+(y-r)**2)/(r*r);
 }
 return (t,cx=r,cy=r,radius=r,step=2)=>{
  let score=-Infinity,bx=0,by=0;
  function search(x0,y0,x1,y1,inc){
   for(let y=Math.max(0,y0);y<=Math.min(edge,y1);y+=inc)
    for(let x=Math.max(0,x0);x<=Math.min(edge,x1);x+=inc){
     const product=correlate(a,t,y*n+x,n,size);
     const idx=y*width+x,value=product*norm[idx]-penalty[idx];
     if(value>score){score=value;bx=x;by=y}
    }
  }
  search(cx-radius,cy-radius,cx+radius,cy+radius,step);
  if(step>1)search(bx-1,by-1,bx+1,by+1,1);
  return {score,x:bx,y:by};
 };
}
function coarse(ink,english,burst=false,only,existing=[]){
 const small=half(ink,64);
 function rank(k){
  const match=matcher(rotatePixels(small,32,k),32,16,.09);
  const alphabet=english?bank.slice(0,26):bank;
  // During a burst, locate every letter at the middle size first.
  // Check neighbouring sizes at that location before fine matching.
  if(burst){
   const ranked=alphabet.map((row,j)=>({...match(row[1].small),j})).sort((a,b)=>b.score-a.score);
   return ranked.slice(0,9).map(first=>{
    const {x,y,j}=first;
    const best=[first,match(bank[j][0].small,x,y,2),match(bank[j][2].small,x,y,2)]
     .sort((a,b)=>b.score-a.score)[0];
    return {...best,j};
   }).sort((a,b)=>b.score-a.score);
  }
  return alphabet.map((row,j)=>{
   const best=row.map(t=>match(t.small)).sort((a,b)=>b.score-a.score)[0];
   return {...best,j};
  }).sort((a,b)=>b.score-a.score);
 }
 if(only!==undefined)existing[only]=rank(only);
 else for(let k=0;k<4;k++)existing[k]??=rank(k);
 return existing;
}
function refineLetters(ink,k,ranked){
 const match=matcher(rotatePixels(ink,64,k),64,32,.047);
 return ranked.slice(0,5).map(({j,x,y})=>{
  const scores=[0,1].map(h=>{
   let top=-1;
   for(const t of bank[j])for(const mask of t.variants[h].slice(0,3))
    top=Math.max(top,match(mask,2*x,2*y,4).score);
   return top;
  });
  return {j,score:mean(scores),x:2*x,y:2*y};
 }).sort((a,b)=>b.score-a.score);
}
// When a template match is close, check the actual strokes before the
// contrast compression used for overexposed faces. Coordinates here are
// relative to the 32-pixel glyph window, after compensating for rotation.
function checkStrokes(tile,k,letter){
 const choices=tile.ranks[k];
 const other=letter==='I'?'L':letter==='B'?'E':'B';
 const alternative=choices.find(r=>ABC[r.j]===other);
 if(!alternative||choices[0].score-alternative.score>=.04)return letter;
 const {x,y}=other==='B'?alternative:choices[0];
 const pixels=rotatePixels(tile.pixels,64,k);
 const ink=(i,j)=>Math.max(0,tile.level-pixels[(y+j)*64+x+i]);
 const profile=range(32,i=>mean(range(15,j=>ink(i,j+8))));
 if(letter==='I'){
  // A faint foot attached to the stem distinguishes L from I. Measure
  // close to the stem to avoid the little score printed on the right.
  const peak=Math.max(...profile.slice(4,25)),stem=profile.indexOf(peak,4);
  if(peak<=0||stem>21)return letter;
  const foot=range(28,j=>mean(range(5,i=>ink(stem+6+i,j))));
  if(Math.max(...foot.slice(16))>.15*peak&&Math.max(...foot.slice(0,12))<.08*peak)return 'L';
 }else{
  // B has a second upright. Look for its two enclosed spaces before
  // promoting it over an E or H, even when both stems are clear.
  const left=Math.max(...profile.slice(4,16)),right=Math.max(...profile.slice(18,27));
  const middle=mean(profile.slice(14,18));
  if(letter==='B'&&right<left*.60&&right<=middle)return 'E';
  if(other==='B'&&right>left*.65&&middle<Math.min(left,right)*.65){
   const centre=range(30,j=>mean(range(6,i=>ink(13+i,j))));
   const bars=[4,13,22].map(y=>Math.max(...centre.slice(y,y+6)));
   const gaps=[10,18].map(y=>Math.min(...centre.slice(y,y+4)));
   if(Math.min(...bars)>.2*left&&gaps.every((g,i)=>g<.88*Math.min(bars[i],bars[i+1])))return 'B';
  }
 }
 return letter;
}
function ringContrast(gray,p,k,level){
 const pixels=rotatePixels(patch(gray,p,74),74,k).map(v=>Math.min(255,Math.floor(v*123/Math.max(level,1))));
 const ink=pixels.map(v=>clip(120-v,0,100)),match=matcher(ink,74,32,0);
 const best=bank[0].map((t,j)=>({...match(t.variants[0][0]),j})).sort((a,b)=>b.score-a.score)[0];
 const top=best.y+[6,5,3][best.j],cx=best.x+15.5;
 if(top<8)return null;
 const contrast=range(7,y=>{
  const line=range(19,x=>sample(pixels,74,74,cx+x-9,top-8+y));
  return .5*(mean(line.slice(0,5))+mean(line.slice(-5)))-mean(line.slice(6,13));
 });
 return mean(contrast.sort((a,b)=>b-a).slice(0,2));
}
// On Danish tiles A has a narrow 1, Å has a broader 4. In glare an
// isolated patch of ink in the point-value corner can corroborate a
// weak ring. Sample relative to the fitted letter, rejecting long edges.
function printedRing(t,k,signal){
 if(t.level<250||!(signal>0))return false;
 const {x,y}=t.ranks[k][0],pixels=rotatePixels(t.pixels,64,k);
 const contrast=t.level-t.low;
 const washed=contrast<100;
 if(signal<(washed?1.5:10))return false;
 let strongest=0,offset;
 const line=(i,d)=>(pixels[i-d]+pixels[i]+pixels[i+d])/3;
 for(let v=y+28;v<Math.min(59,y+38);v++)for(let u=x+28;u<Math.min(60,x+38);u++){
  const i=v*64+u;
  const surround=Math.min(line(i-4,64),line(i+4,64),line(i-320,1),line(i+320,1));
  const ink=surround-(line(i-64,1)+line(i,1)+line(i+64,1))/3;
  if(ink>strongest){strongest=ink;offset=u-x}
 }
 // A narrow 1 can peak just inside the fitted glyph window. Require
 // ink outside its right edge, separated from both the A and the rim.
 return offset>32&&strongest>Math.max(7,contrast*(washed ? .09 : .36));
}
function patch(gray,p,n=64){
 const first=(48+48*Math.floor(p/15)-n/2)*768+48+48*(p%15)-n/2;
 const out=new Float32Array(n*n);
 for(let i=0;i<n;i++)out.set(gray.subarray(first+i*768,first+i*768+n),i*n);
 return out;
}
function localInk(gray){
 const kernel=range(7,i=>Math.exp(-((i-3)**2)/(2*1.6**2))),scale=sum(kernel);
 const [a,b,c,d]=kernel;
 let smooth=new Float32Array(gray);
 for(const step of [1,768]){
  const dst=new Float32Array(gray.length);
  const pad=3*step,end=dst.length-pad;
  for(let i=pad;i<end;i++)
   dst[i]=(a*smooth[i-pad]+b*smooth[i-2*step]+c*smooth[i-step]+d*smooth[i]+
    c*smooth[i+step]+b*smooth[i+2*step]+a*smooth[i+pad])/scale;
  for(let edge=0;edge<2*pad;edge++){
   const i=edge<pad?edge:end+edge-pad;
   let v=0;
   for(let j=0,p=i-3*step;j<7;j++,p+=step)if(p>=0&&p<smooth.length)v+=kernel[j]*smooth[p];
   dst[i]=v/scale;
  }
  smooth=dst;
 }
 const bg=extreme(extreme(new Uint8ClampedArray(smooth),768,768,8,true),768,768,8,false);
 for(let i=0;i<bg.length;i++)bg[i]=Math.max(0,Math.round(bg[i]-smooth[i]));
 return bg;
}
// The two overlapping windows contain byte luminances. A histogram
// yields the same order statistics without sorting 1,924 pixels per tile.
function quantileAt(hist,index){
 let value=0;
 while(index>=hist[value])index-=hist[value++];
 return value;
}
function tileInfo(gray,data,p){
 const pixels=patch(gray,p),middle=new Uint16Array(256),centre=new Uint16Array(256),color=[0,0,0],rim=[0,0,0,0];
 for(let y=8;y<56;y++)for(let x=8;x<56;x++){
  const v=pixels[y*64+x];
  if(y<14)rim[0]+=v;if(y>=50)rim[1]+=v;if(x<14)rim[2]+=v;if(x>=50)rim[3]+=v;
  if(y>=16&&y<48&&x>=16&&x<48)middle[v]++;
  if(y>=17&&y<47&&x>=17&&x<47)centre[v]++;
  if(y>=21&&y<43&&x>=21&&x<43){
   const i=(768*(16+y+48*Math.floor(p/15))+16+x+48*(p%15))*4;
   for(let j=0;j<3;j++)color[j]+=data[i+j]/484;
  }
 }
 const level=quantileAt(middle,800),contrast=level-quantileAt(middle,102),low=quantileAt(centre,27);
 const flat=low>level*.81&&quantileAt(centre,873)-low<level*.26;
 const edge=Math.min(...rim)/288,brightEdge=Math.max(...rim)/288;
 return {p,pixels,level,contrast,low,flat,edge,brightEdge,chroma:color.map(v=>v/(mean(color)+12)),peak:0};
}
function neighbours(tiles,p){
 return adjacent(p).map(j=>tiles[j]).filter(Boolean);
}
// At a shallow angle a raised tile can project into the next square. Its
// edge can look like an I, or its white side like an unprinted face. Look
// down at the candidate's own grid square before accepting either one.
function coversSquare(frame,m,coeff,t,reference,stock){
 const {p,level,low,peak}=t;
 if(reference<150)return true;
 const x=p%15+.5,y=(p/15|0)+.5,b=basis(x,y);
 const u=x+dot(coeff[0],b),v=y+dot(coeff[1],b);
 const faint=low>.65*level,plain=peak<.68&&faint;
 // Before matching, rule out only clearly uncovered squares. Allow for
 // local exposure changes and leave the colour test to the final pass.
 const threshold=!stock ? .70*Math.min(reference,level) :
  plain ? .85*level : faint ? .80*reference : .70*level;
 const tint=stock?Math.max(0,stock[0]-stock[2]):0;
 let covered=0,warm=0;
 for(let i=0;i<49;i++){
  const [a,c]=project(m,u+(i%7-3)*.10,v+((i/7|0)-3)*.10);
  const channel=k=>sample(frame.data,frame.width,frame.height,a,c,4,k);
  const r=channel(0),g=channel(1),blue=channel(2);
  if(Math.min(r,g,blue)>threshold)covered++;
  if(r-blue>reference*(tint+.05))warm++;
 }
 // The yellow print on a double-word square can be as bright as a
 // white tile. Visible print under a faint mark is evidence of bare board.
 if(!stock)return covered>=22;
 if(faint&&printed[p]===2&&warm>=8)return false;
 return covered>=(plain?30:22);
}
function detectBlanks(tiles,footprint,covered){
 const anchors=tiles.filter(t=>t.peak>.87),printed=tiles.filter(t=>t.peak>.85);
 if(!printed.length)return;
 const anchor=anchors.length?median(anchors.map(t=>t.level)):tiles[112].level;
 const stock=range(3,j=>median(printed.map(t=>t.chroma[j]))),candidates=[],possible=[];
 // Check coverage for all faces first, so a rejected edge can't serve as
 // the second neighbour of a blank earlier in the traversal.
 for(const t of tiles){
  if(t.unseen)continue;
  const {p,level,peak,edge}=t;
  const near=anchors.filter(a=>Math.abs(p%15-a.p%15)<=2&&Math.abs(Math.floor(p/15)-Math.floor(a.p/15))<=2);
  const reference=(sum(near.map(a=>a.level))+2*anchor)/(near.length+2),ratio=level/reference;
  t.shadow=reference>140&&ratio<.86&&edge>.79*level;
  if(covered&&(t.ranks||t.fixed||ratio>.84)&&!covered(t,reference,stock)){
   t.fixed=undefined;
   t.bare=true;t.ranks=undefined;t.peak=0;continue;
  }
  if(level>45&&ratio>.84&&ratio<1.10&&peak<.68)candidates.push({t,reference,ratio});
 }
 for(const {t,reference,ratio} of candidates){
  const {p,level,edge}=t;
  const distance=Math.hypot(...stock.map((v,i)=>v-t.chroma[i]));
  if(distance>=.25)continue;
  // At grazing angles a printed bonus one square away can fill the
  // raised-face window. A real blank must also occupy the square below.
  const washedOut=level>=250&&edge>=.75*level;
  const base=footprint?.(p);
  if(footprint&&base<(washedOut ? .95 : .85)*level)continue;
  // Glare from a raised tile can fill part of the next cell. The
  // shifted windows below can land entirely inside that white patch.
  // In bright light, a blank without a distinct dark edge needs an
  // even centred face. Two printed neighbours can hide the rim of a
  // real blank, but only trust that gap if its own square is covered.
  if(reference>200&&edge>=.75*level){
   if(t.low<.95*level)continue;
   if(t.brightEdge>=.99*level){
    if(!covered||!footprint||washedOut||!t.flat||distance>=.10||base<.95*level)continue;
    const flanked=d=>tiles[p-d]?.peak>.87&&tiles[p+d]?.peak>.87;
    if(!flanked(15)&&!(p%15>0&&p%15<14&&flanked(1)))continue;
   }
  }
  let spread=Infinity;
  for(const a of [13,18,23])for(const b of [13,18,23]){
   let total=0,square=0;
   for(let y=b;y<b+28;y++)for(let x=a;x<a+28;x++){
    const v=t.pixels[y*64+x];total+=v;square+=v*v;
   }
   const avg=total/784;
   spread=Math.min(spread,Math.sqrt(Math.max(0,square/784-avg*avg))/Math.max(1,avg));
  }
  // A displaced blank between printed faces can expose less of the
  // dark rim. Require a close stock match as well as a smooth interior.
  const bridge=distance<.10&&neighbours(tiles,p).filter(a=>a.peak>.85).length>=2;
  if((t.flat||(edge<(bridge ? .60 : .48)*level&&spread<.065))&&(ratio>.93||level<140||edge<.75*level)){
   t.error=spread+.4*(level>=250 ? .25 : Math.abs(ratio-1));possible.push(t);
  }
 }
 for(const t of possible.sort((a,b)=>a.error-b.error).slice(0,2))t.blank=true;
}
// A confirmed tile can be unreadable in this frame and still connect
// the new move to the centre. Require a clear orientation match first.
function confirmedCells(tiles,previous){
 if(!previous||Object.keys(previous).length<2)return;
 const matches=range(4,k=>tiles.filter(t=>{
  const top=t.ranks?.[k][0];
  return top?.score>.78&&ABC[top.j]===previous[rotateCell(t.p,k)];
 }).length);
 const k=matches.indexOf(Math.max(...matches));
 if(matches[k]<Math.max(...matches.filter((_,i)=>i!==k))+2)return;
 return {k,cells:tiles.map(t=>previous[rotateCell(t.p,k)])};
}
function connected(tiles,accept,confirmed){
 const present=t=>confirmed?.cells[t.p]||accept(t);
 if(!present(tiles[112]))return [];
 const queue=[112],seen=new Set(queue);
 for(const p of queue)for(const j of adjacent(p)){
  if(!seen.has(j)&&present(tiles[j])){
   seen.add(j);queue.push(j);
  }
 }
 // Never report an unreadable bridge as an observed letter.
 return queue.map(p=>tiles[p]).filter(accept);
}

// A local shadow across an otherwise well-supported run can suppress
// several letters at once. Require evidence on both sides of the dark
// tile, and independent recognition of one of the plausible templates.
function shadowLink(tiles,t,k,english,axis){
 if(!t.shadow||!(t.ranks?.[k][0].score>.78))return false;
 // A shadow may complete a play, but cannot add a second, unrelated
 // play when two or more clear new letters already establish the line.
 if(axis&&!sameLine([...axis,t.p]))return false;
 const clear=q=>q&&!q.shadow&&(q.fixed||q.ranks?.[k][0].score>.72);
 const p=t.p;
 if(!(p%15>0&&p%15<14&&clear(tiles[p-1])&&clear(tiles[p+1]))&&
    !(clear(tiles[p-15])&&clear(tiles[p+15])))return false;
 const guess=readGlyph(t,k,english,2);
 return guess?.probability>=.8&&t.ranks[k].slice(0,5).some(r=>ABC[r.j]===guess.letter);
}

// A blown-out face can break connectivity even if the next letter is
// legible. Cross at most one featureless square in a straight line. The
// image pass records the gap separately for the board-level check.
function acrossGlare(tiles,placed,k,english,footprint){
 const recovered=[];
 for(const anchor of placed){
  if(anchor.blank||anchor.recovered)continue;
  for(const d of [-1,1,-15,15]){
   const middle=tiles[anchor.p+d],end=tiles[anchor.p+2*d];
   if(!end||Math.abs(end.p%15-anchor.p%15)>2||end.accept!==undefined||end.guided||end.shadow)continue;
   if(middle.bare||!middle.flat||middle.blank||middle.peak>=.68||printed[middle.p])continue;
   if(middle.level<250||middle.low<.95*middle.level||middle.edge<.85*middle.level)continue;
   if(!(end.ranks?.[k][0].score>.84)||footprint(middle.p)<.9*middle.level)continue;
   const guess=readGlyph(end,k,english,2);
   if(!(guess?.probability>=.9)||guess.letter!==ABC[end.ranks[k][0].j])continue;
   end.ranks[k]=refineLetters(end.ink,k,end.ranks[k]);
   end.accept=false;
   if(end.ranks[k][0].score<.82||ABC[end.ranks[k][0].j]!==guess.letter)continue;
   end.recovered=true;
   end.gap=middle.p;
   recovered.push(end);
  }
 }
 return recovered;
}

// Follow potential connections from H8 and the saved board
// before spending time matching the whole template bank. Include all
// possible orientations, faint faces, blank candidates and glare bridges.
function scanReachable(tiles,previous,inspect,aligned){
 const anchors=new Set([112]);
 if(aligned)aligned.cells.forEach((c,p)=>{if(c)anchors.add(p)});
 else for(const p of Object.keys(previous))for(let k=0;k<4;k++)anchors.add(rotateCell(+p,k));
 const queue=new Set(anchors);
 for(const p of queue){
  const t=tiles[p];
  inspect(t);
  if(anchors.has(p)||t.peak>=.55||t.flat||t.edge<.60*t.level)
   for(const i of adjacent(p))queue.add(i);
 }
 for(const t of tiles)if(!queue.has(t.p))t.unseen=true;
}

// A confirmed letter has one expected mask. Test it directly under each
// rotation. This is recomputed independently for each frame, so moving or
// rotating the board cannot reuse a stale orientation or a stale image.
function matchHistory(tiles,previous,ink){
 const prior=Object.keys(previous).map(Number);
 if(prior.length<3)return;
 const rotations=range(4,k=>{
  const hits=[];
  for(const p of prior){
   const t=tiles[rotateCell(p,(4-k)%4)],c=previous[p],j=ABC.indexOf(c);
   if(j<0||!ink(t))continue;
   const match=matcher(rotatePixels(half(t.ink,64),32,k),32,16,.09);
   const {score}=match(bank[j][1].small);
   if(score>.78)hits.push({t,c,score});
  }
  return {k,hits};
 }).sort((a,b)=>b.hits.length-a.hits.length);
 const {k,hits}=rotations[0];
 if(hits.length<prior.length*.5||hits.length-rotations[1].hits.length<Math.max(2,prior.length*.15))return;
 for(const {t,c,score} of hits){t.fixed=c;t.peak=score}
 return {k,cells:tiles.map(t=>previous[rotateCell(t.p,k)]),level:median(hits.map(a=>a.t.level))};
}

// Companion frames already have a fitted grid. Only a few footprint
// samples need full-resolution luma, so avoid converting the entire image.
// Round each source pixel before interpolation, just as luminance() does.
function surfaceLight(frame,x,y){
 const {width:w,height:h,data,gray}=frame;
 if(gray){
  const light=sample(gray,w,h,x,y);
  return frame.inverted?255-light:light;
 }
 x=clip(x,0,w-1.001);y=clip(y,0,h-1.001);
 const u=x|0,v=y|0,a=x-u,b=y-v,i=(v*w+u)*4,j=i+w*4;
 const luma=p=>(4899*data[p]+9617*data[p+1]+1868*data[p+2]+8192)>>14;
 return (luma(i)*(1-a)+luma(i+4)*a)*(1-b)+(luma(j)*(1-a)+luma(j+4)*a)*b;
}

function readFaces(frame,{m},english=false,geometry,previous={}){
 bank??=makeBank();
 const coeff=geometry?.coeff??surfaceFit(frame,m),plane=geometry?.plane??facePlane(m);
 const quick=geometry&&!geometry.full;
 const preview=raster(frame,m,coeff,plane);
 const gray=luminance(preview),tiles=range(225,p=>tileInfo(gray,preview.data,p));
 let local;
 const grazing=Math.hypot(...plane.shift)>.35;
 function ink(t){
  if(t.ink)return t.ink;
  const clipped=t.level>=250;
  const good=!clipped&&t.level>clip(tiles[112].level*.54,38,85)&&t.contrast>Math.max(16,t.level*.27);
  // A clipped face loses the thinner parts of the print. Look for
  // weaker strokes only when even the darkest rim is bright.
  const minContrast=clipped&&t.edge>=.75*t.level ? .14 : .22;
  t.faint=!good&&t.level>70&&t.level-t.low>t.level*minContrast;
  if(!good&&!t.faint)return;
  const values=t.faint?patch(local??=localInk(gray),t.p):new Float32Array(t.pixels.length);
  if(!t.faint)for(let i=0;i<values.length;i++)values[i]=Math.max(0,t.level-t.pixels[i]);
  // Compress local ink intensity so a few dark strokes don't dominate.
  if(clipped)for(let i=0;i<values.length;i++)values[i]=Math.sqrt(values[i]);
  return t.ink=values;
 }
 const aligned=matchHistory(tiles,previous,ink);
 function inspect(t){
  if(t.fixed||!ink(t))return;
  if(aligned&&grazing&&aligned.level>=180&&!coversSquare(frame,m,coeff,t,aligned.level))return;
  // When the saved board fixes the orientation, only this rotation can
  // supply a letter. Keep the complete mask search for that orientation.
  t.ranks=coarse(t.ink,english,quick,aligned?.k);
  t.peak=aligned?t.ranks[aligned.k][0].score:Math.max(...t.ranks.map(r=>r[0].score));
 }
 if(quick||aligned||!Object.keys(previous).length)scanReachable(tiles,previous,inspect,aligned);
 else tiles.forEach(inspect);
 const footprint=p=>{
  const x=p%15+.5,y=Math.floor(p/15)+.5,b=basis(x,y);
  const u=x+dot(coeff[0],b),v=y+dot(coeff[1],b);
  return median(range(25,i=>{
   const [sx,sy]=project(m,u+(i%5-2)*.10,v+(Math.floor(i/5)-2)*.10);
   return surfaceLight(frame,sx,sy);
  }));
 };
 detectBlanks(tiles,grazing?footprint:null,
  grazing?(t,ref,stock)=>coversSquare(frame,m,coeff,t,ref,stock):null);
 const confirmed=aligned||confirmedCells(tiles,previous);
 const seeds=connected(tiles,t=>t.blank||(!t.shadow&&t.peak>.78),confirmed);
 const support=range(4,k=>aligned?+(aligned.k===k):sum(seeds.map(t=>t.blank?0:Math.max(0,t.ranks[k][0].score-.80))));
 const order=[0,1,2,3].sort((a,b)=>support[b]-support[a]);
 let best=confirmed?.k??order[0];
 const margin=(support[best]-support[order[1]])/Math.max(1,seeds.length);
 const ambiguous=!confirmed&&margin<.02;
 const clear=confirmed?seeds.filter(t=>!confirmed.cells[t.p]&&!t.blank&&t.ranks[best][0].score>.78).map(t=>t.p):[];
 const axis=clear.length>=2&&oneTurn(clear,confirmed.cells)?clear:null;
 for(const t of tiles)if(shadowLink(tiles,t,best,english,axis))t.link=true;
 const eligible=(t,limit)=>t.fixed||t.blank||t.link||(!t.shadow&&t.ranks?.[best][0].score>limit);
 for(const t of connected(tiles,t=>eligible(t,.68),confirmed)){
  if(t.fixed){t.accept=true;continue}
  if(t.blank)continue;
  t.accept=eligible(t,.78);
  t.ranks[best]=refineLetters(t.ink,best,t.ranks[best]);
  t.recovered=!!t.link||(!t.accept&&t.ranks[best][0].score>=(t.faint ? .80 : .85));
  if(!t.accept&&!t.recovered&&t.ranks[best][0].score>=.8){
   const guess=readGlyph(t,best,english);
   t.recovered=guess?.probability>=.9&&guess.letter===ABC[t.ranks[best][0].j];
  }
 }
 // Recover faint links supported by two clear neighbours and an
 // unambiguous fine match. Keep them flagged in every reading.
 for(const t of tiles)if(t.faint&&t.accept===false&&!t.recovered){
  const [a,b]=t.ranks[best];
  t.recovered=a.score>=.78&&a.score-b.score>=.04&&neighbours(tiles,t.p).filter(v=>v.accept).length>=2;
 }
 const placed=support[best]?connected(tiles,t=>t.blank||t.accept||t.recovered,confirmed):[];
 if(confirmed||!previous||!Object.keys(previous).length)
  best=readTurn(tiles,placed,confirmed,best,margin<.04,english);
 placed.push(...acrossGlare(tiles,placed,best,english,footprint));
 // Fill alternate views only for proposed tiles. Already verified tiles
 // stay on the saved board when the player rotates the suggestion.
 if(aligned)for(const t of placed)if(!t.fixed&&!t.blank)
  coarse(t.ink,english,quick,undefined,t.ranks);
 const alternatives={};
 const views=range(4,k=>{
  const cells={},blanks=[],uncertain=[],bridges=[],verified=[];
  for(const t of placed){
   const p=rotateCell(t.p,k);
   if(t.fixed){
    if(k===best){cells[p]=t.fixed;verified.push(p)}
    continue;
   }
   if(t.gap!==undefined&&k===best)bridges.push({gap:rotateCell(t.gap,k),end:p});
   if(t.blank){cells[p]='?';blanks.push(p);continue}
   if(t.guided&&k===best){cells[p]=t.guided;uncertain.push(p);continue}
   const [first,second]=t.ranks[k];
   let c=first.score>=.68?ABC[first.j]:'?',doubt=t.recovered||first.score<.8||first.score-second.score<.04;
   // Consult the raw strokes for close matches. Keep the existing
   // template decision and stroke checks when the network is unsure.
   const guess=k===best&&(doubt||c==='A')?readGlyph(t,k,english):null;
   if(guess?.probability>=.72)c=guess.letter;
   else if(k===best&&doubt&&'BEHI'.includes(c))c=checkStrokes(t,k,c);
   if(k===best&&grazing&&!previous[p]&&t.level>=247&&t.low>t.level*.53&&
      first.score>=.78&&c!=='?'&&c!=='Å'){
    const glare=glareGlyph(t,k,c,english);
    if(glare.letter!==c){c=glare.letter;doubt=true}
    if(glare.alternatives?.length)alternatives[p]=glare.alternatives;
   }
   if(!english&&c==='A'){
    const signal=ringContrast(gray,t.p,k,t.level);
    // On a shifted or tilted tile the rim can resemble the ring. A
    // clear template and classifier agreement outweigh this edge cue.
    const plain=guess?.letter==='A'&&guess.probability>=.9;
    const clear=plain&&first.score>.9&&first.score-second.score>.06;
    // Weak score evidence needs corroboration in a desktop burst.
    // Single photos retain the stricter direct ring test.
    const ring=geometry?.burst&&grazing&&k===best&&printedRing(t,k,signal);
    if(ring||(!clear&&signal>=(plain&&t.level>=250?22:16)))c='Å';
    if(ring)doubt=true;
    if(signal===null||signal>=10)doubt=true;
   }
   cells[p]=c;if(doubt)uncertain.push(p);
  }
  return {cells,blanks,uncertain,bridges,verified};
 });
 const samples=geometry?.burst?boardTexture(gray):undefined;
 const washed=geometry?.reference?tiles.filter(t=>
  !t.bare&&t.flat&&t.low>=247&&t.level>=250&&t.edge>=.75*t.level&&
  t.peak<.68&&footprint(t.p)>=246).map(t=>t.p):undefined;
 return {preview:preview.data,coeff,plane,best:placed.length?best:null,views,ambiguous,samples,washed,alternatives};
}
