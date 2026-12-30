// Keep the calibration separate from the last accepted move's texture.
// Still images and phone captures always locate the board from scratch.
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
 // Auto-capture on a phone reuses the exact photo that established
 // this grid. Use the same perimeter lines as the still-photo reader.
 frame.locked=!lock.sameFrame;
 frame.inverted=path==='blue-dark';
 frame.gray=luminance(frame);
 if(frame.inverted)frame.gray=frame.gray.map(v=>255-v);
 const fit=evidence(frame,m,gain,path==='dense');
 if(lock.sameFrame)return {...fit,path,gain,confidence};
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

// With a fixed previous board these placements determine every main
// word, cross word and score. A blank and a printed letter are distinct.
// The empty string is a vote for no play. An incomplete read gets no vote.
function moveKey({views,selected,guesses},previous,english,usedBlanks=0){
 const {cells,blanks}=views[selected];
 const fresh=Object.keys(cells).map(Number).filter(p=>!previous[p]);
 if(!fresh.length)return '';
 if(!oneTurn(fresh,previous))return null;
 const parts=[];
 for(const p of fresh){
  const c=guesses[p]||cells[p];
  if(c==='?')return null;
  const blank=blanks.includes(p)||(!english&&c==='Q');
  if(blank&&++usedBlanks>2)return null;
  parts.push(p+c+(blank?'*':''));
 }
 return parts.join(',');
}

// Newest first. Two matching frames are decisive in a three-frame burst.
// Return the complete original reading, including its alternate rotations
// for editing. Per-square voting could invent a move no frame ever saw.
async function compareMoves(frames,read,previous,english,usedBlanks){
 const votes=new Map();
 let latest,compared=0;
 for(const frame of frames){
  const result=await read(frame,compared);
  latest??=result;
  compared++;
  const key=moveKey(result,previous,english,usedBlanks);
  if(key===null)continue;
  const match=votes.get(key);
  if(match)return {...match,compared,consensus:key?'move':'unchanged'};
  votes.set(key,result);
 }
 // Keep the existing editable review for unresolved blanks or irregular
 // shapes. Those cannot be scored until resolved. Conflicting complete
 // moves need a fresh burst, with no carry-over votes.
 if(!votes.size)return {...latest,compared,consensus:'incomplete'};
 return {ready:false,reason:'disagreement',compared,consensus:'split'};
}
