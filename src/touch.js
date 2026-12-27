// Temporary tiles are independent of the confirmed board. Dragging can
// leave gaps, so only turn them into a word when they form one move.
const touchEntry=()=>phone()&&!!review&&(!review.message||!!review.conflicts)&&!manual;
function readTouchTiles(){
 const tiles=new Map();
 let i=selected,cursor=word.value?-1:selected;
 for(const [k,c] of [...word.value].entries()){
  if(i<0)break;
  if(!board[i])tiles.set(i,{c,blank:blank.includes(k)});
  if(c==='?'&&cursor<0)cursor=i;
  i=step(i,dir);
 }
 // The phone can edit a disjoint scan directly. Keep each proposed
 // square until it is moved or explicitly removed, including blanks.
 const scattered=!!review.conflicts;
 if(scattered){
  for(const [p,tile] of Object.entries(review.conflicts))
   tiles.set(+p,{c:tile.c,blank:tile.v===0});
  cursor=-1;review.conflicts=null;review.message=null;
 }
 return {tiles,cursor,direction:dir,zoom:false,mark:false,scattered};
}
function touchScore(){
 const t=review.touch??=readTouchTiles(),added={},cells={},blanks=[];
 for(const [i,tile] of t.tiles){
  const c=tile.c,zero=tile.blank||forcedBlank(c);
  cells[i]=c;
  if(zero)blanks.push(i);
  added[i]={c,v:zero?0:values[c]};
 }
 // Use the same gap, intersection and locked-tile logic as photo review.
 const move=proposedMove({cells,blanks},board,{});
 if(move.raw||!t.tiles.size)t.scattered=false;
 word.value=move.raw||'';caret=word.value.length;blank=move.marked||[];
 selected=move.start??(t.cursor<0?112:t.cursor);
 dir=move.dir??t.direction;
 if(move.error||word.value.includes('?')){
  const error=!t.tiles.size?'':move.error?L('Læg brikkerne i én række uden huller.','Place tiles in one line with no gaps.'):
   L('Vælg ? og giv den et bogstav.','Select ? and assign a letter.');
  return {added,tiles:[],words:[],error};
 }
 return score(board,selected,dir,word.value,blank);
}
function touchSquare(i){
 const t=review.touch,tile=t.tiles.get(i);
 t.replace=null;
 if(tile){
  if(t.scattered)return removeTouchTile(i);
  t.edited=true;
  // Typing after selecting a tile is a correction. Keep its original
  // blank status, as on the desktop board.
  t.replace={i,blank:tile.blank};
  if(tile.c!=='?'&&!forcedBlank(tile.c))tile.blank=!tile.blank;
 }else if(t.cursor===i&&t.started)return toggleTouchDirection();
 t.cursor=i;t.started=true;t.anchor=null;
 update();
}
function freeSquare(i,d){
 while(i>=0&&board[i])i=step(i,d);
 return i;
}
function placeTouchLetter(c,dest,source){
 if(!touchEntry())return;
 const t=review.touch,i=dest??freeSquare(t.cursor,t.direction);
 if(i<0||i>224||board[i]){
  $('entryTip').textContent=L('Vælg et ledigt felt.','Choose an empty square.');
  return;
 }
 if(i===source)return;
 const from=t.tiles.get(source),old=t.tiles.get(i);
 if(!from&&!old&&t.tiles.size>=7){
  $('entryTip').textContent=L('Højst syv nye brikker.','You can play at most seven tiles.');
  return;
 }
 if(from){
  t.tiles.delete(source);
  if(old)t.tiles.set(source,old);
 }
 const marked=t.replace?.i===i?t.replace.blank:old?.blank;
 t.tiles.delete(i);
 t.edited=true;
 t.tiles.set(i,from||{c,blank:t.mark||!!marked});
 t.mark=false;t.replace=null;t.started=true;
 if(t.tiles.size>1){
  const points=[...t.tiles.keys()];
  if(points.every(p=>p%15===i%15))t.direction=15;
  if(points.every(p=>Math.floor(p/15)===Math.floor(i/15)))t.direction=1;
 }
 t.anchor=i;
 t.cursor=freeSquare(step(i,t.direction),t.direction);
 // A correction should never silently overwrite the next pending face.
 if(t.tiles.has(t.cursor))t.cursor=-1;
 update();
 keepCursorVisible();
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
  cells[i].animate?.([{transform:'scale(1.22) translateY(-12%)'},{transform:'scale(1)'}],{duration:150,easing:'ease-out'});
}
function removeTouchTile(i){
 const t=review.touch;
 if(i===undefined)i=t.tiles.has(t.cursor)?t.cursor:[...t.tiles.keys()].at(-1);
 if(i!==undefined){t.edited=true;t.tiles.delete(i);t.cursor=i}
 t.anchor=null;t.replace=null;t.mark=false;update();keepCursorVisible();
}
function keepCursorVisible(centre=false){
 const t=review.touch;
 if(!t.zoom)return;
 const box=$('boardWindow'),v=box.getBoundingClientRect();
 const i=t.cursor<0?([...t.tiles.keys()][0]??112):t.cursor;
 const r=cells[i].getBoundingClientRect();
 // Open the magnifier over the whole move if it fits. Once typing,
 // scroll only when the cursor would leave the window.
 const rects=centre&&t.tiles.size?[...t.tiles.keys()].map(p=>cells[p].getBoundingClientRect()):[r];
 function offset(start,end){
  const lo=Math.min(...rects.map(rect=>rect[start])),hi=Math.max(...rects.map(rect=>rect[end]));
  if(!centre&&lo>=v[start]&&hi<=v[end])return 0;
  const mid=hi-lo<=v[end]-v[start]?lo+hi:r[start]+r[end];
  return (mid-v[start]-v[end])/2;
 }
 box.scrollLeft+=offset('left','right');
 box.scrollTop+=offset('top','bottom');
}
$('boardZoom').onclick=()=>{
 const t=review.touch;
 t.zoom=!t.zoom;update();keepCursorVisible(true);
};
function toggleTouchDirection(){
 const t=review.touch;
 t.direction=16-t.direction;
 if(t.tiles.size===1&&t.anchor!=null)
  t.cursor=freeSquare(step(t.anchor,t.direction),t.direction);
 update();keepCursorVisible();
}
$('phoneDirection').onclick=toggleTouchDirection;
$('resetTiles').onclick=()=>{
 const t=review.touch;
 t.edited=true;t.tiles.clear();t.cursor=112;t.anchor=null;t.replace=null;t.mark=false;t.started=false;update();keepCursorVisible(true);
};
$('phoneRotate').onclick=()=>$('rotateRead').click();
$('phoneRetake').onclick=()=>$('retryRead').click();
function touchKeyboard(){
 const keys=$('phoneKeys');
 if(keys.lang!==locale){
  keys.lang=locale;keys.replaceChildren();
  const rows=L(['QWERTYUIOPÅ','ASDFGHJKLÆØ','_ZXCVBNM<'],['QWERTYUIOP','ASDFGHJKL','_ZXCVBNM<']);
  for(const row of rows){
   const line=document.createElement('div');
   keys.append(line);
   for(const c of row){
    const button=document.createElement('button');
    if(c==='<'){
     button.id='phoneBack';button.innerHTML=icon('erase');
     button.setAttribute('aria-label',L('Slet brik','Delete tile'));
     button.onclick=()=>removeTouchTile();
    }else if(c==='_'){
     button.id='phoneBlank';button.textContent='Blank';
     button.onclick=()=>{review.touch.mark=!review.touch.mark;update()};
    }else{
     button.dataset.letter=c;
     button.innerHTML=c+'<small>'+(values[c]||0)+'</small>';
     button.setAttribute('aria-label',c+' · '+(values[c]||0)+L(' point',' points'));
     button.onclick=()=>placeTouchLetter(c);
    }
    line.append(button);
   }
  }
 }
 $('phoneBlank').setAttribute('aria-pressed',String(review.touch.mark));
 $('phoneBack').disabled=!review.touch.tiles.size;
}
document.addEventListener('keydown',e=>{
 if(!touchEntry()||modal.open||cameraDialog.open||counting||e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;
 const c=e.key.toUpperCase();
 if(c==='BACKSPACE'||c==='DELETE')removeTouchTile();
 else if(c==='ESCAPE')$('cancelEntry').click();
 else if(c===' '&&e.target===document.body)$('phoneDirection').click();
 else if(c.length===1&&(values[c]||forcedBlank(c)))placeTouchLetter(c);
 else return;
 e.preventDefault();
});

// A drag uses the finger position as the drop point. The lifted tile
// previews that square above the finger, leaving the target visible.
let gesture=null,swallowClick=false;
document.addEventListener('pointerdown',()=>{swallowClick=false},true);
function beginDrag(e){
 if(!touchEntry()||e.button!==0||e.isPrimary===false)return;
 const handle=e.target.closest('[data-letter],.cell.new');
 if(!handle)return;
 const source=handle.dataset.letter?undefined:cells.indexOf(handle);
 const c=handle.dataset.letter||review.touch.tiles.get(source)?.c;
 if(!c)return;
 gesture={x:e.clientX,y:e.clientY,id:e.pointerId,source,c,handle};
 if(handle.hasPointerCapture?.(e.pointerId)===false&&e.isTrusted)handle.setPointerCapture(e.pointerId);
}
$('phoneKeys').addEventListener('pointerdown',beginDrag);
$('board').addEventListener('pointerdown',beginDrag);
function dropSquare(e){
 const r=$('board').getBoundingClientRect(),v=$('boardWindow').getBoundingClientRect();
 const x=e.clientX,y=e.clientY;
 if(x<v.left||x>=v.right||y<v.top||y>=v.bottom)return -1;
 return Math.floor((x-r.left)*15/r.width)+15*Math.floor((y-r.top)*15/r.height);
}
document.addEventListener('pointermove',e=>{
 const g=gesture;
 if(!g||g.id!==e.pointerId||!touchEntry())return;
 if(!g.ghost){
  if(Math.hypot(e.clientX-g.x,e.clientY-g.y)<5)return;
  g.ghost=document.createElement('div');g.ghost.id='liftedTile';
  document.body.append(g.ghost);g.handle.classList.add('lifting');
 }
 const i=dropSquare(e);
 if(g.over!==i){
  cells[g.over]?.classList.remove('dropTarget');
  g.over=i;
  if(!board[i])cells[i]?.classList.add('dropTarget');
  g.ghost.textContent=g.c;
  const label=document.createElement('small');
  label.textContent=i<0?'':board[i]?'×':pos(i);
  g.ghost.append(label);
 }
 g.ghost.style.transform='translate('+e.clientX+'px,'+e.clientY+'px)';
});
function endDrag(e){
 const g=gesture;
 if(!g||e.pointerId!==g.id)return;
 gesture=null;
 if(!g.ghost)return;
 g.ghost.remove();g.handle.classList.remove('lifting');
 cells[g.over]?.classList.remove('dropTarget');
 if(e.type!=='pointerup'||!touchEntry())return;
 swallowClick=true;
 const i=dropSquare(e);
 if(i>=0)placeTouchLetter(g.c,i,g.source);
 else if(g.source!==undefined){
  const keys=$('phoneKeys').getBoundingClientRect();
  if(e.clientX>=keys.left&&e.clientX<=keys.right&&e.clientY>=keys.top&&e.clientY<=keys.bottom)
   removeTouchTile(g.source);
 }
}
document.addEventListener('pointerup',endDrag);
document.addEventListener('pointercancel',endDrag);
document.addEventListener('click',e=>{
 if(!swallowClick||!e.detail)return;
 swallowClick=false;e.preventDefault();e.stopPropagation();
},true);
