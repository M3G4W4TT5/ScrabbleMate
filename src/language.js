// The game language is stored alongside its tile set. Old saves are Danish.
const phoneQuery=matchMedia('(max-width:650px), (max-width:980px) and (max-height:500px)');
const phone=()=>phoneQuery.matches;
const turnLabel=t=>t.label==='Pas'?L('Pas','Pass'):t.label==='Manuelt'?L('Manuelt','Points only'):t.label;
const dictionaryName=lang=>lang==='en-US'?'Merriam-Webster':lang==='en-GB'?'Collins':'Ordnet';
function applyLanguage(){
 setLocale(s.cfg.locale);
 if(!document.documentElement)return;
 document.documentElement.lang=locale;
 document.title=L('ScrabbleMate · Dansk Scrabble','ScrabbleMate · Scrabble scorekeeper');
 $('board').lang=locale;
 const text=(selector,value)=>{
  const el=document.querySelector(selector);
  el.textContent=value;
 };
 text('.scores h2',L('Stilling','Scores'));
 text('#historyBtn span',L('Historik','History'));
 text('#reframe span',L('Vi aflæser automatisk, når brættet er i ro.','Hold still. We’ll scan again automatically.'));
 text('#restoreRead',L('Gendan aflæsning','Restore scan'));
 text('#writeRead',L('Skriv selv','Enter a word'));
 text('#camNow',L('Aflæs nu','Scan now'));
 text('#pickImage',L('Vælg foto','Choose photo'));
 $('rotateRead').innerHTML=icon('undo')+L('Drej brættet','Rotate board');
 $('startCam').innerHTML=icon('camera')+L('Start kamera','Start camera');
 const descriptions={
  newGameBtn:L('Nyt spil','New game'),settings:L('Indstillinger','Settings'),historyBtn:L('Historik','History'),
  camConfig:L('Kameravisning og foto','Camera and photo'),editRead:L('Ret bogstaver','Edit letters'),
  clear:L('Ryd træk','Clear move'),clearRead:L('Ryd træk','Clear move'),
  cancelRead:L('Annuller aflæsning','Cancel scan'),retryRead:L('Aflæs igen','Scan again'),
  close:L('Luk','Close'),cameraClose:L('Luk','Close'),liveBoard:L('Direkte kamerabillede af brættet','Live camera view'),
  boardTotal:L('Spring optællingen over','Skip count'),tally:L('Spring optællingen over','Skip count')
 };
 for(const [id,label] of Object.entries(descriptions)){
  const el=$(id);el.setAttribute('aria-label',label);
  if(el.title)el.title=label;
 }
 word.setAttribute('aria-label',manual?L('Point','Points'):L('Skriv på brættet','Type on the board'));
 document.querySelector('.sheet').setAttribute('aria-label',L('Registrér ord fra spillepladen','Enter a word from the playing board'));
 const legend=L(['Dobbelt bogstav','Tredobbelt bogstav','Dobbelt ord','Tredobbelt ord'],['Double letter','Triple letter','Double word','Triple word']);
 document.querySelector('.legend').innerHTML=['dL','tL','dW','tW'].map((k,i)=>'<span><b class="key '+k+'">'+labels[k]+'</b>'+legend[i]+'</span>').join('');
}
