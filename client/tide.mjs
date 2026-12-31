import {replay} from '../shared/engine.mjs'

export const native = ['capacitor://localhost', 'http://localhost', 'https://localhost'].includes(location.protocol+'//'+location.host) && location.pathname==='/client/index.html'
const endpoint = 'ember-service'
export const base = native ? localStorage.getItem(endpoint) || 'http://127.0.0.1:8787' : location.origin
export function connect(value) {
  const url = new URL(value.trim())
  if(!native || url.username || url.password || url.pathname!=='/' || url.search || url.hash ||
    (url.protocol!=='https:' && !(url.protocol==='http:' && url.hostname==='127.0.0.1'))) throw Error('주소를 확인하세요. 개발용 루프백 외에는 HTTPS가 필요합니다.')
  localStorage.setItem(endpoint,url.origin)
  location.reload()
}

const key='ember/v1/'+base+'/'
function read(k) {
  try { return JSON.parse(localStorage.getItem(key+k)||'null') }
  catch { return null }
}
const write=(k,v)=>v==null?localStorage.removeItem(key+k):localStorage.setItem(key+k,JSON.stringify(v))
export const prefs = {music:55,sound:75,haptic:55, shake:35, light:75, taught:false, ...read('options')}
export function setting(k,v){prefs[k]=v; write('options',prefs)}
export const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
const messages={
  NOT_STARTED:'전투 전에는 출격을 취소해 주세요.', INVALID:'입력 내용을 확인해 주세요.',AUTH:'계정 연결 코드나 접속 정보를 확인하세요.', ACTIVE:'진행 중인 판이 있습니다.',
  STALE:'다른 기기의 저장을 불러옵니다.', CONFLICT:'이미 다른 결과가 있습니다.', FUNDS:'골드가 부족합니다.',
  LIMIT:'레벨업권은 최대 8장까지 보유할 수 있습니다.', STARTED:'전투를 시작한 판입니다.', NO_RUN:'이미 끝난 판입니다.',
  REJECTED:'기록 불인정 · 순위와 잔액에 반영되지 않았습니다.', RATE_LIMIT:'잠시 뒤 다시 시도하세요.',
  NETWORK:'연결이 끊겼습니다. 다시 연결되면 동기화합니다.', CHANGED:'계정이 변경되었습니다.'
}
async function request(path,body,token) {
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),6500)
  try{
    const headers={}
    if(token) headers.Authorization='Bearer '+token
    if(body) headers['Content-Type']='application/json'
    const res=await fetch(base+'/v1/'+path,{method:body?'POST':'GET',headers,body:JSON.stringify(body),
      signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
    const data=await res.json()
    if(!res.ok) throw fault(res.status>=500?'NETWORK':data.error)
    return data
  }catch(e){throw e.codeName ? e : fault('NETWORK')}
  finally{clearTimeout(timer)}
}
const fault=code=>Object.assign(Error(messages[code]||'요청을 처리할 수 없습니다.'),{codeName:code})
// Compare the input stream without expanding movement into individual ticks.
// A zero-length entry is a single card, not a movement run or an empty span.
function suffix(remote,local){
  if(!remote || !local || remote.runId!==local.runId)return null
  let i=0,used=0
  for(const [count,x,y] of remote.log){
    let remaining=count
    do {
      const row=local.log[i]
      if(!row || row[1]!==x || row[2]!==y || !!count!==!!row[0])return null
      const consumed=Math.min(remaining,row[0]-used)
      used+=consumed
      remaining-=consumed
      if(used===row[0]){i++;used=0}
    } while(remaining>0)
  }
  const tail=local.log.slice(i)
  if(used){
    const [ticks,x,y]=tail[0]
    tail[0]=[ticks-used,x,y]
  }
  return tail
}

// Persist the operation and immutable log boundary together before dispatch.
// Only the foreground owner appends new entries. Save acknowledgements update
// the revision, never the tail accumulated while the request was in flight.
export class Ledger {
  constructor(update) {
    this.update=update
    this.session=read('session')
    this.me=this.session?.me
    this.restore()
  }
  restore() {
    this.book=read(this.me?.userId||'guest')||{}
    // Migrate an unsent pre-combat quit left by an earlier client.
    if(this.book.reason==='quit' && this.beforeCombat){
      this.book.reason='cancel'
      if(this.pending?.path==='finish')this.book.pending=null
    }
    this.locked=this.book.locked||0
    this.synced=this.book.synced||0
  }
  get run(){return this.book.run}
  get pending(){return this.book.pending}
  get ending(){return this.book.reason}
  get beforeCombat(){return !!this.run && !this.run.log.some(entry=>entry[0]>0)}
  store(){
    this.book.locked=this.locked
    this.book.synced=this.synced
    write(this.me?.userId||'guest',this.book)
  }
  setMe(me) {
    this.me=me
    this.session.me={...me,active:me.active?{...me.active,log:[]}:null}
    write('session',this.session)
  }
  reconcile(me,authoritative=false) {
    if(this.me && me.userId!==this.me.userId)throw fault('CHANGED')
    const remote=me.active,local=this.run
    if(remote && local?.runId===remote.runId && remote.rev<local.rev)throw fault('STALE')
    const tail=authoritative?null:suffix(remote,local)
    if(tail) {
      local.log=remote.log.concat(tail)
      local.rev=remote.rev
      this.synced=remote.log.length
      this.locked=local.log.length
    } else {
      if(local && (suffix(local,remote)===null||this.ending))this.notice='다른 기기에서 진행한 서버 기록을 적용했습니다.'
      this.book.run=remote
      this.synced=this.locked=remote?.log.length||0
      this.book.reason=null
    }
    this.store()
    this.setMe(me)
    return tail!==null
  }
  async call(path,body) {
    const session=this.session
    try {
      const value=await request(path,body,['guest','login'].includes(path)?null:session?.token)
      if(session!==this.session || read('session')?.token!==session?.token) throw fault('CHANGED')
      this.offline=false
      return value
    } catch(e) {
      if(session!==this.session || read('session')?.token!==session?.token)throw fault('CHANGED')
      if(e.codeName==='NETWORK')this.offline=true
      throw e
    }
  }
  async refresh(){
    if(!this.session||this.pending)return
    const previous=this.run,revision=previous?.rev
    const result=await this.call('me')
    if(!this.pending&&this.run===previous&&this.run?.rev===revision)this.reconcile(result)
  }
  async open() {
    if(this.pending) {
      const value=await this.flush()
      if(!this.session||this.ending||!this.run)return value
    }
    if(!this.session)return this.post('guest')
    await this.refresh()
    if(this.run && !this.ending) {
      try {
        if(replay(this.run,this.run.log).phase==='dead') this.book.reason='death'
      } catch {
        if(this.run.log.some(row=>row[0]>0))throw Error('전투 기록 복구에 실패했습니다. 문의해 주세요.')
        this.notice='전투 준비 기록을 복구할 수 없습니다. 판을 취소할 수 있습니다.'
        return
      }
    }
    await this.flush()
  }
  append(count,x,y) {
    const log=this.run.log
    const tail=log[log.length-1]
    if(count && log.length>this.locked && tail[0] && tail[1]===x && tail[2]===y)tail[0]++
    else log.push([count,x,y])
  }
  checkpoint(reason) {
    if(reason)this.book.reason=reason==='quit' && this.beforeCombat?'cancel':reason
    this.locked=this.run.log.length
    this.store()
  }
  async post(path,data={}) {
    if(this.pending || this.busy)throw Error('이전 요청을 확인 중입니다.')
    this.book.pending={path,body:{...data,id:id()}}
    this.store()
    return this.flush()
  }
  async flush(){
    if(this.busy)return this.busy
    this.busy=this.drain().finally(()=>{this.busy=null})
    return this.busy
  }
  async drain(){
    let response,rebased=false
    while(true){
      const run=this.run
      if(!this.pending && run && (this.ending || this.locked>this.synced)) {
        const {runId,rev,log}=run
        // Drain every unacknowledged choice first, then cancel at the resulting revision.
        const cancelling=this.ending==='cancel'
        const path=cancelling ? (this.synced<this.locked?'save':'cancel') : this.ending?'finish':'save'
        const body={id:id(),runId,rev}
        if(path!=='cancel')body.log=log.slice(0,this.locked)
        if(path==='finish')body.reason=this.ending
        this.book.pending={path,body}
        this.store()
      }
      if(!this.pending)break
      const operation=this.pending
      const {path,body}=operation
      if(operation.recover){
        // Keep the old id and log durable throughout GET, including restarts.
        const me=await this.call('me')
        if(this.pending!==operation || run!==this.run || this.me.userId!==me.userId)throw fault('CHANGED')
        if(me.active?.runId===run?.runId && me.active.rev<run.rev)throw fault('STALE')
        this.book.pending=null
        const compatible=this.reconcile(me,operation.authoritative)
        if(!compatible)throw fault(operation.recover)
        if(path==='save' && this.locked===this.synced)continue
        const next={id:id(),runId:run.runId,rev:run.rev}
        if(path!=='cancel')next.log=run.log.slice(0,this.locked)
        if(path==='finish')next.reason=body.reason
        this.book.pending={path,body:next}
        this.store()
        // A second concurrent writer can advance the very next revision.
        // Keep the rebased operation for the next sync instead of spinning.
        if(rebased)throw fault('STALE')
        rebased=true
        continue
      }
      try {
        response=await this.call(path,body)
      } catch(e) {
        if(['NETWORK','RATE_LIMIT','CHANGED'].includes(e.codeName)) throw e
        if(run && body.runId===run.runId && ['save','finish','cancel'].includes(path)
           && ['STALE','NO_RUN','CONFLICT','STARTED','NOT_STARTED','REJECTED'].includes(e.codeName)){
          operation.recover=e.codeName
          operation.authoritative=e.codeName!=='STALE'
          this.store()
          continue
        }
        this.book.pending=null
        if(['STALE','ACTIVE','NO_RUN','REJECTED','CONFLICT','STARTED','NOT_STARTED'].includes(e.codeName)){
          this.notice=e.message
          this.book.run=null
          this.book.reason=null
          this.locked=this.synced=0
          this.store()
          await this.refresh()
        }
        this.store()
        throw e
      }
      this.book.pending=null
      if(path==='guest'||path==='login'||path==='delete'){
        this.store()
        if(path==='delete'){
          write(this.me.userId,null)
          write('session',null)
          this.session=null
          this.me=null
          this.restore()
          this.update(path,response)
          return response
        }
        this.session={token:response.token}
        this.me=response.me
        this.restore()
        this.reconcile(this.me)
      } else if(path==='save') {
        run.rev=response.rev
        this.synced=body.log.length
      } else if(path==='finish') {
        this.book.run=null
        this.book.reason=null
        this.locked=this.synced=0
        this.book.receipt=response
        this.setMe({...this.me,active:null,best:response.best,gold:this.me.gold+response.result.gold})
      } else if(path==='cancel'){
        delete this.book.receipt
        this.book.run=null
        this.book.reason=null
        this.locked=this.synced=0
        this.notice=''
        this.reconcile(response)
      } else if(['start','buy'].includes(path))this.reconcile(response)
      else if(path==='link')this.setMe({...this.me,linked:true})
      this.store()
      if(path!=='save' && path!=='delete') {
        try {await this.refresh()} catch(e){if(e.codeName!=='NETWORK')throw e}
      }
      this.update(path,response)
    }
    return response
  }
}
