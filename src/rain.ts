import * as T from 'three'
import { surface } from './water'
import type { makeScene } from './scene'

const drop = `
attribute vec4 eventData;
attribute vec2 variation;
uniform float now;
varying vec3 hue;
varying vec2 vUv;
vec3 rainbow(float t) {
  vec3 rgb=clamp(abs(fract(t+vec3(0.,.667,.333))*6.-3.)-1.,0.,1.);
  return .035+.94*rgb*rgb*(3.-2.*rgb);
}
`

// Deposit light in world space. The water shader handles all reflections.
const lightVertex = `
${drop}
uniform float span, spread;
varying float age;
void main(){
  age=now-eventData.w;
  if(age<0.||age>=1.92){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  vUv=uv;
  hue=rainbow(variation.x);
  vec2 p=eventData.xz+(uv-.5)*(1.25*spread+1.95*age);
  gl_Position=vec4(p*2./span,0.,1.);
}`

const lightFragment = `
uniform float exposure;
varying vec3 hue;
varying vec2 vUv;
varying float age;
void main(){
  vec2 q=2.*vUv-1.;
  float light=exp(-3.7*age-2.5*dot(q,q))*(1.-smoothstep(.72,1.,length(q)));
  gl_FragColor=vec4(hue*hue*light*exposure*.63,1.);
}`

const vertex = `
${surface}
${drop}
attribute float part;
uniform float spread;
varying float opacity, piece;
void main(){
  float elapsed=now-eventData.w;
  piece=part;
  vUv=uv;
  float seed=variation.y;
  float speed=sqrt(2.*18.*eventData.y);
  float radius=(.83+.4*seed)*spread;
  float base=variation.x;
  vec3 p=vec3(eventData.x,.004,eventData.z);
  vec2 quad=uv-.5;
  opacity=1.;
  hue=rainbow(base);
  if(elapsed<0.&&part==0.){
    float y=-speed*elapsed-9.*elapsed*elapsed;
    float extent=(.20+.24*seed)*(.52+.48*sqrt(max(0.,1.-y/eventData.y)));
    p+=vec3(quad.x*.066,y+extent*uv.y,0.);
    opacity=smoothstep(0.,.18,eventData.y-y)*(.63+.36*seed);
  }else if(elapsed>=0.&&part==1.&&elapsed<.43){
    float t=elapsed/.43;
    float angle=uv.x*6.283185;
    float peaks=pow(.5+.5*sin(angle*8.+12.*seed),3.);
    float h=sin(pow(t,.72)*3.14159);
    float r=(.033+.19*sqrt(t)+.044*uv.y*h)*radius;
    p+=vec3(cos(angle)*r,uv.y*(.089+.158*peaks)*h*radius,sin(angle)*r);
    opacity=(1.-t)*.95;
  }else if(elapsed>=0.&&part>=2.&&elapsed<.74){
    float rand=fract(seed*29.63+part*.37673);
    float a=part*2.4+seed*25.;
    float t=elapsed;
    float h=(1.42+rand*2.6)*t-6.4*t*t;
    float r=.036+t*(.61+fract(rand*19.)*1.18);
    p+=vec3(cos(a)*r,h,sin(a)*r)*radius;
    float size=(.064+.056*rand)*radius;
    p+=vec3(quad.x,.8*quad.y,-.6*quad.y)*size;
    opacity=smoothstep(.0,.07,h)*smoothstep(0.,.064,t);
    hue=rainbow(base+.089*cos(a));
  }else{
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  vec2 anchor=(part==1.)?p.xz:eventData.xz;
  p.y+=wind(anchor).x+heightAt(anchor);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`

const fragment = `
uniform float brightness, exposure;

varying vec3 hue;
varying float opacity, piece;
varying vec2 vUv;
float gaussian(float a) { return exp(-a*a); }
void main(){
  vec2 q=vUv*2.-1.;
  float d=length(q);
  vec3 c;
  if(piece==0.){
    float l=gaussian(q.x*4.5)+.21*gaussian(q.x*1.6);
    c=vec3(.54,.78,1.)*l*pow(1.-vUv.y,1.21);
  }else if(piece==1.){
    c=hue*(.086+.44*pow(vUv.y,3.))+.42*gaussian((1.-vUv.y)*9.);
  }else{
    c=hue*(.76*gaussian(d*1.95)+.21*gaussian(d*4.5))+.8*gaussian(d*5.5);
  }
  gl_FragColor=vec4(c*opacity*(piece==1.?exposure:1.)*(piece==0.?1.:brightness),1.);
}`

// Each instance lives from release to the end of its last ripple. All the
// elements of an impact share one clock, including the audio callback.
export function makeRain(water:ReturnType<typeof makeScene>['uniforms'],defines:Record<string,number>) {
  const capacity = 224
  const geometry = new T.InstancedBufferGeometry()
  const parts: number[] = [], uv: number[] = [], indices: number[] = []
  for (let part=0;part<10;part++) {
    const segments=part===1 ? 48 : 1
    for (let i=0;i<=segments;i++) {
      const k=parts.length
      parts.push(part,part)
      uv.push(i/segments,0,i/segments,1)
      if (i) indices.push(k-2,k-1,k,k,k-1,k+1)
    }
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(parts.length*3),3))
  geometry.setAttribute('part',new T.Float32BufferAttribute(parts,1))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setIndex(indices)
  const events = new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage)
  const variation = new T.InstancedBufferAttribute(new Float32Array(capacity*2),2).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('eventData', events)
  geometry.setAttribute('variation', variation)
  geometry.instanceCount=0
  const uniforms = {
    state:water.state, span:water.span, waves:water.waves,
    waveTime:water.waveTime, spacing:water.spacing, brightness:water.brightness,
    exposure:{value:1}, now:{value:0}, spread:{value:1}
  }
  const mesh = new T.Mesh(geometry,new T.ShaderMaterial({
    vertexShader:vertex, fragmentShader:fragment, uniforms, defines,
    transparent:true, blending:T.AdditiveBlending, depthWrite:false, depthTest:true,
    side:T.DoubleSide, forceSinglePass:true
  }))
  mesh.frustumCulled=false
  mesh.renderOrder=1
  const lightMap=new T.WebGLRenderTarget(512,512,{depthBuffer:false})
  water.splashLight.value=lightMap.texture
  const patches=new T.InstancedBufferGeometry()
  const quad=new T.PlaneGeometry()
  patches.setIndex(quad.index)
  patches.setAttribute('position',quad.getAttribute('position'))
  patches.setAttribute('uv',quad.getAttribute('uv'))
  patches.setAttribute('eventData',events)
  patches.setAttribute('variation',variation)
  const lights=new T.Mesh(patches,new T.ShaderMaterial({
    vertexShader:lightVertex, fragmentShader:lightFragment, uniforms,
    transparent:true, blending:T.AdditiveBlending, depthWrite:false, depthTest:false
  }))
  lights.frustumCulled=false
  const camera=new T.Camera()
  function illuminate(renderer:T.WebGLRenderer) {
    if(!mesh.visible && !lights.visible)return
    lights.visible=mesh.visible
    patches.instanceCount=geometry.instanceCount
    renderer.setRenderTarget(lightMap)
    renderer.render(lights,camera)
    renderer.setRenderTarget(null)
  }
  let tail=0, last=-10, previous=0
  function release(origin:T.Vector3, time:number) {
    const x=(Math.random()-.5)*1.76
    const z=(Math.random()-.5)*1.07
    const y=origin.y-.13
    const landing=time+Math.sqrt(y/9)
    events.setXYZW(tail,origin.x+x,y,origin.z+z,landing)
    variation.setXY(tail,.426+.467*x+.036*Math.sin(time*.97)+.052*(Math.random()-.5),Math.random())
    events.needsUpdate=variation.needsUpdate=true
    tail=(tail+1)%capacity
    geometry.instanceCount=Math.min(geometry.instanceCount+1,capacity)
    last=Math.max(last,landing)
  }
  function update(time:number, onImpact:(x:number,z:number,height:number,hue:number,age:number)=>void) {
    uniforms.now.value=time
    // Lowering the cloud can make a newer drop land before an older one.
    if (previous<last) {
      for(let i=0;i<geometry.instanceCount;i++){
        const landing=events.getW(i)
        if(landing>previous && landing<=time){
          onImpact(events.getX(i),events.getZ(i),events.getY(i),variation.getX(i),time-landing)
        }
      }
    }
    previous=time
    mesh.visible=time<last+1.92
  }
  return {mesh,release,update,illuminate,uniforms}
}
