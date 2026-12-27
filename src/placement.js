// A native input keeps the on-screen keyboard, selection and paste working.
// Only its caret and the proposed letters are drawn on the grid.
let chosen=false,caret=0,tapped=null;
function boardCursor(){
 if(s.final||manual||(cameraLayout()&&!review?.editing))return -1;
 let i=selected;
 for(let k=0;k<caret;k++){
  const next=step(i,dir);
  if(next<0)break;
  i=next;
 }
 return i;
}
function focusLetter(k,end=k){
 caret=k;chosen=true;
 word.focus({preventScroll:!phone()});word.setSelectionRange(k,end);update();
}
function placeCursor(i,onArrow=false){
 if(s.final||phase==='reading'||counting)return;
 if(review?.conflicts){
  if(review.conflicts[i])omitTile(i);
  return;
 }
 if(cameraLayout()){
  if(!review||review.retry){beginReview(true);resetDraft()}
  review.editing=true;
 }
 if(manual)changeMode(false);
 tapped=null;
 if(onArrow){
  dir=16-dir;return focusLetter(word.value.length);
 }
 if(i===draft.bad){
  const k=(i-selected)/dir;
  return focusLetter(k,k+1);
 }
 if(draft.added[i]){
  const k=(i-selected)/dir,c=draft.added[i].c;
  if(!forcedBlank(c)&&c!=='?'){
   // A tap toggles the blank. Typing over that selection is a correction
   // of the original tile, so preserve its original face value.
   tapped={k,blank,raw:word.value};
   blank=blank.includes(k)?blank.filter(j=>j!==k):[...blank,k];
  }
  return focusLetter(k,k+1);
 }
 // Return to the end of the word after selecting a tile for correction.
 if(caret!==word.value.length&&i===selected+dir*word.value.length)return focusLetter(word.value.length);
 if(chosen&&(i===boardCursor()||i===selected))dir=16-dir;
 else selected=i;
 focusLetter(word.value.length);
}
function startCorrection(){
 review.editing=true;tapped=null;
 const first=word.value.indexOf('?');
 if(first>=0)return focusLetter(first,first+1);
 const k=draft.tiles.find(t=>!t.old)?.k??0;
 focusLetter(k,k+1);
}
let previousLength;
word.onbeforeinput=()=>{previousLength=word.value.length};
word.oninput=event=>{
 if(event?.isComposing)return;
 if(manual)return update();
 const typed=word.value,at=word.selectionStart??typed.length;
 const clean=text=>text.toUpperCase().replace(/[^A-ZÆØÅ?]/g,'');
 const raw=clean(typed);
 caret=clean(typed.slice(0,at)).length;
 if(tapped&&raw.length===tapped.raw.length&&caret===tapped.k+1)blank=tapped.blank;
 // Deleting an earlier letter or pasting into the middle moves the
 // blank markers with the remaining letters.
 const delta=raw.length-(previousLength??raw.length);
 if(delta<0)blank=blank.filter(k=>k<caret||k>=caret-delta);
 if(delta)blank=blank.map(k=>k>=caret-delta?k+delta:k);
 previousLength=undefined;
 tapped=null;
 word.value=raw;word.setSelectionRange(caret,caret);
 blank=blank.filter(k=>k<raw.length);
 chosen=true;update();
};
word.onkeydown=e=>{
 if(manual||e.isComposing)return;
 if(e.key==='Escape'){e.preventDefault();clearPlacement();return}
 if(phone())return;
 if(![' ','ArrowDown','ArrowUp','ArrowRight','ArrowLeft'].includes(e.key))return;
 e.preventDefault();tapped=null;
 dir=e.key===' '?16-dir:e.key==='ArrowDown'||e.key==='ArrowUp'?15:1;
 focusLetter(word.value.length);
};
function clearPlacement(){
 word.value='';blank=[];tapped=null;focusLetter(0);
}
$('clear').onclick=$('clearRead').onclick=clearPlacement;
function changeMode(flag){
 manual=flag;word.value='';blank=[];caret=0;tapped=null;
 word.className=flag?'numberEntry':'boardInput';
 word.placeholder=flag?L('Skriv antal point…','Enter points…'):'';
 word.inputMode=flag?'numeric':'text';word.maxLength=flag?5:15;
 word.setAttribute('aria-label',flag?L('Point','Points'):L('Skriv på brættet','Type on the board'));update();
}
$('manual').onclick=()=>{changeMode(!manual);word.focus({preventScroll:true})};
function resetDraft(){selected=112;dir=1;chosen=false;changeMode(false)}
