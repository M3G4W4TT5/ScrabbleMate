// Covered premium squares late in a game. Recover an unnumbered lattice
// from compact cell interiors, then verify the entire printed pattern.
function cellCandidates(frame,scale){
 const w=Math.floor(frame.width/scale),h=Math.floor(frame.height/scale);
 const gray=new Uint8Array(w*h);
 for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
  let total=0;
  for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++)
   total+=frame.gray[(y*scale+dy)*frame.width+x*scale+dx];
  gray[i]=Math.round(total/(scale*scale));
 }
 const lo=extreme(gray,w,h,6,false),hi=extreme(gray,w,h,6,true);
 const mask=gray.map((v,i)=>+(2*v<lo[i]+hi[i]));
 const points=[];
 components(extreme(extreme(mask,w,h,1,false),w,h,1,true),w,h,false,(q,n)=>{
  if(n<20||n>(Math.max(w,h)/10)**2)return;
  let sx=0,sy=0,xx=0,yy=0,xy=0;
  for(let j=0;j<n;j++){
   const x=q[j]%w,y=q[j]/w|0;
   sx+=x;sy+=y;xx+=x*x;xy+=x*y;yy+=y*y;
  }
  sx/=n;sy/=n;xx=12*(xx/n-sx*sx)+1;yy=12*(yy/n-sy*sy)+1;xy=12*(xy/n-sx*sy);
  const area=Math.sqrt(xx*yy-xy*xy);
  if(n>.76*area&&xx+yy<4.4*area)points.push({x:sx,y:sy,xx,xy,yy,area});
 });
 return points;
}
function latticeStarts(points){
 const starts=[];
 for(const p of points){
  const near=[];
  for(const other of points){
   const x=other.x-p.x,y=other.y-p.y;
   // Whiten offsets using the covariance of this cell.
   const u=x/Math.sqrt(p.xx),v=(p.xx*y-p.xy*x)/(p.area*Math.sqrt(p.xx));
   const len=Math.hypot(u,v);
   if(len>.95&&len<1.8)near.push({x,y,u,v,len});
  }
  for(let j=0;j<near.length;j++)for(let k=0;k<j;k++){
   let a=near[j],b=near[k];
   if(Math.abs(a.u*b.u+a.v*b.v)>.22*a.len*b.len)continue;
   if(a.x*b.y<a.y*b.x)[a,b]=[b,a];
   starts.push([a.x,b.x,p.x,a.y,b.y,p.y,0,0,1]);
  }
 }
 return starts;
}
function grow(points,m){
 let grid;
 for(const radius of [3,5,8,12,15,15]){
  if(!(det(m)>1e-8))return null;
  const inv=inverse(m),rows=[],targets=[],weights=[];
  grid=[];
  for(const {x,y} of points){
   const [u,v]=project(inv,x,y),a=Math.round(u),b=Math.round(v);
   const dist=(u-a)**2+(v-b)**2;
   if(dist<.21**2&&Math.max(Math.abs(a),Math.abs(b))<=radius){
    rows.push([a,b,1,0,0,0,-a*x,-b*x],[0,0,0,a,b,1,-a*y,-b*y]);
    targets.push(x,y);weights.push(1,1);
    grid.push([a,b]);
   }
  }
  if(grid.length<7)return null;
  // A bounded reweighted fit replaces OpenCV's randomized consensus.
  for(let k=0;k<3;k++){
   m=[...fit(rows,targets,weights,1e-8),1];
   grid.forEach(([a,b],i)=>{
    const [x,y]=project(m,a,b);
    const error=(x-targets[2*i])**2+(y-targets[2*i+1])**2;
    weights[2*i]=weights[2*i+1]=1/(1+(error/4)**2);
   });
  }
  grid=grid.filter((p,i)=>weights[i*2]>.5);
 }
 return {m,grid};
}
function warmth({data,width:w,height:h},m,x,y){
 const values=[];
 for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
  const [u,v]=project(m,x+i*.25,y+j*.25);
  if(!(u>=0&&u<w&&v>=0&&v<h)){values.push(0);continue}
  values.push(sample(data,w,h,u,v,4)-.5*(sample(data,w,h,u,v,4,1)+sample(data,w,h,u,v,4,2)));
 }
 return clip((median(values)+10)/16);
}
const printed=range(225,i=>{
 const x=Math.abs(i%15-7),y=Math.abs((i/15|0)-7),a=Math.min(x,y),b=Math.max(x,y);
 if(b===7&&(a===0||a===7))return 1;
 if(a===b&&a>=3&&a<=6)return 2;
 if(a===2&&(b===6||b===2))return 3;
 if((a===4&&b===7)||(a===1&&b===5)||(a===0&&b===4)||(a===1&&b===1))return 4;
 return 0;
});
function latticeWindow(frame,{m,grid},scale){
 const x0=Math.round(median(grid.map(p=>p[0])))-14,y0=Math.round(median(grid.map(p=>p[1])))-14;
 const base=multiply([scale,0,(scale-1)/2,0,scale,(scale-1)/2,0,0,1],m);
 const warm=range(29*29,i=>warmth(frame,base,x0+i%29,y0+Math.floor(i/29)));
 let best=null,high=-Infinity;
 for(let y=0;y<15;y++)for(let x=0;x<15;x++){
  const a=x0+x,b=y0+y;
  if(grid.filter(([u,v])=>u>=a&&u<=a+14&&v>=b&&v<=b+14).length<Math.max(18,.75*grid.length))continue;
  const seed=multiply(base,[1,0,a-.5,0,1,b-.5,0,0,1]);
  if(!validDepth(seed))continue;
  let score=0;
  for(let j=0;j<225;j++)score+=(+!!printed[j]-60/225)*warm[(y+Math.floor(j/15))*29+x+j%15];
  if(score>high){high=score;best=seed}
 }
 return best;
}
function chromaLayout({data,width:w,height:h},m){
 const colors=range(225,i=>{
  const color=range(3,k=>median(range(9,j=>{
   const [u,v]=project(m,i%15+.25+(j%3)*.25,Math.floor(i/15)+.25+Math.floor(j/3)*.25);
   return sample(data,w,h,u,v,4,k);
  })));
  return color.map(a=>a/(mean(color)+20));
 });
 const typical=range(3,k=>median(colors.filter((c,i)=>!printed[i]).map(c=>c[k])));
 return colors.map(c=>clip((Math.hypot(...c.map((v,k)=>v-typical[k]))-.10)/.30));
}
function verifyLayout(warm){
 const average=k=>mean(warm.filter((_,i)=>printed[i]===k)),background=average(0);
 const score=mean(warm.filter((_,i)=>printed[i])),lift=score-background;
 let other=0;
 for(let k=1;k<225;k++){
  let total=0;
  for(let i=0;i<225;i++)if(printed[i])
   total+=warm[(i%15+k%15)%15+15*((Math.floor(i/15)+Math.floor(k/15))%15)];
  other=Math.max(other,total/60);
 }
 const margin=score-other;
 if(lift<.26||margin<.05||[1,2,3,4].filter(k=>average(k)-background>.20).length<3)return 0;
 return Math.min(1,lift/.7,margin/.2);
}
function denseGrid(frame){
 const scale=Math.max(1,Math.round(Math.max(frame.width,frame.height)/800));
 const first=searchLattice(frame,scale);
 if(first.m||scale<2||first.reason!=="lines")return first;
 return searchLattice(frame,scale+1);
}
function searchLattice(frame,scale){
 const points=cellCandidates(frame,scale);
 if(points.length<18||points.length>500)return {reason:'pattern'};
 const starts=latticeStarts(points),count=Math.min(64,starts.length);
 const candidates=[];
 for(let j=0;j<count;j++){
  const candidate=grow(points,starts[Math.floor(j*(starts.length-1)/Math.max(count-1,1))]);
  if(candidate&&candidate.grid.length>=18)candidates.push(candidate);
 }
 const tried=[];
 let reason='pattern';
 for(const candidate of candidates.sort((a,b)=>b.grid.length-a.grid.length).slice(0,12)){
  const seed=latticeWindow(frame,candidate,scale);
  if(!seed||tried.some(m=>sameGrid(m,seed)))continue;
  if(tried.length>=4)break;
  tried.push(seed);
  const result=refine(frame,seed,1,true),weak=Math.min(...result.support);
  if(weak<.40||Math.min(...result.counts)<12){reason='lines';continue}
  if(Math.max(...result.outside)>.52||extentError(frame,result,1)){reason='extent';continue}
  const layout=verifyLayout(range(225,i=>warmth(frame,result.m,i%15+.5,Math.floor(i/15)+.5)))
   ||verifyLayout(chromaLayout(frame,result.m));
  if(layout)return {...result,path:'dense',confidence:Math.min(weak/.8,layout)};
 }
 return {reason};
}
