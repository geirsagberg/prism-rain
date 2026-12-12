import * as T from 'three'
import { makeSurface, waterVertex, waterFragment } from './water'

// RG holds the water gradient. BA packs two adjacent cloud noise slices.
function waveTexture() {
  const size = 256
  const data = new Uint8Array(size * size * 4)
  const field = Float32Array.from({ length: size * size }, () => Math.random() - .5)
  const sample = (x: number, z: number) => field[(x & 255) + ((z & 255) << 8)]
  for (let i = 0; i < field.length; i++) {
    const x = i % size
    const z = i >> 8
    const j = 4 * i
    data[j] = 128 + 126 * (sample(x + 1, z) - sample(x - 1, z))
    data[j+1] = 128 + 126 * (sample(x, z + 1) - sample(x, z - 1))
    data[j+2] = 255 * Math.random()
  }
  for (let i = 0; i < field.length; i++) {
    const x = (i + 37) & 255
    const z = ((i >> 8) + 17) & 255
    data[4*i+3] = data[4*(x+z*size)+2]
  }
  const texture = new T.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipMapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

const vapor = `
uniform sampler2D field;
uniform float time, shower;
uniform vec2 drift;
varying vec2 vUv;

float noise(vec3 p) {
  vec3 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  vec2 uv=i.xy+vec2(37.,17.)*i.z+f.xy+.5;
  vec2 pair=texture2D(field,uv/256.,-10.).ba;
  return mix(pair.x,pair.y,f.z)-.5;
}

float puff(vec3 p,vec3 center,vec3 radius) {
  vec3 q=(p-center)/radius;
  return 1.-length(q);
}

float density(vec3 p) {
  float t=time;
  // Shear the outer vapour in the breeze while the rain-bearing core stays put.
  p.xy+=drift*(.16+.54*abs(p.x)+.55*max(0.,p.y));
  p.y-=.045*sin(t*1.42+p.x*3.4)+.028*sin(2.7*p.z-t*.91);
  p.x-=.15*p.y+.11*sin(t*.91+p.z*3.)*p.y;
  float body=puff(p,vec3(.03*sin(t),-.097,0.),vec3(1.06+.07*sin(t*.86),.30+.045*shower,.45));
  for(int j=0;j<4;j++){
    float f=float(j);
    float a=t*(.91+.12*f)+f*2.31;
    float lift=.5+.5*sin(a+.57*sin(.72*t+f));
    float x=(f-1.5)*.445+.135*cos(a*.83+f);
    float y=.015+.21*lift-.088*abs(x);
    float lobe=puff(p,vec3(x,y,.13*sin(1.21*a)),vec3(.42+.102*lift,.246+.165*lift,.36+.08*cos(a)));
    body=max(body,lobe);
  }
  // Fine eddies move upwards through the slower billows and thin into streamers.
  vec3 q=p*vec3(2.6,3.1,2.7)-t*vec3(.52,.33,-.23);
  float curl=noise(q*.65+vec3(3.,t*.24,0.));
  q.xy+=curl*vec2(.92,-.78);
  float mist=noise(q)+.51*noise(q*2.19+vec3(0.,-.31*t,t*.16))
            +.26*noise(q*4.92-t*.19)+.13*noise(q*10.8);
  float wisp=puff(p,vec3(.83+.28*sin(t*.83),.05+.11*cos(t*1.23),.12),vec3(.79,.17,.22));
  float volume=body+.81*mist+.18*curl;
  float fringe=max(body,wisp-.29)+mist*1.19;
  return smoothstep(-.26,.59,volume)+.15*smoothstep(-.43,.44,fringe);
}

void main() {
  vec2 uv=(vUv-.5)*vec2(4.32,2.16);
  float edge=1.-smoothstep(.81,1.,max(abs(uv.x*.463),abs(uv.y*.926)));
  vec3 color=vec3(0.);
  float alpha=0.;
  for(int i=0;i<17;i++){
    vec3 p=vec3(uv,.68-float(i)*.085);
    float a=density(p);
    if(a<.003)continue;
    float lit=clamp(a-density(p+vec3(-.105,.155,.085)),-.32,.75);
    float shade=clamp(.39+.5*uv.y-.13*uv.x+.25*p.z+.58*lit-.18*shower,0.,1.);
    vec3 light=mix(vec3(.19,.285,.47),vec3(.98,1.,1.),shade);
    float weight=(1.-alpha)*a*(.31+.095*shower);
    color+=weight*light;
    alpha+=weight;
    if(alpha>.987)break;
  }
  float halo=.18*exp(-dot(uv*vec2(1.,2.),uv*vec2(1.,2.))*1.58);
  color+=vec3(.59,.79,1.)*halo*(1.-alpha);
  alpha+=halo*(1.-alpha);
  gl_FragColor=vec4(color,alpha)*edge;
}
`

export function makeScene(renderer:T.WebGLRenderer) {
  const water=makeSurface(renderer)
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1,1,1,-1,.1,100)
  camera.position.set(0,18,24)
  camera.lookAt(0,0,0)
  // Render the volume once for both the sky and the water reflection.
  const mist=new T.WebGLRenderTarget(384,192,{depthBuffer:false})
  const uniforms = {
    cloudImage:{value:mist.texture},
    state:water.state, span:water.span, viewport:{value:new T.Vector2()},
    time: { value: 0 }, field: { value: waveTexture() },
    splashLight:{value:null as T.Texture|null}, brightness:{value:1},
    moon: { value: 1 }, waves: { value: 1 },
    waveTime:{value:0}, spacing:{value:1},
    cloud: { value: new T.Vector3() }
  }
  const sea = new T.Mesh(new T.PlaneGeometry(1,1,320,320),new T.ShaderMaterial({
    uniforms, defines:water.defines, vertexShader:waterVertex, fragmentShader:waterFragment
  }))
  sea.rotation.x = -Math.PI/2
  const drift=new T.Vector2()
  const shower={value:0}
  const volume=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{field:uniforms.field,time:uniforms.time,shower,drift:{value:drift}},
    vertexShader:`varying vec2 vUv;
    void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:vapor, depthTest:false, depthWrite:false
  }))
  volume.frustumCulled=false
  const offset=new T.Vector3()
  function updateCloud(dt:number,target:T.Vector3,rain:number) {
    offset.subVectors(target,cloud.position)
    const response=1-Math.exp(-dt*5)
    drift.x+=(.34*Math.tanh(offset.x)-drift.x)*response
    drift.y+=(.18*Math.tanh(offset.y*.8-offset.z*.6)-drift.y)*response
    shower.value+=(rain-shower.value)*(1-Math.exp(-dt*2.1))
    renderer.setRenderTarget(mist)
    renderer.render(volume,camera)
    renderer.setRenderTarget(null)
  }
  const cloud = new T.Mesh(new T.PlaneGeometry(4.32,2.16),new T.ShaderMaterial({
    uniforms:{cloudImage:uniforms.cloudImage}, transparent:true, depthWrite:false,
    premultipliedAlpha:true,
    vertexShader:`varying vec2 vUv;
    void main(){
      vUv=uv;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader:`varying vec2 vUv;
    uniform sampler2D cloudImage;
    void main(){gl_FragColor=texture2D(cloudImage,vUv);}`
  }))
  uniforms.cloud.value = cloud.position
  cloud.quaternion.copy(camera.quaternion)
  cloud.renderOrder = 3
  scene.add(sea,cloud)
  function resize(aspect: number) {
    const h = Math.max(10, 7/aspect)
    const w = h*aspect
    camera.left = -w/2
    camera.right = w/2
    camera.top = h/2
    camera.bottom = -h/2
    camera.updateProjectionMatrix()
    uniforms.viewport.value.set(w,h)
    sea.scale.set(w,(h+.6)/.6,1)
    water.resize(w,h/.6)
  }
  return { water, scene, camera, cloud, uniforms, resize, updateCloud }
}
