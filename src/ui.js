function setup(fresh){
 const debug=cameraDebug?.settings(fresh);
 const cfg=s.cfg,running=!!s.end,used=duration-left(),locked=!fresh&&s.turns.length>0;
 if(running)pause();
 let applied=false,n=names.length,lang=cfg.locale||'da',mode=cfg.mode,kind=cfg.clock;
 let base=cfg.base,max=cfg.max,count=cfg.count,sound=s.sound;
 const old=names.slice();
 function resumeClock(){
  if(running){s.end=Date.now()+s.left;save();tick()}
 }
 modal.addEventListener('close',()=>{if(!applied)resumeClock()},{once:true});
 function render(){
  const en=lang!=='da',T=(da,eng)=>en?eng:da;
  const title=fresh?'ScrabbleMate':T('Indstillinger','Settings');
  const shortcuts=[];
  if(!fresh&&!phone()&&cameraLayout()){
   shortcuts.push(['camera','camera',T('Kamera og foto','Camera and photo'),()=>cameraSettings()],
    ['bag','bag',T('Tid og brikker','Time and tiles'),()=>$('bag').click()]);
   if(!reviewing())shortcuts.push(['edit','edit',T('Skriv selv','Enter a word'),writeMove],
    ['points','board',T('Kun point','Points only'),()=>{beginReview(true);changeMode(true);word.focus()}]);
  }
  show(title,`
   ${shortcuts.length?'<div class="cameraShortcuts">'+shortcuts.map(([id,k,label])=>'<button class="quiet" id="shortcut-'+id+'">'+icon(k)+label+'</button>').join('')+'</div>':''}
   <form id="setup">
   <label>${T('Sprog · Language','Language')}<select id="language" ${locked?'disabled':''}>
    <option value="da">Dansk</option><option value="en-GB">English (UK)</option><option value="en-US">English (US)</option>
   </select></label>
   ${locked?'<p class="note">'+T('Start et nyt spil for at skifte sprog og brikkesæt.','Start a new game to change the language and tiles.')+'</p>':''}
   <div class="top"><b>${T('Spillere i turrækkefølge','Players in turn order')}</b><div class="switch" id="num">${[2,3,4].map(n=>'<button type="button" data-n="'+n+'">'+n+'</button>').join('')}</div></div>
   <div id="people">${faces.map((face,i)=>'<label>'+face+'<input autocomplete="off" aria-label="'+T('Spiller ','Player ')+(i+1)+'" maxlength="16" value="'+esc(old[i]||T('Spiller ','Player ')+(i+1))+'"></label>').join('')}</div>
   ${phone()?'<details id="clockOptions"><summary id="clockSummary"></summary>':''}
   <label class="field">${T('Tid pr. tur','Time per turn')}<select id="kind">${Object.entries(T(clockLabels,englishClocks)).map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')}</select></label>
   <div class="pair"><label>${T('Starttid i sekunder','Start (seconds)')}<input id="base" required type="number" min="10" max="1800" value="${base}"></label><label id="maxField">${T('Maks. sekunder','Maximum (seconds)')}<input id="max" type="number" required min="10" max="1800" value="${max}"></label></div>
   <p class="note" id="rule"></p>
   ${phone()?'</details>':''}
   <div class="pair"><label>${T('Brikkesæt','English tiles')}<select id="set" ${en||locked?'disabled':''}>${en?'<option value="100">100 tiles</option>':'<option value="101">101 med W</option><option value="100">100 uden W</option>'}</select></label>
   <label>${T('Registrering','Scoring')}<select id="mode"><option value="hand">${T('Skriv ord','Manual')}</option><option value="camera">${T('Kamera','Camera')}</option></select></label></div>
   ${en?'<p class="note">Challenge dictionary · '+dictionaryName(lang)+'</p>':''}
   <div id="cameraChoice"><p class="note" id="cameraNote"></p><button class="quiet" type="button" id="enableCam">${icon('camera')} ${T('Brug kamera','Use camera')}</button></div>
   <label class="check"><input type="checkbox" id="soundCheck" ${sound?'checked':''}> ${T('Lyd ved point, udløbet tid og sejr','Sounds for scoring, time up and victory')}</label>
   <p class="danger" id="setupErr" role="alert"></p>
   <button id="setupSubmit" class="primary wide"></button></form>`);
  for(const [id,,,action] of shortcuts){
   $('shortcut-'+id).onclick=()=>{applied=true;modal.close();resumeClock();action()};
  }
  modal.className=fresh?'setup welcome':'setup';modal.lang=lang;
  debug?.mount(T);
  if(fresh)$('modalHeading').innerHTML='Scrabble<span>Mate</span>';
  $('close').setAttribute('aria-label',T('Luk','Close'));
  const pick=k=>{
   n=k;
   [...$('num').children].forEach(b=>{b.setAttribute('aria-pressed',+b.dataset.n===n);b.disabled=locked;b.onclick=()=>pick(+b.dataset.n)});
   [...$('people').children].forEach((l,i)=>l.hidden=i>=k);
  };
  pick(n);$('language').value=lang;$('set').value=en?100:count;$('kind').value=kind;$('mode').value=mode;
  function fields(){
   const fixed=$('kind').value==='fixed';
   $('maxField').hidden=$('max').disabled=fixed;
   $('rule').textContent=T(explain,englishRules)[$('kind').value];
   const camera=$('mode').value==='camera',place=camera&&!phone()&&(fresh||!liveStream());
   if($('clockSummary')){
    const range=$('base').value+(fixed?'':'–'+$('max').value);
    $('clockSummary').textContent=T('Tid pr. tur · ','Time per turn · ')+range+' s';
   }
   $('cameraChoice').hidden=phone()&&!camera;
   debug?.mode(camera);
   $('enableCam').hidden=camera;
   $('cameraNote').textContent=!camera?T('Lad kameraet aflæse brikkerne, og godkend selv hvert træk.','Scan the tiles with your camera and confirm each move.'):
    phone()?T('Kameraet tager selv et foto, når brættet er i ro. Du kan også trykke på udløseren.','The camera takes a photo when the board is steady. You can also tap the shutter.'):
    (place?T('Vis hele brættet i næste trin. ','Position the board next. '):'')+T('Kameraet er aktivt under spillet. Billederne behandles på enheden.','The camera stays on during play. Images are processed on this device.');
   $('setupSubmit').innerHTML=(place?T('Placér brættet','Position board'):fresh?T('Gør klar til spil','Start game'):T('Gem indstillinger','Save settings'))+icon('right');
  }
  $('enableCam').onclick=()=>{$('mode').value='camera';fields();$('setupSubmit').focus()};
  $('base').oninput=$('max').oninput=fields;
  if($('clockOptions'))$('clockOptions').addEventListener('invalid',()=>$('clockOptions').open=true,true);
  $('kind').onchange=$('mode').onchange=fields;fields();
  function readForm(){
   [...$('people').querySelectorAll('input')].forEach((f,i)=>old[i]=f.value.trim());
   base=$('base').value;max=$('max').value;sound=$('soundCheck').checked;
   mode=$('mode').value;kind=$('kind').value;if(!en)count=+$('set').value;
  }
  $('language').onchange=()=>{
   if(locked)return;
   readForm();lang=$('language').value;
   old.forEach((v,i)=>{if(v===T('Spiller ','Player ')+(i+1))old[i]=(lang==='da'?'Spiller ':'Player ')+(i+1)});
   render();$('language').focus();
  };
  $('setup').onsubmit=e=>{
   e.preventDefault();readForm();
   const people=old.slice(0,n);
   if(people.some(p=>!p)||new Set(people.map(p=>p.toLowerCase())).size!==n)return $('setupErr').textContent=T('Giv hver spiller et forskelligt navn.','Give each player a different name.');
   const limit=kind==='fixed'?+base:+max;
   if(limit<+base)return $('setupErr').textContent=T('Maksimum skal være mindst lige så højt som starttiden.','Maximum time must be at least the starting time.');
   const config={base:+base,max:limit,people,clock:kind,count:en?100:count,mode,locale:lang};
   applied=true;modal.close();
   const keepReview=reviewing()&&!fresh&&config.mode===cfg.mode&&lang===(cfg.locale||'da');
   const resume=running||(runningBefore&&!keepReview);
   if(reviewing()&&!keepReview){leaveReview(false);resetDraft()}
   if(fresh){stopCam();s=initial();resetDraft()}
   debug?.apply(mode);
   if(mode==='hand'&&!keepReview)stopCam();
   if(mode!==cfg.mode||cfg.cameraOff||lang!==(cfg.locale||'da'))resetDraft();
   names=people;s.cfg=config;s.sound=sound;applyLanguage();refresh();
   s.left=fresh?duration:Math.max(0,duration-used);s.end=!fresh&&resume&&s.left?Date.now()+s.left:0;
   save();tick();if(mode==='camera'&&!liveStream()&&!phone()&&!keepReview)startCamera();
  };
 }
 render();
}
$('settings').onclick=()=>setup(false);
function canChallenge(){let t=s.turns.at(-1);return !!t&&!s.final&&!t.challenge&&t.label!=='Pas'}
const wordsFor=t=>t.words?.length?t.words:(t.label.match(/[A-ZÆØÅ]{2,}/g)||[]);
function challenge(){
 if(!canChallenge()||counting)return;
 const t=s.turns.at(-1),who=(s.turns.length-1)%names.length,playing=!!s.end;
 const words=wordsFor(t),num=Object.keys(t.added).length;
 let by=null,resolved=false;
 hideTurnNotice();pause();
 modal.addEventListener('close',()=>{
  if(!resolved&&playing){s.end=Date.now()+s.left;save();tick()}
 },{once:true});
 function choosePlayer(){
  show(L('Hvem udfordrer?','Who is challenging?'),`<div class="challengers">${names.map((n,i)=>`
   <button id="challenger${i}" aria-pressed="${by===i}">${faces[i]}<span>${esc(n)}</span></button>`).join('')}</div>
   <div class="actions"><button id="challengeNext" class="primary">${L('Næste ','Next ')}${icon('right')}</button></div>`);
  const next=$('challengeNext');
  next.disabled=by===null;
  names.forEach((_,i)=>{
   $('challenger'+i).onclick=()=>{
    if(by!==null)$('challenger'+by).setAttribute('aria-pressed','false');
    by=i;$('challenger'+i).setAttribute('aria-pressed','true');next.disabled=false;
   };
  });
  next.onclick=checkWords;
 }
 function checkWords(){
  const link=(url,label)=>'<a target="_blank" rel="noopener noreferrer" href="'+url+'">'+esc(label)+' ↗</a>';
  const lookups=locale==='en-GB'?link('https://scrabble.collinsdictionary.com/check/','Collins Scrabble Checker'):
   locale==='en-US'?(words.length?words.map(w=>link('https://scrabble.merriam.com/finder/'+encodeURIComponent(w.toLowerCase()),w+' · Merriam-Webster')).join(''):link('https://scrabble.merriam.com/','Merriam-Webster')):
   words.length?words.map(w=>link('https://ordnet.dk/ddo/ordbog/'+encodeURIComponent(w.toLowerCase()),words.length===1?'Ordnet':w+' · Ordnet')).join(''):
   link('https://ordnet.dk/ddo','Ordnet');
  show(L('Er trækket gyldigt?','Is the move valid?'),`
   <button class="changePlayer" id="changePlayer">${icon('undo')} ${esc(names[by])}${L(' udfordrer',' is challenging')}</button>
   <div class="log">${faces[who]}<span><small>${esc(names[who])}</small><b>${esc(turnLabel(t))}</b></span><b>${t.points} pt.</b></div>
   <div class="dictionaries">${lookups}${english()?'':link('https://ro.dsn.dk/','Retskrivningsordbogen')}</div>
   <button class="choice" id="won">${L('Ugyldigt','Invalid word')}<small>${esc(names[who])}${L(' mister trækket. Ét ugyldigt ord er nok.',' loses the move if any word is invalid.')}</small></button>
   <button class="choice" id="lost">${L('Alle gyldige','All words valid')}<small>${esc(names[by])}${L(' mister 10 point.',' loses 10 points.')}</small></button>`);
  $('changePlayer').onclick=choosePlayer;
  $('won').onclick=()=>decide(true);$('lost').onclick=()=>decide(false);
 }
 function decide(won){
  if(resolved)return;
  resolved=true;enableAudio();
  const used=duration-s.left,resume=playing||(won&&runningBefore);
  if(won&&reviewing()){leaveReview(false);resetDraft()}
  if(won)lastBoard=null;
  t.challenge={won,by};save();modal.close();
  playTally(won?who:by,challengeSteps(t,won),()=>{
   refresh();s.left=Math.max(0,duration-used);s.end=resume&&s.left?Date.now()+s.left:0;
   save();tick();
   notice(won?names[by]+L(' vandt udfordringen.',' won the challenge.')+(num?L(' Tag de nye brikker tilbage.',' Take back the new tiles.'):''):
    names[by]+L(' tabte udfordringen. −10 point.',' lost the challenge. −10 points.'));
  });
 }
 choosePlayer();
}
$('challenge').onclick=challenge;
let hideMessage;
function notice(message){
 let el=$('notice');
 if(!el){el=document.createElement('div');el.id='notice';el.setAttribute('role','status');document.body.append(el)}
 clearTimeout(hideMessage);el.textContent=message;el.hidden=false;hideMessage=setTimeout(()=>el.hidden=true,4500);
}
function hist(){
 const rows=s.turns.map((t,i)=>{
  const c=t.challenge,a=i%names.length;
  return '<div class="log">'+faces[a]+'<span><small>'+L('Runde ','Round ')+(1+Math.floor(i/names.length))+' · '+esc(names[a])+'</small><b>'+esc(turnLabel(t))+'</b>'+(c?'<small>'+esc(names[c.by])+(c.won?L(' fik medhold · turen bortfaldt',' won · move reversed'):L(' tabte udfordringen · −10 pt.',' lost · −10 pts'))+'</small>':'')+'</span><b>'+(c?.won?0:t.points)+' pt.</b></div>'
 }).reverse().join('');
 show(L('Historik','History'),'<div id="events">'+(rows||'<p>'+L('Her kan I se ordene og pointene efter hver tur.','Your plays and scores will appear here.')+'</p>')+'</div>'+(!s.final&&s.turns.at(-1)?.challenge?'<button class="historyAction" id="undoChallenge">'+icon('undo')+L('Fortryd afgørelsen','Undo ruling')+'</button>':'')+(rows||s.final?'<button class="historyAction" id="undo">'+icon('undo')+(s.final?L('Åbn spillet igen','Reopen game'):L('Fortryd seneste tur','Undo last turn'))+'</button>':''));
 cameraDebug?.panel();
 if($('undoChallenge'))$('undoChallenge').onclick=()=>{
  if(reviewing()){leaveReview(true);resetDraft()}
  const playing=!!s.end,used=duration-left();pause();delete s.turns.at(-1).challenge;
  modal.close();refresh();s.left=Math.max(0,duration-used);s.end=playing&&s.left?Date.now()+s.left:0;save();tick();
 };
 if($('undo'))$('undo').onclick=requestUndo;
}
function requestUndo(){
 if(!s.turns.length&&!s.final)return;
 confirmBox(s.final?L('Åbn spillet igen?','Reopen game?'):L('Fortryd seneste tur?','Undo last turn?'),s.final?L('Slutjusteringerne fjernes.','Final adjustments will be removed.'):L('Den seneste tur og en eventuel udfordring tages tilbage. Uret sættes på pause.','The last turn and any challenge will be undone. The timer will pause.'),L('Fortsæt','Continue'),undo);
}
$('undoBtn').onclick=requestUndo;
$('historyBtn').onclick=hist;
function newGame(){
 if(!s.turns.length)return setup(true);
 confirmBox(L('Nyt spil?','New game?'),L('Når I har valgt indstillinger og bekræftet, nulstilles brættet, pointene og historikken.','Starting a new game clears the board, scores and history after you confirm settings.'),L('Vælg spillere','Choose players'),()=>setTimeout(()=>setup(true),30));
}
const fanfare=/*fanfare*/;
function result(celebrate=false){
 const high=Math.max(...totals),winners=names.filter((n,i)=>totals[i]===high);
 const sorted=names.map((_,i)=>i).sort((a,b)=>totals[b]-totals[a]);
 [sorted[0],sorted[1]]=[sorted[1],sorted[0]];
 const best=s.turns.map((t,i)=>({...t,i})).filter(t=>!t.challenge?.won&&t.points>0&&t.label!=='Manuelt').sort((a,b)=>b.points-a.points)[0];
 show(L('Slutstilling','Final scores'),'<div class="victory"><div class="prize">🏆</div><h2>'+(winners.length===1?esc(winners[0])+L(' vandt!',' wins!'):L('Delt førsteplads!','Shared first place!'))+'</h2><div class="podium">'+sorted.map(i=>{
  const rank=1+totals.filter(p=>p>totals[i]).length;
  return '<div>'+faces[i]+'<strong>'+esc(names[i])+'</strong><span>'+totals[i]+' pt.</span><b class="place p'+rank+'">'+rank+'</b></div>'
 }).join('')+'</div></div>'+(best?'<p class="best">'+L('Bedste træk','Best play')+' · '+esc(names[best.i%names.length])+'<br><b>'+esc(best.label)+' · '+best.points+L(' point',' pts')+'</b></p>':'')+'<div class="actions"><button class="quiet" id="reopen">'+L('Åbn igen','Reopen')+'</button><button class="primary" id="new">'+L('Nyt spil','New game')+'</button></div>');
 modal.className='finish';
 cameraDebug?.panel();
 if(celebrate){
  if(s.sound&&fanfare){fanfare.currentTime=0;fanfare.volume=.64;fanfare.play().catch(()=>{})}
  else if(s.sound){enableAudio();scoreSound('bingo')}
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)for(let i=0;i<60;i++){
   const bit=document.createElement('i');bit.className='confetti';
   bit.style.cssText='left:'+Math.random()*99+'%;background:'+['#ffb537','#9575ff','#49c7a6','#f57b9e'][i%4]+';animation-delay:'+Math.random()*1.7+'s;';$('content').append(bit)
  }
  modal.addEventListener('close',()=>fanfare?.pause(),{once:true});
 }
 $('new').onclick=newGame;$('reopen').onclick=()=>{modal.close();undo()};
}
