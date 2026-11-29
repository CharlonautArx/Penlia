import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const canvas = document.querySelector('canvas');
const modes = { dark: false, reduced: false, eco: false, playing: true, funded: false, sound: false };
const bridge = (type, value) => window.ReactNativeWebView?.postMessage(JSON.stringify({ type, value }));
const floorY = 0.06;
let renderer, stage, character, rig, camera, mixer, hair, stars, energy, feeding;
let active = null;
let request = 0;
let sceneTime = 0;
let lastFrame = 0;
let lastRender = 0;
let sampleStart = 0, sampleFrames = 0, measuredFps = 0;
let automaticEco = false;
let calmUntil = 5;
let blinkAt = 1.9;
let blinkEnded = 0;
let gesture = null;
let lastPoke = -5;
let pokeZone = '';
let pokeSide = '';
let yaw = -0.04;
let targetYaw = yaw;
let pointerLook = new T.Vector2();
let glow = 0;
let hairMotion = new T.Vector2();
let targetMotion = new T.Vector2();
let mood = '';
let moodStart = 0;
let pendingFeed = false;
let lighting, audio, stageGradient;
const signals = new Set();
const irisMaterials = new Set();
const expressionMeshes = [];
const hitMeshes = [];
const actions = new Map();
const zoneId = new Set(['hair', 'cheekL', 'cheekR', 'ear', 'hand', 'belly', 'feed', 'orbit', 'head']);
const localA = new T.Vector3();
const localB = new T.Vector3();
const gazeRotation = new T.Quaternion();
const gazeEuler = new T.Euler();
const ray = new T.Raycaster();
const screen = new T.Vector2();
const clockSet = [
  'Curious', 'Content', 'Wink', 'Shy', 'Drowsy', 'Sleep', 'Play',
];

const random = (() => {
  let seed = 1760101;
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
})();

const lobes = [
  [-.265,.105,.387,.345,.24,.253,2,.42],
  [.20,.102,.406,.345,.24,.253,0,.43],
  [-.02,.125,.035,.67,.30,.50,0,.43],
  [-.24,.260,.02,.60,.28,.48,2,.55],
  [-.56,.18,.12,.43,.35,.32,0,.64],
  [-.33,.42,-.13,.51,.49,.38,0,.47],
  [.36,.47,.06,.47,.46,.40,0,.49],
  [.55,.24,-.20,.43,.40,.35,1,.68],
  [.48,.57,-.16,.41,.54,.41,2,.73],
  [-.43,.67,-.02,.38,.44,.34,1,.86],
  [-.18,.95,.12,.40,.43,.34,2,.62],
  [.12,1.15,-.16,.37,.49,.33,2,.87],
  [.19,1.47,-.13,.24,.44,.24,2,.79],
  [.38,.86,.16,.38,.39,.30,0,.78],
  [-.64,.47,-.20,.30,.34,.29,2,.49],
  [.08,.39,.28,.46,.33,.26,1,.54],
  [0,.445,.03,.48,.41,.47,0,.40],
];

// Store the invariant optical density once. The shader samples it in 3D; the
// view-dependent integration, tint, glow and touch deformation remain live.
function densityField() {
  const width=38,height=48,depth=29;
  const rgba=new Uint8Array(width*height*depth*4);
  for (let z=0;z<depth;z++) {
    const pz=(z+.5)/depth*1.72-.86;
    for (let y=0;y<height;y++) {
      const py=(y+.5)/height*2.56-.32;
      for (let x=0;x<width;x++) {
        const px=(x+.5)/width*2.24-1.12;
        const at=4*((z*height+y)*width+x);
        const channels=[0,0,0];
        for(const [cx,cy,cz,rx,ry,rz,channel,weight] of lobes) {
          const v=((px-cx)/rx)**2+((py-cy)/ry)**2+((pz-cz)/rz)**2;
          if(v<1.48) channels[channel]+=weight*Math.exp(-4.2*v)*(1-T.MathUtils.smoothstep(v,.75,1.48));
        }
        for(let c=0;c<3;c++) rgba[at+c]=Math.round(Math.min(1,channels[c]/2.55)*255);
        rgba[at+3]=255;
      }
    }
  }
  const texture=new T.Data3DTexture(rgba,width,height,depth);
  texture.format=T.RGBAFormat;
  texture.minFilter=texture.magFilter=T.LinearFilter;
  texture.unpackAlignment=1;
  texture.needsUpdate=true;
  return texture;
}

function makeHair(hairBone) {
  const material = new T.ShaderMaterial({
    uniforms: {
      eye: { value: new T.Vector3() }, time: { value: 0 }, pulse: { value: 0 },
      wind: { value: new T.Vector2() }, eco: { value: false }, dark: { value: false }, field: { value: densityField() },
    },
    vertexShader: 'varying vec3 pt; void main(){pt=position+vec3(0.,.96,0.);gl_Position=projectionMatrix*modelViewMatrix*vec4(pt,1.);}',
    fragmentShader: 'varying vec3 pt; uniform vec3 eye; uniform float time,pulse; uniform vec2 wind; uniform bool eco,dark; uniform highp sampler3D field;' + [
      'vec2 interval(vec3 o,vec3 d,vec3 a,vec3 b){vec3 v=1./(d+sign(d)*.000001+vec3(.00000001));',
      'vec3 n=min((a-o)*v,(b-o)*v), f=max((a-o)*v,(b-o)*v);',
      'return vec2(max(max(n.x,n.y),n.z),min(min(f.x,f.y),f.z));}',
      'float headEntry(vec3 o,vec3 d){vec3 r=vec3(.71,.590,.505); vec3 p=(o-vec3(.032,-.534,0.))/r; vec3 v=d/r;',
      'float a=dot(v,v),b=dot(p,v),c=dot(p,p)-1.;float g=b*b-a*c;return g>0. ? (-b-sqrt(g))/a : 100.;}',
      'void main(){vec3 d=normalize(pt-eye);vec2 span=interval(eye,d,vec3(-1.12,-.32,-.86),vec3(1.12,2.24,.86));',
      'float t0=max(span.x,0.);float stop=headEntry(eye,d);float end=min(stop>0.?stop:100.,span.y);if(end<=t0)discard;',
      'float slices=eco?10.:17.;float stepSize=(end-t0)/slices;vec4 sum=vec4(0.);',
      'for (int i=0;i<17;i++){if(float(i)>=slices||sum.a>.95)break;',
      'float u=t0+(float(i)+.5)*stepSize;vec3 p=eye+d*u;',
      'float sway=max(0.,p.y)*.24; p.x-=sway*(sin(time*.85+p.y*2.7)*.092+wind.x);',
      'p.z-=sway*wind.y; p.y-=sin(time*1.2+p.x*3.)*.022;',
      'vec3 totals=texture(field, (p-vec3(-1.12,-.32,-.86))/vec3(2.24,2.56,1.72)).rgb*2.55;',
      'float mass=totals.x+totals.y+totals.z;',
      'float soft=1.+.075*sin(p.x*15.+p.y*8.+sin(p.z*11.))*sin(p.z*13.-p.y*6.);',
      'float a=1.-exp(-mass*stepSize*(dark?5.8:5.1)*soft);',
      'vec3 dye=(totals.x*vec3(1.,.52,.60)+totals.y*vec3(1.,.83,.37)+totals.z*vec3(.43,.63,1.))/max(.001,mass);',
      'float purity=max(totals.x,max(totals.y,totals.z))/max(.001,mass);',
      'vec3 light=mix(vec3(.98,.965,1.),dye,mix(.08,.74,pow(purity,1.6)));',
      'light=mix(light,vec3(1.,.98,1.),pulse*.28);',
      'sum.rgb+=(1.-sum.a)*a*light;sum.a+=(1.-sum.a)*a;',
      '}if(sum.a<.003)discard;gl_FragColor=vec4(sum.rgb/max(.001,sum.a),sum.a);',
      '}',
    ].join('\n'),
    side: T.BackSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const volume = new T.Mesh(new T.BoxGeometry(2.24, 2.56, 1.72), material);
  volume.frustumCulled = false;
  volume.renderOrder = 6;
  hairBone.add(volume);
  return volume;
}

function makeStars(hairBone) {
  const count = 118;
  const coords = [], sizes = [], phases = [];
  for (let i=0;i<count;i++) {
    const r = lobes[i % lobes.length];
    const inclination = Math.acos(2*random()-1), turn = random()*Math.PI*2;
    const radius = .72*Math.pow(random(),.38);
    coords.push(r[0]+r[3]*radius*Math.sin(inclination)*Math.cos(turn),
      r[1]+r[4]*radius*Math.cos(inclination),
      r[2]+r[5]*radius*Math.sin(inclination)*Math.sin(turn));
    phases.push(random()*Math.PI*2);
    sizes.push(4.5+Math.pow(random(),2.4)*12.9);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(coords,3));
  geometry.setAttribute('size',new T.Float32BufferAttribute(sizes,1));
  geometry.setAttribute('phase',new T.Float32BufferAttribute(phases,1));
  const material = new T.ShaderMaterial({
    uniforms:{
      time:{value:0}, pixel:{value:1}, pulse:{value:0}, wind:{value:new T.Vector2()}, dark:{value:false},
    },
    vertexShader:[
      'attribute float size,phase; uniform float time,pixel,pulse; uniform vec2 wind; varying float shade;',
      'void main(){vec3 p=position;float drift=.013*sin(time*1.6+phase); p.x+=drift+p.y*.23*wind.x;',
      'p.y+=.025*sin(time+phase)+pulse*.045*max(0.,p.y);p.z+=p.y*.18*wind.y;',
      'shade=(.48+.52*pow(.5+.5*sin(time*1.8+phase),1.6))*(.76+p.z*.36);',
      'gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);gl_PointSize=max(1.,pixel*size*(.78+pulse*.23));}',
    ].join('\n'),
    fragmentShader:[
      'varying float shade;uniform bool dark;',
      'void main(){vec2 p=abs(gl_PointCoord-.5);float g=exp(-p.x*23.)*(1.-smoothstep(.08,.43,p.y));',
      'float h=exp(-p.y*23.)*(1.-smoothstep(.08,.43,p.x));float core=exp(-dot(p,p)*22.)*.45;',
      'float a=min(1.,max(g,h)+core)*shade;gl_FragColor=vec4(.98,.98,1.,a);}',
    ].join('\n'),
    transparent:true, depthWrite:false, toneMapped:false,
  });
  const result = new T.Points(geometry,material);
  result.renderOrder = 7;
  hairBone.add(result);
  return result;
}

function placeBackdrop() {
  const color = (r,g,b) => new T.Vector3(r/255,g/255,b/255);
  const day = [color(249,243,246),color(238,245,247),color(245,240,249)];
  const night = [color(41,38,50),color(34,45,60),color(38,31,48)];
  const material = new T.ShaderMaterial({
    uniforms:{ stops:{value:day} },
    vertexShader:'varying vec2 planeUv;void main(){planeUv=uv;gl_Position=vec4(position.xy,.999,1.);}',
    fragmentShader:'varying vec2 planeUv;uniform vec3 stops[3];void main(){float t=1.-planeUv.y;gl_FragColor=vec4(t<.5?mix(stops[0],stops[1],2.*t):mix(stops[1],stops[2],2.*t-1.),1.);}',
    depthWrite:false,depthTest:false,toneMapped:false,
  });
  const background=new T.Mesh(new T.PlaneGeometry(2,2),material);
  background.frustumCulled=false;
  background.renderOrder=-10;
  stage.add(background);
  return dark=>{material.uniforms.stops.value=dark?night:day;};
}

function placeShadow() {
  const bitmap = document.createElement('canvas');
  bitmap.width = bitmap.height = 128;
  const ctx=bitmap.getContext('2d');
  const blur=ctx.createRadialGradient(64,64,2,64,64,63);
  blur.addColorStop(0,'rgba(71, 58, 102, .31)');
  blur.addColorStop(.26,'rgba(101, 80, 127, .24)');
  blur.addColorStop(.59,'rgba(150, 97, 151, .10)');
  blur.addColorStop(1,'rgba(168, 115, 145, 0)');
  ctx.fillStyle=blur;
  ctx.fillRect(0,0,128,128);
  const mat = new T.MeshBasicMaterial({ map:new T.CanvasTexture(bitmap), transparent:true, depthWrite:false, toneMapped:false });
  const plane=new T.Mesh(new T.PlaneGeometry(2.5,2.07), mat);
  plane.rotation.x=-Math.PI/2+.13;
  plane.position.set(0,floorY,.05);
  stage.add(plane);
}

function makeEnergy() {
  const group=new T.Group();
  group.position.set(1.10,.38,.91);
  const material=new T.ShaderMaterial({
    vertexShader:'varying vec3 nor; varying vec3 p; void main(){p=position;nor=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:[
      'varying vec3 nor,p;uniform float time;',
      'void main(){float f=pow(1.-abs(nor.z),2.);float band=.5+.5*sin(p.x*24.+p.y*16.+time);',
      'vec3 dye=mix(vec3(1.,.44,.59),vec3(.42,.75,1.),band);float line=pow(max(0.,dot(normalize(nor),normalize(vec3(-.6,.55,1.)))),14.);',
      'dye=mix(dye,vec3(1.,.94,.74),smoothstep(.011,.10,p.y)*.61);',
      'gl_FragColor=vec4(mix(dye,vec3(1.),f*.5+line*.56),.61+f*.25+line*.12);}',
    ].join('\n'),
    uniforms:{time:{value:0}},
    transparent:true,depthWrite:false,toneMapped:false,
  });
  const orb=new T.Mesh(new T.SphereGeometry(.138,40,20),material);
  group.add(orb);
  const sparks=new T.Group();
  const starMaterial=new T.MeshBasicMaterial({color:0xffffff,toneMapped:false});
  for (let i=0;i<5;i++) {
    const spark=new T.Mesh(new T.OctahedronGeometry(.008+i*.001),starMaterial);
    spark.position.set(.08*Math.cos(i*2.32),.10*Math.sin(i*2.32),.12-(i%3)*.026);
    spark.scale.set(.77,2.2,.6);
    sparks.add(spark);
  }
  group.add(sparks);
  group.userData.orb = orb;
  group.userData.sparks = sparks;
  stage.add(group);
  return group;
}

function receive(data) {
  if (!data || typeof data !== 'object') return;
  if (data.type === 'config') {
    for (const key of Object.keys(modes)) {
      if (typeof data[key] === 'boolean') modes[key] = data[key];
    }
    if (renderer) {
      lighting();
      resize();
      updateLoop();
    }
  } else if (data.type === 'feed-accepted') {
    pendingFeed=false;
    if (character) react('Feed');
  } else if (data.type === 'feed-refused') {
    pendingFeed=false;
  } else if (data.type === 'pose' && actions.has(data.name)) {
    react(data.name);
  }
}

window.Penlili = { receive };

function react(name) {
  if (mood === 'Feed' && sceneTime-moodStart < 2.55 && name!=='Feed') return;
  const next = actions.get(name);
  if (!next) return;
  if (active && active !== next) active.fadeOut(.18);
  if (active === next) next.stop();
  mood = name;
  moodStart = sceneTime;
  calmUntil = sceneTime + (name==='Sleep' ? 12 : 6+random()*6);
  active = next;
  if (!modes.reduced) {
    next.reset().setEffectiveWeight(1).setEffectiveTimeScale(1);
    next.fadeIn(.16).play();
  } else {
    next.stop();
  }
  if (['Feed','Tickle','HighFive'].includes(name)) chime(name);
  if (name==='Feed') feeding = { start:sceneTime, origin:energy.position.clone() };
  bridge('reaction',name);
}

function chime(name) {
  if (!modes.sound || !audio || audio.state !== 'running') return;
  const tones = name==='Feed' ? [578,720,864] : [540,692];
  for (let i=0;i<tones.length;i++) {
    const osc=audio.createOscillator(), gain=audio.createGain(), start=audio.currentTime+i*.059;
    osc.type='sine';
    osc.frequency.value=tones[i];
    gain.gain.setValueAtTime(.0001,start);
    gain.gain.exponentialRampToValueAtTime(.038,start+.024);
    gain.gain.exponentialRampToValueAtTime(.0001,start+.14);
    osc.connect(gain).connect(audio.destination);
    osc.start(start);
    osc.stop(start+.15);
  }
}

function clamp(value, min, max) {
  return Math.min(max,Math.max(min,value));
}

function setFace(mesh, blur, dt) {
  const dict=mesh.morphTargetDictionary;
  const name=mesh.name;
  const age=sceneTime-moodStart;
  const expr=mood && age < (mood==='Sleep'?5:3.2);
  const wave=expr ? Math.sin(Math.PI*clamp(age/.25,0,.5)) * (1-clamp((age-1.7)/1.5,0,1)) : 0;
  const squash = age<1.2 && expr ? wave : 0;
  const sleepy = mood==='Sleep' && expr ? .96 : mood==='Drowsy' && expr ? .57 : 0;
  const wink = mood==='Wink' && /L$/.test(name) && age<.89 && expr ? .98*wave : 0;
  const chew = mood==='Feed' && age>.88 && age<2.37;
  const open = (mood==='Tickle' || mood==='Surprise' || mood==='Drowsy') && expr ? squash*.83
    : chew ? .33+.40*Math.abs(Math.sin(age*17)) : mood==='Wink' && age<.82 && expr ? .54 : 0;
  const happiness = ['Welcome','Joy','Content','Tickle','HighFive','Feed','Play','Wink'].includes(mood) ? wave : 0;
  const poked = clamp(1-(sceneTime-lastPoke)/.47,0,1);
  const targets = {
    Blink:Math.max(blur,wink,sleepy)*(modes.reduced?.80:1), Squint:happiness*.39,
    Wide:mood==='Curious'||mood==='Surprise'?wave*.8:0,
    Smile:happiness, Pout:mood==='Pout'?wave:0, Closed:1-open,
    PuffL:mood==='Pout'?wave*.83:0, PuffR:mood==='Pout'?wave:0,
    PokeL:pokeSide==='cheekL'?Math.sin(poked*Math.PI*.8)*.90:0,
    PokeR:pokeSide==='cheekR'?Math.sin(poked*Math.PI*.8):0,
    GazeX:modes.reduced?0:clamp(pointerLook.x+Math.sin(sceneTime*.91)*.22,-1,1),
    GazeY:modes.reduced?0:clamp(-pointerLook.y+Math.sin(sceneTime*.84+1)*.17,-1,1),
  };
  for (const [key,index] of Object.entries(dict)) {
    const target = targets[key] ?? 0;
    const current = mesh.morphTargetInfluences[index];
    mesh.morphTargetInfluences[index] = T.MathUtils.lerp(current,target,1-Math.exp(-dt*21));
  }
}

function animate(dt) {
  sceneTime+=dt;
  if (sceneTime >= calmUntil && !gesture && !modes.reduced) react(clockSet[Math.floor(random()*clockSet.length)]);
  if (sceneTime >= blinkAt) {
    blinkEnded=sceneTime+.17;
    blinkAt=sceneTime+2+random()*4.2;
  }
  const blink=modes.reduced?0:Math.max(0,1-Math.abs((blinkEnded-sceneTime)/.085-1));
  rig.head.quaternion.copy(rig.restHead);
  mixer.update(modes.reduced?0:dt);
  rig.restHead.copy(rig.head.quaternion);
  for (const mesh of expressionMeshes) setFace(mesh,blink,dt);
  const age = sceneTime-moodStart;
  const breath=modes.reduced?0:Math.sin(sceneTime*1.78)*.008;
  const dance=(mood==='Play' && !modes.reduced && age<1.64) ? Math.PI*2*T.MathUtils.smoothstep(age,.16,1.51) : 0;
  yaw=T.MathUtils.lerp(yaw,targetYaw,1-Math.exp(-dt*13));
  character.rotation.y=yaw+dance;
  character.scale.set(1+breath*.38,1+breath,1+breath*.48);
  pointerLook.multiplyScalar(Math.exp(-dt*(gesture?1.8:3.4)));
  if (!modes.reduced) {
    gazeEuler.set(pointerLook.y*.076,pointerLook.x*.18,0);
    rig.head.quaternion.multiply(gazeRotation.setFromEuler(gazeEuler));
  }
  targetMotion.multiplyScalar(Math.exp(-dt*(gesture?1.4:5.2)));
  hairMotion.lerp(targetMotion,1-Math.exp(-dt*10));
  const intensity=(['Surprise','Feed','Joy','Content'].includes(mood)&&age<2.35) ? Math.sin(Math.PI*clamp(age/2.45,0,1)) : 0;
  glow=T.MathUtils.lerp(glow,intensity,1-Math.exp(-dt*7));
  hair.parent.worldToLocal(hair.material.uniforms.eye.value.copy(camera.position));
  hair.material.uniforms.time.value=modes.reduced?0:sceneTime;
  hair.material.uniforms.wind.value.copy(hairMotion).multiplyScalar(modes.reduced?.17:1);
  hair.material.uniforms.pulse.value=glow;
  stars.material.uniforms.time.value=modes.reduced?0:sceneTime;
  stars.material.uniforms.wind.value.copy(hair.material.uniforms.wind.value);
  stars.material.uniforms.pulse.value=glow;
  for (const mat of signals) mat.opacity=T.MathUtils.smoothstep(Math.cos(yaw+dance),-.32,.28);
  for (const mat of irisMaterials) {
    mat.emissiveIntensity=.24+glow*.42;
    if (mat.map && !modes.reduced) mat.map.rotation=Math.sin(sceneTime*.72)*.045+glow*.13;
  }
  if (feeding) {
    const phase=sceneTime-feeding.start;
    const t=T.MathUtils.smoothstep(phase,.11,.91);
    energy.position.lerpVectors(feeding.origin,new T.Vector3(.02,1.83,.62),t);
    energy.position.y+=Math.sin(t*Math.PI)*.31;
    energy.scale.setScalar(Math.max(.01,1-T.MathUtils.smoothstep(phase,.90,1.20)));
    energy.visible=phase<1.20;
    if (phase>=2.61) {
      feeding=null;
      energy.position.set(1.10,.38,.91);
      energy.scale.setScalar(1);
    }
  } else if (gesture?.zone!=='feed') {
    energy.visible=modes.funded;
    energy.position.y=.38+(modes.reduced?0:Math.sin(sceneTime*2.15)*.04);
    energy.userData.orb.material.uniforms.time.value=sceneTime;
    energy.userData.sparks.rotation.z=modes.reduced?0:sceneTime*.36;
  }
}

function resize() {
  const w=canvas.clientWidth||360,h=canvas.clientHeight||400;
  const eco = modes.eco || automaticEco;
  const pixel=Math.min(devicePixelRatio || 1,eco?.90:1.45,Math.sqrt((eco?93000:252000)/(w*h)));
  renderer.setPixelRatio(pixel);
  renderer.setSize(w,h,false);
  const extent=Math.max(2.48,1.24*h/w);
  camera.left=-extent*w/h;
  camera.right=extent*w/h;
  camera.top=extent;
  camera.bottom=-extent;
  camera.updateProjectionMatrix();
  hair.material.uniforms.eco.value=eco;
  stars.material.uniforms.pixel.value=clamp(pixel*(h/402),.74,1.65);
  stars.geometry.setDrawRange(0,eco?66:118);
}

function frame(now) {
  request=0;
  if (!modes.playing || document.hidden || !renderer) return;
  request=requestAnimationFrame(frame);
  const interval=modes.eco||automaticEco||modes.reduced ? 1000/30-2 : 12;
  if (now-lastRender<interval) return;
  const dt=lastFrame?Math.min(.08,(now-lastFrame)/1000):.017;
  lastFrame=now;
  lastRender=now;
  animate(dt);
  renderer.render(stage,camera);
  if (!sampleStart) sampleStart=now;
  sampleFrames++;
  if (now-sampleStart>=4200) {
    measuredFps=Math.round(1000*sampleFrames/(now-sampleStart));
    sampleStart=now;
    sampleFrames=0;
    if (!modes.eco && !automaticEco && measuredFps<24) {
      automaticEco=true;
      resize();
    }
    console.info('PENLILI_RENDER fps='+measuredFps+' eco='+(automaticEco||modes.eco)+' calls='+renderer.info.render.calls);
  }
}

function updateLoop() {
  if (request) cancelAnimationFrame(request);
  request=0;
  lastFrame=0;
  sampleStart=0;
  sampleFrames=0;
  if (!document.hidden && modes.playing && renderer) request=requestAnimationFrame(frame);
  else if (audio?.state==='running') void audio.suspend().catch(()=>{});
}

function setRay(event) {
  const r=canvas.getBoundingClientRect();
  screen.set((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2);
  ray.setFromCamera(screen,camera);
}

function region(event) {
  setRay(event);
  if (energy.visible && !feeding && ray.intersectObject(energy.userData.orb).length) return 'feed';
  const hit=ray.intersectObjects(hitMeshes,false)[0];
  if (hit) {
    if (hit.object.userData.zone==='head') {
      const p=character.worldToLocal(localA.copy(hit.point));
      return p.y<2.09 && p.y>1.66 && p.z>.30 && Math.abs(p.x)>.28
        ? (p.x<0?'cheekL':'cheekR') : 'head';
    }
    return hit.object.userData.zone;
  }
  const local=hair.parent;
  const start=local.worldToLocal(localA.copy(ray.ray.origin));
  const direction=local.worldToLocal(localB.copy(ray.ray.origin).add(ray.ray.direction)).sub(start).normalize();
  for (const r of lobes) {
    const a=new T.Vector3((start.x-r[0])/r[3],(start.y-r[1])/r[4],(start.z-r[2])/r[5]);
    const d=new T.Vector3(direction.x/r[3],direction.y/r[4],direction.z/r[5]);
    const u=-a.dot(d)/d.lengthSq();
    if (u>0 && a.addScaledVector(d,u).lengthSq()<.72) return 'hair';
  }
  return 'orbit';
}

function feedIntent() {
  if (pendingFeed || !modes.funded || feeding) return;
  pendingFeed=true;
  if (window.ReactNativeWebView) bridge('feed');
  else receive({type:'feed-accepted'});
}

function touch(event) {
  if (!character || (gesture && event.pointerId!==gesture.id)) return;
  setRay(event);
  pointerLook.set(clamp(screen.x,-1,1),clamp(-screen.y,-1,1));
}

canvas.addEventListener('pointerdown',event=>{
  if (!character || gesture) return;
  if (modes.sound && !audio && window.AudioContext) audio = new AudioContext();
  if (modes.sound && audio?.state==='suspended') void audio.resume().catch(()=>{});
  const zone=region(event);
  gesture={id:event.pointerId, zone, x:event.clientX,y:event.clientY,at:sceneTime,orbit:targetYaw,sustained:false};
  canvas.setPointerCapture(event.pointerId);
  touch(event);
  if (zone==='hair'||zone==='head') react(mood==='Curious'?'Content':'Curious');
  if (zone==='feed') react('Curious');
});
canvas.addEventListener('pointermove',event=>{
  touch(event);
  if (!gesture || event.pointerId!==gesture.id) return;
  const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
  if (gesture.zone==='orbit') {
    targetYaw=gesture.orbit+dx*.015;
  } else if (gesture.zone==='hair'||gesture.zone==='head') {
    targetMotion.set(clamp(dx*.021,-1.7,1.7),clamp(dy*.016,-1,1));
    if (sceneTime-gesture.at>.52&&!gesture.sustained) {
      gesture.sustained=true;
      react('Content');
    }
  } else if (gesture.zone==='feed'&&!feeding) {
    const plane=new T.Plane(new T.Vector3(0,0,1),-.72);
    const p=ray.ray.intersectPlane(plane,localA);
    if (p) energy.position.set(clamp(p.x,-1.25,1.25),clamp(p.y,.25,3.3),.72);
  }
});
function release(event, canceled) {
  if (!gesture || gesture.id!==event.pointerId) return;
  const {zone,x,y,at,sustained}=gesture;
  const travel=Math.hypot(event.clientX-x,event.clientY-y);
  gesture=null;
  if (canceled) {
    if(zone==='feed') energy.position.set(1.10,.38,.91);
    return;
  }
  if (!zoneId.has(zone) || zone==='orbit') return;
  if (zone==='feed') {
    if(travel<15 || energy.position.y>.9 && Math.abs(energy.position.x)<.9) feedIntent();
    else energy.position.set(1.10,.38,.91);
  } else if(zone==='head'||zone==='hair') {
    if(!sustained) react(sceneTime-at>.50||travel>7?'Content':random()<.35?'Shy':'Joy');
  } else if (zone.startsWith('cheek')) {
    react(sceneTime-lastPoke<1.55&&pokeZone===zone?'Pout':random()<.5?'Wink':'Surprise');
    lastPoke=sceneTime;
    pokeZone=zone;
    pokeSide=zone;
    bridge('haptic');
  } else if(zone==='ear') react('Surprise');
  else if(zone==='hand') { react(random()<.55?'HighFive':'Welcome'); bridge('haptic'); }
  else if(zone==='belly') react(random()<.62?'Tickle':'Joy');
}
canvas.addEventListener('pointerup',event=>release(event,false));
canvas.addEventListener('pointercancel',event=>release(event,true));
canvas.addEventListener('lostpointercapture',event=>release(event,true));
document.addEventListener('visibilitychange',updateLoop);
window.addEventListener('pagehide',()=>{
  modes.playing=false;
  updateLoop();
  if (!renderer) return;
  stage.traverse(object=>{
    object.geometry?.dispose();
    for (const mat of (Array.isArray(object.material)?object.material:[object.material])) {
      if (!mat) continue;
      for (const value of Object.values(mat)) if(value?.isTexture) value.dispose();
      mat.dispose();
    }
    if (object.isSkinnedMesh) object.skeleton.dispose();
  });
  mixer?.stopAllAction();
  void audio?.close().catch(()=>{});
  hair?.material.uniforms.field.value.dispose();
  renderer.dispose();
});
canvas.addEventListener('webglcontextlost', event=>{
  event.preventDefault();
  modes.playing=false;
  updateLoop();
  bridge('error','context');
});

async function boot() {
  try {
    renderer=new T.WebGLRenderer({canvas,alpha:false,antialias:true,powerPreference:'low-power'});
    renderer.setClearColor(0xf9f3f6,1);
    renderer.toneMapping=T.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.39;
    stage=new T.Scene();
    camera=new T.OrthographicCamera(-1.92,1.92,2.2,-2.2,.1,32);
    camera.position.set(0,2.47,8);
    camera.lookAt(0,2.19,0);
    camera.updateMatrixWorld(true);
    const sky=new T.HemisphereLight(0xfff7f3,0xe3d9ee,1.60);
    const main=new T.DirectionalLight(0xffeadc,2.2);
    main.position.set(-3,6,4);
    const fill=new T.DirectionalLight(0xdce8ff,1.08);
    fill.position.set(4,3,-1);
    const rim=new T.DirectionalLight(0xfff6ee,1.28);
    rim.position.set(-1,4,-4);
    const bounce=new T.DirectionalLight(0xffe0cc,.52);
    bounce.position.set(0,.25,6);
    stage.add(sky,main,fill,rim,bounce);
    stageGradient=placeBackdrop();
    lighting=()=>{
      renderer.toneMappingExposure=modes.dark?1.06:1.18;
      stageGradient(modes.dark);
      hair.material.uniforms.dark.value=modes.dark;
      stars.material.uniforms.dark.value=modes.dark;
      document.documentElement.dataset.scheme=modes.dark?'dark':'light';
    };
    placeShadow();
    const base64=document.getElementById('asset').textContent.trim();
    document.getElementById('asset').remove();
    const bytes=Uint8Array.from(atob(base64),character=>character.charCodeAt(0));
    const asset=await new GLTFLoader().parseAsync(bytes.buffer,'');
    character=new T.Group();
    stage.add(character);
    const look=new T.Group();
    character.add(look);
    look.add(asset.scene);
    const head=asset.scene.getObjectByName('Head');
    const anchor=asset.scene.getObjectByName('Hair');
    if(!head||!anchor||asset.animations.length<14) throw new Error('rig');
    rig={head,restHead:head.quaternion.clone()};
    const originalMeshes=[];
    asset.scene.traverse(mesh=>{
      if(mesh.isMesh) originalMeshes.push(mesh);
    });
    const signalMaterials=new Map();
    for(const mesh of originalMeshes){
      if(!mesh.parent) continue;
      if(mesh.morphTargetDictionary) expressionMeshes.push(mesh);
      const name=mesh.name+' '+(mesh.parent.name??'');
      if (/HairSignal/.test(name)) {
        const source=mesh.material;
        const separate=signalMaterials.get(source) ?? source.clone();
        signalMaterials.set(source,separate);
        mesh.material=separate;
        mesh.renderOrder=8;
        separate.transparent=true;
        signals.add(separate);
        continue;
      }
      if (/Iris[RL]/.test(name)) {
        irisMaterials.add(mesh.material);
        mesh.material.map?.center.set(.5,.5);
      }
      mesh.frustumCulled=false;
      if (/Mobile.Ears|Ear[RL]|Fold[RL]/.test(name)) mesh.userData.zone='ear';
      else if (/Dumpling_hand|Sleeve/.test(name)) mesh.userData.zone='hand';
      else if (/Head|Nose|Brow|Expression|Eye|Iris|Painted/.test(name)) mesh.userData.zone='head';
      else mesh.userData.zone='belly';
      hitMeshes.push(mesh);
    }
    hair=makeHair(anchor);
    stars=makeStars(anchor);
    energy=makeEnergy();
    mixer=new T.AnimationMixer(asset.scene);
    for(const clip of asset.animations){
      const action=mixer.clipAction(clip);
      action.setLoop(T.LoopOnce,1);
      actions.set(clip.name,action);
    }
    window.addEventListener('resize',resize);
    resize();
    lighting();
    animate(.017);
    renderer.render(stage,camera);
    bridge('ready',{clips:actions.size});
    document.documentElement.dataset.loaded='true';
    window.Penlili.inspect=()=>({triangles:renderer.info.render.triangles,calls:renderer.info.render.calls,frame:renderer.info.render.frame,fps:measuredFps,automaticEco,mode:{...modes},animations:[...actions.keys()],mood});
    if (!window.ReactNativeWebView && new URLSearchParams(location.search).has('proof')) {
      // A desktop check can frame a specific actual render without altering the app page.
      window.Penlili.review=(angle,pose)=>{
        yaw=targetYaw=angle;
        if (pose) react(pose);
        return window.Penlili.inspect();
      };
      receive({type:'config',funded:true});
    } else if(!modes.reduced) react('Welcome');
    updateLoop();
  } catch {
    renderer?.dispose();
    renderer=null;
    document.documentElement.dataset.loaded='error';
    bridge('error','initialization');
  }
}

void boot();
