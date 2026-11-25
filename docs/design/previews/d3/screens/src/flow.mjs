import {spawn} from 'node:child_process';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const proto = resolve(dirname(fileURLToPath(import.meta.url)), '../../muse-d3-prototype.html');
const port=9348;
const chrome=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu',`--remote-debugging-port=${port}`,'--user-data-dir=/tmp/d3flow-screens','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let tabs;for(let i=0;i<40;i++){try{tabs=await (await fetch(`http://127.0.0.1:${port}/json`)).json();if(tabs.find(t=>t.type==='page'))break;}catch{} await sleep(250);}
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);
let id=0;const pend={};const errs=[];ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend[m.id]){pend[m.id](m);delete pend[m.id];}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.exception?.description)};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.result.exceptionDetails?'ERR '+r.result.exceptionDetails.exception?.description:r.result.result.value};
await send('Page.enable');await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url:'file://'+proto+'#saved'});await sleep(900);
let fails=0;const t=async(name,js,expect)=>{const v=await ev(js);const ok=JSON.stringify(v)===JSON.stringify(expect);if(!ok)fails++;console.log(ok?'PASS':'FAIL',name,ok?'':JSON.stringify(v)+' != '+JSON.stringify(expect))};
const click=s=>ev(`document.querySelector(${JSON.stringify(s)}).click()`);
const cards=()=>ev(`document.querySelectorAll('#v-saved .card').length`);
await t('saved 5 cards','document.querySelectorAll("#v-saved .card").length',5);
await click('[data-chip="savedCat"][data-v="Dresses"]');await sleep(100);
await t('chip filters to 2','document.querySelectorAll("#v-saved .card").length',2);
await click('[data-act="clear"]').catch(()=>{});
await click('[data-chip="savedCat"][data-v="All"]');await sleep(100);
await ev(`(()=>{const q=document.querySelector('#s-saved.in .r-search input, #s-saved.shown .r-search input');q.value='skirt';q.dispatchEvent(new Event('input',{bubbles:true}))})()`);await sleep(100);
await t('search narrows to 2 (skirt + long dress)','document.querySelectorAll("#v-saved .card").length',2);
await ev(`(()=>{const q=document.querySelector('#s-saved.in .r-search input, #s-saved.shown .r-search input');q.value='zzz';q.dispatchEvent(new Event('input',{bubbles:true}))})()`);await sleep(100);
await t('no results state','!!document.querySelector("#v-saved .none")',true);
await click('#v-saved [data-act="clear"]');await sleep(100);
await t('clear restores 5','document.querySelectorAll("#v-saved .card").length',5);
// sort
await ev(`(()=>{const s=document.getElementById('sv-sort');s.value='price';s.dispatchEvent(new Event('change',{bubbles:true}))})()`);await sleep(100);
await t('sort price first is jeans-$98?','document.querySelector("#v-saved .card .price span").textContent',"$89");
// open drawer
await ev(`location.hash='#saved/dress'`);await sleep(500);
await t('drawer open','document.getElementById("o-drawer").classList.contains("in")',true);
await t('drawer title','document.querySelector("#sheet h2").textContent','Cobalt slip dress');
// pass
await ev(`document.querySelector('#sheet a[href="#saved/dress/pass"]').click()`);await sleep(500);
await t('dialog open','document.getElementById("o-dlg").classList.contains("in")',true);
await click('#dialog [data-quick]');await sleep(50);
await t('chip fills input','document.getElementById("reason-in").value',"I don't like this color on me");
await ev(`document.querySelector('#dialog form').requestSubmit()`);await sleep(600);
await t('back on saved, 4 cards','document.querySelectorAll("#v-saved .card").length',4);
await t('toast shown','document.getElementById("toast").classList.contains("on")',true);
await t('hash saved',"location.hash",'#saved');
// undo
await ev(`document.querySelector('#toast button').click()`);await sleep(300);
await t('undo restores 5','document.querySelectorAll("#v-saved .card").length',5);
// esc closes drawer
await ev(`location.hash='#saved/knit'`);await sleep(400);
await ev(`dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))`);await sleep(400);
await t('esc closes drawer','location.hash','#saved');
// unsave via heart
await ev(`document.querySelector('.card[data-pid="skirt"] [data-act="unsave"]').click()`);await sleep(500);
await t('unsave -> 4','document.querySelectorAll("#v-saved .card").length',4);
// bought
await ev(`location.hash='#saved/dress/bought'`);await sleep(500);
await ev(`document.querySelector('#dialog [data-act="skip"]').click()`);await sleep(500);
await ev(`location.hash='#closet'`);await sleep(700);
await t('closet now 5 pieces','document.querySelectorAll("#v-closet .card").length',5);
// closet filters
await ev(`(()=>{const s=document.querySelector('[data-sel="closetCat"]');s.value='Outerwear';s.dispatchEvent(new Event('change',{bubbles:true}))})()`);await sleep(100);
await t('category filter -> coat','document.querySelectorAll("#v-closet .card").length',1);
await t('subcategory enabled','document.querySelector('+JSON.stringify('[data-sel="closetSub"]')+').disabled',false);
await ev(`UI.closetCat='All';renderCloset()`);
// remove flow
await ev(`location.hash='#closet/pants/remove'`);await sleep(500);
await ev(`document.querySelector('#dialog [data-act="do-remove"]').click()`);await sleep(600);
await t('removed -> 4','document.querySelectorAll("#v-closet .card").length',4);
await t('drawer closed after remove','document.getElementById("o-drawer").classList.contains("shown")',false);
// add piece
await ev(`location.hash='#closet/add'`);await sleep(500);
await ev(`document.querySelector('#dialog form').requestSubmit()`);await sleep(100);
await t('add validates','document.getElementById("ap-err").textContent.length>0',true);
await ev(`(()=>{ap=document;document.getElementById('ap-url').value='https://www.cos.com/x';document.getElementById('ap-title').value='Linen shirt';document.getElementById('ap-price').value='89'})()`);
await ev(`document.querySelector('#dialog form').requestSubmit()`);await sleep(600);
await t('added -> 5','document.querySelectorAll("#v-closet .card").length',5);
// style
await ev(`location.hash='#style'`);await sleep(700);
await t('style rows (8 + bought dress)','document.querySelectorAll("#v-style .rrow").length',9);
await click('[data-chip="rowFilter"][data-v="Passed"]');await sleep(100);
await t('passed filter -> 3 (+0? dress passed no, skirt unsaved)','document.querySelectorAll("#v-style .rrow").length',3);
await click('[data-chip="rowFilter"][data-v="all"]');
await click('[data-act="edit"][data-rid="r6"]');await sleep(100);
await t('edit input','!!document.getElementById("re-r6")',true);
await ev(`document.getElementById('re-r6').value='Wrong color for me';document.querySelector('form[data-form=edit]').requestSubmit()`);await sleep(200);
await t('edit saved','document.querySelector(\'[data-rid="r6"] .rreason\').textContent','Wrong color for me');
await ev(`location.hash='#style/del-r6'`);await sleep(500);
await ev(`document.querySelector('#dialog [data-act="do-del"]').click()`);await sleep(500);
await t('deleted row','!!document.querySelector(\'.rrow[data-rid="r6"]\')',false);
await t('lead-agent note','document.querySelector(".sum-share").textContent.includes("first agent")',true);
await t('agents link in note','document.querySelector(".sum-share a").getAttribute("href")','../d2/d2-preview.html#agents');
await t('no in-your-words form','!document.getElementById("words-form") && !document.getElementById("own-words")',true);
// menu & signout
await ev(`document.querySelector('#s-saved.in .js-orb, #s-style.in .js-orb, .screen.in .r-nav .js-orb, .screen.shown .r-nav .js-orb').click()`);await sleep(300);
await t('menu open','document.getElementById("menu").classList.contains("in")',true);
await click('#so-open');await sleep(500);
await t('signout dialog','document.querySelector("#dialog h2").textContent','Sign out of Muse?');
await t('signout link','document.querySelector("#dialog a.btn-danger").getAttribute("href")','#landing');
console.log('JS errors',errs);
if(errs.length) fails++;
ws.close();chrome.kill();process.exit(fails?1:0);
