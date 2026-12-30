// Small, local classifier for an already located glyph. The template
// matcher supplies its orientation and window. See scripts/train_letters.py.
let letterModel,glareModel;
function loadLetters(glare=false){
 const bytes=Uint8Array.from(atob(glare?'@@glare-cnn@@':'@@tile-cnn@@'),c=>c.charCodeAt(0));
 const view=new DataView(bytes.buffer);
 let offset=0;
 function floats(count){
  return Float32Array.from({length:count},()=>{
   const v=view.getFloat32(offset,true);offset+=4;return v;
  });
 }
 function layer(inputs,outputs){
  const scale=floats(outputs),bias=floats(outputs);
  const weights=Float32Array.from({length:outputs*inputs},
   (_,i)=>view.getInt8(offset++)*scale[Math.floor(i/inputs)]);
  return {weights,bias};
 }
 const layers=[layer(9,12),layer(12*9,20),layer(20*9,32),layer(32*4*4,ABC.length+1)];
 if(offset!==bytes.length)throw Error('Unexpected glyph model size');
 return layers;
}

// 3x3 convolution with zero padding, ReLU and optional 2x2 max pooling.
// The signed weights are unpacked only once, on the first tile read.
function glyphFeatures(input,n,{weights,bias},pool){
 const channels=input.length/(n*n),stride=n+2,area=stride*stride;
 const padded=new Float32Array(area*channels);
 for(let c=0;c<channels;c++)for(let row=0;row<n;row++){
  const i=c*n*n+row*n;
  padded.set(input.subarray(i,i+n),c*area+(row+1)*stride+1);
 }
 const size=pool?n/2:n,output=new Float32Array(size*size*bias.length);
 for(let f=0;f<bias.length;f++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  let value=bias[f],w=f*channels*9;
  for(let c=0;c<channels;c++){
   let i=c*area+y*stride+x;
   for(let j=0;j<3;j++,i+=stride)
    value+=padded[i]*weights[w++]+padded[i+1]*weights[w++]+padded[i+2]*weights[w++];
  }
  const index=f*size*size+(pool?(y>>1)*size+(x>>1):y*n+x);
  if(value>output[index])output[index]=value;
 }
 return output;
}

function classifyGlyph(pixels,x,y,glare=false){
 // Pool into 16x16, remove the local exposure and normalise contrast.
 const input=new Float32Array(256);
 for(let i=0;i<256;i++){
  const p=(y+2*(i>>4))*64+x+2*(i%16);
  input[i]=-(pixels[p]+pixels[p+1]+pixels[p+64]+pixels[p+65])*.25;
 }
 const centre=mean(input);
 const scale=Math.sqrt(input.reduce((s,v)=>s+(v-centre)**2,0)/256);
 if(scale<4)return null;
 for(let i=0;i<input.length;i++)input[i]=(input[i]-centre)/scale;
 const [a,b,c,head]=glare?(glareModel??=loadLetters(true)):(letterModel??=loadLetters());
 const first=glyphFeatures(input,16,a,true);
 const second=glyphFeatures(first,8,b,true);
 const features=glyphFeatures(second,4,c,false);
 const logits=head.bias.map((v,i)=>{
  const start=i*features.length;
  for(let j=0;j<features.length;j++)v+=features[j]*head.weights[start+j];
  return v;
 });
 const peak=Math.max(...logits),index=logits.indexOf(peak);
 // The last output represents grid lines, reflections and other non-letters.
 if(index===ABC.length)return null;
 const probability=1/sum(logits.map(v=>Math.exp(v-peak)));
 return {letter:ABC[index],probability};
}

function readGlyph(tile,k,english,scale=1){
 // Fine matching records full-resolution coordinates. Earlier candidates
 // still have half-resolution coordinates from the coarse template bank.
 const {x,y}=tile.ranks[k][0];
 const guess=classifyGlyph(rotatePixels(tile.pixels,64,k),scale*x,scale*y);
 if(guess&&(!english||guess.letter<='Z'))return guess;
}

// Use the specialist only on low-contrast print on clipped tile faces.
// Most phone images and normal webcam exposures never load these weights.
function glareGlyph(t,k,c,english){
 const ranks=t.ranks[k],first=ranks[0],pixels=rotatePixels(t.pixels,64,k);
 const read=({x,y})=>classifyGlyph(pixels,x,y,true);
 const vote=read(first);
 const allowed=v=>v&&(!english||v.letter<='Z');
 // An I-shaped window can exclude the very foot needed to tell an L
 // apart. Read a second window centred on the competing L template.
 if(c==='I'){
  const alt=ranks.find(r=>ABC[r.j]==='L'&&first.score-r.score<.055);
  const foot=alt&&read(alt);
  if(foot?.letter==='L'&&foot.probability>.88)return {letter:'L'};
 }
 if(allowed(vote)&&vote.probability>=.70&&
    (vote.letter!=='I'||c==='I')&&
    (ranks.some(r=>ABC[r.j]===vote.letter)||vote.probability>=.82))
  return {letter:vote.letter};
 // Only closely competing visual candidates are eligible for a Danish
 // word check. No language-based substitution on normal exposures.
 if(!english&&c==='I'&&(!vote||vote.probability<.7)){
  const alternatives=ranks.filter(r=>'TLFE'.includes(ABC[r.j])&&first.score-r.score<.06);
  return {letter:c,alternatives:alternatives.map(r=>ABC[r.j])};
 }
 return {letter:c};
}
