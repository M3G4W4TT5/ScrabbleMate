// The grid defines the square addresses. Only horizontal and vertical
// neighbours can connect plays, even when tiles are physically crooked.
function adjacent(p){
 return [p-15,p+15,p-1,p+1].filter(i=>i>=0&&i<225&&Math.abs(i%15-p%15)<=1);
}
function sameLine(indices){
 return indices.every(p=>p%15===indices[0]%15)||
        indices.every(p=>Math.floor(p/15)===Math.floor(indices[0]/15));
}
function oneTurn(fresh,previous){
 if(!fresh.length||fresh.length>7||!sameLine(fresh))return false;
 if(Object.keys(previous).length){
  if(!fresh.some(p=>adjacent(p).some(i=>previous[i])))return false;
 }else if(!fresh.includes(112)||fresh.length<2)return false;
 const first=Math.min(...fresh),last=Math.max(...fresh);
 const step=last-first<15?1:15;
 for(let i=first;i<=last;i+=step)if(!previous[i]&&!fresh.includes(i))return false;
 return true;
}

// In the rectified image each square is 48 pixels wide, but the letter
// can be displaced within it. Fit its own offset and angle, then ask the
// classifier to check the original pixels in that local coordinate frame.
function fitTurnFace(t,k,refined,english){
 const options=t.ranks?.[k];
 if(t.blank||t.shadow||!options||options[0].score<.55)return;
 const match=matcher(rotatePixels(t.ink,64,k),64,32,.012);
 const scale=refined?1:2;
 let best={score:.87};
 for(const {j,x,y} of options.slice(0,5))for(const template of bank[j]){
  for(const [a,mask] of template.variants[0].entries()){
   const hit=match(mask,scale*x,scale*y,4);
   if(hit.score>best.score)best={...hit,j,angle:faceAngles[a]};
  }
 }
 if(best.j===undefined)return;
 const pixels=rotatePixels(t.pixels,64,k),upright=new Float32Array(4096);
 const angle=best.angle*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
 for(let row=0;row<32;row++)for(let col=0;col<32;col++){
  const x=col-15.5,y=row-15.5;
  upright[row*64+col]=sample(pixels,64,64,best.x+15.5+c*x+s*y,best.y+15.5-s*x+c*y);
 }
 const guess=classifyGlyph(upright,0,0);
 if(!guess||guess.probability<.8||guess.letter!==ABC[best.j]||(english&&guess.letter>'Z'))return;
 return {t,letter:guess.letter,score:best.score};
}

// Start at H8 or beside an already played tile. Keep all normal readings
// and follow only adjacent faces that could belong to the same turn.
// Competing rows, skipped squares and overlong plays get no repair.
function followMove(tiles,placed,confirmed,k,refinedTurn,english){
 const prior=confirmed?.cells||{};
 const fresh=placed.filter(t=>!prior[t.p]).map(t=>t.p);
 const skip={support:0};
 if(fresh.length>=7||!sameLine(fresh))return skip;
 const queue=new Set(),faces=[];
 function extend(p){
  for(const n of adjacent(p))if(!prior[n]&&!fresh.includes(n))queue.add(n);
 }
 if(confirmed)prior.forEach((v,p)=>{if(v)extend(p)});
 else if(!fresh.length)queue.add(112);
 for(const p of fresh)extend(p);
 for(const p of queue){
  if(!sameLine([...fresh,p]))continue;
  const t=tiles[p],refined=k===refinedTurn&&t.accept!==undefined;
  const face=fitTurnFace(t,k,refined,english);
  if(!face)continue;
  faces.push(face);
  if(faces.length+fresh.length>7)return skip;
  extend(p);
 }
 if(!faces.length||!oneTurn(fresh.concat(faces.map(f=>f.t.p)),prior))return skip;
 return {k,faces,support:sum(faces.map(f=>f.score))};
}

function readTurn(tiles,placed,confirmed,best,ambiguous,english){
 // If the opening was too weak to orient, test the entire run under
 // all four rotations. Never improve the fit by dropping a visible tile.
 let run;
 if(!confirmed&&ambiguous&&placed.length<=7&&sameLine(placed.map(t=>t.p))){
  const readings=range(4,k=>followMove(tiles,[],null,k,best,english));
  const complete=readings.filter(r=>r.support&&placed.every(t=>r.faces.some(f=>f.t===t)));
  const top=complete.sort((a,b)=>b.support-a.support)[0];
  if(top&&(!complete[1]||top.support>complete[1].support+.04))run=top;
 }
 run??=followMove(tiles,placed,confirmed,best,best,english);
 if(!run.support)return best;
 for(const {t,letter} of run.faces){
  if(!placed.includes(t))placed.push(t);
  else if(run.k===best)continue;
  t.guided=letter;t.recovered=true;
 }
 return run.k;
}

function lineThrough(cells,p,d){
 const line=[p];
 let i=p;
 while((d===15||i%15)&&cells[i-d])line.unshift(i-=d);
 i=p;
 while((d===15||i%15<14)&&cells[i+d])line.push(i+=d);
 return line;
}

// A single ambiguous new face can be constrained by both the main word
// and its cross. Never try to turn a whole-board photo into a legal move.
async function checkAlternatives(view,previous,alternatives){
 const options=Object.keys(alternatives).map(Number).filter(p=>view.cells[p]&&!previous[p]);
 if(options.length!==1)return;
 const fresh=Object.keys(view.cells).map(Number).filter(p=>!previous[p]);
 if(!oneTurn(fresh,previous)||fresh.some(p=>view.cells[p]==='?'))return;
 const p=options[0],cells={...view.cells,...previous};
 const lines=[1,15].map(d=>lineThrough(cells,p,d)).filter(a=>a.length>1);
 if(!lines.some(line=>line.length>=3))return;
 const data=await getDictionary();
 if(!data)return;
 const valid=c=>lines.every(line=>data.words.has(line.map(i=>i===p?c:cells[i]).join('')));
 if(valid(cells[p]))return;
 const candidates=alternatives[p].filter(valid);
 if(candidates.length!==1)return;
 view.cells[p]=candidates[0];
 if(!view.uncertain.includes(p))view.uncertain.push(p);
}

// A featureless patch alone is not a blank. Consider just one saturated
// face separating a verified letter from the component containing H8.
// Both words must uniquely agree, without using the frequency tie-break.
async function bridgeBlank(view,previous,used){
 if(view.bridges?.length!==1)return;
 const {gap,end}=view.bridges[0],cells={...view.cells,...previous};
 if(!cells[112]||cells[gap]||!cells[end]||previous[end])return;
 if(used+view.blanks.filter(i=>!previous[i]).length>=2)return;
 const connected=new Set([112]);
 for(const p of connected)for(const i of adjacent(p))if(cells[i])connected.add(i);
 if(connected.has(end)||connected.size+1!==Object.keys(cells).length)return;
 if(!adjacent(gap).includes(end)||!adjacent(gap).some(p=>connected.has(p)))return;
 // A whole-board photo can be read without game history. With history,
 // a repair has to explain this turn, including every other new face.
 const fresh=Object.keys(cells).map(Number).filter(p=>!previous[p]);
 if(Object.keys(previous).length&&!oneTurn([...fresh,gap],previous))return;
 const lines=[1,15].map(d=>lineThrough(cells,gap,d));
 if(lines.some(line=>line.length<2||line.some(p=>cells[p]==='?')))return;
 const data=await getDictionary();
 if(!data)return;
 const answers=[...ABC].filter(c=>lines.every(line=>
  data.words.has(line.map(p=>p===gap?c:cells[p]).join(''))));
 if(answers.length!==1)return;
 // Preserve the difference between physical evidence and an assignment.
 // The normal editable review decides whether this zero-point tile is kept.
 view.cells[gap]='?';
 view.blanks.push(gap);
 view.inferred=gap;
 return answers[0];
}
