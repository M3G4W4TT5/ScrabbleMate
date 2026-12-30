// Fit the bowed surface from line evidence alone. Sample raised tiles on a
// separate plane, so the geometry used to check framing stays unchanged.
function basis(x,y){
 x=x/7.5-1;y=y/7.5-1;
 return [1,x,y,x*y,x*x,y*y,x**3,y**3,x*x*y,x*y*y,Math.abs(x),Math.abs(y),
  Math.abs(x)*y,Math.abs(y)*x,Math.exp(-((x/.19)**2)),Math.exp(-((y/.19)**2))];
}
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
function surfaceFit(frame,m){
 const {power,delta}=ridges(frame,m,5);
 const coeff=[0,1].map(axis=>{
  const start=axis*540+30;
  const rows=probes.slice(start,start+480).map(p=>basis(p.x,p.y));
  const d=delta.slice(start,start+480),strength=power.slice(start,start+480);
  let residual=d,params;
  for(const width of [.13,.075,.05,.035,.035]){
   const w=strength.map((s,i)=>s/(1+(residual[i]/width)**2));
   params=fit(rows,d,w,.3);
   residual=d.map((v,i)=>v-dot(params,rows[i]));
  }
  const lines=range(16,()=>0);
  residual.forEach((v,i)=>{if(Math.abs(v)<.07&&strength[i]>.45)lines[Math.floor(i/30)]++});
  const supported=lines.map(n=>n>=4);
  return sum(lines)>=90&&sum(supported)>=10&&supported.slice(0,4).some(Boolean)&&supported.slice(-4).some(Boolean)
   ?params:params.fill(0);
 });
 const offsets=range(33*33,i=>{
  const b=basis(i%33*.5-.5,Math.floor(i/33)*.5-.5);
  return coeff.map(c=>dot(c,b));
 });
 let peak=.01,stretch=.01;
 offsets.forEach(([x,y],i)=>{
  if(i%33>0&&i%33<32&&i>=33&&i<1056)peak=Math.max(peak,Math.hypot(x,y));
  for(const j of [i-1,i-33])if(j>=0&&(i%33||j===i-33))
   stretch=Math.max(stretch,2*Math.hypot(x-offsets[j][0],y-offsets[j][1]));
 });
 const scale=Math.min(1,.36/peak,.25/stretch);
 return coeff.map(row=>row.map(v=>v*scale));
}
function facePlane(m){
 const [x,y]=project(m,7.5,7.5),depth=m[6]*7.5+m[7]*7.5+m[8];
 const a=m[0]-x*m[6],b=m[1]-x*m[7],c=m[3]-y*m[6],d=m[4]-y*m[7];
 // Ratio of the two singular values of the centre Jacobian.
 const trace=a*a+b*b+c*c+d*d,disc=Math.hypot(a*a+c*c-b*b-d*d,2*(a*b+c*d));
 const length=Math.min(.9,.33*Math.sqrt(2*disc/(trace-disc)));
 const grad=[m[6]/depth,m[7]/depth],norm=Math.max(1e-8,Math.hypot(...grad));
 const shift=grad.map(x=>length*x/norm);
 const spread=.8*clip(dot(grad,shift)*(1+(.33/Math.max(.05,length))**2),0,.06);
 return {shift,spread};
}
function raster(frame,m,coeff,{shift,spread}){
 const knots=range(33*33,i=>{
  const x=i%33*.5-.5,y=Math.floor(i/33)*.5-.5,row=basis(x,y);
  const a=x+dot(row,coeff[0])+shift[0]+(x-7.5)*spread;
  const b=y+dot(row,coeff[1])+shift[1]+(y-7.5)*spread;
  return range(3,k=>m[3*k]*a+m[3*k+1]*b+m[3*k+2]);
 });
 const data=new Uint8ClampedArray(768*768*4),{width,height,data:source}=frame;
 for(let y=0,p=0;y<768;y++)for(let x=0;x<768;x++,p+=4){
  const k=Math.floor(y/24)*33+Math.floor(x/24),u=(x%24+.5)/24,v=(y%24+.5)/24;
  const a=knots[k],b=knots[k+1],c=knots[k+33],d=knots[k+34];
  const l=(1-u)*(1-v),r=u*(1-v),s=(1-u)*v,t=u*v;
  const z=a[2]*l+b[2]*r+c[2]*s+d[2]*t;
  const px=(a[0]*l+b[0]*r+c[0]*s+d[0]*t)/z,py=(a[1]*l+b[1]*r+c[1]*s+d[1]*t)/z;
  data[p+3]=255;
  // All three channels share the same source neighbours and weights.
  if(px>=0&&py>=0&&px<width&&py<height){
   const sx=Math.min(px,width-1.001),sy=Math.min(py,height-1.001);
   const ix=sx|0,iy=sy|0,fx=sx-ix,fy=sy-iy,i=(iy*width+ix)*4,j=i+width*4;
   for(let c=0;c<3;c++)
    data[p+c]=(source[i+c]*(1-fx)+source[i+c+4]*fx)*(1-fy)
     +(source[j+c]*(1-fx)+source[j+c+4]*fx)*fy;
  }
 }
 return {data,width:768,height:768};
}
