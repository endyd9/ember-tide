import {prefs} from './tide.mjs'

// All voices use the same short recorded onset. Durations are in source
// seconds, so playback rate never pushes a slice past the active interval.
const cues={
  hit:    [[0, .59, .185]],
  danger: [[0, 1.72, .105],[.14, 1.72, .105]],
  level:  [[0, .97, .135],[.08, 1.23, .130],[.16, 1.48, .155]],
  buy:    [[0, 2.04, .120],[.078, 1.37, .175]]
}
const buffers=new Map(),loads=new Map(),voices=new Map(),loops=new Map()
let context,theme='',musicBus,effectBus,activated=false,hidden=false
const volume=key=>Math.max(0,Math.min(100,prefs[key]))/100

function bus(key){
  const node=context.createGain()
  node.gain.value=volume(key)
  node.connect(context.destination)
  return node
}
function load(key){
  if(loads.has(key))return
  const path=new URL('./'+key+'.wav',import.meta.url)
  const task=fetch(path).then(response=>{
    if(!response.ok)throw Error('오디오 파일을 열 수 없습니다.')
    return response.arrayBuffer()
  }).then(bytes=>context.decodeAudioData(bytes)).then(buffer=>{
    buffers.set(key,buffer)
    if(theme===key)mix()
  }).catch(()=>{loads.delete(key)})
  loads.set(key,task)
}
function unlock(){
  if(document.hidden)return
  hidden=false
  const AudioEngine=window.AudioContext||window.webkitAudioContext
  if(!AudioEngine)return
  if(!context){
    try{context=new AudioEngine()}catch{return}
    musicBus=bus('music')
    effectBus=bus('sound')
    context.onstatechange=()=>{
      if(context.state==='running')mix()
      else if(context.state==='interrupted')silence()
    }
  }
  activated=true
  if(context.state!=='running')context.resume().catch(()=>{})
  for(const name of ['effects','battle','boss'])load(name)
}
for(const e of ['pointerdown','touchend','click','keydown']){
  document.addEventListener(e,unlock,{capture:true,passive:true})
}
function ramp(param,target,seconds){
  const t=context.currentTime
  if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(t)
  else {
    const held=param.value
    param.cancelScheduledValues(t)
    param.setValueAtTime(held,t)
  }
  param.linearRampToValueAtTime(target,t+seconds)
}
function mix(){
  if(!activated||hidden||!theme||context.state!=='running'||!buffers.has(theme)||document.hidden)return
  if(!loops.has(theme)){
    const source=context.createBufferSource(),gain=context.createGain()
    source.buffer=buffers.get(theme)
    source.loop=true
    source.loopStart=0
    source.loopEnd=source.buffer.duration
    gain.gain.value=0
    source.connect(gain)
    gain.connect(musicBus)
    source.start()
    loops.set(theme,{source,gain})
  }
  // At most one loop per track. A reversed transition reuses its live source.
  for(const [name,track] of loops){
    clearTimeout(track.timer)
    const current=name===theme
    ramp(track.gain.gain,current?1:0,loops.size===1 ? .12 : .68)
    if(!current)track.timer=setTimeout(()=>stopTrack(name),740)
  }
}
function stopTrack(name){
  const track=loops.get(name)
  if(!track)return
  clearTimeout(track.timer)
  track.source.stop()
  track.source.disconnect()
  track.gain.disconnect()
  loops.delete(name)
}
function cutEffects(){
  for(const sources of voices.values())for(const source of sources)source.stop()
  voices.clear()
}
export function music(name){
  if(theme===name)return
  theme=name
  if(!name){
    for(const key of loops.keys())stopTrack(key)
    cutEffects()
  }else mix()
}
export function cue(key){
  if(!activated||hidden||document.hidden||context.state!=='running'||!volume('sound')||!buffers.has('effects'))return
  const active=voices.get(key)
  if(active?.size)return
  const group=new Set()
  voices.set(key,group)
  const now=context.currentTime
  for(const [delay,rate,length] of cues[key]){
    const source=context.createBufferSource(),env=context.createGain()
    const start=now+delay,duration=length/rate
    source.buffer=buffers.get('effects')
    source.playbackRate.value=rate
    env.gain.setValueAtTime(0,start)
    env.gain.linearRampToValueAtTime(1,start+.005)
    env.gain.setValueAtTime(1,start+duration*.74)
    env.gain.linearRampToValueAtTime(0,start+duration)
    source.connect(env)
    env.connect(effectBus)
    group.add(source)
    source.onended=()=>{group.delete(source);source.disconnect();env.disconnect()}
    source.start(start,.045,length)
  }
}
export function changeVolume(name){
  if(!context)return
  ramp((name==='music'?musicBus:effectBus).gain,volume(name),.02)
  if(name==='sound'&&!volume(name))cutEffects()
}
export function silence(){
  hidden=true
  music('')
  cutEffects()
  if(context?.state==='running')context.suspend().catch(()=>{})
}
window.addEventListener('focus',()=>{hidden=false})
document.addEventListener('visibilitychange',()=>{hidden=document.hidden})
document.addEventListener('pointerdown',()=>{if(!document.hidden)hidden=false},true)
document.addEventListener('keydown',()=>{if(!document.hidden)hidden=false},true)
