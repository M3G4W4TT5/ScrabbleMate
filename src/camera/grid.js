// Danish board registration. Homographies are row-major, in cell and source
// pixel coordinates. See geometry/detector.py for the reference estimator.
'use strict';
const range=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const clip=(x,l=0,h=1)=>Math.max(l,Math.min(x,h));
const sum=a=>a.reduce((s,x)=>s+x,0);
const mean=a=>sum(a)/a.length;
function median(a){
 const b=a.slice().sort((x,y)=>x-y);
 return (b[(b.length-1)>>1]+b[b.length>>1])/2;
}
const corners=[[0,0],[15,0],[15,15],[0,15]];
const premium=[];
for(const y of [1.5,5.5,9.5,13.5])for(const x of [1.5,5.5,9.5,13.5])
 if(x===5.5||x===9.5||y===5.5||y===9.5)premium.push([x,y]);

function project(m,x,y){
 const z=m[6]*x+m[7]*y+m[8];
 return [(m[0]*x+m[1]*y+m[2])/z,(m[3]*x+m[4]*y+m[5])/z];
}
function multiply(a,b){
 const c=Array(9);
 for(let i=0;i<9;i+=3)for(let j=0;j<3;j++)
  c[i+j]=a[i]*b[j]+a[i+1]*b[j+3]+a[i+2]*b[j+6];
 return c;
}
function det([a,b,c,d,e,f,g,h,i]){return a*(e*i-f*h)+b*(f*g-d*i)+c*(d*h-e*g)}
function inverse(m){
 const [a,b,c,d,e,f,g,h,i]=m,k=det(m);
 return [e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d].map(x=>x/k);
}
// Positive definite regularised normal equations for small weighted fits.
function fit(rows,targets,weights,ridge){
 const n=rows[0].length,a=range(n,()=>new Float64Array(n+1));
 for(let k=0;k<rows.length;k++){
  const r=rows[k],w=weights[k];
  if(!w)continue;
  for(let i=0;i<n;i++){
   const v=r[i]*w;
   if(!v)continue;
   for(let j=0;j<=i;j++)a[i][j]+=v*r[j];
   a[i][n]+=v*targets[k];
  }
 }
 for(let i=0;i<n;i++){
  a[i][i]+=ridge;
  for(let j=i+1;j<n;j++)a[i][j]=a[j][i];
 }
 for(let i=0;i<n;i++){
  const q=a[i][i];
  for(let j=i;j<=n;j++)a[i][j]/=q;
  for(let k=0;k<n;k++)if(k!==i){
   const f=a[k][i];
   for(let j=i;j<=n;j++)a[k][j]-=f*a[i][j];
  }
 }
 return a.map(row=>row[n]);
}

function luminance({width:w,height:h,data}){
 const gray=new Uint8Array(w*h);
 for(let i=0,p=0;i<gray.length;i++,p+=4)
  gray[i]=(4899*data[p]+9617*data[p+1]+1868*data[p+2]+8192)>>14;
 return gray;
}
function sample(data,w,h,x,y,stride=1,c=0){
 x=clip(x,0,w-1.001);y=clip(y,0,h-1.001);
 const u=x|0,v=y|0,a=x-u,b=y-v,i=(v*w+u)*stride+c,j=i+w*stride;
 return (data[i]*(1-a)+data[i+stride]*a)*(1-b)+(data[j]*(1-a)+data[j+stride]*a)*b;
}
// A window of width 2r+1 spans a suffix and a prefix of adjacent blocks.
// Transpose during the write so both passes read consecutive pixels.
function extreme(src,w,h,r,maximum){
 // Complement bytes for minima. Zero is neutral for a padded maximum.
 const block=2*r+1,xor=maximum?0:255;
 function pass(input,n,lines){
  const out=new Uint8Array(input.length);
  const last=Math.min(n+r,Math.ceil(n/block)*block);
  const forward=new Uint8Array(n+r),back=new Uint8Array(n+r);
  for(let y=0,base=0;y<lines;y++,base+=n){
   for(let start=0;start<n;start+=block){
    const end=Math.min(n,start+block);
    let a=0,b=0;
    for(let i=start,j=end-1;i<end;i++,j--){
     forward[i]=a=Math.max(a,input[base+i]^xor);
     back[j+r]=b=Math.max(b,input[base+j]^xor);
    }
   }
   // Extend the last prefix only as far as the partial block.
   forward.fill(forward[n-1],n,last);
   for(let i=0,k=y;i<n;i++,k+=lines){
    out[k]=Math.max(back[i],forward[i+r])^xor;
   }
  }
  return out;
 }
 return pass(pass(src,w,h),h,w);
}
function components(mask,w,h,diagonal,visit){
 const q=new Int32Array(mask.length),steps=diagonal?[-w-1,-w,-w+1,-1,1,w-1,w,w+1]:[-w,-1,1,w];
 for(let i=0;i<mask.length;i++)if(mask[i]){
  q[0]=i;mask[i]=0;
  let n=1;
  for(let j=0;j<n;j++){
   const p=q[j],x=p%w;
   for(let k=0;k<steps.length;k++){
    const s=p+steps[k];
    if(mask[s]&&Math.abs(s%w-x)<=1){mask[s]=0;q[n++]=s}
   }
  }
  visit(q,n);
 }
}
// Box-filter once at source resolution and subsample the triple-letter colour mask.
// Keep the original frame for line refinement, visibility and tile reading.
function spots({width:w,height:h,data},gain=1,blue=false){
 const step=Math.max(1,Math.floor(Math.max(w,h)/800)),r=Math.round(Math.max(w,h)/800);
 const width=Math.floor(w/step),height=Math.floor(h/step),area=width*height;
 const mask=new Uint8Array(area),excess=new Int16Array(area),points=[];
 const cols=new Int32Array(w*3),size=(2*r+1)**2;
 function addRow(y,sign){
  if(y<0||y>=h)return;
  for(let x=0,i=y*w*4,k=0;x<w;x++,i+=4,k+=3){
   cols[k]+=sign*data[i];cols[k+1]+=sign*data[i+1];cols[k+2]+=sign*data[i+2];
  }
 }
 for(let y=0;y<r;y++)addRow(y,1);
 for(let y=0;y<h;y++){
  addRow(y+r,1);addRow(y-r-1,-1);
  if(y%step||y>=height*step)continue;
  let R=0,G=0,B=0;
  for(let x=0;x<w;x++){
   const k=x*3,j=k-(2*r+1)*3;
   R+=cols[k];G+=cols[k+1];B+=cols[k+2];
   if(j>=0){R-=cols[j];G-=cols[j+1];B-=cols[j+2]}
   if(x<2*r||(x-r)%step)continue;
   const p=y/step*width+(x-r)/step,a=Math.round((blue?B:R)*gain/size);
   excess[p]=a-Math.round(G*gain/size);
   mask[p]=+(excess[p]>17&&a>55&&a>Math.round((blue?R:B)*gain/size)+6);
  }
 }
 const radius=Math.max(1,Math.round(r/step));
 const closed=extreme(extreme(mask,width,height,radius,true),width,height,radius,false);
 components(closed,width,height,true,(q,n)=>{
  if(n<=area*3/55000||n>=area*3/480)return;
  let sx=0,sy=0,x0=width,y0=height,x1=0,y1=0,value=0;
  for(let j=0;j<n;j++){
   const p=q[j],x=p%width,y=p/width|0;
   sx+=x;sy+=y;value+=excess[p];
   x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
  }
  const a=x1-x0+1,b=y1-y0+1;
  if(n>.35*a*b&&a<4*b&&b<4*a&&value/n>22)
   points.push([sx*step/n,sy*step/n,n*step*step,value/n]);
 });
 return points.sort((a,b)=>b[3]-a[3]).slice(0,13);
}

function quads(points){
 const out=[];
 for(let i=0;i<points.length;i++)for(let j=0;j<i;j++)for(let k=0;k<j;k++)for(let l=0;l<k;l++){
  const q=[points[i],points[j],points[k],points[l]];
  const x=mean(q.map(p=>p[0])),y=mean(q.map(p=>p[1]));
  const [a,b,c,d]=q.sort((u,v)=>Math.atan2(u[1]-y,u[0]-x)-Math.atan2(v[1]-y,v[0]-x));
  const ux=b[0]-c[0],uy=b[1]-c[1],vx=d[0]-c[0],vy=d[1]-c[1],z=ux*vy-uy*vx;
  const f=((a[0]-c[0])*vy-(a[1]-c[1])*vx)/z,g=(ux*(a[1]-c[1])-uy*(a[0]-c[0]))/z;
  if(f>.05&&g>.05&&f+g>1.05&&f<20&&g<20)
   out.push([f*b[0]-a[0],g*d[0]-a[0],a[0],f*b[1]-a[1],g*d[1]-a[1],a[1],f-1,g-1,1]);
 }
 return out;
}
const templates=quads(premium).filter(m=>project(m,.5,.5).every(x=>x<=7.5)).map(inverse);
function validDepth(m){
 const a=m[6]*15,b=m[7]*15,c=m[8];
 return c+Math.min(0,a)+Math.min(0,b)>.25*(c+Math.max(0,a)+Math.max(0,b));
}
function hypotheses(points){
 const proposals=[];
 let high=4.5;
 for(let q of quads(points))for(let k=0;k<4;k++){
  for(const t of templates){
   const m=multiply(q,t);
   if(!validDepth(m))continue;
   const determinant=det(m);
   let votes=0;
   for(let i=0;i<12;i++){
    const [x,y]=premium[i],z=m[6]*x+m[7]*y+m[8],area=determinant/(z*z*z);
    const u=(m[0]*x+m[1]*y+m[2])/z,v=(m[3]*x+m[4]*y+m[5])/z;
    let best=0;
    for(let j=0;j<points.length;j++){
     const p=points[j],d=(p[0]-u)**2+(p[1]-v)**2;
     const weight=Math.min(1,p[2]/(.42*area),1.25*area/p[2]);
     best=Math.max(best,weight/(1+d/(.0484*area)));
    }
    votes+=best;
    if(votes+11-i<high-2)break;
   }
   if(votes>=Math.max(4.5,high-2)){
    proposals.push({m,votes});high=Math.max(high,votes);
   }
  }
  q=multiply(q,[0,-1,1,1,0,0,0,0,1]);
 }
 return proposals.filter(p=>p.votes>=high-2).sort((a,b)=>b.votes-a.votes).slice(0,150);
}

const probes=range(1080,i=>{
 const axis=+(i>=540),line=Math.floor(i/30)%18-1,t=i%30*.5+.25;
 const x=axis?t:line,y=axis?line:t,a=x/7.5-1,b=y/7.5-1,c=axis?b:a;
 return {axis,line,x,y,jac:[...(axis?[0,0,0,a,b,1]:[a,b,1,0,0,0]),-a*c,-b*c]};
});
const jacobian=probes.map(p=>p.jac);
function ridges({gray,width:w,height:h,locked},m,shoulder=6,gain=1){
 const delta=new Float64Array(1080),power=new Float64Array(1080);
 const span=8+shoulder,g=new Float64Array(2*span+1),contrast=new Float64Array(17);
 for(let i=0;i<1080;i++){
  const {x,y,axis,line}=probes[i];
  // An established grid only tracks its internal rulings. The frame,
  // table and the players beyond its edges cannot pull the fit around.
  if(locked&&(line<=0||line>=15))continue;
  const a=m[0]*x+m[1]*y+m[2],b=m[3]*x+m[4]*y+m[5],c=m[6]*x+m[7]*y+m[8];
  if(a/c<0||a/c>=w||b/c<0||b/c>=h)continue;
  for(let j=-span;j<=span;j++){
   const z=c+m[6+axis]*j/25;
   g[j+span]=sample(gray,w,h,(a+m[axis]*j/25)/z,(b+m[3+axis]*j/25)/z)*gain;
  }
  let k=1;
  for(let j=0;j<=16;j++){
   contrast[j]=g[j+shoulder]-Math.max(g[j],g[j+2*shoulder]);
   if(j>1&&j<16&&contrast[j]>contrast[k])k=j;
  }
  const peak=contrast[k],l=contrast[k-1],r=contrast[k+1];
  delta[i]=(k-8+clip(.5*(r-l)/Math.max(1,2*peak-l-r),-.5,.5))/25;
  power[i]=clip((peak-4)/18);
 }
 return {delta,power};
}
function evidence(frame,m,gain,dense){
 const {delta,power}=ridges(frame,m,6,gain),thin=dense?ridges(frame,m,4,gain):null;
 const values=power.map((s,i)=>{
  if(thin&&Math.abs(delta[i]-thin.delta[i])<.04)s=Math.max(s,thin.power[i]);
  return s*Math.exp(-50*delta[i]**2);
 });
 const lines=range(2,d=>range(18,j=>mean(values.subarray(d*540+j*30,d*540+j*30+30))));
 const inside=lines.map(a=>a.slice(1,17)),outside=lines.flatMap(a=>[a[0],a[17]]);
 const support=inside.map(mean),counts=inside.map(a=>a.filter(x=>x>.12).length);
 const edge=mean(inside.map(a=>Math.max(a[0],a[15])));
 return {m,values,support,counts,outside,inside,quality:mean(support)+.3*edge-.35*mean(outside)};
}
function refine(frame,m,gain=1,dense=false){
 for(const width of [.22,.18,.15,.12,.10,.09,.08,.07]){
  const {delta,power}=ridges(frame,m,6,gain);
  const weights=power.map((s,i)=>probes[i].line<0||probes[i].line>15?0:s/(1+(delta[i]/width)**2));
  const step=fit(jacobian,delta,weights,.1).map(x=>x/7.5);
  step[0]++;step[4]++;step.push(1);
  const norm=[7.5,0,7.5,0,7.5,7.5,0,0,1];
  m=multiply(multiply(m,norm),multiply(step,inverse(norm)));
 }
 return evidence(frame,m.map(v=>v/m[8]),gain,dense);
}
function sameGrid(m,n){
 const rel=multiply(inverse(m),n),xy=corners.map(([x,y])=>project(rel,x,y));
 return corners.some((_,k)=>mean(xy.map(([x,y],i)=>{
  const p=corners[(i+k)%4];return Math.hypot(x-p[0],y-p[1]);
 }))<.65);
}
function extentError({gray,width:w,height:h},{m,inside,values,outside:extensions,support,counts,votes},gain){
 if(!validDepth(m)||!(det(m)>0))return 'depth';
 // A shiny rim can look like one more parallel line. Only excuse a
 // single such line on a well supported grid, and check below that
 // the perpendicular lines really stop at the playing surface.
 const extra=extensions.filter(strength=>strength>.52).length;
 if(extra&&(extra>1||!(votes>=7)||Math.min(...counts)<14||Math.min(...support)<.4))return 'extent';
 const short=[false,false];
 for(let d=0;d<2;d++){
  const across=1-d;
  let centre=0;
  for(let j=3;j<13;j++)for(let k=6;k<24;k++)centre+=values[across*540+(j+1)*30+k]/180;
  for(const side of [0,1]){
   for(const outside of [true,false]){
    let hits=0,visible=0;
    const t=side*15+(side?1:-1)*(outside ? .5 : -.5);
    for(let j=1;j<15;j++){
     const samples=[-.15,0,.15].map(offset=>{
      const [x,y]=d?project(m,t,j+offset):project(m,j+offset,t);
      return x>=0&&y>=0&&x<w&&y<h?sample(gray,w,h,x,y)*gain:NaN;
     });
     if(samples.every(Number.isFinite))visible++;
     if(samples[1]-.5*(samples[0]+samples[2])>12)hits++;
    }
    if(outside&&hits>=9)return 'extent';
    if(outside&&extensions[across*2+side]>.52&&(visible<12||hits>3))return 'extent';
    if(!outside&&visible>=8){
     let ends=0;
     for(let j=1;j<=16;j++){
      const i=d*540+j*30+side*28;
      ends+=(values[i]+values[i+1])/32;
     }
     if(Math.max(inside[across][side*15],ends)<.35*centre*visible/14)short[across]=true;
    }
   }
  }
 }
 return short.every(Boolean)?'extent':null;
}
function selectGrid(frame,maps,gain=1){
 const ranked=[];
 for(const {m,votes} of maps){
  if(ranked.some(p=>sameGrid(p.m,m)))continue;
  const candidate=refine(frame,m,gain);
  candidate.quality+=.03*votes;candidate.votes=votes;ranked.push(candidate);
  if(ranked.length>=5)break;
 }
 ranked.sort((a,b)=>b.quality-a.quality);
 const best=ranked[0];
 if(extentError(frame,best,gain))return {reason:'extent'};
 if(ranked.some(p=>best.quality-p.quality<.045&&!sameGrid(best.m,p.m)))return {reason:'ambiguous'};
 const weak=Math.min(...best.support);
 if(weak<.28||Math.min(...best.counts)<10)return {reason:'lines'};
 return {...best,path:'bright',gain,confidence:Math.min(gain>1 ? .6 : 1,weak/.65,best.votes/9)};
}
// Some English sets have blue triple-letter squares and dark rulings.
// Invert only the line evidence. Tile reading still uses original pixels.
function blueGrid(frame){
 const points=spots(frame,1,true);
 if(points.length<5)return;
 const maps=hypotheses(points);
 if(!maps.length)return;
 const gray=frame.gray;
 for(const dark of [false,true]){
  if(dark)frame.gray=gray.map(v=>255-v);
  const fit=selectGrid(frame,maps);
  if(!fit.m)continue;
  const layout=verifyLayout(chromaLayout(frame,fit.m));
  if(layout){
   frame.inverted=dark;
   return {...fit,path:dark?'blue-dark':'blue-light',confidence:Math.min(layout,fit.confidence)};
  }
 }
 frame.gray=gray;
}
function locate(frame,english=false){
 frame.locked=frame.inverted=false;
 frame.gray=luminance(frame);
 if(english){
  const blue=blueGrid(frame);
  if(blue)return blue;
 }
 const points=spots(frame);
 let maps=points.length>=5?hypotheses(points):[];
 if(!maps.length){
  const probe=[];
  for(let j=0;j<frame.height;j+=8)for(let i=0;i<frame.width;i+=8)probe.push(frame.gray[j*frame.width+i]);
  const gain=clip(128/probe.sort((a,b)=>a-b)[Math.floor(probe.length*.98)],1,2.4);
  if(gain>=1.15){
   const retry=spots(frame,gain);
   if(retry.length>=5)maps=hypotheses(retry);
  }
  if(!maps.length)return denseGrid(frame);
 }
 let result=selectGrid(frame,maps);
 if(result.reason==='lines')result=selectGrid(frame,maps,1.5);
 if(result.reason&&result.reason!=='extent'){
  const alternate=denseGrid(frame);
  if(alternate.m)return alternate;
 }
 return result;
}
