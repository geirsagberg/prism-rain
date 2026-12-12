import * as T from 'three'

export const defaultResolution = 512
const step = 1 / 60
const maxHits = 16

// Two alternating textures store height and velocity per cell. Half floats
// preserve small waves. WebGL without float render targets uses two bytes each.
const storage = `
vec2 readState(vec4 s) {
#ifdef PACKED
  return (s.rb*255.0 + s.ga - 128.0) / vec2(896.,2048.);
#else
  return s.rg;
#endif
}
vec4 writeState(vec2 v) {
#ifdef PACKED
  vec2 n=clamp(v*vec2(896.,2048.)+128.,0.,255.);
  return vec4(floor(n.x)/255.,fract(n.x),floor(n.y)/255.,fract(n.y));
#else
  return vec4(v,0.,1.);
#endif
}`

const evolve = `
uniform sampler2D state;
uniform vec4 hits[${maxHits}];
uniform int count;
uniform bool resample;
uniform float span, drag, settle;
uniform vec2 axis;
varying vec2 coord;
${storage}

vec2 neighbor(vec2 offset) {
  return readState(texture2D(state,coord+offset/vec2(textureSize(state,0))));
}
// Average the height difference on a circle. Rotating the eight samples
// through four orientations avoids imprinting the grid on a spreading ring.
float ring(float radius, float center) {
  vec2 a=axis*(radius*float(textureSize(state,0).x)/span);
  vec2 b=vec2(-a.y,a.x);
  vec2 c=(a+b)*.70710678;
  vec2 d=(a-b)*.70710678;
  return .125*(neighbor(a).x+neighbor(-a).x+neighbor(b).x+neighbor(-b).x
              +neighbor(c).x+neighbor(-c).x+neighbor(d).x+neighbor(-d).x)-center;
}

void main() {
  vec2 center=neighbor(vec2(0));
  if(resample){
    gl_FragColor=writeState(center);
    return;
  }
  vec2 axial=neighbor(vec2(1,0))+neighbor(vec2(-1,0))
            +neighbor(vec2(0,1))+neighbor(vec2(0,-1));
  vec2 diagonal=neighbor(vec2(1,1))+neighbor(vec2(-1,1))
               +neighbor(vec2(1,-1))+neighbor(vec2(-1,-1));
  vec2 laplacian=(4.*axial+diagonal-20.*center)/6.;
  // Approximate the gravity-wave dispersion relation w² = g k tanh(k depth)
  // at 0.22 m depth. Longer waves outrun the fine rings behind them.
  float cells=float(textureSize(state,0).x)/span;
  float acceleration=.161*cells*cells*laplacian.x
    +77.8*ring(.13,center.x)+23.64*ring(.245,center.x)
    +8.93*ring(.39,center.x)+11.84*ring(.54,center.x);
  // Scale the viscosity by the inverse squared cell size.
  float velocity=center.y+acceleration*${step*step}+.00001373*cells*cells*laplacian.y;
  vec2 p=(coord-.5)*span;
  for(int i=0;i<count;i++){
    vec2 d=(p-hits[i].xy)/hits[i].z;
    float r2=dot(d,d);
    // Push down at the impact and lift an equal volume around the rim.
    velocity-=hits[i].w*(1.-r2)*exp(-r2);
  }
  vec2 edge=abs(coord-.5);
  float sponge=smoothstep(.424,.5,max(edge.x,edge.y));
  velocity*=drag*(1.-.38*sponge);
  gl_FragColor=writeState(settle*vec2((center.x+velocity)*(1.-.12*sponge),velocity));
}`

export function makeSurface(renderer:T.WebGLRenderer) {
  const packed=!renderer.extensions.has('EXT_color_buffer_float') &&
               !renderer.extensions.has('EXT_color_buffer_half_float')
  const defines: Record<string,number> = packed?{PACKED:1}:{}
  const buffer=()=>new T.WebGLRenderTarget(defaultResolution,defaultResolution,{
    type:packed?T.UnsignedByteType:T.HalfFloatType,
    format:packed?T.RGBAFormat:T.RGFormat,
    depthBuffer:false, stencilBuffer:false
  })
  let current=buffer(), next=buffer()
  const state={value:current.texture}
  const span={value:20}
  const hits=Array.from({length:maxHits},()=>new T.Vector4())
  const count={value:0}
  const axis={value:new T.Vector2()}
  const drag={value:0}
  const settle={value:1}
  const resample={value:false}
  const pass=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{state,span,axis,drag,settle,count,resample,hits:{value:hits}},
    defines, depthTest:false, depthWrite:false,
    vertexShader:`varying vec2 coord;
    void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:evolve
  }))
  pass.frustumCulled=false
  const camera=new T.Camera()
  let phase=0
  let accumulator=0
  let remaining=0
  function clear() {
    const saved=renderer.getClearColor(new T.Color())
    const alpha=renderer.getClearAlpha()
    renderer.setRenderTarget(current)
    // Packed zero is (128 + 0, 127 + 1). Opaque alpha preserves RGB on clear.
    renderer.setClearColor(packed?new T.Color(128/255,0,127/255):0,1)
    renderer.clear()
    renderer.setRenderTarget(null)
    renderer.setClearColor(saved,alpha)
    remaining=0
    count.value=0
    phase=0
    accumulator=step/2
  }
  clear()
  function resize(width:number, depth:number) {
    const size=Math.max(20,Math.ceil(Math.max(width,depth)*1.17))
    if(size!==span.value)clear()
    span.value=size
  }
  function renderState() {
    renderer.setRenderTarget(next)
    renderer.render(pass,camera)
    const old=current
    current=next
    next=old
    state.value=current.texture
  }
  function setResolution(size:number) {
    if(size===current.width)return
    // Transfer height and velocity before releasing the old grid.
    next.setSize(size,size)
    resample.value=true
    renderState()
    resample.value=false
    renderer.setRenderTarget(null)
    next.setSize(size,size)
  }
  function strike(x:number,z:number,height:number,scale:number) {
    if(count.value===maxHits)return
    const width=Math.max(2.15*span.value/current.width,.132*Math.sqrt(scale))
    const momentum=.0075*Math.sqrt(height/3)*Math.sqrt(scale)
    hits[count.value++].set(x,z,width,momentum)
  }
  function advance(dt:number, damping:number) {
    if(count.value)remaining=18
    if(remaining<=0)return
    remaining-=dt
    accumulator+=dt
    drag.value=Math.exp(-damping*step)
    // Gently dissipate residual motion before putting the simulation to sleep.
    settle.value=Math.exp(-Math.max(0,4-remaining)*step)
    while(accumulator>=step) {
      const angle=phase*Math.PI/16
      axis.value.set(Math.cos(angle),Math.sin(angle))
      phase=(phase+1)%4
      renderState()
      count.value=0
      accumulator-=step
    }
    renderer.setRenderTarget(null)
    if(remaining<=0)clear()
  }
  return {defines,state,span,resize,setResolution,strike,advance}
}

// Analytic gravity waves give both the height and its spatial derivatives.
// Different headings and deep-water phase speeds keep the surface moving
// even far from the rain.
export const surface = `
uniform sampler2D state;
uniform float span, waves, waveTime, spacing;
${storage}
float heightAt(vec2 p) {
  return readState(texture2D(state,p/span+.5)).x;
}
vec3 swell(vec2 p,vec2 k,float amplitude,float phase) {
  float a=dot(k,p)-waveTime*.34*sqrt(9.81*length(k))+phase;
  return amplitude*vec3(sin(a),k*cos(a)/spacing);
}
vec3 wind(vec2 p) {
  p/=spacing;
  return waves*(
      swell(p,vec2( .9, 1.7),.026, .1)
    + swell(p,vec2(-1.8,2.5),.015, 2.3)
    + swell(p,vec2( .36,4.8),.009, 4.1)
    + swell(p,vec2( 3.4,-3.9),.0055,1.8)
    + swell(p,vec2(-2.1,7.7),.0046,5.1)
    + swell(p,vec2( 2.8,10.7),.0031,2.7)
    + swell(p,vec2(-5.1,13.2),.0018,1.3)
    + swell(p,vec2( 1.4,17.6),.0012,4.5)
    + swell(p,vec2( 8.5,19.4),.00085,3.8)
    + swell(p,vec2(-6.4,24.5),.00071,.8));
}
vec2 rippleSlope(vec2 p) {
  float dx=span/float(textureSize(state,0).x);
  vec2 e=vec2(dx,0.);
  return vec2(heightAt(p+e.xy)-heightAt(p-e.xy),
              heightAt(p+e.yx)-heightAt(p-e.yx))/(2.*dx);
}`

export const waterVertex = `
${surface}
varying vec3 point;
varying vec2 slope;
void main() {
  point=(modelMatrix*vec4(position,1.)).xyz;
  vec3 wave=wind(point.xz);
  point.y=wave.x+heightAt(point.xz);
  slope=wave.yz;
  gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`

export const waterFragment = `
${surface}
uniform sampler2D field, splashLight, cloudImage;
uniform vec3 cloud;
uniform vec2 viewport;
uniform float moon, brightness;
varying vec3 point;
varying vec2 slope;
float sq(float x){return x*x;}
vec2 detail(vec2 x){return texture2D(field,x/256.).rg-.5;}

void main(){
  vec2 p=point.xz;
  vec2 uv=vec2(.5)+vec2(p.x,.8*point.y-.6*p.y)/viewport;
  vec2 rain=rippleSlope(p);
  vec2 q=(p-.31*rain)*vec2(1.,2.15)/spacing;
  float t=waveTime*.29;
  q+=detail(q*.72+vec2(t,-t*.5))*.31;
  vec2 fine=.084*detail(q*3.8+vec2(.4,-1.8)*t)
           +.053*detail(q*8.6+vec2(-1.3,2.9)*t)
           +.04*detail(q*18.7+vec2(3.2,4.3)*t)
           +.021*detail(q*36.5+vec2(-3.2,-6.)*t);
  vec2 gradient=slope+rain+waves*fine*vec2(.84,1.35)/spacing;
  vec3 n=normalize(vec3(-gradient.x,1.,-gradient.y));
  // Near-orthographic framing, with a finite viewing distance for the sky.
  vec3 view=normalize(vec3((.5-uv.x)*.73,.6+(.5-uv.y)*.39,.8+(.5-uv.y)*-.29));
  vec3 ray=reflect(-view,n);
  float fresnel=.0204+.9796*pow(1.-clamp(dot(view,n),0.,1.),5.);
  // Sample the moon, its halo and the horizon in the same reflected direction.
  // The centre of the reflection is reachable at the default cloud height.
  vec3 light=normalize(vec3(-.10,.54,-.84));
  vec3 across=normalize(cross(light,vec3(0.,1.,0.)));
  vec2 angle=vec2(dot(ray,across),dot(ray,cross(across,light)));
  float d2=dot(ray-light,ray-light);
  float footprint=dot(dFdx(ray),dFdx(ray))+dot(dFdy(ray),dFdy(ray));
  float width=.00038+min(.003,.16*footprint);
  float disk=exp(-d2/width)*.00038/width;
  float haze=exp(-sq(angle.x/.242)-sq(angle.y/.39));
  float shaft=exp(-sq(angle.x/.092)-sq(angle.y/.30));
  float horizon=exp(-sq(ray.y/.38));
  vec3 sky=vec3(.013,.063,.17)+vec3(.23,.61,1.23)*horizon;
  vec3 deep=vec3(.00075,.0025,.0075)*(.57+.64*uv.y);
  vec3 silver=vec3(.235,.536,1.);
  vec3 hdr=deep+fresnel*sky*(.22+.78*moon);
  vec3 lunar=silver*(.63*haze+.97*shaft+3.2*exp(-d2/.009)+6.*exp(-d2/.002));
  lunar+=vec3(.72,.90,1.)*disk*108.;
  hdr+=moon*fresnel*lunar;
  // Project the cloud and the low lights from each splash onto this same facet.
  vec2 reflectedXZ=ray.xz/max(.18,ray.y);
  vec2 toCloud=p-cloud.xz+reflectedXZ*(cloud.y-point.y);
  vec3 vapor=texture2D(cloudImage,.5+toCloud*vec2(1./4.32,.6/2.16)).rgb;
  hdr+=vapor*vapor*fresnel*1.96;
  vec3 local=texture2D(splashLight,p/span+.5).rgb;
  vec3 reflected=texture2D(splashLight,(p+.25*reflectedXZ)/span+.5).rgb;
  float crest=length(rain);
  float focus=smoothstep(.003,.086,crest);
  hdr+=brightness*brightness*(local*(.022+.96*focus)+reflected*fresnel*4.5);
  hdr+=silver*moon*(.16*crest+.11*abs(gradient.y))*(.29+.71*haze);
  hdr*=1.-.95*dot(uv-.5,uv-.5);
  vec3 color=1.-exp(-hdr*vec3(.79,.91,1.));
  gl_FragColor=vec4(pow(color,vec3(.5)),1.);
}`
