import {weapons,skillsByWeapon,passiveDefs,enemyDefs,bossDefs,replay,step,choose} from '../shared/engine.mjs'
import {Ledger,setting,prefs,native,base,connect} from './tide.mjs'
import {actor,symbol} from './art.mjs'
import {scene,clock,demo} from './field.mjs'

const el=id=>document.getElementById(id)
const ui=el('ui'),world=el('world'),c=world.getContext('2d',{alpha:false})
const ledger=new Ledger(onReceipt)
const icons=new Map()
const icon=name=>{
  if(!icons.has(name))icons.set(name,symbol(name))
  return '<img alt="" src="'+icons.get(name)+'">'
}
const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const btn=(action,content,style='button',extra='')=>'<button type=button class="'+style+'" data-do="'+action+'" '+extra+'>'+content+'</button>'
const primary=(a,label)=>btn(a,label,'primary')
const simple=(a,img,label)=>btn(a,icon(img),'square','aria-label="'+label+'"')
const slab=html=>'<div class="slab">'+html+'</div>'
const line=(a,b)=>'<div class="split"><span>'+a+'</span><b>'+b+'</b></div>'
const time=seconds=>clock(Math.floor(seconds))
const gold=n=>icon('gold')+'<b>'+n+'</b>'
const meter=(v,max,red=false)=>'<div class="bar '+(red?'red':'')+'"><i style="width:'+Math.max(0,Math.min(100,100*v/max))+'%"></i></div>'
const wallet=()=>'<div class="wallet">'+gold(ledger.me?.gold??'–')+icon('ticket')+'<span>'+(ledger.me?.tickets??'–')+'</span></div>'
const homeLabels=[['shop','상점'],['history','기록'],['ranks','순위'],['account','계정']]
const modes=['근접','원거리','영역']
let screen='',state=null,weapon=0,all=false,quantity=1,flash=0,playingAt=0,accumulated=0
let joystick=null,noticeTimer,version=0,lastTime=0,alive=false
let rankCache=null,rankError='',polling=false,rankVersion=0,lastRefresh=0,bookPage=0
let busy=false,secret='',manualBack='home',blockUntil=0
const stickKeys=new Set()
import {music,cue,changeVolume,silence} from './audio.mjs'
function vibrate(ms){
 if(!prefs.haptic)return
 const duration=Math.round(ms*prefs.haptic/60)
 if(window.webkit?.messageHandlers?.pulse)window.webkit.messageHandlers.pulse.postMessage(duration)
 else if(window.Ember?.pulse)window.Ember.pulse(duration)
 else navigator.vibrate?.(duration)
}
function tip(message,duration=2100){
 clearTimeout(noticeTimer);el('toast').textContent=message
 noticeTimer=setTimeout(()=>el('toast').textContent='',duration)
}
function resetInput(){
 if(joystick && world.hasPointerCapture(joystick.id))world.releasePointerCapture(joystick.id)
 joystick=null;stickKeys.clear();lastTime=0;accumulated=0}
function show(name,html,guard=0){
 resetInput()
 version++
 if(screen==='link'&&name!=='link')secret=''
 screen=name
 if(name!=='fight')music('')
 blockUntil=performance.now()+guard
 ui.className=name
 world.hidden=!['fight','paused','quit','choice','settling'].includes(name)
 ui.innerHTML=html
 if(!world.hidden&&state){size();paint(performance.now())}
 if(!['fight','choice'].includes(name))tip('')
}
function page(name,title,body,foot='',back='home',end=''){
 show(name,'<div class="page"><header>'+simple(back,'back','뒤로')+'<h2>'+title+'</h2><div class="end">'+end+'</div></header><div class="scroll stack">'+body+'</div><footer>'+foot+'</footer></div>')
}
let renderedHome
function updateHome(){
 const resume=ledger.run&&!ledger.ending
 const me=ledger.me
 const cancelling=ledger.ending==='cancel'
 const status=cancelling?'출격 취소 대기 · 연결되면 자동 반영':ledger.ending?'정산 대기 · 연결되면 자동 반영':ledger.notice||
   (ledger.offline?'연결 끊김 · 다시 연결 중':ledger.pending?'서버 응답 확인 중':resume?weapons[ledger.run.weapon].name+' · 저장된 전투':me?.best?'최고 생존 '+time(me.best.seconds)+'　·　'+me.best.score+'점':'')
 const html='<header class="homeTop">'+wallet()+simple('help','help','도움말')+simple('settings','settings','설정')+'</header>'+
   '<h1 class="brand"><img src="../client/logo.png" alt="잿빛 조수"></h1>'+
   '<div class="homeFoot"><small>'+escape(status)+'</small>'+
   btn(resume?'resume':cancelling?'sync':ledger.ending?'result':'deploy',icon('start')+(resume?'이어하기':cancelling?'취소 대기':ledger.ending?'정산 대기':'출격'),'heroButton')+
   '<nav class="nav">'+homeLabels.map(([k,label])=>btn(k,icon(k)+label,'')).join('')+'</nav>'+
   (resume?btn('askQuit',ledger.beforeCombat?'출격 취소':'진행 중인 판 포기','aux'):ledger.offline||!me||ledger.pending?btn('sync','다시 연결','aux'):'')+'</div>'
 const runId=ledger.run?.runId
 if(screen==='home' && renderedHome.html===html &&
    renderedHome.userId===me?.userId && renderedHome.runId===runId &&
    renderedHome.ending===ledger.ending)return
 show('home',html)
 renderedHome={html,userId:me?.userId,runId,ending:ledger.ending}
}
function home(){
 state=null
 if(ledger.book.receipt){delete ledger.book.receipt;ledger.store()}
 updateHome()
 if(ledger.me&&!ledger.pending&&!ledger.offline&&!ledger.busy){
   const n=version,runId=ledger.run?.runId
   ledger.refresh().then(()=>{
     if(version!==n)return
     const focused=document.activeElement
     const action=ui.contains(focused)&&focused.matches('button:enabled')&&focused.dataset.do
     updateHome()
     if(!action||focused.isConnected)return
     if((action==='resume'||action==='askQuit')&&ledger.run?.runId!==runId)return
     const same=[...ui.querySelectorAll('button:enabled')].find(button=>button.isEqualNode(focused))
     same?.focus({preventScroll:true})
   }).catch(e=>{if(version===n)fail(e)})
 }
}
function how(){
 page('help','등대지기의 안내',
   '<div class="slab stack"><h3>조수가 항구를 삼키기 전에</h3><p>손가락 하나로 어느 곳이든 누르고 끄세요. 놓으면 멈추고, 공격은 자동입니다.</p><p>청록색 경험치를 주우면 성장이 시작됩니다. 붉은 예고를 피하고 등대 불빛을 지키세요.</p><p>전장 3분마다 대장이 옵니다. 쓰러뜨린 뒤에도 생존은 계속됩니다. 실제로 살아남은 1초마다 1점, 10초마다 1골드를 얻습니다.</p></div>'+
   slab('<h3>조작</h3>방향키로도 이동할 수 있습니다. 오른쪽 위의 일시정지 또는 Esc로 성장 조합을 확인하세요.'),
   primary('deploy','무기 선택')+btn('catalog','적 도감'),manualBack)
}
function catalog(){
 page('catalog','항구의 위협','<div class="row">'+['일반 적','대장'].map((v,i)=>btn('book:'+i,v,'button','aria-pressed="'+(bookPage===i)+'"')).join('')+'</div>'+
 (bookPage?bossDefs:enemyDefs).map((e,i)=>'<div class="flex slab"><canvas width="46" height="46" data-type="'+(bookPage?25+i:i+1)+'"></canvas><div><b>'+e.name+'</b><small>'+e.desc+'</small></div></div>').join(''),'','help')
}
function prep(){
 const n=all?ledger.me.tickets:0
 page('prepare','무기 선택',
 '<div class="stack compact">'+weapons.map(({name,desc},i)=>btn('weapon:'+i,'<canvas width="152" height="64"></canvas><span><b>'+name+'</b>　<em>'+modes[i]+'</em><small>'+desc+'</small></span>','select','aria-pressed="'+(i===weapon)+'"')).join('')+'</div>'+
 '<div class="row">'+btn('normal','일반 출격','button','aria-pressed="'+!all+'"')+btn('all','레벨업권 전부 사용','button','aria-pressed="'+all+'" '+(!ledger.me?.tickets?'disabled':''))+'</div>'+
 '<div class="slab compact stack">'+line('보유 '+ledger.me.tickets+'장 · 소모 '+n+'장','시작 레벨 '+(1+n))+
 line('생략 00:00 ~ '+time(15*n),'첫 대장까지 '+time(180-15*n))+
 '<small>'+(n?n+'회 성장 선택 후 전투에 진입합니다. 생략한 시간은 점수와 골드에서 제외됩니다.':'레벨 1 · 기본 공격으로 시작합니다.')+'</small></div>',
 primary('start','출격 확정'))
}
function shop(){
 const {gold:g,tickets}=ledger.me
 page('shop','상점','<div class="split">'+wallet()+'<small>보유 한도 8장</small></div>'+slab('<div class="flex"><img width="48" src="'+symbol('ticket')+'" alt=""><h2>레벨업권</h2></div><br>1장당 6골드 · 출격 전 전부 사용<br><p>한 장마다 시작 레벨 +1, 전장 시간 +15초. 미리 능력을 고릅니다. 생략한 구간은 보상에서 제외됩니다.</p>')+
 '<div class="row">'+btn('minus','−','button','aria-label="수량 감소"')+'<h2 style="text-align:center">'+quantity+'장</h2>'+btn('plus','＋','button','aria-label="수량 증가"')+'</div>'+
 slab(line('총액',6*quantity+'골드')+line('구매 후 잔액',g>=6*quantity?g-6*quantity+'골드':'골드 부족')+line('구매 후 보유량',tickets+quantity+'장')+'<p class="warn">'+(quantity+tickets>8?'보유 한도 8장을 초과합니다.':'')+(g<quantity*6?' 골드가 부족합니다.':'')+'</p>'),
 primary('buy','구매'))
}
function build(weapon,{skills,passives},detail=false){
 const current=(desc,level)=>desc.split(' · ').slice(0,level).join('<br>')
 const items=(levels,defs)=>levels.map((n,i)=>n?'<div><em>'+defs[i].name+' '+n+'단계</em>'+(detail?'<small>'+current(defs[i].desc,n)+'</small>':'')+'</div>':'').join('')
 return '<h3>'+weapons[weapon].name+' · '+skills.filter(Boolean).length+' / 8</h3>'+ (items(skills,skillsByWeapon[weapon])||'<small>기본 공격</small>')+'<hr><h3>패시브</h3>'+(items(passives,passiveDefs)||'<small>미보유</small>')
}
function resultInfo(r){
 return '<div class="stats">'+[['생존 시간',time(r.seconds)],['점수',r.score+'점'],['무기',weapons[r.weapon].name],['레벨업권',r.tickets+'장'],['레벨',r.level],['획득 골드',r.gold],['처치',r.kills],['대장 처치',r.bosses]].map(([k,v])=>'<span>'+k+'<b>'+v+'</b></span>').join('')+'</div><hr>'+build(r.weapon,r.build,true)
}
function result(){
 const record=ledger.book.receipt
 const s=state||ledger.run&&replay(ledger.run,ledger.run.log)
 if(!record&&!s)return updateHome()
 const r=record?.result??{...s,seconds:s.score,bosses:s.bossKills,build:s,reason:ledger.ending}
 weapon=r.weapon
 page('result',r.reason==='death'?'등불이 꺼졌습니다':'귀항 완료',
 slab('<h3>'+(r.reason==='death'?'마지막 피해 · '+escape(r.lastHit):'직접 포기')+'</h3>'+
 (record?(record.improved?'개인 최고 기록 경신! ':'개인 최고 기록 유지 · ')+record.best.score+'점':'정산 대기 · 미확정 골드는 쓸 수 없습니다.'))+
 slab(resultInfo(r)),primary('retry','같은 무기로 재도전')+'<div class="row">'+btn('shop','상점')+btn('ranks','순위')+btn('history','기록')+'</div>')
}
async function history(){
 page('history','내 기록','서버 기록을 확인하고 있습니다.')
 const n=version
 try{
   const {recent,best}=await ledger.call('history')
   if(n!==version)return
   const entry=(r,title)=>'<details><summary>'+title+'<br>'+weapons[r.weapon].name+' · '+time(r.seconds)+' · <b>'+r.score+'점</b></summary>'+resultInfo(r)+'</details>'
   page('history','내 기록',best?entry(best,'역대 최고 기록 · '+new Date(best.endedAt).toLocaleDateString('ko-KR'))+'<h3>최근 20판</h3>'+recent.map(r=>entry(r,new Date(r.endedAt).toLocaleString('ko-KR'))).join(''):slab('기록 없음 · 첫 판을 마치면 기록이 남습니다.'))
 }catch(e){if(n===version)page('history','내 기록',slab(e.message),btn('history','다시 연결'))}
}
async function ranks(){
 const request=++rankVersion
 if(screen!=='ranks')page('ranks','세계 순위','순위를 불러오고 있습니다.')
 const n=version
 try{
   const data=await ledger.call('ranks')
   if(n!==version||request!==rankVersion)return
   rankCache=data
   rankError=''
 }catch(e){if(n!==version||request!==rankVersion)return;rankError='연결 끊김 · 순위 갱신 대기'}
 const r=rankCache
 const rows=arr=>arr.map(a=>'<div class="rank '+(a.rank===r.mine?.rank?'myrow':'')+'"><b>'+a.rank+'위</b><span>'+escape(a.name)+'<small>'+weapons[a.weapon].name+' · '+a.tickets+'장</small></span><em>'+a.score+'점</em></div>').join('')
 const html=(rankError?'<p class="warn">'+rankError+'</p>':'')+(r?'<h3>내 순위</h3>'+(r.mine?(r.mine.rank>100?'<p>세계 100위 밖</p>':'')+rows(r.around):'첫 기록 전')+'<h3>세계 상위 100명</h3>'+(r.top.length?rows(r.top):'기록 없음'):'')
 const list=ui.querySelector('.scroll')
 if(list.innerHTML!==html){const top=list.scrollTop;list.innerHTML=html;list.scrollTop=top}
}
function account(){
 const m=ledger.me
 page('account','계정',slab('<h3>'+escape(m.name)+'</h3>'+(m.linked?'계정 연결 완료':'게스트 · 연결 전에 앱이나 저장 데이터를 지우면 기록, 골드와 진행 중인 판을 잃을 수 있습니다.'))+
 btn('link',m.linked?'연결 코드 재발급':'계정 연결')+btn('switch','다른 기기의 코드로 로그인')+btn('privacy','개인정보 안내')+btn('support','문의')+btn('delete','계정과 기록 삭제','button danger'))
}
function settings(){
 page('settings','설정',slab([['music','배경음'],['sound','효과음'],['haptic','진동'],['shake','화면 흔들림'],['light','공격 효과 강도']].map(([k,v])=>'<label>'+v+'<input type=range min=0 max=100 value="'+prefs[k]+'" data-set="'+k+'"></label>').join('')+
 '<small>진동은 지원 기기에서 작동합니다. 위험 예고와 판정 범위는 항상 표시됩니다.</small>')+
 btn('help','안내 다시 보기')+btn('catalog','적 도감')+(native?btn('service','서버 주소 설정'):'')+btn('privacy','개인정보 안내')+btn('support','문의'),'','home')
}
function setup(){
 page('service','서버 주소 설정',slab('연결할 비공개 서버의 HTTPS 주소를 입력하세요. 주소별로 계정과 대기 기록이 따로 저장됩니다.')+'<input aria-label="서버 주소" id="address" value="'+escape(base)+'" autocapitalize="none" autocomplete=off>',primary('connect','주소 적용'),ledger.me?'settings':'sync')
}
function promptPage(title,body,action,label,back='account'){
 page('prompt',title,slab(body),primary(action,label)+btn(back,'취소'),back)
}
function summary(){
 const s=state,p=s.player
 return slab('<div class="stats">'+[['생존 시간',time(s.score)],['점수',s.score],['체력',Math.ceil(p.hp)+'/'+p.maxHp],['레벨',s.level],['처치',s.kills],['대장 처치',s.bossKills],['획득 골드',s.gold],['레벨업권',s.tickets+'장']].map(([k,v])=>'<span>'+k+'<b>'+v+'</b></span>').join('')+'</div><hr>'+build(s.weapon,s,true)+'<hr>공격 ×'+p.attack+' · 방어 '+(p.defense*100).toFixed(1)+'%<br>이동 '+Math.round(p.speed*30)+' · 흡수 반경 '+Math.round(p.pickup))
}
function pause(){
 if(!state||ledger.ending||screen==='paused')return
 checkpoint()
 page('paused','일시정지',summary(),primary('resumeLocal','계속하기')+'<div class="row">'+btn('askQuit',state.ticks===0?'출격 취소':'포기','button danger')+btn('leave','저장 후 홈')+'</div>','resumeLocal')
}
function growth(){
 const s=state
 page('choice','성장 선택',line('레벨 '+s.level+' · 전용 '+s.skills.filter(Boolean).length+' / 8','남은 선택 '+s.pending+'회')+
 s.cards.map((k,i)=>btn('pick:'+i,icon((k.id<10?s.weapon*10+k.id:k.id+20))+
 '<span><b>'+k.name+'</b><em>'+k.kind+' · '+k.from+' → '+k.to+'</em><small>현재　'+k.before+'</small><strong>다음　'+k.after+'</strong>'+(k.warning?'<small class="warn">'+k.warning+'</small>':'')+'</span>','offer')).join('')+
 '<small>전투 시간이 멈췄습니다. 한 장을 선택하세요.</small>',s.ticks===0?btn('askQuit','출격 취소','aux'):'','pause')
 blockUntil=performance.now()+180
}
function actionButton(){return '<div class="hud"><div id="life" class="reading"></div><div id="score" class="reading"></div>'+simple('pause','pause','일시정지')+'</div>'}
function fight(ready=0){
 const cancelButton=state.ticks===0?btn('askQuit','출격 취소','aux','id="cancelReady"'):''
 show('fight',actionButton()+'<div id="count"></div>'+cancelButton+'<div id="hint"></div>',160)
 playingAt=performance.now()+ready
 hud()
 if(ready)el('count').innerHTML='<small>전투 준비</small>3'
}
function hud(){
 const s=state,p=s.player
 el('life').innerHTML='<div class="split"><span>체력 '+Math.ceil(p.hp)+'/'+p.maxHp+'</span><b>레벨 '+s.level+'</b></div>'+meter(p.hp,p.maxHp,true)+'<div>경험치 '+s.xp+'/'+s.xpNext+'</div>'+meter(s.xp,s.xpNext)
 el('score').innerHTML='<div class="time">'+time(s.score)+'</div>'+s.score+'점'
 const boss=s.boss,next=s.nextBoss
 el('hint').innerHTML=(boss?'<b>'+boss.name+'</b>'+meter(boss.hp,boss.maxHp,true):'')+
 (next.inTicks<=300?'<b>'+bossDefs[next.type-1].name+' 등장 임박</b> · ':'')+'다음 대장 '+time(Math.ceil(next.inTicks/30))+
 (s.ticks<100?'<br>누르고 끌어 이동 · 놓으면 정지':'')+(ledger.offline?'<br>연결 끊김 · 기기에 저장 중':'')
}
function paint(t){scene(c,state,t,joystick,flash)}
function checkpoint(reason){
 if(!ledger.run || ledger.run.runId!==alive)return
 ledger.checkpoint(reason)
 if(!ledger.offline)ledger.flush().catch(syncIssue)
}
function syncIssue(e){
 if(e.codeName==='AUTH'){state=null;alive=false;sync();return}
 if(ledger.notice || !ledger.run||ledger.run.runId!==alive){
   state=null;alive=false;updateHome()
 }
 tip(e.message)
}
function end(reason){
 if(!ledger.run||ledger.ending||alive!==ledger.run.runId)return
 const cancelling=reason==='quit' && ledger.beforeCombat
 checkpoint(reason)
 if(cancelling){
   page('settling','출격 취소 대기',slab('연결되면 저장된 선택을 확인하고 출격을 취소합니다.'),btn('home','홈'))
   return
 }
 if(ledger.run){
   page('settling','정산 대기',slab('생존 '+time(state.score)+' · '+state.score+'점 · '+state.gold+'골드<br>연결되면 자동 정산합니다. 미확정 골드는 사용할 수 없습니다.'),btn('home','홈'))
 }
}
function enter(resume=false){
 if(ledger.ending==='cancel')return updateHome()
 if(!ledger.run||ledger.ending)return result()
 alive=ledger.run.runId
 try{state=replay(ledger.run,ledger.run.log)}
 catch(e){
   if(!ledger.beforeCombat)throw e
   state=null;alive=false
   updateHome()
   tip('준비 기록을 복구할 수 없습니다. 홈에서 출격 취소를 확인해 주세요.')
   return
 }
 weapon=state.weapon
 if(document.hidden)return pause()
 if(state.phase==='dead')return end('death')
 if(state.phase==='choice')growth()
 else fight(resume||state.ticks===0?2400:0)
}
function onReceipt(path,data){
 if(path==='cancel'){
   state=null;alive=false
   updateHome()
   tip('출격 취소 완료 · 기록 없이 레벨업권을 반환했습니다.')
 }else if(path==='finish'){
   if(screen==='settling'||screen==='result')result()
   else if(screen==='home')updateHome()
 }else if(path==='start'&&screen!=='home')enter()
 else if(path==='link'){
   secret=data.code
   page('link','계정 연결',slab('다른 기기에서 계정 → 다른 기기의 코드로 로그인에 입력하세요. 이 코드는 계정 열쇠입니다. 안전한 곳에 보관하고 공유하지 마세요.')+'<textarea readonly id="code" aria-label="연결 코드" rows=4>'+escape(secret)+'</textarea>',btn('copy','코드 복사')+primary('account','확인'),'account')
 }else if(path==='support'){
   const receipt=data.receipt
   page('support','문의 접수',slab('접수 완료 · 접수 번호<br><em style="word-break:break-all">'+escape(receipt)+'</em><br>비공개 서버 운영자에게 접수 번호로 확인하세요.'),primary('account','확인'),'account')
 }else if(path==='buy'){shop();cue('buy');vibrate(26);tip('구매 완료 · '+data.tickets+'장 보유')}
 else if(path==='delete'){state=null;rankCache=null;alive=false;page('deleted','삭제 완료',slab('계정과 기록을 삭제했습니다.'),primary('sync','새로 시작'),'sync')}
 else if(path==='login'||path==='guest'){state=null;alive=false;rankCache=null;updateHome()}
}
async function sync(){
 if(ledger.busy)return
 try{
   await ledger.open()
   if(!state && ledger.book.receipt&&!ledger.ending)result()
   else if(!state || screen==='home')updateHome()
 }catch(e){
   if(e.codeName==='AUTH'&&!ledger.pending) {
     page('auth','계정 확인',slab('접속 정보가 만료되었거나 다른 기기에서 계정이 삭제되었습니다. 연결 코드를 입력하거나 새 기록을 시작하세요.'),btn('switch','코드로 로그인')+btn('reset','새 계정 시작'),'settings')
   }else if(ledger.me){updateHome();tip(e.message)}
   else page('offline','연결 끊김',slab('첫 시작에는 서버 연결이 필요합니다. '+escape(e.message)),primary('sync','다시 연결')+(native?btn('service','서버 주소 설정'):''),native?'service':'sync')
 }
}
function fail(e){
 if(e.codeName==='AUTH'&&screen!=='switch'){sync();return}
 if(ledger.notice || e.codeName==='ACTIVE'){state=null;alive=false;updateHome()}
 tip(e.message,3300)
}
async function dispatch(action){
 const [a,v]=action.split(':')
 const i=Number(v),m=ledger.me
 switch(a){
 case 'sync':return sync()
 case 'home':ledger.notice='';return home()
 case 'help':manualBack=screen==='settings'?'settings':'home';return how()
 case 'catalog':return catalog()
 case 'book':bookPage=i;return catalog()
 case 'settings':return settings()
 case 'service':return setup()
 case 'connect':return connect(el('address').value)
 case 'deploy':case 'retry':
   if(ledger.ending==='cancel')return sync()
   if(ledger.ending)return result()
   if(ledger.run)return dispatch('resume')
   if(ledger.pending||!m)return sync()
   if(a==='deploy'&&!prefs.taught){
     setting('taught',true)
     page('intro','첫 출격',slab('<h3>등불을 지켜 주세요</h3><br>원하는 곳을 누르고 끌어 이동하세요. 손을 떼면 멈추고, 가까운 적을 자동으로 공격합니다.<br><br>청록색 경험치를 모으면 세 능력 중 하나를 고릅니다. 붉은 예고가 보이면 옆으로 피하세요.'),primary('prepare','무기 선택')+btn('prepare','건너뛰기'))
     return
   }
   all=false
   if(a==='retry')weapon=ledger.book.receipt?.result.weapon??weapon
   return prep()
 case 'prepare':all=false;return prep()
 case 'weapon':weapon=i;return prep()
 case 'normal':case 'all':all=a==='all';return prep()
 case 'start':
   if(ledger.offline||!navigator.onLine)throw Error('새 출격에는 서버 연결이 필요합니다.')
   if(ledger.run)return enter(true)
   if(ledger.pending)return sync()
   await ledger.post('start',{weapon,useAll:all})
   return
 case 'resume':
   if(!ledger.offline)try{await ledger.open()}catch(e){if(!ledger.offline)throw e}
   if(!ledger.run&&!ledger.ending)return ledger.book.receipt?result():home()
   return enter(true)
 case 'pause':return pause()
 case 'resumeLocal':
   if(state.phase==='choice')return growth()
   return fight(2400)
 case 'leave':checkpoint();alive=false;state=null;return home()
 case 'askQuit':
   if(!ledger.run||ledger.ending)return updateHome()
   if(ledger.beforeCombat){
     const run=ledger.run
     const back=screen==='home'?'home':screen==='paused'?'pause':'resumeLocal'
     page('quit','출격 취소 확인',slab('전투를 시작하기 전에 출격을 취소할까요? '+(run.tickets?'사용한 레벨업권 '+run.tickets+'장을 모두 돌려드립니다. ':'')+'선택한 성장은 사라지며 기록과 순위, 보상이 남지 않습니다.'),
       primary(back,'취소하지 않기')+btn('cancelRun:'+run.runId,'출격 취소 확정','button danger'),back)
     return
   }
   if(!state){state=replay(ledger.run,ledger.run.log);alive=ledger.run.runId}
   return page('quit','포기 확인',slab('이 판을 포기하시겠습니까? 현재까지의 기록과 골드를 정산합니다. 사용한 레벨업권은 돌아오지 않습니다.')+summary(),primary('resumeLocal','포기 취소')+btn('quit','포기 확정','button danger'),'resumeLocal')
 case 'cancelRun':
   if(screen!=='quit'||!ledger.beforeCombat||ledger.run.runId!==v||ledger.ending)return updateHome()
   alive=ledger.run.runId
   return end('quit')
 case 'quit':
   if(screen==='quit'&&state?.ticks>0)return end('quit')
   return updateHome()
 case 'pick':{
   if(screen!=='choice')return
   const card=state.cards[i]
   choose(state,i);ledger.append(0,i,0);checkpoint()
   vibrate(30)
   if(state.phase==='choice')growth()
   else fight(state.ticks===0?2400:0)
   cue('level');tip(card.name+' · '+card.after)
   return
 }
 case 'shop':
   if(!ledger.me)return sync()
   quantity=1
   return shop()
 case 'minus':case 'plus':quantity=Math.min(8,Math.max(1,quantity+(a==='plus'?1:-1)));return shop()
 case 'buy':
   if(ledger.offline||!navigator.onLine)throw Error('구매하려면 서버에 연결하세요.')
   if(ledger.ending||ledger.pending)throw Error('정산 또는 동기화 대기 중에는 구매할 수 없습니다.')
   return ledger.post('buy',{quantity})
 case 'history':return history()
 case 'ranks':return ranks()
 case 'account':return ledger.me?account():sync()
 case 'link':return promptPage('연결 코드 발급','다른 기기에서 같은 기록을 불러오는 비공개 코드를 발급합니다. 새 코드를 만들면 이전 코드는 폐기됩니다.','linkNow','연결 코드 발급')
 case 'linkNow':return ledger.post('link')
 case 'copy':el('code').select();try{await navigator.clipboard.writeText(secret);tip('복사했습니다.')}catch{tip('선택한 코드를 복사하세요.')}return
 case 'switch':
   if(ledger.ending||ledger.pending)throw Error('대기 중인 동기화를 먼저 마쳐 주세요.')
   return page('switch','다른 기기에서 로그인',slab('현재 계정과 합쳐지지 않습니다. 연결하지 않은 게스트는 전환 후 기록과 골드, 레벨업권, 진행 중인 판을 잃을 수 있습니다. 먼저 연결 코드를 보관하세요.')+
   '<input aria-label="연결 코드" placeholder="연결 코드" id="login" autocomplete="off" autocapitalize="none" spellcheck="false">',primary('checkCode','로그인'),m?'account':'sync')
 case 'checkCode':
   if(!el('login').value.trim())throw Error('연결 코드를 입력하세요.')
   secret=el('login').value.trim()
   return promptPage('계정 전환 확인','기존 게스트의 기록이 사라질 수 있습니다. 다른 계정으로 전환할까요?','loginNow','전환 확인','switch')
 case 'loginNow':{
   const code=secret;secret=''
   try{await ledger.post('login',{code})}catch(e){dispatch('switch');throw e}
   return
 }
 case 'privacy':
   return page('privacy','개인정보 안내',slab('표시 이름, 계정 식별자, 접속 정보, 전투 입력과 결과, 보유 자산 및 문의 내용을 비공개 서버에 저장합니다. 게임 진행 복구, 중복 정산 방지, 순위 계산과 문의 처리에 사용합니다.<br><br>순위에는 표시 이름, 점수, 무기와 사용 장수만 공개합니다. 계정 연결 코드와 접속 정보는 공개하지 않습니다. 기기에는 접속 정보와 저장 기록, 설정이 남습니다.<br><br>계정 삭제 시 서버 기록과 문의를 삭제합니다. 운영자에게 문의하려면 계정의 문의 화면을 이용하세요.'),'',m?'account':'settings')
 case 'support':
   return page('support','문의',slab('비공개 서버 운영자에게 접수합니다. 연락처, 계정 코드나 비밀번호를 입력하지 마세요.')+'<textarea id="message" aria-label="문의 내용" rows=6 maxlength=4000 placeholder="문의 내용"></textarea>',primary('send','문의 접수'),'account')
 case 'send':{
   const message=el('message').value.trim()
   if(!message)throw Error('문의 내용을 입력하세요.')
   return ledger.post('support',{message})
 }
 case 'delete':
   return promptPage('계정과 기록 삭제','모든 기기의 접속 권한, 연결 코드, 진행 중인 판, 순위와 기록, 골드, 레벨업권, 문의가 영구 삭제됩니다. 복구할 수 없습니다.','confirmDelete','삭제 확정')
 case 'confirmDelete':return ledger.post('delete',{confirm:true})
 case 'reset':return promptPage('새 계정 시작','이 기기의 미전송 기록과 현재 접속 정보를 잃게 됩니다.','fresh','새로 시작','sync')
 case 'fresh':localStorage.removeItem('ember/v1/'+base+'/session');location.reload();return
 }
}

ui.addEventListener('input',e=>{if(e.target.dataset.set){
 setting(e.target.dataset.set,Number(e.target.value))
 const name=e.target.dataset.set
 if(name==='haptic')vibrate(45)
 if(name==='music'||name==='sound')changeVolume(name)
}})
ui.addEventListener('click',async e=>{
 const button=e.target.closest('button')
 if(!button||busy||performance.now()<blockUntil||!ui.contains(button))return
 busy=true
 try{await dispatch(button.dataset.do)}
 catch(err){fail(err)}
 finally{busy=false}
})
function size(){
 const box=world.getBoundingClientRect()
 if(box.width){
   const height=2*Math.max(640,Math.min(800,Math.round(box.height*360/box.width)))
   if(height!==world.height)world.height=height
 }
}
function point(e){
 const b=world.getBoundingClientRect()
 return {x:(e.clientX-b.left)*360/b.width,y:(e.clientY-b.top)*world.height/2/b.height}
}
world.onpointerdown=e=>{
 if(screen!=='fight'||joystick||!e.isPrimary||e.button!==0||performance.now()<Math.max(playingAt,blockUntil))return
 world.setPointerCapture(e.pointerId)
 joystick={...point(e),id:e.pointerId,dx:0,dy:0}
}
world.onpointermove=e=>{
 if(joystick?.id!==e.pointerId)return
 const p=point(e),x=p.x-joystick.x,y=p.y-joystick.y
 const k=Math.min(3,100/Math.max(1,Math.hypot(x,y)))
 joystick.dx=Math.round(x*k/10)*10;joystick.dy=Math.round(y*k/10)*10
}
world.onlostpointercapture=world.onpointerup=world.onpointercancel=e=>{if(joystick?.id===e.pointerId)joystick=null}
document.addEventListener('keydown',e=>{
 if(screen!=='fight')return
 if(e.key==='Escape'){pause();return}
 if(e.key.startsWith('Arrow')&&performance.now()>=playingAt){stickKeys.add(e.key.slice(5));e.preventDefault()}
})
document.addEventListener('keyup',e=>stickKeys.delete(e.key.slice(5)))
function suspend(){
 silence()
 resetInput()
 if(screen==='fight'||screen==='choice')pause()
 else if(screen==='link')account()
 else if(alive&&ledger.run&&!ledger.ending)checkpoint()
}
window.addEventListener('blur',suspend)
window.addEventListener('pagehide',suspend)
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()})
window.addEventListener('resize',size)
window.addEventListener('online',()=>{if(!busy&&!ledger.busy)background()})
function background(){
 if(ledger.pending||ledger.ending||alive){
   ledger.flush().then(()=>{if(screen==='home')updateHome()}).catch(syncIssue)
 }else if(screen==='offline'||(screen==='home'&&ledger.offline))sync()
}
setInterval(()=>{if(!busy&&!ledger.busy&&!document.hidden)background()},2100)
setInterval(()=>{if(screen==='ranks'&&!polling&&!document.hidden){
 polling=true;ranks().finally(()=>polling=false)
}},2000)
function play(t){
 const s=state
 if(t<playingAt){
   el('count').innerHTML='<small>전투 준비</small>'+Math.ceil((playingAt-t)/800);lastTime=0
 }else{
   if(playingAt){el('count').textContent='';playingAt=0}
   accumulated+=Math.max(0,Math.min(125,t-(lastTime||t)))
   lastTime=t
   while(accumulated>=1000/30){
     accumulated-=1000/30
     const x=joystick?.dx??100*(stickKeys.has('Right')-stickKeys.has('Left'))
     const y=joystick?.dy??100*(stickKeys.has('Down')-stickKeys.has('Up'))
     step(s,x,y);ledger.append(1,x,y)
     for(const evt of s.events){
       if(evt.kind==='hit'){cue('hit');flash=8;vibrate(64);tip('피격 · '+evt.name,650)}
       if(evt.kind==='danger'&&s.ticks-lastRefresh>30){
         lastRefresh=s.ticks;cue('danger');vibrate(12)
         if(s.nextBoss.inTicks!==300)tip('위험 · '+evt.name,460)
         if(s.nextBoss.inTicks===300)tip(evt.name+' · 10초 뒤 등장')
       }
       if(evt.kind==='boss'){vibrate(85);tip(evt.name+' 출현')}
       if(evt.kind==='kill'&&bossDefs.some(d=>d.name===evt.name))tip('대장 격파 · '+evt.name)
       if(evt.kind==='level')vibrate(42)
     }
     if(s.phase==='dead'){end('death');return}
     if(s.phase==='choice'){checkpoint();growth();cue('level');return}
     if(s.ticks===1)el('cancelReady')?.remove()
     if(s.ticks===1||s.ticks%15===0)ledger.checkpoint()
     if(s.ticks%150===0)checkpoint()
     if(s.ticks%3===0)hud()
     if(flash)flash--
   }
 }
 if(!playingAt&&s.ticks>0)music(s.boss?'boss':'battle')
 paint(t)
}
function animate(t){
 if(!document.hidden){
   if(screen==='fight'){
     if(!ledger.run || ledger.run.runId!==alive){state=null;alive=false;updateHome()}
     else play(t)
   }
   else if(screen==='prepare')ui.querySelectorAll('canvas').forEach((a,i)=>demo(a.getContext('2d'),i,t))
   else if(screen==='catalog')ui.querySelectorAll('canvas').forEach(a=>{
     const ctx=a.getContext('2d');ctx.clearRect(0,0,46,46);ctx.imageSmoothingEnabled=false
     actor(ctx,Number(a.dataset.type),23,23,42,t)
   })
 }
 requestAnimationFrame(animate)
}
// Another tab may have switched accounts. Discard the old session before its next write.
window.addEventListener('storage',e=>{
 if(e.key==='ember/v1/'+base+'/session' && JSON.parse(e.newValue||'null')?.token!==ledger.session?.token){
   resetInput()
   location.reload()
 }
})
world.hidden=true
el('motes').innerHTML=Array.from({length:32},(_,i)=>'<i style="--x:'+i*31%96+'%;--d:'+(4+i%5)+'s;--t:-'+i*.71+'s"></i>').join('')
size()
show('loading','<h1 class="brand"><img src="../client/logo.png" alt="잿빛 조수"></h1><div class="homeFoot">항구에 연결 중…</div>')
sync()
animate(0)
