'use strict';
// Run: node tests/regression.cjs [--browser]
// Browser mode connects to an isolated Edge/Chromium on localhost:9335.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root,'词刻.html'),'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
const sandbox = {};
vm.runInNewContext(script.slice(0,script.indexOf('\n(() => {'))+'\nglobalThis.Core=Core;',sandbox);
const C = sandbox.Core;
let count=0;
function test(name,fn){fn();count++;console.log('PASS '+name);}
test('rounding carries into the next minute',()=>assert.equal(C.formatTime(59.999),'01:00.00'));
test('negative and non-finite formatting is safe',()=>{assert.equal(C.formatTime(-1),'00:00.00');assert.equal(C.formatTime(NaN),'00:00.00');});
test('timestamps support hundredths and milliseconds',()=>{assert.equal(C.parseTime('01:02.3'),62.3);assert.equal(C.parseTime('01:02.345'),62.345);assert.equal(C.parseTime('00:60.00'),null);assert.equal(C.parseTime('oops'),null);});
test('multi stamps preserve stable duplicate events and offset sign',()=>{const p=C.parseLyrics('[offset:500]\n[00:01.20][00:03.456]同一句\n[00:02.05]第二句\n[00:03.456]同刻另一句');assert.equal(p.lines.length,4);assert.ok(Math.abs(p.lines[0].time-.7)<1e-8);assert.equal(p.lines[2].text,'同一句');assert.equal(p.lines[3].text,'同刻另一句');});
test('offset at end and negative offset',()=>{assert.equal(C.parseLyrics('[00:01.00]a\n[offset:-500]').lines[0].time,1.5);assert.equal(C.parseLyrics('[00:00.10]a\n[offset:500]').lines[0].time,0);});
test('BOM, line endings, blank timed and plain lines',()=>{const p=C.parseLyrics('\uFEFF[ti:作品]\r\n[ar:作者]\r\n[00:01.00]你好 🎶\r\n\r\n[00:02.00]\r\n');assert.equal(p.title,'作品');assert.equal(p.lines.length,2);assert.equal(p.lines[1].text,'');assert.equal(C.parseLyrics('a\n\nb\n').lines.length,3);});
test('metadata and non-timestamp brackets are preserved safely',()=>{assert.equal(C.parseLyrics('[副歌]\n[99:99]bad').lines[0].text,'[副歌]');assert.equal(C.parseLyrics('<img src=x onerror=alert(1)>').lines[0].time,null);});
test('global offset applied exactly once on export / import',()=>{const p=C.defaultProject();p.title='歌曲';p.lines=[{text:'甲',time:9.8},{text:'乙',time:null}];p.offsetMs=300;const out=C.exportLrc(p);assert.ok(out.includes('[00:10.10]甲'));assert.ok(!out.includes('[offset:'));assert.equal(C.parseLyrics(out).lines[0].time,10.1);assert.ok(!out.includes('乙'));});
test('global offset clamps negative time',()=>{assert.equal(C.effectiveTime({time:.1},-300),0);assert.equal(C.effectiveTime({time:null},200),null);});
test('valid project roundtrip preserves all settings',()=>{const p=C.defaultProject();p.lines=[{text:'词',time:1.234}];p.loop={a:0,b:2,enabled:true};assert.equal(JSON.stringify(C.validateProject(JSON.parse(JSON.stringify(p)))),JSON.stringify(p));});
test('invalid JSON data is rejected rather than coerced',()=>{for(const data of [null,{},[],{...C.defaultProject(),version:2},{...C.defaultProject(),lines:[{text:'a',time:'1'}]},{...C.defaultProject(),lines:[{text:'a',time:Infinity}]},{...C.defaultProject(),offsetMs:'0'},{...C.defaultProject(),lines:[{text:'a\nb',time:0}]},{...C.defaultProject(),loop:{a:2,b:1,enabled:true}}])assert.throws(()=>C.validateProject(data));});
test('unknown project fields are stripped',()=>{const p={...C.defaultProject(),injected:'bad'};assert.equal(C.validateProject(p).injected,undefined);});
test('oversized input is rejected',()=>{assert.throws(()=>C.parseLyrics('a'.repeat(5001)));assert.throws(()=>C.parseLyrics('x\n'.repeat(10001)));});
test('100ms loop endpoints are validated as integer milliseconds',()=>{const p=C.defaultProject();p.loop={a:1.1,b:1.2,enabled:true};assert.equal(C.validateProject(p).loop.enabled,true);});
test('24-hour upper bound survives export and reimport',()=>{const p=C.defaultProject();p.lines=[{text:'结尾',time:86400}];p.offsetMs=1000;assert.equal(C.parseLyrics(C.exportLrc(p)).lines[0].time,86400);});
test('large Chinese project and replacement character survive roundtrip',()=>{const p=C.defaultProject();p.lines=Array.from({length:1000},()=>({text:'汉'.repeat(999)+'�',time:null}));const encoded=JSON.stringify(p);assert.ok(Buffer.byteLength(encoded)>2_000_000);assert.equal(C.validateProject(JSON.parse(encoded)).lines.length,1000);});
console.log(`Core: ${count} tests passed.`);

async function browserTests(){
 const {chromium}=require('playwright');
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9335');
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
 const page=await context.newPage();
 try {
 const errors=[], requests=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
 page.on('dialog',d=>d.accept());
 const artifacts=path.join(__dirname,'artifacts');fs.mkdirSync(artifacts,{recursive:true});
 // 12 seconds of a low-volume generated tone; no third-party media.
 const rate=16000,seconds=12,pcm=Buffer.alloc(rate*seconds*2),wav=Buffer.alloc(44+pcm.length);
 for(let i=0;i<rate*seconds;i++)pcm.writeInt16LE(Math.round(Math.sin(i/rate*2*Math.PI*220)*300),i*2);
 wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40);pcm.copy(wav,44);
 const audioPath=path.join(artifacts,'测试音频.wav');fs.writeFileSync(audioPath,wav);
 async function check(name,fn){await fn();count++;console.log('PASS browser: '+name);}
 // Settings are deliberately hidden when closed, including on short/mobile viewports.
 async function openSettings(){
  if(await page.locator('#toggleInspector').getAttribute('aria-expanded')!=='true')await page.locator('#toggleInspector').click();
  await page.locator('#inspector').waitFor({state:'visible'});
 }
 async function closeSettings(){
  if(await page.locator('#toggleInspector').getAttribute('aria-expanded')==='true')await page.locator('#closeInspector').click();
  await page.locator('#inspector').waitFor({state:'hidden'});
 }
 async function withSettings(fn){await openSettings();try{await fn();}finally{await closeSettings();}}
 async function fillSetting(id,value){await withSettings(()=>page.locator('#'+id).fill(value));}
 async function assertWorkspace(viewport){
  await page.setViewportSize(viewport);
  await closeSettings();
  // Let resize/media queries and any programmatic follow scrolling settle.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const geometry=await page.evaluate(()=>{
   const rows=document.getElementById('rows'),box=rows.getBoundingClientRect();
   const dock=document.querySelector('.player-dock').getBoundingClientRect();
   const controls=['mark','play','seek'].map(id=>{
    const el=document.getElementById(id),r=el.getBoundingClientRect();
    const samples=[.2,.5,.8].map(ratio=>{
     const hit=document.elementFromPoint(r.left+r.width*ratio,r.top+r.height/2);
     return hit===el||el.contains(hit);
    });
    return {id,x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,samples};
   });
   return {width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth>innerWidth,
    pageOverflow:document.documentElement.scrollHeight>innerHeight+1,listHeight:rows.clientHeight,
    listTop:box.top,listBottom:box.bottom,dockTop:dock.top,dockBottom:dock.bottom,controls};
  });
  const label=`${viewport.width}×${viewport.height}: ${JSON.stringify(geometry)}`;
  assert.equal(geometry.overflow,false,label);assert.equal(geometry.pageOverflow,false,label);
  // 360px-high windows need a useful editing slot, not the desktop's 200px minimum.
  assert.ok(geometry.listHeight>=(viewport.height<=390?80:viewport.height<=600?120:200),label);
  assert.ok(geometry.listTop>=0&&geometry.listBottom<=geometry.dockTop+1,label);
  assert.ok(geometry.dockBottom<=geometry.height+1,label);
  for(const control of geometry.controls){
   assert.ok(control.width>0&&control.height>0&&control.x>=0&&control.y>=0&&control.right<=geometry.width+1&&control.bottom<=geometry.height+1,label);
   assert.ok(control.samples.every(Boolean),`${control.id} is covered: ${label}`);
  }
 }
 await page.goto(pathToFileURL(path.join(root,'词刻.html')).href);
 await check('file protocol opens with no dependencies',async()=>{assert.equal(await page.title(),'词刻 · Lyric Studio');assert.equal(await page.locator('#completion').innerText(),'已完成 0 / 0 行');});
 await page.screenshot({path:path.join(artifacts,'light-empty.png'),fullPage:true});
 await page.locator('#pasteLyrics').click();
 await page.locator('#pasteText').fill('第一句测试歌词\n第二句测试歌词\n\n最后一句 <img src=x onerror=alert(1)>');
 await page.locator('#applyPaste').click();
 await check('plain import retains blank and renders HTML as text',async()=>{assert.equal(await page.locator('.row').count(),4);assert.equal(await page.locator('.rows img').count(),0);});
 await page.locator('#audioFile').setInputFiles(audioPath);
 await page.waitForFunction(()=>!document.getElementById('play').disabled);
 await check('local WAV metadata loads',async()=>assert.equal(await page.locator('#duration').innerText(),'/ 00:12.00'));
 await check('play click returns keyboard focus and space pauses',async()=>{await page.locator('#play').click();assert.equal(await page.evaluate(()=>document.activeElement.id),'rows');await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>document.getElementById('audio').paused),true);});
 await page.evaluate(()=>{document.getElementById('audio').currentTime=2;});await page.locator('#rows').focus();await page.keyboard.press('Enter');
 await check('stamp subtracts configured reaction and selects next',async()=>{assert.equal(await page.locator('.timestamp').first().innerText(),'00:01.85');assert.equal(await page.locator('.row.selected').getAttribute('data-index'),'1');});
 await check('repeat Enter does not stamp successive rows',async()=>{await page.locator('#rows').dispatchEvent('keydown',{key:'Enter',repeat:true,bubbles:true});assert.equal(await page.locator('#completion').innerText(),'已完成 1 / 4 行');});
 await check('undo and redo restore stamp plus selection',async()=>{await page.keyboard.press('Control+z');assert.equal(await page.locator('.timestamp').first().innerText(),'--:--.--');await page.keyboard.press('Control+Shift+z');assert.equal(await page.locator('.timestamp').first().innerText(),'00:01.85');});
 await check('row seek button on right seeks and restores keyboard focus',async()=>{await page.locator('.row-seek').first().click();assert.equal(await page.evaluate(()=>document.activeElement.id),'rows');});
 await check('fine nudge operates on selected stamp',async()=>{await page.keyboard.press('Control+ArrowRight');await page.keyboard.press('Shift+ArrowLeft');assert.equal(await page.locator('.timestamp').first().innerText(),'00:01.94');});
 await check('input focus does not operate timeline',async()=>{await withSettings(async()=>{await page.locator('#title').fill('浏览器测试作品');await page.keyboard.press('Enter');await page.keyboard.press('Delete');assert.equal(await page.locator('#completion').innerText(),'已完成 1 / 4 行');});await page.locator('#rows').focus();});
 await check('inline click timestamp and double-click lyric editing preserves millisecond times without dialog',async()=>{
  await page.locator('.timestamp').first().click();
  assert.equal(await page.locator('dialog[open]').count(),0);
  const timeInput=page.locator('.inline-time-input');
  await timeInput.fill('00:01.234');await timeInput.press('Enter');
  await page.locator('.timestamp').first().click();
  assert.equal(await page.locator('.inline-time-input').inputValue(),'00:01.234');
  await page.locator('.inline-time-input').press('Escape');
  await page.locator('.lyric-text').first().dblclick();
  assert.equal(await page.locator('dialog[open]').count(),0);
  const textInput=page.locator('.inline-text-input');
  await textInput.fill('第一句：编辑后');await textInput.press('Enter');
  assert.equal(await page.locator('.lyric-text').first().innerText(),'第一句：编辑后');
 });
 await check('centered lyrics and font size controls right of addLine',async()=>{
  const align=await page.locator('.lyric-text').first().evaluate(el=>getComputedStyle(el).textAlign);
  assert.equal(align,'center');
  const addBox=await page.locator('#addLine').boundingBox(),fontBox=await page.locator('.font-size-control').boundingBox();
  assert.ok(fontBox.x>=addBox.x+addBox.width-1);
  await page.locator('#fontLarger').click();await page.locator('#fontLarger').click();
  assert.equal(await page.locator('#fontReset').innerText(),'20');
  assert.equal(await page.locator('.lyric-text').first().evaluate(el=>getComputedStyle(el).fontSize),'20px');
  await page.locator('#fontSmaller').click();assert.equal(await page.locator('#fontReset').innerText(),'18');
  await page.locator('#fontReset').click();assert.equal(await page.locator('#fontReset').innerText(),'16');
 });
 await check('find and replace highlights, replaces, and supports undo',async()=>{
  await page.locator('#rows').focus();await page.keyboard.press('Control+f');
  assert.equal(await page.locator('#findBar').evaluate(el=>el.hidden),false);
  await page.locator('#findInput').fill('测试');
  assert.equal(await page.locator('#findCount').innerText(),'1 / 1');
  assert.equal(await page.locator('mark.find-match').count(),1);
  await page.locator('#replaceInput').fill('示例');
  await page.locator('#replaceAll').click();
  assert.equal(await page.locator('.lyric-text').nth(1).innerText(),'第二句示例歌词');
  await page.locator('#closeFind').click();
  assert.equal(await page.locator('#findBar').evaluate(el=>el.hidden),true);
  await page.keyboard.press('Control+z');
  assert.equal(await page.locator('.lyric-text').nth(1).innerText(),'第二句测试歌词');
 });
 await check('add / delete line with undo',async()=>{await page.locator('#addLine').click();const textInput=page.locator('.inline-text-input');await textInput.fill('新增行');await textInput.press('Enter');assert.equal(await page.locator('.row').count(),5);await page.locator('.row-delete').nth(1).click();assert.equal(await page.locator('.row').count(),4);await page.locator('#rows').focus();await page.keyboard.press('Control+z');assert.equal(await page.locator('.row').count(),5);await page.keyboard.press('Control+y');assert.equal(await page.locator('.row').count(),4);});
 await check('drag and drop audio file loads automatically',async()=>{
  const wavBase64=wav.toString('base64');
  await page.evaluate(b64=>{
   const bin=atob(b64),bytes=new Uint8Array(bin.length);
   for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
   const file=new File([bytes],'拖入音频.wav',{type:'audio/wav'});
   const dt=new DataTransfer();dt.items.add(file);
   window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));
  },wavBase64);
  await page.waitForFunction(()=>document.getElementById('audioName').textContent==='拖入音频.wav'&&!document.getElementById('play').disabled);
  // Restore original audio file name for subsequent tests.
  await page.locator('#audioFile').setInputFiles(audioPath);
  await page.waitForFunction(()=>document.getElementById('audioName').textContent==='测试音频.wav'&&!document.getElementById('play').disabled);
 });
 await check('global shift matches live preview',async()=>{await fillSetting('offset','300');await page.locator('#rows').focus();await page.evaluate(()=>document.getElementById('audio').currentTime=1.6);await page.waitForFunction(()=>document.getElementById('previewMain').textContent==='第一句：编辑后');});
 await check('LRC download skips unmarked rows with explicit confirmation',async()=>{const pending=page.waitForEvent('download');await page.locator('#exportLrc').click();const download=await pending;const text=fs.readFileSync(await download.path(),'utf8');assert.ok(text.includes('[00:01.53]第一句：编辑后'));assert.ok(!text.includes('第二句测试'));fs.writeFileSync(path.join(artifacts,'export-test.lrc'),text);});
 let savedProject;
 await check('JSON export preserves raw time and offset separately',async()=>{const pending=page.waitForEvent('download');await page.locator('#saveProject').click();const d=await pending;savedProject=JSON.parse(fs.readFileSync(await d.path(),'utf8'));assert.equal(savedProject.lines[0].time,1.234);assert.equal(savedProject.offsetMs,300);});
 await check('invalid project import leaves current state untouched',async()=>{await page.locator('#projectFile').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"version":1,"lines":[]}')});await page.waitForFunction(()=>document.getElementById('toast').textContent.startsWith('打开失败'));assert.equal(await page.locator('.row').count(),4);});
 await check('A-B invalid range rejected; valid range loops',async()=>{await withSettings(async()=>{await page.locator('#toggleLoop').click();assert.equal(await page.locator('#toggleLoop').getAttribute('aria-pressed'),'false');await page.evaluate(()=>document.getElementById('audio').currentTime=2);await page.locator('#setA').click();await page.evaluate(()=>document.getElementById('audio').currentTime=4);await page.locator('#setB').click();await page.locator('#toggleLoop').click();assert.equal(await page.locator('#toggleLoop').getAttribute('aria-pressed'),'true');});await page.locator('#play').click();await page.evaluate(()=>document.getElementById('audio').currentTime=4.1);await page.waitForFunction(()=>document.getElementById('audio').currentTime<3);await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>document.getElementById('audio').paused),true);});
 await check('multiple-stamp LRC import + metadata offset',async()=>{await page.locator('#lyricsFile').setInputFiles({name:'test.lrc',mimeType:'text/plain',buffer:Buffer.from('[ti:测试曲]\n[offset:500]\n[00:01.20][00:03.456]同一句\n[00:02.05]第二句\n[00:03.456]同刻另一句','utf8')});await page.waitForFunction(()=>document.getElementById('title').value==='测试曲');assert.equal(await page.locator('.row').count(),4);assert.equal(await page.locator('.timestamp').first().innerText(),'00:00.70');assert.equal(await page.locator('#offset').inputValue(),'0');});
 await check('automatic save + refresh restores cached audio and position without autoplay',async()=>{
   await page.waitForFunction(()=>document.getElementById('cacheStatus').textContent.includes('已缓存'));
   await page.evaluate(()=>document.getElementById('audio').currentTime=3.25);
   await page.waitForFunction(()=>{
    const draft=JSON.parse(localStorage.getItem('cike.lyric-studio.draft.v1')||'null');
    return !!draft?.audioId&&Math.abs(draft.position-3.25)<.15&&draft.project.lines.length===4;
   });
   await page.reload();assert.equal(await page.locator('#audio').evaluate(audio=>audio.paused),true);
   await page.locator('#restoreDraft').click();
   await page.waitForFunction(()=>!document.getElementById('play').disabled&&Math.abs(document.getElementById('audio').currentTime-3.25)<.15);
   assert.equal(await page.locator('.row').count(),4);assert.equal(await page.locator('#audio').evaluate(audio=>audio.paused),true);
   await page.locator('#play').click();await page.waitForFunction(()=>!document.getElementById('audio').paused);await page.locator('#play').click();
  });
 await check('project import is a roundtrip',async()=>{await page.locator('#projectFile').setInputFiles({name:'roundtrip.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(savedProject))});await page.waitForFunction(()=>document.getElementById('offset').value==='300');assert.equal(await page.locator('.row').count(),4);});
 await check('redo branch is discarded after a new edit',async()=>{await page.locator('#rows').focus();await page.keyboard.press('Control+ArrowRight');await page.keyboard.press('Control+z');await page.keyboard.press('Shift+ArrowRight');assert.equal(await page.locator('#redo').isDisabled(),true);});
 await check('dark mode toggles and persists',async()=>{await page.locator('#theme').click();assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');assert.equal(await page.evaluate(()=>localStorage.getItem('cike.lyric-studio.theme')),'dark');});
 await check('mobile viewport has no horizontal page overflow',async()=>{await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);});
 await check('no script errors or network requests',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);});
 const isolated=await context.newPage();
 isolated.on('dialog',d=>d.accept());
 await isolated.addInitScript(()=>{Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError');}});});
 await isolated.goto(pathToFileURL(path.join(root,'词刻.html')).href);
 await check('blocked localStorage does not break editing',async()=>{await isolated.locator('#pasteLyrics').click();await isolated.locator('#pasteText').fill('依然可以编辑');await isolated.locator('#applyPaste').click();await isolated.waitForFunction(()=>document.getElementById('saveStatus').textContent.includes('自动保存不可用'));assert.equal(await isolated.locator('.row').count(),1);});
 await check('large UTF-8 project and legitimate replacement character can reopen',async()=>{const big=C.defaultProject();big.lines=Array.from({length:1000},()=>({text:'汉'.repeat(999)+'�',time:null}));await isolated.locator('#projectFile').setInputFiles({name:'large.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(big))});await isolated.waitForFunction(()=>document.querySelectorAll('.row').length===1000);assert.ok((await isolated.locator('.lyric-text').first().innerText()).endsWith('�'));});
 await check('invalid UTF-8 is rejected without replacing lyrics',async()=>{await isolated.locator('#lyricsFile').setInputFiles({name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from([0xff,0xfe,0x00])});await isolated.waitForFunction(()=>document.getElementById('toast').textContent.includes('不是有效的 UTF-8'));assert.equal(await isolated.locator('.row').count(),1000);});
 // Release the million-character stress page before screenshot and resize checks.
 await isolated.close();
 // Unified workspace regressions use generated test lyrics, never a real song.
 await page.setViewportSize({width:1440,height:900});
 if(await page.locator('html').getAttribute('data-theme')==='dark')await page.locator('#theme').click();
 const workspace=C.defaultProject();workspace.title='统一工作台 · 生成测试歌词';workspace.artist='本地测试';workspace.audioName='测试音频.wav';
 const demo=['风从窗边轻轻经过','把未说完的话留给夜色','每一束光都有自己的方向','每一句歌都等一个时刻','在安静的地方听见回声','让下一段旋律慢慢靠近'];
 workspace.lines=Array.from({length:36},(_,i)=>({text:demo[i%demo.length],time:i<30?i*.3:null}));
 async function importWorkspace(project=workspace){
  await page.locator('#projectFile').setInputFiles({name:'workspace.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
  await page.waitForFunction(expected=>document.querySelectorAll('.row').length===36&&document.getElementById('title').value===expected.title&&document.querySelector('.lyric-text')?.textContent===expected.first&&document.getElementById('offset').value===String(expected.offset),{title:project.title,first:project.lines[0].text,offset:project.offsetMs});
 }
 await importWorkspace();
 await check('timestamp edits retain DOM nodes through compact undo and redo',async()=>{
  await page.locator('.row').first().click();await page.evaluate(()=>window.__stableRow=document.querySelector('.row'));
  await page.keyboard.press('Control+ArrowRight');assert.equal(await page.locator('.timestamp').first().innerText(),'00:00.10');
  assert.equal(await page.evaluate(()=>window.__stableRow===document.querySelector('.row')),true);
  await page.keyboard.press('Control+z');assert.equal(await page.locator('.timestamp').first().innerText(),'00:00.00');
  await page.keyboard.press('Control+y');assert.equal(await page.locator('.timestamp').first().innerText(),'00:00.10');
  assert.equal(await page.evaluate(()=>window.__stableRow===document.querySelector('.row')),true);
  await page.keyboard.press('Control+z');
 });
 await check('compact timestamp history composes with structural edits',async()=>{
  await page.keyboard.press('Control+ArrowRight');await page.locator('#addLine').click();await page.keyboard.press('Escape');
  assert.equal(await page.locator('.row').count(),37);await page.locator('#rows').focus();
  await page.keyboard.press('Control+z');assert.equal(await page.locator('.row').count(),36);
  await page.keyboard.press('Control+z');assert.equal(await page.locator('.timestamp').first().innerText(),'00:00.00');
  await page.keyboard.press('Control+y');assert.equal(await page.locator('.timestamp').first().innerText(),'00:00.10');
  await page.keyboard.press('Control+y');assert.equal(await page.locator('.row').count(),37);
  await page.keyboard.press('Control+z');await page.keyboard.press('Control+z');
 });
 await check('paused current and next lyric text updates without forced follow scrolling',async()=>{
  await page.evaluate(()=>document.getElementById('audio').currentTime=.1);await page.waitForFunction(()=>document.querySelector('.row.playing')?.dataset.index==='0');
  for(const index of [0,1]){
   await page.locator('.lyric-text').nth(index).dblclick();await page.locator('.inline-text-input').fill('暂停编辑测试'+index);await page.locator('.inline-text-input').press('Enter');
   const preview=index===0?'#previewMain':'#previewNext';assert.ok((await page.locator(preview).textContent()).includes('暂停编辑测试'+index));
   await page.locator('#rows').focus();await page.keyboard.press('Control+z');
  }
 });
 await page.evaluate(()=>window.scrollTo(0,0));
 await check('header, editor stage and player dock form one aligned workspace',async()=>{
  const header=await page.locator('header').boundingBox(),stage=await page.locator('.stage').boundingBox(),dock=await page.locator('.player-dock').boundingBox();
  assert.ok(header.y+header.height<=stage.y+1);assert.ok(stage.y+stage.height<=dock.y+1);
  for(const box of [stage,dock]){assert.ok(Math.abs(header.x-box.x)<=2);assert.ok(Math.abs(header.width-box.width)<=2);}
  assert.equal(await page.locator('.stage .editor #rows').count(),1);
  assert.equal(await page.locator('.stage aside#inspector.inspector-bar').count(),1);
  assert.equal(await page.locator('#inspector').evaluate(el=>el.hidden),true);
  assert.equal(await page.locator('#toggleInspector').getAttribute('aria-expanded'),'false');
  for(const id of ['title','artist','reaction','offset','speed','volume','toggleLoop','setA','setB'])assert.equal(await page.locator('#inspector #'+id).count(),1,id);
  for(const id of ['seek','play','back','forward','mark','nudgeBack','nudgeForward'])assert.equal(await page.locator('.player-dock #'+id).count(),1,id);
  assert.equal(await page.locator('.player-dock .dock-meta #saveStatus').count(),1);
 });
 await check('settings open by keyboard and Escape closes and returns focus',async()=>{
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:640,height:360}]){
   await page.setViewportSize(viewport);await page.locator('#toggleInspector').focus();await page.keyboard.press('Enter');
   assert.equal(await page.locator('#toggleInspector').getAttribute('aria-expanded'),'true');assert.equal(await page.locator('#inspector').isVisible(),true);
   if(viewport.width===390)assert.equal(await page.locator('#inspectorBackdrop').isVisible(),true);
   await page.locator('#title').focus();await page.keyboard.press('Escape');
   assert.equal(await page.locator('#inspector').evaluate(el=>el.hidden),true);assert.equal(await page.locator('#toggleInspector').getAttribute('aria-expanded'),'false');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'toggleInspector');
   assert.equal(await page.locator('#title').isVisible(),false);assert.equal(await page.locator('#inspectorBackdrop').isVisible(),false);
   // Hidden settings must not enter the tab order or steal normal keyboard input.
   for(let i=0;i<12;i++){await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.getElementById('inspector').contains(document.activeElement)),false);}
  }
  await page.setViewportSize({width:390,height:844});await openSettings();
  for(const id of ['openProjectMobile','saveProjectMobile']){assert.equal(await page.locator('#inspector #'+id).isVisible(),true);await page.locator('#'+id).focus();assert.equal(await page.evaluate(()=>document.activeElement.id),id);}
  await page.locator('#closeInspector').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'toggleInspector');
  await openSettings();await page.locator('#inspectorBackdrop').click({position:{x:4,y:4}});assert.equal(await page.locator('#inspector').isVisible(),false);
  await page.setViewportSize({width:1440,height:900});await page.locator('#toggleInspector').focus();await page.keyboard.press('Space');
  assert.equal(await page.locator('#toggleInspector').getAttribute('aria-expanded'),'true');
  await page.locator('#toggleInspector').focus();await page.keyboard.press('Space');
  assert.equal(await page.locator('#inspector').isVisible(),false);
 });
 await check('inspector traps modal focus and adapts across the desktop breakpoint',async()=>{
  await page.setViewportSize({width:1440,height:900});await openSettings();
  assert.equal(await page.locator('.editor').evaluate(el=>el.inert),false);
  await page.setViewportSize({width:390,height:844});await page.locator('#inspectorBackdrop').waitFor({state:'visible'});
  assert.equal(await page.locator('#inspector').getAttribute('aria-modal'),'true');assert.equal(await page.locator('.editor').evaluate(el=>el.inert),true);
  await page.locator('#closeInspector').focus();await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'saveProjectMobile');
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'closeInspector');
  await page.setViewportSize({width:1440,height:900});await page.locator('#inspectorBackdrop').waitFor({state:'hidden'});
  assert.equal(await page.locator('.editor').evaluate(el=>el.inert),false);assert.equal(await page.locator('#inspector').getAttribute('aria-modal'),null);await closeSettings();
 });
 await check('unified list includes all lines and distinguishes unmarked entries',async()=>{assert.equal(await page.locator('.row').count(),36);assert.equal(await page.locator('.timestamp.unset').count(),6);});
 await page.locator('.row').nth(2).click();
 await check('playback centers playing row without changing annotation selection',async()=>{await page.evaluate(()=>document.getElementById('audio').currentTime=6.1);await page.waitForFunction(()=>document.querySelector('.row.playing')?.dataset.index==='20');await page.waitForFunction(()=>{const box=document.getElementById('rows').getBoundingClientRect(),line=document.querySelector('.row.playing').getBoundingClientRect();return Math.abs((line.top+line.bottom-box.top-box.bottom)/2)<4;});assert.equal(await page.locator('.row.selected').getAttribute('data-index'),'2');});
 await check('manual browsing pauses follow but not highlighting',async()=>{await page.locator('#rows').dispatchEvent('wheel',{deltaY:-200});await page.locator('#rows').evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));await page.evaluate(()=>document.getElementById('audio').currentTime=8);await page.waitForFunction(()=>document.querySelector('.row.playing')?.dataset.index==='26');assert.equal(await page.locator('#followPreview').getAttribute('aria-pressed'),'false');assert.equal(await page.locator('#rows').evaluate(el=>el.scrollTop),0);await page.locator('#followPreview').click();await page.waitForFunction(()=>document.getElementById('rows').scrollTop>500);});
 await check('arrow-key browsing pauses follow while playback highlighting continues',async()=>{
  for(const key of ['ArrowDown','ArrowUp']){
   if(await page.locator('#followPreview').getAttribute('aria-pressed')!=='true')await page.locator('#followPreview').click();
   await page.locator('#rows').focus();await page.keyboard.press(key);
   assert.equal(await page.locator('#followPreview').getAttribute('aria-pressed'),'false');
   const selected=await page.locator('.row.selected').getAttribute('data-index');
   const time=key==='ArrowDown'?5.2:6.5,playing=key==='ArrowDown'?'17':'21';
   await page.evaluate(value=>document.getElementById('audio').currentTime=value,time);
   await page.waitForFunction(index=>document.querySelector('.row.playing')?.dataset.index===index,playing);
   assert.equal(await page.locator('.row.selected').getAttribute('data-index'),selected);
  }
 });
 await check('new stamp immediately updates timestamp and count',async()=>{await page.locator('.row').nth(35).click();await page.evaluate(()=>document.getElementById('audio').currentTime=9);await page.keyboard.press('Enter');assert.equal(await page.locator('.timestamp').nth(35).innerText(),'00:08.85');assert.equal(await page.locator('#completion').innerText(),'已完成 31 / 36 行');});
 await check('global offset is reflected in live playback highlighting',async()=>{await fillSetting('offset','300');await page.locator('#rows').focus();await page.evaluate(()=>document.getElementById('audio').currentTime=0.35);await page.waitForFunction(()=>document.querySelector('.row.playing')?.dataset.index==='0');});
 const viewports=[{width:1440,height:900},{width:1920,height:1080},{width:1366,height:768},{width:1024,height:600},{width:768,height:540},{width:390,height:844},{width:844,height:390},{width:320,height:568},{width:640,height:360},{width:960,height:540},{width:320,height:360},{width:390,height:360}];
 for(const viewport of viewports)await check(`usable list and unobstructed dock at ${viewport.width}x${viewport.height}`,()=>assertWorkspace(viewport));
 await check('restore banner plus extra-long generated lyrics preserves usable workspace',async()=>{
  const stress={...workspace,title:'恢复横幅与超长歌词 · 生成测试',offsetMs:300,lines:workspace.lines.map((line,i)=>({...line,text:`第${i+1}行：`+'超长测试歌词与无空格文本LongUnbrokenLyric'.repeat(24)}))};
  await importWorkspace(stress);
  const bannerWasHidden=await page.locator('#restoreBanner').evaluate(el=>el.hidden);
  try{
   // Display the real banner without triggering recovery and replacing the project.
   // This is a layout fixture; the actual restore operation is tested separately above.
   await page.locator('#restoreBanner').evaluate(el=>el.hidden=false);
   for(const viewport of viewports)await assertWorkspace(viewport);
  }finally{
   await page.locator('#restoreBanner').evaluate((el,hidden)=>el.hidden=hidden,bannerWasHidden);
   await importWorkspace({...workspace,offsetMs:300});
  }
 });
 // Clean screenshots of the new design (old split-* artifacts are not new-design evidence).
 await page.setViewportSize({width:1440,height:900});
 await page.locator('.row').nth(12).click();
 if(await page.locator('#followPreview').getAttribute('aria-pressed')!=='true')await page.locator('#followPreview').click();
 await page.evaluate(()=>{document.getElementById('audio').currentTime=3.4;document.getElementById('toast').hidden=true;});
 await page.waitForFunction(()=>document.querySelector('.row.playing')?.dataset.index==='10');
 await page.screenshot({path:path.join(artifacts,'workspace-light.png'),fullPage:true});
 await page.locator('#theme').click();await page.screenshot({path:path.join(artifacts,'workspace-dark.png'),fullPage:true});
 await page.locator('#theme').click();await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(artifacts,'workspace-mobile.png'),fullPage:true});
 await page.setViewportSize({width:640,height:360});await page.screenshot({path:path.join(artifacts,'workspace-short.png'),fullPage:true});
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 await require('./audio-cache.cjs')({browser,url:pathToFileURL(path.join(root,'词刻.html')).href,wav,check});
 console.log(`Total: ${count} tests passed. Browser artifacts: tests/artifacts`);
 } finally {
  console.log('Closing isolated test browser…');
  if(browser.isConnected()){
   const session=await browser.newBrowserCDPSession().catch(()=>null);
   if(session)await session.send('Browser.close').catch(()=>{});
   await browser.close().catch(()=>{});
  }
  console.log('Browser disconnected.');
 }
}
if(process.argv.includes('--browser'))browserTests().catch(e=>{console.error(e);process.exitCode=1;});
