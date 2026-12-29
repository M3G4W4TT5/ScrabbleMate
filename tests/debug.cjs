// Optional browser smoke tests for the temporary camera recorder. The app
// itself still has no third-party JS dependencies. No webcam is requested.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const url='https://scrabblemate.test/';
const html=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
let chromium;
try{({chromium}=require('playwright'))}catch{}
const executablePath=process.env.CHROMIUM_PATH||chromium?.executablePath();
const skip=!executablePath||!fs.existsSync(executablePath)?'Requires Playwright and Chromium':false;

for(const blocked of [false,true])test('camera log with '+(blocked?'blocked storage':'IndexedDB'),{skip},async t=>{
 const browser=await chromium.launch({executablePath});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 if(blocked)await page.addInitScript(()=>Object.defineProperty(window,'indexedDB',{value:undefined}));
 await page.route('**/*',route=>route.request().url()===url?
  route.fulfill({contentType:'text/html; charset=utf-8',body:html}):route.abort());
 await page.goto(url);
 await page.selectOption('#mode','camera');
 if(!await page.locator('#debugCheck').count()){
  assert.equal(await page.evaluate(()=>cameraDebug),null);
  return t.skip('Recorder omitted at build time');
 }
 assert.equal(await page.isChecked('#debugCheck'),false);
 await page.click('#setupSubmit');
 // A completely black image exercises a failed scan and the real pixel
 // transfer to the worker. Framing checks should never enter the export.
 const scan=framing=>page.evaluate(async framing=>{
  const image=new Image(),c=canvas(320,270);
  c.getContext('2d').fillRect(0,0,c.width,c.height);
  image.src=c.toDataURL();await image.decode();
  if(framing)await processFrame(image);
  else await readPhoto(image);
 },framing);
 await scan(false);
 assert.equal(await page.evaluate(()=>s.debug),undefined);
 await page.click('#cancelEntry');
 await page.click('#settings');
 await page.check('#debugCheck');
 await page.click('#setupSubmit');
 await scan(true);
 assert.equal(await page.evaluate(()=>s.debug.scans),0);
 await scan(false);
 await page.click('#cancelEntry');
 await page.click('#finishBtn');
 await page.click('#adjust button');
 const [download]=await Promise.all([page.waitForEvent('download'),page.click('#debugDownload')]);
 const manifest=JSON.parse(execFileSync('python3',['-c',`
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    data = z.read('manifest.json')
    frame = json.loads(data)['scans'][0]['frames'][0]
    assert z.read(frame['file']).startswith(bytes([255, 216]))
    sys.stdout.buffer.write(data)
`,await download.path()]));
 assert.equal(manifest.scans.length,1);
 assert.equal(manifest.scans[0].frames.length,1);
 assert.equal(manifest.scans[0].result.detected,false);
 assert.equal(manifest.scans[0].width,320);
 assert.deepEqual(manifest.outcomes,[]);
 if(!blocked){
  await page.reload();
  await page.click('#historyBtn');
  assert.equal(await page.isVisible('#debugDownload'),true);
 }else assert.ok(await page.textContent('#debugMessage'));
 await page.click('#debugDelete');
 await page.click('#ok');
 await page.waitForFunction(()=>!s.debug);
 assert.ok(await page.evaluate(()=>s.final));
 assert.deepEqual(errors,[]);
});
