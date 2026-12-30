// Exercise the browser's native Enter handling on a real grid button.
// The test supplies a reading directly and never requests camera access.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
let chromium;
try{({chromium}=require('playwright'))}catch{}
const executablePath=process.env.CHROMIUM_PATH||chromium?.executablePath();
const skip=!chromium||!executablePath||!fs.existsSync(executablePath)?'Requires Playwright and Chromium':false;

test('Enter confirms the remaining move after removing camera errors',{skip},async t=>{
 const browser=await chromium.launch({executablePath});
 t.after(()=>browser.close());
 const url='https://scrabblemate.test/';
 const body=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
 const page=await browser.newPage({viewport:{width:1440,height:940},reducedMotion:'reduce'});
 await page.route('**/*',route=>route.request().url()===url?
  route.fulfill({contentType:'text/html; charset=utf-8',body}):route.abort());
 await page.goto(url);
 await page.evaluate(()=>{
  if(modal.open)modal.close();
  s.cfg.mode='camera';s.sound=false;refresh();
  const view={cells:{16:'I',40:'?',112:'S',113:'O',114:'L'},blanks:[40],uncertain:[]};
  reviewPhoto({selected:0,views:[view],guesses:{},ready:true,ambiguous:false});
 });
 const cell=i=>page.locator('#board .cell').nth(i);
 await cell(16).click();
 await page.keyboard.press('Enter');
 assert.equal(await page.evaluate(()=>s.turns.length),0);
 assert.equal(await page.locator('#scan').isDisabled(),true);
 await cell(40).click();
 assert.equal(await page.evaluate(()=>s.turns.length),0);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'scan');
 const draftMove=await page.evaluate(()=>({start:selected,word:word.value,points:draft.points,added:draft.added}));
 assert.equal(draftMove.start,112);
 assert.equal(draftMove.word,'SOL');
 await page.keyboard.press('Enter');
 const turns=await page.evaluate(()=>s.turns);
 assert.equal(turns.length,1);
 assert.deepEqual(turns[0].added,draftMove.added);
 assert.equal(turns[0].points,draftMove.points);
});

test('an automatically omitted mark can be restored and only committed moves advance memory',{skip},async t=>{
 const browser=await chromium.launch({executablePath});
 t.after(()=>browser.close());
 const url='https://scrabblemate.test/';
 const body=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
 const page=await browser.newPage({viewport:{width:1440,height:940},reducedMotion:'reduce'});
 await page.route('**/*',route=>route.request().url()===url?
  route.fulfill({contentType:'text/html; charset=utf-8',body}):route.abort());
 await page.goto(url);
 await page.evaluate(()=>{
  if(modal.open)modal.close();
  s.cfg.mode='camera';s.sound=false;refresh();
  window.fakeScan=()=>reviewPhoto({
   selected:0,ready:true,guesses:{},ambiguous:false,
   texture:{samples:new Uint8Array(32400),shift:[0,.6]},
   views:[{cells:{112:'S',113:'O',114:'L'},suppressed:{p:127,letter:'I'},blanks:[],uncertain:[]}]
  });
  fakeScan();
 });
 assert.equal(await page.evaluate(()=>word.value),'SOL');
 await page.locator('#restoreRead').click();
 assert.equal(await page.locator('#scan').isDisabled(),true);
 assert.equal(await page.evaluate(()=>review.conflicts[127].c),'I');
 await page.locator('#cancelRead').click();
 assert.equal(await page.evaluate(()=>lastBoard),null);
 await page.evaluate(()=>fakeScan());
 await page.locator('#scan').click();
 const info=await page.evaluate(()=>[lastBoard.samples.length,lastBoard.positions,JSON.stringify(s).includes('"samples"')]);
 assert.deepEqual(info,[32400,['112','113','114'],false]);
 assert.equal(await page.evaluate(()=>{stopCam();return lastBoard}),null);
});
