import {spawn} from 'node:child_process';
import fs from 'node:fs';
const port=9347;
const chrome=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu',`--remote-debugging-port=${port}`,'--user-data-dir=/tmp/d3scr','--hide-scrollbars','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let tabs;for(let i=0;i<40;i++){try{tabs=await (await fetch(`http://127.0.0.1:${port}/json`)).json();if(tabs.find(t=>t.type==='page'))break;}catch{} await sleep(250);}
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pend={};const logs=[];ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend[m.id]){pend[m.id](m);delete pend[m.id];}if(m.method==='Runtime.exceptionThrown')logs.push(JSON.stringify(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text))};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.result.exceptionDetails?('ERR '+JSON.stringify(r.result.exceptionDetails.exception?.description)):(r.result.result?r.result.result.value:r)};
await send('Page.enable');await send('Runtime.enable');
const dir=process.cwd().replace(/\/src$/,'');
const url='file://'+dir+'/muse-d3-screens.html';
// [name, hash, type, pre-js]
const ALL=[
 ['saved','#saved','page'],['saved-empty','#saved-empty','page'],['saved-drawer','#saved/dress','sheet'],['saved-drawer-why','#saved/dress/why','sheet'],['saved-pass','#saved/dress/pass','dlg'],['saved-bought','#saved/dress/bought','dlg'],
 ['saved-filtered','#saved','page',`document.querySelector('[data-chip="savedCat"][data-v="Dresses"]').click()`],
 ['closet','#closet','page'],['closet-empty','#closet-empty','page'],['closet-drawer','#closet/pants','sheet'],['closet-drawer-added','#closet/belt','sheet'],['closet-remove','#closet/pants/remove','dlg'],['closet-add','#closet/add','dlg'],
 ['closet-filtered','#closet','page',`document.querySelector('[data-chip="closetSrc"][data-v="Added by you"]').click()`],
 ['style','#style','page'],['style-empty','#style-empty','page'],['style-drawer','#style/jacket','sheet'],['style-delete','#style/del-r6','dlg'],
 ['style-edit','#style','page',`document.querySelector('[data-act="edit"][data-rid="r6"]').click()`],
 ['signout','#signout','dlg'],
 ['search','#saved','page',`(()=>{if(innerWidth>720){const q=document.getElementById('q');q.focus();q.value='skirt';q.dispatchEvent(new Event('input',{bubbles:true}))}else{document.getElementById('m-search').click();const q=document.getElementById('q');q.value='skirt';q.dispatchEvent(new Event('input',{bubbles:true}))}})()`],
 ['closet-filters-open','#closet','page',`(()=>{if(innerWidth<=720)document.getElementById('m-filter').click()})()`],
 ['menu','#saved','vp',`document.querySelector(innerWidth>720?'#orb':'#orb2').click()`],
];
const only=process.argv[2]?process.argv[2].split(','):null;
const sizes=process.argv[3]?process.argv[3].split(',').map(Number):[1280,390];
for(const w of sizes){
 const vh=w===390?844:800, dpr=w===390?2:1;
 for(const [name,hash,type,pre] of ALL){
  if(only&&!only.includes(name))continue;
  await send('Emulation.setDeviceMetricsOverride',{width:w,height:vh,deviceScaleFactor:dpr,mobile:w===390});
  await send('Page.navigate',{url:'about:blank'});await sleep(150);
  await send('Page.navigate',{url:url+hash});await sleep(900);
  if(pre){const r=await ev(pre);if(String(r).startsWith('ERR'))console.log('PRE',r);await sleep(500)}
  let h=vh;
  if(type==='page')h=await ev('Math.ceil(document.documentElement.scrollHeight)');
  if(type==='sheet')h=await ev(`Math.max(${vh},Math.ceil(document.querySelector('.sh-body').scrollHeight+64))`);
  if(type==='dlg'&&name==='closet-add'&&w===390)h=Math.max(vh,await ev(`document.querySelector('#dialog').scrollHeight+32`));
  const over=await ev('document.documentElement.scrollWidth>innerWidth');
  await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:dpr,mobile:w===390});await sleep(450);
  const shot=await send('Page.captureScreenshot',{format:'png'});
  const f=`${dir}/${name}-${w}.png`;fs.writeFileSync(f,Buffer.from(shot.result.data,'base64'));
  console.log(name,w,h,'hscroll='+over);
 }
}
if(logs.length)console.log('JS ERRORS',logs);
ws.close();chrome.kill();process.exit(0);
