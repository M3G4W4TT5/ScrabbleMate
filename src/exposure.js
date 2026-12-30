// Meter only the projected board. A dark room around white tiles can
// otherwise fool a whole-frame auto-exposure system into losing the ink.
function boardLight(image,m,width,height){
 const {data}=image,levels=[];
 let hot=0;
 for(let row=0;row<15;row++)for(let col=0;col<15;col++){
  const x=col+.5,y=row+.5,z=m[6]*x+m[7]*y+m[8];
  const u=Math.floor((m[0]*x+m[1]*y+m[2])/z*image.width/width);
  const v=Math.floor((m[3]*x+m[4]*y+m[5])/z*image.height/height);
  if(!(u>=0&&v>=0&&u<image.width&&v<image.height))continue;
  const i=4*(u+v*image.width),r=data[i],g=data[i+1],b=data[i+2];
  if(Math.min(r,g,b)>=245)hot++;
  // Use the ordinary printed board as the reference. Exclude white
  // tiles and yellow or red premium squares as the game fills up.
  if(b>r+14&&b>g+7)levels.push((r+2*g+b)/4);
 }
 if(levels.length<45)return;
 levels.sort((a,b)=>a-b);
 return {level:Math.round(levels[levels.length>>1]),hot};
}

function exposureControl(track){
 // Never force an automatic camera into manual mode. On tracks already
 // in manual mode use exposure time, if the driver exposes its range.
 try{
  if(!track?.getCapabilities||!track.applyConstraints)return;
  const caps=track.getCapabilities(),settings=track.getSettings();
  const manual=settings.exposureMode==='manual';
  const key=manual?'exposureTime':'exposureCompensation';
  const range=caps[key],start=settings[key];
  if(!Number.isFinite(start)||!Number.isFinite(range?.min)||!Number.isFinite(range.max)||
     range.min>=range.max||start<range.min||start>range.max||(manual&&start<=0))return;
  const step=range.step>0?range.step:manual?1:.1;
  return {track,key,start,step,min:range.min,manual,current:start};
 }catch{return}
}

function exposureTarget(control,{level,hot}){
 const {manual,current,start,min,step}=control;
 const high=(level>175&&hot>=5)||level>196;
 if(!high&&level>=112)return current;
 const floor=Math.max(min,manual?start*.35:start-1.5);
 const change=manual?Math.max(step,current*.22):Math.max(step,.4);
 const value=current+(high?-change:change);
 const nearest=min+Math.round((value-min)/step)*step;
 return Math.min(start,Math.max(min+Math.ceil((floor-min)/step)*step,nearest));
}

async function adjustLight(control,light){
 if(control.busy||control.disabled||!light)return;
 control.last=light;
 const value=exposureTarget(control,light);
 if(Math.abs(value-control.current)<control.step*.5)return;
 control.busy=true;
 try{
  const {track,key}=control;
  // applyConstraints replaces the existing request, including the
  // preferred resolution. Preserve it when changing only exposure.
  const {advanced=[],...existing}=track.getConstraints?.()||{};
  const others=advanced.map(item=>{
   const copy={...item};delete copy[key];return copy;
  }).filter(item=>Object.keys(item).length);
  await track.applyConstraints({...existing,advanced:[...others,{[key]:value}]});
  const actual=track.getSettings()[key];
  // Some browsers ignore unsupported advanced constraints without
  // rejecting the promise. Do not retry an ineffective adjustment.
  if(!Number.isFinite(actual)||Math.abs(value-actual)>control.step*.55)control.disabled=true;
  else{control.current=actual;control.previous=null}
 }catch{control.disabled=true}
 finally{control.busy=false}
}

let meter=null,lightTimer;
function stopMeter(){
 clearTimeout(lightTimer);meter=null;
}
function meterBoard(calibration){
 const control=meter;
 if(!control||control.disabled||!calibration||control.busy)return;
 try{
  const {width,height,m}=calibration;
  const surface=control.surface??=canvas(480,Math.round(480*height/width));
  const ctx=surface.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(video,0,0,surface.width,surface.height);
  const image=ctx.getImageData(0,0,surface.width,surface.height);
  const light=boardLight(image,m,width,height);
  // Ignore fleeting hand shadows and abrupt changes until they settle.
  const prior=control.previous;
  control.previous=light;
  if(prior&&light&&Math.abs(light.level-prior.level)<12)adjustLight(control,light);
 }catch{control.disabled=true}
}
function watchLight(){
 clearTimeout(lightTimer);
 if(!meter||meter.disabled||phone())return;
 lightTimer=setTimeout(()=>{
  if(phase==='playing'&&liveStream()&&!video.paused&&video.readyState>=2&&
     !document.hidden&&!modal.open&&!counting)meterBoard(boardLock);
  watchLight();
 },2500);
}
