const IC={
 x:'{{X}}',heart:'{{HEART}}',heartOn:'{{HEARTON}}',chevl:'{{CHEVL}}',chevd:'{{CHEVD}}',ext:'{{EXT}}',trash:'{{TRASH}}',xsm:'{{XSM}}'
};
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const money=n=>'$'+Number(n).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2});

/* ---------- fixtures (rack/preview-fixtures.js ids, titles, brands, prices, why_picked) ---------- */
const P={
 dress:{id:'preview-dress',brand:'Reformation',name:'Cobalt slip dress',cat:'Dresses',sub:'Mini',price:228,was:320,why:'The slip is simple, and cobalt is a color she already wears.'},
 tee:{id:'preview-tee',brand:'COS',name:'Boxy cotton tee',cat:'Tops',sub:'T-Shirts',price:45,why:'A plain tee with a shoulder she likes.'},
 knit:{id:'preview-knit',brand:'Arket',name:'Ivory merino crew',cat:'Sweaters & Knits',sub:'Pullovers',price:89,why:'The ivory knit is quiet and warm enough for the office.'},
 jeans:{id:'preview-jeans',brand:'Everlane',name:'Straight jean',cat:'Jeans',sub:'Straight',price:98,why:'A straight leg she already reaches for.'},
 pants:{id:'preview-pants',brand:'Toteme',name:'Wide wool trouser',cat:'Pants',sub:'Wide Leg',price:340,why:'The wool trouser is already in the closet.'},
 skirt:{id:'preview-skirt',brand:'Madewell',name:'Black midi skirt',cat:'Skirts & Shorts',sub:'Midi & Maxi Skirts',price:128,why:'The midi length works with the knits.'},
 coat:{id:'preview-coat',brand:'A.P.C.',name:'Wool overshirt',cat:'Outerwear',sub:'Jackets',price:275,why:'A coat that layers over the ivory crew.'},
 active:{id:'preview-active',brand:'Outdoor Voices',name:'Exercise dress',cat:'Activewear',sub:'Other',price:100,was:130,why:'She wears this to walk, not as a dress for dinner.'},
 belt:{id:'preview-belt',brand:'Cuyana',name:'Narrow leather belt',cat:'Accessories',sub:'Belts',price:78,nophoto:true,why:'A narrow belt for the wool trouser. No photo was on the page.'},
 long:{id:'preview-long',brand:'& Other Stories',name:'Black linen midi dress with a square neck, covered buttons, and a skirt that moves when she walks to dinner',cat:'Dresses',sub:'Midi',price:168,why:'The print is small enough to wear on a work day.'},
 jacket:{id:'preview-jacket',brand:'Arket',name:'Leather jacket',cat:'Outerwear',sub:'Jackets',price:350,why:'The leather is plain, not styled like a costume.'},
 crop:{id:'preview-crop',brand:'Reformation',name:'Cropped poplin top',cat:'Tops',sub:'T-Shirts',price:78,why:'The cloth is good, but the hem is too short.'},
};
const AGENT={name:'Closet scout',app:'Claude'};
const FRESH=()=>({
 saved:['dress','knit','skirt','jeans','long'],
 closet:[
  {pid:'pants',src:'bought',color:'Blush',size:'S',paid:340,at:'8 Nov',ts:8},
  {pid:'active',src:'bought',color:'Black',size:'M',paid:100,at:'2 Nov',ts:2},
  {pid:'coat',src:'added',color:'Camel',size:null,at:'15 Nov',ts:15},
  {pid:'belt',src:'added',color:'Tan',size:null,at:'12 Nov',ts:12},
 ],
 rows:[
  {id:'r1',pid:'pants',kind:'Bought',reason:'Fits the way I wanted and goes with everything I own.',at:'24 Nov',ts:24.5},
  {id:'r2',pid:'dress',kind:'Saved',reason:'Cobalt is a color I already wear, and the slip shape works under a blazer for dinners after work.',at:'23 Nov',ts:23.6},
  {id:'r3',pid:'knit',kind:'Saved',reason:'The ivory knit is quiet enough for work.',at:'23 Nov',ts:23.4},
  {id:'r4',pid:'jeans',kind:'Saved',reason:'',at:'22 Nov',ts:22.7},
  {id:'r5',pid:'crop',kind:'Passed',reason:'The hem is too short for work.',at:'22 Nov',ts:22.5},
  {id:'r6',pid:'jacket',kind:'Passed',reason:"I don't like this color on me.",at:'21 Nov',ts:21.5},
  {id:'r7',pid:'active',kind:'Bought',reason:'Comfortable enough to walk in all day.',at:'20 Nov',ts:20.6},
  {id:'r8',pid:'tee',kind:'Passed',reason:'Uncomfy material.',at:'20 Nov',ts:20.2},
 ],
 passed:['crop','jacket','tee'],
});
let S=FRESH();
let UI={q:'',savedCat:'All',savedSort:'newest',closetSrc:'All',closetCat:'All',closetSub:'All',closetBrand:'All',closetColor:'All',closetSort:'newest',rowFilter:'all',editing:null};
let pg={view:'saved',demo:false,pid:null,act:null,rid:null};
let lastView='saved';

const img=(pid,alt='')=>`<img src="${IMGS[pid]}" alt="${esc(alt)}" loading="eager">`;
const matchQ=(...t)=>!UI.q||t.join(' ').toLowerCase().includes(UI.q.toLowerCase());

/* ---------- cards ---------- */
function priceHTML(p,paid){const v=paid??p.price;return `<span class="price"><span>${money(v)}</span>${!paid&&p.was?`<s>${money(p.was)}</s>`:''}</span>`}
const key=p=>Object.keys(P).find(k=>P[k]===p);
function savedCard(pid){
 const p=P[pid];
 return `<article class="card" data-pid="${pid}"><div class="photo"><a href="#saved/${pid}" aria-label="Open ${esc(p.name)}">${img(pid)}</a>
  <button class="ctl l" data-act="pass" data-pid="${pid}" aria-label="Pass on ${esc(p.name)}"><span>${IC.x}</span></button>
  <button class="ctl r" data-act="unsave" data-pid="${pid}" aria-label="Remove ${esc(p.name)} from Saved" aria-pressed="true"><span>${IC.heartOn}</span></button></div>
  <div class="meta"><span class="brand">${esc(p.brand)}</span><a class="name" href="#saved/${pid}">${esc(p.name)}</a>${priceHTML(p)}</div></article>`;
}
function closetCard(c){
 const p=P[c.pid];
 const photo=p.nophoto
  ?`<a href="#closet/${c.pid}" aria-label="Open ${esc(p.name)}" class="nophoto"><span class="t">${esc(p.name)}</span><span class="nf">No photo added</span></a>`
  :`<a href="#closet/${c.pid}" aria-label="Open ${esc(p.name)}">${img(c.pid)}</a>`;
 const price=c.src==='bought'?priceHTML(p,c.paid):`<span class="price"><span>${money(p.price)}</span></span>`;
 return `<article class="card" data-pid="${c.pid}"><div class="photo">${photo}</div>
  <div class="meta"><span class="brand">${esc(p.brand)}</span>${p.nophoto?'':`<a class="name" href="#closet/${c.pid}">${esc(p.name)}</a>`}${price}
  <span class="cmeta">${esc(c.color)} · ${c.size?'Size '+esc(c.size):'Size not recorded'}</span>
  <span class="tag${c.src==='added'?' line':''}">${c.src==='bought'?'Bought '+esc(c.at):'Added by you'}</span></div></article>`;
}
const sortBy=(arr,mode,get)=>{const a=[...arr];if(mode==='price')a.sort((x,y)=>get(x).price-get(y).price);else if(mode==='brand')a.sort((x,y)=>get(x).brand.localeCompare(get(y).brand));return a};

/* ---------- SAVED ---------- */
function renderSaved(){
 const all=pg.demo?[]:S.saved;
 const cats=[...new Set(all.map(id=>P[id].cat))];
 if(UI.savedCat!=='All'&&!cats.includes(UI.savedCat))UI.savedCat='All';
 let list=all.filter(id=>(UI.savedCat==='All'||P[id].cat===UI.savedCat)&&matchQ(P[id].name,P[id].brand));
 list=sortBy(list,UI.savedSort,id=>P[id]);
 let html=`<div class="r-wrap"><div class="r-head"><div><span class="kicker">${all.length} ${all.length===1?'piece':'pieces'}</span><h1 style="margin-top:var(--space-1)">Saved</h1></div>
  <div class="head-tools"><label class="fld"><span>Sort</span><select class="sel" id="sv-sort" style="min-width:160px">${[['newest','Newest'],['price','Price'],['brand','Brand']].map(o=>`<option value="${o[0]}"${UI.savedSort===o[0]?' selected':''}>${o[1]}</option>`).join('')}</select></label></div></div>`;
 if(!all.length){
  html+=`<div class="empty"><h2>Nothing saved yet.</h2><p>Tap the heart on a pick in your rack and it will wait for you here.</p><div class="row"><a class="btn btn-primary btn-lg" href="#rack" data-go="rack">Back to your rack</a></div></div></div>`;
 }else{
  html+=`<div class="toolbar" id="filters"><div class="chips" role="group" aria-label="Category">${['All',...cats].map(c=>`<button class="chip${UI.savedCat===c?' on':''}" data-chip="savedCat" data-v="${esc(c)}" aria-pressed="${UI.savedCat===c}">${esc(c)}<span class="n">${c==='All'?all.length:all.filter(i=>P[i].cat===c).length}</span></button>`).join('')}</div></div>`;
  html+=list.length?`<div class="grid">${list.map(savedCard).join('')}</div>`:noResults();
  html+='</div>';
 }
 $('#v-saved').innerHTML=html;
}
function noResults(){return `<div class="none"><span>Nothing matches ${UI.q?'“'+esc(UI.q)+'”':'these filters'}.</span><button class="btn btn-secondary" data-act="clear">Clear ${UI.q?'search':'filters'}</button></div>`}

/* ---------- CLOSET ---------- */
function renderCloset(){
 const all=pg.demo?[]:S.closet;
 const bought=all.filter(c=>c.src==='bought');
 const paidOf=c=>c.paid!=null?c.paid:P[c.pid].price;
 const spent=all.reduce((a,c)=>a+paidOf(c),0);
 const saved=all.reduce((a,c)=>{const paid=paidOf(c),was=P[c.pid].was;return a+(was&&was>paid?was-paid:0)},0);
 let html=`<div class="r-wrap"><div class="r-head"><div><span class="kicker">${all.length} ${all.length===1?'piece':'pieces'}</span><h1 style="margin-top:var(--space-1)">My Closet</h1></div>
  <div class="head-tools"><a class="btn btn-secondary" href="#closet/add">Add a piece</a></div></div>`;
 if(!all.length){
  html+=`<div class="empty"><h2>Nothing here yet.</h2><p>Pieces you buy from your rack show up here. You can also add a piece you already own.</p><div class="row"><a class="btn btn-primary btn-lg" href="#closet/add">Add a piece</a><a class="btn btn-secondary btn-lg" href="#rack" data-go="rack">Back to your rack</a></div></div>`+soonPanel()+'</div>';
  $('#v-closet').innerHTML=html;return;
 }
 const cats=[...new Set(all.map(c=>P[c.pid].cat))].sort();
 const subs=UI.closetCat==='All'?[]:[...new Set(all.filter(c=>P[c.pid].cat===UI.closetCat).map(c=>P[c.pid].sub))].sort();
 const brands=[...new Set(all.map(c=>P[c.pid].brand))].sort();
 const colors=[...new Set(all.map(c=>c.color))].sort();
 for(const[k,opts]of [['closetCat',cats],['closetBrand',brands],['closetColor',colors]])if(UI[k]!=='All'&&!opts.includes(UI[k]))UI[k]='All';
 if(UI.closetSub!=='All'&&!subs.includes(UI.closetSub))UI.closetSub='All';
 let list=all.filter(c=>{const p=P[c.pid];return (UI.closetSrc==='All'||(UI.closetSrc==='Bought'?c.src==='bought':c.src==='added'))&&(UI.closetCat==='All'||p.cat===UI.closetCat)&&(UI.closetSub==='All'||p.sub===UI.closetSub)&&(UI.closetBrand==='All'||p.brand===UI.closetBrand)&&(UI.closetColor==='All'||c.color===UI.closetColor)&&matchQ(p.name,p.brand,c.color)});
 list=UI.closetSort==='newest'?list.sort((a,b)=>b.ts-a.ts):sortBy(list,UI.closetSort,c=>P[c.pid]);
 const nActive=['closetCat','closetSub','closetBrand','closetColor'].filter(k=>UI[k]!=='All').length;
 const opt=(arr,cur,first='All')=>[first,...arr].map(v=>`<option${v===cur?' selected':''}>${esc(v)}</option>`).join('');
 const top=(arr,n=3)=>{const m={};arr.forEach(v=>m[v]=(m[v]||0)+1);return Object.entries(m).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,n).map(e=>e[0]).join(', ')||'None yet'};
 const srcCount=s=>s==='All'?all.length:all.filter(c=>(s==='Bought')===(c.src==='bought')).length;
 html+=`<div class="stats"><div class="stat"><span class="k">Pieces</span><span class="v">${all.length}</span><span class="s">${bought.length} bought, ${all.length-bought.length} added by you</span></div>
  <div class="stat"><span class="k">Spent</span><span class="v">${money(spent)}</span><span class="s">Including pieces you added</span></div>
  <div class="stat"><span class="k">Saved</span><span class="v">${money(saved)}</span><span class="s">Versus original prices</span></div></div>
  <div class="toolbar" id="filters"><div class="chips" role="group" aria-label="Where it came from">${['All','Bought','Added by you'].map(s=>`<button class="chip${UI.closetSrc===s?' on':''}" data-chip="closetSrc" data-v="${s}" aria-pressed="${UI.closetSrc===s}">${s}<span class="n">${srcCount(s)}</span></button>`).join('')}</div></div>
  <details class="fgroup" id="fgroup"${(innerWidth>720||UI.fopen||nActive)?' open':''}><summary><span>Filters${nActive?' · '+nActive:''}</span>${IC.chevd}</summary>
  <div class="filters">
   <label class="fld"><span>Category</span><select class="sel" data-sel="closetCat">${opt(cats,UI.closetCat)}</select></label>
   <label class="fld"><span>Subcategory</span><select class="sel" data-sel="closetSub"${UI.closetCat==='All'?' disabled':''}>${opt(subs,UI.closetSub)}</select></label>
   <label class="fld"><span>Brand</span><select class="sel" data-sel="closetBrand">${opt(brands,UI.closetBrand)}</select></label>
   <label class="fld"><span>Color</span><select class="sel" data-sel="closetColor">${opt(colors,UI.closetColor)}</select></label>
   <label class="fld"><span>Sort</span><select class="sel" data-sel="closetSort">${[['newest','Newest'],['price','Price'],['brand','Brand']].map(o=>`<option value="${o[0]}"${UI.closetSort===o[0]?' selected':''}>${o[1]}</option>`).join('')}</select></label>
  </div></details>
  <div class="insights" id="closet-insights"><h2>Closet insights</h2><div><span class="k">Top colors</span><p>${esc(top(all.map(c=>c.color)))}</p></div><div><span class="k">Top brands</span><p>${esc(top(all.map(c=>P[c.pid].brand)))}</p></div><div><span class="k">Why you bought</span><p>${S.rows.some(r=>r.kind==='Bought'&&r.reason)?'Fit, comfort':'None yet'}</p></div></div>`;
 html+=list.length?`<div class="grid">${list.map(closetCard).join('')}</div>`:noResults();
 html+=soonPanel()+'</div>';
 $('#v-closet').innerHTML=html;
}
function soonPanel(){return `<section class="soon-panel" aria-labelledby="soon-h"><div><span class="kicker">Coming later</span><h2 id="soon-h">More from your closet.</h2></div><div><p>Your closet helps your agents pick pieces that go with what you already own. Outfits, scheduling and more are on the way.</p><ul class="soon-list"><li>Outfits<span>Coming later</span></li><li>Scheduling<span>Coming later</span></li></ul></div></section>`}

/* ---------- STYLE ---------- */
function renderStyle(){
 const demo=pg.demo;
 const rows=demo?[]:S.rows;
 const counts={all:rows.length,Saved:rows.filter(r=>r.kind==='Saved').length,Passed:rows.filter(r=>r.kind==='Passed').length,Bought:rows.filter(r=>r.kind==='Bought').length};
 let shown=rows.filter(r=>(UI.rowFilter==='all'||r.kind===UI.rowFilter)&&matchQ(P[r.pid].name,r.reason,r.kind)).sort((a,b)=>b.ts-a.ts);
 const summary=demo?'':'You like quiet, well-cut pieces in soft neutrals and one strong blue. Knits and trousers over dresses. Nothing scratchy, and nothing cropped for work.';
 let html=`<div class="r-wrap"><div class="page"><div class="r-head"><div><span class="kicker">Shared by all your agents</span><h1 style="margin-top:var(--space-1)">Your style</h1></div></div>
 <section class="panel" aria-labelledby="sum-h"><span class="sum-k" id="sum-h">Style summary</span>
  <p class="sum-text${summary?'':' is-empty'}">${summary?esc(summary):"Your agent hasn't written a style summary yet."}</p>
  <div class="attrib"><span class="orb" aria-hidden="true"></span><span class="who">${demo?'Closet scout on Claude':'Written by Closet scout on Claude'}</span><span class="pickedby">Lead agent</span>${demo?'':'<span class="small">Updated 24 Nov</span>'}</div>
  <p class="sum-share">${demo?'Once it has read a few of your reasons, it will write one here. ':''}Closet scout writes this summary because it was your first agent. Change your lead agent in <a href="../d2/d2-preview.html#agents">Agents</a>.</p></section>
 <section class="reasons" id="reasons" aria-labelledby="rs-h"><h2 id="rs-h">Your reasons</h2><p class="lead2">Changed your mind about a reason? Edit it here. Your agents learn from every reason you leave.</p>`;
 if(!rows.length){
  html+=`<div class="rlist" style="padding:var(--space-12) var(--space-6);text-align:center"><div class="empty" style="padding:0"><h2 style="font-size:24px;line-height:30px">No reasons yet.</h2><p style="margin-bottom:0">Reasons you give when you save, pass or buy a piece show up here.</p><div class="row" style="margin-top:var(--space-4)"><a class="btn btn-secondary" href="#rack" data-go="rack">Back to your rack</a></div></div></div>`;
 }else{
  html+=`<div class="toolbar" style="margin-bottom:0"><div class="chips" role="group" aria-label="Which reasons">${[['all','All'],['Saved','Saved'],['Passed','Passed'],['Bought','Bought']].map(t=>`<button class="chip${UI.rowFilter===t[0]?' on':''}" data-chip="rowFilter" data-v="${t[0]}" aria-pressed="${UI.rowFilter===t[0]}">${t[1]}<span class="n">${counts[t[0]==='all'?'all':t[0]]}</span></button>`).join('')}</div></div>`;
  html+=shown.length?`<div class="rlist">${shown.map(rowHTML).join('')}</div>`:`<div class="rlist"><div class="none">${UI.q?`<span>Nothing matches “${esc(UI.q)}”.</span><button class="btn btn-secondary" data-act="clear">Clear search</button>`:`<span>No ${UI.rowFilter==='all'?'':UI.rowFilter.toLowerCase()+' '}reasons yet.</span><button class="btn btn-secondary" data-chip="rowFilter" data-v="all">Show all</button>`}</div></div>`;
  html+=`<details class="learned"><summary><span>Your agents last picked up reasons on 24 Nov 2026 at 9:12 AM.</span>${IC.chevd}</summary><ul>${S.rows.slice(0,3).map(r=>`<li><b>${esc(P[r.pid].name)}</b> · ${r.kind} · ${esc(r.reason||'No reason given')}</li>`).join('')}</ul></details>`;
 }
 html+='</section></div></div>';
 $('#v-style').innerHTML=html;
}
function rowHTML(r){
 const p=P[r.pid];
 const thumb=p.nophoto?`<a class="rthumb" href="#style/${r.pid}" aria-label="Open ${esc(p.name)}"></a>`:`<a class="rthumb" href="#style/${r.pid}" aria-label="Open ${esc(p.name)}">${img(r.pid)}</a>`;
 const edit=UI.editing===r.id;
 const body=edit
  ?`<form class="redit" data-form="edit" data-rid="${r.id}"><label class="sr" for="re-${r.id}">Reason</label><input class="tin" id="re-${r.id}" maxlength="140" value="${esc(r.reason)}" placeholder="Why?"><button class="btn btn-primary btn-sm" type="submit">Save</button><button class="btn btn-secondary btn-sm" type="button" data-act="cancel-edit">Cancel</button></form>`
  :`<p class="rreason${r.reason?'':' blank'}">${esc(r.reason||'No reason given')}</p>`;
 return `<div class="rrow" data-rid="${r.id}">${thumb}<div class="rcopy"><span class="rkind k-${r.kind.toLowerCase()}"><i></i>${r.kind} · ${esc(r.at)}</span><a class="rtitle" href="#style/${r.pid}">${esc(p.name)}</a>${body}</div>
  <div class="racts">${edit?'':`<button class="btn-ghost" data-act="edit" data-rid="${r.id}">${r.reason?'Edit reason':'Add a reason'}</button>`}<a class="del" href="#style/del-${r.id}" aria-label="Delete reason for ${esc(p.name)}">${IC.trash}</a></div></div>`;
}

/* ---------- DRAWER ---------- */
function drawerHTML(pid,ctx){
 const p=P[pid];
 const c=S.closet.find(x=>x.pid===pid);
 const row=S.rows.find(r=>r.pid===pid);
 const parent='#'+ctx;
 const backLabel={saved:'Back to Saved',closet:'Back to My Closet',style:'Back to style'}[ctx];
 const isSaved=S.saved.includes(pid);
 const isPassed=S.passed.includes(pid);
 const added=c&&c.src==='added';
 const heart=ctx==='saved'?`<button class="icon-btn" data-act="unsave" data-pid="${pid}" aria-label="Remove from Saved" aria-pressed="true">${IC.heartOn}</button>`:'<span style="width:44px"></span>';
 const photo=p.nophoto?`<div class="sh-photo"><div class="nophoto" style="position:static;height:100%;justify-content:flex-end;padding:var(--space-6)"><span class="t">${esc(p.name)}</span><span class="nf">No photo added</span></div></div>`:`<div class="sh-photo">${img(pid,p.name)}</div>`;
 let tags='';
 if(added)tags=`<span class="tag line">Added by you</span>`;
 else tags=`<span class="pickedby">Picked by ${AGENT.name}</span>`+(c&&c.src==='bought'?`<span class="tag">Bought ${esc(c.at)}</span>`:'')+(isPassed?`<span class="tag">Passed</span>`:'');
 const priceLine=c&&c.src==='bought'?`<div class="price"><span>${money(c.paid)}</span>${p.was?`<s>${money(p.was)}</s>`:''}</div>`:`<div class="price"><span>${money(p.price)}</span>${p.was?`<s>${money(p.was)}</s>`:''}</div>`;
 let acts='';
 if(ctx==='saved')acts=`<a class="btn btn-primary full" href="#" onclick="return false">Open at ${esc(p.brand)} ${IC.ext}</a><a class="btn btn-secondary" href="#saved/${pid}/bought">I bought this</a><a class="btn btn-secondary" href="#saved/${pid}/pass">${IC.xsm} Pass</a>`;
 else if(ctx==='closet')acts=`<a class="btn btn-primary full" href="#" onclick="return false">Open at ${esc(p.brand)} ${IC.ext}</a>`;
 else acts=`<a class="btn btn-primary full" href="#" onclick="return false">Open at ${esc(p.brand)} ${IC.ext}</a>`+(isSaved?`<a class="btn btn-secondary" href="#saved/${pid}">Open in Saved</a>`:'')+(isPassed?`<button class="btn btn-secondary" data-act="undo-pass" data-pid="${pid}">Undo pass</button>`:'');
 const yourReason=row&&row.reason?`<div class="reason"><span class="kicker">Your reason</span><q>${esc(row.reason)}</q><span class="small">${row.kind} · ${esc(row.at)}</span>${ctx==='style'?`<a class="link quote-edit" href="#style" data-act="edit" data-rid="${row.id}">Edit reason</a>`:''}</div>`:'';
 const why=added?'':`<details id="why"><summary>Why this piece ${IC.chevd}</summary><div class="inner"><div class="reason"><span class="kicker">Your agent's reason</span><q>${esc(p.why)}</q><div class="by"><span class="orb"></span><span class="small">${AGENT.name} on ${AGENT.app} · 23 Nov</span></div></div></div></details>`;
 const detail=`<details><summary>Fit and details ${IC.chevd}</summary><div class="inner"><dl class="kv"><dt>Category</dt><dd>${esc(p.cat)} · ${esc(p.sub)}</dd><dt>Retailer</dt><dd>${esc(p.brand)}</dd>${c?`<dt>Color</dt><dd>${esc(c.color)}</dd><dt>Size</dt><dd>${c.size?esc(c.size):'Not recorded'}</dd>`:''}<dt>Piece ID</dt><dd class="mono">${p.id}</dd></dl></div></details>`;
 const remove=ctx==='closet'?`<a class="btn btn-danger-quiet btn-lg" href="#closet/${pid}/remove">Remove from closet</a>`:'';
 return `<div class="sh-top"><a class="back" href="${parent}">${IC.chevl} ${backLabel}</a>${heart}</div>
  <div class="sh-body">${photo}<div class="sh-title"><span class="brand">${esc(p.brand)}</span><h2>${esc(p.name)}</h2>${priceLine}<div class="tags">${tags}</div></div>
  <div class="acts">${acts}</div>${yourReason}<div class="secs">${why}${detail}</div>${remove}
  <p class="small" style="text-align:center">Muse never takes payment. You buy on ${esc(p.brand)}'s site.</p></div>`;
}

/* ---------- DIALOGS ---------- */
const CHIPS={pass:['I don\'t like this color on me','Uncomfy material'],bought:['It fits how I wanted','Goes with what I own']};
function dialogHTML(){
 const a=pg.act,pid=pg.pid,p=pid&&P[pid];
 const back=parentHash();
 if(a==='pass'||a==='bought'){
  const pass=a==='pass';
  return `<h2 id="dlg-h">${pass?'Why not?':'Why did you buy this?'}</h2><p>${pass?`Optional. Your agents learn from it when they pick for you.`:`Optional. Muse doesn't place orders. This only records that you bought it.`}</p>
  <div class="chips" role="group" aria-label="Quick reasons">${CHIPS[a].map(t=>`<button type="button" class="chip" data-quick="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join('')}</div>
  <form data-form="reason"><div class="fld"><label for="reason-in">${pass?'Or say it in your own words':'Or say it in your own words'}</label><input class="tin" id="reason-in" maxlength="140" autocomplete="off" placeholder="${pass?'Why are you passing on it?':'What made you buy it?'}"></div>
  <div class="acts"><button type="button" class="btn btn-secondary" data-act="skip">Skip</button><button class="btn btn-primary" type="submit">Save reason</button></div></form>`;
 }
 if(a==='remove')return `<h2 id="dlg-h">Remove this piece from your closet?</h2><p>${esc(p.name)} stays in Muse. Your agents will stop treating it as something you own.</p><div class="acts"><a class="btn btn-secondary" href="${back}">Cancel</a><button class="btn btn-danger" data-act="do-remove" data-pid="${pid}">Remove</button></div>`;
 if(a==='del')return `<h2 id="dlg-h">Delete this reason?</h2><p>Your agents will stop learning from it.</p><div class="acts"><a class="btn btn-secondary" href="${back}">Cancel</a><button class="btn btn-danger" data-act="do-del" data-rid="${pg.rid}">Delete</button></div>`;
 if(a==='signout')return `<h2 id="dlg-h">Sign out of Muse?</h2><p>You can sign back in with Google any time. Your rack, closet and agents stay as they are.</p><div class="acts"><a class="btn btn-secondary" href="${back}">Cancel</a><a class="btn btn-danger" href="#landing" data-go="landing">Sign out</a></div>`;
 if(a==='add')return `<h2 id="dlg-h">Add a piece</h2><p>Save a page you found: link, title, price and an image URL. Muse doesn't look up stock or place an order.</p>
  <form data-form="add" novalidate>
   <div class="fld"><label for="ap-url">Link</label><input class="tin" id="ap-url" type="url" required maxlength="2000" autocomplete="off" placeholder="https://"></div>
   <div class="fld"><label for="ap-title">Title</label><input class="tin" id="ap-title" required maxlength="200" autocomplete="off"></div>
   <div class="fld"><label for="ap-price">Price</label><input class="tin" id="ap-price" inputmode="decimal" maxlength="12" autocomplete="off" placeholder="Unknown if blank"></div>
   <div class="fld"><label for="ap-img">Image URL</label><input class="tin" id="ap-img" type="url" maxlength="2000" autocomplete="off" placeholder="Optional"></div>
   <div class="fld"><label for="ap-cat">Category</label><select class="sel" id="ap-cat"><option value="">Uncategorized</option>${['Accessories','Dresses','Jeans','Outerwear','Pants','Skirts & Shorts','Sweaters & Knits','Tops'].map(c=>`<option>${c}</option>`).join('')}</select></div>
   <p class="err" id="ap-err" role="alert"></p>
   <div class="acts" style="margin-top:0"><a class="btn btn-secondary" href="#closet">Cancel</a><button class="btn btn-primary" type="submit">Add to closet</button></div></form>`;
 return '';
}

/* ---------- routing, overlays, fades ---------- */
function parseApp(h){
 h=(h||'').replace(/^#/,'');
 const parts=h.split('/');let v=parts[0]||'';
 const r={view:null,demo:false,pid:null,act:null,rid:null};
 if(v==='signout'){r.view=lastView||'rack';r.act='signout';return r}
 if(v.endsWith('-empty')){r.demo=true;v=v.replace('-empty','')}
 if(!['saved','closet','style'].includes(v)) return null;
 r.view=v;
 if(parts[1]){
  if(parts[1]==='add')r.act='add';
  else if(parts[1].startsWith('del-')){r.act='del';r.rid=parts[1].slice(4)}
  else if(P[parts[1]])r.pid=parts[1];
  if(r.pid&&parts[2])r.act=parts[2];
 }
 return r;
}
function parentHash(){
 if(pg.act==='signout')return '#'+(lastView||'rack');
 const base='#'+pg.view+(pg.demo?'-empty':'');
 if(pg.pid&&pg.act)return base+'/'+pg.pid;
 return base;
}
const RENDER={saved:renderSaved,closet:renderCloset,style:renderStyle};
function showEl(el){el.classList.add('shown');requestAnimationFrame(()=>requestAnimationFrame(()=>el.classList.add('in')))}
function hideEl(el,done){el.classList.remove('in');setTimeout(()=>{el.classList.remove('shown');done&&done()},reduce?0:200)}
let shownView=null;
function setNav(page){
 const p=page||(pg&&pg.view)||'rack';
 document.querySelectorAll('[data-nav]').forEach(a=>{if(a.dataset.nav===p)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
}
function shownBar(){return document.querySelector('.screen.in .r-bar')||document.querySelector('.screen.shown .r-bar')}
function shownQ(){const b=shownBar();return b&&b.querySelector('.r-search input')}

/* ---------- menu + header (delegation) ---------- */
const menu=$('#menu');
const menuOpen=()=>menu&&menu.classList.contains('shown');
function openMenu(btn){if(!menu)return;menu.classList.add('shown');requestAnimationFrame(()=>menu.classList.add('in'));document.querySelectorAll('.js-orb').forEach(b=>b.setAttribute('aria-expanded','true'));
 if(innerWidth>720){const r=btn.getBoundingClientRect();menu.style.right=(innerWidth-r.right)+'px';menu.style.top=(r.bottom+8)+'px';menu.style.position='fixed'}else{menu.style.right='';menu.style.top='';menu.style.position=''}}
function closeMenu(){if(!menu||!menuOpen())return;menu.classList.remove('in');setTimeout(()=>menu.classList.remove('shown'),reduce?0:120);document.querySelectorAll('.js-orb').forEach(b=>b.setAttribute('aria-expanded','false'))}

/* ---------- toast ---------- */
let tt;
function toast(msg,label,fn){const t=$('#toast');if(!t)return;t.innerHTML=`<span>${esc(msg)}</span>`;if(label){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{t.classList.remove('on');fn()};t.appendChild(b)}t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),6000)}
function mutate(fn,msg,undoLabel='Undo'){
 const snap=JSON.stringify(S);fn();
 if(pg&&pg.view&&RENDER[pg.view])RENDER[pg.view]();
 toast(msg,undoLabel,()=>{S=JSON.parse(snap);if(typeof route==='function')route(location.hash.slice(1)||'saved',true);else applyScreens(true)});
}
function leaveThen(sel,fn){const el=document.querySelector(sel);if(el&&!reduce){el.classList.add('leaving');setTimeout(fn,200)}else fn()}

/* ---------- actions ---------- */
const nowRow=(pid,kind,reason)=>({id:'n'+Date.now()+Math.floor(Math.random()*99),pid,kind,reason,at:'Today',ts:99});
const go=h=>{if(location.hash===h){if(typeof route==='function')route(h.replace(/^#/,''));else applyScreens()}else location.hash=h};
document.addEventListener('click',e=>{
 const orb=e.target.closest('.js-orb');
 if(orb){e.preventDefault();e.stopPropagation();menuOpen()?closeMenu():openMenu(orb);return}
 const ms=e.target.closest('.js-search');
 if(ms){const bar=ms.closest('.r-bar');const on=bar.classList.toggle('has-search');ms.setAttribute('aria-expanded',on);if(on){const i=bar.querySelector('.r-search input');i&&i.focus()}return}
 const mf=e.target.closest('.js-filter');
 if(mf){const g=document.querySelector('.screen.shown #fgroup,.screen.in #fgroup');if(g){g.open=true;UI.fopen=true}const f=document.querySelector('.screen.shown #filters,.screen.in #filters');if(f){f.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'});const c=document.querySelector('.screen.shown .chip,.screen.in .chip');c&&c.focus({preventScroll:true})}return}
 if(e.target.closest('#so-open')){closeMenu();go('#signout');return}
 if(menuOpen()&&!e.target.closest('#menu')&&!e.target.closest('.js-orb'))closeMenu();
 if(e.target.closest('#menu a'))closeMenu();
 const chip=e.target.closest('[data-chip]');
 if(chip){UI[chip.dataset.chip]=chip.dataset.v;RENDER[pg.view]();const again=document.querySelector(`[data-chip="${chip.dataset.chip}"][data-v="${CSS.escape(chip.dataset.v)}"]`);again&&again.focus({preventScroll:true});return}
 const q=e.target.closest('[data-quick]');
 if(q){const inp=$('#reason-in');const on=q.getAttribute('aria-pressed')==='true';document.querySelectorAll('#dialog [data-quick]').forEach(b=>{b.setAttribute('aria-pressed','false');b.classList.remove('on')});if(!on){q.setAttribute('aria-pressed','true');q.classList.add('on');inp.value=q.dataset.quick}else inp.value='';return}
 const b=e.target.closest('[data-act]');if(!b)return;
 const a=b.dataset.act,pid=b.dataset.pid,rid=b.dataset.rid;
 if(a==='clear'){UI.q='';document.querySelectorAll('.r-search input').forEach(i=>i.value='');UI.savedCat='All';UI.closetSrc=UI.closetCat=UI.closetSub=UI.closetBrand=UI.closetColor='All';UI.rowFilter='all';RENDER[pg.view]()}
 else if(a==='unsave'){e.preventDefault();const after=()=>{mutate(()=>{S.saved=S.saved.filter(x=>x!==pid)},`${P[pid].name} removed from Saved.`);if(pg.pid)go('#saved')};pg.pid?after():leaveThen(`.card[data-pid="${pid}"]`,after)}
 else if(a==='pass'){go(`#saved/${pid}/pass`)}
 else if(a==='skip'||a==='save-reason'){finishReason('')}
 else if(a==='edit'){e.preventDefault();UI.editing=rid;if(pg.view!=='style'||pg.pid){go('#style')}else renderStyle();setTimeout(()=>{const i=document.getElementById('re-'+rid);i&&i.focus()},30)}
 else if(a==='cancel-edit'){UI.editing=null;renderStyle()}
 else if(a==='undo-pass'){mutate(()=>{S.passed=S.passed.filter(x=>x!==pid);S.rows=S.rows.filter(r=>!(r.pid===pid&&r.kind==='Passed'))},`Undid pass on ${P[pid].name}. It's back on your rack.`,'Undo')}
 else if(a==='do-remove'){const snap=JSON.stringify(S);S.closet=S.closet.filter(c=>c.pid!==pid);go('#closet');toast(`${P[pid].name} removed from your closet.`,'Undo',()=>{S=JSON.parse(snap);route(location.hash.slice(1)||'closet',true)})}
 else if(a==='do-del'){const snap=JSON.stringify(S);S.rows=S.rows.filter(r=>r.id!==rid);go('#style');toast('Reason deleted.','Undo',()=>{S=JSON.parse(snap);route(location.hash.slice(1)||'style',true)})}
});
function finishReason(text){
 const pid=pg.pid,a=pg.act,snap=JSON.stringify(S);
 const p=P[pid];
 if(a==='pass'){S.saved=S.saved.filter(x=>x!==pid);S.passed.push(pid);S.rows.push(nowRow(pid,'Passed',text));toastAfter(`Passed on ${p.name}.`,'Undo',snap,'#saved')}
 else{S.saved=S.saved.filter(x=>x!==pid);S.closet.push({pid,src:'bought',color:'Other',size:null,paid:p.price,at:'today',ts:99});S.rows.push(nowRow(pid,'Bought',text));toastAfter(`${p.name} is in your closet.`,'Undo',snap,'#saved')}
}
function toastAfter(msg,label,snap,dest){go(dest);toast(msg,label,()=>{S=JSON.parse(snap);route(location.hash.slice(1)||'saved',true)})}
document.addEventListener('submit',e=>{
 const f=e.target.closest('form');if(!f)return;
 const k=f.dataset.form;if(!k)return;e.preventDefault();
 if(k==='reason')finishReason($('#reason-in').value.trim());
 else if(k==='edit'){const rid=f.dataset.rid;const v=f.querySelector('input').value.trim();mutate(()=>{S.rows.find(r=>r.id===rid).reason=v;UI.editing=null},'Reason updated.')}
 else if(k==='add'){
  const url=$('#ap-url').value.trim(),title=$('#ap-title').value.trim(),err=$('#ap-err');
  if(!url||!/^https?:\/\/.+\..+/.test(url)){err.textContent='Add a link that starts with https://';$('#ap-url').focus();return}
  if(!title){err.textContent='Add a title.';$('#ap-title').focus();return}
  const id='added'+Date.now();const price=parseFloat($('#ap-price').value)||0;const cat=$('#ap-cat').value||'Uncategorized';
  P[id]={id:'added-'+id,brand:new URL(url).hostname.replace(/^www\./,''),name:title,cat,sub:'None',price,nophoto:true,why:''};
  const snap=JSON.stringify(S);S.closet.push({pid:id,src:'added',color:'Not recorded',size:null,at:'today',ts:99,paid:price});
  go('#closet');toast(`${title} added to your closet.`,'Undo',()=>{S=JSON.parse(snap);route(location.hash.slice(1)||'closet',true)});
 }
});
document.addEventListener('change',e=>{
 const el=e.target;
 if(el.id==='sv-sort'){UI.savedSort=el.value;renderSaved()}
 else if(el.dataset.sel){UI[el.dataset.sel]=el.value;if(el.dataset.sel==='closetCat')UI.closetSub='All';renderCloset();const again=document.querySelector(`[data-sel="${el.dataset.sel}"]`);again&&again.focus({preventScroll:true})}
});
document.addEventListener('input',e=>{if(e.target.matches('.r-search input')){UI.q=e.target.value;if(pg&&pg.view&&RENDER[pg.view])RENDER[pg.view]()}});

/* ---------- unified router (landing, sign-in, rack, saved, closet, style) ---------- */
const ANCHORS=['features','how','works','faq'];
const CORE={'landing':'s-landing','signin':'s-signin','code':'s-code','rack':'s-rack','drawer':'s-rack','reason':'s-rack','saved':'s-saved','closet':'s-closet','style':'s-style'};
let current=null;
let rackDrawerHTML=null;
function screenId(name){
 const app=parseApp(name);
 if(app) return 's-'+app.view;
 return CORE[name]||null;
}
function restoreRackDrawer(){
 const ov=$('#o-drawer');
 if(!rackDrawerHTML)return;
 if(ov.dataset.mode!=='rack'){ov.innerHTML=rackDrawerHTML;ov.dataset.mode='rack';ov.setAttribute('aria-label','Cobalt slip dress')}
}
function prepareAppDrawer(){
 const ov=$('#o-drawer');
 if(ov.dataset.mode!=='app'){ov.innerHTML='<a class="scrim" id="drawer-scrim" aria-label="Close"></a><aside class="sheet" id="sheet" tabindex="-1"></aside>';ov.dataset.mode='app'}
}
function route(name,instant){
 if(name==null||name==='')name='landing';
 if(ANCHORS.includes(name)||ANCHORS.includes(name.split('/')[0])){
  if(current!=='landing')route('landing',true);
  const id=ANCHORS.includes(name)?name:name.split('/')[0];
  setTimeout(()=>{const el=document.getElementById(id);el&&el.scrollIntoView({behavior:reduce?'auto':'smooth'})},30);
  current='landing';setNav(null);return
 }
 const app=parseApp(name);
 const core=CORE[name];
 let targetId=app?'s-'+app.view:(core||null);
 if(!targetId){name='landing';targetId='s-landing'}
 const target=document.getElementById(targetId);
 if(!target){name='landing'}
 const ov=$('#o-drawer'),od=$('#o-dlg');
 const wantRackDrawer=name==='drawer'||name==='reason';
 const wantAppDrawer=!!(app&&app.pid);
 const wantDlg=!!(app&&app.act&&app.act!=='why');
 if(app){pg=app;if(app.act!=='signout')lastView=app.view}
 else if(['rack','drawer','reason'].includes(name)) lastView='rack';

 const swap=()=>{
  if(!target.classList.contains('shown')){
   document.querySelectorAll('.screen.shown').forEach(s=>{if(s!==target)s.classList.remove('in','shown')});
   if(app&&app.view&&RENDER[app.view])RENDER[app.view]();
   showEl(target);
   if(!wantRackDrawer&&!wantAppDrawer&&!wantDlg)scrollTo(0,0);
  } else if(app&&app.view&&RENDER[app.view])RENDER[app.view]();
  setNav(app?app.view:(name==='drawer'||name==='reason'?'rack':name));
 };
 const old=document.querySelector('.screen.in');
 if(old&&old!==target&&!instant)hideEl(old,swap);else swap();

 if(wantRackDrawer){
  restoreRackDrawer();
  const why=$('#why');if(why)why.open=name==='reason';
  if(!ov.classList.contains('shown'))showEl(ov);
 } else if(wantAppDrawer){
  prepareAppDrawer();
  $('#sheet').innerHTML=drawerHTML(app.pid,app.view);
  $('#drawer-scrim').setAttribute('href','#'+app.view+(app.demo?'-empty':''));
  if(!ov.classList.contains('shown')){showEl(ov);setTimeout(()=>$('#sheet').focus({preventScroll:true}),60)}
  if(app.act==='why'){const w=$('#why');w&&(w.open=true)}
 } else if(ov&&ov.classList.contains('shown')) hideEl(ov);

 if(wantDlg&&dialogHTML()){
  $('#dialog').innerHTML=dialogHTML();
  $('#dlg-scrim').setAttribute('href',parentHash());
  if(!od.classList.contains('shown')){showEl(od);setTimeout(()=>{const f=$('#dialog input,#dialog button,#dialog a');f&&f.focus({preventScroll:true})},60)}
 } else if(od&&od.classList.contains('shown')) hideEl(od);

 document.body.style.overflow=(wantRackDrawer||wantAppDrawer||wantDlg)?'hidden':'';
 closeMenu();
 current=name==='signout'?(lastView||'rack'):name;
}

document.addEventListener('click',e=>{
 const a=e.target.closest('[data-go]');if(!a)return;
 e.preventDefault();
 const g=a.dataset.go;
 if(g==='reason'&&(current==='reason'||current.endsWith&&current==='reason')){location.hash='drawer';return}
 location.hash=g;
});
addEventListener('keydown',e=>{
 if(e.key!=='Escape')return;
 if(menuOpen()){closeMenu();return}
 if(current==='drawer'||current==='reason'){location.hash='rack';return}
 if(pg&&(pg.act||pg.pid)){go(parentHash());return}
});
addEventListener('hashchange',()=>route(location.hash.slice(1)));
if(document.getElementById('o-drawer')){rackDrawerHTML=document.getElementById('o-drawer').innerHTML;document.getElementById('o-drawer').dataset.mode='rack'}
route(location.hash.slice(1)||(document.getElementById('s-landing')?'landing':'saved'),true);
