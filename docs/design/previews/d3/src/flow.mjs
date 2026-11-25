import {spawn} from 'node:child_process';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const proto = resolve(dirname(fileURLToPath(import.meta.url)), '../muse-d3-prototype.html');
const port=9336;const chrome=spawn('google-chrome',['--headless=new','--no-sandbox',`--remote-debugging-port=${port}`,'--user-data-dir=/tmp/d3flow-landing','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let tabs;for(let i=0;i<40;i++){try{tabs=await (await fetch(`http://127.0.0.1:${port}/json`)).json();if(tabs.find(t=>t.type==='page'))break;}catch{}await sleep(250);}
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let id=0;const pend={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend[m.id]){pend[m.id](m);delete pend[m.id];}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params}));});
const ev=async x=>(await send('Runtime.evaluate',{expression:x,returnByValue:true})).result.result.value;
await send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url:'file://'+proto});await sleep(1200);
const steps=[['#s-landing .hero [data-go=signin]','signin'],['#google','rack'],['.coach [data-go=drawer]','drawer'],['#why summary','reason'],['#why summary','drawer'],['.sh-top .back','rack'],['.card.is-first .photo a','drawer'],['.scrim','rack']];
let fails=0;
for(const [sel,want] of steps){await ev(`document.querySelector('${sel}').click()`);await sleep(500);const st=await ev(`[current,[...document.querySelectorAll('.screen.in')].map(s=>s.id).join(),document.getElementById('o-drawer').classList.contains('in'),document.getElementById('why').open].join('|')`);const ok=st.startsWith(want+'|');if(!ok)fails++;console.log(sel,'->',st,ok?'OK':'FAIL')}
// back links
await ev(`location.hash='signin'`);await sleep(500);await ev(`document.querySelector('#s-signin .back').click()`);await sleep(500);console.log('signin back ->',await ev('current'));
await ev(`location.hash='code'`);await sleep(500);await ev(`document.querySelector('#s-code .back').click()`);await sleep(500);console.log('code back ->',await ev('current'));
await ev(`document.querySelector('#s-signin [data-go=code]').click()`);await sleep(500);await ev(`document.querySelector('#s-code .btn-primary').click()`);await sleep(500);console.log('code sign in ->',await ev('current'));
// browser back
await send('Runtime.evaluate',{expression:'history.back()'});await sleep(600);console.log('history.back ->',await ev('current'));
ws.close();chrome.kill();process.exit(fails?1:0);
