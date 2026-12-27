// The completed action is already saved. This short-lived presentation
// changes only visible counters and cells until the regular refresh.
let counting=false,finishTally=null;
$('tally').onclick=$('boardTotal').onclick=()=>finishTally?.();
document.addEventListener('keydown',e=>{if(e.key==='Escape')finishTally?.()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)finishTally?.()});
window.addEventListener('pagehide',()=>finishTally?.());

function challengeSteps(t,won){
 if(!won)return Array.from({length:10},()=>({kind:'penalty',amount:-1}));
 const tiles=Object.keys(t.added).map(Number).reverse();
 if(!tiles.length)return [{kind:'remove',amount:-t.points}];
 // Count down the entire move as its tiles come off. Crosswords and
 // multipliers mean the score cannot be assigned to individual removals.
 let removed=0;
 return tiles.map((i,k)=>{
  const next=Math.round(t.points*(k+1)/tiles.length),amount=removed-next;
  removed=next;return {kind:'remove',i,amount};
 });
}

function playTally(who,steps,done){
 const panel=$('tally');
 if(!steps.length||document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches||!panel.animate)return done();
 const playerRow=$('players').children[who],scoreEl=playerRow.querySelector('strong'),base=totals[who];
 const loss=steps[0].kind==='remove'||steps[0].kind==='penalty';
 playerRow.classList.add(loss?'debit':'credit');
 const controls=[...document.querySelectorAll('header,#board,.inputCard')].filter(el=>!el.inert);
 const label=$('tallyLabel'),value=$('tallyValue'),effects=$('effects');
 const total=$('boardTotal'),detail=$('tallyStep'),onBoard=document.body.classList.contains('cameraMode')&&!loss;
 // Move the one running turn total onto the grid. The clock now has
 // room to explain the current addition or multiplication.
 if(onBoard){total.append(value);total.hidden=detail.hidden=false}
 let index=0,amount=0,timer;
 const speed=Math.min(1,5300/(steps.length*300));
 counting=true;hideTurnNotice();panel.hidden=false;
 document.body.classList.add('counting');
 for(const el of controls)el.inert=true;
 const finish=()=>{
  if(!counting)return;
  clearTimeout(timer);counting=false;finishTally=null;
  if(onBoard){panel.append(value);total.hidden=detail.hidden=true}
  effects.replaceChildren();panel.hidden=true;document.body.classList.remove('counting');
  for(const el of controls)el.inert=false;
  done();
 };
 finishTally=finish;
 function frame(){
  if(index>=steps.length)return finish();
  const {kind,i,line,name,factor,amount:delta}=steps[index++];
  const tile=cells[i],bonus=kind==='letterBonus'||kind==='wordBonus'||kind==='bingo';
  const multiple=kind==='wordBonus'||kind==='bingo';
  const delay=kind==='penalty'?95:Math.round((bonus?440:kind==='remove'?320:270)*speed);
  amount+=delta;
  const signed=n=>n<0?'−'+Math.abs(n):'+'+n;
  label.textContent=kind==='penalty'?L('Tabt udfordring','Challenge lost'):kind==='remove'?L('Træk annulleret','Play reversed'):
   kind==='bingo'?L('Syv brikker','Seven tiles'):kind==='wordBonus'?factor+L('× ord','× word'):
   kind==='letterBonus'?factor+L('× bogstav','× letter'):name+' · '+pos(i);
  panel.dataset.kind=loss?'loss':bonus?'bonus':'letter';
  if(onBoard){
   total.dataset.kind=kind;
   detail.textContent=kind==='bingo'?'+50':kind==='wordBonus'?delta+' × '+factor:
    kind==='letterBonus'?delta/(factor-1)+' × '+factor:(board[i]||draft.added[i]).c+' '+signed(delta);
   if(factor)label.textContent=name+' · '+label.textContent;
  }
  value.textContent=signed(amount);scoreEl.textContent=base+amount;
  const bump=bonus?1.26:loss?1.08:1.13;
  for(const el of [onBoard?detail:value,scoreEl]){
   el.animate([{transform:'scale(1)'},{transform:'scale('+bump+')',offset:.27},{transform:'scale(1)'}],
    {duration:delay,easing:'ease-out'});
  }
  if(onBoard){
   const kick=multiple?1.32:bonus?1.21:1.1;
   const motion=bonus?[
    'scale(.82)','translateY(-5%) rotate(-5deg) scale('+kick+')',
    'translateX(4%) rotate(4deg) scale(1.13)','translateX(-3%) rotate(-2deg) scale(1.06)','scale(1)'
   ]:['scale(.91)','translateY(-4%) scale('+kick+')','scale(1)'];
   value.animate(motion.map(transform=>({transform})),{duration:delay,easing:'ease-out'});
  }
  if(tile&&!phone()){
   if(kind==='remove'){
    const rect=tile.getBoundingClientRect(),ghost=document.createElement('span');
    ghost.className='lostTile';ghost.textContent=board[i].c;
    Object.assign(ghost.style,{top:rect.top+'px',left:rect.left+'px',width:rect.width+'px',height:rect.height+'px',fontSize:rect.height*.62+'px'});
    effects.append(ghost);
    ghost.animate([{transform:'scale(1)'},{transform:'translateY(-28%) rotate(-12deg) scale(1.2)',offset:.34},
     {transform:'translateY(-90%) rotate(18deg) scale(.4)',opacity:0}],{duration:delay}).onfinish=()=>ghost.remove();
    const b=bonuses[i],data=i===112?icon('star'):labels[b];
    tile.className='cell '+b+(i===112?' star':'');
    tile.innerHTML=data;tile.dataset.content=data;
    tile.animate([{opacity:.1,transform:'scale(.55)'},{opacity:1,transform:'scale(1)'}],{duration:delay});
   }else{
    for(const n of multiple?line:[i]){
     cells[n].animate([{transform:'scale(1)'},{transform:'scale('+bump+')',background:bonus?'#ff8b23':'#438ae8',
      color:'white',boxShadow:'0 0 16px '+(bonus?'#ffa72f':'#a788ff'),offset:.32},{transform:'scale(1)'}],
      {duration:delay,easing:'ease-out'});
    }
   }
   scoreBurst(tile,loss?'×':bonus?(factor?factor+'×':'+50'):signed(delta),bonus,loss);
  }
  if(multiple&&!phone()){
   $('board').animate([0,-3,3,-2,1,0].map(x=>({transform:'translateX('+x+'px)'})),{duration:235});
  }
  scoreSound(kind,index-1,factor);
  timer=setTimeout(advance,delay+(index===steps.length?440:0));
 }
 function advance(){
  try{frame()}catch(error){console.warn(error);finish()}
 }
 advance();
}
function scoreBurst(tile,text,bonus,loss){
 const rect=tile.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
 function bit(css){
  const node=document.createElement('span');node.className=css;
  node.style.left=x+'px';node.style.top=y+'px';$('effects').append(node);
  return node;
 }
 const tag=bit('scoreTag'+(bonus?' hot':loss?' minus':''));
 tag.textContent=text;
 const dy=y<80?1:-1;
 tag.animate([{transform:'translate(-50%,-50%) scale(.6)',opacity:.3},
  {transform:'translate(-50%,calc(-50% + '+dy*rect.height*.8+'px)) scale(1.12)',opacity:1,offset:.35},
  {transform:'translate(-50%,calc(-50% + '+dy*rect.height*1.6+'px))',opacity:0}],
  {duration:bonus?570:390,easing:'ease-out'}).onfinish=()=>tag.remove();
 if(!bonus&&!loss)return;
 for(let j=0;j<(bonus?21:8);j++){
  const spark=bit('scoreSpark'),a=Math.random()*Math.PI*2,r=rect.width*(.5+Math.random()*1.25);
  spark.style.background=loss?'#de457a':['#ff9b1a','#ff5e39','#ffdc54'][j%3];
  spark.animate([{transform:'scale(1.3)',opacity:1},
   {transform:'translate('+Math.cos(a)*r+'px,'+(Math.sin(a)*r-r*.46)+'px) rotate(170deg) scale(.3)',opacity:0}],
   {duration:320+Math.random()*310,easing:'ease-out'}).onfinish=()=>spark.remove();
 }
}
// Short, pitched Web Audio effects. Each count starts a little higher.
// Inharmonic overtones give the strike a metallic ring without a noise bed.
function scoreSound(kind,index=0,factor=2){
 if(!s.sound||!ctx)return;
 try{
  const now=ctx.currentTime;
  function tone(from,to,glide,level,length,offset=0,wave='sine'){
   const osc=ctx.createOscillator(),gain=ctx.createGain(),t=now+offset;
   osc.type=wave;
   osc.frequency.setValueAtTime(from,t);
   osc.frequency.exponentialRampToValueAtTime(to,t+glide);
   gain.gain.setValueAtTime(0,t);
   gain.gain.linearRampToValueAtTime(level,t+.004);
   gain.gain.exponentialRampToValueAtTime(level*.28,t+length*.33);
   gain.gain.exponentialRampToValueAtTime(.0001,t+length);
   osc.connect(gain);gain.connect(ctx.destination);
   osc.start(t);osc.stop(t+length+.005);
  }
  if(kind==='remove'||kind==='penalty'){
   const pitch=(kind==='remove'?580:430)*Math.pow(.935,index);
   tone(pitch,pitch*.68,.075,.105,.15,0,'triangle');
   tone(pitch*2,pitch,.052,.04,.095);
  }else if(kind==='letter'){
   const pitch=640+710*(1-Math.exp(-index/9));
   tone(pitch*.8,pitch,.016,.105,.25);
   tone(pitch*2.7,pitch*2.62,.035,.038,.16);
   tone(pitch*4.12,pitch*4.1,.024,.021,.067);
   tone(pitch*2,pitch*2.01,.07,.031,.21,.022);
  }else{
   // A springy low impact, two upward sweeps and a bright tail.
   const big=kind!=='letterBonus',peak=kind==='bingo'?1780:(big?1240:980)+(factor-2)*260;
   tone(210,66,.14,big ? .16 : .09,.24);
   tone(peak*.23,peak,.16,.11,.4,.008,'triangle');
   tone(peak*.31,peak*1.012,.135,.071,.38,.04);
   tone(peak,peak*1.006,.12,.074,.32,.16);
   tone(peak*2.46,peak*2.42,.09,.029,.21,.164);
  }
 }catch{}
}
