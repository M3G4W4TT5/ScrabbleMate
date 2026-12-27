function renderPhone(valid){
 const active=phone(),editing=active&&reviewing(),entry=editing&&review&&!review.message;
 const placing=touchEntry();
 document.body.classList.toggle('phoneMode',active);
 document.body.classList.toggle('phoneEntry',editing);
 document.body.classList.toggle('phoneBoard',placing);
 document.body.classList.toggle('phonePoints',!!entry&&manual);
 word.tabIndex=entry&&manual?0:-1;
 if(!active)return;
 const camera=cameraLayout(),last=s.turns.at(-1),summary=$('lastPlay');
 summary.hidden=editing||!last||!!s.final;
 if(!summary.hidden){
  const who=(s.turns.length-1)%names.length;
  summary.innerHTML='<span>'+esc(names[who])+' · <b>'+esc(turnLabel(last))+'</b></span><strong>'+
   (last.challenge?.won?L('Annulleret','Reversed'):(last.points>0?'+':'')+last.points+' pt.')+'</strong>';
 }
 $('next').disabled=false;
 $('next').innerHTML=s.final?L('Resultat','Results'):editing?L('Bekræft','Confirm'):icon('board')+L('Afslut tur','End turn');
 if(camera&&!editing&&!s.final)$('scan').innerHTML=icon('camera')+L('Afslut tur','End turn');
 if(!editing)return;
 $('entryHeading').textContent=phase==='reading'?L('Aflæser …','Reading…'):review?.message?L('Tjek foto','Check photo'):
  manual?L('Indtast point','Enter points'):review?.result?L('Tjek ordet','Check the word'):L('Læg brikker','Place tiles');
 $('cancelEntry').setAttribute('aria-label',L('Annuller','Cancel'));
 if(!entry)return;
 $('entryType').textContent=manual?L('Brug ord','Use board'):review.result?L('Gendan','Restore scan'):L('Kun point','Points only');
 $('entryType').hidden=!!review.result&&!review.touch?.edited&&!review.omitted?.size;
 if(manual){
  word.placeholder=L('Antal point','Points');
  $('entryTip').textContent=L('Brikkerne registreres ikke.','This will not place tiles.');
  return;
 }
 const t=review.touch,photo=!!review.result;
 $('entryPlayer').textContent=player();
 if(valid)$('entryHeading').textContent=draft.words.map(w=>w.name).join(' + ');
 $('entryScore').textContent=(valid?'+'+draft.points:'0')+L(' pt.',' pts');
 $(camera?'scan':'next').disabled=!valid;
 $('phoneDirection').innerHTML=icon(t.direction===1?'right':'down')+(t.direction===1?L('Vandret','Across'):L('Lodret','Down'));
 $('phoneRotate').hidden=$('phoneRetake').hidden=!photo;
 $('boardZoom').innerHTML=icon(t.zoom?'zoomOut':'zoomIn');
 $('boardZoom').setAttribute('aria-pressed',String(t.zoom));
 $('board').classList.toggle('magnified',t.zoom);
 $('resetTiles').disabled=!t.tiles.size;
 for(const [id,title] of [
  ['boardZoom',t.zoom?L('Vis hele brættet','Show whole board'):L('Zoom ind','Zoom in')],
  ['resetTiles',L('Ryd nye brikker','Clear new tiles')],
  ['phoneRotate',L('Drej brættet','Rotate board')],['phoneRetake',L('Tag nyt foto','Retake photo')]
 ]){
  $(id).title=title;$(id).setAttribute('aria-label',title);
 }
 const tip=$('entryTip');
 tip.classList.toggle('danger',!valid&&!!t.tiles.size);
 tip.textContent=t.mark?L('Vælg bogstav til den blanke brik.','Choose the letter for the blank.'):
  !t.tiles.size?L('Træk en brik, eller tryk på et felt og skriv.','Drag a tile or tap a square and type.'):
  t.scattered?L('Flyt en brik, eller tryk for at fjerne den.','Move a tile or tap it to remove it.'):
  !valid?draft.error:review.hints||(
  t.replace?L('Vælg et nyt bogstav for at rette brikken.','Choose a letter to replace this tile.'):
  L('Tryk på en ny brik for at markere den som blank.','Tap a new tile to mark or unmark a blank.'));
 touchKeyboard();
}
$('entryType').onclick=()=>{
 if(review.result)return $('restoreRead').click();
 changeMode(!manual);
 if(manual)word.focus();
};
$('cancelEntry').onclick=()=>{leaveReview(true);resetDraft();window.scrollTo(0,0)};
// The file picker can also hide the page. Keep its change event valid
// when releasing the preview so a selected picture still reaches review.
document.addEventListener('visibilitychange',()=>{
 if(!phone()||!document.hidden||phase!=='capture')return;
 releaseStream();releaseReader();clearTimeout(monitorTimer);
 phase='error';
 showView(L('Kameraet er sat på pause','Camera paused'),L('Start kameraet igen for at tage et foto.','Restart the camera to take a photo.'),
  L('Du kan også vælge et foto eller skrive selv.','You can also select a photo or enter a word.'));
});
phoneQuery.addEventListener?.('change',()=>{
 if(counting)finishTally?.();
 if(cameraDialog.open||review?.recovering||phase==='reading')stopCam();
 if(phone()){
  releaseStream();releaseReader();
  if(!review)phase='off';
  if(!review&&word.value)beginReview(true);
 }else{
  if(review)delete review.touch;
  if(review&&!cameraLayout())leaveReview(true);
  if(!review&&!modal.open)resumeCamera();
 }
 refresh();
});
