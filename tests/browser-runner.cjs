'use strict';
// Launch only a disposable browser owned by this process, never a daily profile.
// Run: node tests/browser-runner.cjs [absolute path to Edge/Chromium]
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
async function main(){
 const executable=process.argv[2]||['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find(p=>fs.existsSync(p));
 if(!executable)throw new Error('Please provide an Edge or Chromium executable path.');
 // Refuse to attach the regression suite to an existing debug browser.
 try{const response=await fetch('http://127.0.0.1:9335/json/version',{signal:AbortSignal.timeout(1500)});if(response.ok)throw new Error('DEBUG_PORT_IN_USE');}catch(error){if(error.message==='DEBUG_PORT_IN_USE')throw new Error('Port 9335 is already in use; close the dedicated test browser first.');}
 const browser=await chromium.launch({executablePath:executable,headless:true,args:['--remote-debugging-port=9335','--disable-gpu','--autoplay-policy=no-user-gesture-required']});
 try{
  const code=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,[path.join(__dirname,'regression.cjs'),'--browser'],{stdio:'inherit'});child.once('error',reject);child.once('exit',code=>resolve(code??1));});
  if(code)process.exitCode=code;
 }finally{await browser.close().catch(()=>{});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
