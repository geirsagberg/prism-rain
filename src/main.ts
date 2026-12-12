import { WebGLRenderer, Vector3, MathUtils } from 'three'
import { makeScene } from './scene'
import { makeRain } from './rain'
import { RainSound, soundTypes } from './sound'
import { defaultResolution } from './water'

const canvas=document.querySelector('canvas')!
const renderer=new WebGLRenderer({canvas,alpha:false,antialias:false,powerPreference:'high-performance'})
const world=makeScene(renderer)
const rain=makeRain(world.uniforms,world.water.defines)
world.scene.add(rain.mesh)
const panel=document.querySelector('section')!
const waterPanel=document.querySelector<HTMLDetailsElement>('#water')!
const rainPanel=document.querySelector<HTMLDetailsElement>('#rain')!
const resolution=document.querySelector<HTMLSelectElement>('#resolution')!
for(const size of [256,512,1024])resolution.add(new Option(`${size} × ${size}`,String(size)))
const toggle=document.querySelector<HTMLButtonElement>('#toggle')!
const sound=document.querySelector<HTMLButtonElement>('#sound')!
const timbre=document.querySelector<HTMLSelectElement>('#timbre')!
for(const name of soundTypes)timbre.add(new Option(name))
const hint=document.querySelector('footer')!
let audio:RainSound|undefined
let audible=true
const waterDefaults={waves:25,speed:100,spacing:100,damping:46,moon:88}
const defaults={...waterDefaults,height:3.1,rate:29,randomness:65,spread:100,brightness:81,volume:46}
const settings={...defaults}
type Key=keyof typeof settings
const sliders=new Map<Key,HTMLInputElement>()
function set(key:Key,n:number) {
  const slider=sliders.get(key)!
  slider.value=String(n)
  settings[key]=slider.valueAsNumber
  const value=key==='height'?settings[key].toFixed(1):slider.value
  const unit=key==='rate'?' / s':key==='height'?' m':'%'
  slider.style.setProperty('--position', (100*(settings[key]-Number(slider.min))/(Number(slider.max)-Number(slider.min)))+'%')
  slider.labels![0].querySelector('output')!.value=value+unit
  if(key==='volume') audio?.volume(audible?settings.volume/100:0)
}
function control(key:Key,title:string,min:number,max:number,step=1) {
  const label=document.createElement('label')
  label.htmlFor=key
  label.append(title,document.createElement('output'))
  const slider=document.createElement('input')
  Object.assign(slider,{type:'range',id:key,min,max,step})
  const group=key in waterDefaults?waterPanel:rainPanel
  group.append(label,slider)
  sliders.set(key,slider)
  set(key,settings[key])
  slider.oninput=()=>{
    set(key,slider.valueAsNumber)
    if(key==='volume'&&audible)unlock()
  }
}
control('waves','Wave height',0,140)
control('speed','Wave speed',0,200)
control('spacing','Wave spacing',55,220)
control('damping','Ripple damping',20,180)
control('moon','Moonlight',0,150)
control('volume','Volume',0,100)
control('height','Altitude',.9,6.5,.1)
control('rate','Rainfall',3,70)
control('randomness','Timing randomness',0,100)
control('spread','Splash size',40,175)
control('brightness','Rainbow glow',0,160)

function setResolution(value:string) {
  resolution.value=value
  if(!resolution.value)resolution.value=String(defaultResolution)
  world.water.setResolution(Number(resolution.value))
}
const waterKey='prism.water'
function restoreWater() {
  setResolution(String(defaultResolution))
  try {
    const saved=JSON.parse(localStorage.getItem(waterKey)??'null')
    if(!saved)return
    for(const key of sliders.keys()){
      if(key in waterDefaults&&Number.isFinite(saved[key]))set(key,saved[key])
    }
    setResolution(saved.resolution)
  } catch {
    // Embedded players can block local storage.
  }
}
restoreWater()
waterPanel.onchange=()=>{
  setResolution(resolution.value)
  const {waves,speed,spacing,damping,moon}=settings
  try {
    localStorage.setItem(waterKey,JSON.stringify({waves,speed,spacing,damping,moon,resolution:resolution.value}))
  } catch {
    // Keep live controls usable without persistence.
  }
}
function showPanel(visible:boolean){
  panel.hidden=!visible
  toggle.setAttribute('aria-expanded',String(visible))
}
toggle.onclick=()=>showPanel(panel.hidden)
document.querySelector<HTMLButtonElement>('#reset')!.onclick=()=>{
  timbre.selectedIndex=0
  for(const key of sliders.keys())set(key,defaults[key])
  setResolution(String(defaultResolution))
  try { localStorage.removeItem(waterKey) } catch {}
}
function unlock() {
  if(!audible||!settings.volume||!window.AudioContext)return
  if(!audio)audio=new RainSound()
  audio.active(true)
  audio.volume(settings.volume/100)
}
sound.onclick=()=>{
  audible=!audible
  sound.setAttribute('aria-pressed',String(audible))
  sound.title=audible?'Mute sound':'Enable sound'
  if(audible)unlock()
  else audio?.volume(0)
}

const clamp=MathUtils.clamp
const cursor={x:0,y:0}
const target=new Vector3()
const origin=world.cloud.position
function aim() {
  const {top,right}=world.camera
  // The pointer chooses the impact area. Lift along the world Y axis.
  const x=clamp(cursor.x*right,-right+.58,right-.58)
  const bottom=-top+.45
  const upper=top-.57-settings.height*.8
  const y=MathUtils.lerp(bottom,upper,.5+cursor.y*.5)
  target.set(x,settings.height,-y/.6)
}
function resize() {
  const w=canvas.clientWidth, h=canvas.clientHeight
  world.resize(w/h)
  renderer.setPixelRatio(Math.min(devicePixelRatio,2,Math.sqrt(2900000/(w*h))))
  renderer.setSize(w,h,false)
  aim()
}
resize()
origin.copy(target)
window.addEventListener('resize',resize)
let pointer:number|null=null
let held=false
let untilDrop=0
function dropInterval() {
  // Both fixed and exponential gaps average one drop interval.
  const randomGap=-Math.log(Math.max(Number.EPSILON,Math.random()))
  return MathUtils.lerp(1,randomGap,settings.randomness/100)
}
function move(e:PointerEvent) {
  if(!e.isPrimary)return
  cursor.x=2*e.clientX/canvas.clientWidth-1
  cursor.y=1-2*e.clientY/canvas.clientHeight
}
canvas.onpointermove=move
function start() {
  unlock()
  hint.style.opacity='0'
  rain.release(origin,time)
  lastDrop=time
  untilDrop=dropInterval()
}
canvas.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary)return
  move(e)
  canvas.setPointerCapture(e.pointerId)
  pointer=e.pointerId
  start()
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
  if(pointer===e.pointerId)pointer=null
}
let wheel=0
canvas.addEventListener('wheel',e=>{
  e.preventDefault()
  wheel-=e.deltaY*(e.deltaMode===WheelEvent.DOM_DELTA_PIXEL?.04:1)
  const steps=Math.trunc(wheel)
  if(steps) {
    set('rate',settings.rate+steps)
    wheel-=steps
  }
},{passive:false})
window.addEventListener('keydown',e=>{
  if(e.key==='Escape') {showPanel(false);canvas.focus();return}
  if(e.altKey||e.ctrlKey||e.metaKey)return
  if(e.target!==canvas&&e.target!==document.body)return
  switch(e.key){
    case 's': case 'S':
      if(!e.repeat)timbre.selectedIndex=(timbre.selectedIndex+1)%soundTypes.length
      break
    case 'ArrowUp': cursor.y+=.045;break
    case 'ArrowDown': cursor.y-=.045;break
    case 'ArrowRight': cursor.x+=.045;break
    case 'ArrowLeft': cursor.x-=.045;break
    case '+': case '=': set('height',settings.height+.2);break
    case '-': set('height',settings.height-.2);break
    case ' ': if(!e.repeat){held=true;start()}break
    default:return
  }
  e.preventDefault()
  cursor.x=clamp(cursor.x,-1,1)
  cursor.y=clamp(cursor.y,-1,1)
})
window.addEventListener('keyup',e=>{if(e.key===' ')held=false})
function release() {pointer=null;held=false}
window.addEventListener('blur',release)
document.addEventListener('visibilitychange',()=>{
  release()
  audio?.active(!document.hidden&&audible)
})

const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let time=0, previous=0, lastDrop=-10
function impact(x:number,z:number,height:number,hue:number,age:number) {
  world.water.strike(x,z,height,settings.spread/100)
  if(audible&&settings.volume)audio?.hit(soundTypes[timbre.selectedIndex],clamp(x/world.camera.right,-1,1),hue,height,settings.rate,age)
}
function frame(ms:number) {
  requestAnimationFrame(frame)
  if(document.hidden)return
  aim()
  const busy=pointer!==null||held||time-lastDrop<5.5||target.distanceToSquared(origin)>.00001
  const elapsed=ms-previous
  if(elapsed<(reduced.matches&&!busy?65:15))return
  previous=ms
  const dt=Math.min(elapsed*.001,.08)
  time+=dt
  origin.lerp(target,1-Math.exp(-dt*13))
  if(pointer!==null||held) {
    untilDrop-=settings.rate*dt
    while(untilDrop<=0){
      rain.release(origin,time+untilDrop/settings.rate)
      untilDrop+=dropInterval()
      lastDrop=time
    }
  }
  rain.update(time,impact)
  rain.uniforms.spread.value=settings.spread/100
  rain.uniforms.exposure.value=Math.min(1,22/settings.rate)*Math.min(1,100/settings.spread)
  rain.uniforms.brightness.value=settings.brightness/100
  rain.illuminate(renderer)
  world.water.advance(dt,settings.damping/100)
  const motion=dt*(reduced.matches?.25:1)
  world.uniforms.time.value+=motion
  world.uniforms.waveTime.value+=motion*settings.speed/settings.spacing
  world.uniforms.spacing.value=settings.spacing/100
  world.uniforms.waves.value=settings.waves/100
  world.uniforms.moon.value=settings.moon/100
  world.updateCloud(motion,target,pointer!==null||held?.48+.52*settings.rate/70:0)
  renderer.render(world.scene,world.camera)
}
requestAnimationFrame(frame)
