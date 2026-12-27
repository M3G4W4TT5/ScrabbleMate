const KEY='ordtavlen-da-v2',defaultCfg={base:90,max:150,clock:'linear',count:101,mode:'hand',locale:'da',people:names.slice()};
const initial=()=>({turns:[],left:90000,end:0,sound:true,final:null,cfg:{...defaultCfg}});
let s=initial(),restored=false,stats,duration=90000;
try{
 let stored=JSON.parse(localStorage.getItem(KEY));
 if(!stored){let prev=JSON.parse(localStorage.getItem('ordtavlen-da-3-v1'));if(prev?.turns?.length)stored={...prev,cfg:{...defaultCfg,clock:'fixed'}}}
 if(stored&&Array.isArray(stored.turns)&&stored.cfg?.people?.length){s=stored;names=s.cfg.people.slice();restored=true}
}catch{}
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
function save(){try{localStorage.setItem(KEY,JSON.stringify(s))}catch{}}
let board={},totals,selected=112,dir=1,blank=[],manual=false,draft,ctx;
const word=$('word'),turn=()=>s.turns.length%names.length,player=()=>names[turn()],left=()=>s.end?Math.max(0,s.end-Date.now()):s.left;
const tileset={A:7,B:4,C:2,D:5,E:9,F:3,G:3,H:2,I:4,J:2,K:4,L:5,M:3,N:6,O:5,P:2,R:6,S:5,T:5,U:3,V:3,W:1,X:1,Y:2,Z:1,Æ:2,Ø:2,Å:2,'?':2};
const englishTiles={A:9,B:2,C:2,D:4,E:12,F:2,G:3,H:2,I:9,J:1,K:1,L:4,M:2,N:6,O:8,P:2,Q:1,R:6,S:4,T:6,U:4,V:2,W:2,X:1,Y:2,Z:1,'?':2};
function choose(n,k){let x=1;for(let i=1;i<=k;i++)x*= (n-i+1)/i;return k>n||k<0?0:x}
// Probability of drawing fewer than two vowels or two consonants, counting blanks flexibly.
function risk(pool,vowels="AEIOUYÆØÅ"){
 let v=0,c=0;
 for(const [letter,n] of Object.entries(pool))if(letter!=='?'){if(vowels.includes(letter))v+=n;else c+=n}
 const total=v+c+pool['?'];if(total<7)return 0;
 return (choose(c,7)+(total-c)*choose(c,6)+choose(v,7)+(total-v)*choose(v,6))/choose(total,7)
}
function estimate(b,cfg){
 const en=cfg.locale?.startsWith('en-'),vowels=en?'AEIOU':'AEIOUYÆØÅ';
 const pool=en?{...englishTiles}:{...tileset,W:cfg.count-100},start=risk(pool,vowels);
 let unsure=s.turns.some(t=>t.label==='Manuelt'&&!t.challenge?.won);
 for(const tile of Object.values(b)){
  const key=tile.v?tile.c:'?';if(pool[key]>0)pool[key]--;else unsure=true;
 }
 const full=cfg.count-7*cfg.people.length,bag=Math.max(0,full-Object.keys(b).length);
 const ratio=1-bag/full,p=risk(pool,vowels);
 let weight=cfg.clock==='fixed'?0:ratio;
 if(cfg.clock==='balance'&&!unsure)weight+= (1-ratio)*Math.max(0,(p-start)/(1-start));
 return {bag,full,p,start,unsure,seconds:Math.round(cfg.base+(cfg.max-cfg.base)*weight)};
}
const fmt=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
const clockLabels={fixed:'Fast tid',linear:'Gradvis tid',balance:'Gradvis tid med bogstavbalance'};
const explain={
fixed:'Samme tid til alle på hver tur.',
linear:'Hver brik fra posen giver lige meget ekstra tid. Ved en halvtom pose er tiden midt mellem start og maksimum.',
balance:'Som gradvis tid, med ekstra tid hvis risikoen for en skæv hånd stiger. Vi bruger alle usete brikker, også dem på holderne. Tiden falder ikke undervejs.'};
const englishClocks={fixed:'Fixed time',linear:'Increasing time',balance:'Increasing time with rack balance'};
const englishRules={
 fixed:'Each player has the same time every turn.',
 linear:'Time increases as the bag empties. At half full, the timer is halfway between the starting time and the maximum.',
 balance:'Allow extra time when the risk of a rack with too few vowels or consonants increases. Turn times never decrease.'
};
$('bag').onclick=()=>{
 const cfg=s.cfg,balance=cfg.clock==='balance';
 if(english())return show('Time and tiles','<div class="summary"><b>'+fmt(duration)+'</b><span>'+englishClocks[cfg.clock]+'</span></div><p>'+englishRules[cfg.clock]+'</p><div class="log">On the board <b>'+Object.keys(board).length+'</b></div><div class="log">In the bag <b>'+(stats.unsure?'about ':'')+stats.bag+' of '+stats.full+'</b></div><p>We assume seven tiles per player while supplies last. The bag estimate includes unseen racks in the probability calculation.</p>'+(stats.unsure?'<p class="danger">Points-only entries or extra tiles make this estimate uncertain. Rack balance is disabled.</p>':'')+(balance?'<p>An unbalanced rack has at most one vowel or at most one consonant. Blanks count as either. This house rule uses the rise in risk since the start of the game.</p><div class="log">Starting risk <b>'+pct(stats.start)+'</b></div><div class="log">Current risk <b>'+(stats.bag&&!stats.unsure?pct(stats.p):'–')+'</b></div>':''));
 show('Tid og brikker','<div class="summary"><b>'+fmt(duration)+'</b><span>'+clockLabels[cfg.clock]+'</span></div><p>'+explain[cfg.clock]+'</p><div class="log">På brættet <b>'+Object.keys(board).length+'</b></div><div class="log">I posen <b>'+(stats.unsure?'ca. ':'')+stats.bag+' af '+stats.full+'</b></div><p>Vi regner med syv brikker pr. spiller, så længe der er nok i posen. Vi ved ikke, hvem der har hvilke bogstaver.</p>'+(stats.unsure?'<p class="danger">Manuelle point eller brikker uden for sættet gør optællingen usikker. Bogstavbalancen bruges ikke i denne beregning.</p>':'')+(balance?'<p>En skæv hånd har højst én vokal eller højst én konsonant blandt syv brikker. En blank kan være begge dele. Risikoen i en tilfældig hånd beregnes uden tilbagelægning.</p><div class="log">Risiko ved start <b>'+pct(stats.start)+'</b></div><div class="log">Nu <b>'+(stats.bag&&!stats.unsure?pct(stats.p):'–')+'</b></div><p>Den relative stigning fra startrisikoen mod 100 % giver samme andel af den tid, der er tilbage op til maksimum. Tidligere tildelt turtid er minimum. Det er en husregel.</p>':''));
};
const pct=p=>(100*p).toFixed(1).replace('.',L(',','.'))+' %';
