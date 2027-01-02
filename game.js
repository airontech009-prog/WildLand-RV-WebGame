
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'wildland/DRACOLoader';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Reflector } from 'wildland/Reflector';
import { EffectComposer } from 'wildland/EffectComposer';
import { RenderPass } from 'wildland/RenderPass';
import { ShaderPass } from 'wildland/ShaderPass';
import { UnrealBloomPass } from 'wildland/UnrealBloomPass';
import { OutputPass } from 'wildland/OutputPass';

// Deterministic world generation. The same coordinates produce the same terrain on every client.
const $=id=>document.getElementById(id), clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const mix=(a,b,t)=>a+(b-a)*t, smooth=(a,b,x)=>{let t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z), TAU=Math.PI*2;
const worldRenderOrigin={value:new THREE.Vector3()};
function hash(x,z,s=0){let n=Math.imul(x|0,374761393)^Math.imul(z|0,668265263)^Math.imul(s+19,1274126177);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296}
function noise(x,z){let i=Math.floor(x),j=Math.floor(z),a=x-i,b=z-j;a=a*a*(3-2*a);b=b*b*(3-2*b);return mix(mix(hash(i,j),hash(i+1,j),a),mix(hash(i,j+1),hash(i+1,j+1),a),b)}
function fbm(x,z){return noise(x,z)*.55+noise(x*2.03+31,z*2.03-9)*.27+noise(x*4.11-4,z*4.11+26)*.13+noise(x*8.2,z*8.2)*.05}
function rng(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}}
// Fixed world coordinates define all terrain and roads. Nothing follows the camera.
const LAKE_SPACING=1800,roadNetwork=window.WildlandRoads;
const wrapDistance=(v,p)=>v-Math.floor(v/p+.5)*p;
const roadDistance=(x,z)=>roadNetwork.distance(x,z);
const overlookPoint=roadNetwork.nearest(0,-2200);
function massif(x,z,cx,cz,wx,wz,h){
 return h*Math.exp(-(((x-cx)/wx)**2+((z-cz)/wz)**2));
}
function alpinePeak(x,z,cx,cz,wx,wz,h){
 const r=Math.hypot((x-cx)/wx,(z-cz)/wz);
 return h*Math.exp(-1.5*r);
}
function rawLand(x,z){
 const broad=.75*noise(x/2800+13,z/2800-7)+.25*noise(x/5600-3,z/5600+4);
 const ridge=1-Math.abs(2*(.78*noise(x/2200-4,z/2200+9)+.22*noise(x/4400+2,z/4400-7))-1);
 const folded=noise(x/1100+17,z/1100-12);
 return 125*(broad-.5)+100*(ridge**3-.45)+22*(folded-.5)
  +massif(x,z,240,-2350,1800,2200,145)
  +massif(x,z,-900,-2700,1100,1600,90)
  +massif(x,z,1350,-2850,1150,1750,105)
  +massif(x,z,400,3000,1800,2100,125)
  +massif(x,z,300,-3850,2800,2000,210)
  +alpinePeak(x,z,-950,-2950,1050,1500,610)
  +alpinePeak(x,z,1550,-3350,1050,1450,680)
  +alpinePeak(x,z,-500,-4700,1200,1500,480)
  +alpinePeak(x,z,1700,3100,1350,1700,510)
  +alpinePeak(x,z,-2100,2300,1400,1650,570)
  +alpinePeak(x,z,-1950,-3350,750,1000,180)
  +alpinePeak(x,z,2250,-4200,830,1150,215)
  +alpinePeak(x,z,-1150,-4100,720,1050,150);
}
const landDatum=rawLand(9,3);
// Seeded, compact mountain clusters continue beyond the initial alpine range.
function remoteRanges(x,z){
 const spacing=7000,ix=Math.round(x/spacing),iz=Math.round(z/spacing);
 let h=0;
 for(let i=ix-1;i<=ix+1;i++)for(let j=iz-1;j<=iz+1;j++){
  const cx=i*spacing+(hash(i,j,301)-.5)*2100;
  const cz=j*spacing+(hash(i,j,302)-.5)*2100;
  const wx=1350+hash(i,j,303)*850,wz=1650+hash(i,j,304)*950;
  const q=Math.hypot((x-cx)/wx,(z-cz)/wz);
  if(q<2.3)h+=(380+hash(i,j,305)*440)*Math.exp(-1.45*q)*(1-smooth(1.6,2.3,q));
 }
 return h;
}
function baseLand(x,z,d=roadDistance(x,z)){
 const fade=smooth(4000,6500,Math.hypot(x,z));
 const ranges=fade?remoteRanges(x,z)*fade*(.40+.60*smooth(20,100,d)):0;
 return rawLand(x,z)-landDatum+ranges;
}
function lakeCell(i,j){
 const x=400+i*LAKE_SPACING+(hash(i,j,82)-.5)*340;
 const z=-450+j*LAKE_SPACING+(hash(i,j,83)-.5)*340;
 const r=65+hash(i,j,84)*68;
 // Keep the road network clear of the basin and shoreline.
 if(hash(i,j,85)<.38||roadDistance(x,z)<r*1.4+28||Math.hypot(x-9,z-3)<r*1.5+40)
  return {x,z,r:0,level:0};
 return {x,z,r,level:baseLand(x,z)-8};
}
function lakeInfo(x,z){
 return lakeCell(Math.round((x-400)/LAKE_SPACING),Math.round((z+450)/LAKE_SPACING));
}
function height(x,z){
 const d=roadDistance(x,z);
 const ridge=1-Math.abs(2*fbm(x/330+7,z/330-3)-1);
 const detail=16*(ridge**2-.4)+5*(fbm(x/65,z/65)-.5);
 let h=baseLand(x,z,d)+detail*smooth(6,38,d);
 // Eroded spurs and exposed crags stay attached to the same terrain surface.
 if(d>20){
  const ribs=1-Math.abs(2*fbm(x/225+12,z/225-5)-1);
  const sharp=1-Math.abs(2*fbm(x/87-5,z/87+21)-1);
  const crags=65*(ribs**3-.42)+24*(sharp**3-.42)+11*(fbm(x/75+19,z/75-2)-.5);
  const alpine=smooth(130,440,h);
  h+=crags*smooth(20,100,d)*smooth(-35,100,h)*(1+alpine*1.6);
 }
 const clearing=1-smooth(22,85,Math.hypot(x-9,z-3));
 h=mix(h,0,clearing);
 const l=lakeInfo(x,z);
 if(l.r){const ld=Math.hypot(x-l.x,z-l.z)/l.r;
  if(ld<1.32)h=mix(h,l.level-3,1-smooth(.72,1.32,ld));
 }
 return h;
}
function surface(x,z){
 const d=roadDistance(x,z);if(d<3.2)return 'asphalt';if(d<6.1)return 'gravel';
 const l=lakeInfo(x,z);if(l.r&&Math.hypot(x-l.x,z-l.z)<l.r*1.08)return 'mud';
 return noise(x*.035+7,z*.035)>.63?'mud':'dirt';
}

const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(63,innerWidth/innerHeight,.07,8500);
let renderer;
try{renderer=new THREE.WebGLRenderer({canvas:$('world'),antialias:false,powerPreference:'high-performance'});}
catch(e){$('error').style.display='grid';throw e}
renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;
scene.fog=new THREE.FogExp2(0xc6ceca,.00032);
const hemi=new THREE.HemisphereLight(0xd2e4f3,0x706a52,1.12);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xffe1a5,2.8);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
Object.assign(sun.shadow.camera,{left:-35,right:35,top:35,bottom:-35,near:1,far:300});sun.shadow.camera.updateProjectionMatrix();sun.shadow.bias=-.0004;sun.shadow.normalBias=.03;scene.add(sun,sun.target);
const fogDayColor=new THREE.Color(0xc6ceca),fogNightColor=new THREE.Color(0x26364a);
const skyUniforms={uSun:{value:V(-.45,.33,-.84).normalize()},uTime:{value:0},uNight:{value:0},uCloud:{value:1},uLightning:{value:0},uSeasonTint:{value:new THREE.Color(0xffffff)},uHdri:{value:null},uHdriMix:{value:0},uNightHdri:{value:null},uNightReady:{value:0}};
const sky=new THREE.Mesh(new THREE.SphereGeometry(880,48,24),new THREE.ShaderMaterial({
 uniforms:skyUniforms,side:THREE.BackSide,depthWrite:false,
 vertexShader:`varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
 fragmentShader:`varying vec3 dir;uniform vec3 uSun;uniform float uTime;uniform float uNight;uniform float uCloud,uLightning,uHdriMix,uNightReady;uniform sampler2D uHdri,uNightHdri;uniform vec3 uSeasonTint;
 float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
 float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n(p);p=p*2.03+vec2(7.1,13.7);a*=.5;}return s;}
 void main(){vec3 d=normalize(dir);float y=max(d.y,0.);float sd=max(dot(d,uSun),0.);
 vec3 horizon=mix(vec3(.59,.68,.72),vec3(.045,.065,.12),uNight);
 vec3 zenith=mix(vec3(.095,.26,.43),vec3(.009,.018,.05),uNight);
 vec3 c=mix(horizon,zenith,pow(clamp(y*1.65,0.,1.),.65));
 if(uHdriMix>0.){vec2 uv=vec2(atan(d.z,d.x)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);
 vec3 hdr=texture2D(uHdri,uv).rgb; c=mix(c,mix(hdr,hdr*vec3(.12,.16,.30),uNight),uHdriMix);}
 if(uNightReady>.5&&uNight>.001){
  vec2 nuv=vec2(atan(d.z,d.x)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);
  c=mix(c,texture2D(uNightHdri,nuv).rgb,uNight*.88);
  vec2 cell=nuv*vec2(1800.,900.),id=floor(cell),f=fract(cell)-.5;
  float star=step(.996,h(id))* (1.-smoothstep(.04,.30,length(f)));
  c+=vec3(.74,.85,1.)*star*uNight*5.*smoothstep(.025,.15,d.y);
  float moon=dot(d,normalize(vec3(-.55,.40,-.73)));
  c+=vec3(.63,.76,1.)*uNight*(smoothstep(.99972,.99984,moon)*5.+pow(max(moon,0.),160.)*.20);
 }
 c+=vec3(1.,.55,.19)*pow(sd,18.)*.43*(1.-uNight);
 c+=vec3(1.,.76,.40)*smoothstep(.9993,.99975,sd)*2.*(1.-uNight);
 if(d.y>.015){vec2 p=d.xz/(d.y+.14)*2.7+vec2(uTime*.001,0.);float density=fb(p*1.35);float cloud=smoothstep(.46,.69,density)*smoothstep(.018,.13,d.y);
 float edge=smoothstep(.51,.69,density);vec3 cloudCol=mix(vec3(.54,.62,.65),vec3(.98,.87,.68),edge);
 c=mix(c,mix(cloudCol,vec3(.13,.17,.24),uNight),cloud*.76*uCloud);}
 if(uNight>.1){vec2 p=d.xz/(d.y+.18)*170.;float star=step(.997,h(floor(p)))*smoothstep(.04,.35,d.y);c+=star*uNight*.8;}
 c=mix(c,c*uSeasonTint,.08);c+=vec3(.78,.88,1.)*uLightning;
 gl_FragColor=vec4(c,1.);#include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`.replace(';#include',';\n#include')
}));sky.frustumCulled=false;sky.renderOrder=-1000;sky.material.depthTest=false;scene.add(sky);

// Tileable hand-generated surface maps supply fine material detail without image assets.
function textureCanvas(size,draw,repeat=1){let c=document.createElement('canvas');c.width=c.height=size;draw(c.getContext('2d'),size);let t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(repeat,repeat);t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.needsUpdate=true;return t}
// Tileable, linear-data normal and roughness maps. Colour maps remain sRGB.
function makePBRData(kind,seed,n=512) {
 let h=new Float32Array(n*n);
 function periodic(x,y,f,s) {
  let X=x*f,Y=y*f,i=Math.floor(X),j=Math.floor(Y),a=X-i,b=Y-j;
  a=a*a*(3-2*a);b=b*b*(3-2*b);
  let H=(u,v)=>hash((u+f)%f,(v+f)%f,s);
  return mix(mix(H(i,j),H(i+1,j),a),mix(H(i,j+1),H(i+1,j+1),a),b);
 }
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  let u=x/n,v=y/n,a=periodic(u,v,8,seed),b=periodic(u,v,32,seed+1),c=periodic(u,v,128,seed+2),d=hash(x,y,seed);
  h[y*n+x]=kind==='granite'?a*.15+b*.24+c*.37+d*.24:a*.34+b*.28+c*.25+d*.13;
 }
 function dataMap(fill) {
  let c=document.createElement('canvas');c.width=c.height=n;let ctx=c.getContext('2d'),im=ctx.createImageData(n,n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)fill(im.data,(y*n+x)*4,x,y);
  ctx.putImageData(im,0,0);let tex=new THREE.CanvasTexture(c);
  tex.colorSpace=THREE.NoColorSpace;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());tex.generateMipmaps=true;tex.minFilter=THREE.LinearMipmapLinearFilter;tex.magFilter=THREE.LinearFilter;tex.needsUpdate=true;return tex;
 }
 let at=(x,y)=>h[((y+n)%n)*n+(x+n)%n];
 let normal=dataMap((d,k,x,y)=>{
  let dx=(at(x-1,y)-at(x+1,y))*3.5,dy=(at(x,y-1)-at(x,y+1))*3.5;
  let l=Math.hypot(dx,dy,1);d[k]=(dx/l*.5+.5)*255;d[k+1]=(dy/l*.5+.5)*255;d[k+2]=(1/l*.5+.5)*255;d[k+3]=255;
 });
 let rough=dataMap((d,k,x,y)=>{
  let v=kind==='track'?125+at(x,y)*100:180+at(x,y)*70;
  d[k]=d[k+1]=d[k+2]=v;d[k+3]=255;
 });
 let ao=dataMap((d,k,x,y)=>{
  let avg=(at(x-1,y-1)+at(x,y-1)+at(x+1,y-1)+at(x-1,y)+at(x+1,y)+at(x-1,y+1)+at(x,y+1)+at(x+1,y+1))/8;
  let cavity=Math.max(0,avg-at(x,y));let v=clamp(1-cavity*4.8,.38,1)*255;
  d[k]=d[k+1]=d[k+2]=v;d[k+3]=255;
 });
 return {normal,rough,ao};
}
const soilPBR=makePBRData('soil',76,256),trackPBR=makePBRData('track',91,256),granitePBR=makePBRData('granite',19,256);
const graniteColor=textureCanvas(512,(ctx,n)=>{
 let r=rng(218);ctx.fillStyle='#a09d92';ctx.fillRect(0,0,n,n);
 for(let i=0;i<57000;i++){
  let v=Math.floor(72+r()*155);ctx.fillStyle='rgb('+v+','+(v-2)+','+(v-5)+')';
  ctx.globalAlpha=.35+r()*.48;let x=r()*n,y=r()*n;
  ctx.fillRect(x,y,.6+r()*3.7,.6+r()*3.1);
 }ctx.globalAlpha=1;
});
function bindPBR(prefix,mat) {
 for(let [suffix,property] of [['color','map'],['normal','normalMap'],['roughness','roughnessMap'],['ao','aoMap'],['metalness','metalnessMap'],['bump','bumpMap']]){
  assets.bindTexture(prefix+'_'+suffix,tex=>{
   mat[property]=tex;
   if(suffix==='normal')mat.bumpMap=null;
   if(suffix==='bump'&&!assets.textures.has(prefix+'_normal'))mat.normalMap=null;
   if(suffix==='ao')mat.aoMapIntensity=.78;
   mat.needsUpdate=true;
  });
 }
}
// Compose hooks so wind, atmosphere and material-specific shaders coexist.
const windClock={value:0};
function withWind(mat,strength) {
 let prev=mat.onBeforeCompile,cache=mat.customProgramCacheKey();
 mat.onBeforeCompile=(shader,renderer)=>{
  prev.call(mat,shader,renderer);shader.uniforms.uWindTime=windClock;
  shader.vertexShader='uniform float uWindTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   #ifdef USE_INSTANCING
    float windPhase=instanceMatrix[3].x*.23+instanceMatrix[3].z*.18;
    transformed.x+=sin(uWindTime*1.35+windPhase+position.y*1.8)*${strength.toFixed(4)}*max(position.y,0.)*max(position.y,0.);
   #endif`);
 };
 mat.customProgramCacheKey=()=>cache+'|wind-'+strength;return mat;
}

const grain=textureCanvas(256,(ctx,s)=>{let im=ctx.createImageData(s,s),r=rng(903);for(let y=0;y<s;y++)for(let x=0;x<s;x++){let k=(y*s+x)*4,v=185+r()*55+20*noise(x*.13,y*.13);im.data.set([v,v,v,255],k)}ctx.putImageData(im,0,0)});
const wood=textureCanvas(256,(ctx,s)=>{let r=rng(65);ctx.fillStyle='#98704a';ctx.fillRect(0,0,s,s);for(let i=0;i<650;i++){let y=r()*s;ctx.strokeStyle=r()>.5?'#53382455':'#e5b37855';ctx.lineWidth=r()*1.5;ctx.beginPath();ctx.moveTo(0,y);for(let x=0;x<=s;x+=16)ctx.lineTo(x,y+Math.sin(x*.04+i)*2);ctx.stroke()}});
const fabric=textureCanvas(128,(ctx,s)=>{ctx.fillStyle='#b8b8b8';ctx.fillRect(0,0,s,s);for(let n=0;n<s;n+=3){ctx.fillStyle=n%2?'#9f9f9f':'#d2d2d2';ctx.fillRect(n,0,1,s);ctx.fillRect(0,n,s,1)}});

// Height-aware atmospheric scattering is shared by the standard PBR materials.
const hazeUniforms={time:{value:0},color:{value:new THREE.Color()}};
function withHeightHaze(mat) {
 let previous=mat.onBeforeCompile;
 let programKey=previous.toString();
 mat.onBeforeCompile=(shader,renderer)=>{
  previous.call(mat,shader,renderer);shader.uniforms.uMistTime=hazeUniforms.time;shader.uniforms.uMistColor=hazeUniforms.color;
  shader.vertexShader='varying vec3 vMistWorld;\n'+shader.vertexShader.replace('#include <project_vertex>',`
   vec4 mistPosition=vec4(transformed,1.);
   #ifdef USE_BATCHING
    mistPosition=batchingMatrix*mistPosition;
   #endif
   #ifdef USE_INSTANCING
    mistPosition=instanceMatrix*mistPosition;
   #endif
   vMistWorld=(modelMatrix*mistPosition).xyz;
   #include <project_vertex>`);
  shader.fragmentShader='varying vec3 vMistWorld;uniform float uMistTime;uniform vec3 uMistColor;\n'+
   shader.fragmentShader.replace('#include <fog_fragment>',`#include <fog_fragment>
    float mistD=length(cameraPosition-vMistWorld);
    float mistH=exp(-max(0.,(cameraPosition.y+vMistWorld.y)*.5-2.)*.075);
    float mistW=.86+.14*sin(vMistWorld.x*.031+vMistWorld.z*.027-uMistTime*.045);
    float mistA=(1.-exp(-mistD*.00025*mistH*mistW))*smoothstep(14.,65.,mistD);
    gl_FragColor.rgb=mix(gl_FragColor.rgb,uMistColor,mistA);`);
 };
 mat.customProgramCacheKey=()=>programKey+'|height-mist';
 return mat;
}
const std=(color,opts={})=>withHeightHaze(new THREE.MeshStandardMaterial({color,roughness:.78,...opts}));
// Optional local assets. The built-in procedural scene is always ready immediately.
// Assets are loaded only from an explicitly supplied folder or the local asset server.
class AssetManager {
 constructor(renderer, scene) {
  this.renderer=renderer;this.scene=scene;this.models=new Map();this.textures=new Map();
  this.listeners=new Map();this.actors=new Set();this.environmentTarget=null;
  this.draco=new DRACOLoader();this.draco.setDecoderPath('./');this.gltf=new GLTFLoader();this.gltf.setDRACOLoader(this.draco);this.rgbe=new RGBELoader();

 }
 listen(key,fn) {
  if(!this.listeners.has(key))this.listeners.set(key,new Set());
  let list=this.listeners.get(key);list.add(fn);
  if(this.models.has(key))fn(this.models.get(key));
  return ()=>list.delete(fn);
 }
 cloneScene(source) {
  // Clone bones as well as nodes so every instance can animate independently.
  let clone=source.clone(true),a=[],b=[],map=new Map();
  source.traverse(n=>a.push(n));clone.traverse(n=>b.push(n));a.forEach((n,i)=>map.set(n,b[i]));
  a.forEach((n,i)=>{
   if(n.isSkinnedMesh){
    let bones=n.skeleton.bones.map(bone=>map.get(bone)||bone);
    b[i].bind(new THREE.Skeleton(bones,n.skeleton.boneInverses),n.bindMatrix);
   }
  });
  return clone;
 }
 fitModel(node,spec={}) {
  node.updateMatrixWorld(true);
  let bounds=new THREE.Box3().setFromObject(node),size=bounds.getSize(new THREE.Vector3());
  if(bounds.isEmpty()||size.y<1e-5)return null;
  let center=bounds.getCenter(new THREE.Vector3()),scale=new THREE.Vector3(1,1,1);
  if(spec.size)scale.set(spec.size[0]/Math.max(size.x,.001),spec.size[1]/size.y,spec.size[2]/Math.max(size.z,.001));
  else if(spec.height)scale.setScalar(spec.height/size.y);
  else if(spec.unit)scale.set(spec.unit[0]/Math.max(size.x,.001),spec.unit[1]/size.y,spec.unit[2]/Math.max(size.z,.001));
  let pivot=new THREE.Group();pivot.scale.copy(scale);
  pivot.position.set(-center.x*scale.x,-bounds.min.y*scale.y,-center.z*scale.z);
  if(spec.offset)pivot.position.add(new THREE.Vector3(...spec.offset));
  pivot.add(node);return pivot;
 }
 bindModel(key,parent,fallback,spec={}) {
  let holder=null,actor=null,visibility=fallback.map(o=>o.visible);
  let remove=()=>{
   if(holder){
    holder.traverse(o=>{if(o.isMesh)for(let m of (Array.isArray(o.material)?o.material:[o.material]))if(m?.userData.assetOwned)m.dispose()});
    parent.remove(holder);
   }if(actor){this.actors.delete(actor);actor.mixer?.stopAllAction()}
   if(parent.userData.assetActor===actor)delete parent.userData.assetActor;
   holder=null;actor=null;fallback.forEach((o,i)=>o.visible=visibility[i]);
  };
  let off=this.listen(key,asset=>{
   remove();let node=this.cloneScene(asset.scene),pivot=this.fitModel(node,spec);if(!pivot)return;
   holder=new THREE.Group();holder.add(pivot);parent.add(holder);
   holder.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;
    if(spec.profile&&o.material){
     let mats=Array.isArray(o.material)?o.material:[o.material];
     let copies=mats.map(m=>{
      let c=m.clone();if(c.isMeshStandardMaterial)withHeightHaze(c);c.userData.assetOwned=true;
      let name=c.name||'',p=spec.profile;
      let col=/skin|face/i.test(name)?p.skin:/hair/i.test(name)?p.hair:
       /jacket|coat|outer/i.test(name)?p.top:/shirt|inner/i.test(name)?p.inner:
       /pants|trouser/i.test(name)?p.pants:/boot|shoe/i.test(name)?p.boots:undefined;
      if(col!==undefined)c.color?.set(col);return c;
     });o.material=Array.isArray(o.material)?copies:copies[0];
    }
    if(spec.paint&&o.material){let mats=Array.isArray(o.material)?o.material:[o.material];
     let copies=mats.map(m=>{let c=m.clone();c.userData.assetOwned=true;if(c.isMeshStandardMaterial)withHeightHaze(c);if(/paint|body/i.test(c.name)){c.userData.rvTint='paint';c.color?.set(rvState.paint)}
       else if(/trim/i.test(c.name)){c.userData.rvTint='trim';c.color?.set(rvState.trim)}return c});
     o.material=Array.isArray(o.material)?copies:copies[0];
    }
   }});
   fallback.forEach(o=>o.visible=false);
   if(spec.actor){
    let clips=asset.animations.map(clip=>{
     let c=clip.clone();
     c.tracks=c.tracks.filter(track=>{
      let name=THREE.PropertyBinding.parseTrackName(track.name).nodeName||'';
      return !(/^(root|rootmotion|root_motion|armature|scene|rig)$/i.test(name)||(name===node.name&&!node.isBone));
     });
     return c;
    }).filter(c=>c.tracks.length);
    let mixer=clips.length?new THREE.AnimationMixer(node):null;
    actor={mixer,clips,action:null,kind:'',holder,node,mode:'idle',speed:0};
    parent.userData.assetActor=actor;this.actors.add(actor);this.pose(parent,'idle',0);
   }
  });
  return ()=>{off();remove()};
 }
 bindInstances(key,parent,fallback,items,unit) {
  let meshes=[];
  let clear=()=>{for(let m of meshes){parent.remove(m);m.dispose()}meshes=[];fallback.forEach(o=>o.visible=true)};
  let off=this.listen(key,asset=>{
   clear();let source=this.cloneScene(asset.scene),pivot=this.fitModel(source,{unit});if(!pivot)return;
   pivot.updateMatrixWorld(true);
   source.traverse(o=>{
    if(!o.isMesh||o.isSkinnedMesh)return;
    let m=new THREE.InstancedMesh(o.geometry,o.material,items.length);
    let tmp=new THREE.Object3D(),matrix=new THREE.Matrix4();
    items.forEach((it,i)=>{
     tmp.position.copy(it.p);tmp.rotation.set(...(it.rot||[0,0,0]));tmp.scale.set(...it.s);tmp.updateMatrix();
     matrix.multiplyMatrices(tmp.matrix,o.matrixWorld);m.setMatrixAt(i,matrix);
    });
    m.instanceMatrix.needsUpdate=true;m.castShadow=true;m.receiveShadow=true;parent.add(m);meshes.push(m);
   });
   if(meshes.length)fallback.forEach(o=>o.visible=false);
  });
  return ()=>{off();clear()};
 }
 pose(parent,mode,speed=0) {
  let a=parent.userData.assetActor;if(!a)return;
  a.mode=mode;a.speed=speed;if(!a.mixer)return;
  let desired=mode==='drive'||mode==='sit'?'sit':mode==='sleep'?'sleep':speed>3?'run':speed>.1?'walk':'idle';
  if(desired===a.kind)return;
  let clip=a.clips.find(c=>new RegExp(desired,'i').test(c.name))||
   (desired==='run'?a.clips.find(c=>/walk/i.test(c.name)):null)||
   a.clips.find(c=>/idle/i.test(c.name))||a.clips[0];
  if(!clip)return;
  let next=a.mixer.clipAction(clip);if(a.action!==next){next.reset().fadeIn(.18).play();a.action?.fadeOut(.18);a.action=next}
  a.kind=desired;
 }
 tick(dt,t) {
  for(let a of this.actors){
   if(a.mixer)a.mixer.update(dt);
   // Static models without clips remain anchored to their fitted origin.
  }
 }
 async addFile(kind,name,file) {
  try{
   let key=name.toLowerCase().replace(/\.[^.]+$/,'');
   if(kind==='models'&&/\.glb$/i.test(name)){
    let buf=await file.arrayBuffer(),v=new DataView(buf);
    if(buf.byteLength<20||v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2)return;
    let len=v.getUint32(12,true),type=v.getUint32(16,true);
    if(type!==0x4e4f534a||20+len>buf.byteLength)return;
    let json=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,len)).trim());
    // GLB overrides must be self-contained to avoid missing texture requests.
    if([...(json.buffers||[]),...(json.images||[])].some(x=>x.uri&&!x.uri.startsWith('data:')))return;
    let asset=await this.gltf.parseAsync(buf,'');
    let seen=new Set();asset.scene.traverse(o=>{if(o.isMesh)for(let m of (Array.isArray(o.material)?o.material:[o.material])){
     if(m?.isMeshStandardMaterial&&!seen.has(m)){seen.add(m);withHeightHaze(m)}
    }});this.models.set(key,asset);
    this.listeners.get(key)?.forEach(fn=>fn(asset));
   }else if(kind==='textures'&&/\.(jpg|jpeg|png)$/i.test(name)){
    let bitmap=await createImageBitmap(file,{imageOrientation:'flipY'}),tex=new THREE.Texture(bitmap);
    tex.flipY=false;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
    tex.colorSpace=/(normal|roughness|bump|height|metalness)/i.test(key)?THREE.NoColorSpace:THREE.SRGBColorSpace;
    tex.needsUpdate=true;tex.anisotropy=Math.min(8,this.renderer.capabilities.getMaxAnisotropy());
    this.textures.set(key,tex);this.textureBindings.get(key)?.forEach(fn=>fn(tex));
   }else if(kind==='hdri'&&/\.hdr$/i.test(name)){
    let data=this.rgbe.parse(await file.arrayBuffer());
    let tex=new THREE.DataTexture(data.data,data.width,data.height,THREE.RGBAFormat,data.type);
    tex.colorSpace=THREE.LinearSRGBColorSpace;tex.mapping=THREE.EquirectangularReflectionMapping;tex.needsUpdate=true;
    let pmrem=new THREE.PMREMGenerator(this.renderer),target=pmrem.fromEquirectangular(tex);
    this.environmentTarget?.dispose();this.environmentTarget=target;this.scene.environment=target.texture;
    tex.dispose();pmrem.dispose();
   }
  }catch{/* Missing or invalid optional assets leave the procedural fallback in place. */}
 }
 bindTexture(key,fn) {
  if(!this.textureBindings.has(key))this.textureBindings.set(key,new Set());
  this.textureBindings.get(key).add(fn);if(this.textures.has(key))fn(this.textures.get(key));
 }
 async start() {
  const entries=window.__WILDLAND_ASSETS__||[];
  window.__wildlandRvLoadState='loading';
  const ordered=[...entries].sort((a,b)=>(a.name==='rv.glb'?-1:0)-(b.name==='rv.glb'?-1:0));
  for(const e of ordered){
   try{const r=await fetch(e.url);if(r.ok)await this.addFile(e.kind,e.name,await r.blob())}catch{}
  }
  window.__wildlandRvLoadState=window.__wildlandMotorhomeLoaded?'ready':'failed';
 }
 async loadFolder(files) {
  for(let file of files){
   let ext=file.name.split('.').pop().toLowerCase();
   let kind=ext==='glb'?'models':ext==='hdr'?'hdri':['jpg','jpeg','png'].includes(ext)?'textures':null;
   if(kind)await this.addFile(kind,file.name,file);
  }
 }
}
const assets=new AssetManager(renderer,scene);
// These bindings are available before the first procedural material is constructed.
assets.textureBindings=new Map();

// Forest-floor detail at several scales. All maps are generated locally.
const forestFloor=textureCanvas(1024,(ctx,n)=>{
 const r=rng(48620);ctx.fillStyle='#d0c9b4';ctx.fillRect(0,0,n,n);
 for(let i=0;i<2400;i++){
  let x=r()*n,y=r()*n,a=3+r()*26;
  ctx.fillStyle=['#879073','#a79c7a','#a0a489','#eadab6'][Math.floor(r()*4)];
  ctx.globalAlpha=.09+r()*.20;ctx.beginPath();ctx.ellipse(x,y,a,a*(.3+r()*.5),r()*TAU,0,TAU);ctx.fill();
 }
 for(let i=0;i<56000;i++){
  let x=r()*n,y=r()*n,v=Math.floor(105+r()*135);
  ctx.globalAlpha=.20+r()*.45;ctx.fillStyle='rgb('+v+','+(v-3)+','+(v-12)+')';
  ctx.fillRect(x,y,1+r()*2.3,1+r()*2);
 }
 for(let i=0;i<12500;i++){
  let x=r()*n,y=r()*n,a=r()*TAU,l=2+r()*9;
  ctx.globalAlpha=.28+r()*.42;ctx.strokeStyle=r()>.5?'#79644a':'#e9d2a0';ctx.lineWidth=.6+r()*.8;
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(a)*l,y+Math.sin(a)*l);ctx.stroke();
 }
 ctx.globalAlpha=1;
});
const barkMap=textureCanvas(256,(ctx,n)=>{
 let r=rng(714);ctx.fillStyle='#a58b70';ctx.fillRect(0,0,n,n);
 for(let i=0;i<1600;i++){let x=r()*n,y=r()*n;ctx.strokeStyle=r()>.45?'#5f4a37a0':'#d5b69480';ctx.lineWidth=.4+r()*2.5;
 ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(r()-.5)*4,y+8+r()*65);ctx.stroke()}
});
// A needle-bearing twig, painted from individual stems and needles.
const needleMap=textureCanvas(512,(ctx,n)=>{
 const r=rng(8102);ctx.clearRect(0,0,n,n);ctx.lineCap='round';
 function stroke(x,y,xx,yy,w,c){
  ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(xx,yy);ctx.stroke();
 }
 function sprig(x,y,ex,ey,scale){
  const dx=ex-x,dy=ey-y,len=Math.hypot(dx,dy),ux=dx/len,uy=dy/len;
  stroke(x+1,y+2,ex+1,ey+2,3*scale,'#6e6d52');
  stroke(x,y,ex,ey,2*scale,'#a09c76');
  for(let k=0;k<35;k++){
   const t=(k+r()*.6)/35,px=x+dx*t,py=y+dy*t;
   for(let sign of [-1,1]){
    const l=(9+r()*17)*scale*(.65+.35*Math.sin(t*Math.PI));
    const along=.45+r()*.40, nx=ux*along-uy*sign*.86,ny=uy*along+ux*sign*.86;
    const v=Math.floor(125+r()*119);
    stroke(px,py,px+nx*l,py+ny*l,(.8+r()*.75)*scale,
     'rgb('+v+','+Math.min(255,v+5)+','+Math.max(0,v-13)+')');
   }
  }
 }
 // Secondary shoots alternate and overlap with uneven lengths.
 for(let i=0;i<15;i++){
  const t=(i+1)/17,y=475-t*430,x=256+Math.sin(t*3.3)*7;
  for(const side of [-1,1]){
   const span=(.28+.72*Math.sin(Math.PI*t))*(115+r()*70);
   sprig(x,y+side*4,x+side*span,y-28-r()*34, .85+r()*.25);
  }
 }
 sprig(256,500,258,22,1.1);
});
needleMap.wrapS=needleMap.wrapT=THREE.ClampToEdgeWrapping;
const farNeedleMap=textureCanvas(512,(ctx,n)=>{
 const r=rng(392);ctx.clearRect(0,0,n,n);ctx.lineCap='round';
 function line(x,y,xx,yy,w,v){
  ctx.strokeStyle='rgb('+Math.round(v)+','+Math.round(Math.min(255,v+4))+','+Math.round(Math.max(0,v-12))+')';
  ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(xx,yy);ctx.stroke();
 }
 line(256,507,255,12,5,139);
 for(let level=0;level<38;level++){
  const t=level/38,y=452-t*435,span=(1-t)**.79*(170+r()*48);
  for(const sign of [-1,1]){
   const endX=256+sign*span*(.80+r()*.25),endY=y-9+span*(r()*.12-.07);
   line(256,y-8,endX,endY,2.7,125+45*t);
   // Short overlapping secondary shoots give the crown a full, uneven outline.
   for(let j=0;j<13;j++){
    const f=(j+.2+r()*.6)/13,x=256+(endX-256)*f,yy=y-8+(endY-y+8)*f;
    const size=(1-f*.52)*(9+r()*17)*Math.min(1,span/35);
    for(const q of [-1,1]){
     const ex=x+sign*size*(.65+r()*.5),ey=yy+q*size*(.35+r()*.40);
     line(x,yy,ex,ey,1.8,135+55*t+r()*24);
     for(let k=0;k<7;k++){
      const g=(k+r()*.6)/7,px=x+(ex-x)*g,py=yy+(ey-yy)*g;
      const l=(3+r()*6)*(1-g*.35),v=125+r()*108+t*13;
      line(px,py,px+sign*l,py-l*(.5+r()*.8),1.0+r()*.9,v);
      line(px,py,px+sign*l*.65,py+l*(.25+r()*.65),1.0+r()*.8,v*.82);
     }
    }
   }
  }
 }
});
farNeedleMap.wrapS=farNeedleMap.wrapT=THREE.ClampToEdgeWrapping;

function reflectionEnvironment(){
 let c=document.createElement('canvas');c.width=512;c.height=256;let a=c.getContext('2d');
 let grad=a.createLinearGradient(0,0,0,256);grad.addColorStop(0,'#668eaf');grad.addColorStop(.38,'#b8d1de');
 grad.addColorStop(.50,'#f0d9ad');grad.addColorStop(.55,'#697b64');grad.addColorStop(1,'#343b29');
 a.fillStyle=grad;a.fillRect(0,0,512,256);
 let glow=a.createRadialGradient(195,104,1,195,104,44);glow.addColorStop(0,'#fff1bd');glow.addColorStop(.18,'#fff0c4aa');glow.addColorStop(1,'#fff0c400');a.fillStyle=glow;a.fillRect(145,55,100,100);
 let r=rng(95);for(let x=0;x<512;x+=2){let h=3+r()*12;a.fillStyle='#43583f';a.beginPath();a.moveTo(x,143);a.lineTo(x+2,139-h);a.lineTo(x+5,143);a.fill()}
 let tex=new THREE.CanvasTexture(c);tex.mapping=THREE.EquirectangularReflectionMapping;tex.colorSpace=THREE.SRGBColorSpace;
 let pmrem=new THREE.PMREMGenerator(renderer);let env=pmrem.fromEquirectangular(tex);scene.environment=env.texture;scene.environmentIntensity=.43;
 tex.dispose();pmrem.dispose();return env;
}
// The cinematic sky supplies the environment; the original generator is a fallback.


const terrainMat=std(0xffffff,{vertexColors:true,roughness:.96,map:forestFloor,normalMap:soilPBR.normal,roughnessMap:soilPBR.rough,aoMap:soilPBR.ao,aoMapIntensity:.72,normalScale:new THREE.Vector2(.34,.34)});
// Large patches of moss, dry soil and exposed gravel break up the repeating detail map.
terrainMat.onBeforeCompile=shader=>{
 shader.vertexShader='varying vec3 vLandPos;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vLandPos=(modelMatrix*vec4(position,1.)).xyz+uWorldRenderOrigin;');
 shader.fragmentShader=`varying vec3 vLandPos;
 float landHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 float landNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(landHash(i),landHash(i+vec2(1.,0.)),f.x),mix(landHash(i+vec2(0.,1.)),landHash(i+1.),f.x),f.y);}
 `+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
 float broad=landNoise(vLandPos.xz*.034)*.66+landNoise(vLandPos.xz*.19)*.34;
 diffuseColor.rgb*=mix(vec3(.72,.76,.65),vec3(1.17,1.12,.91),broad);
 `);
};


withHeightHaze(terrainMat);
terrainMat.normalMap=soilPBR.normal;terrainMat.normalScale.set(.45,.45);terrainMat.roughnessMap=soilPBR.rough;
const trackMap=textureCanvas(512,(ctx,n)=>{
 let r=rng(3409);ctx.fillStyle='#726653';ctx.fillRect(0,0,n,n);
 for(let i=0;i<450;i++){
  let x=r()*n,y=r()*n;ctx.globalAlpha=.08+r()*.14;
  ctx.fillStyle=r()>.5?'#403d33':'#a89576';
  ctx.beginPath();ctx.ellipse(x,y,5+r()*28,8+r()*38,0,0,TAU);ctx.fill();
 }ctx.globalAlpha=1;
 for(let i=0;i<16000;i++){
  let x=r()*n,y=r()*n,sz=.5+r()*2.5,v=Math.floor(63+r()*89);
  ctx.fillStyle='rgb('+v+','+Math.floor(v*.91)+','+Math.floor(v*.76)+')';
  ctx.beginPath();ctx.ellipse(x,y,sz,sz*(.4+r()*.5),r()*TAU,0,TAU);ctx.fill();
 }
 for(let x of [n*.29,n*.71]){
  let g=ctx.createLinearGradient(x-34,0,x+34,0);g.addColorStop(0,'#5c513800');g.addColorStop(.5,'#53462e60');g.addColorStop(1,'#5c513800');
  ctx.fillStyle=g;ctx.fillRect(x-34,0,68,n);
 }
 // Feather the verge with a noisy alpha edge.
 let im=ctx.getImageData(0,0,n,n);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  let edge=Math.min(x,n-1-x)/n,fade=clamp((edge-.012-noise(x*.025,y*.025)*.025)/.075,0,1);
  im.data[(y*n+x)*4+3]=Math.round(255*fade);
 }ctx.putImageData(im,0,0);
});
trackMap.wrapS=THREE.ClampToEdgeWrapping;
const roadMat=std(0xffffff,{map:trackMap,normalMap:trackPBR.normal,normalScale:new THREE.Vector2(.6,.6),
 roughnessMap:trackPBR.rough,aoMap:trackPBR.ao,aoMapIntensity:.72,roughness:.92,alphaTest:.25});

// Worn asphalt with understated edge paint and a broken center line.
const pavedMap=textureCanvas(256,(ctx,n)=>{
 const r=rng(74821);ctx.fillStyle='#555654';ctx.fillRect(0,0,n,n);
 for(let i=0;i<26000;i++){
  const v=55+Math.floor(r()*66);ctx.fillStyle='rgba('+v+','+v+','+(v-2)+',.48)';
  ctx.fillRect(r()*n,r()*n,1+r()*1.7,1+r()*1.7);
 }
 ctx.fillStyle='rgba(196,187,156,.64)';
 ctx.fillRect(n*.15,0,2,n);ctx.fillRect(n*.84,0,2,n);
 ctx.fillStyle='rgba(202,168,82,.74)';ctx.fillRect(n*.496,0,2.5,n*.39);
 const im=ctx.getImageData(0,0,n,n);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const edge=Math.min(x,n-1-x)/n;
  im.data[(y*n+x)*4+3]=255*clamp((edge-.018-noise(x*.04,y*.04)*.018)/.065,0,1);
 }ctx.putImageData(im,0,0);
});
pavedMap.wrapS=THREE.ClampToEdgeWrapping;
const pavedRoadMat=std(0xffffff,{map:pavedMap,roughness:.94,alphaTest:.25});
const shoulderMat=std(0x766951,{map:forestFloor,normalMap:soilPBR.normal,roughnessMap:soilPBR.rough,aoMap:soilPBR.ao,aoMapIntensity:.72,normalScale:new THREE.Vector2(.28,.28),roughness:1});
// Fine needle marks break up the light across the solid canopy under the sprays.
const needleMass=textureCanvas(256,(ctx,n)=>{
 let r=rng(9237);ctx.fillStyle='#c2c7ae';ctx.fillRect(0,0,n,n);
 for(let i=0;i<19000;i++){
  let x=r()*n,y=r()*n,v=Math.floor(115+r()*130);
  ctx.strokeStyle='rgba('+v+','+Math.min(255,v+7)+','+Math.max(0,v-9)+',.65)';
  ctx.lineWidth=.55+r()*1.2;ctx.beginPath();ctx.moveTo(x,y);
  ctx.lineTo(x+(r()-.5)*7,y-2-r()*7);ctx.stroke();
 }
});
const bark=std(0x79634b,{map:barkMap,roughness:.88});
const needles=withWind(std(0xffffff,{map:needleMass,vertexColors:true,side:THREE.DoubleSide,roughness:1}),.012);
const sprayMat=withWind(std(0xffffff,{map:needleMap,alphaTest:.18,side:THREE.DoubleSide,roughness:1,emissive:0x081007}),.025);
function makePineSprays(){
 const pos=[],uv=[],idx=[],r=rng(9031);
 function card(a,b,side,width,bend,segments){
  const start=pos.length/3;
  for(let i=0;i<=segments;i++){
   const t=i/segments,c=a.clone().lerp(b,t);c.y+=Math.sin(t*Math.PI)*bend;
   const w=width*(.83+.17*Math.sin(t*Math.PI));
   for(const sign of [-1,1]){const p=c.clone().addScaledVector(side,sign*w);pos.push(p.x,p.y,p.z);uv.push(sign<0?0:1,t)}
   if(i<segments){const k=start+i*2;idx.push(k,k+1,k+2,k+2,k+1,k+3)}
  }
 }
 for(let tier=0;tier<8;tier++){
  const t=tier/8,y=.23+t*.73,rad=Math.pow(1-t,.83);
  const count=5+(tier%2);
  for(let j=0;j<count;j++){
   const a=j*TAU/count+tier*2.399+(r()-.5)*.21;
   const d=V(Math.cos(a),0,Math.sin(a)),side=V(-d.z,0,d.x);
   const radius=rad*(.80+r()*.33),base=V(0,y+(r()-.5)*.018,0);
   const tip=d.clone().multiplyScalar(radius);tip.y=y-radius*(.032+r()*.030);
   card(base,tip,side,radius*.23,.028*radius,2);
   card(base,tip,V(0,1,0),radius*.095,.025*radius,2);
   for(const sign of [-1,1]){
    const at=base.clone().lerp(tip,.32+r()*.12);
    const end=base.clone().lerp(tip,.86+r()*.14).addScaledVector(side,sign*radius*(.19+r()*.10));
    end.y+=radius*(.012+r()*.028);
    card(at,end,side,radius*.14,.02*radius,1);
    card(at,end,V(0,1,0),radius*.078,.02*radius,1);
   }
  }
 }
 card(V(0,.84,0),V(0,1.02,0),V(1,0,0),.13,0,1);
 card(V(0,.84,0),V(0,1.02,0),V(0,0,1),.13,0,1);
 const g=new THREE.BufferGeometry();g.setIndex(idx);
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();return g;
}
const pineSprayGeo=makePineSprays();
// A low-poly, volumetric crown is used for the streamed forest shell. The
// near-field sprays add needle detail, but the silhouette and lighting are
// carried by real tapered surfaces rather than three crossed billboards.
const farPineGeo=(()=>{
 const p=[],uv=[],ix=[],sides=12,r=rng(9821);
 const rings=[
  [0.00,0.26],[0.12,0.98],[0.28,0.79],[0.46,0.62],
  [0.64,0.44],[0.80,0.26],[0.94,0.10],[1.00,0.015]
 ];
 for(let j=0;j<rings.length;j++){
  const [y,baseR]=rings[j];
  for(let i=0;i<sides;i++){
   const a=i*TAU/sides+(j%2)*.11;
   const jitter=.88+rng(1700+j*31+i)()*.22;
   const rr=baseR*jitter;
   p.push(Math.cos(a)*rr,y,Math.sin(a)*rr);
   uv.push(i/sides*2.0,y);
  }
 }
 for(let j=0;j<rings.length-1;j++)for(let i=0;i<sides;i++){
  const a=j*sides+i,b=j*sides+(i+1)%sides,c=(j+1)*sides+i,d=(j+1)*sides+(i+1)%sides;
  ix.push(a,c,b,b,c,d);
 }
 const g=new THREE.BufferGeometry();g.setIndex(ix);
 g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();return g;
})();
const farPineMat=withWind(std(0xffffff,{map:farNeedleMap,alphaTest:.16,side:THREE.DoubleSide,roughness:1}),.009);

const meadowMap=textureCanvas(256,(ctx,n)=>{
 let r=rng(8274);ctx.clearRect(0,0,n,n);ctx.lineCap='round';
 for(let i=0;i<115;i++){
  let x=32+r()*192,base=245-r()*18,tip=x+(x-128)*.34+(r()-.5)*25,top=base-34-r()*170;
  let v=Math.floor(155+r()*95),g=ctx.createLinearGradient(x,base,tip,top);
  g.addColorStop(0,'#797d50');g.addColorStop(1,'rgb('+v+','+Math.min(255,v+7)+','+Math.max(0,v-25)+')');
  ctx.strokeStyle=g;ctx.lineWidth=1+r()*2.7;ctx.beginPath();ctx.moveTo(x,base);
  ctx.quadraticCurveTo(x+(tip-x)*.2,top+25,tip,top);ctx.stroke();
 }
});
meadowMap.wrapS=meadowMap.wrapT=THREE.ClampToEdgeWrapping;
const meadowMat=withWind(std(0xffffff,{map:meadowMap,alphaTest:.32,side:THREE.DoubleSide,roughness:1,emissive:0x060804}),.10);
function meadowGeometry(){
 let p=[],u=[],ix=[];
 for(let a of [0,Math.PI/3,Math.PI*2/3]){
  let x=Math.cos(a)*.52,z=Math.sin(a)*.52,k=p.length/3;
  p.push(-x,-.05,-z,x,-.05,z,-x,1,-z,x,1,z);
  u.push(0,0,1,0,0,1,1,1);ix.push(k,k+1,k+2,k+2,k+1,k+3);
 }
 let g=new THREE.BufferGeometry();g.setIndex(ix);g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(u,2));g.computeVertexNormals();return g;
}
const meadowGeo=meadowGeometry();


const stone=std(0x88816b,{flatShading:true,map:grain,roughness:.96});
// Small, instanced ground details are visual only and never alter collision or gameplay.
const pebbleGeo=new THREE.IcosahedronGeometry(1,0);
const twigGeo=(()=>{
 let points=[];
 function stick(a,b,r) {
  let dir=b.clone().sub(a).normalize(),u=new THREE.Vector3().crossVectors(dir,V(0,1,0)).normalize().multiplyScalar(r);
  let v=new THREE.Vector3().crossVectors(dir,u).normalize().multiplyScalar(r);
  for(let i=0;i<3;i++){
   let t=i*TAU/3,t2=(i+1)*TAU/3;
   let p=a.clone().addScaledVector(u,Math.cos(t)).addScaledVector(v,Math.sin(t));
   let q=a.clone().addScaledVector(u,Math.cos(t2)).addScaledVector(v,Math.sin(t2));
   let s=b.clone().addScaledVector(u,Math.cos(t)*.55).addScaledVector(v,Math.sin(t)*.55);
   let w=b.clone().addScaledVector(u,Math.cos(t2)*.55).addScaledVector(v,Math.sin(t2)*.55);
   for(let z of [p,q,s,q,w,s])points.push(z.x,z.y,z.z);
  }
 }
 stick(V(-.5,0,0),V(.5,.04,0),.025);stick(V(.08,.02,0),V(.38,.04,.24),.014);
 let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));g.computeVertexNormals();return g;
})();
const fernGeo=(()=>{
 let p=[],colors=[],c=new THREE.Color();
 function tri(a,b,d,color){for(let q of [a,b,d])p.push(q.x,q.y,q.z);c.set(color);for(let k=0;k<3;k++)colors.push(c.r,c.g,c.b)}
 for(let f=0;f<7;f++){
  let a=f*TAU/7,dir=V(Math.cos(a),0,Math.sin(a)),side=V(-dir.z,0,dir.x);
  for(let j=1;j<9;j++){
   let t=j/9,base=dir.clone().multiplyScalar(t*.64);base.y=Math.sin(t*Math.PI*.76)*.52;
   let end=dir.clone().multiplyScalar((t+.14)*.64);end.y=Math.sin((t+.14)*Math.PI*.76)*.52;
   tri(base.clone().addScaledVector(side,-.006),base.clone().addScaledVector(side,.006),end,0x9caa65);
   for(let s of [-1,1]){
    let tip=base.clone().addScaledVector(side,s*(1-t)*.20).addScaledVector(dir,.07);
    tip.y+=.035;tri(base,end,tip,j%2?0x84994d:0x6f8841);
   }
  }
 }
 let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
 g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();return g;
})();
// Small bilberry shrubs use folded leaf surfaces on branching stems.
const shrubGeo=(()=>{
 let pos=[],cols=[],r=rng(214),c=new THREE.Color();
 function tri(a,b,d,color){for(let p of [a,b,d])pos.push(p.x,p.y,p.z);c.set(color);for(let k=0;k<3;k++)cols.push(c.r,c.g,c.b)}
 for(let stem=0;stem<11;stem++){
  let a=stem*TAU/11,dir=V(Math.cos(a),0,Math.sin(a)),side=V(-dir.z,0,dir.x);
  let top=dir.clone().multiplyScalar(.22+r()*.24);top.y=.35+r()*.39;
  tri(V(0,-.04,0).addScaledVector(side,-.012),V(0,-.04,0).addScaledVector(side,.012),top,0x74623f);
  for(let j=2;j<=6;j++)for(let sign of [-1,1]){
   let t=j/7,base=top.clone().multiplyScalar(t);
   let tip=base.clone().addScaledVector(side,sign*(.065+r()*.05)).addScaledVector(dir,.055);
   tip.y+=.035+r()*.035;
   let mid=base.clone().lerp(tip,.53),l=mid.clone().addScaledVector(dir,.036),rr=mid.clone().addScaledVector(dir,-.036);
   mid.y+=.015;let col=[0x657d43,0x778d4a,0x899755][Math.floor(r()*3)];
   tri(base,l,mid,col);tri(l,tip,mid,col);tri(tip,rr,mid,col);tri(rr,base,mid,col);
  }
 }
 let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));g.computeVertexNormals();return g;
})();
const shrubMat=withWind(std(0xffffff,{vertexColors:true,side:THREE.DoubleSide,roughness:1}),.035);
const fernMat=withWind(std(0xffffff,{vertexColors:true,side:THREE.DoubleSide,roughness:1}),.045);
const twigMat=std(0x6e5940,{roughness:1});
const pebbleMat=std(0xffffff,{map:graniteColor,normalMap:granitePBR.normal,roughnessMap:granitePBR.rough,aoMap:granitePBR.ao,aoMapIntensity:.70});

const graniteMat=std(0xffffff,{map:graniteColor,normalMap:granitePBR.normal,
 normalScale:new THREE.Vector2(.65,.65),roughnessMap:granitePBR.rough,aoMap:granitePBR.ao,aoMapIntensity:.75,roughness:1});
graniteMat.onBeforeCompile=shader=>{
 shader.vertexShader='varying float vMoss;\n'+shader.vertexShader.replace('#include <begin_vertex>',
  '#include <begin_vertex>\n vMoss=normal.y;');
 shader.fragmentShader='varying float vMoss;\n'+shader.fragmentShader.replace('#include <color_fragment>',
  '#include <color_fragment>\n diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.52,.73,.32),smoothstep(.46,.94,vMoss)*.55);');
};
withHeightHaze(graniteMat);
bindPBR('forest_floor',terrainMat);bindPBR('dirt_track',roadMat);bindPBR('granite',graniteMat);bindPBR('bark',bark);
const grassMat=withWind(std(0xffffff,{side:THREE.DoubleSide,roughness:1}),.065);
// Soft contact shading grounds small objects even outside the directional shadow map.
const contactTex=textureCanvas(128,(ctx,n)=>{
 let g=ctx.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);
 g.addColorStop(0,'rgba(20,22,14,.80)');g.addColorStop(.32,'rgba(20,22,14,.58)');
 g.addColorStop(.70,'rgba(20,22,14,.20)');g.addColorStop(1,'rgba(20,22,14,0)');
 ctx.fillStyle=g;ctx.fillRect(0,0,n,n);
});
const contactMat=new THREE.MeshBasicMaterial({map:contactTex,transparent:true,opacity:.58,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1});
const contactGeo=new THREE.PlaneGeometry(1,1);contactGeo.rotateX(-Math.PI/2);

// Irregular, drooping branch whorls form the dense interior of each crown.
const treeCone=(()=>{
 let pos=[],uv=[],colors=[],idx=[],N=20,r=rng(481);
 let rings=[];
 for(let j=0;j<5;j++){
  let row=[];
  for(let i=0;i<=N;i++){
   let k=i%N,a=i/N*TAU,jit=.82+hash(k,j,33)*.30;
   let radius=[1,.70,.49,.24,.015][j]*jit;
   let y=[-.50,-.23,-.06,.23,.50][j];
   if(j===0)y+=(k%2?.18:0)+hash(k,8,21)*.075;
   else if(j<4)y+=hash(k,j,17)*.06;
   let x=Math.cos(a)*radius,z=Math.sin(a)*radius;
   pos.push(x,y,z);uv.push(i/N*2,j/4);
   let shade=[.73,.85,.91,.98,1][j]*(.88+hash(k,j,19)*.12);
   colors.push(shade,shade,shade);row.push(j*(N+1)+i);
  }rings.push(row);
 }
 for(let j=0;j<4;j++)for(let i=0;i<N;i++){
  let a=rings[j][i],b=rings[j][i+1],c=rings[j+1][i],d=rings[j+1][i+1];
  idx.push(a,c,b,b,c,d);
 }
 let g=new THREE.BufferGeometry();g.setIndex(idx);
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
 g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();return g;
})();
const trunkGeo=new THREE.LatheGeometry([new THREE.Vector2(.43,-.5),new THREE.Vector2(.23,-.41),
 new THREE.Vector2(.17,-.17),new THREE.Vector2(.12,.30),new THREE.Vector2(.08,.5)],9);
const rockGeo=(()=>{
 const g=new THREE.IcosahedronGeometry(1,2),p=g.attributes.position,normal=g.attributes.normal;
 const points=[],normals=new Map();
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
  const broad=noise(x*3.1+z*1.7+13,y*3.7-z*2.3);
  const fine=noise(x*12+z*4,y*11-z*7);
  const layer=Math.sin((y*3.7+x*.8+z*.4+broad*.35)*Math.PI);
  const f=.72+broad*.39+fine*.13+layer*.028;
  p.setXYZ(i,x*f,Math.max(-.80,y*f),z*f);
  points.push(V(p.getX(i),p.getY(i),p.getZ(i)));
 }
 const key=v=>[v.x,v.y,v.z].map(n=>Math.round(n*100000)).join(',');
 for(let i=0;i<points.length;i+=3){
  const a=points[i],b=points[i+1],c=points[i+2],n=b.clone().sub(a).cross(c.clone().sub(a));
  for(const v of [a,b,c]){const k=key(v);if(!normals.has(k))normals.set(k,V());normals.get(k).add(n)}
 }
 for(let i=0;i<points.length;i++){const n=normals.get(key(points[i])).clone().normalize();normal.setXYZ(i,n.x,n.y,n.z)}
 return g;
})();
let instanceOrigin=null;
const dummy=new THREE.Object3D();
function instance(geo,mat,items){let m=new THREE.InstancedMesh(geo,mat,items.length);items.forEach((it,i)=>{dummy.position.copy(it.p);if(instanceOrigin)dummy.position.sub(instanceOrigin);dummy.rotation.set(...(it.rot||[0,0,0]));dummy.scale.set(...it.s);dummy.updateMatrix();m.setMatrixAt(i,dummy.matrix);if(it.c!==undefined)m.setColorAt(i,new THREE.Color(it.c))});m.instanceMatrix.needsUpdate=true;m.receiveShadow=true;return m}
// Reduced geometry is only used for visual detail. Collision data stays intact.
const smartGrassGeo=(()=>{
 const p=[];
 for(let i=0;i<4;i++){
  const a=i*Math.PI/4,x=Math.cos(a)*.22,z=Math.sin(a)*.22;
  p.push(-x,-.12,-z,x,-.12,z,x*.7,.75+(i%2)*.18,z*.7);
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
 const c=new THREE.Color(0x798651),colors=[];
 for(let i=0;i<p.length/3;i++)colors.push(c.r,c.g,c.b);
 g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
 g.computeVertexNormals();return g;
})();
function markRenderDetail(mesh,kind){
 mesh.userData.renderDetail={kind,geometry:mesh.geometry,material:mesh.material,count:mesh.count};
 if(qualityMode==='Smart Render')applySmartDetail(mesh,true,0);
 return mesh;
}
function applySmartDetail(mesh,smart,distance){
 const d=mesh.userData.renderDetail;if(!d)return;
 if(!smart){mesh.geometry=d.geometry;mesh.material=d.material;mesh.count=d.count;return}
 if(d.kind==='grass'){mesh.geometry=smartGrassGeo;mesh.count=Math.floor(d.count*(distance<100?.22:0))}
 else if(d.kind==='sprays'){mesh.geometry=farPineGeo;mesh.material=farPineMat;mesh.count=d.count}
 else if(d.kind==='innerCrowns'){mesh.count=0}
 else if(d.kind==='broadleaf'){mesh.geometry=farPineGeo;mesh.material=farPineMat;mesh.count=d.count}
 else if(d.kind==='detail'){mesh.count=distance<45?Math.floor(d.count*.28):0}
}
function refreshSmartDetails(){
 const smart=qualityMode==='Smart Render',p=worldPos(people[active]);
 for(const group of terrainGroup.children){
  const distance=Math.hypot(group.position.x+CH/2-p.x,group.position.z+CH/2-p.z);
  for(const mesh of group.children)if(mesh.userData.renderDetail)applySmartDetail(mesh,smart,distance);
 }
}

// A scrolling two-scale normal field gives lakes a moving sky reflection.
const waterNormal=textureCanvas(256,(ctx,n)=>{
 let im=ctx.createImageData(n,n);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  let u=x/n*TAU,v=y/n*TAU;
  let dx=Math.cos(u*7+Math.sin(v*3)*1.5)*.36+Math.cos(u*19+v*11)*.16;
  let dz=Math.cos(v*9+Math.sin(u*4))*.30+Math.cos(v*23-u*13)*.13;
  let l=Math.hypot(dx,dz,1),k=(y*n+x)*4;
  im.data.set([(dx/l*.5+.5)*255,(dz/l*.5+.5)*255,(1/l*.5+.5)*255,255],k);
 }ctx.putImageData(im,0,0);
});
waterNormal.colorSpace=THREE.NoColorSpace;
const waterMat=new THREE.ShaderMaterial({
 uniforms:{uTime:{value:0},uNight:{value:0},uNormal:{value:waterNormal},uSun:{value:skyUniforms.uSun.value}},
 transparent:true,depthWrite:false,side:THREE.DoubleSide,
 vertexShader:`varying vec3 p;void main(){vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
 fragmentShader:`varying vec3 p;uniform float uTime;uniform float uNight;uniform sampler2D uNormal;uniform vec3 uSun;
 void main(){
  vec2 uv=p.xz*.052;
  vec3 a=texture2D(uNormal,uv+vec2(uTime*.009,uTime*.004)).xyz*2.-1.;
  vec3 b=texture2D(uNormal,uv*1.73+vec2(-uTime*.006,uTime*.003)).xyz*2.-1.;
  vec3 N=normalize(vec3((a.x+b.x*.55)*.34,1.,(a.y+b.y*.55)*.34));
  vec3 V=normalize(cameraPosition-p),R=reflect(-V,N);
  float fres=pow(1.-max(dot(N,V),0.),5.);
  vec3 sky=mix(vec3(.61,.69,.70),vec3(.12,.31,.46),clamp(R.y*1.6,0.,1.));
  sky=mix(sky,vec3(.05,.08,.14),uNight);
  vec3 body=mix(vec3(.035,.13,.12),vec3(.012,.038,.05),uNight);
  float sun=pow(max(dot(R,uSun),0.),180.)*(1.-uNight);
  vec3 col=mix(body,sky,.18+fres*.74)+vec3(1.,.76,.42)*sun*1.7;
  float fog=1.-exp(-length(cameraPosition-p)*.00032);
  col=mix(col,mix(vec3(.57,.64,.62),vec3(.025,.04,.075),uNight),fog);
  gl_FragColor=vec4(col,.90);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
 }`
});
const waterGeo=new THREE.CircleGeometry(1,64);waterGeo.rotateX(-Math.PI/2);
const chunks=new Map(), roads=new Map(), CH=80, terrainGroup=new THREE.Group();scene.add(terrainGroup);
const colA=new THREE.Color(0x46553a),colB=new THREE.Color(0x74805a),colRock=new THREE.Color(0x777363),colSnow=new THREE.Color(0xd0d0b9),colMud=new THREE.Color(0x6f5840);
// Continuous world-space road ribbons, and a quadtree of fixed terrain tiles.
function updateAlps(){}
function buildLandGeometry(x0,z0,size,N){
 const pos=[],uv=[],col=[],norm=[],idx=[],step=size/N,c=new THREE.Color();
 const hs=new Float64Array((N+1)*(N+1));
 for(let j=0;j<=N;j++)for(let i=0;i<=N;i++)hs[j*(N+1)+i]=height(x0+i*step,z0+j*step);
 for(let j=0;j<=N;j++)for(let i=0;i<=N;i++){
  const x=x0+i*step,z=z0+j*step,k=j*(N+1)+i,h=hs[k];
  const dx=i>0&&i<N?(hs[k+1]-hs[k-1])/(2*step):(height(x+2.5,z)-height(x-2.5,z))/5;
  const dz=j>0&&j<N?(hs[k+N+1]-hs[k-N-1])/(2*step):(height(x,z+2.5)-height(x,z-2.5))/5;
  const n=V(-dx,1,-dz).normalize(),slope=Math.hypot(dx,dz);
  pos.push(i*step,h,j*step);uv.push((i*step+wrapDistance(x0,5))/5,(j*step+wrapDistance(z0,5))/5);
  norm.push(n.x,n.y,n.z);
  c.copy(colA).lerp(colB,clamp(fbm(x*.009,z*.009)*1.15-.10,0,1));
  c.lerp(colRock,Math.max(smooth(.28,.85,slope)*.9,smooth(190,340,h)*.88));
  c.lerp(colSnow,smooth(365,525,h)*mix(.95,.50,smooth(.75,1.5,slope)));
  if(surface(x,z)==='mud')c.lerp(colMud,.42);
  col.push(c.r,c.g,c.b);
  if(i<N&&j<N){const a=k,b=k+N+1;idx.push(a,b,a+1,a+1,b,b+1)}
 }
 // Vertical skirts conceal T-junctions where differently sized tiles meet.
 const edge=[];
 for(let i=0;i<=N;i++)edge.push(i);
 for(let j=1;j<=N;j++)edge.push(j*(N+1)+N);
 for(let i=N-1;i>=0;i--)edge.push(N*(N+1)+i);
 for(let j=N-1;j>0;j--)edge.push(j*(N+1));
 const start=pos.length/3,drop=Math.max(4,size*.075);
 for(const k of edge){
  pos.push(pos[k*3],pos[k*3+1]-drop,pos[k*3+2]);uv.push(uv[k*2],uv[k*2+1]);
  col.push(col[k*3],col[k*3+1],col[k*3+2]);norm.push(norm[k*3],norm[k*3+1],norm[k*3+2]);
 }
 for(let i=0;i<edge.length;i++){const j=(i+1)%edge.length;idx.push(edge[i],edge[j],start+i,edge[j],start+j,start+i)}
 const g=new THREE.BufferGeometry();g.setIndex(idx);
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('normal',new THREE.Float32BufferAttribute(norm,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
 g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.computeBoundingSphere();return g;
}
function addTileLakes(group,x0,z0,size){
 const i0=Math.floor((x0-400)/LAKE_SPACING)-1,i1=Math.ceil((x0+size-400)/LAKE_SPACING)+1;
 const j0=Math.floor((z0+450)/LAKE_SPACING)-1,j1=Math.ceil((z0+size+450)/LAKE_SPACING)+1;
 for(let i=i0;i<=i1;i++)for(let j=j0;j<=j1;j++){
  const l=lakeCell(i,j);if(!l.r||l.x<x0||l.x>=x0+size||l.z<z0||l.z>=z0+size)continue;
  const w=new THREE.Mesh(waterGeo,waterMat);w.position.set(l.x-x0,l.level,l.z-z0);
  w.scale.set(l.r*1.14,1,l.r*1.14);w.userData.waterSurface=true;cinematicWaterSurfaces.add(w);group.add(w);
 }
}
function makeDistantTile(x0,z0,size){
 const group=new THREE.Group(),geo=buildLandGeometry(x0,z0,size,24);
 group.position.set(x0,0,z0);
 const land=new THREE.Mesh(geo,terrainMat);group.add(land);
 const releases=[],obstacles=[];
 // Fixed per-cell seeds keep the same trees when a tile changes resolution.
 if(size<=640){
  const trees=[];
  for(let cx=Math.floor(x0/CH);cx<Math.floor((x0+size)/CH);cx++)
   for(let cz=Math.floor(z0/CH);cz<Math.floor((z0+size)/CH);cz++){
    const r=rng((Math.imul(cx,73856093)^Math.imul(cz,19349663)^9843)>>>0);
    for(let n=0;n<145;n++){
     const x=cx*CH+r()*CH,z=cz*CH+r()*CH,y=height(x,z),l=lakeInfo(x,z);
     if(roadDistance(x,z)<8||Math.hypot(x-9,z-3)<25||(l.r&&Math.hypot(x-l.x,z-l.z)<l.r*1.12)||y>120||noise(x*.035,z*.035)<.26)continue;
     const h=6.5+r()*12,w=h*(.18+r()*.055),rot=r()*TAU;
     const tint=[0x526947,0x60764f,0x708057,0x4c6548,0x758256][Math.floor(r()*5)];
     if(hash(n+cx*149,cz,41)> (size<=160?1:size<=320?.42:.12))continue;
     trees.push({p:V(x-x0,y-.5,z-z0),s:[w,h,w],rot:[0,rot,0],c:tint});
    }
   }
  if(trees.length)group.add(instance(farPineGeo,farPineMat,trees));
 }
 addTileLakes(group,x0,z0,size);terrainGroup.add(group);
 return {group,geo,releases,obstacles,lod:0};
}
function makeRoadSegment(edge,part){
 const center=edge.at((part+.5)/12),ox=center.x,oz=center.z;
 const pos=[],uv=[],idx=[],W=8,N=32;
 for(let i=0;i<=N;i++){
  const t=(part+i/N)/12,p=edge.at(t),nx=-p.tz,nz=p.tx;
  for(let b=0;b<=W;b++){
   const u=b/W,d=(u*2-1)*4.6,xx=p.x+nx*d,zz=p.z+nz*d;
   pos.push(xx-ox,height(xx,zz)+.16,zz-oz);uv.push(u,t*160);
   if(i<N&&b<W){const a=i*(W+1)+b,c=a+W+1;idx.push(a,a+1,c,a+1,c+1,c)}
  }
 }
 const g=new THREE.BufferGeometry();g.setIndex(idx);g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();
 const bedPos=[],bedIdx=[];
 for(let i=0;i<=N;i++){
  const p=edge.at((part+i/N)/12),nx=-p.tz,nz=p.tx;
  for(const d of [-5.75,5.75]){
   const xx=p.x+nx*d,zz=p.z+nz*d,yy=height(xx,zz)+.055;
   bedPos.push(xx-ox,yy,zz-oz,xx-ox,yy-.18,zz-oz);
  }
  if(i<N){const a=i*4,b=a+4;bedIdx.push(a,a+2,b,a+2,b+2,b,a+2,a+3,b+2,a+3,b+3,b+2,a+1,b+1,a+3,b+1,b+3,a+3)}
 }
 const bg=new THREE.BufferGeometry();bg.setIndex(bedIdx);bg.setAttribute('position',new THREE.Float32BufferAttribute(bedPos,3));bg.computeVertexNormals();
 const group=new THREE.Group();group.position.set(ox,0,oz);
 const bed=new THREE.Mesh(bg,shoulderMat),road=new THREE.Mesh(g,edge.paved?pavedRoadMat:roadMat);bed.receiveShadow=road.receiveShadow=true;
 group.add(bed,road);terrainGroup.add(group);return group;
}
function updateRoadSegments(x,z){
 const wanted=new Set(),edges=roadNetwork.edgesInBounds(x-460,z-460,x+460,z+460);
 for(const edge of edges)for(let part=0;part<12;part++){
  const p=edge.at((part+.5)/12);if(Math.hypot(p.x-x,p.z-z)>400)continue;
  const key=edge.key+','+part;wanted.add(key);
  if(!roads.has(key))roads.set(key,makeRoadSegment(edge,part));
 }
 for(const [key,m] of roads)if(!wanted.has(key)){
  terrainGroup.remove(m);m.traverse(o=>{if(o.isMesh)o.geometry.dispose()});roads.delete(key);
 }
}
const worldTiles=new Map();let worldPending=[],worldWanted=null,worldCommitPending=false,initialWorldStreaming=true;
function selectWorldTiles(x,z){
 const wanted=new Map(),root=1280,radius=5100;
 function visit(x0,z0,size){
  const dx=Math.max(x0-x,0,x-(x0+size)),dz=Math.max(z0-z,0,z-(z0+size)),d=Math.hypot(dx,dz);
  if(d>radius)return;
  if(size>CH&&d<size*.83){
   const h=size/2;for(let i=0;i<2;i++)for(let j=0;j<2;j++)visit(x0+i*h,z0+j*h,h);return;
  }
  const key=size+','+x0+','+z0;wanted.set(key,{key,x0,z0,size,d});
 }
 const ix=Math.floor(x/root),iz=Math.floor(z/root),n=Math.ceil(radius/root)+1;
 for(let i=ix-n;i<=ix+n;i++)for(let j=iz-n;j<=iz+n;j++)visit(i*root,j*root,root);
 return wanted;
}
// Interpolate the same triangles that are actually visible. Distant terrain
// tiles are coarser than the analytical height field, especially on cliffs.
function renderedGround(x,z){
 for(const size of [80,160,320,640,1280]){
  const x0=Math.floor(x/size)*size,z0=Math.floor(z/size)*size;
  const tile=worldTiles.get(size+','+x0+','+z0);
  if(!tile||!tile.group.visible)continue;
  const n=size===CH?40:24,step=size/n;
  const fx=clamp((x-x0)/step,0,n-1e-7),fz=clamp((z-z0)/step,0,n-1e-7);
  const i=Math.floor(fx),j=Math.floor(fz),u=fx-i,v=fz-j,k=j*(n+1)+i;
  const a=tile.geo.attributes.position,h00=a.getY(k),h10=a.getY(k+1),h01=a.getY(k+n+1),h11=a.getY(k+n+2);
  return u+v<=1?h00+(h10-h00)*u+(h01-h00)*v:h11+(h01-h11)*(1-u)+(h10-h11)*(1-v);
 }
 return height(x,z);
}
function snapRoadsToTerrain(){
 for(const group of roads.values())for(const mesh of group.children){
  const a=mesh.geometry.attributes.position,bed=mesh===group.children[0];
  for(let i=0;i<a.count;i++){
   const x=a.getX(i)+group.position.x,z=a.getZ(i)+group.position.z;
   a.setY(i,renderedGround(x,z)+(bed ? .055-(i%2)*.18 : .16));
  }
  a.needsUpdate=true;mesh.geometry.computeVertexNormals();mesh.geometry.computeBoundingSphere();
 }
}
function updateChunks(x,z,immediate=false){
 const cx=Math.floor(x/CH),cz=Math.floor(z/CH);
 if(cx!==lastChunkX||cz!==lastChunkZ||!worldWanted){
  lastChunkX=cx;lastChunkZ=cz;worldCommitPending=true;worldWanted=selectWorldTiles((cx+.5)*CH,(cz+.5)*CH);
  // Keep the previous set visible until every replacement is ready.
  for(const [key,tile] of worldTiles)if(!worldWanted.has(key)&&!tile.group.visible){
   disposeChunk(tile);worldTiles.delete(key);
  }
  worldPending=[...worldWanted.values()].filter(t=>!worldTiles.has(t.key)).sort((a,b)=>a.d-b.d);
  updateRoadSegments(x,z);
 }
 const limit=immediate?Infinity:1,start=performance.now();let count=0;
 while(worldPending.length&&count<limit&&(immediate||count===0||performance.now()-start<4)){
  const t=worldPending.shift();
  const tile=t.size===CH?makeChunk(t.x0/CH,t.z0/CH):makeDistantTile(t.x0,t.z0,t.size);
  tile.group.visible=initialWorldStreaming;worldTiles.set(t.key,tile);count++;
  if(initialWorldStreaming&&t.size===CH)chunks.set(t.x0/CH+','+t.z0/CH,tile);
 }
 if(!worldPending.length&&worldCommitPending){
  worldCommitPending=false;initialWorldStreaming=false;chunks.clear();
  for(const [key,tile] of worldTiles){
   if(worldWanted.has(key)){
    tile.group.visible=true;
    const parts=key.split(',').map(Number);
    if(parts[0]===CH)chunks.set(parts[1]/CH+','+parts[2]/CH,tile);
   }else{disposeChunk(tile);worldTiles.delete(key)}
  }
  snapRoadsToTerrain();
 }
}

const broadleafGeometry=(()=>{
 const r=rng(6127),pieces=[];
 function piece(geo,pos,scale,color,quat=new THREE.Quaternion()){
  const g=geo.index?geo.toNonIndexed():geo.clone();
  g.applyMatrix4(new THREE.Matrix4().compose(pos,quat,scale));
  const c=new THREE.Color(color),v=new Float32Array(g.attributes.position.count*3);
  for(let i=0;i<v.length;i+=3){v[i]=c.r;v[i+1]=c.g;v[i+2]=c.b}
  g.setAttribute('color',new THREE.BufferAttribute(v,3));pieces.push(g);
 }
 const leaf=new THREE.IcosahedronGeometry(1,1),branch=new THREE.CylinderGeometry(.025,.06,1,7).toNonIndexed();
 for(let i=0;i<11;i++){
  const a=i*2.39996,rad=.35+r()*.43,y=.56+r()*.30;
  const end=V(Math.cos(a)*rad,y,Math.sin(a)*rad),base=V(0,.32+r()*.13,0);
  const d=end.clone().sub(base),q=new THREE.Quaternion().setFromUnitVectors(V(0,1,0),d.clone().normalize());
  piece(branch,base.clone().lerp(end,.5),V(1,d.length(),1),0x65513b,q);
  for(let j=0;j<3;j++){
   const p=end.clone().add(V((r()-.5)*.32,(r()-.5)*.10,(r()-.5)*.32));
   piece(leaf,p,V(.27+r()*.15,.07+r()*.07,.27+r()*.15),[0x576d3b,0x647947,0x75834c][Math.floor(r()*3)]);
  }
 }
 piece(leaf,V(0,.91,0),V(.38,.12,.38),0x70814a);
 return mergeGeometries(pieces);
})();
const broadleafMaterial=std(0xffffff,{vertexColors:true,roughness:1});
function makeChunk(cx,cz){
 let x0=cx*CH,z0=cz*CH,geo=buildLandGeometry(x0,z0,CH,40);
 instanceOrigin=V(x0,0,z0);
 let group=new THREE.Group(),land=new THREE.Mesh(geo,terrainMat);
 group.position.set(x0,0,z0);land.receiveShadow=true;group.add(land);
 let lod=forestLOD(cx,cz),nearForest=lod===2;
 let seed=(Math.imul(cx,73856093)^Math.imul(cz,19349663)^9843)>>>0,r=rng(seed),trunks=[],crowns=[],sprays=[],treesForAssets=[],broadleafTrees=[],rocks=[],tufts=[],meadow=[],contacts=[],obstacles=[],releases=[];
 for(let i=0;i<145;i++){
  let x=x0+r()*CH,z=z0+r()*CH,y=height(x,z),d=roadDistance(x,z),l=lakeInfo(x,z);
  if(d<8||Math.hypot(x-9,z-3)<25||Math.hypot(x-l.x,z-l.z)<l.r*1.12||y>120)continue;
  if(noise(x*.035,z*.035)<.26)continue;
  let h=6.5+r()*12,w=h*(.18+r()*.055),rot=r()*TAU;
  treesForAssets.push({p:V(x,y,z),s:[w,h,w],rot:[0,rot,0]});
  trunks.push({p:V(x,y+h*.46,z),s:[h*.095,h*.92,h*.095],rot:[0,rot,0]});
  if(nearForest){
   let dx=(height(x+.5,z)-height(x-.5,z)),dz=(height(x,z+.5)-height(x,z-.5));
   let q=new THREE.Quaternion().setFromUnitVectors(V(0,1,0),V(-dx,1,-dz).normalize());
   let e=new THREE.Euler().setFromQuaternion(q);
   contacts.push({p:V(x,y+.10,z),s:[w*2.8,1,w*2.8],rot:[e.x,e.y,e.z]});
  }
  let tint=[0x526947,0x60764f,0x708057,0x4c6548,0x758256][Math.floor(r()*5)];
  if(nearForest&&hash(Math.floor(x),Math.floor(z),819)<.23){
   broadleafTrees.push({p:V(x,y,z),s:[w,h,w],rot:[0,rot,0]});
  }else if(nearForest){sprays.push({p:V(x,y,z),s:[w,h,w],rot:[0,rot,0],c:tint});
   crowns.push({p:V(x,y,z),s:[w*.55,h*.96,w*.55],rot:[0,rot+.34,0],c:tint});}
  else crowns.push({p:V(x,y,z),s:[w,h,w],rot:[0,rot,0],c:tint});
  // Keep the collision proxy at the trunk instead of treating foliage as a
  // solid wall. The radius follows the actual generated trunk scale.
  obstacles.push({x,z,r:Math.max(.42,h*.04),kind:'tree'});

 }
 for(let i=0;i<44;i++){let x=x0+r()*CH,z=z0+r()*CH;if(roadDistance(x,z)<4.8||Math.hypot(x-9,z-3)<16)continue;let a=.18+Math.pow(r(),3)*1.7;rocks.push({p:V(x,height(x,z)+a*.22,z),s:[a*(.8+r()),a*.65,a],rot:[r()*.4,r()*TAU,r()*.3]});if(a>.65){
   obstacles.push({x,z,r:a*.7});
   contacts.push({p:V(x,height(x,z)+.08,z),s:[a*3.5,1,a*2.9],rot:[0,0,0]});
  }}
 for(let i=0;i<0;i++){let x=x0+r()*CH,z=z0+r()*CH;if(roadDistance(x,z)<4.5)continue;tufts.push({p:V(x,height(x,z)+.11,z),s:[.20+r()*.38,.18+r()*.48,.20+r()*.38],rot:[0,r()*TAU,0],c:[0x73864b,0x8b8954,0x697c42,0x9b905d][Math.floor(r()*4)]})}
 
 if(nearForest)for(let i=0;i<350;i++){
  let x=x0+r()*CH,z=z0+r()*CH,y=height(x,z),d=roadDistance(x,z),l=lakeInfo(x,z);
  if(d<4.6||Math.hypot(x-l.x,z-l.z)<l.r*.96||y>105||noise(x*.17,z*.17)<.34)continue;
  let h=.15+r()*.35,w=.38+r()*.5;
  meadow.push({p:V(x,y+.005,z),s:[w,h,w],rot:[0,r()*TAU,0],
    c:[0x718b49,0x879653,0x9b985d,0x637c40,0x79864a][Math.floor(r()*5)]});
 }
 if(nearForest){
  const rr=rng((Math.imul(cx,63157)^Math.imul(cz,7919)^56721)>>>0),blades=[];
  const campChunk=Math.hypot(x0+CH/2-9,z0+CH/2-3)<CH*.72+38;
  const count=campChunk?19000:420;
  for(let i=0;i<count;i++){
   const x=x0+rr()*CH,z=z0+rr()*CH,d=roadDistance(x,z),l=lakeInfo(x,z);
   if(d<4.65||Math.hypot(x-l.x,z-l.z)<l.r||(!campChunk&&noise(x*.19,z*.19)<.34))continue;
   if(campChunk&&Math.hypot(x-9,z-3)>38&&rr()>.055)continue;
   if(noise(x*.28+4,z*.28)<.28)continue;
   const campDist=Math.hypot((x-9)*.80,z-3);
   if(campDist<14&&rr()<.88*(1-campDist/18))continue;
   const k=.62+rr()*.72;
   blades.push({p:V(x,height(x,z)+.015,z),s:[k,k*(.68+rr()*.5),k],rot:[0,rr()*TAU,0]});
  }
  if(blades.length)group.add(markRenderDetail(instance(naturalGrassGeo,naturalGrassMat,blades),'grass'));
  if(campChunk){
   const stones=[];
   for(let i=0;i<6500;i++){
    const x=x0+rr()*CH,z=z0+rr()*CH,d=Math.hypot((x-9)*.80,z-3);
    if(d>18||rr()>1-smooth(9,18,d))continue;
    const k=.016+rr()**2*.075;
    stones.push({p:V(x,height(x,z)+.005,z),s:[k,k*(.28+rr()*.28),k*(.62+rr()*.45)],rot:[0,rr()*TAU,0]});
   }
   if(stones.length)group.add(markRenderDetail(instance(pebbleGeo,pebbleMat,stones),'detail'));
  }
 }
 if(contacts.length){let ao=instance(contactGeo,contactMat,contacts);ao.renderOrder=1;group.add(ao)}
 if(broadleafTrees.length)group.add(markRenderDetail(instance(broadleafGeometry,broadleafMaterial,broadleafTrees),'broadleaf'));
 let treeFallback=[];
 if(trunks.length){let m=instance(trunkGeo,bark,trunks);group.add(m);treeFallback.push(m)}
 if(crowns.length){let m=instance(farPineGeo,farPineMat,crowns);if(nearForest)markRenderDetail(m,'innerCrowns');m.castShadow=Math.hypot(cx-lastChunkX,cz-lastChunkZ)<1.5;group.add(m);treeFallback.push(m)}
 if(sprays.length){let m=markRenderDetail(instance(pineSprayGeo,sprayMat,sprays),'sprays');m.castShadow=Math.hypot(cx-lastChunkX,cz-lastChunkZ)<1.5;group.add(m);treeFallback.push(m)}
 if(treesForAssets.length)releases.push(assets.bindInstances('pine',group,treeFallback,treesForAssets.map(it=>({...it,p:it.p.clone().sub(instanceOrigin)})),[2,1,2]));
 if(rocks.length){let m=instance(rockGeo,graniteMat,rocks);group.add(m);
  releases.push(assets.bindInstances('granite',group,[m],rocks.map(it=>({...it,p:it.p.clone().sub(instanceOrigin)})),[2,2,2]));}
 
 if(nearForest){
  let ferns=[],twigs=[],pebbles=[],shrubs=[];
  for(let i=0;i<95;i++){
   let x=x0+r()*CH,z=z0+r()*CH;if(roadDistance(x,z)<5.5)continue;
   let y=height(x,z),k=.55+r()*.55;
   ferns.push({p:V(x,y+.01,z),s:[k,k,k],rot:[0,r()*TAU,0]});
  }
  for(let i=0;i<180;i++){
   let z=z0+r()*CH,x=x0+r()*CH;
   if(i<90){const p=roadNetwork.nearby(x,z),off=(r()-.5)*11;if(p){x=p.x-p.tz*off;z=p.z+p.tx*off}}
   let y=height(x,z);
   let k=.035+r()*.10;pebbles.push({p:V(x,y+.015,z),s:[k,k*.48,k*.76],rot:[0,r()*TAU,0]});
   if(i<80)twigs.push({p:V(x,y+.035,z),s:[.18+r()*.46,1,1],rot:[0,r()*TAU,0]});
  }
  for(let i=0;i<95;i++){
   let x=x0+r()*CH,z=z0+r()*CH,l=lakeInfo(x,z);
   if(roadDistance(x,z)<6.5||Math.hypot(x-9,z-3)<17||Math.hypot(x-l.x,z-l.z)<l.r||noise(x*.11,z*.11)<.42)continue;
   let k=.60+r()*.85;
   shrubs.push({p:V(x,height(x,z)-.025,z),s:[k,k,k],rot:[0,r()*TAU,0]});
  }
  group.add(...[instance(fernGeo,fernMat,ferns),instance(twigGeo,twigMat,twigs),
   instance(pebbleGeo,pebbleMat,pebbles),instance(shrubGeo,shrubMat,shrubs)].map(m=>markRenderDetail(m,'detail')));
 }
 addTileLakes(group,x0,z0,CH);
 terrainGroup.add(group);instanceOrigin=null;return {group,obstacles,geo,releases,lod};
}

function makeGrass(){
 let p=[],r=rng(639);
 for(let k=0;k<25;k++){
  let a=r()*TAU,x=Math.cos(a)*r()*.30,z=Math.sin(a)*r()*.30,dx=Math.cos(a)*.018,dz=Math.sin(a)*.018;
  let h=.36+r()*.62,tx=x*1.65,tz=z*1.65;
  p.push(x-dz,-.15,z+dx,x+dz,-.15,z-dx,x+dx*.6,h*.55,z+dz*.6,
         x+dz,-.15,z-dx,x-dz,-.15,z+dx,x+dx*.6,h*.55,z+dz*.6,
         x-dz,-.15,z+dx,x+dx*.6,h*.55,z+dz*.6,tx,h,tz,
         x+dz,-.15,z-dx,tx,h,tz,x+dx*.6,h*.55,z+dz*.6);
 }
 let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.computeVertexNormals();return g;
}
const grassGeo=makeGrass();let lastChunkX=1e9,lastChunkZ=1e9;
function forestLOD(cx,cz){return 2}
function disposeChunk(c){
 c.releases.forEach(release=>release());terrainGroup.remove(c.group);
 c.group.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.userData.waterSurface)cinematicWaterSurfaces.delete(o)});c.geo.dispose();
}

// Reusable geometry and materials keep the handmade scene inexpensive to render.
const boxCache=new Map(),sphereGeo=new THREE.SphereGeometry(1,16,12);
function boxGeo(w,h,d,r=0){let key=[w,h,d,r].join('/');if(!boxCache.has(key))boxCache.set(key,r>0?new RoundedBoxGeometry(w,h,d,2,Math.min(r,w/2,h/2,d/2)):new THREE.BoxGeometry(w,h,d));return boxCache.get(key)}
function addMesh(parent,geo,mat,x=0,y=0,z=0,shadow=true){let m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=shadow;m.receiveShadow=true;parent.add(m);return m}
// Merge rigid pieces in the same coordinate space. Animated joints, transparent
// surfaces and named parts stay separate.
function mergeRigidMeshes(parent,objects){
 let groups=new Map(),out=[];
 for(let o of objects){
  if(!o.isMesh||o.isInstancedMesh||Array.isArray(o.material)||o.material.transparent||o.name){out.push(o);continue}
  let key=o.material.uuid+'/'+o.castShadow+'/'+o.receiveShadow+'/'+o.renderOrder;
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(o);
 }
 for(let parts of groups.values()){
  if(parts.length<2){out.push(...parts);continue}
  let geos=[];
  for(let o of parts){
   o.updateMatrix();let g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
   for(let name of Object.keys(g.attributes))if(!['position','normal','uv'].includes(name))g.deleteAttribute(name);
   if(!g.attributes.normal)g.computeVertexNormals();
   if(!g.attributes.uv)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
   g.applyMatrix4(o.matrix);geos.push(g);
  }
  let merged=mergeGeometries(geos,false);geos.forEach(g=>g.dispose());
  if(!merged){out.push(...parts);continue}
  let first=parts[0],m=new THREE.Mesh(merged,first.material);
  m.castShadow=first.castShadow;m.receiveShadow=first.receiveShadow;m.renderOrder=first.renderOrder;
  parts.forEach(o=>parent.remove(o));parent.add(m);out.push(m);
 }
 return out;
}
function box(p,w,h,d,x,y,z,m,r=0){return addMesh(p,boxGeo(w,h,d,r),m,x,y,z)}
function ball(p,x,y,z,a,b,c,m){let o=addMesh(p,sphereGeo,m,x,y,z);o.scale.set(a,b,c);return o}
function cylinder(p,rt,rb,h,x,y,z,m,n=12){return addMesh(p,new THREE.CylinderGeometry(rt,rb,h,n),m,x,y,z)}
function rod(p,a,b,r,m){let delta=b.clone().sub(a),o=cylinder(p,r,r,delta.length(),...(a.clone().add(b).multiplyScalar(.5).toArray()),m,8);o.quaternion.setFromUnitVectors(V(0,1,0),delta.normalize());return o}
const metal=std(0xa7aaa1,{metalness:.75,roughness:.27}),dark=std(0x242924,{roughness:.7}),rubber=std(0x222320,{roughness:.94,map:grain}),
 trim=std(0x344b3d,{metalness:.25,roughness:.38}),cream=std(0xd7c9a8,{metalness:.24,roughness:.35}),
 woodMat=std(0xb28756,{map:wood,roughness:.64}),fabricMat=std(0x87866b,{map:fabric,roughness:1}),
 glass=withHeightHaze(new THREE.MeshPhysicalMaterial({color:0x78969b,metalness:.18,roughness:.11,
 clearcoat:1,clearcoatRoughness:.08,transparent:true,opacity:.32,depthWrite:false,side:THREE.DoubleSide})),
 lamp=std(0xffd99b,{emissive:0xffa443,emissiveIntensity:1.8}), redLamp=std(0xa92c1d,{emissive:0xaa1408,emissiveIntensity:.6}),
 solar=std(0x273e52,{metalness:.55,roughness:.22}),bedMat=std(0xa5ad8d,{map:fabric});
let rvRoot=new THREE.Group(),bodyRoot=new THREE.Group(),wheelRoot=new THREE.Group();
const RV_SCALE=1.18;
rvRoot.scale.setScalar(RV_SCALE);
scene.add(rvRoot);rvRoot.add(bodyRoot,wheelRoot);
let rvState={x:8,z:0,y:0,yaw:0,speed:0,side:0,roll:0,pitch:0,rollVel:0,tipSide:0,tipTime:0,steer:0,gear:'4H',diff:false,health:100,fuel:100,water:100,battery:100,damage:0,door:false,awning:false,jacks:false,lights:true,highBeam:false,cabinLights:true,tv:0,tvYoutubeId:'',radio:0,radioFuse:true,roofLights:true,awningLights:true,fireplace:false,sofaBed:false,type:'Overland',paint:0xd7c8ac,trim:0x76543e,tires:0,roof:true,driver:null};
let doorPivot,awningGroup,steeringWheel=null,awningLights=[],headLights=[],rearLights=[],cabinLights=[],wheelParts=[],jackGroups=[],tvScreen,tvLight,paintMat=withHeightHaze(new THREE.MeshPhysicalMaterial({color:rvState.paint,metalness:.22,roughness:.32,clearcoat:.8,clearcoatRoughness:.22})),trimMat=std(rvState.trim,{metalness:.25,roughness:.38});

const dirtDecal=textureCanvas(512,(ctx,n)=>{
 let r=rng(3336);ctx.clearRect(0,0,n,n);
 for(let i=0;i<14000;i++){
  let x=r()*n,y=n*(.18+.82*Math.pow(r(),.32)),a=(y/n)*(.3+r()*3.6);
  ctx.fillStyle=r()>.5?'#64503a':'#8b7659';ctx.globalAlpha=.08+r()*.38;
  ctx.beginPath();ctx.ellipse(x,y,a*(.6+r()*2),a*(.25+r()*.5),r()*.5,0,TAU);ctx.fill();
 }ctx.globalAlpha=1;
});
const dirtDecalMat=new THREE.MeshStandardMaterial({map:dirtDecal,transparent:true,opacity:.70,roughness:1,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,side:THREE.DoubleSide});
function badgeTexture(){
 let c=document.createElement('canvas');c.width=512;c.height=96;let x=c.getContext('2d');
 x.clearRect(0,0,512,96);x.fillStyle='#293b31';x.beginPath();x.moveTo(8,75);x.lineTo(42,13);x.lineTo(66,53);x.lineTo(80,28);x.lineTo(108,75);x.fill();
 x.font='bold 44px sans-serif';x.fillText('TRAILFARER',120,59);x.font='bold 15px sans-serif';x.fillText('OVERLAND  /  4X4',122,82);
 let t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
}
const badgeMat=new THREE.MeshStandardMaterial({map:badgeTexture(),transparent:true,roughness:.65,depthWrite:false,side:THREE.DoubleSide});
bindPBR('rv_wood',woodMat);
// Procedural PBR library, embedded so the game remains a single offline file.
const {ProceduralTextures,applyAntiTilingShader,tileNoise,tileFbm,tileWorley,makeDerivedMaps}=(()=>{
/**
 * Procedural PBR textures for Three.js. No image files or package imports.
 * Supply the application's THREE namespace and WebGLRenderer to the constructor.
 *
 * Maps in a bundle are shared by the cache. Treat them as read-only, or clone
 * textures before changing their transforms. Call disposeAll() after removing
 * all materials that use these textures.
 */
const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
const fract = x => x - Math.floor(x);
const wrapIndex = (i, period) => ((i % period) + period) % period;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);

function hash(x, y, seed) {
  let h = Math.imul(x | 0, 0x1f123bb5) ^ Math.imul(y | 0, 0x5f356495) ^ (seed | 0);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function randomGenerator(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Periodic gradient-smoothed value noise. Periods must be positive integers. */
function tileNoise(u, v, periodX, periodY = periodX, seed = 0) {
  const x = u * periodX, y = v * periodY;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = fade(x - ix), fy = fade(y - iy);
  const x0 = wrapIndex(ix, periodX), x1 = wrapIndex(ix + 1, periodX);
  const y0 = wrapIndex(iy, periodY), y1 = wrapIndex(iy + 1, periodY);
  return mix(
    mix(hash(x0, y0, seed), hash(x1, y0, seed), fx),
    mix(hash(x0, y1, seed), hash(x1, y1, seed), fx), fy
  );
}

/** Periodic fractal Brownian motion with integer octave frequencies. */
function tileFbm(u, v, frequency, seed = 0, octaves = 4) {
  let sum = 0, amplitude = 1, weight = 0, f = frequency;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, f, f, seed + i * 1013) * amplitude;
    weight += amplitude;
    amplitude *= 0.5;
    f *= 2;
  }
  return sum / Math.max(weight, 1e-9);
}

/** Periodic squared ridges, with each octave modulated by the preceding ridge. */
function tileRidged(u, v, frequency, seed = 0, octaves = 4) {
  let sum = 0, weight = 1, amplitude = 1, total = 0, f = frequency;
  for (let i = 0; i < octaves; i++) {
    let ridge = 1 - Math.abs(2 * tileNoise(u, v, f, f, seed + i * 1013) - 1);
    ridge *= ridge;
    sum += ridge * amplitude * weight;
    total += amplitude;
    weight = clamp(ridge * 1.8);
    amplitude *= 0.5;
    f *= 2;
  }
  return sum / Math.max(total, 1e-9);
}

/**
 * Periodic Worley F1, F2 and cell identity. An optional output object avoids
 * allocation in pixel loops. Distances are in cell units.
 */
function tileWorley(u, v, periodX, periodY = periodX, seed = 0, out = {}) {
  const x = u * periodX, y = v * periodY;
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  let f1 = Infinity, f2 = Infinity, id = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const cy = wrapIndex(iy + dy, periodY);
    for (let dx = -1; dx <= 1; dx++) {
      const cx = wrapIndex(ix + dx, periodX);
      const h = hash(cx, cy, seed);
      const j = hash(cx, cy, seed ^ 0x68bc21eb);
      const vx = dx + 0.12 + h * 0.76 - fx;
      const vy = dy + 0.12 + j * 0.76 - fy;
      const d = vx * vx + vy * vy;
      if (d < f1) {
        f2 = f1; f1 = d;
        id = hash(cx, cy, seed ^ 0x9e3779b9);
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  out.f1 = Math.sqrt(f1);
  out.f2 = Math.sqrt(f2);
  out.id = id;
  return out;
}

function color(out, a, b, t) {
  t = clamp(t);
  out.r = mix(a[0], b[0], t);
  out.g = mix(a[1], b[1], t);
  out.b = mix(a[2], b[2], t);
}
function tint(out, c, t) {
  t = clamp(t);
  out.r = mix(out.r, c[0], t);
  out.g = mix(out.g, c[1], t);
  out.b = mix(out.b, c[2], t);
}
function byte(v) { return Math.round(clamp(v, 0, 255)); }
function scaledColor(out, k) {
  out.r *= k; out.g *= k; out.b *= k;
}

function dirtSampler(c) {
  const s = c.seed, cell = {};
  const dry = [133, 108, 76], wet = [66, 53, 39];
  const gravel = [157, 145, 124], darkStone = [89, 81, 68];
  return (u, v, x, y, o) => {
    const macro = tileFbm(u, v, 4, s, 4);
    const fine = tileNoise(u, v, 128, 128, s + 11);
    const warp = (tileNoise(u, v, 4, 8, s + 7) - 0.5) * 0.055;
    const r1 = 1 - smooth(0.08, 0.40, Math.abs(Math.sin(Math.PI * (u - 0.28 + warp))));
    const r2 = 1 - smooth(0.08, 0.40, Math.abs(Math.sin(Math.PI * (u - 0.72 + warp))));
    const rut = Math.max(r1, r2);
    const damp = clamp((0.56 - macro) * 2.4 + rut * 0.34) * c.wetness;
    tileWorley(u + warp * 0.18, v, 54, 54, s + 21, cell);
    const pebble = (1 - smooth(0.14, 0.43, cell.f1)) * smooth(0.23, 0.48, cell.id);
    color(o, dry, wet, damp);
    scaledColor(o, 0.79 + macro * 0.28 + fine * 0.13 - rut * 0.08);
    tint(o, cell.id > 0.63 ? gravel : darkStone, pebble * 0.88);
    o.h = clamp(0.29 + macro * 0.22 + fine * 0.11 + pebble * 0.30 - rut * 0.10);
    o.rough = clamp(0.89 - damp * 0.52 + pebble * 0.05);
  };
}

function mossSampler(c) {
  const s = c.seed;
  const soil = [89, 72, 46], moss = [100, 121, 58], dry = [146, 132, 75];
  return (u, v, x, y, o) => {
    const macro = tileFbm(u, v, 4, s, 4);
    const mid = tileFbm(u, v, 18, s + 33, 3);
    const fine = tileNoise(u, v, 128, 128, s + 9);
    const green = smooth(0.32, 0.64, macro * 0.75 + mid * 0.25);
    color(o, soil, moss, green);
    tint(o, dry, smooth(0.66, 0.9, mid) * 0.38);
    scaledColor(o, 0.78 + fine * 0.24 + mid * 0.12);
    o.h = clamp(0.19 + macro * 0.24 + mid * 0.25 + fine * 0.18 + green * 0.09);
    o.rough = clamp(0.88 + fine * 0.09 - (1 - green) * 0.12);
  };
}

function graniteSampler(c) {
  const s = c.seed, cell = {};
  const dark = [48, 49, 46], rock = [113, 111, 102];
  const quartz = [177, 169, 151], lichen = [91, 106, 59];
  return (u, v, x, y, o) => {
    const warp = (tileFbm(u, v, 4, s, 3) - 0.5) * 0.08;
    const ridge = tileRidged(u + warp, v, 7, s + 11, 3);
    const grain = tileNoise(u, v, 128, 128, s + 20);
    const speck = hash(x, y, s + 91);
    tileWorley(u + warp, v - warp * 0.35, 12, 17, s + 45, cell);
    const crack = 1 - smooth(0.015, 0.075, cell.f2 - cell.f1);
    const strata = 0.5 + 0.5 * Math.sin(TAU * (v * 11 + warp * 6));
    color(o, dark, rock, clamp(0.22 + ridge * 0.60 + strata * 0.12));
    tint(o, quartz, smooth(0.74, 0.96, grain * 0.6 + speck * 0.4) * 0.85);
    tint(o, dark, crack * 0.80);
    const moss = smooth(0.52, 0.75, tileFbm(u, v, 5, s + 79, 3)) * c.moss;
    tint(o, lichen, moss);
    o.h = clamp(0.22 + ridge * 0.40 + strata * 0.07 + grain * 0.17
      + speck * 0.05 - crack * 0.23 + moss * 0.06);
    o.rough = clamp(0.77 + grain * 0.13 + crack * 0.10);
  };
}

function barkSampler(c) {
  const s = c.seed, cell = {};
  const fissure = [52, 34, 25], plate = [133, 80, 47], lichen = [143, 148, 106];
  return (u, v, x, y, o) => {
    const warp = (tileNoise(u, v, 8, 8, s + 4) - 0.5) * 0.026;
    tileWorley(u + warp, v, 36, 8, s, cell);
    const split = 1 - smooth(0.025, 0.17, cell.f2 - cell.f1);
    const ridge = 0.5 + 0.5 * Math.sin(TAU * (u * 44 + warp * 24));
    const grain = tileNoise(u, v, 128, 32, s + 9);
    color(o, fissure, plate, clamp(0.28 + cell.id * 0.38 + ridge * 0.18 + grain * 0.16));
    tint(o, fissure, split * 0.90);
    const spot = smooth(0.68, 0.83, tileFbm(u, v, 9, s + 29, 3));
    tint(o, lichen, spot * 0.75);
    o.h = clamp(0.27 + cell.id * 0.16 + ridge * 0.10 + grain * 0.16 - split * 0.23);
    o.rough = clamp(0.86 + split * 0.10 + grain * 0.04);
  };
}

function bedlinerSampler(c) {
  const s = c.seed, low = [24, 26, 25], high = [54, 57, 55];
  return (u, v, x, y, o) => {
    const grain = tileNoise(u, v, 128, 128, s);
    const grit = hash(x, y, s + 13);
    const stipple = smooth(0.30, 0.78, grain * 0.78 + grit * 0.22);
    const broad = tileNoise(u, v, 8, 8, s + 4);
    color(o, low, high, 0.18 + stipple * 0.68 + broad * 0.12);
    o.h = clamp(0.23 + stipple * 0.54 + grit * 0.12 + broad * 0.05);
    o.rough = clamp(0.78 + stipple * 0.12, 0.78, 0.92);
    o.metal = 0.025 + grit * 0.025;
  };
}

function woodSampler(c) {
  const s = c.seed;
  const dark = c.wood === 'oak' ? [105, 66, 32] : [64, 35, 20];
  const light = c.wood === 'oak' ? [203, 155, 93] : [151, 91, 49];
  return (u, v, x, y, o) => {
    const plank = Math.floor(u * 8) % 8;
    const edge = Math.min(fract(u * 8), 1 - fract(u * 8));
    const seam = 1 - smooth(0.006, 0.026, edge);
    const warp = tileNoise(u, v, 4, 8, s) * 1.4
      + tileNoise(u, v, 12, 6, s + 13) * 0.42;
    const fibers = 0.5 + 0.5 * Math.sin(TAU * (u * 94 + warp * 2.2));
    const rings = 0.5 + 0.5 * Math.sin(TAU * (u * 19 + warp * 0.9));
    const pores = tileNoise(u, v, 128, 32, s + 35);
    const board = hash(plank, 0, s + 17);
    color(o, dark, light, clamp(0.27 + board * 0.20 + rings * 0.23 + fibers * 0.13 + pores * 0.12));
    tint(o, dark, seam * 0.88);
    o.h = clamp(0.44 + fibers * 0.06 + rings * 0.06 + pores * 0.06 - seam * 0.31);
    o.rough = clamp(0.35 + pores * 0.10 + seam * 0.10, 0.35, 0.55);
  };
}

function roundedRect(x, y, halfX, halfY, radius) {
  const qx = Math.abs(x) - halfX + radius;
  const qy = Math.abs(y) - halfY + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
    + Math.min(Math.max(qx, qy), 0) - radius;
}

function tireSampler(c) {
  const s = c.seed, rubber = [28, 29, 27], dust = [75, 67, 53];
  return (u, v, x, y, o) => {
    const lane = Math.min(4, Math.floor(u * 5));
    const lx = fract(u * 5) - 0.5;
    const rowPos = v * 12 + (lane % 2) * 0.5 + lx * (lane < 2 ? 0.45 : -0.45);
    const ly = fract(rowPos) - 0.5;
    const d = roundedRect(lx, ly, 0.385, 0.35, 0.11);
    const shoulder = smooth(0.08, 0.17, u) * (1 - smooth(0.83, 0.92, u));
    const lug = (1 - smooth(-0.035, 0.045, d)) * shoulder;
    const rib = (0.5 + 0.5 * Math.cos(TAU * v * 72)) * (1 - shoulder);
    const grain = tileNoise(u, v, 128, 128, s);
    const dirt = (1 - lug) * (0.20 + tileNoise(u, v, 24, 24, s + 11) * 0.55);
    color(o, rubber, dust, dirt);
    scaledColor(o, 0.82 + grain * 0.20 + lug * 0.16);
    o.h = clamp(0.17 + lug * 0.60 + rib * 0.16 + grain * 0.07);
    o.rough = clamp(0.84 + grain * 0.035 + dirt * 0.025, 0.82, 0.92);
  };
}

function fabricSampler(c, size) {
  const s = c.seed, threads = Math.min(128, size / 4);
  const dark = [64, 58, 44], light = [146, 132, 95];
  const wine = [104, 46, 36], ink = [43, 49, 42], cream = [181, 158, 111];
  return (u, v, x, y, o) => {
    const a = 0.5 + 0.5 * Math.cos(TAU * u * threads);
    const b = 0.5 + 0.5 * Math.cos(TAU * v * threads);
    const crossing = Math.cos(TAU * u * threads / 2) * Math.cos(TAU * v * threads / 2);
    const weave = mix(a, b, 0.5 + crossing * 0.38);
    const mottling = tileFbm(u, v, 5, s, 3);
    color(o, dark, light, clamp(0.23 + weave * 0.38 + mottling * 0.32));
    if (c.plaid) {
      const du = Math.abs(fract(u * 8 + 0.5) - 0.5);
      const dv = Math.abs(fract(v * 8 + 0.5) - 0.5);
      const stripe = Math.max(1 - smooth(0.17, 0.20, du), 1 - smooth(0.17, 0.20, dv));
      const line = Math.max(1 - smooth(0.015, 0.035, Math.abs(du - 0.29)),
        1 - smooth(0.015, 0.035, Math.abs(dv - 0.29)));
      tint(o, wine, stripe * 0.64);
      tint(o, ink, (1 - smooth(0.04, 0.10, du)) * (1 - smooth(0.04, 0.10, dv)) * 0.75);
      tint(o, cream, line * 0.68);
    }
    o.h = clamp(0.24 + weave * 0.46 + mottling * 0.12);
    o.rough = clamp(0.83 + weave * 0.12);
  };
}

// Periodic raster strokes are added to the same height and colour fields as the
// underlying surface. Wrapping each covered pixel keeps edge-crossing debris
// continuous at tile boundaries.
function addDebris(kind, seed, n, heights, rgba, rough) {
  const rand = randomGenerator(seed ^ 0x6c8e9cf5), unit = n / 512;
  function dab(px, py, coverage, col, lift, targetRough) {
    const x = wrapIndex(px, n), y = wrapIndex(py, n), i = y * n + x, k = i * 4;
    const a = clamp(coverage);
    rgba[k] = byte(mix(rgba[k], col[0], a));
    rgba[k + 1] = byte(mix(rgba[k + 1], col[1], a));
    rgba[k + 2] = byte(mix(rgba[k + 2], col[2], a));
    heights[i] = clamp(heights[i] + lift * a);
    rough[i] = byte(mix(rough[i], targetRough * 255, a));
  }
  function stroke(x, y, dx, dy, radius, col, lift, targetRough) {
    const len2 = dx * dx + dy * dy;
    const pad = radius + 1;
    const minX = Math.floor(Math.min(x, x + dx) - pad);
    const maxX = Math.ceil(Math.max(x, x + dx) + pad);
    const minY = Math.floor(Math.min(y, y + dy) - pad);
    const maxY = Math.ceil(Math.max(y, y + dy) + pad);
    for (let py = minY; py <= maxY; py++) for (let px = minX; px <= maxX; px++) {
      const t = clamp(((px + 0.5 - x) * dx + (py + 0.5 - y) * dy) / Math.max(len2, 1e-8));
      const dist = Math.hypot(px + 0.5 - x - dx * t, py + 0.5 - y - dy * t);
      const taper = 0.4 + 0.6 * Math.sin(Math.PI * t);
      const a = 1 - smooth(Math.max(0, radius * taper - 0.6), radius * taper + 0.7, dist);
      if (a > 0) dab(px, py, a * 0.82, col, lift, targetRough);
    }
  }
  function ellipse(x, y, rx, ry, angle, col) {
    const ca = Math.cos(angle), sa = Math.sin(angle), pad = Math.max(rx, ry) + 1;
    for (let py = Math.floor(y - pad); py <= Math.ceil(y + pad); py++) {
      for (let px = Math.floor(x - pad); px <= Math.ceil(x + pad); px++) {
        const dx = px + 0.5 - x, dy = py + 0.5 - y;
        const d = Math.hypot((dx * ca + dy * sa) / rx, (-dx * sa + dy * ca) / ry);
        const a = (1 - smooth(0.70, 1.12, d)) * 0.82;
        if (a > 0) dab(px, py, a, col, 0.075, 0.91);
      }
    }
  }
  if (kind === 'dirtTrack') {
    const needles = [[147, 106, 56], [110, 78, 41], [171, 133, 75]];
    for (let i = 0; i < 2300; i++) {
      const x = rand() * n, y = rand() * n, a = rand() * TAU, len = (3 + rand() * 10) * unit;
      stroke(x, y, Math.cos(a) * len, Math.sin(a) * len, (0.35 + rand() * 0.45) * unit,
        needles[Math.floor(rand() * needles.length)], 0.06, 0.88);
    }
    for (let i = 0; i < 42; i++) {
      const x = rand() * n, y = rand() * n, a = rand() * TAU, len = (8 + rand() * 17) * unit;
      const dx = Math.cos(a) * len, dy = Math.sin(a) * len;
      stroke(x, y, dx, dy, 1.1 * unit, [80, 57, 36], 0.13, 0.94);
      stroke(x + dx * 0.55, y + dy * 0.55, dx * 0.38 - dy * 0.22,
        dy * 0.38 + dx * 0.22, 0.65 * unit, [99, 71, 43], 0.08, 0.94);
    }
  } else if (kind === 'mossyGrass') {
    const greens = [[95, 124, 47], [115, 139, 58], [137, 147, 72], [76, 104, 40]];
    for (let i = 0; i < 4200; i++) {
      const x = rand() * n, y = rand() * n, a = rand() * TAU, len = (2 + rand() * 9) * unit;
      stroke(x, y, Math.cos(a) * len, Math.sin(a) * len, (0.5 + rand() * 0.6) * unit,
        greens[Math.floor(rand() * greens.length)], 0.07, 0.92);
    }
    for (let i = 0; i < 130; i++) {
      const x = rand() * n, y = rand() * n, a = rand() * TAU, r = (1.7 + rand() * 1.6) * unit;
      for (let j = 0; j < 3; j++) {
        const t = a + j * TAU / 3;
        ellipse(x + Math.cos(t) * r, y + Math.sin(t) * r, r, r * 0.70, t, [110, 142, 61]);
      }
    }
  }
}

/**
 * Create true tangent-space normals with a wrapped 3x3 Sobel kernel.
 * DataTexture rows are reversed to match CanvasTexture's default flipY.
 */
function makeDerivedMaps(heights, rough, metal, n, strength) {
  const normal = new Uint8Array(n * n * 4);
  const ao = new Uint8Array(n * n * 4);
  const roughData = new Uint8Array(n * n * 4);
  const metalData = metal ? new Uint8Array(n * n * 4) : null;
  const scale = strength * n / 512;
  for (let y = 0; y < n; y++) {
    const ym = (y + n - 1) % n, yp = (y + 1) % n;
    for (let x = 0; x < n; x++) {
      const xm = (x + n - 1) % n, xp = (x + 1) % n;
      const a = heights[ym * n + xm], b = heights[ym * n + x], c = heights[ym * n + xp];
      const d = heights[y * n + xm], h = heights[y * n + x], e = heights[y * n + xp];
      const f = heights[yp * n + xm], g = heights[yp * n + x], j = heights[yp * n + xp];
      const dx = ((c + 2 * e + j) - (a + 2 * d + f)) / 8;
      const dy = ((f + 2 * g + j) - (a + 2 * b + c)) / 8;
      const nx = -dx * scale, ny = dy * scale, inv = 1 / Math.hypot(nx, ny, 1);
      const cavity = Math.max(0, (a + b + c + d + e + f + g + j) / 8 - h);
      const occlusion = byte(255 * clamp(1 - cavity * 5.5, 0.30, 1));
      const dst = ((n - 1 - y) * n + x) * 4, src = y * n + x;
      normal[dst] = byte((nx * inv * 0.5 + 0.5) * 255);
      normal[dst + 1] = byte((ny * inv * 0.5 + 0.5) * 255);
      normal[dst + 2] = byte((inv * 0.5 + 0.5) * 255);
      normal[dst + 3] = 255;
      ao[dst] = ao[dst + 1] = ao[dst + 2] = occlusion; ao[dst + 3] = 255;
      roughData[dst] = roughData[dst + 1] = roughData[dst + 2] = rough[src];
      roughData[dst + 3] = 255;
      if (metalData) {
        metalData[dst] = metalData[dst + 1] = metalData[dst + 2] = metal[src];
        metalData[dst + 3] = 255;
      }
    }
  }
  return { normal, ao, roughData, metalData };
}

const DEFINITIONS = {
  dirtTrack: { seed: 1401, sampler: dirtSampler },
  mossyGrass: { seed: 2803, sampler: mossSampler },
  graniteRock: { seed: 3911, sampler: graniteSampler },
  pineBark: { seed: 4107, sampler: barkSampler },
  bedlinerMetal: { seed: 5209, sampler: bedlinerSampler },
  cabinWood: { seed: 6301, sampler: woodSampler },
  tireTread: { seed: 7403, sampler: tireSampler },
  fabricWeave: { seed: 8507, sampler: fabricSampler }
};

function defaultCanvas(size) {
  if (typeof document === 'undefined') {
    throw new Error('A browser canvas or a canvasFactory is required.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas;
}

class ProceduralTextures {
  constructor(THREE, renderer = null, { canvasFactory = defaultCanvas } = {}) {
    if (!THREE || !THREE.CanvasTexture || !THREE.DataTexture) {
      throw new TypeError('Pass the Three.js namespace to ProceduralTextures.');
    }
    this.THREE = THREE;
    this.renderer = renderer;
    this.canvasFactory = canvasFactory;
    this.cache = new Map();
  }

  dirtTrack(options = {}) { return this.generate('dirtTrack', options); }
  mossyGrass(options = {}) { return this.generate('mossyGrass', options); }
  graniteRock(options = {}) { return this.generate('graniteRock', options); }
  pineBark(options = {}) { return this.generate('pineBark', options); }
  bedlinerMetal(options = {}) { return this.generate('bedlinerMetal', options); }
  cabinWood(options = {}) { return this.generate('cabinWood', options); }
  tireTread(options = {}) { return this.generate('tireTread', options); }
  fabricWeave(options = {}) { return this.generate('fabricWeave', options); }

  generate(kind, options = {}) {
    const definition = DEFINITIONS[kind];
    if (!definition) throw new RangeError('Unknown texture set: ' + kind);
    const resolution = options.resolution ?? 512;
    if (![128, 256, 512, 1024].includes(resolution)) {
      throw new RangeError('resolution must be 256, 512 or 1024.');
    }
    const finite = (v, fallback) => Number.isFinite(v) ? v : fallback;
    const config = {
      resolution,
      seed: finite(options.seed, definition.seed) | 0,
      strength: clamp(finite(options.strength ?? options.normalStrength, 2.5), 0, 20)
    };
    if (kind === 'dirtTrack') config.wetness = clamp(finite(options.wetness, 0.75));
    if (kind === 'graniteRock') config.moss = clamp(finite(options.moss, 0.45));
    if (kind === 'cabinWood') config.wood = options.wood === 'oak' ? 'oak' : 'walnut';
    if (kind === 'fabricWeave') config.plaid = options.plaid === true;
    const key = kind + ':' + JSON.stringify(config);
    if (this.cache.has(key)) return this.cache.get(key);

    const n = resolution, count = n * n, THREE = this.THREE;
    const canvas = this.canvasFactory(n);
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('A 2D canvas context is required.');
    const image = ctx.createImageData(n, n), rgba = image.data;
    const heights = new Float32Array(count), rough = new Uint8Array(count);
    const metal = kind === 'bedlinerMetal' ? new Uint8Array(count) : null;
    const sample = definition.sampler(config, n), out = {};
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = y * n + x, k = i * 4;
        sample((x + 0.5) / n, (y + 0.5) / n, x, y, out);
        heights[i] = clamp(out.h);
        rough[i] = byte(clamp(out.rough) * 255);
        if (metal) metal[i] = byte(clamp(out.metal) * 255);
        rgba[k] = byte(out.r); rgba[k + 1] = byte(out.g);
        rgba[k + 2] = byte(out.b); rgba[k + 3] = 255;
      }
    }
    addDebris(kind, config.seed, n, heights, rgba, rough);
    ctx.putImageData(image, 0, 0);
    const derived = makeDerivedMaps(heights, rough, metal, n, config.strength);
    const anisotropy = Math.min(8, this.renderer?.capabilities?.getMaxAnisotropy?.() || 1);
    const configure = (texture, name, colorSpace) => {
      texture.name = kind + '_' + name;
      texture.colorSpace = colorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
      return texture;
    };
    const dataTexture = (data, name) => {
      const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
      texture.flipY = false;
      texture.unpackAlignment = 1;
      return configure(texture, name, THREE.NoColorSpace);
    };
    const bundle = {
      map: configure(new THREE.CanvasTexture(canvas), 'color', THREE.SRGBColorSpace),
      normalMap: dataTexture(derived.normal, 'normal'),
      roughnessMap: dataTexture(derived.roughData, 'roughness'),
      aoMap: dataTexture(derived.ao, 'ao')
    };
    if (derived.metalData) bundle.metalnessMap = dataTexture(derived.metalData, 'metalness');
    this.cache.set(key, bundle);
    return bundle;
  }

  disposeAll() {
    for (const bundle of this.cache.values()) {
      for (const texture of Object.values(bundle)) texture.dispose();
    }
    this.cache.clear();
  }
}

// Shader patches compose with existing onBeforeCompile hooks. Reapplying a
// patch updates its uniforms instead of inserting duplicate GLSL.
const antiTilingPatches = new WeakMap();
const dustPatches = new WeakMap();

function chainPatch(material, key, patch) {
  const previous = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    patch(shader);
  };
  material.customProgramCacheKey = () => previousKey + '|' + key;
  material.needsUpdate = true;
}

/**
 * Add world-space macro colour and roughness variation to a standard material.
 * Existing maps retain their UVs. Works with instanced terrain and meshes.
 */
function applyAntiTilingShader(material, { scale = 0.035, amount = 0.24, roughness = 0.10 } = {}) {
  let uniforms = antiTilingPatches.get(material);
  if (uniforms) {
    uniforms.uPbrMacroScale.value = scale;
    uniforms.uPbrMacroAmount.value = amount;
    uniforms.uPbrMacroRough.value = roughness;
    return material;
  }
  uniforms = {
    uPbrMacroScale: { value: scale },
    uPbrMacroAmount: { value: amount },
    uPbrMacroRough: { value: roughness }
  };
  antiTilingPatches.set(material, uniforms);
  chainPatch(material, 'procedural-pbr-macro-v1', shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vPbrMacroWorld;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      'vec4 pbrWorld = vec4(transformed, 1.0);\n'
      + '#ifdef USE_BATCHING\n pbrWorld = batchingMatrix * pbrWorld;\n#endif\n'
      + '#ifdef USE_INSTANCING\n pbrWorld = instanceMatrix * pbrWorld;\n#endif\n'
      + 'vPbrMacroWorld = (modelMatrix * pbrWorld).xyz;\n#include <project_vertex>'
    );
    shader.fragmentShader = [
      'varying vec3 vPbrMacroWorld;',
      'uniform float uPbrMacroScale, uPbrMacroAmount, uPbrMacroRough;',
      'float pbrMacroHash(vec2 p) {',
      '  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));',
      '  q += dot(q, q.yxz + 33.33);',
      '  return fract((q.x + q.y) * q.z);',
      '}',
      'float pbrMacroNoise(vec2 p) {',
      '  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);',
      '  return mix(mix(pbrMacroHash(i), pbrMacroHash(i+vec2(1,0)), f.x),',
      '    mix(pbrMacroHash(i+vec2(0,1)), pbrMacroHash(i+vec2(1,1)), f.x), f.y);',
      '}'
    ].join('\n') + '\n' + shader.fragmentShader
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'vec2 pbrP = vPbrMacroWorld.xz * uPbrMacroScale;',
        'float pbrM = 0.65 * pbrMacroNoise(pbrP) + 0.35 * pbrMacroNoise(pbrP * 2.13 + 17.1);',
        'diffuseColor.rgb *= 1.0 + (pbrM * 2.0 - 1.0) * uPbrMacroAmount;'
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', [
        '#include <roughnessmap_fragment>',
        'roughnessFactor = clamp(roughnessFactor + (pbrM * 2.0 - 1.0) * uPbrMacroRough, 0.04, 1.0);'
      ].join('\n'));
  });
  return material;
}

/**
 * Optional local-height dust on body panels. The underlying bedliner maps stay
 * seamless. Set bottom and top to the panel's local Y bounds.
 */
function applyLowerPanelDustShader(material, {
  bottom = 0, top = 1, strength = 0.20, color = 0x77634b
} = {}) {
  if (!(top > bottom)) throw new RangeError('top must be greater than bottom.');
  let uniforms = dustPatches.get(material);
  const dustColor = material.color.clone().set(color);
  if (uniforms) {
    uniforms.uDustBounds.value.setRGB(bottom, top, 0);
    uniforms.uDustStrength.value = strength;
    uniforms.uDustColor.value.copy(dustColor);
    return material;
  }
  uniforms = {
    uDustBounds: { value: material.color.clone().setRGB(0, 0, 0) },
    uDustStrength: { value: strength },
    uDustColor: { value: dustColor }
  };
  // A Vector2 is not required in the public API. Color's r/g hold the bounds.
  uniforms.uDustBounds.value.setRGB(bottom, top, 0);
  dustPatches.set(material, uniforms);
  chainPatch(material, 'procedural-pbr-dust-v1', shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vPbrDustLocal;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vPbrDustLocal = position;'
    );
    shader.fragmentShader = [
      'varying vec3 vPbrDustLocal;',
      'uniform vec3 uDustBounds, uDustColor;',
      'uniform float uDustStrength;'
    ].join('\n') + '\n' + shader.fragmentShader
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'float pbrDustH = clamp((vPbrDustLocal.y-uDustBounds.r)/(uDustBounds.g-uDustBounds.r),0.0,1.0);',
        'float pbrDustN = 0.75 + 0.15*sin(vPbrDustLocal.z*19.0+vPbrDustLocal.x*7.0)',
        '  + 0.10*sin(vPbrDustLocal.z*43.0-vPbrDustLocal.y*21.0);',
        'float pbrDust = clamp((1.0-smoothstep(0.05,0.88,pbrDustH))*pbrDustN*uDustStrength,0.0,1.0);',
        'diffuseColor.rgb = mix(diffuseColor.rgb,uDustColor,pbrDust);'
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', [
        '#include <roughnessmap_fragment>',
        'roughnessFactor = mix(roughnessFactor,0.95,pbrDust);'
      ].join('\n'));
  });
  return material;
}

return {ProceduralTextures,applyAntiTilingShader,tileNoise,tileFbm,tileWorley,makeDerivedMaps};
})();
let clothPbr={map:fabric};
// Report material generation through the same loading screen as world streaming.
async function materialStage(progress){
 window.wildlandLoad?.(progress,'Preparing wilderness materials');
 await new Promise(resolve=>setTimeout(resolve,0));
}
await materialStage(8);
try {
 const lib=new ProceduralTextures(THREE,renderer);
 const quality={resolution:128};
 const dirt=lib.dirtTrack(quality),moss=lib.mossyGrass(quality);
 await materialStage(10);
 const granite=lib.graniteRock(quality),barkPbr=lib.pineBark(quality);
 await materialStage(12);
 const bedliner=lib.bedlinerMetal(quality),woodPbr=lib.cabinWood(quality);
 await materialStage(13);
 const tire=lib.tireTread(quality),cloth=lib.fabricWeave(quality);
 // Neutral colour modulation preserves vertex and studio colours.
 function neutralMap(texture,base,contrast){
  const src=texture.image,c=document.createElement('canvas');c.width=src.width;c.height=src.height;
  const ctx=c.getContext('2d');ctx.drawImage(src,0,0);
  const im=ctx.getImageData(0,0,c.width,c.height),d=im.data;
  let mean=0;for(let i=0;i<d.length;i+=4)mean+=d[i]*.2126+d[i+1]*.7152+d[i+2]*.0722;
  mean/=d.length/4;
  for(let i=0;i<d.length;i+=4){
   const l=d[i]*.2126+d[i+1]*.7152+d[i+2]*.0722;
   const v=clamp(base+(l-mean)*contrast,0,255);d[i]=d[i+1]=d[i+2]=v;
  }
  ctx.putImageData(im,0,0);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  return t;
 }
 function assignPbr(mat,bundle,options={}){
  mat.map=options.map||bundle.map;mat.normalMap=bundle.normalMap;mat.bumpMap=null;
  mat.roughnessMap=bundle.roughnessMap;mat.aoMap=bundle.aoMap;mat.metalnessMap=bundle.metalnessMap||null;mat.roughness=options.roughness??1;
  mat.aoMapIntensity=options.ao??.78;
  mat.normalScale.set(options.normal??.7,options.normal??.7);
  if(options.white)mat.color.set(0xffffff);
  mat.needsUpdate=true;
 }
 // Preserve the feathered track edges used by the road mesh.
 const roadCanvas=document.createElement('canvas');roadCanvas.width=roadCanvas.height=quality.resolution;
 const rc=roadCanvas.getContext('2d'),sz=quality.resolution;
 rc.drawImage(dirt.map.image,0,0,sz,sz);
 const roadPixels=rc.getImageData(0,0,sz,sz);
 const edgeCanvas=document.createElement('canvas');edgeCanvas.width=edgeCanvas.height=sz;
 const ec=edgeCanvas.getContext('2d');ec.drawImage(trackMap.image,0,0,sz,sz);
 const edgePixels=ec.getImageData(0,0,sz,sz).data;
 for(let i=3;i<roadPixels.data.length;i+=4)roadPixels.data[i]=edgePixels[i];
 rc.putImageData(roadPixels,0,0);
 const roadColor=new THREE.CanvasTexture(roadCanvas);roadColor.colorSpace=THREE.SRGBColorSpace;
 roadColor.wrapS=THREE.ClampToEdgeWrapping;roadColor.wrapT=THREE.RepeatWrapping;
 roadColor.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
 assignPbr(roadMat,dirt,{map:roadColor,normal:.85});
 assignPbr(terrainMat,moss,{map:neutralMap(moss.map,222,1.25),normal:.52});
 assignPbr(graniteMat,granite,{white:true,normal:.95});
 assignPbr(pebbleMat,granite,{white:true,normal:.75});
 assignPbr(bark,barkPbr,{white:true,normal:.82});
 assignPbr(woodMat,woodPbr,{white:true,normal:.45});
 assignPbr(paintMat,bedliner,{map:null,normal:.055});
 paintMat.map=null;paintMat.aoMap=null;paintMat.roughnessMap=null;paintMat.needsUpdate=true;
 paintMat.metalness=.08;paintMat.metalnessMap=null;paintMat.roughness=.38;paintMat.clearcoat=.45;paintMat.clearcoatRoughness=.32;
 const tireRotated={};
 for(const [key,texture] of Object.entries(tire)){
  const t=texture.clone();t.center.set(.5,.5);t.rotation=Math.PI/2;tireRotated[key]=t;
 }
 assignPbr(rubber,tireRotated,{white:true,normal:.9});
 clothPbr={...cloth,map:neutralMap(cloth.map,222,1.4)};
 assignPbr(fabricMat,clothPbr,{normal:.45});
 assignPbr(bedMat,clothPbr,{normal:.45});
 applyAntiTilingShader(roadMat,{scale:.10,amount:.16,roughness:.08});
 applyAntiTilingShader(terrainMat,{scale:.027,amount:.10,roughness:.04});
} catch(e) {
 console.warn('Procedural PBR unavailable. Keeping existing game materials.',e);
}

const tvCanvas=document.createElement('canvas');tvCanvas.width=256;tvCanvas.height=192;
const tvCtx=tvCanvas.getContext('2d'),tvTex=new THREE.CanvasTexture(tvCanvas);tvTex.colorSpace=THREE.SRGBColorSpace;
let lastTvFrame=-1,lastTvChannel=-1,cabinVideo=null,cabinVideoUrl=null;
let youtubeOverlay=null,youtubeStartedAt=0,youtubePlayingId='';
let youtubePlayer=null,youtubeApiPromise=null,tvAudioContext=null,tvAudioSource=null,tvAudioGain=null;
let tvVolume=0,tvVolumeSent=-1,tvVolumeSentAt=0;
const tvAudioPoint=V(),tvAudioEar=V();
// Full volume nearby, an inverse-square-like falloff, then silence in the distance.
function tvDistanceGain(distance){
 const d=Math.max(0,distance-1.4)/2.6;
 return (1/(1+d*d))*(1-smooth(9,15,distance));
}
function loadYoutubeApi(){
 if(window.YT?.Player)return Promise.resolve(window.YT);
 if(!youtubeApiPromise)youtubeApiPromise=new Promise((resolve,reject)=>{
  window.onYouTubeIframeAPIReady=()=>resolve(window.YT);
  const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';
  script.onerror=()=>{youtubeApiPromise=null;script.remove();reject(Error('YouTube player unavailable'))};
  document.head.append(script);
 });
 return youtubeApiPromise;
}
function releaseTvAudio(){
 tvAudioSource?.disconnect();tvAudioGain?.disconnect();tvAudioSource=null;tvAudioGain=null;
}
function connectLocalTvAudio(){
 if(!cabinVideo)return;
 try{
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
  if(!tvAudioContext)tvAudioContext=new AC();
  if(!tvAudioSource){
   tvAudioSource=tvAudioContext.createMediaElementSource(cabinVideo);
   tvAudioGain=tvAudioContext.createGain();tvAudioGain.gain.value=tvVolume;
   tvAudioSource.connect(tvAudioGain).connect(tvAudioContext.destination);
   cabinVideo.volume=1;
  }
  if(tvAudioContext.state==='suspended')tvAudioContext.resume().catch(()=>{});
 }catch(e){console.warn('TV audio uses browser volume control',e)}
}
function updateTvAudio(dt){
 const playingLocal=rvState.tv===5&&cabinVideo&&!cabinVideo.paused;
 const playingYoutube=rvState.tv===6&&!!youtubeOverlay;
 let target=0;
 if(playingLocal||playingYoutube){
  const p=people[active];
  tvAudioEar.copy(worldPos(p));
  tvAudioEar.y+=p.mode==='sleep'?.35:p.mode==='sit'?1.1:1.55;
  const screens=window.__wildlandMotorhomeLoaded?importedTvs:[tvScreen];
  let distance=Infinity;
  for(const screen of screens){
   if(!screen)continue;
   screen.getWorldPosition(tvAudioPoint);
   distance=Math.min(distance,tvAudioPoint.distanceTo(tvAudioEar));
  }
  const master=window.WildlandAudio?.preferences().master??.75;
  target=tvDistanceGain(distance)*master;
 }
 tvVolume=mix(tvVolume,target,1-Math.exp(-Math.min(dt,.1)/.16));
 if(tvVolume<.001)tvVolume=0;
 if(playingLocal){
  if(tvAudioGain)tvAudioGain.gain.value=tvVolume;
  else cabinVideo.volume=clamp(tvVolume);
 }
 const now=performance.now(),volume=Math.round(tvVolume*100);
 if(youtubePlayer&&now-tvVolumeSentAt>=90&&volume!==tvVolumeSent){
  try{youtubePlayer.setVolume(volume);tvVolumeSent=volume;tvVolumeSentAt=now}catch{}
 }
}
let tvOccluders=[],tvOcclusionRoot=null,tvVisibilityCache={time:0,screen:null,visible:false};
const tvSightRay=new THREE.Raycaster(),tvSightPoint=V(),tvSightDir=V();
function closeYoutube(){
 if(youtubePlayer){try{youtubePlayer.destroy()}catch{}youtubePlayer=null}
 if(youtubeOverlay){youtubeOverlay.remove();youtubeOverlay=null;youtubePlayingId=''}
 tvVolumeSent=-1;
 tvVisibilityCache.screen=null;
}
function youtubeId(value){
 const raw=value.trim();if(/^[A-Za-z0-9_-]{11}$/.test(raw))return raw;
 try{
  const u=new URL(raw);if(!['https:','http:'].includes(u.protocol))return '';
  const host=u.hostname.toLowerCase().replace(/^www\./,'');
  let id='';
  if(host==='youtu.be')id=u.pathname.split('/')[1];
  else if(['youtube.com','m.youtube.com','youtube-nocookie.com'].includes(host)){
   id=u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.split('/')[2];
   if(u.pathname!=='/watch'&&!/^\/(embed|shorts)\//.test(u.pathname))return '';
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:'';
 }catch{return ''}
}
function showYoutube(id){
 if(!/^[A-Za-z0-9_-]{11}$/.test(id))return;
 closeYoutube();youtubePlayingId=id;youtubeStartedAt=performance.now();
 const box=document.createElement('div');
 box.style.cssText='position:fixed;left:0;top:0;width:640px;height:480px;transform-origin:0 0;visibility:hidden;z-index:3;background:#101714;overflow:hidden;border-radius:42px';
 const frame=document.createElement('iframe');frame.title='Cabin TV YouTube player';
 frame.src='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&mute=1&playsinline=1&enablejsapi=1';
 frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';frame.allowFullscreen=true;
 frame.style.cssText='position:absolute;left:0;top:60px;width:640px;height:360px;border:0;display:block';
 box.append(frame);
 const crt=document.createElement('div');
 crt.style.cssText='position:absolute;inset:0;pointer-events:none;border-radius:13px;background:repeating-linear-gradient(0deg,#1112 0px,#1112 1px,transparent 2px,transparent 4px),radial-gradient(ellipse at center,transparent 52%,#090d0b70 100%);box-shadow:inset 0 0 18px #090d0b88';
 box.append(crt);document.body.append(box);youtubeOverlay=box;
 loadYoutubeApi().then(YT=>{
  if(youtubeOverlay!==box)return;
  youtubePlayer=new YT.Player(frame,{events:{onReady:e=>{
   if(youtubeOverlay!==box)return;
   youtubePlayer=e.target;tvVolumeSent=-1;
   try{e.target.setVolume(Math.round(tvVolume*100));e.target.unMute()}catch{}
  }}});
 }).catch(()=>toast('YouTube volume control could not load'));
}
// Project the TV's four corners onto the viewport. The embedded player stays
// a browser element, so it can play without copying cross-origin video pixels.
function updateYoutubeScreen(){
 if(!youtubeOverlay)return;
 const candidates=window.__wildlandMotorhomeLoaded?importedTvs:[tvScreen];
 const screen=candidates.filter(Boolean).filter(o=>{
  o.updateWorldMatrix(true,false);
  const c=V().setFromMatrixPosition(o.matrixWorld),n=V(0,0,1).transformDirection(o.matrixWorld);
  return n.dot(camera.position.clone().sub(c))>0;
 }).sort((a,b)=>a.getWorldPosition(V()).distanceToSquared(camera.position)-b.getWorldPosition(V()).distanceToSquared(camera.position))[0];
 if(!screen||panelType){youtubeOverlay.style.visibility='hidden';return}
 const p=people[active],inside=['inside','drive','sit','sleep'].includes(p.mode);
 if(!inside){youtubeOverlay.style.visibility='hidden';return}
 screen.updateWorldMatrix(true,false);camera.updateMatrixWorld();
 const center=V().setFromMatrixPosition(screen.matrixWorld);
 const normal=V(0,0,1).transformDirection(screen.matrixWorld);
 const toCamera=camera.position.clone().sub(center);
 if(!inside||toCamera.length()>7||normal.dot(toCamera.normalize())<.22){
  youtubeOverlay.style.visibility='hidden';return;
 }
 const w=screen.geometry.parameters.width/2,h=screen.geometry.parameters.height/2;
 // A DOM video has no depth buffer. Hide it behind cabin furniture and walls.
 const now=performance.now();
 if(tvVisibilityCache.screen!==screen||now-tvVisibilityCache.time>120){
  tvOcclusionRoot?.updateWorldMatrix(true,true);
  let visible=true;
  for(const [x,y] of [[0,0],[-w*.9,h*.9],[w*.9,h*.9],[w*.9,-h*.9],[-w*.9,-h*.9]]){
   tvSightPoint.set(x,y,.018).applyMatrix4(screen.matrixWorld);
   tvSightDir.copy(tvSightPoint).sub(camera.position);
   const distance=tvSightDir.length();
   tvSightRay.set(camera.position,tvSightDir.normalize());
   tvSightRay.near=.07;tvSightRay.far=Math.max(.07,distance-.035);
   if(tvSightRay.intersectObjects(tvOccluders,false).length){visible=false;break}
  }
  tvVisibilityCache={time:now,screen,visible};
 }
 if(!tvVisibilityCache.visible){youtubeOverlay.style.visibility='hidden';return}
 const corners=[[-w,h],[w,h],[w,-h],[-w,-h]].map(([x,y])=>V(x,y,.009).applyMatrix4(screen.matrixWorld).project(camera));
 if(corners.some(q=>q.z<=-1||q.z>=1)){youtubeOverlay.style.visibility='hidden';return}
 const pts=corners.map(q=>[(q.x+1)*innerWidth/2,(1-q.y)*innerHeight/2]);
 const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=pts;
 const dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3;
 const dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3,den=dx1*dy2-dx2*dy1;
 if(Math.abs(den)<.01){youtubeOverlay.style.visibility='hidden';return}
 const g=(dx3*dy2-dx2*dy3)/den,k=(dx1*dy3-dx3*dy1)/den;
 const a=x1-x0+g*x1,b=x3-x0+k*x3,d=y1-y0+g*y1,e=y3-y0+k*y3;
 const m=[a/640,d/640,0,g/640,b/480,e/480,0,k/480,0,0,1,0,x0,y0,0,1];
 youtubeOverlay.style.transform='matrix3d('+m.join(',')+')';
 youtubeOverlay.style.pointerEvents=document.pointerLockElement?'none':'auto';
 youtubeOverlay.style.visibility='visible';
}
function openTV(){
 openPanel('tv','Cabin television','Motorhome',
  '<p>Choose a landscape channel, a local video, or open a YouTube video in the cabin player.</p>'+
  '<div class="row">'+[0,1,2,3,4].map(n=>'<button class="btn" data-channel="'+n+'">'+(n?'Channel '+n:'Off')+'</button>').join('')+'</div>'+
  '<div class="divider"></div><label class="field"><span>Local video</span><input id="tvFile" type="file" accept="video/*"></label>'+
  '<div class="row"><button class="btn" id="tvLocal">Play local video</button><button class="btn" id="tvSound">Toggle video sound</button></div>'+
  '<div class="divider"></div><label class="field"><span>YouTube link or video ID</span><input id="tvYoutube" type="text" placeholder="https://youtu.be/…"></label>'+
  '<div class="row"><button class="btn" id="tvYoutubePlay">Open YouTube player</button></div><p id="tvNotice">The player appears on the cabin TV. Each player chooses whether to open it.</p>');
 document.querySelectorAll('[data-channel]').forEach(b=>b.onclick=()=>{
  closeYoutube();cabinVideo?.pause();requestRV({tv:Number(b.dataset.channel)});closePanel();
 });
 $('tvYoutube').value=rvState.tvYoutubeId||'';
 $('tvYoutubePlay').onclick=()=>{
  const id=youtubeId($('tvYoutube').value);
  if(!id){$('tvNotice').textContent='Enter a valid YouTube video link or ID.';return}
  cabinVideo?.pause();requestRV({tv:6,tvYoutubeId:id});closePanel();showYoutube(id);
 };
 if(youtubeOverlay){
  const stop=document.createElement('button');stop.className='btn';stop.textContent='Stop local YouTube playback';
  $('tvYoutubePlay').parentElement.append(stop);stop.onclick=closeYoutube;
 }
 $('tvFile').onchange=e=>{
  const file=e.target.files[0];if(!file)return;closeYoutube();
  if(cabinVideo){cabinVideo.pause();cabinVideo.removeAttribute('src');cabinVideo.load()}
  releaseTvAudio();
  if(cabinVideoUrl)URL.revokeObjectURL(cabinVideoUrl);
  cabinVideoUrl=URL.createObjectURL(file);cabinVideo=document.createElement('video');
  cabinVideo.src=cabinVideoUrl;cabinVideo.loop=true;cabinVideo.playsInline=true;cabinVideo.muted=false;
  connectLocalTvAudio();
  requestRV({tv:5});cabinVideo.play().catch(()=>toast('Press Play local video to start'));closePanel();
 };
 $('tvLocal').onclick=()=>{if(!cabinVideo){toast('Choose a video first');return}
  closeYoutube();connectLocalTvAudio();requestRV({tv:5});cabinVideo.play().catch(()=>toast('Video could not play'));closePanel()};
 $('tvSound').onclick=()=>{if(!cabinVideo){toast('Choose a video first');return}
  connectLocalTvAudio();
  cabinVideo.muted=!cabinVideo.muted;toast(cabinVideo.muted?'Video muted':'Video sound on')};
}
function drawCrtFilter(c,w,h,t){
 c.save();
 c.fillStyle='rgba(0,0,0,.16)';
 for(let y=0;y<h;y+=3)c.fillRect(0,y,w,1);
 const vignette=c.createRadialGradient(w/2,h/2,h*.22,w/2,h/2,w*.57);
 vignette.addColorStop(0,'rgba(12,18,14,0)');vignette.addColorStop(1,'rgba(8,13,10,.52)');
 c.fillStyle=vignette;c.fillRect(0,0,w,h);
 const y=(t*14)%(h+22)-22,band=c.createLinearGradient(0,y,0,y+22);
 band.addColorStop(0,'rgba(205,228,194,0)');band.addColorStop(.5,'rgba(205,228,194,.055)');band.addColorStop(1,'rgba(205,228,194,0)');
 c.fillStyle=band;c.fillRect(0,y,w,22);c.restore();
}
function drawCabinTV(channel,t){
 const frame=Math.floor(t*12);
 if(frame===lastTvFrame&&channel===lastTvChannel)return;
 lastTvFrame=frame;lastTvChannel=channel;
 const c=tvCtx,w=256,h=192;
 if(channel===6){
  c.fillStyle='#172021';c.fillRect(0,0,w,h);c.fillStyle='#e4e9de';c.font='bold 16px sans-serif';
  c.fillText('YouTube selected',48,66);c.font='10px sans-serif';c.fillText('Interact to open player',69,87);
  drawCrtFilter(c,w,h,t);tvTex.needsUpdate=true;return;
 }

 if(channel===5&&cabinVideo?.readyState>=2){
  c.fillStyle='#101714';c.fillRect(0,0,w,h);
  const scale=Math.min(w/(cabinVideo.videoWidth||w),h/(cabinVideo.videoHeight||h));
  const vw=(cabinVideo.videoWidth||w)*scale,vh=(cabinVideo.videoHeight||h)*scale;
  c.drawImage(cabinVideo,(w-vw)/2,(h-vh)/2,vw,vh);
  drawCrtFilter(c,w,h,t);tvTex.needsUpdate=true;return;
 }
 c.globalAlpha=1;
 c.fillStyle='#101819';c.fillRect(0,0,w,h);
 if(channel){
  const palettes=[[],['#a9c8d0','#f3dba7','#526f63'],['#273953','#e79d63','#303b54'],['#253c50','#76b9cb','#386b82'],['#a1b6a4','#ded0a1','#455b4b']];
  const a=palettes[channel]||palettes[1],g=c.createLinearGradient(0,0,0,h);
  g.addColorStop(0,a[0]);g.addColorStop(.65,a[1]);g.addColorStop(1,a[2]);
  c.fillStyle=g;c.fillRect(0,0,w,h);
  c.fillStyle=a[2];
  for(let layer=0;layer<3;layer++){
   c.globalAlpha=.45+layer*.22;c.beginPath();c.moveTo(0,h);
   for(let x=0;x<=w;x+=4)c.lineTo(x,66+layer*19+Math.sin(x*.038+t*.35+layer)*12+Math.cos(x*.073+layer)*7);
   c.lineTo(w,h);c.fill();
  }
  c.globalAlpha=1;c.fillStyle='#ffffffcc';c.font='bold 11px monospace';c.fillText('WL '+channel,9,15);
 }
 if(channel)drawCrtFilter(c,w,h,t);
 tvTex.needsUpdate=true;
}
const tvMat=new THREE.MeshBasicMaterial({map:tvTex,color:0xffffff});
let rvAssetRelease=null, importedTv=null, importedTvs=[], importedLampMaterials=[], cabinBedroomDoor=null;

// A curved glass face, molded cabinet and controls for the cabin's CRT sets.
function roundedOutline(w,h,r,cy=0){
 const s=new THREE.Shape(),l=-w/2,b=cy-h/2,t=cy+h/2,q=w/2;
 s.moveTo(l+r,b);s.lineTo(q-r,b);s.quadraticCurveTo(q,b,q,b+r);
 s.lineTo(q,t-r);s.quadraticCurveTo(q,t,q-r,t);s.lineTo(l+r,t);
 s.quadraticCurveTo(l,t,l,t-r);s.lineTo(l,b+r);s.quadraticCurveTo(l,b,l+r,b);
 return s;
}
// Molded ABS grain, shared by both cabinets.
const crtGrainCanvas=document.createElement('canvas');crtGrainCanvas.width=crtGrainCanvas.height=128;
const crtGrainCtx=crtGrainCanvas.getContext('2d'),crtGrainPixels=crtGrainCtx.createImageData(128,128);
const crtGrainRandom=rng(9173);
for(let i=0;i<crtGrainPixels.data.length;i+=4){
 const v=155+Math.floor(crtGrainRandom()*85);
 crtGrainPixels.data.set([v,v,v,255],i);
}
crtGrainCtx.putImageData(crtGrainPixels,0,0);
const crtGrain=new THREE.CanvasTexture(crtGrainCanvas);
crtGrain.wrapS=crtGrain.wrapT=THREE.RepeatWrapping;crtGrain.repeat.set(5,3);
const crtCaseMat=new THREE.MeshPhysicalMaterial({color:0x292d2f,roughness:.76,roughnessMap:crtGrain,
 bumpMap:crtGrain,bumpScale:.00022,metalness:.04,clearcoat:.28,clearcoatRoughness:.36});
const crtTrimMat=new THREE.MeshPhysicalMaterial({color:0x16191a,roughness:.31,metalness:.08,clearcoat:.42,clearcoatRoughness:.24});
const crtDetailMat=new THREE.MeshStandardMaterial({color:0x515658,roughness:.36,metalness:.32});
const crtRecessMat=new THREE.MeshStandardMaterial({color:0x080b0c,roughness:.85});
const crtGlassMat=new THREE.MeshPhysicalMaterial({color:0xb1c7c8,roughness:.16,metalness:.08,
 clearcoat:1,clearcoatRoughness:.12,transparent:true,opacity:.075,depthWrite:false});
const crtLedMat=new THREE.MeshStandardMaterial({color:0x9acc9c,emissive:0x43a75d,emissiveIntensity:1.4});
const crtMaskCanvas=document.createElement('canvas');crtMaskCanvas.width=256;crtMaskCanvas.height=192;
const crtMaskCtx=crtMaskCanvas.getContext('2d');crtMaskCtx.fillStyle='#000';crtMaskCtx.fillRect(0,0,256,192);
crtMaskCtx.fillStyle='#fff';crtMaskCtx.beginPath();crtMaskCtx.roundRect(0,0,256,192,20);crtMaskCtx.fill();
const crtScreenMat=tvMat.clone();crtScreenMat.alphaMap=new THREE.CanvasTexture(crtMaskCanvas);crtScreenMat.alphaTest=.5;
crtGlassMat.alphaMap=crtScreenMat.alphaMap;crtGlassMat.alphaTest=.5;
const crtBadgeCanvas=document.createElement('canvas');crtBadgeCanvas.width=512;crtBadgeCanvas.height=48;
const crtBadgeCtx=crtBadgeCanvas.getContext('2d');
crtBadgeCtx.fillStyle='#a9aaa3';crtBadgeCtx.font='600 28px sans-serif';crtBadgeCtx.textAlign='center';
crtBadgeCtx.fillText('WILDLAND  ·  COLOR TV',256,34);
const crtBadgeTex=new THREE.CanvasTexture(crtBadgeCanvas);crtBadgeTex.colorSpace=THREE.SRGBColorSpace;
const crtBadgeMat=new THREE.MeshBasicMaterial({map:crtBadgeTex,transparent:true,depthWrite:false});
// Matching rounded-rectangle rings form the curved, tapered CRT shell.
function crtRing(w,h,r,cy,z){
 const points=[],corners=[[w/2-r,cy+h/2-r,0],[-w/2+r,cy+h/2-r,Math.PI/2],
  [-w/2+r,cy-h/2+r,Math.PI],[w/2-r,cy-h/2+r,Math.PI*1.5]];
 for(let c=0;c<4;c++){
  const [x,y,a]=corners[c],next=corners[(c+1)%4];
  for(let j=0;j<16;j++){
   const t=a+j*Math.PI/32;points.push([x+r*Math.cos(t),y+r*Math.sin(t),z]);
  }
  const end=a+Math.PI/2,ex=x+r*Math.cos(end),ey=y+r*Math.sin(end);
  const nx=next[0]+r*Math.cos(next[2]),ny=next[1]+r*Math.sin(next[2]);
  for(let j=0;j<10;j++)points.push([mix(ex,nx,j/10),mix(ey,ny,j/10),z]);
 }
 return points;
}
function crtLoft(rings,material){
 const rows=rings.map(([w,h,r,cy,z])=>crtRing(w,h,r,cy,z)),n=rows[0].length;
 const vertices=[],uv=[],indices=[];
 for(let i=0;i<rows.length;i++){
  for(let j=0;j<=n;j++){
   vertices.push(...rows[i][j%n]);uv.push(j/n,i/(rows.length-1));
   if(i<rows.length-1&&j<n){
    const a=i*(n+1)+j,b=a+n+1;indices.push(a,a+1,b,a+1,b+1,b);
   }
  }
 }
 const g=new THREE.BufferGeometry();
 g.setIndex(indices);g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();
 const normals=g.attributes.normal,join=new THREE.Vector3(),other=new THREE.Vector3();
 for(let i=0;i<rows.length;i++){
  const a=i*(n+1),b=a+n;
  join.fromBufferAttribute(normals,a).add(other.fromBufferAttribute(normals,b)).normalize();
  normals.setXYZ(a,join.x,join.y,join.z);normals.setXYZ(b,join.x,join.y,join.z);
 }
 return new THREE.Mesh(g,material);
}
function crtBatchBoxes(parent,boxes,material){
 const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),material,boxes.length);
 const dummy=new THREE.Object3D();
 boxes.forEach(([x,y,z,w,h,d,ry=0],i)=>{
  dummy.position.set(x,y,z);dummy.rotation.set(0,ry,0);dummy.scale.set(w,h,d);dummy.updateMatrix();
  mesh.setMatrixAt(i,dummy.matrix);
 });
 parent.add(mesh);
}
function makeCabinCrt(parent,position,rotation,scale=1){
 const set=new THREE.Group();set.position.copy(position);set.quaternion.copy(rotation);set.scale.setScalar(scale);parent.add(set);
 set.add(crtLoft([
  [.286,.248,.037,-.024,-.252],[.306,.267,.041,-.024,-.248],
  [.322,.284,.043,-.025,-.236],[.331,.292,.045,-.026,-.216],
  [.347,.305,.046,-.028,-.173],[.376,.330,.045,-.031,-.104],
  [.404,.350,.042,-.034,-.050],[.416,.356,.038,-.035,-.030],
  [.420,.360,.036,-.035,-.018]
 ],crtCaseMat));
 const back=new THREE.Mesh(new THREE.ShapeGeometry(roundedOutline(.286,.248,.037,-.024),32),crtCaseMat);
 back.rotation.y=Math.PI;back.position.z=-.252;set.add(back);
 set.add(crtLoft([
  [.420,.360,.036,-.035,-.019],[.421,.361,.036,-.035,-.012],
  [.419,.359,.036,-.035,.002],[.414,.354,.035,-.035,.011],
  [.405,.345,.034,-.035,.015],[.344,.263,.031,0,.015],
  [.334,.253,.029,0,.012],[.326,.245,.027,0,.005],
  [.326,.245,.027,0,-.012]
 ],crtTrimMat));
 const geo=new THREE.PlaneGeometry(.324,.242,80,60),pos=geo.attributes.position;
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i)/(.324/2),y=pos.getY(i)/(.242/2);
  pos.setZ(i,.007+.016*Math.max(0,1-x*x)*Math.max(0,1-y*y));
 }
 pos.needsUpdate=true;geo.computeVertexNormals();
 const face=new THREE.Mesh(geo,crtScreenMat);set.add(face);
 const glassFace=new THREE.Mesh(geo,crtGlassMat);glassFace.position.z=.0008;glassFace.renderOrder=2;set.add(glassFace);
 const badge=new THREE.Mesh(new THREE.PlaneGeometry(.144,.013),crtBadgeMat);
 badge.position.set(0,.134,.016);set.add(badge);
 const grille=new THREE.Mesh(new RoundedBoxGeometry(.222,.050,.008,5,.006),crtRecessMat);
 grille.position.set(0,-.172,.014);set.add(grille);
 const ribs=[];
 for(let i=0;i<6;i++)ribs.push([0,-.191+i*.0075,.019,.207,.0019,.003]);
 crtBatchBoxes(set,ribs,crtDetailMat);
 for(const x of [-.155,.155]){
  const collar=new THREE.Mesh(new THREE.TorusGeometry(.019,.0025,12,48),crtDetailMat);
  collar.position.set(x,-.172,.018);set.add(collar);
  const knobGeo=new THREE.CylinderGeometry(.0155,.0165,.014,64,2);
  const kp=knobGeo.attributes.position;
  for(let i=0;i<kp.count;i++){
   const x=kp.getX(i),z=kp.getZ(i),a=Math.atan2(z,x),f=1+.035*Math.cos(a*32);
   kp.setX(i,x*f);kp.setZ(i,z*f);
  }
  knobGeo.computeVertexNormals();
  const knob=new THREE.Mesh(knobGeo,crtCaseMat);
  knob.rotation.x=Math.PI/2;knob.position.set(x,-.172,.024);set.add(knob);
  const tick=new THREE.Mesh(new RoundedBoxGeometry(.0025,.008,.0015,3,.0007),crtDetailMat);
  tick.position.set(x,-.164,.032);set.add(tick);
 }
 const led=new THREE.Mesh(new THREE.SphereGeometry(.0038,20,12),crtLedMat);
 led.position.set(.190,-.172,.017);set.add(led);
 // Recessed cooling slots follow the taper on both sides.
 const slots=[];
 for(const side of [-1,1]){
  const angle=side*(Math.PI/2+.20);
  for(let i=0;i<8;i++){
   slots.push([side*.181,-.105+i*.018,-.128,.066,.005,.003,angle]);
  }
 }
 crtBatchBoxes(set,slots,crtRecessMat);
 return {set,face};
}
// Expedition exterior hardware. All geometry is generated locally.
const expeditionSteel=std(0x262b2b,{metalness:.72,roughness:.32});
const cableSteel=std(0x737973,{metalness:.82,roughness:.36});
const amberLens=withHeightHaze(new THREE.MeshPhysicalMaterial({
 color:0xffa824,emissive:0xff6508,emissiveIntensity:1.8,roughness:.18,metalness:.12,clearcoat:1
}));

// Reference-inspired expedition truck. The chassis, cab, living module and fittings
// share the original vehicle coordinate system. Forward is -Z, ground is Y=0.
const refLens=withHeightHaze(new THREE.MeshPhysicalMaterial({
 color:0xc6d2ca,metalness:.32,roughness:.14,clearcoat:1
}));
const refMirror=withHeightHaze(new THREE.MeshStandardMaterial({
 color:0x9daeb0,metalness:.92,roughness:.13
}));
const chromeMat=withHeightHaze(new THREE.MeshStandardMaterial({color:0xc1bfb3,metalness:.48,roughness:.28}));
const headlampGlass=withHeightHaze(new THREE.MeshPhysicalMaterial({color:0xd6d2b5,metalness:.20,roughness:.22,clearcoat:1}));
const headlampRidge=std(0xb1ae9c,{metalness:.22,roughness:.32});
const refSeal=std(0x171c1a,{roughness:.82});
const refTread=rubber.clone();refTread.color.set(0x383832);refTread.roughness=.93;
const awningBulbMat=new THREE.MeshStandardMaterial({color:0xffdf9c,emissive:0xffa33c,emissiveIntensity:2.4});
const vehicleEffects=new THREE.Group(),roofLights=[];rvRoot.add(vehicleEffects);
const radioConsole=new THREE.Group();radioConsole.position.set(-.50,1.42,-4.05);rvRoot.add(radioConsole);
const radioCase=new THREE.Mesh(new THREE.BoxGeometry(.42,.18,.10),new THREE.MeshStandardMaterial({color:0x252b29,roughness:.65}));
radioConsole.add(radioCase);
const radioDisplayMat=new THREE.MeshStandardMaterial({color:0x5eaa92,emissive:0x48bd92,emissiveIntensity:0});
const radioDisplay=new THREE.Mesh(new THREE.PlaneGeometry(.23,.075),radioDisplayMat);
radioDisplay.position.set(-.035,.02,.052);radioConsole.add(radioDisplay);
const fuseKnob=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.035,12),new THREE.MeshStandardMaterial({color:0x999b8c,metalness:.6}));
fuseKnob.rotation.x=Math.PI/2;fuseKnob.position.set(.15,0,.065);radioConsole.add(fuseKnob);

// The front fascia atlas contains four stacked lamp lenses.
const headlightCanvas=document.createElement('canvas');headlightCanvas.width=headlightCanvas.height=1024;
const headlightCtx=headlightCanvas.getContext('2d');
headlightCtx.fillStyle='#000';headlightCtx.fillRect(0,0,1024,1024);
headlightCtx.scale(1024/1200,1024/1200);
for(const x of [45,360])for(const y of [1090,1117]){
 headlightCtx.save();headlightCtx.beginPath();headlightCtx.roundRect(x,y,20,19,2);headlightCtx.clip();
 const glow=headlightCtx.createRadialGradient(x+10,y+8,1,x+10,y+9,15);
 glow.addColorStop(0,'#fffaf0');glow.addColorStop(.55,'#eee8d5');glow.addColorStop(1,'#887f6c');
 headlightCtx.fillStyle=glow;headlightCtx.fillRect(x,y,20,19);
 headlightCtx.fillStyle='#746b552a';for(let k=3;k<20;k+=3)headlightCtx.fillRect(x+k,y,1,19);
 headlightCtx.restore();
}
const headlightEmission=new THREE.CanvasTexture(headlightCanvas);
headlightEmission.flipY=false;headlightEmission.colorSpace=THREE.SRGBColorSpace;
const roofBulbMat=new THREE.MeshStandardMaterial({color:0xffe5b2,emissive:0xffca79,emissiveIntensity:2});
function buildVehicleEffects(){
 const steel=new THREE.MeshStandardMaterial({color:0x282d2b,metalness:.65,roughness:.38});
 const rail=new THREE.Mesh(new THREE.BoxGeometry(2.15,.09,.19),steel);
 rail.position.y=.06;vehicleEffects.add(rail);
 for(const x of [-.85,-.42,0,.42,.85]){
  const housing=new THREE.Mesh(new THREE.BoxGeometry(.32,.22,.19),steel);
  housing.position.set(x,.20,0);vehicleEffects.add(housing);
  const lens=new THREE.Mesh(new THREE.PlaneGeometry(.25,.15),roofBulbMat);
  lens.rotation.y=Math.PI;lens.position.set(x,.20,-.10);vehicleEffects.add(lens);
 }
 for(const x of [-.65,.65]){
  const light=new THREE.SpotLight(0xffdfa5,0,55,.30,.42,1.5);
  const target=new THREE.Object3D();target.position.set(x,.1,-28);
  rvRoot.add(light,target);light.target=target;roofLights.push(light);
 }
}
const entryZ=-1.065;
// Fit the bundled motorhome in vehicle coordinates. The source model faces +X;
// its wheel and door nodes are articulated independently after alignment.
function bindMotorhomeModel(parent){
 let model=null,original=null,articulationGroups=[];
 function clear(){
  if(!model)return;
  parent.remove(model);model=null;
  for(const group of articulationGroups)parent.remove(group);
  articulationGroups=[];importedTv=null;importedTvs=[];tvOccluders=[];tvOcclusionRoot=null;tvVisibilityCache.screen=null;
  for(const m of importedLampMaterials)m.dispose();importedLampMaterials=[];cabinBedroomDoor=null;window.__wildlandMotorhomeLoaded=false;
  for(const [o,visible] of original.visibility)o.visible=visible;
  wheelRoot.visible=original.wheelVisible;
  wheelParts=original.wheels;doorPivot=original.door;steeringWheel=original.steering;
  handsScaleReset();original=null;
 }
 function handsScaleReset(){if(typeof hands!=='undefined')hands.scale.setScalar(1)}
 function localBounds(node){
  const box=new THREE.Box3(),inverse=new THREE.Matrix4(),m=new THREE.Matrix4();
  parent.updateWorldMatrix(true,false);inverse.copy(parent.matrixWorld).invert();
  node.traverse(o=>{
   if(!o.isMesh||!o.geometry)return;
   if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
   m.multiplyMatrices(inverse,o.matrixWorld);
   box.union(o.geometry.boundingBox.clone().applyMatrix4(m));
  });return box;
 }
 const off=assets.listen('rv',asset=>{
  clear();
  const source=assets.cloneScene(asset.scene),norm=o=>o.name.replace(/[^a-z0-9]/gi,'').toLowerCase();
  const nodes=new Map();source.traverse(o=>nodes.set(norm(o),o));
  const wheelNames=['wheelfrontl','wheelrearl','wheelfrontr','wheelrearr'];
  const wheelNodes=wheelNames.map(n=>nodes.get(n));
  const door=nodes.get('rvdoor'),wheel=nodes.get('steeringwheel');
  if(wheelNodes.some(n=>!n)||!door||!wheel){
   console.warn('Motorhome model has no matching articulation nodes');return;
  }
  original={visibility:parent.children.map(o=>[o,o.visible]),wheelVisible:wheelRoot.visible,
   wheels:wheelParts,door:doorPivot,steering:steeringWheel};
  model=new THREE.Group();model.name='Motorhome model';
  model.rotation.y=Math.PI/2;model.scale.setScalar(.97);model.position.set(.05,-.048,-.943);
  model.add(source);parent.add(model);
  // The source model's window meshes share opaque materials with other parts.
  // Give only the panes their own transparent, two-sided glass material.
  const paneMaterial=withHeightHaze(new THREE.MeshPhysicalMaterial({
   color:0xc3d9df,metalness:0,roughness:.08,clearcoat:.18,
   clearcoatRoughness:.08,transparent:true,opacity:.09,depthWrite:false,side:THREE.DoubleSide
  }));
  paneMaterial.forceSinglePass=true;
  source.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});
  source.traverse(o=>{
   const name=(o.userData.name||o.name).replace(/[^a-z0-9]/gi,'').toLowerCase();
   if(/^axis[12]/.test(name))o.visible=false;
   // Multi-primitive glTF meshes are groups with unnamed or renamed children.
   if(/^(doorwindowwindow0|windowswindow0|frontwindshieldwindow0)$/.test(name)){
    o.traverse(pane=>{if(pane.isMesh){
     pane.material=paneMaterial;pane.castShadow=false;pane.receiveShadow=false;pane.renderOrder=2;
    }});
   }
   // The source curtains cover the glazing. Start with them open.
   if(/^curtain\d/.test(name))o.visible=false;
  });
  parent.updateWorldMatrix(true,true);
  function atLocal(node){
   return parent.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
  }
  // Attach preserves the imported world transform while establishing vehicle-
  // space pivots for suspension, steering and wheel spin.
  const articulated=[];
  for(let i=0;i<wheelNodes.length;i++){
   const node=wheelNodes[i],center=atLocal(node),pivot=new THREE.Group(),spin=new THREE.Group();
   pivot.position.copy(center);parent.add(pivot);articulationGroups.push(pivot);pivot.add(spin);
   pivot.updateWorldMatrix(true,true);spin.attach(node);
   articulated.push({w:pivot,spin,s:Math.sign(center.x),x:center.x,z:center.z,
    baseY:center.y,radius:.37*.97});
  }
  wheelParts=articulated;
  const db=localBounds(door),hinge=new THREE.Group();
  hinge.position.set(db.max.x,(db.min.y+db.max.y)/2,db.max.z);
  parent.add(hinge);articulationGroups.push(hinge);hinge.updateWorldMatrix(true,false);hinge.attach(door);doorPivot=hinge;
  const wheelCenter=atLocal(wheel),wheelPivot=new THREE.Group();
  wheelPivot.position.copy(wheelCenter);wheelPivot.rotation.x=-.55;parent.add(wheelPivot);articulationGroups.push(wheelPivot);
  wheelPivot.updateWorldMatrix(true,false);wheelPivot.attach(wheel);steeringWheel=wheelPivot;
   // The imported cabin has its own furniture, in different coordinates from the fallback.
   const bedroom=nodes.get('bedroomdoor');
   if(bedroom){
    const bounds=localBounds(bedroom),pivot=new THREE.Group();
    pivot.position.set(bounds.max.x,(bounds.min.y+bounds.max.y)/2,(bounds.min.z+bounds.max.z)/2);
    parent.add(pivot);articulationGroups.push(pivot);pivot.updateWorldMatrix(true,false);
    pivot.attach(bedroom);cabinBedroomDoor=pivot;
   }
   // Replace the imported sets with fitted CRT cabinets facing the cabin.
   for(const name of ['tv1','tv2']){const old=nodes.get(name);if(old)old.visible=false}
   const crtFacing=(normal)=>{
    normal.normalize();
    const right=V().crossVectors(V(0,1,0),normal).normalize();
    const up=V().crossVectors(normal,right).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right,up,normal));
   };
   const rearCrt=makeCabinCrt(parent,V(-.66,2.214,-.10),crtFacing(V(1,0,0)),1.25);
   importedTv=rearCrt.face;importedTvs=[importedTv];articulationGroups.push(rearCrt.set);
   const frontCrt=makeCabinCrt(parent,V(.387,2.501,-3.55),crtFacing(V(0,0,1)),1.05);
   importedTvs.push(frontCrt.face);articulationGroups.push(frontCrt.set);
   // Include only visible, opaque cabin geometry in the video depth check.
   tvOcclusionRoot=source;
   source.traverse(o=>{
    if(!o.isMesh)return;
    for(let a=o;a&&a!==source.parent;a=a.parent)if(!a.visible)return;
    const mats=Array.isArray(o.material)?o.material:[o.material];
    if(mats.some(m=>m&&!m.transparent))tvOccluders.push(o);
   });
   // Illuminate the source model's headlamp lenses through its own UVs.
   // This keeps the light on the curved bodywork with no floating panels.
   source.traverse(o=>{
    if(!o.isMesh||!/^rvmainrvmain0$/.test(norm(o)))return;
    const cloneLamp=m=>{
     const copy=m.clone();copy.emissive=new THREE.Color(0xfff2d8);
     copy.emissiveMap=headlightEmission;copy.emissiveIntensity=0;importedLampMaterials.push(copy);return copy;
    };
    o.material=Array.isArray(o.material)?o.material.map(cloneLamp):cloneLamp(o.material);
   });
   for(let i=0;i<headLights.length;i++)headLights[i].position.set(i?.93:-.91,.85,-5.12);
  for(const [o] of original.visibility){
   if(o!==awningGroup&&!jackGroups.includes(o)&&!o.isLight&&o.type!=='Object3D')o.visible=false;
  }
  wheelRoot.visible=false;
  // Keep the original light targets and awning mechanism active.
  if(typeof hands!=='undefined')hands.scale.setScalar(.75);
  window.__wildlandMotorhomeLoaded=true;
  applySurfaceSettings();
 });
 return ()=>{off();clear();window.__wildlandMotorhomeLoaded=false};
}
function buildRV(){
 rvAssetRelease?.();
 for(const l of awningLights)rvRoot.remove(l);
 bodyRoot.clear();wheelRoot.clear();wheelParts=[];headLights=[];rearLights=[];cabinLights=[];awningLights=[];jackGroups=[];steeringWheel=null;
 const p=bodyRoot;
 paintMat.color.set(rvState.paint);trimMat.color.set(rvState.trim);
 trimMat.map=null;trimMat.normalMap=paintMat.normalMap;
 trimMat.normalScale.copy(paintMat.normalScale);trimMat.roughness=.43;trimMat.needsUpdate=true;
 const under=new THREE.Mesh(contactGeo,contactMat);
 under.scale.set(3.8,1,10.0);under.position.set(0,.025,-.6);under.renderOrder=1;p.add(under);
 let shell=[];
 const steel=expeditionSteel,alloy=cableSteel;
 function track(fn){let i=p.children.length;fn();shell.push(...p.children.slice(i))}
 function tube(parent,points,r,mat){
  const curve=new THREE.CatmullRomCurve3(points);
  return addMesh(parent,new THREE.TubeGeometry(curve,Math.max(12,points.length*4),r,8,false),mat);
 }
 // Rounded profile in (z,y) coordinates. Extrusion is across the truck.
 function profile(points,r=.04){
  const vs=points.map(([z,y])=>new THREE.Vector2(z,y)),sh=new THREE.Shape();
  const cs=vs.map((v,i)=>{
   const a=vs[(i+vs.length-1)%vs.length].clone().sub(v),b=vs[(i+1)%vs.length].clone().sub(v);
   const d=Math.min(r,a.length()*.3,b.length()*.3);
   return [v.clone().add(a.normalize().multiplyScalar(d)),v,v.clone().add(b.normalize().multiplyScalar(d))];
  });
  sh.moveTo(cs[0][0].x,cs[0][0].y);
  for(const [a,v,b] of cs){sh.lineTo(a.x,a.y);sh.quadraticCurveTo(v.x,v.y,b.x,b.y)}
  sh.closePath();return sh;
 }
 function skin(sh,x,mat,depth=.075){
  const g=new THREE.ExtrudeGeometry(sh,{depth,bevelEnabled:true,bevelSize:.009,bevelThickness:.009,bevelSegments:2,curveSegments:8});
  const o=addMesh(p,g,mat,x+depth/2,0,0);o.rotation.y=-Math.PI/2;return o;
 }
 function flat(sh,x,mat,shadow=false){
  const g=new THREE.ShapeGeometry(sh,12);
  if(x>0){const ix=g.index;for(let i=0;i<ix.count;i+=3){const v=ix.getX(i);ix.setX(i,ix.getX(i+1));ix.setX(i+1,v)}g.computeVertexNormals()}
  const o=addMesh(p,g,mat,x,0,0,shadow);
  o.rotation.y=-Math.PI/2;return o;
 }
 function windowSkin(outer,opening,x,side){
  outer.holes.push(new THREE.Path(opening.getPoints(12)));skin(outer,x,paintMat);
  const pts=opening.getPoints(12);
  const center=pts.reduce((a,v)=>a.add(v),new THREE.Vector2()).multiplyScalar(1/pts.length);
  const frame=new THREE.Shape(pts.map(v=>v.clone().sub(center).multiplyScalar(1.075).add(center)));
  frame.holes.push(new THREE.Path(pts));skin(frame,x+side*.047,refSeal,.018);
  flat(opening,x,glass);
 }
 // End walls and seals have openings so the cabin is visible from either side.
 function endPanel(parent,width,bottom,top,opening,mat,depth,z){
  const sh=profile([[-width/2,bottom],[width/2,bottom],[width/2,top],[-width/2,top]],.045);
  if(opening)sh.holes.push(new THREE.Path(opening.getPoints(12)));
  return addMesh(parent,new THREE.ExtrudeGeometry(sh,{depth,bevelEnabled:false,curveSegments:12}),mat,0,0,z-depth/2);
 }
 function endPane(parent,width,height,cy,z){
  const sh=profile([[-width/2,cy-height/2],[width/2,cy-height/2],[width/2,cy+height/2],[-width/2,cy+height/2]],.04);
  return addMesh(parent,new THREE.ShapeGeometry(sh,12),glass,0,0,z,false);
 }
 function lowerSkin(a,b,axle,x){
  const points=[[a,1.49],[b,1.49]];
  for(let i=Math.ceil((b-a)/.035);i>=0;i--){
   const z=a+(b-a)*i/Math.ceil((b-a)/.035),d=z-axle;
   const y=Math.abs(d)<.685?Math.max(.675,.54+Math.sqrt(.685**2-d*d)):.675;
   points.push([z,y]);
  }
  skin(profile(points,.008),x,paintMat);
 }
 function fender(side,z,x){
  const points=[],r=.76,inner=.685;
  for(let i=0;i<=28;i++){const a=.19+(Math.PI-.38)*i/28;points.push([z+Math.cos(a)*r,.54+Math.sin(a)*r])}
  for(let i=28;i>=0;i--){const a=.19+(Math.PI-.38)*i/28;points.push([z+Math.cos(a)*inner,.54+Math.sin(a)*inner])}
  skin(profile(points,.004),side*x,paintMat,.12);
  for(let i=1;i<8;i++){
   const a=Math.PI*i/8;
   ball(p,side*(x+.078),.54+Math.sin(a)*.721,z+Math.cos(a)*.721,.016,.022,.022,alloy);
  }
 }
 // A loft with rounded rectangular cross sections for the bonnet and cab roof.
 function loft(sections,mat){
  const pos=[],uv=[],idx=[],n=32;
  for(let j=0;j<sections.length;j++){
   const [z,w,lo,hi,rad]=sections[j],r=Math.min(rad,w/2,(hi-lo)/2);
   const centers=[[w/2-r,hi-r],[-w/2+r,hi-r],[-w/2+r,lo+r],[w/2-r,lo+r]];
   for(let k=0;k<n;k++){
    const corner=Math.floor(k/8),a=(corner*90+(k%8)*90/7)*Math.PI/180;
    pos.push(centers[corner][0]+r*Math.cos(a),centers[corner][1]+r*Math.sin(a),z);
    uv.push(k/n,j/(sections.length-1));
   }
  }
  for(let j=0;j<sections.length-1;j++)for(let k=0;k<n;k++){
   let a=j*n+k,b=j*n+(k+1)%n,c=(j+1)*n+k,d=(j+1)*n+(k+1)%n;
   idx.push(a,b,c,b,d,c);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  return addMesh(p,g,mat);
 }
 track(()=>{
  // Ladder frame and axles, visible through the wheel wells.
  for(const x of [-.76,.76])box(p,.18,.23,8.75,x,.46,-.62,steel,.045);
  for(const z of [-4.25,-2.6,-.7,1.15,3.18])box(p,1.65,.13,.14,0,.45,z,steel,.025);
  for(const z of [-3.95,2.42]){
   const axle=cylinder(p,.095,.095,2.42,0,.54,z,steel,12);axle.rotation.z=Math.PI/2;
   ball(p,0,.54,z,.24,.18,.20,steel);
   for(const s of [-1,1]){
    rod(p,V(s*.79,.48,z-.48),V(s*1.11,.79,z+.16),.055,alloy);
    box(p,.12,.06,.93,s*.86,.40,z,steel,.025);
   }
  }
  // Living floor and walls stop behind the cab, leaving the cab pass-through clear.
  box(p,2.69,.16,5.49,0,.62,.94,woodMat,.045);
  box(p,2.78,.15,5.51,0,3.27,.94,paintMat,.07);
  box(p,2.65,.055,5.38,0,3.14,.94,woodMat,.02);
  const rearOpening=profile([[-.705,1.94],[.705,1.94],[.705,2.44],[-.705,2.44]],.04);
  endPanel(p,2.72,.70,3.22,rearOpening,paintMat,.14,3.68);
  endPanel(p,1.56,1.87,2.51,rearOpening,refSeal,.07,3.76);
  endPane(p,1.41,.50,2.19,3.76);
  // Camper side skins, with real window openings and a separate entry door.
  for(const side of [-1,1]){
   const x=side*1.355;
   if(side===1){
    lowerSkin(-1.78,-1.63,2.42,x);lowerSkin(-.50,3.68,2.42,x);
   }else lowerSkin(-1.78,3.68,2.42,x);
   const spans=side===1?[[-.50,1.25,-.31,1.06],[1.25,3.68,1.52,3.36]]:
    [[-1.78,.55,-1.53,.30],[.55,3.68,.84,3.35]];
   for(const [a,b,l,r] of spans){
    const outer=profile([[a,1.48],[b,1.48],[b,3.20],[a,3.20]],.045);
    const opening=profile([[l,1.99],[r,1.99],[r,2.75],[l,2.75]],.11);
    windowSkin(outer,opening,x,side);
    box(p,.022,.72,.024,side*1.405,2.37,(l+r)/2,refSeal,.006);
    box(p,.032,.045,.09,side*1.423,2.05,(l+r)/2+.04,alloy,.01);
   }
   // Rolled aluminum siding and straight, warm brown coach stripes.
   const panels=side===1?[[-.50,1.25,-.31,1.06],[1.25,3.68,1.52,3.36]]:
    [[-1.78,.55,-1.53,.30],[.55,3.68,.84,3.35]];
   for(const [a,b,l,r] of panels){
    for(let y=1.30;y<3.17;y+=.105){
     const intervals=y>1.94&&y<2.80?[[a,l-.025],[r+.025,b]]:[[a,b]];
     for(const [lo,hi] of intervals)if(hi-lo>.055){
      const rib=box(p,.012,.008,hi-lo,side*1.394,y,(lo+hi)/2,paintMat,.004);rib.castShadow=false;
     }
    }
    for(const [y,h,mat] of [[1.59,.105,trimMat],[1.72,.032,cream],[1.79,.042,trimMat],[2.99,.035,trimMat]]){
     box(p,.025,h,b-a-.015,side*1.423,y,(a+b)/2,mat,.008);
    }
    const grime=addMesh(p,new THREE.PlaneGeometry(b-a,.20),dirtDecalMat,side*1.435,1.35,(a+b)/2,false);
    grime.rotation.y=side*Math.PI/2;
   }
   fender(side,2.42,1.405);
   for(const z of [-1.30,-.18,3.27]){
    box(p,.035,.28,.52,side*1.405,1.05,z,refSeal,.035);
    box(p,.036,.245,.48,side*1.425,1.05,z,trimMat,.032);
    box(p,.045,.045,.11,side*1.451,1.09,z+.13,alloy,.012);
   }
   for(const z of [-1.67,3.53])box(p,.05,.073,.14,side*1.42,1.49,z,amberLens,.018);
   // Vertical corner extrusions and rivets.
   for(const z of [-1.74,3.62]){
    box(p,.042,1.67,.052,side*1.405,2.34,z,alloy,.018);
    for(let y=1.65;y<3.16;y+=.26)ball(p,side*1.432,y,z,.013,.014,.014,alloy);
   }
  }
  // Cab lower skins and shaped wheel openings. The bonnet sits ahead of the cab.
  box(p,2.41,.13,1.94,0,.64,-2.72,woodMat,.035);
  box(p,2.37,.66,.12,0,1.08,-3.53,paintMat,.045);
  for(const side of [-1,1]){
   lowerSkin(-4.96,-1.78,-3.95,side*1.245);
   fender(side,-3.95,1.28);
   const outer=profile([[-3.57,1.46],[-1.78,1.46],[-1.78,2.67],[-3.20,2.67]],.065);
   const opening=profile([[-3.42,1.65],[-1.92,1.65],[-1.92,2.54],[-3.13,2.54]],.095);
   windowSkin(outer,opening,side*1.215,side);
   // Pressed cab door skin above the dark rocker panel.
   flat(profile([[-3.26,1.06],[-1.86,1.06],[-1.86,1.46],[-3.39,1.46]],.035),side*1.303,paintMat);
   const dust=addMesh(p,new THREE.PlaneGeometry(1.34,.23),dirtDecalMat,side*1.311,1.20,-2.55,false);
   dust.rotation.y=side*Math.PI/2;
   // Door shut lines, handle, mirror arm and running board.
   box(p,.023,.69,.018,side*1.30,1.10,-1.83,refSeal,.005);
   box(p,.038,.076,.23,side*1.28,1.51,-2.08,refSeal,.02);
   box(p,.055,.032,.17,side*1.305,1.53,-2.08,alloy,.012);
   box(p,.31,.11,1.60,side*1.39,.56,-2.56,steel,.04);
   for(let z=-3.20;z<-1.88;z+=.14)box(p,.23,.014,.025,side*1.41,.622,z,alloy,.006);
   rod(p,V(side*1.24,1.86,-3.35),V(side*1.60,1.86,-3.30),.034,steel);
   box(p,.22,.38,.32,side*1.62,1.99,-3.28,steel,.065);
   box(p,.018,.29,.24,side*1.736,1.99,-3.28,refMirror,.025);
  }
  loft([[-4.94,2.34,1.12,1.40,.12],[-4.74,2.47,1.14,1.48,.14],
        [-4.12,2.50,1.17,1.54,.15],[-3.54,2.49,1.22,1.56,.12]],paintMat);
  // A continuous pressed bonnet skin with a low central crown and two creases.
  const hs=[[-4.94,1.05,1.40],[-4.74,1.095,1.48],[-4.12,1.10,1.54],[-3.54,1.125,1.56]];
  const hp=[],hu=[],hx=[],HN=28,HM=20;
  for(let j=0;j<=HM;j++)for(let i=0;i<=HN;i++){
   const t=j/HM,z=-4.94+t*1.40,u=i/HN*2-1;
   let k=0;while(k<hs.length-2&&z>hs[k+1][0])k++;
   const f=(z-hs[k][0])/(hs[k+1][0]-hs[k][0]);
   const w=mix(hs[k][1],hs[k+1][1],f),y=mix(hs[k][2],hs[k+1][2],f);
   const crown=(.025*(1-u*u)+.045*Math.exp(-Math.pow((Math.abs(u)-.68)/.17,2)))
    *Math.sin(Math.PI*t)*Math.max(0,1-Math.pow(Math.abs(u),12));
   hp.push(u*w,y+.004+crown,z);hu.push(i/HN,t);
   if(i<HN&&j<HM){const a=j*(HN+1)+i,b=a+HN+1;hx.push(a,b,a+1,a+1,b,b+1)}
  }
  const hg=new THREE.BufferGeometry();hg.setIndex(hx);
  hg.setAttribute('position',new THREE.Float32BufferAttribute(hp,3));
  hg.setAttribute('uv',new THREE.Float32BufferAttribute(hu,2));hg.computeVertexNormals();addMesh(p,hg,paintMat);
  for(const s of [-1,1]){
   tube(p,[V(s*.82,1.46,-4.81),V(s*.89,1.54,-4.26),V(s*.94,1.56,-3.59)],.012,trimMat);
   box(p,.22,.028,.26,s*.81,1.568,-3.76,refSeal,.025);
   for(let j=0;j<4;j++)box(p,.17,.015,.015,s*.81,1.588,-3.86+j*.061,alloy,.004);
  }
  // Raked windshield, rubber surround, wipers, cowl and cab roof.
  const corners=[V(-1.17,1.56,-3.57),V(1.17,1.56,-3.57),V(1.11,2.57,-3.22),V(-1.11,2.57,-3.22)];
  const wind=new THREE.BufferGeometry();
  wind.setAttribute('position',new THREE.Float32BufferAttribute(corners.flatMap(v=>v.toArray()),3));
  wind.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,1,1,0,1],2));
  wind.setIndex([0,2,1,0,3,2]);wind.computeVertexNormals();addMesh(p,wind,glass,0,0,0,false);
  for(let j=0;j<4;j++)rod(p,corners[j],corners[(j+1)%4],j%2?.052:.038,refSeal);
  for(const s of [-1,1]){
   rod(p,V(s*.86,1.59,-3.59),V(s*.44,1.90,-3.48),.016,steel);
   rod(p,V(s*.57,1.80,-3.52),V(s*.25,2.07,-3.43),.021,refSeal);
  }
  box(p,2.31,.25,.48,0,1.48,-3.35,refSeal,.075);
  loft([[-3.26,2.29,2.55,2.67,.055],[-3.05,2.42,2.58,2.73,.07],
        [-1.79,2.45,2.58,2.73,.07]],paintMat);
  // Sculpted cab-over sleeping pod, with inset side lights and a tapered nose.
  const podPts=[[-4.40,2.98],[-4.31,3.27],[-4.03,3.51],[-1.67,3.51],[-1.67,2.78],[-4.10,2.78]];
  for(const side of [-1,1]){
   const sh=profile(podPts,.13);
   const win=profile([[-2.91,2.96],[-2.04,2.96],[-2.04,3.33],[-2.91,3.33]],.085);
   windowSkin(sh,win,side*1.355,side);
  }
  loft([[-4.39,2.42,2.97,3.22,.11],[-4.20,2.67,2.83,3.43,.12],
        [-3.99,2.78,2.78,3.51,.12]],paintMat);
  box(p,2.73,.13,2.36,0,3.455,-2.83,paintMat,.06);
  box(p,2.70,.09,2.36,0,2.815,-2.83,paintMat,.04);
  box(p,2.60,.055,2.42,0,2.79,-2.91,woodMat,.025);
  for(const x of [-1.03,-.52,0,.52,1.03]){
   box(p,.13,.055,.045,x,3.34,-4.27,amberLens,.016);
  }
  // Glazed front window in the over-cab sleeping compartment.
  const podEnd=new THREE.Group();p.add(podEnd);podEnd.position.set(0,3.18,-4.36);podEnd.rotation.x=.32;
  const podOpening=profile([[-.955,-.16],[.955,-.16],[.955,.16],[-.955,.16]],.04);
  endPanel(podEnd,2.42,-.225,.225,podOpening,paintMat,.06,0);
  endPanel(podEnd,2.06,-.215,.215,podOpening,refSeal,.075,-.015);
  endPane(podEnd,1.91,.32,0,-.025);
  for(const side of [-1,1]){
   for(let z=-3.94;z<-1.78;z+=.105){
    if(z>-2.97&&z<-1.97)continue;
    box(p,.018,.014,.09,side*1.407,3.16,z,paintMat,.006);
   }
   box(p,.023,.041,2.04,side*1.42,2.91,-2.89,trimMat,.008);
  }
  // Period rectangular headlamps and horizontal grille.
  box(p,2.40,.48,.15,0,1.17,-4.90,paintMat,.055);
  box(p,1.34,.35,.09,0,1.19,-4.997,refSeal,.035);
  for(let y=1.055;y<1.35;y+=.061)box(p,1.24,.022,.045,0,y,-5.055,chromeMat,.008);
  for(const side of [-1,1]){
   box(p,.46,.34,.12,side*.94,1.18,-4.98,chromeMat,.035);
   box(p,.39,.27,.065,side*.94,1.19,-5.053,headlampGlass,.025);
   for(let j=-3;j<=3;j++)box(p,.009,.22,.008,side*.94+j*.048,1.19,-5.091,headlampRidge,.003);
   box(p,.39,.055,.045,side*.94,.995,-5.04,amberLens,.012);
  }
 });
 // Simple chrome motorhome bumper with rubber impact strip.
 const bumper=new THREE.Group();bumper.name='frontBumper';bumper.position.z=-5.02;p.add(bumper);
 box(bumper,2.66,.22,.28,0,.76,-.02,chromeMat,.065);
 box(bumper,2.39,.052,.025,0,.78,-.17,refSeal,.012);
 box(bumper,.43,.14,.03,0,.69,-.19,refSeal,.015);
 mergeRigidMeshes(bumper,bumper.children.slice());shell.push(bumper);
 track(()=>{
  // Side entry, folding steps and awning housing.
  box(p,.075,1.72,.15,1.355,2.34,-1.705,paintMat,.025);
  box(p,.075,.22,1.13,1.355,3.10,entryZ,paintMat,.025);
  for(const y of [.77,1.07])box(p,.055,.08,.065,1.412,y,-.49,alloy,.015);
  box(p,.55,.10,1.04,1.57,.36,entryZ,steel,.035);
  box(p,.36,.09,.91,1.92,.19,entryZ,alloy,.025);
  const roll=cylinder(p,.105,.105,5.12,1.46,3.08,.92,cream,20);roll.rotation.x=Math.PI/2;
  for(const z of [-1.68,3.52]){
   const cap=cylinder(p,.12,.12,.09,1.46,3.08,z,steel,16);cap.rotation.x=Math.PI/2;
  }
  box(p,.10,.035,5.08,1.53,3.00,.92,refSeal,.012);
  // Ladder at the rear corner on the entry side.
  for(const z of [3.24,3.57])tube(p,[V(1.45,.72,z),V(1.48,3.26,z),V(1.42,3.60,z),V(1.18,3.60,z)],.028,steel);
  for(let y=.88;y<3.43;y+=.29)rod(p,V(1.49,y,3.24),V(1.49,y,3.57),.022,alloy);
 });
 doorPivot=new THREE.Group();doorPivot.position.set(1.37,.67,-.50);p.add(doorPivot);
 box(doorPivot,.09,1.23,1.10,0,.615,-.555,paintMat,.035);
 box(doorPivot,.09,.26,1.10,0,2.18,-.555,paintMat,.035);
 for(const z of [-1.06,-.05])box(doorPivot,.09,.92,.09,0,1.68,z,paintMat,.025);
 for(const z of [-.955,-.155])box(doorPivot,.10,.86,.037,0,1.68,z,refSeal,.012);
 for(const y of [1.25,2.11])box(doorPivot,.10,.04,.82,0,y,-.555,refSeal,.012);
 box(doorPivot,.022,.80,.76,0,1.68,-.555,glass,.02);
 box(doorPivot,.014,.095,1.04,.052,.99,-.555,trimMat,.006);
 box(doorPivot,.014,.024,1.04,.052,1.06,-.555,cream,.006);
 box(doorPivot,.13,.08,.19,.055,1.03,-.91,alloy,.02);
 box(doorPivot,.12,.07,.19,-.055,1.03,-.91,alloy,.02);

 // Seats, wheel, cabinetry, bed and dining nook.
 for(let x of [-.67,.67]){
  cylinder(p,.13,.18,.37,x,.86,-2.68,metal);
  box(p,.60,.18,.64,x,1.1,-2.68,fabricMat,.07);
  box(p,.60,.91,.18,x,1.55,-2.39,fabricMat,.08);
  box(p,.42,.24,.17,x,2.04,-2.39,fabricMat,.06);
 }
 steeringWheel=addMesh(p,new THREE.TorusGeometry(.24,.035,8,28),dark,-.67,1.61,-3.1);steeringWheel.rotation.x=-.55;
 box(p,.71,.79,1.58,-.94,1.05,-.76,woodMat,.04);
 box(p,.78,.07,1.65,-.92,1.48,-.76,metal,.025);
 box(p,.49,.035,.51,-.92,1.53,-1.05,dark,.06);
 for(let z of [-.50,-.19]){cylinder(p,.115,.115,.025,-.92,1.54,z,dark);cylinder(p,.065,.065,.03,-.92,1.56,z,metal)}
 rod(p,V(-1.15,1.52,-1.2),V(-1.15,1.78,-1.2),.025,metal);
 rod(p,V(-1.15,1.78,-1.2),V(-.98,1.78,-1.2),.025,metal);
 box(p,.30,.40,.33,-.94,1.72,-.08,dark,.035);
 for(let z of [-1.3,-.70,-.1])box(p,.03,.37,.48,-.57,1.10,z,woodMat,.015);
 box(p,.65,.39,1.25,1.0,.91,1.08,fabricMat,.08);
 box(p,.13,.57,1.26,1.28,1.22,1.08,fabricMat,.05);
 cylinder(p,.05,.08,.66,.40,.99,1.12,metal);
 box(p,.70,.07,.93,.39,1.36,1.12,woodMat,.08);
 box(p,2.36,.36,1.55,0,.89,2.76,woodMat,.06);
 box(p,2.27,.21,1.49,0,1.16,2.76,bedMat,.09);
 box(p,1.95,.08,1.08,0,1.31,2.58,fabricMat,.04);
 for(let x of [-.65,.65])box(p,.75,.17,.43,x,1.38,3.24,bedMat,.09);
 for(let z of [-2.8,-1.8,-.8,.2,1.2,2.2,3.15]){
  if(z>-.1&&z<2.6)continue;
  box(p,.42,.38,.81,-1.08,2.74,z,woodMat,.03);
  box(p,.025,.035,.18,-.855,2.68,z,metal);
 }
 // Wardrobe near entrance, fridge, television and ceiling lights.
 box(p,.52,1.97,.76,-1.08,1.67,1.28,woodMat,.035);
 box(p,.035,.29,.035,-.80,1.66,1.52,metal);
 box(p,.47,.79,.52,-1.06,1.05,.43,metal,.025);
 box(p,.035,.66,.46,-.81,1.07,.43,dark,.02);
 box(p,.09,.69,1.03,-1.25,2.14,.45,dark,.035);
 tvScreen=addMesh(p,new THREE.PlaneGeometry(.91,.53),tvMat,-1.193,2.15,.45,false);
 tvScreen.rotation.y=Math.PI/2;
 tvLight=new THREE.PointLight(0x9bd2ff,0,4,2);tvLight.position.set(-.85,2.1,.45);p.add(tvLight);
 for(let z of [-2.15,-.2,2.25]){
  box(p,.49,.055,.27,0,2.98,z,lamp,.025);
  let l=new THREE.PointLight(0xffc47b,1.7,4,2);l.position.set(0,2.83,z);p.add(l);cabinLights.push(l);
 }
 track(()=>{
  // Low-profile rooftop air conditioner, vents and rear ladder fittings.
  if(rvState.roof){
   box(p,1.12,.10,1.18,0,3.39,.30,refSeal,.05);
   box(p,1.04,.34,1.10,0,3.57,.30,cream,.13);
   for(let i=0;i<8;i++){
    box(p,.018,.16,.035,.528,3.57,.00+i*.085,refSeal,.007);
    box(p,.018,.16,.035,-.528,3.57,.00+i*.085,refSeal,.007);
   }
   for(const z of [-1.20,2.54]){
    box(p,.65,.07,.66,0,3.39,z,refSeal,.035);
    box(p,.60,.12,.61,0,3.46,z,cream,.06);
   }
   for(const x of [-1.17,1.17]){
    for(const z of [2.84,3.48])rod(p,V(x,3.34,z),V(x,3.52,z),.021,alloy);
    rod(p,V(x,3.52,2.84),V(x,3.52,3.48),.023,alloy);
   }
  }
  for(const side of [-1,1]){
   box(p,.22,.35,.075,side*1.13,1.12,3.79,refSeal,.035);
   box(p,.16,.26,.055,side*1.13,1.12,3.84,redLamp,.025);
   const rear=new THREE.PointLight(0xff2d1e,.45,7,2);
   rear.position.set(side*1.13,1.12,3.90);p.add(rear);rearLights.push(rear);
  }
  box(p,2.58,.16,.24,0,.67,3.79,chromeMat,.05);
 });
 // Deployable awning shares the original gameplay pivot.
 awningGroup=new THREE.Group();awningGroup.position.set(1.45,3.06,.92);
 awningGroup.scale.x=.001;awningGroup.visible=false;p.add(awningGroup);
 box(awningGroup,2.65,.045,5.05,1.325,-.16,0,fabricMat,.02).rotation.z=-.11;
 rod(awningGroup,V(2.65,-.30,-2.51),V(2.65,-.30,2.51),.045,alloy);
 for(const z of [-2.43,2.43])rod(awningGroup,V(2.62,-.30,z),V(2.62,-3.03,z),.032,steel);
 for(let z=-2.35;z<=2.35;z+=.42)ball(awningGroup,2.62,-.36,z,.045,.065,.045,awningBulbMat);
 for(const z of [-1.65,1.65]){
  const light=new THREE.PointLight(0xffc174,0,8,2);light.position.set(2.48,-.48,z);
  rvRoot.add(light);awningLights.push(light);
 }
 for(const x of [-1.08,1.08])for(const z of [-3.95,2.95]){
  const jack=new THREE.Group();jack.position.set(x,.54,z);p.add(jack);
  cylinder(jack,.072,.072,.27,0,-.135,0,refSeal,10);
  cylinder(jack,.043,.043,.25,0,-.36,0,alloy,10);
  box(jack,.25,.055,.25,0,-.50,0,steel,.025);
  jack.scale.y=.001;jackGroups.push(jack);
 }
 // Four independently steered wheels. Each tread rotates around the axle only.
 for(const side of [-1,1])for(const z of [-3.95,2.42]){
  const w=new THREE.Group();wheelRoot.add(w);w.position.set(side*1.23,.54,z);
  const spin=new THREE.Group();w.add(spin);spin.scale.setScalar(1.17);
  const tire=cylinder(spin,.444,.444,.31,0,0,0,rubber,32);tire.rotation.z=Math.PI/2;
  const tread=new THREE.InstancedMesh(boxGeo(.135,.062,.115,.018),refTread,84);
  const stamp=new THREE.Object3D();let index=0;
  for(let k=0;k<28;k++)for(let row=-1;row<=1;row++){
   const a=(k+(row===0?.46:0))*TAU/28;
   stamp.position.set(row*.105,Math.cos(a)*.443,Math.sin(a)*.443);
   stamp.rotation.set(a,(row===0?1:-row)*.20,0);stamp.updateMatrix();
   tread.setMatrixAt(index++,stamp.matrix);
  }
  tread.castShadow=true;tread.receiveShadow=true;spin.add(tread);
  const face=side*.163;
  for(const r of [.34,.395]){
   const ring=addMesh(spin,new THREE.TorusGeometry(r,.009,6,32),rubber,face,0,0);
   ring.rotation.y=Math.PI/2;
  }
  const hub=cylinder(spin,.248,.248,.323,0,0,0,chromeMat,24);hub.rotation.z=Math.PI/2;
  const rim=addMesh(spin,new THREE.TorusGeometry(.231,.021,8,28),chromeMat,side*.17,0,0);rim.rotation.y=Math.PI/2;
  const cap=cylinder(spin,.095,.095,.35,0,0,0,chromeMat,16);cap.rotation.z=Math.PI/2;
  for(let k=0;k<8;k++){
   const a=k*TAU/8;
   ball(spin,side*.172,Math.cos(a)*.162,Math.sin(a)*.162,.026,.030,.030,chromeMat);
   ball(spin,side*.169,Math.cos(a+.39)*.215,Math.sin(a+.39)*.215,.016,.016,.016,refSeal);
  }
  mergeRigidMeshes(spin,spin.children.slice());
  wheelParts.push({w,spin,s:side,z});
 }
 for(const s of [-1,1]){
  const l=new THREE.SpotLight(0xffe6b3,0,40,.42,.45,1.5);
  l.position.set(s*.92,1.19,-5.10);
  const target=new THREE.Object3D();target.position.set(s*.8,.1,-23);
  p.add(target,l);l.target=target;headLights.push(l);
 }
 shell=mergeRigidMeshes(p,shell);
 const shellSet=new Set(shell);
 mergeRigidMeshes(p,p.children.filter(o=>o.isMesh&&!shellSet.has(o)&&o!==tvScreen));
 rvAssetRelease=bindMotorhomeModel(p);
}

buildRV();
buildVehicleEffects();

const defaults=[
 {name:'Alex',role:'Driver & mechanic',skin:0xc38e68,hair:0x39251a,top:0x556143,inner:0xa29777,pants:0x414b3c,boots:0x574334,style:'Jacket',hairStyle:'Short',build:1,pack:true,gloves:true,watch:true,glasses:false,beard:true},
 {name:'Maya',role:'Scout & observer',skin:0xad7755,hair:0x27211d,top:0x85543c,inner:0xb4a887,pants:0x3d4a40,boots:0x49382a,style:'Flannel',hairStyle:'Ponytail',build:.93,pack:true,gloves:false,watch:true,glasses:false,beard:false},
 {name:'Sam',role:'Chef & camp builder',skin:0xd2a17c,hair:0x51372a,top:0x627265,inner:0x9c7854,pants:0x4d503e,boots:0x50382c,style:'Puffer',hairStyle:'Beanie',build:1.07,pack:false,gloves:false,watch:true,glasses:false,beard:true}
];
let profiles=defaults.map(x=>({...x}));
try{let saved=JSON.parse(localStorage.getItem('wildland-profiles')||'null');if(Array.isArray(saved)&&saved.length===3)profiles=defaults.map((v,i)=>({...v,...saved[i]}))}catch{}
function saveProfiles(){try{localStorage.setItem('wildland-profiles',JSON.stringify(profiles));localStorage.setItem('wildland-rv',JSON.stringify({type:rvState.type,paint:rvState.paint,trim:rvState.trim,roof:rvState.roof}))}catch{}}
try{let saved=JSON.parse(localStorage.getItem('wildland-rv')||'null');if(saved){Object.assign(rvState,{type:saved.type||rvState.type,paint:[0x343839,0xb7a789,0xd7c9a8].includes(saved.paint)?0xd7c8ac:(saved.paint??rvState.paint),trim:[0x242b28,0x344b3d,0x76674d].includes(saved.trim)?0x76543e:(saved.trim??rvState.trim),roof:saved.roof??true});buildRV()}}catch{}

// Woven fabric and hair strands provide close-up detail on the crew rigs.
const hairMap=textureCanvas(256,(ctx,n)=>{
 let r=rng(528);ctx.fillStyle='#b2a393';ctx.fillRect(0,0,n,n);
 for(let i=0;i<6500;i++){
  let x=r()*n,y=r()*n;ctx.strokeStyle=r()>.5?'#71625395':'#e0cfac80';ctx.lineWidth=.45+r()*.8;
  ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+2,y+5,x+(r()-.3)*7,y+8+r()*12);ctx.stroke();
 }
});
// A fitted hair surface follows the hairline around the face and nape.
const scalpGeo=(()=>{
 let pos=[],uv=[],idx=[],N=64,M=24;
 for(let j=0;j<=M;j++)for(let i=0;i<=N;i++){
  let a=i/N*TAU,front=Math.max(0,-Math.sin(a)),back=Math.max(0,Math.sin(a));
  let limit=1.68-.57*front+.20*back+Math.sin(a*5)*.035,t=j/M*limit;
  pos.push(Math.sin(t)*Math.cos(a)*.146,.06+Math.cos(t)*.182,Math.sin(t)*Math.sin(a)*.146);
  uv.push(i/N,j/M);
  if(j<M&&i<N){let k=j*(N+1)+i;idx.push(k,k+1,k+N+1,k+1,k+N+2,k+N+1)}
 }
 let g=new THREE.BufferGeometry();g.setIndex(idx);g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();return g;
})();
const torsoGeo=new THREE.CylinderGeometry(.195,.158,.42,18,2);
const upperLimbGeo=new THREE.CapsuleGeometry(.068,.16,8,20);
const lowerLimbGeo=new THREE.CapsuleGeometry(.059,.14,8,20);
const thighGeo=new THREE.CapsuleGeometry(.082,.25,8,20);
const shinGeo=new THREE.CapsuleGeometry(.067,.23,8,20);
function makeFaceSurface(){
 const p=[],uv=[],ix=[],N=64,M=40;
 const gauss=(x,c,w)=>Math.exp(-(((x-c)/w)**2));
 for(let j=0;j<=M;j++)for(let i=0;i<=N;i++){
  const v=j/M, a=i/N*TAU, y=-.112+v*.345;
  const taper=Math.pow(Math.max(.0001,Math.sin(Math.PI*v)),.34);
  const jaw=.82+.18*smooth(.04,.48,v);
  const x=.143*taper*jaw*Math.cos(a);
  let z=.143*taper*Math.sin(a)-.004;
  const front=Math.pow(Math.max(0,-Math.sin(a)),8);
  const nose=.050*gauss(x,0,.030)*gauss(y,.055,.051);
  const cheek=.016*(gauss(x,.072,.043)+gauss(x,-.072,.043))*gauss(y,.035,.036);
  const socket=.012*(gauss(x,.055,.034)+gauss(x,-.055,.034))*gauss(y,.087,.019);
  const chin=.012*gauss(x,0,.060)*gauss(y,-.067,.031);
  z+=front*(socket-nose-cheek-chin);
  p.push(x,y,z);uv.push(i/N,v);
  if(j<M&&i<N){const k=j*(N+1)+i;ix.push(k,k+N+1,k+1,k+1,k+N+1,k+N+2)}
 }
 const g=new THREE.BufferGeometry();g.setIndex(ix);
 g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();return g;
}
const faceSurface=makeFaceSurface();
function makePerson(pr){
 let g=new THREE.Group(),skin=std(pr.skin,{roughness:.88}),hair=std(pr.hair,{map:hairMap,roughness:.87,bumpMap:hairMap,bumpScale:.013}),top=std(pr.top,{map:clothPbr.map,normalMap:clothPbr.normalMap,roughnessMap:clothPbr.roughnessMap,roughness:.93}),inner=std(pr.inner,{map:clothPbr.map,normalMap:clothPbr.normalMap,roughnessMap:clothPbr.roughnessMap}),pants=std(pr.pants,{map:clothPbr.map,normalMap:clothPbr.normalMap,roughnessMap:clothPbr.roughnessMap}),boots=std(pr.boots),strap=std(0x5b503b);
 let scale=pr.build||1;g.scale.set(scale,scale,scale);
 let hips=new THREE.Group();g.add(hips);hips.position.y=.91;
 box(hips,.39,.22,.24,0,.035,0,pants,.07);
 let torso=new THREE.Group();hips.add(torso);torso.position.y=.10;
 let base=addMesh(torso,torsoGeo,inner,0,.25,0);base.scale.set(1.04,1.12,.67);
 let coat=addMesh(torso,torsoGeo,top,0,.27,.018);coat.scale.set(1.11,1,.69);
 for(let side of [-1,1])ball(torso,side*.185,.43,.015,.088,.095,.103,top);
 box(torso,.35,.035,.235,0,.048,.015,top,.015);
 if(pr.style==='Flannel'){for(let x of [-.15,-.05,.05,.15])box(torso,.014,.39,.012,x,.27,-.127,strap);for(let y of [.12,.23,.34,.45])box(torso,.40,.012,.012,0,y,-.129,strap)}
 if(pr.style==='Puffer'){for(let y of [.12,.23,.34,.45])box(torso,.43,.025,.255,0,y,.015,top,.012)}
 if(pr.style==='Vest'){box(torso,.11,.18,.055,-.15,.20,-.14,strap,.015);box(torso,.11,.18,.055,.15,.20,-.14,strap,.015)}
 box(torso,.022,.42,.025,0,.26,-.13,metal);
 // Collar, pocket flaps and shoulder seams.
 for(let side of [-1,1]){
  let collar=box(torso,.13,.095,.10,side*.087,.49,-.048,top,.025);collar.rotation.z=side*.25;
  box(torso,.12,.135,.042,side*.115,.235,-.125,top,.025);
  box(torso,.13,.038,.048,side*.115,.296,-.133,top,.012);
  ball(torso,side*.115,.281,-.16,.014,.014,.008,metal);
  box(torso,.065,.040,.22,side*.17,.48,.01,top,.015);
 }
 cylinder(torso,.075,.085,.13,0,.52,0,skin);
 let head=new THREE.Group();torso.add(head);head.position.y=.63;
 addMesh(head,faceSurface,skin);
 const lip=std(new THREE.Color(pr.skin).lerp(new THREE.Color(0x9b5146),.38));
 const sclera=std(0xd4c8b8,{roughness:.40}),iris=std(0x514632,{roughness:.32});
 for(let side of [-1,1]){
  ball(head,side*.139,.052,0,.024,.047,.029,skin);
  ball(head,side*.055,.088,-.125,.027,.012,.014,sclera);
  ball(head,side*.055,.088,-.138,.011,.010,.005,iris);
  ball(head,side*.055,.088,-.142,.005,.007,.003,dark);
  ball(head,side*.052,.093,-.145,.0025,.0025,.002,sclera);
  let brow=box(head,.059,.013,.018,side*.055,.115,-.125,hair,.006);
  brow.rotation.z=side*.09;
  ball(head,side*.020,.031,-.170,.017,.014,.018,skin);
 }
 ball(head,0,-.010,-.135,.040,.009,.013,lip);
 ball(head,0,-.021,-.133,.035,.009,.012,lip);
 addMesh(head,scalpGeo,hair);
 // Nape and sideburns join the hairline to the head.
 ball(head,0,.10,.095,.124,.098,.055,hair);
 for(let side of [-1,1])ball(head,side*.123,.086,.04,.025,.065,.068,hair);
 if(pr.hairStyle==='Swept')ball(head,0,.196,-.047,.137,.068,.13,hair);
 if(pr.hairStyle==='Ponytail'){ball(head,0,.06,.135,.086,.13,.085,hair);ball(head,0,-.035,.18,.06,.115,.06,hair)}
 if(pr.hairStyle==='Bun')ball(head,0,.19,.13,.09,.09,.09,hair);
 if(pr.hairStyle==='Beanie'||pr.hairStyle==='Cap'){ball(head,0,.18,.005,.151,.10,.151,top);cylinder(head,.149,.149,.037,0,.153,0,top);if(pr.hairStyle==='Cap')box(head,.23,.024,.17,0,.15,-.15,top,.035)}
 if(pr.beard)ball(head,0,-.035,-.077,.099,.061,.072,hair);
 if(pr.glasses)for(let s of [-1,1])box(head,.095,.059,.025,s*.061,.087,-.146,dark,.02);
 if(pr.pack){box(torso,.29,.38,.17,0,.25,.19,strap,.075);box(torso,.23,.17,.10,0,.17,.285,top,.055);
  box(torso,.20,.015,.018,0,.252,.333,metal,.006);
  for(let side of [-1,1]){
   box(torso,.055,.21,.115,side*.145,.19,.23,strap,.022);
   box(torso,.045,.045,.022,side*.10,.26,.34,metal,.008);
  }
  box(torso,.14,.032,.035,0,.455,.18,strap,.012);
  for(let x of [-.095,.095])box(torso,.021,.27,.018,x,.26,.276,strap,.009);for(let s of [-1,1])box(torso,.045,.41,.04,s*.16,.28,-.12,strap,.01)}
 let arms=[],legs=[];
 for(let s of [-1,1]){
  let a=new THREE.Group();torso.add(a);a.position.set(s*.225,.43,0);
  let upper=addMesh(a,upperLimbGeo,top,0,-.135,0);upper.scale.z=1.13;
  let fore=new THREE.Group();a.add(fore);fore.position.y=-.27;
  let lower=addMesh(fore,lowerLimbGeo,top,0,-.12,0);lower.scale.z=1.12;
  let handMat=pr.gloves?strap:skin;
  ball(fore,0,-.265,0,.055,.068,.046,handMat);
  ball(fore,-s*.047,-.265,-.014,.022,.043,.025,handMat);
  for(let k=0;k<3;k++)ball(fore,(k-1)*.025,-.31,-.004,.017,.038,.024,handMat);
  if(s===1&&pr.watch)cylinder(fore,.074,.074,.035,0,-.216,0,metal);
  arms.push({a,fore,s});
  let l=new THREE.Group();hips.add(l);l.position.set(s*.105,-.045,0);
  let thigh=addMesh(l,thighGeo,pants,0,-.20,0);thigh.scale.z=1.16;
  let knee=new THREE.Group();l.add(knee);knee.position.y=-.39;
  let shin=addMesh(knee,shinGeo,pants,0,-.18,0);shin.scale.z=1.16;
  let ankle=new THREE.Group();knee.add(ankle);ankle.position.y=-.39;
  box(ankle,.17,.13,.30,0,0,-.06,boots,.045);
  box(ankle,.175,.027,.30,0,-.058,-.06,dark,.015);
  for(let z of [-.16,-.11,-.06])box(ankle,.105,.012,.015,0,.068,z,strap,.005);
  legs.push({l,knee,ankle,s});
 }
 // Batch only within each joint so the articulated rig remains independent.
 for(let joint of [hips,torso,head,...arms.flatMap(o=>[o.a,o.fore]),...legs.flatMap(o=>[o.l,o.knee,o.ankle])]){
  mergeRigidMeshes(joint,[...joint.children].filter(o=>o.isMesh));
 }
 g.userData.rig={hips,torso,head,arms,legs};
 g.userData.releaseAsset=assets.bindModel(pr.name.toLowerCase(),g,[hips],{height:1.83,actor:true,profile:pr});return g;
}
function posePerson(g,t,speed=0,mode='foot',activity=null){
 assets.pose(g,mode,speed);
 let r=g.userData.rig;if(!r)return;
 // Integrate gait phase over time so speed changes cannot reset the pose.
 let dt=r.lastT===undefined?0:clamp(t-r.lastT,0,.06);r.lastT=t;
 r.phase=(r.phase||0)+dt*(7+Math.min(speed,5)*.85);
 let target=clamp(speed/3.4,0,1),blend=1-Math.exp(-dt*10);
 r.amp=mix(r.amp||0,target,blend);
 let seated=mode==='drive'||mode==='sit';
 r.sit=mix(r.sit||0,seated?1:0,1-Math.exp(-dt*12));
 let amp=r.amp*(1-r.sit),phase=r.phase,sit=r.sit;
 r.hips.position.y=mix(.91,.52,sit)-amp*.012*Math.abs(Math.cos(phase));
 r.hips.position.x=Math.sin(phase)*amp*.022;
 r.torso.rotation.z=Math.sin(phase)*amp*.045;
 r.torso.rotation.x=-amp*.075;
 r.torso.rotation.y=Math.sin(phase)*amp*.035;
 r.head.rotation.y=Math.sin(t*.55)*.065;
 r.head.rotation.x=amp*.035;
 for(let {l,knee,ankle,s} of r.legs){
  let ph=phase+(s>0?0:Math.PI);
  let forward=Math.sin(ph)*(.24+clamp(speed/5,0,1)*.13)*amp;
  let lift=Math.max(0,Math.cos(ph))*.105*amp;
  let down=.78-lift-.014*amp,z=-forward;
  let dist=clamp(Math.hypot(down,z),.05,.7799);
  let bend=-Math.acos(clamp((dist*dist-2*.39*.39)/(2*.39*.39),-1,1));
  let hip=Math.atan2(-z,down)-Math.atan2(.39*Math.sin(bend),.39+.39*Math.cos(bend));
  l.rotation.x=mode==='jump'?.48+s*.08:mix(hip,1.20,sit);
  knee.rotation.x=mode==='jump'?-1.05:mix(bend,-1.50,sit);
  ankle.rotation.x=mode==='jump'?.35:mix(-(hip+bend),.30,sit);
 }
 for(let {a,fore,s} of r.arms){
  const cooking=activity?.kind==='cook'&&performance.now()<activity.until;
  const reach=cooking?.85+Math.sin(t*7+s)*.20:0;
  a.rotation.x=mix(-Math.sin(phase)*s*amp*.66+reach,mode==='drive'?1.05:.28,sit);
  a.rotation.z=s*.035;
  fore.rotation.x=mix(.16+amp*.16,mode==='drive'?.70:.36,sit);
 }
}
let people=profiles.map((p,i)=>({pos:V(i===0?16:0,0,i===0?-6:0),local:V(i===1?.35:-.25,.68,i===1?1.8:2.25),yaw:2.25,mode:i===0?'foot':'inside',group:makePerson(p),energy:100,hunger:100,health:100,walk:0,seat:null}));
people.forEach(p=>scene.add(p.group));
let active=0;
function rebuildPerson(i){let p=people[i];p.group.userData.releaseAsset?.();scene.remove(p.group);p.group=makePerson(profiles[i]);scene.add(p.group)}
function worldPos(p){
 const attached=p.mode==='inside'||p.mode==='drive'||p.mode==='sit'||p.mode==='sleep'&&p.seat==='bed';
 const pos=attached?rvRoot.localToWorld(p.local.clone()):p.pos.clone();
 pos.y+=p.jumpHeight||0;return pos;
}
function beginJump(){
 const p=people[active];
 if(!['foot','inside'].includes(p.mode)||(p.jumpHeight||0)>.01||p.jumpVelocity>0)return;
 p.jumpVelocity=p.mode==='inside'?1.9:4.1;
}
function updateJump(p,dt){
 if(!p.jumpVelocity&&!p.jumpHeight)return;
 const ceiling=p.mode==='inside'?.19:1;
 p.jumpHeight=Math.max(0,(p.jumpHeight||0)+(p.jumpVelocity||0)*dt);
 p.jumpVelocity=(p.jumpVelocity||0)-9.8*dt;
 if(p.jumpHeight>=ceiling){p.jumpHeight=ceiling;p.jumpVelocity=Math.min(0,p.jumpVelocity)}
 if(p.jumpHeight===0&&p.jumpVelocity<0)p.jumpVelocity=0;
}
function rvLocal(v){return rvRoot.worldToLocal(v.clone())}
function rvPoint(x,y,z){return rvRoot.localToWorld(V(x,y,z))}

// Camping equipment and a shared camp inventory.
const campRoot=new THREE.Group();scene.add(campRoot);
let camp={items:[
 {id:1,kind:'fire',x:15.2,z:-2.3,yaw:0},
 {id:2,kind:'chair',x:16.8,z:-1.6,yaw:1.8},
 {id:3,kind:'chair',x:13.4,z:-3.1,yaw:-1.2},
 {id:4,kind:'table',x:14.7,z:-4.7,yaw:.2},
 {id:5,kind:'lamp',x:14.7,z:-4.7,yaw:0}
],wood:8,rations:8,water:5,waypoint:null},campObjects=new Map(),nextItem=6;
const itemNames={fire:'Campfire',tent:'Tent',bed:'Camp bed',lamp:'Lantern',chair:'Folding chair',table:'Camp table',grate:'Cooking grate'};

const smokeTexture=textureCanvas(128,(ctx,n)=>{
 let r=rng(52);ctx.clearRect(0,0,n,n);
 for(let i=0;i<110;i++){
  let a=r()*TAU,dist=r()*n*.35,x=n/2+Math.cos(a)*dist,y=n/2+Math.sin(a)*dist,sz=5+r()*17;
  let g=ctx.createRadialGradient(x,y,0,x,y,sz);g.addColorStop(0,'#c7c2ae35');g.addColorStop(1,'#bcb7a400');
  ctx.fillStyle=g;ctx.fillRect(x-sz,y-sz,sz*2,sz*2);
 }
});
const smokeSpriteMat=new THREE.SpriteMaterial({map:smokeTexture,color:0xaca99d,transparent:true,opacity:.3,depthWrite:false});

const fireUniforms={uTime:{value:0}};
// CAMP MATERIALS
const campEndMap=textureCanvas(256,(ctx,n)=>{
 const r=rng(643);ctx.fillStyle='#b59664';ctx.fillRect(0,0,n,n);
 for(let i=2;i<120;i+=2+r()*3){
  ctx.strokeStyle=r()>.5?'#806443':'#c4a773';ctx.lineWidth=.7+r()*1.4;ctx.beginPath();
  for(let j=0;j<=120;j++){
   const a=j*TAU/120,rad=i*(1+.05*Math.sin(a*3+i*.07)+.025*Math.cos(a*7));
   const x=126+Math.cos(a)*rad,y=129+Math.sin(a)*rad;
   if(!j)ctx.moveTo(x,y);else ctx.lineTo(x,y);
  }ctx.stroke();
 }
 for(let j=0;j<5;j++){let a=r()*TAU;ctx.strokeStyle='#60462d';ctx.lineWidth=1.5;ctx.beginPath();
  ctx.moveTo(126+Math.cos(a)*45,129+Math.sin(a)*45);
  ctx.lineTo(126+Math.cos(a+.04)*125,129+Math.sin(a+.04)*125);ctx.stroke()}
});
const campEndMat=std(0xffffff,{map:campEndMap,normalMap:woodMat.normalMap,roughnessMap:woodMat.roughnessMap,aoMap:woodMat.aoMap,aoMapIntensity:.68,normalScale:new THREE.Vector2(.38,.38),roughness:1});
const campCloth=std(0x777c56,{map:fabric,normalMap:fabricMat.normalMap,roughnessMap:fabricMat.roughnessMap,aoMap:fabricMat.aoMap,aoMapIntensity:.72,normalScale:new THREE.Vector2(.42,.42),roughness:1,side:THREE.DoubleSide});
const campFlame=new THREE.ShaderMaterial({
 uniforms:fireUniforms,transparent:true,depthWrite:false,side:THREE.DoubleSide,
 vertexShader:`varying vec2 vUv;varying float vSeed;
 void main(){vUv=uv;vSeed=modelMatrix[3].x*2.1+modelMatrix[3].z*3.4;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec2 vUv;varying float vSeed;uniform float uTime;
 float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
 void main(){
  float y=vUv.y,x=(vUv.x-.5)*2.,t=uTime;
  float turbulence=n(vec2(x*3.+vSeed,y*3.-t*2.4))*.60+n(vec2(x*8.-vSeed,y*7.-t*4.))*.28
   +n(vec2(x*17.,y*15.-t*6.))*.12;
  x+=sin(y*7.-t*2.5+vSeed)*y*.20+(turbulence-.5)*(.30+y*.7);
  float width=pow(max(.001,1.-y),.68)*.72;
  float shape=1.-smoothstep(width*.42,width,abs(x));
  float density=shape*smoothstep(0.,.11,y)*(1.-smoothstep(.65,1.,y+turbulence*.11));
  density*=smoothstep(.16,.48,turbulence+shape*.22);
  float heat=clamp(shape*.75+(1.-y)*.4-turbulence*.16,0.,1.);
  vec3 col=mix(vec3(1.8,.09,.005),vec3(3.2,.66,.065),heat);
  col=mix(col,vec3(4.,2.1,.58),smoothstep(.77,.99,heat)*(1.-y));
  gl_FragColor=vec4(col,density*.72);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
 }`
});
function makeCampItem(kind){
 let g=new THREE.Group(),lights=[],fx=null;
 let sizes={fire:1.8,tent:3.7,bed:2.1,lamp:.8,chair:1.15,table:1.6,grate:1.3};
 let size=sizes[kind]||1,ao=new THREE.Mesh(contactGeo,contactMat);
 ao.scale.set(size,1,size);ao.position.y=.035;ao.renderOrder=1;g.add(ao);

 if(kind==='fire'){
  const r=rng(823),logs=[];
  for(let i=0;i<13;i++){
   const a=i*TAU/13,sz=.15+r()*.075;
   const rock=addMesh(g,rockGeo,graniteMat,Math.cos(a)*.68,.11,Math.sin(a)*.68);
   rock.scale.set(sz*1.2,sz*.78,sz);rock.rotation.y=a+r();logs.push(rock);
  }
  for(let i=0;i<5;i++){
   const a=i*TAU/5+.2,dir=V(Math.cos(a),0,Math.sin(a));
   const start=dir.clone().multiplyScalar(.48);start.y=.18;
   const end=dir.clone().multiplyScalar(-.20);end.y=.46+r()*.07;
   const delta=end.clone().sub(start),mid=start.clone().lerp(end,.5);
   const log=cylinder(g,.095,.13,delta.length(),mid.x,mid.y,mid.z,bark,12);
   log.quaternion.setFromUnitVectors(V(0,1,0),delta.clone().normalize());logs.push(log);
   const cap=addMesh(g,new THREE.CircleGeometry(.10,16),campEndMat,start.x,start.y,start.z);
   cap.quaternion.setFromUnitVectors(V(0,0,1),delta.clone().normalize().negate());logs.push(cap);
  }
  mergeRigidMeshes(g,logs);
  fx=new THREE.Group();g.add(fx);
  for(let i=0;i<7;i++){
   const a=i*2.399,rad=i===0?0:.11+r()*.12,hh=.60+r()*.55;
   const f=addMesh(fx,new THREE.PlaneGeometry(.41+r()*.24,hh),campFlame,
    Math.cos(a)*rad,.27+hh/2,Math.sin(a)*rad,false);
   f.rotation.y=a;
  }
  const l=new THREE.PointLight(0xff883b,18,13,2);l.position.y=1;g.add(l);lights.push(l);
  const eg=new THREE.BufferGeometry(),arr=new Float32Array(45*3);
  for(let i=0;i<45;i++){arr[i*3]=(hash(i,1)-.5)*.7;arr[i*3+1]=hash(i,2)*2.3;arr[i*3+2]=(hash(i,3)-.5)*.7}
  eg.setAttribute('position',new THREE.BufferAttribute(arr,3));
  const emb=new THREE.Points(eg,new THREE.PointsMaterial({color:0xffa653,size:.026,transparent:true,opacity:.75,depthWrite:false}));
  g.add(emb);g.userData.embers=emb;g.userData.smoke=[];
  for(let i=0;i<9;i++){const m=new THREE.Sprite(smokeSpriteMat.clone());g.add(m);g.userData.smoke.push(m)}
 }else if(kind==='tent'){
  let cloth=std(0x9c7545,{map:clothPbr.map,normalMap:clothPbr.normalMap,roughnessMap:clothPbr.roughnessMap,side:THREE.DoubleSide});
  let v=new Float32Array([-1.25,0,-1.6, 0,1.8,-1.6, 0,1.8,1.6, -1.25,0,-1.6,0,1.8,1.6,-1.25,0,1.6, 0,1.8,-1.6,1.25,0,-1.6,1.25,0,1.6,0,1.8,-1.6,1.25,0,1.6,0,1.8,1.6]);
  let geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(v,3));geo.computeVertexNormals();addMesh(g,geo,cloth);
  box(g,2.45,.05,3.15,0,.025,0,dark);rod(g,V(0,0,-1.6),V(0,1.85,-1.6),.03,metal);rod(g,V(0,0,1.6),V(0,1.85,1.6),.03,metal);
  rod(g,V(0,1.8,-1.6),V(0,1.8,1.6),.025,metal);
 }else if(kind==='bed'){
  box(g,.86,.18,1.95,0,.14,0,trimMat,.08);box(g,.76,.13,1.54,0,.29,.12,bedMat,.08);box(g,.65,.13,.35,0,.30,-.72,fabricMat,.07);
 }else if(kind==='lamp'){
  cylinder(g,.18,.21,.09,0,.07,0,dark);cylinder(g,.16,.16,.33,0,.27,0,lamp);cylinder(g,.16,.20,.08,0,.47,0,dark);
  for(let s of [-1,1])rod(g,V(s*.15,.10,0),V(s*.15,.48,0),.016,metal);
  let l=new THREE.PointLight(0xffc27e,9,7,2);l.position.y=.46;g.add(l);lights.push(l);
 }else if(kind==='chair'){
  function clothSurface(back){
   const p=[],uv=[],ix=[],N=12;
   for(let j=0;j<=N;j++)for(let i=0;i<=N;i++){
    const u=i/N,v=j/N,x=(u-.5)*.61;
    if(back)p.push(x,.50+v*.62,.25+v*.12+Math.sin(u*Math.PI)*.035);
    else p.push(x,.50-Math.sin(u*Math.PI)*Math.sin(v*Math.PI)*.075,(v-.5)*.57);
    uv.push(u,v);
    if(i<N&&j<N){const k=j*(N+1)+i;ix.push(k,k+1,k+N+1,k+1,k+N+2,k+N+1)}
   }
   const geo=new THREE.BufferGeometry();geo.setIndex(ix);
   geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
   geo.computeVertexNormals();addMesh(g,geo,campCloth);
  }
  clothSurface(false);clothSurface(true);
  for(const s of [-1,1]){
   const x=s*.30;
   rod(g,V(x,.035,-.33),V(x,.53,.27),.024,metal);
   rod(g,V(x,.035,.34),V(x,.53,-.27),.024,metal);
   rod(g,V(x,.50,.27),V(x,1.13,.38),.024,metal);
   rod(g,V(x,.49,-.25),V(x,.74,-.25),.021,metal);
   box(g,.14,.045,.62,x,.75,.035,campCloth,.018);
   for(const z of [-.33,.34])box(g,.095,.043,.12,x,.026,z,dark,.018);
   ball(g,x,.28,0,.039,.039,.039,metal);
  }
  rod(g,V(-.30,1.13,.38),V(.30,1.13,.38),.019,metal);
// TABLE
 }else if(kind==='table'){
  for(let i=0;i<5;i++)box(g,1.3,.045,.145,0,.74,(i-2)*.155,woodMat,.016);
  for(const x of [-.50,.50]){
   box(g,.075,.075,.76,x,.684,0,metal,.018);
   for(const z of [-.27,.27]){
    rod(g,V(x*1.08,.03,z*1.08),V(x,.68,z),.027,metal);
    box(g,.095,.04,.095,x*1.08,.025,z*1.08,dark,.018);
    cylinder(g,.018,.018,.009,x,.767,z,metal,10);
   }
   rod(g,V(x,.22,-.27),V(x,.64,.27),.014,metal);
  }
 }else if(kind==='grate'){
  for(let x of [-.42,.42])for(let z of [-.35,.35])rod(g,V(x,0,z),V(x,.46,z),.023,metal);
  for(let i=-4;i<=4;i++)rod(g,V(i*.1,.46,-.38),V(i*.1,.46,.38),.018,metal);
 }
 g.userData.fx=fx;g.userData.lights=lights;return g;
}
function syncCampObjects(){
 let ids=new Set(camp.items.map(o=>o.id));
 for(let [id,g] of campObjects)if(!ids.has(id)){campRoot.remove(g);campObjects.delete(id)}
 for(let item of camp.items)if(!campObjects.has(item.id)){let g=makeCampItem(item.kind);g.position.set(item.x,height(item.x,item.z),item.z);g.rotation.y=item.yaw||0;g.userData.placedAt=performance.now();campRoot.add(g);campObjects.set(item.id,g)}
}

// Wildlife is observable and reacts to people, lights and time of day.
let animals=[],animalRoot=new THREE.Group();scene.add(animalRoot);

const furMap=textureCanvas(256,(ctx,n)=>{
 let r=rng(805);ctx.fillStyle='#ccc2ae';ctx.fillRect(0,0,n,n);
 for(let i=0;i<9500;i++){
  let x=r()*n,y=r()*n;ctx.strokeStyle=r()>.5?'#776c5975':'#ebdec780';ctx.lineWidth=.45+r()*.7;
  ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+2,y+3,x+1+r()*4,y+5+r()*11);ctx.stroke();
 }
});
function animalModel(kind){
 let g=new THREE.Group(),col=({deer:0x936b43,elk:0x765535,rabbit:0x9c8970,boar:0x594a39,bear:0x523b28,wolf:0x7b8071,lion:0xb38b55})[kind]||0x77553a;
 let m=std(col,{map:furMap,bumpMap:furMap,bumpScale:.027,roughness:1}),belly=std(0xb6a17b,{map:furMap}),nose=std(0x30271f);
 let small=kind==='rabbit',heavy=kind==='bear'||kind==='boar',pred=['bear','wolf','lion'].includes(kind);
 let length=small?.36:heavy?1.55:1.3,bodyY=small?.23:heavy?1.02:1.15,wide=small?.17:heavy?.53:.36;
 // A continuous elliptical torso connects the shoulders and haunches.
 function coatBody(){
  let stations=[
   [-.55,.12,.22,.36],[-.43,.16,.70,.91],[-.23,.11,.95,1.13],
   [.02,0,1,.95],[.27,-.03,.90,.93],[.44,.00,.60,.70],[.54,.04,.06,.12]
  ];
  let curve=new THREE.CatmullRomCurve3(stations.map(([z,y,w])=>V(z,y,w)));
  let radii=new THREE.CatmullRomCurve3(stations.map(([z,y,w,h],i)=>V(i,h,0)));
  let pos=[],uv=[],cols=[],idx=[],N=20,M=24;
  for(let j=0;j<=M;j++){
   let t=j/M,v=curve.getPoint(t),rad=radii.getPoint(t).y;
   for(let i=0;i<=N;i++){
    let a=i/N*TAU,up=Math.cos(a),side=Math.sin(a);
    pos.push(side*wide*Math.max(.01,v.z),bodyY+v.y*wide+up*wide*Math.max(.02,rad),v.x*length);
    uv.push(i/N,j/M);
    let shade=up<-.35?.76+.12*(up+1):.97;cols.push(shade,shade*.99,shade*.96);
    if(j<M&&i<N){let k=j*(N+1)+i;idx.push(k,k+N+1,k+1,k+1,k+N+1,k+N+2)}
   }
  }
  let geo=new THREE.BufferGeometry();geo.setIndex(idx);
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));geo.computeVertexNormals();
  let coat=m.clone();coat.vertexColors=true;withHeightHaze(coat);addMesh(g,geo,coat);
 }
 coatBody();
 let neck=new THREE.Group();g.add(neck);neck.position.set(0,bodyY,-length*.32);
 ball(neck,0,small?.04:.18,-.10,wide*.71,wide*.95,wide*.67,m);
 ball(neck,0,small?.06:.32,-.24,wide*.71,wide*.69,wide*.88,m);
 ball(neck,0,small?.03:.25,-.43,wide*.48,wide*.40,wide*.45,nose);
 for(let s of [-1,1]){
  ball(neck,s*wide*.46,small?.10:.37,-.30,wide*.09,wide*.09,wide*.09,dark);
  let ear=ball(neck,s*wide*.49,small?.22:.50,-.15,wide*.25,small?.17:wide*.54,wide*.23,m);ear.rotation.z=-s*.38;
  if(kind==='deer'||kind==='elk'){
   let a=V(s*.12,.45,-.14),b=V(s*.32,.86,-.09),c=V(s*.47,1.10,.06);
   rod(neck,a,b,.025,belly);rod(neck,b,c,.02,belly);rod(neck,b,V(s*.50,.96,-.23),.016,belly);
  }
 }
 let legs=[];for(let s of [-1,1])for(let z of [-length*.28,length*.28]){
  let l=new THREE.Group();g.add(l);l.position.set(s*wide*.62,bodyY-.12,z);
  let len=bodyY-.12;
  ball(l,0,-len*.20,0,wide*.29,len*.28,wide*.28,m);
  cylinder(l,wide*.25,wide*.14,len*.43,0,-len*.35,0,m,12);
  let knee=new THREE.Group();l.add(knee);knee.position.y=-len*.55;
  ball(knee,0,0,0,wide*.15,wide*.17,wide*.17,m);
  cylinder(knee,wide*.13,wide*.095,len*.42,0,-len*.21,0,m,10);
  ball(knee,0,-len*.45+.035,-.015,wide*.17,.055,wide*.24,nose);
  l.userData.knee=knee;l.userData.front=z<0;l.userData.side=s;legs.push(l);
 }
 let tail=ball(g,0,bodyY+.01,length*.47,wide*.27,wide*.27,length*.20,m);tail.rotation.x=-.5;
 let modelHeight=small?.5:kind==='bear'?1.75:kind==='wolf'||kind==='lion'?1.15:2.15;
 g.userData.releaseAsset=assets.bindModel(kind,g,[...g.children],{height:modelHeight,actor:true});
 if(kind==='elk')g.scale.setScalar(1.22);if(kind==='wolf')g.scale.setScalar(.83);if(kind==='lion')g.scale.setScalar(.88);
 return {g,legs,neck,pred};
}
function initAnimals(){
 let kinds=['deer','deer','elk','rabbit','boar','wolf','bear','lion','rabbit','deer'];
 let locations=[[25,-24],[30,-28],[-27,-42],[17,-16],[43,9],[-44,-61],[58,-72],[-53,-98],[20,21],[44,-46]];
 kinds.forEach((kind,i)=>{let [x,z]=locations[i],model=animalModel(kind);animalRoot.add(model.g);animals.push({id:i,kind,x,z,homeX:x,homeZ:z,yaw:hash(i,2)*TAU,...model,observed:false})})
}
initAnimals();
function updateAnimals(dt,t,simulate){
 let wp=worldPos(people[active]);
 for(let a of animals){
  if(simulate){
   let d=Math.hypot(a.x-wp.x,a.z-wp.z),night=nightAmount();
   let target=a.yaw+Math.sin(t*.25+a.id)*dt*.28,velocity=.35;
   if(a.pred&&night>.35&&d<19){target=Math.atan2(-(wp.x-a.x),-(wp.z-a.z));velocity=1.35}
   else if(!a.pred&&d<5){target=Math.atan2(-(a.x-wp.x),-(a.z-wp.z));velocity=2.4}
   if(Math.hypot(a.x-a.homeX,a.z-a.homeZ)>18)target=Math.atan2(-(a.homeX-a.x),-(a.homeZ-a.z));
   a.yaw+=Math.atan2(Math.sin(target-a.yaw),Math.cos(target-a.yaw))*Math.min(1,dt*1.4);
   a.x-=Math.sin(a.yaw)*velocity*dt;a.z-=Math.cos(a.yaw)*velocity*dt;
  }
  a.g.position.set(a.x,height(a.x,a.z),a.z);a.g.rotation.y=a.yaw;
  a.legs.forEach(l=>{
   let diagonal=l.userData.front===(l.userData.side<0)?1:-1;
   let step=Math.sin(t*2.1+a.id)*diagonal;
   l.rotation.x=step*.20;
   l.userData.knee.rotation.x=-Math.max(0,step)*.15;
  });
  a.neck.rotation.x=Math.sin(t*.7+a.id)*.12;assets.pose(a.g,'walk',.35);
 }
}

// Roadside service bays are placed along the same deterministic road.
const workshopRoot=new THREE.Group();scene.add(workshopRoot);
const workshopGlow=new THREE.PointLight(0xffc17a,0,9,2);scene.add(workshopGlow);let workshops=[],workshopKey=1e9;
function labelTexture(text,sub=''){
 let c=document.createElement('canvas');c.width=512;c.height=160;let a=c.getContext('2d');
 a.fillStyle='#263b31';a.fillRect(0,0,512,160);a.strokeStyle='#d5b67c';a.lineWidth=7;a.strokeRect(6,6,500,148);
 a.fillStyle='#f3ddb2';a.textAlign='center';a.font='bold 42px sans-serif';a.fillText(text,256,70);
 a.font='19px sans-serif';a.fillText(sub,256,112);let t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
}
const shopSign=new THREE.MeshBasicMaterial({map:labelTexture('TRAIL SERVICE','REPAIR  ·  SUPPLY  ·  OUTFITTER')});

const shopMetal=std(0x57665d,{metalness:.48,roughness:.63,map:barkMap,normalMap:paintMat.normalMap,
 roughnessMap:paintMat.roughnessMap,aoMap:paintMat.aoMap,aoMapIntensity:.55,normalScale:new THREE.Vector2(.22,.22)});
const shopTimber=std(0xb28e66,{map:wood,normalMap:woodMat.normalMap,roughnessMap:woodMat.roughnessMap,aoMap:woodMat.aoMap,aoMapIntensity:.70,normalScale:new THREE.Vector2(.34,.34),roughness:.9});
function makeWorkshop(edge){
 const p=edge.at(.45),x=p.x-p.tz*17,z=p.z+p.tx*17,y=height(x,z),anchor=new THREE.Group(),g=new THREE.Group();
 anchor.rotation.y=Math.atan2(-p.tx,-p.tz);
 anchor.position.set(x,y,z);anchor.add(g);workshopRoot.add(anchor);
 box(g,12,.22,13,0,.05,0,stone);
 box(g,.20,3.9,12,5.6,1.98,0,shopTimber);
 for(let zz of [-5.9,5.9])box(g,11.3,3.9,.22,0,1.98,zz,shopTimber);
 // Individual battens break up the plank walls.
 for(let yy=.38;yy<3.8;yy+=.28){
  box(g,.025,.027,11.9,5.48,yy,0,woodMat);
  for(let zz of [-5.77,5.77])box(g,11.1,.027,.025,0,yy,zz,woodMat);
 }
 box(g,12,.22,13,0,4.02,0,shopMetal);
 let ribs=[];for(let zz=-6.3;zz<=6.3;zz+=.34)ribs.push({p:V(0,4.15,zz),s:[11.9,.055,.058]});
 g.add(instance(boxGeo(1,1,1),shopMetal,ribs));
 for(let zz of [-5.8,0,5.8]){
  box(g,.28,4,.28,-5.7,2,zz,shopTimber,.035);
  let a=V(-5.7,2.9,zz),b=V(-4.5,3.85,zz),d=b.clone().sub(a);
  let brace=box(g,.18,d.length(),.18,...a.clone().add(b).multiplyScalar(.5).toArray(),shopTimber,.02);
  brace.quaternion.setFromUnitVectors(V(0,1,0),d.normalize());
 }
 box(g,.27,.7,12,-5.7,3.75,0,shopTimber);
 let sign=addMesh(g,new THREE.PlaneGeometry(4.3,1.34),shopSign,-5.86,3.15,2.9,false);sign.rotation.y=-Math.PI/2;
 for(let zz of [-3,2.5]){
  box(g,.65,.14,1.35,-1.4,3.7,zz,lamp,.05);
  box(g,.74,.09,1.45,-1.4,3.82,zz,dark,.025);
 }

 // Workbench and stacked tires.
 box(g,1.15,.12,3.6,4.8,1.12,-.2,shopTimber,.04);
 for(let xx of [4.4,5.2])for(let zz of [-1.75,1.35])box(g,.11,1.05,.11,xx,.55,zz,shopTimber,.02);
 for(let i=0;i<4;i++){
  let tire=addMesh(g,new THREE.TorusGeometry(.36,.12,8,20),rubber,3.9,.28+i*.24,-4.55);
  tire.rotation.x=Math.PI/2;
 }
 // Service pump beside the open bay.
 box(g,.70,.13,.80,-5.05,.19,4.7,dark,.04);
 box(g,.57,1.43,.60,-5.05,.93,4.7,trim,.07);
 box(g,.035,.33,.41,-5.35,1.29,4.7,dark,.018);
 box(g,.038,.18,.29,-5.37,1.33,4.7,lamp,.012);
 rod(g,V(-5.38,1.2,4.95),V(-5.48,.49,5.02),.025,rubber);
 rod(g,V(-5.48,.49,5.02),V(-5.39,.91,5.10),.025,rubber);
 let release=assets.bindModel('workshop',anchor,[g],{size:[12,4.2,13]});
 return {x,z,y,g:anchor,release};
}
function updateWorkshops(z){
 const p=worldPos(people[active]),ix=Math.floor(p.x/600),iz=Math.floor(p.z/600),key=ix+','+iz;
 if(key===workshopKey)return;
 workshops.forEach(s=>s.release());workshopKey=key;workshopRoot.clear();
 const edges=roadNetwork.edgesInBounds(p.x-1800,p.z-1800,p.x+1800,p.z+1800)
  .filter(e=>roadNetwork.random(e.i,e.j,60+e.dir)<.28||e.key==='0,0,1');
 workshops=edges.map(makeWorkshop);
}
function nearShop(p){return workshops.find(s=>Math.hypot(s.x-p.x,s.z-p.z)<10)}
let simTime=21.5,weatherClock=0,raining=false,headFlash=true,view=0,binocular=false,keys=new Set(),drag=null;
let orbitYaw=2.25,orbitPitch=.17,orbitDist=7.4,camPos=V(22,4,-11),camLook=V(10,1.5,-1),switchUntil=0,switchFrom=V(),switchTarget=0;
// Night increases after sunset and reaches one at midnight.
function nightAmount(){let dawn=5.2-(seasonDayLength-1)*1.4,dusk=18.2+(seasonDayLength-1)*1.4;return Math.max(smooth(dusk,dusk+3,simTime),1-smooth(dawn,dawn+2.8,simTime))}
function forward(y){return V(-Math.sin(y),0,-Math.cos(y))}
function right(y){return V(Math.cos(y),0,-Math.sin(y))}
function angleDiff(a,b){return Math.atan2(Math.sin(a-b),Math.cos(a-b))}
function localControl(){return {throttle:(keys.has('KeyW')?1:0)-(keys.has('KeyS')?1:0),steer:(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0),brake:keys.has('Space')}}
let remoteControls=new Map(),network=null;
function isHost(){return !network||network.role==='host'}
function worldObstacleAt(x,z,clearance=0){
 for(const ch of chunks.values())for(const o of ch.obstacles){
  const dx=x-o.x,dz=z-o.z,r=o.r+clearance;
  if(dx*dx+dz*dz<r*r)return o;
 }
 return null;
}
// A capsule follows the RV's length, including its front and rear overhangs.
function vehicleContact(x,z,yaw){
 const f=forward(yaw),reach=5.3*RV_SCALE,radius=1.18*RV_SCALE;
 let best=null;
 for(const ch of chunks.values())for(const o of ch.obstacles){
  const dx=x-o.x,dz=z-o.z,limit=o.r+radius;
  if(dx*dx+dz*dz>(reach+o.r)**2)continue;
  const along=clamp(-dx*f.x-dz*f.z,-3.35*RV_SCALE,4.25*RV_SCALE);
  const nx=dx+f.x*along,nz=dz+f.z*along,d=Math.hypot(nx,nz);
  const depth=limit-d;
  if(depth>0&&(!best||depth>best.depth)){
   best={x:d>1e-5?nx/d:-f.x,z:d>1e-5?nz/d:-f.z,depth};
  }
 }
 return best;
}
function driveStep(dt,control){
 // The first animation frame can have zero elapsed time.
 if(!Number.isFinite(dt)||dt<=0)return;
 let s=rvState,acc=control.throttle||0,turn=control.steer||0,brake=control.brake;
 if(!s.driver||s.jacks||s.tipSide)acc=0;
 if(s.tipSide)brake=true;
 if(s.jacks)brake=true;
 let surf=surface(s.x,s.z),mu=({asphalt:.85,gravel:.58,dirt:.50,mud:.28})[surf];
 let maxSteer=mix(.60,.22,clamp(Math.abs(s.speed)/23,0,1));
 s.steer=mix(s.steer,turn*maxSteer,1-Math.exp(-dt*5));
 let forwardVec=forward(s.yaw),slope=(renderedGround(s.x+forwardVec.x*1.4,s.z+forwardVec.z*1.4)-renderedGround(s.x-forwardVec.x*1.4,s.z-forwardVec.z*1.4))/2.8;
 let gear=s.gear==='4L'?1.8:1;
 let driveForce=acc*5.0*gear*(s.fuel>0?1:0)*(1-s.damage*.003);
 if(Math.sign(acc)!==Math.sign(s.speed)&&Math.abs(s.speed)>.3)driveForce=acc*6.5;
 const gravity=9.81*clamp(slope,-.75,.75);
 const resistance=.20+Math.abs(s.speed)*.012;
 let a=driveForce-gravity;
 if(Math.abs(s.speed)>.04)a-=Math.sign(s.speed)*resistance;
 else if(!acc&&Math.abs(a)<resistance)a=0;
 if(brake&&Math.abs(s.speed)<.25){s.speed=0;a=0}
 else if(brake)a-=Math.sign(s.speed)*Math.min(7,Math.abs(s.speed)/Math.max(dt,1e-4));
 const oldSpeed=s.speed;
 s.speed=clamp(s.speed+a*dt,-5,s.gear==='4L'?10:27);
 if((brake||!acc)&&oldSpeed*s.speed<0)s.speed=0;
 if(acc>0&&s.speed<0&&oldSpeed>=-.3)s.speed=0;
 if(acc<0&&s.speed>0&&oldSpeed<=.3)s.speed=0;
 let lat=s.speed*s.speed*Math.tan(s.steer)/(5.0*RV_SCALE),grip=mu*9.81*(s.diff?1.08:1);
 let effective=clamp(lat,-grip,grip);
 s.side=(s.side-(lat-effective)*dt)*Math.exp(-dt*(2.5+mu*5));
 s.yaw-=s.speed*Math.tan(s.steer)/(5.0*RV_SCALE)*clamp(grip/(Math.abs(lat)+.001),.22,1)*dt;
 s.yaw=Math.atan2(Math.sin(s.yaw),Math.cos(s.yaw));
 let f=forward(s.yaw),r=right(s.yaw),nx=s.x+(f.x*s.speed+r.x*s.side)*dt,nz=s.z+(f.z*s.speed+r.z*s.side)*dt;
 const collision=vehicleContact(nx,nz,s.yaw);
 if(collision){
  const vx=f.x*s.speed+r.x*s.side,vz=f.z*s.speed+r.z*s.side;
  const inward=vx*collision.x+vz*collision.z,impact=Math.max(0,-inward);
  const rebound=inward<0?inward*1.12:0;
  const ax=vx-rebound*collision.x,az=vz-rebound*collision.z;
  s.speed=ax*f.x+az*f.z;s.side=ax*r.x+az*r.z;
  s.damage=clamp(s.damage+Math.max(0,impact-1.2)*2.6,0,100);s.health=100-s.damage;
  s.x=nx+collision.x*(collision.depth+.01);s.z=nz+collision.z*(collision.depth+.01);
  if(impact>1)impactSound(impact);
 }
 else{s.x=nx;s.z=nz}
 // Fit a support plane to the four wheel contact points in vehicle space.
 const wheels=[];
 for(const w of wheelParts){
  const x=(w.x??w.s*1.23)*RV_SCALE,z=w.z*RV_SCALE;
  const q=V(x,0,z).applyAxisAngle(V(0,1,0),s.yaw);
  wheels.push({x,z,h:renderedGround(s.x+q.x,s.z+q.z)});
 }
 const count=wheels.length||1,meanX=wheels.reduce((a,w)=>a+w.x,0)/count;
 const meanZ=wheels.reduce((a,w)=>a+w.z,0)/count,avg=wheels.reduce((a,w)=>a+w.h,0)/count;
 let xx=0,xz=0,zz=0,xh=0,zh=0;
 for(const w of wheels){const x=w.x-meanX,z=w.z-meanZ,h=w.h-avg;
  xx+=x*x;xz+=x*z;zz+=z*z;xh+=x*h;zh+=z*h;
 }
 const det=xx*zz-xz*xz;
 const cross=det>1e-5?(xh*zz-zh*xz)/det:0,longitudinal=det>1e-5?(zh*xx-xh*xz)/det:0;
 const support=avg-cross*meanX-longitudinal*meanZ;
 if(!Number.isFinite(s.y)){s.y=support;s.vy=0}
 if(!Number.isFinite(s.vy))s.vy=0;
 const airborne=s.y>support+.20&&s.vy>0||s.airborne&&s.y>support+.08;
 s.airborne=!!airborne;
 s.vy+=(airborne?-9.81:(support-s.y)*52-s.vy*10)*dt;
 s.y+=s.vy*dt;
 // The sprung body leans slightly in turns. A rollover requires sustained
 // lateral load or a severe side slope. Normal steering never spins the body.
 let demand=effective*1.45/(9.81*1.12)+cross*.85;
 if(!s.jacks&&!s.tipSide&&Math.abs(s.speed)>6&&Math.abs(demand)>1.20){
  s.tipTime=(s.tipTime||0)+dt;
  if(s.tipTime>.90)s.tipSide=Math.sign(demand)||1;
 }else if(!s.tipSide)s.tipTime=0;
 let rollTarget=s.tipSide?s.tipSide*1.34:s.jacks?0:clamp(Math.atan(cross)+effective*.012,-.72,.72);
 let pitchTarget=s.jacks?0:clamp(-Math.atan(longitudinal)+a*.008,-.80,.80);
 if(s.tipSide)s.speed*=Math.exp(-dt*1.8);
 s.rollVel+=((rollTarget-s.roll)*18-s.rollVel*7)*dt;
 s.roll=clamp(s.roll+s.rollVel*dt,-1.38,1.38);
 s.pitch=mix(s.pitch,pitchTarget,1-Math.exp(-dt*5));
 // Keep the rigid floor above the surface on sharp crests and tile seams.
 // Suspension can extend over a hollow while the chassis rests on a ridge.
 const rot=new THREE.Quaternion().setFromEuler(new THREE.Euler(s.pitch,s.yaw,s.roll,'YXZ'));
 const pivot=V(0,1.25*RV_SCALE,0);let minY=-Infinity;
 const widths=s.tipSide?[-1.43,0,1.43]:[-1.08,0,1.08];
 const levels=s.tipSide?[.22,1.7,3.25]:[.22];
 for(const x of widths)for(const z of [-4.75,-2.3,0,2,3.65])for(const y of levels){
  const q=V(x*RV_SCALE,y*RV_SCALE,z*RV_SCALE).sub(pivot).applyQuaternion(rot).add(pivot);
  minY=Math.max(minY,renderedGround(s.x+q.x,s.z+q.z)-q.y+.035);
 }
 if(s.y<minY){s.y=minY;s.vy=Math.max(0,s.vy||0);s.airborne=false}
 s.fuel=clamp(s.fuel-Math.abs(acc*s.speed)*dt*.0018,0,100);
 s.battery=clamp(s.battery+(nightAmount()>.5?-.002:.004)*dt,0,100);
}
function updateRVVisual(dt){
 let s=rvState;
 if(!Number.isFinite(s.pitch))s.pitch=0;
 if(!Number.isFinite(s.roll)){s.roll=0;s.rollVel=0}
 // A single transform carries the shell, wheels, cabin and occupants.
 // Rotate around the sprung mass rather than spinning the shell on its floor.
 rvRoot.quaternion.setFromEuler(new THREE.Euler(s.pitch,s.yaw,s.roll,'YXZ'));
 let pivot=V(0,1.25*RV_SCALE,0),rotatedPivot=pivot.clone().applyQuaternion(rvRoot.quaternion);
 let baseY=Number.isFinite(s.y)?s.y:height(s.x,s.z);
 rvRoot.position.set(s.x,baseY,s.z).add(pivot).sub(rotatedPivot);
 bodyRoot.visible=true;bodyRoot.rotation.set(0,0,0);
 let bumper=bodyRoot.getObjectByName('frontBumper');if(bumper){bumper.position.z=-5.02+Math.max(0,s.damage-12)*.0025;bumper.scale.x=1-Math.max(0,s.damage-12)*.001}
 let upY=V(0,1,0).applyQuaternion(rvRoot.quaternion).y;
 for(let w of wheelParts){
  let local=V(w.x??w.s*1.23,w.baseY??.54,w.z),world=local.clone().multiplyScalar(RV_SCALE).applyQuaternion(rvRoot.quaternion).add(rvRoot.position);
  let correction=renderedGround(world.x,world.z)+(w.radius??.46)*RV_SCALE-world.y;
  const target=clamp(correction/(RV_SCALE*Math.max(.25,upY)),-.28,.28);
  // Critically damped wheel travel follows each contact patch independently.
  if(w.travel===undefined){w.travel=target;w.travelVelocity=0}
  const offset=w.travel-target,velocity=w.travelVelocity,omega=18;
  const decay=Math.exp(-omega*dt),step=(velocity+omega*offset)*dt;
  w.travel=clamp(target+(offset+step)*decay,-.28,.28);
  w.travelVelocity=(velocity-omega*(velocity+omega*offset)*dt)*decay;
  w.w.position.y=(w.baseY??.54)+w.travel;
  w.w.rotation.y=w.z<0?-s.steer:0;
  w.spin.rotation.x=(w.spin.rotation.x-s.speed*dt/(w.radius??.54))%TAU;
 }
 if(steeringWheel)steeringWheel.rotation.z=-s.steer*4.2;
 doorPivot.rotation.y=mix(doorPivot.rotation.y,s.door?-1.58:0,1-Math.exp(-dt*5));
 if(cabinBedroomDoor){
  const p=people[active],open=!!p&&['inside','sit','sleep'].includes(p.mode)&&p.local.z> .65;
  cabinBedroomDoor.rotation.y=mix(cabinBedroomDoor.rotation.y,open?-1.45:0,1-Math.exp(-dt*5));
 }
 for(let j of jackGroups){
  j.scale.y=mix(j.scale.y,s.jacks?1:.001,1-Math.exp(-dt*3));j.visible=j.scale.y>.008;
 }
 if(window.__wildlandMotorhomeLoaded){
  awningGroup.position.set(1.13,2.57,.72);awningGroup.scale.y=.84;awningGroup.scale.z=.82;
 }else{awningGroup.position.set(1.45,3.06,.92);awningGroup.scale.y=1;awningGroup.scale.z=1;}
 awningGroup.scale.x=mix(awningGroup.scale.x,s.awning?1:.001,1-Math.exp(-dt*4));awningGroup.visible=awningGroup.scale.x>.015;
 radioDisplayMat.emissiveIntensity=s.radioFuse&&s.radio?1.5:0;
 fuseKnob.rotation.z=s.radioFuse?0:Math.PI/2;
 const awningOn=!!s.awning&&s.awningLights!==false;
 awningBulbMat.emissiveIntensity=awningOn?2.4:0;
 for(let i=0;i<awningLights.length;i++){
  const l=awningLights[i],z=i===0?-1.65:1.65;
  l.position.set(2.48,-.48,z).multiply(awningGroup.scale).add(awningGroup.position);
  l.intensity=awningOn?12:0;
 }
 const roofOn=s.roofLights!==false;
 vehicleEffects.position.set(0,window.__wildlandMotorhomeLoaded?2.92:3.35,-3.55);
 roofBulbMat.emissiveIntensity=roofOn?2:0;
 for(let i=0;i<roofLights.length;i++){
  const l=roofLights[i];l.position.copy(vehicleEffects.position).add(V(i? .65:-.65,.20,-.13));
  l.intensity=roofOn?125:0;
 }
 let env=window.__wildlandEnvironment,beam=s.highBeam?170:85;
 for(let l of headLights){l.intensity=s.lights?(s.highBeam?360:185):0;l.distance=s.highBeam?110:65;l.angle=s.highBeam?.34:.43;l.penumbra=s.highBeam?.22:.48;}
 for(let l of rearLights)l.intensity=s.speed<-.12||keys.has('Space')?3.4:.45;
 for(let l of cabinLights)l.intensity=s.cabinLights&&!window.__wildlandMotorhomeLoaded?3.5:0;
 if(tvLight){
  tvLight.intensity=s.tv?2:0;
  if(window.__wildlandMotorhomeLoaded)tvLight.position.set(-.882,2.199,.12);
  else tvLight.position.set(-.85,2.1,.45);
 }
 crtLedMat.emissiveIntensity=s.tv?1.4:0;
 crtLedMat.color.setHex(s.tv?0x9acc9c:0x243329);
 if(youtubeOverlay&&performance.now()-youtubeStartedAt>3500&&
   (s.tv!==6||s.tvYoutubeId!==youtubePlayingId))closeYoutube();
 if(cabinVideo&&s.tv!==5&&!cabinVideo.paused)cabinVideo.pause();
 drawCabinTV(s.tv,performance.now()*.001);
 rvRoot.updateWorldMatrix(true,false);
 truckWorldInverse.value.copy(rvRoot.matrixWorld).invert();
}
function nearRV(p,dist=4){return Math.hypot(p.x-rvState.x,p.z-rvState.z)<dist}
function seatDriver(){
 let p=people[active];
 if(p.mode==='drive'){
  standInCabin(p);
  requestRV({driver:null});toast('Driver seat released');return;
 }
 if(p.mode==='sit')standInCabin(p);
 if(p.mode==='inside'||(p.mode==='foot'&&nearRV(p.pos,4.6))){
  if(rvState.driver&&rvState.driver!==localIdentity()){toast('Driver seat is occupied');return}
  const l=cabinLayout();p.mode='drive';p.local.set(l.driverX,l.floor,l.driverZ);p.yaw=0;p.walk=0;p.seat='driver';
  requestRV({driver:localIdentity(),door:false});toast('Driver seat · WASD to drive');
 }else{headFlash=!headFlash;toast('Headlamp '+(headFlash?'on':'off'))}
}
// Cabin coordinates match the active RV mesh. Solid footprints leave the aisle open.
function cabinLayout(){
 return window.__wildlandMotorhomeLoaded?{
  floor:.80,minX:-1.00,maxX:1.02,minZ:-4.12,maxZ:3.56,entry:-1.71,
  driverZ:-3.62,driverX:-.56,
  solids:[[-.83,-.29,-3.86,-3.38],[.36,1.06,-3.86,-2.21],[.55,1.12,-3.35,-2.75],
   [-1.08,-.26,-3.12,-1.36],[-1.08,-.24,-1.36,.13],
   [-1.06,-.46,-.93,-.32],[.50,1.12,-1.33,1.40],
   [-1.08,-.24,.13,1.65],[-.27,.29,1.40,1.50],
   [-1.08,-.55,1.69,3.70],[-.07,1.12,2.27,3.68],[-1.09,1.12,-4.89,-4.25]],
  couch:{x:-.65,z:-2.24,yaw:-Math.PI/2},
  cook:{x:.23,z:.37},tv:{x:-.40,z:-.04},bed:{x:.12,z:1.55},
  bedAnchor:{x:.53,y:1.34,z:3.48},exitX:1.04
 }:{
  floor:.70,minX:-1.10,maxX:1.12,minZ:-3.25,maxZ:3.48,entry:entryZ,
  driverZ:-2.70,driverX:-.67,
  solids:[[-1.30,-.57,-1.55,.06],[.67,1.32,.45,1.71],
   [.04,.74,.65,1.59],[-1.34,-.82,.90,1.66],[-1.18,1.18,1.98,3.52],
   [-.99,-.35,-3.04,-2.36],[.35,.99,-3.04,-2.36]],
  couch:{x:.96,z:1.08,yaw:Math.PI/2},
  cook:{x:-.37,z:-.78},tv:{x:-.63,z:.38},bed:{x:0,z:1.75},
  bedAnchor:{x:0,y:1.46,z:3.40},exitX:1.05
 };
}
function cabinBlocked(x,z,l){
 const r=.13;
 const solids=rvState.sofaBed?[...l.solids,window.__wildlandMotorhomeLoaded?[-.24,.48,-3.0,-1.48]:[-.08,.64,.32,1.84]]:l.solids;
 return solids.some(([a,b,c,d])=>{
  const dx=x-clamp(x,a,b),dz=z-clamp(z,c,d);
  return dx*dx+dz*dz<r*r;
 });
}
function standInCabin(p){
 const l=cabinLayout(),z=p.seat==='couch'?l.couch.z:p.seat==='driver'?l.driverZ+.55:l.entry;
 const x=p.seat==='couch'?(l.couch.x<0?-.10:-.12):0;
 p.mode='inside';p.seat=null;p.walk=0;p.local.set(x,l.floor,z);
}
function movePerson(p,dt){
 if(p.mode==='sit'){
  const k=localControl();
  if(k.throttle||k.steer)standInCabin(p);else{p.walk=0;return}
 }
 if(p.mode==='drive'||p.mode==='sleep'){p.walk=0;return}
 let k=localControl(),x=k.steer,z=-k.throttle,len=Math.hypot(x,z);if(!len){p.walk=0;return}
 if(p.activity?.kind==='cook')p.activity=null;
 let speed=keys.has('ShiftLeft')||keys.has('ShiftRight')?5.3:2.25;
 if(p.energy<12)speed*=.65;if(p.mode==='inside')speed*=.65;
 let dir=V(x/len,0,z/len);
 if(p.mode==='inside'){
  const l=cabinLayout();
  dir.applyAxisAngle(V(0,1,0),orbitYaw-rvState.yaw);
  const nx=clamp(p.local.x+dir.x*speed*dt,l.minX,l.maxX);
  const nz=clamp(p.local.z+dir.z*speed*dt,l.minZ,l.maxZ);
  const ox=p.local.x,oz=p.local.z;
  if(!cabinBlocked(nx,p.local.z,l))p.local.x=nx;
  if(!cabinBlocked(p.local.x,nz,l))p.local.z=nz;
  p.local.y=l.floor;p.yaw=Math.atan2(-dir.x,-dir.z);
  if(Math.hypot(p.local.x-ox,p.local.z-oz)<.0001){p.walk=0;return}
 }else{
  dir.applyAxisAngle(V(0,1,0),orbitYaw);
  let n=p.pos.clone().addScaledVector(dir,speed*dt),local=rvLocal(n);
  if(Math.abs(local.x)<1.6&&local.z> -5.25&&local.z<4.1){p.walk=0;return}
  if(worldObstacleAt(n.x,n.z,.42)){p.walk=0;return}
  p.pos.x=n.x;p.pos.z=n.z;p.pos.y=height(n.x,n.z);
  p.yaw=Math.atan2(-dir.x,-dir.z);
 }
 p.walk=speed;p.energy=clamp(p.energy-(speed>3?dt*.6:dt*.06),0,100);
}
const upAxis=V(0,1,0);
function personOrientation(yaw,attached,driving=false){
 let q=new THREE.Quaternion().setFromAxisAngle(upAxis,driving?0:yaw);
 return attached?q.premultiply(rvRoot.quaternion):q;
}
function placePerson(g,pos,q,mode,walk,t,activity=null){
 g.position.copy(pos);
 let dt=g.userData.faceTime===undefined?1:clamp(t-g.userData.faceTime,0,.06);
 g.userData.faceTime=t;
 if(!g.userData.facingReady){g.quaternion.copy(q);g.userData.facingReady=true}
 else g.quaternion.slerp(q,1-Math.exp(-dt*11));
 posePerson(g,t,walk,mode,activity);
}
function updatePeople(dt,t){
 people.forEach((p,i)=>{
  // Driving is a hard attachment, not a locomotion state.  Reassert the
  // seat anchor every frame so acceleration cannot visually leave the avatar
  // behind or make it slide through the cabin.
  if(p.mode==='drive'){const l=cabinLayout();p.local.set(l.driverX,l.floor,l.driverZ);p.walk=0}
  let pos=worldPos(p),mode=p.mode;
  let attached=mode==='inside'||mode==='drive'||mode==='sit'||(mode==='sleep'&&p.seat==='bed');
  let q=personOrientation(p.yaw,attached,mode==='drive');
  if(mode==='sleep'&&p.seat==='bed'){
   const lie=smooth(0,.65,(performance.now()-(p.sleepStarted||0))*.001);
   q.multiply(new THREE.Quaternion().setFromAxisAngle(V(1,0,0),-Math.PI/2*lie));
  }
  placePerson(p.group,pos,q,p.jumpHeight>.025?'jump':mode,p.walk,t+i*2,p.activity);
  p.group.visible=!(i===active&&view===0);
 });
}

// Interaction, camp supplies and the field journal.
const missions=[
 {title:'First camp',desc:'Prepare a comfortable base beside your RV.',steps:['Deploy the awning','Place a campfire','Place a camp bed'],check:()=>[rvState.awning,camp.items.some(x=>x.kind==='fire'),camp.items.some(x=>x.kind==='bed'||x.kind==='tent')]},
 {title:'A hot meal',desc:'Cook a meal using the kitchenette or campfire.',steps:['Cook a meal'],check:()=>[journal.cooked]},
 {title:'Wildlife survey',desc:'Approach wildlife quietly and use E to record observations.',steps:['Observe one animal','Observe two animals'],check:()=>[journal.observed.size>=1,journal.observed.size>=2]},
 {title:'Mountain route',desc:'Drive the road to the marked alpine overlook.',steps:['Take the driver seat','Reach the overlook'],check:()=>[journal.drove,Math.hypot(rvState.x-overlookPoint.x,rvState.z-overlookPoint.z)<18||journal.overlook]},
 {title:'Trail service',desc:'Visit the roadside workshop to service your RV.',steps:['Reach a service bay','Complete a service'],check:()=>[journal.shop,journal.serviced]},
 {title:'Night retreat',desc:'At dusk, return to the RV when predators approach. Close the door to shelter.',steps:['Encounter wildlife after dark','Return inside and close the door'],check:()=>[journal.encounter,journal.sheltered]}
];
let journal={mission:0,cooked:false,observed:new Set(),drove:false,overlook:false,shop:false,serviced:false,encounter:false,sheltered:false};
let toastTimer=0;
function toast(text){$('toast').textContent=text;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2400)}
function localIdentity(){return network?.id||'solo'}
function requestRV(patch){
 if(network&&network.role==='guest'){sendHost({type:'rv',patch});return}
 Object.assign(rvState,patch);saveProfiles();
}
function applyCampAction(a){
 if(a.op==='place'&&itemNames[a.kind]&&camp.items.length<35){
  if(a.kind==='fire'&&camp.wood<2)return;
  if(a.kind==='fire')camp.wood-=2;
  let item={id:nextItem++,kind:a.kind,x:a.x,z:a.z,yaw:a.yaw||0};camp.items.push(item);
 }else if(a.op==='wood'){camp.wood=Math.min(30,camp.wood+2)}
 else if(a.op==='remove'){camp.items=camp.items.filter(i=>i.id!==a.id)}
 syncCampObjects();
}
function campAction(a){if(network?.role==='guest')sendHost({type:'camp',action:a});else applyCampAction(a)}
function placeItem(kind){
 let p=worldPos(people[active]),f=forward(orbitYaw);
 if(people[active].mode!=='foot'){toast('Step outside to place camping gear');return}
 if(kind==='fire'&&camp.wood<2){toast('Gather firewood first');return}
 if(camp.items.length>=35){toast('Camp storage is full');return}
 campAction({op:'place',kind,x:p.x+f.x*3,z:p.z+f.z*3,yaw:orbitYaw});
 closePanel();toast(itemNames[kind]+' placed');
}
function useMeal(){
 if(camp.rations<=0){toast('No rations remaining');return}
 if(network?.role==='guest')sendHost({type:'meal'});else camp.rations--;
 let p=people[active];p.hunger=clamp(p.hunger+35,0,100);p.energy=clamp(p.energy+18,0,100);
 journal.cooked=true;
 if(p.mode==='inside'){
  const now=performance.now(),side=window.__wildlandMotorhomeLoaded?1:-1;
  p.activity={kind:'cook',until:now+2600,nextSteam:now};
  cameraRig.yaw=rvState.yaw-side*Math.PI/2;cameraRig.pitch=.36;
  sizzleUntil=now+2600;
 }else{steamBurst(worldPos(p));sizzleUntil=performance.now()+2300}
 toast('Hot meal prepared');features.say('Meal ready.');
}
function sleepAt(inRV,sofa=false){
 const p=people[active];
 if(p.mode==='sleep')return;
 if(network?.role==='guest')sendHost({type:'sleep'});else simTime=6.3;
 p.activity=null;p.mode='sleep';p.seat=inRV?'bed':'camp';p.walk=0;p.sleepStarted=performance.now();features.say('Time to rest.');
 if(inRV){
  const b=sofa?sofaSleepAnchor():cabinLayout().bedAnchor;
  p.local.set(b.x,b.y,b.z);p.yaw=0;p.sofaSleep=sofa;
 }
 p.energy=100;p.health=100;p.hunger=clamp(p.hunger+12,0,100);
 setTimeout(()=>$('fade').classList.add('on'),900);
 setTimeout(()=>{
  if(p.mode==='sleep'&&p.seat===(inRV?'bed':'camp')){
   if(inRV){
    const wasSofa=p.sofaSleep;standInCabin(p);const l=cabinLayout();
    if(wasSofa){p.local.set(window.__wildlandMotorhomeLoaded?0:-.4,l.floor,window.__wildlandMotorhomeLoaded?-1.30:1.82);p.sofaSleep=false}
    else p.local.set(l.bed.x,l.floor,l.bed.z-.40);
   }
   else{p.mode='foot';p.seat=null}
  }
  $('fade').classList.remove('on');toast('Rested until sunrise');
 },3100);
}
function sofaSleepAnchor(){
 return window.__wildlandMotorhomeLoaded?{x:.12,y:1.43,z:-1.48}:{x:.30,y:1.44,z:1.75};
}
function openCouch(){
 const p=people[active],l=cabinLayout();
 openPanel('couch','Couch','Motorhome',
  '<div class="row"><button class="btn primary" id="sitCouch">Sit</button>'+
  '<button class="btn" id="foldCouch">'+(rvState.sofaBed?'Fold sofa':'Open sofa bed')+'</button>'+
  '<button class="btn" id="sleepCouch" '+(!rvState.sofaBed?'disabled':'')+'>Sleep on sofa bed</button></div>');
 $('sitCouch').onclick=()=>{closePanel();p.mode='sit';p.seat='couch';p.local.set(l.couch.x,l.floor,l.couch.z);
  p.yaw=l.couch.yaw;p.walk=0;cameraRig.yaw=rvState.yaw+p.yaw;cameraRig.pitch=.08;toast('Sitting · E to stand')};
 $('foldCouch').onclick=()=>{requestRV({sofaBed:!rvState.sofaBed});closePanel();toast(rvState.sofaBed?'Sofa bed open':'Sofa folded')};
 $('sleepCouch').onclick=()=>{closePanel();sleepAt(true,true)};
}
function fireplaceTarget(){
 return window.__wildlandMotorhomeLoaded?{x:-.06,z:.97}:{x:-.66,z:1.68};
}
function nearbyAction(){
 const p=people[active],w=worldPos(p),v=p.local;
 if(p.mode==='drive'||p.mode==='sleep')return null;
 if(p.mode==='sit')return {label:'Stand up',act:()=>standInCabin(p)};
 if(p.mode==='inside'){
  const l=cabinLayout(),d=(x,z)=>Math.hypot(v.x-x,v.z-z);
  const targets=[
   {d:d(l.exitX,l.entry),label:'Exit through side door',range:1.28,act:()=>{
    const q=rvPoint(2.08,.05,l.entry);p.pos.copy(q);p.pos.y=height(q.x,q.z);p.mode='foot';p.seat=null;requestRV({door:true});toast('Outside RV')}},
   {d:d(fireplaceTarget().x,fireplaceTarget().z),label:rvState.fireplace?'Turn fireplace off':'Light fireplace',act:()=>{
    requestRV({fireplace:!rvState.fireplace});toast(rvState.fireplace?'Fireplace on':'Fireplace off')}},
   {d:d(l.bed.x,l.bed.z),label:'Sleep in bed',act:()=>sleepAt(true),range:1.4},
   {d:d(l.cook.x,l.cook.z),label:'Cook at kitchenette',act:useMeal},
   {d:d(l.tv.x,l.tv.z),label:'Watch TV / choose channel',act:openTV},
   {d:d(l.couch.x,l.couch.z),label:'Couch options',act:openCouch},
   {d:d(l.driverX,l.driverZ),label:'Sit in driver seat',act:seatDriver},
   {d:d(l.driverX,l.driverZ+.55),label:'Cockpit radio',act:openRadio}
  ].filter(t=>t.d<(t.range||1.05)).sort((a,b)=>a.d-b.d);
  return targets[0]||null;
 }
 const local=rvLocal(w),entry=cabinLayout().entry;
 if(Math.hypot(local.x-1.65,local.z-entry)<1.65)return {label:'Enter RV',act:()=>{
  const l=cabinLayout();p.mode='inside';p.seat=null;p.local.set(1.0,l.floor,l.entry);
  requestRV({door:true});toast('Entered living quarters');features.say('Inside the motorhome.')}};
 for(const item of camp.items){
  if(Math.hypot(w.x-item.x,w.z-item.z)<(item.kind==='tent'?2:1.6)){
   if(item.kind==='bed'||item.kind==='tent')return {label:'Sleep until morning',act:()=>sleepAt(false)};
   if(item.kind==='fire'||item.kind==='grate')return {label:'Cook camp meal',act:useMeal};
   if(item.kind==='chair')return {label:'Sit and rest',act:()=>{p.energy=clamp(p.energy+8,0,100);toast('Rested at camp')}};
   if(item.kind==='lamp')return {label:'Pack lantern',act:()=>campAction({op:'remove',id:item.id})};
  }
 }
 const a=animals.find(a=>Math.hypot(a.x-w.x,a.z-w.z)<10&&!journal.observed.has(a.id));
 if(a)return {label:'Record '+a.kind+' observation',act:()=>{journal.observed.add(a.id);toast('Field observation recorded · '+a.kind)}};
 const shop=nearShop(w);
 if(shop){journal.shop=true;return {label:'Open trail service',act:openShop}}
 return null;
}
function interact(){let a=nearbyAction();if(a){a.act();return}
 let p=people[active];if(p.mode==='foot'&&nearRV(p.pos,4.5)){seatDriver();return}
 toast('Move closer to a usable object');
}
function openRadio(){
 if(!nearRV(worldPos(people[active]),9)){toast('Move near the cockpit to use the radio');return}
 const s=rvState;
 openPanel('radio','Cockpit radio','Motorhome',
  '<p>Fuse power controls the radio. Stations play original Wildland music.</p>'+
  '<div class="row"><button class="btn" id="radioFuse">Fuse '+(s.radioFuse?'ON':'OFF')+'</button></div>'+
  '<div class="row">'+[0,1,2,3].map(n=>'<button class="btn" data-station="'+n+'" '+(!s.radioFuse&&n?'disabled':'')+'>'+(n?'Station '+n:'Off')+(s.radio===n?' ✓':'')+'</button>').join('')+'</div>');
 $('radioFuse').onclick=()=>{requestRV({radioFuse:!s.radioFuse,radio:0});closePanel();toast('Radio fuse switched')};
 document.querySelectorAll('[data-station]').forEach(b=>b.onclick=()=>{
  requestRV({radio:Number(b.dataset.station)});closePanel();toast('Radio station selected');
 });
}
function toggleAwning(){const next=!rvState.awning;requestRV({awning:next});toast('Awning '+(next?'extended':'retracted'))}

// Audio starts after a gesture. All sources are generated locally.
let sizzleUntil=0;
function startAudio(){WildlandAudio.start('game')}
function audioTick(){
 const p=worldPos(people[active]),inside=['inside','drive','sit','sleep'].includes(people[active].mode);
 let fire=0,firePan=0;
 const right=V(1,0,0).applyQuaternion(camera.quaternion);
 for(const item of camp.items){
  if(item.kind!=='fire')continue;
  const dx=item.x-p.x,dz=item.z-p.z,d=Math.hypot(dx,dz);
  const level=Math.pow(clamp(1-d/19),1.7)*(inside?.65:1);
  if(level>fire){fire=level;firePan=(dx*right.x+dz*right.z)/Math.max(d,1)}
 }
 if(rvState.fireplace&&inside&&fire<.7){fire=.7;firePan=0}
 if(performance.now()<sizzleUntil)fire=Math.max(fire,.35);
 const lake=lakeInfo(p.x,p.z);
 const shore=lake.r?clamp(1-Math.abs(Math.hypot(p.x-lake.x,p.z-lake.z)-lake.r)/50):0;
 const radioDist=Math.hypot(p.x-rvState.x,p.z-rvState.z);
 WildlandAudio.update({night:nightAmount(),rain:environmentState.rain,wind:environmentState.wind,
  inside,driving:people[active].mode==='drive',running:inside,speed:rvState.speed,
  walk:people[active].walk,ground:inside?'wood':surface(p.x,p.z),forest:clamp((fbm(p.x*.009,p.z*.009)-.22)*2.0),
  shore,highland:smooth(150,420,height(p.x,p.z)),fire,firePan,
  radio:rvState.radio,radioPower:rvState.radioFuse,radioLevel:inside?1:clamp(1-radioDist/14)});
}
function blip(freq=100,duration=.12,vol=.04){WildlandAudio.blip(freq,duration,vol)}
function impactSound(v){if(v>1.5)blip(55,.25,Math.min(.08,v*.006))}
let particleRoot=new THREE.Group();scene.add(particleRoot);
const particles=[];
function steamBurst(pos){for(let i=0;i<12;i++)particles.push({p:pos.clone().add(V((Math.random()-.5)*.3,1.1,(Math.random()-.5)*.3)),v:V((Math.random()-.5)*.4,.65+Math.random()*.5,(Math.random()-.5)*.4),life:1.7,max:1.7,type:'steam'})}
const smokeMat=std(0xbfbdb0,{transparent:true,opacity:.34,depthWrite:false}),dustMat=std(0x9b825d,{transparent:true,opacity:.4,depthWrite:false});
const particlePool=[];
for(let i=0;i<70;i++){let m=addMesh(particleRoot,sphereGeo,smokeMat,0,0,0,false);m.visible=false;particlePool.push(m)}
function particleTick(dt,t){
 fireUniforms.uTime.value=t;
 let s=rvState;
 if(Math.abs(s.speed)>2&&surface(s.x,s.z)!=='asphalt'&&Math.random()<dt*22){
  let f=forward(s.yaw);particles.push({p:V(s.x-f.x*2,s.y+.16,s.z-f.z*2),v:V(-f.x*.6,.2,-f.z*.6),life:1,max:1,type:'dust'})
 }
 if(s.damage>65&&Math.random()<dt*8){let p=rvPoint(0,1,-3.8);particles.push({p,v:V(.08,.7,.1),life:2,max:2,type:'steam'})}
 for(let i=particles.length-1;i>=0;i--){let p=particles[i];p.life-=dt;p.p.addScaledVector(p.v,dt);if(p.life<=0)particles.splice(i,1)}
 particlePool.forEach((m,i)=>{let p=particles[i];m.visible=!!p;if(!p)return;m.position.copy(p.p);m.material=p.type==='dust'?dustMat:smokeMat;let k=(1-p.life/p.max)*.55+.09;m.scale.setScalar(k)});
 for(let g of campObjects.values())if(g.userData.fx){g.userData.fx.scale.y=.9+Math.sin(t*17)*.09+Math.sin(t*27)*.06;g.userData.lights[0].intensity=18+Math.sin(t*13)*3+Math.sin(t*23)*2;if(g.userData.embers)g.userData.embers.rotation.y=t*.2;
  if(g.userData.smoke)g.userData.smoke.forEach((m,i)=>{
   let f=(t*.13+i/9)%1;m.position.set(f*f*1.9+Math.sin(t*.8+i)*f*.32,.85+f*3.5,Math.cos(t*.6+i)*f*.32);
   let size=.34+f*2.3;m.scale.set(size,size,1);m.material.opacity=.23*Math.sin(f*Math.PI);
  })}
}

// Panels share a single dialog so gameplay remains visible behind the interface.
let pauseActive=false,panelType='',studioTab='character',studioPerson=0,previewRenderer,previewScene,previewCam,previewObject,previewYaw=.5,previewZoom=1,previewDrag=null;
function openPanel(type,title,kicker,html){
 if(document.pointerLockElement)document.exitPointerLock();
 panelType=type;keys.clear();
 if(pauseActive&&$('pauseNav')){
  const tab=({map:'map',settings:'settings',help:'help',online:'crew',journal:'journal',leave:'title'})[type];
  if(tab)$('pauseNav').querySelectorAll('button').forEach(b=>{b.classList.toggle('active',b.dataset.pauseTab===tab);b.setAttribute('aria-current',b.dataset.pauseTab===tab?'page':'false')});
 }
 $('panelTitle').textContent=title;$('panelKicker').textContent=kicker;
 $('panelBody').innerHTML=html;$('modal').classList.add('open');$('close').focus();
}
function closePanel(){
 panelType='';pauseActive=false;$('modal').classList.remove('open','pause-mode');
 const nav=$('pauseNav');if(nav)nav.remove();$('close').textContent='Close · Esc';keys.clear();
}
function openPause(tab='map'){
 pauseActive=true;$('modal').classList.add('pause-mode');
 let nav=$('pauseNav');
 if(!nav){
  nav=document.createElement('nav');nav.id='pauseNav';nav.setAttribute('aria-label','Pause menu');
  $('panelBody').before(nav);
  const tabs=[['map','Map'],['settings','Settings'],['help','Controls'],['crew','Crew'],['journal','Journal'],['title','Title screen']];
  for(const [id,label] of tabs){
   const b=document.createElement('button');b.className='pause-tab';b.type='button';b.dataset.pauseTab=id;b.textContent=label;
   b.onclick=()=>openPause(id);nav.append(b);
  }
 }
 nav.querySelectorAll('button').forEach(b=>{b.classList.toggle('active',b.dataset.pauseTab===tab);b.setAttribute('aria-current',b.dataset.pauseTab===tab?'page':'false')});
 if(tab==='map')features.openMap();
 else if(tab==='settings')features.openSettings();
 else if(tab==='help')openHelp();
 else if(tab==='crew')openOnline();
 else if(tab==='journal')openJournal();
 else if(tab==='title'){
  openPanel('leave','Return to title','Wildland','<p>Leave the current game and disconnect from the crew?</p><div class="row"><button class="btn primary" id="leaveGame">Return to title</button><button class="btn" id="stayGame">Cancel</button></div>');
  $('leaveGame').onclick=()=>menuReturn.onclick();$('stayGame').onclick=()=>openPause('map');
 }
 $('close').textContent='Resume · Esc';
}
$('close').onclick=closePanel;
$('modal').addEventListener('click',e=>{if(e.target===$('modal'))closePanel()});
function openHelp(){
 openPanel('help','Controls','Wildland guide',
 '<div class="list">'+[
 ['W A S D','Move or drive'],['Mouse','Look around'],['Space','Jump or brake while driving'],
 ['E','Interact with nearby objects'],['F','Enter or leave driver seat'],['V','Change camera'],
 ['M','Open the paper map'],['Shift + G','Open settings'],['F1','Open controls'],
 ['C','Camp inventory'],['N','Field journal'],['K','Character and RV studio'],
 ['P','Switch character'],['T','Toggle flashlight'],['L / B','Headlights / high beam'],['I','Cabin lights'],
 ['Y / U','Cockpit radio / roof lights'],['O / Q','Awning / side door'],['J','Leveling jacks'],['G','Change driving range']
 ].map(([key,label])=>'<div class="item"><kbd>'+key+'</kbd><span>'+label+'</span></div>').join('')+
 '</div><div class="row"><button class="btn" id="chooseAssets">Load local assets</button><button class="btn" id="helpSettings">Settings</button></div>');
 $('chooseAssets').onclick=()=>$('assetFolder').click();$('helpSettings').onclick=()=>features.openSettings();
}
function bindQuality(){
 let el=$('quality');if(!el)return;el.value=qualityMode;el.onchange=()=>setQuality(el.value);
}
function openCamp(){
 openPanel('camp','Camping gear','Camp inventory',`
 <p>Place equipment a few steps in front of your character. Gather firewood here when you are outdoors.</p>
 <div class="row"><span class="eyebrow">Wood ${camp.wood} · Rations ${camp.rations} · Water ${camp.water}</span></div>
 <div class="divider"></div><div class="list">
 ${Object.entries(itemNames).map(([k,n])=>`<div class="item"><span>${n}<small>${({fire:'Consumes 2 firewood',tent:'Shelter for sleeping',bed:'Rest until sunrise',lamp:'Warm local lighting',chair:'Sit and recover',table:'Outdoor work surface',grate:'Cook beside the fire'})[k]}</small></span><button class="btn small" data-place="${k}">Place</button></div>`).join('')}
 </div><div class="divider"></div><div class="row"><button class="btn" data-ui="wood">Gather firewood</button><button class="btn" data-ui="awning">Toggle awning</button></div>`);
}
function openJournal(){
 openPanel('journal','Field journal','Missions & waypoints',`
 <div class="list">${missions.map((m,i)=>{let done=m.check().filter(Boolean).length;return `<div class="item"><span><b>${m.title}</b><small>${m.desc} · ${done}/${m.steps.length}</small></span><button class="btn small ${journal.mission===i?'primary':''}" data-mission="${i}">${journal.mission===i?'Active':'Track'}</button></div>`}).join('')}</div>
 <div class="divider"></div><div class="row"><button class="btn" data-ui="waypoint">Mark my position</button><button class="btn" data-ui="clearpoint">Clear waypoint</button><button class="btn" data-ui="recover">Request roadside recovery</button></div>`);
}
function openSwitch(){
 openPanel('switch','Camper switcher','Crew',`<div class="list">${profiles.map((p,i)=>`<div class="item"><span><b>${p.name}</b><small>${p.role}</small></span><button class="btn small" data-switch="${i}">${active===i?'Selected':'Switch'}</button></div>`).join('')}</div><div class="divider"></div><button class="btn" data-ui="studio">K · Customize character</button>`);
}
function hex(n){return '#'+Number(n).toString(16).padStart(6,'0')}
function field(label,html){return `<label class="field"><span>${label}</span>${html}</label>`}
function selectField(label,key,values,current,scope='person'){return field(label,`<select data-field="${key}" data-scope="${scope}">${values.map(v=>`<option ${v===current?'selected':''}>${v}</option>`).join('')}</select>`)}
function colorField(label,key,n,scope='person'){return field(label,`<input type="color" data-field="${key}" data-scope="${scope}" value="${hex(n)}">`)}
function checkField(label,key,v,scope='person'){return field(label,`<input type="checkbox" data-field="${key}" data-scope="${scope}" ${v?'checked':''}>`)}
function openStudio(tab='character'){
 studioTab=tab;studioPerson=active;
 renderStudio();
}
function renderStudio(){
 let p=profiles[studioPerson],isPerson=studioTab==='character',fields;
 if(isPerson){
  fields=selectField('Camper','personIndex',profiles.map(x=>x.name),p.name,'index')+
  selectField('Outer layer','style',['Jacket','Flannel','Puffer','Vest'],p.style)+
  selectField('Hair','hairStyle',['Short','Swept','Ponytail','Bun','Cap','Beanie'],p.hairStyle)+
  colorField('Skin','skin',p.skin)+colorField('Hair color','hair',p.hair)+colorField('Outer color','top',p.top)+colorField('Inner color','inner',p.inner)+colorField('Trousers','pants',p.pants)+colorField('Boots','boots',p.boots)+
  field('Build',`<input type="range" min=".85" max="1.18" step=".01" data-field="build" data-scope="person" value="${p.build}">`)+
  checkField('Backpack','pack',p.pack)+checkField('Gloves','gloves',p.gloves)+checkField('Watch','watch',p.watch)+checkField('Sunglasses','glasses',p.glasses)+checkField('Stubble','beard',p.beard);
 }else{
  fields=selectField('RV model','type',['Overland','Luxury','Vintage'],rvState.type,'rv')+colorField('Body paint','paint',rvState.paint,'rv')+colorField('Trim','trim',rvState.trim,'rv')+checkField('Roof rack','roof',rvState.roof,'rv')+
  `<p>Overland camper, luxury motorhome and vintage finish share the walkable cabin layout.</p>`;
 }
 openPanel('studio','Customization studio','Live preview',`
 <div class="tabs"><button class="btn ${isPerson?'selected':''}" data-tab="character">Character</button><button class="btn ${!isPerson?'selected':''}" data-tab="rv">RV</button></div>
 <div class="studio-grid"><div class="preview" id="preview"><div class="preview-note">Drag to orbit · Scroll to zoom</div></div><div>${fields}</div></div>
 <div class="divider"></div><div class="row"><button class="btn primary" data-ui="save">Save loadout</button><button class="btn" data-ui="reset">Reset character</button></div>`);
 initPreview();
}
function initPreview(){
 if(!previewRenderer){
  previewRenderer=new THREE.WebGLRenderer({antialias:true,alpha:true});previewRenderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  previewRenderer.outputColorSpace=THREE.SRGBColorSpace;previewRenderer.toneMapping=THREE.ACESFilmicToneMapping;previewRenderer.toneMappingExposure=1.25;
  previewScene=new THREE.Scene();previewCam=new THREE.PerspectiveCamera(38,1,.05,100);
  previewScene.add(new THREE.HemisphereLight(0xffe9d0,0x829b82,2.1));
  let l=new THREE.DirectionalLight(0xffdfad,2.6);l.position.set(3,5,4);previewScene.add(l);
  let rim=new THREE.DirectionalLight(0xa4cfff,1.2);rim.position.set(-4,3,-3);previewScene.add(rim);
  let floor=new THREE.Mesh(new THREE.CircleGeometry(5,48),std(0x52624a));floor.rotation.x=-Math.PI/2;floor.position.y=-.015;previewScene.add(floor);
 }
 let host=$('preview');host.prepend(previewRenderer.domElement);
 previewRenderer.domElement.onpointerdown=e=>{previewDrag=e.clientX;previewRenderer.domElement.setPointerCapture(e.pointerId)};
 previewRenderer.domElement.onpointermove=e=>{if(previewDrag!==null){previewYaw+=(e.clientX-previewDrag)*.012;previewDrag=e.clientX}};
 previewRenderer.domElement.onpointerup=()=>previewDrag=null;
 previewRenderer.domElement.onwheel=e=>{e.preventDefault();previewZoom=clamp(previewZoom+e.deltaY*.001,.65,1.65)};
 refreshPreview();
}
function refreshPreview(){
 if(!previewScene)return;
 if(previewObject){previewObject.userData.releaseAsset?.();previewScene.remove(previewObject)}
 if(studioTab==='character')previewObject=makePerson(profiles[studioPerson]);
 else {previewObject=new THREE.Group();let clone=rvRoot.clone(true);clone.position.set(0,0,0);clone.rotation.set(0,0,0);previewObject.add(clone)}
 previewScene.add(previewObject);
}
function previewTick(){
 if(panelType!=='studio'||!previewRenderer)return;
 let el=$('preview');if(!el)return;
 let w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;
 let canvas=previewRenderer.domElement;if(canvas.width!==Math.floor(w*previewRenderer.getPixelRatio())||canvas.height!==Math.floor(h*previewRenderer.getPixelRatio()))previewRenderer.setSize(w,h,false);
 previewCam.aspect=w/h;previewCam.updateProjectionMatrix();
 let rv=studioTab==='rv',d=(rv?10:3.5)*previewZoom,y=rv?1.8:1.0;
 previewCam.position.set(Math.sin(previewYaw)*d,y+(rv?3: .45),Math.cos(previewYaw)*d);
 previewCam.lookAt(0,y,0);previewRenderer.render(previewScene,previewCam);
}
$('panelBody').addEventListener('input',e=>{
 let el=e.target,k=el.dataset.field;if(!k)return;
 if(el.dataset.scope==='index'){studioPerson=profiles.findIndex(p=>p.name===el.value);if(studioPerson<0)studioPerson=0;renderStudio();return}
 let val=el.type==='checkbox'?el.checked:el.type==='color'?parseInt(el.value.slice(1),16):el.type==='range'?Number(el.value):el.value;
 if(el.dataset.scope==='person'){profiles[studioPerson][k]=val;rebuildPerson(studioPerson)}
 else {rvState[k]=val;if(k==='paint'||k==='trim'){paintMat.color.set(rvState.paint);trimMat.color.set(rvState.trim);
  bodyRoot.traverse(o=>{for(let m of (Array.isArray(o.material)?o.material:[o.material]))
   if(m?.userData.rvTint)m.color?.set(rvState[m.userData.rvTint])});
 }else buildRV()}
 refreshPreview();
});

// Optional peer-to-peer sessions. PeerJS supplies signaling, and data channels carry game state.
// The world remains playable without the signaling service.
let peerLibrary;
function loadPeer(){
 if(window.Peer)return Promise.resolve(window.Peer);
 if(!peerLibrary)peerLibrary=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='./peer.js';
  script.onload=()=>window.Peer?resolve(window.Peer):reject(Error('Peer client unavailable'));
  script.onerror=()=>reject(Error('Peer client unavailable'));document.head.append(script);
 });
 return peerLibrary;
}

let remotePlayers=new Map(),remoteMeshes=new Map(),netStatus='Solo',netSeq=0;
function sendConn(c,data){if(c?.open){try{c.send(data)}catch{}}}
function sendHost(data){sendConn(network?.host,data)}
function broadcast(data){if(network?.role==='host')for(let c of network.connections.values())sendConn(c,data)}
function openOnline(){
 let role=network?.role;
 openPanel('online','Co-op expedition','Multiplayer',role?`
 <p>${role==='host'?'Share this room code with your crew.':'Connected to the host.'}</p>
 <div class="item"><span><b>${role==='host'?'Room code':'Session'}</b><small id="roomCode"></small></span>${role==='host'?'<button class="btn" data-ui="copy">Copy code</button>':''}</div>
 <div class="row"><button class="btn" id="crewVoice">Voice settings</button></div>
  <div class="divider"></div><div class="eyebrow">Crew chat</div><div class="chatbox" id="chatLog"></div>
 <form id="chatForm" class="row"><input class="textinput" id="chatInput" maxlength="160" placeholder="Message crew" style="flex:1;width:auto"><button class="btn">Send</button></form>
 <div class="divider"></div><button class="btn" data-ui="disconnect">Leave session</button>`:`
 <p>Host a shared expedition or join with a room code. The host runs the shared RV and wildlife simulation. An internet connection is required for peer signaling.</p>
 <div class="row"><button class="btn primary" data-ui="host">Host expedition</button></div>
 <div class="divider"></div><form id="joinForm" class="row"><input class="textinput" id="joinCode" required maxlength="80" placeholder="Room code" style="flex:1;width:auto"><button class="btn">Join</button></form>
 <p id="netMessage">Solo play is available immediately.</p>`);
 if(role){$('roomCode').textContent=role==='host'?network.id:'Connected';$('crewVoice').onclick=()=>features.openSettings('voice');renderChat();$('chatForm').onsubmit=e=>{e.preventDefault();let v=$('chatInput').value.trim();if(v){chatSend(v);$('chatInput').value=''}}}
 else $('joinForm').onsubmit=e=>{e.preventDefault();startNetwork('guest',$('joinCode').value.trim())};
}
let chatLines=[];
function addChat(name,msg){chatLines.push({name,msg});if(chatLines.length>60)chatLines.shift();renderChat()}
function renderChat(){let el=$('chatLog');if(!el)return;el.replaceChildren();for(let line of chatLines){let d=document.createElement('div');d.textContent=line.name+': '+line.msg;el.append(d)}el.scrollTop=el.scrollHeight}
function chatSend(msg){let name=profiles[active].name;if(network?.role==='guest')sendHost({type:'chat',name,msg});else{addChat(name,msg);broadcast({type:'chat',name,msg})}}
function setActionLabel(id,text){let el=$(id);if(!el)return;let label=el.querySelector('.action-label');if(label)label.textContent=text;else el.textContent=text}
function netLabel(){setActionLabel('online',network?(network.role==='host'?'Hosting':'Co-op'):'Crew')}
function disconnect(){
 let n=network;network=null;voiceMembers.clear();features.clearVoice();if(n){try{n.peer?.destroy()}catch{}}
 if(rvState.driver&&rvState.driver!=='solo')rvState.driver=null;
 for(let m of remoteMeshes.values()){m.g.userData.releaseAsset?.();scene.remove(m.g);m.tag.remove()}remoteMeshes.clear();remotePlayers.clear();remoteControls.clear();chatLines=[];netLabel();closePanel();toast('Returned to solo play');
}
async function startNetwork(role,code=''){
 if(network)return;
 let msg=$('netMessage');if(msg)msg.textContent='Connecting to signaling service…';
 let attempt={role,id:'',peer:null,host:null,connections:new Map(),pending:true};network=attempt;
 try{
  let Peer=await loadPeer();if(network!==attempt)return;
  let id=role==='host'?'wildland-'+Math.random().toString(36).slice(2,10):undefined;
  let peer=id?new Peer(id):new Peer();attempt.peer=peer;features.bindPeer(peer);
  let timeout=setTimeout(()=>{if(network===attempt&&attempt.pending){disconnect();openOnline();$('netMessage').textContent='Connection timed out. Solo play remains available.'}},18000);
  peer.on('open',myId=>{
   if(network!==attempt)return;attempt.id=myId;
  if(role==='host'){
   clearTimeout(timeout);attempt.pending=false;
   if(rvState.driver==='solo'&&people[active].mode==='drive')rvState.driver=myId;
   features.setRoster([myId]);netLabel();openOnline();toast('Expedition hosted');
  }
   else {let c=peer.connect(code,{reliable:true});attempt.host=c;bindConnection(c,attempt,timeout)}
  });
  peer.on('connection',c=>{if(role==='host')bindConnection(c,attempt,0);else c.close()});
  peer.on('error',()=>{if(network===attempt){clearTimeout(timeout);disconnect();openOnline();$('netMessage').textContent='Could not connect. Check the room code or try again later.'}});
 }catch(e){if(network===attempt){disconnect();openOnline();$('netMessage').textContent='Online service unavailable. Solo play is still ready.'}}
}
const voiceMembers=new Set();
function sendVoiceRoster(){
 if(network?.role!=='host')return;
 const ids=[...voiceMembers];
 features.setRoster(ids);broadcast({type:'voice-roster',ids});
}
function announceVoice(enabled){
 if(!network?.id)return;
 if(network.role==='host'){
  if(enabled)voiceMembers.add(network.id);else voiceMembers.delete(network.id);
  sendVoiceRoster();
 }else sendHost({type:'voice-state',enabled});
}
function bindConnection(c,n,timer){
 c.on('open',()=>{
  if(network!==n)return;
  if(n.role==='host'){n.connections.set(c.peer,c);sendConn(c,{type:'world',state:packWorld()});sendVoiceRoster();toast('A camper joined')}
  else{clearTimeout(timer);n.pending=false;netLabel();openOnline();toast('Joined expedition')}
 });
 c.on('data',d=>{
  if(!d||typeof d!=='object'||network!==n)return;
  if(n.role==='host'){
   if(d.type==='voice-state'){
    if(d.enabled)voiceMembers.add(c.peer);else voiceMembers.delete(c.peer);sendVoiceRoster();
   }else if(d.type==='player'){remotePlayers.set(c.peer,d.player);remoteControls.set(c.peer,{...d.control,at:performance.now()})}
   else if(d.type==='rv'&&d.patch){
    if(d.patch.driver===null&&rvState.driver!==c.peer)return;
    if(d.patch.driver&&rvState.driver&&rvState.driver!==c.peer)return;
    let allowed=['driver','door','awning','fireplace','sofaBed','lights','highBeam','cabinLights','tv','tvYoutubeId','radio','radioFuse','roofLights','awningLights','gear','diff','damage','health','fuel','water','battery','roll','rollVel','tipSide','tipTime','speed','side','x','z','y','yaw','pitch','type','paint','trim','roof','jacks'];
    for(let k of allowed)if(k in d.patch)rvState[k]=d.patch[k]===d.peer?c.peer:d.patch[k];
    if(d.patch.driver)rvState.driver=c.peer;
   }else if(d.type==='camp'&&d.action)applyCampAction(d.action);
   else if(d.type==='meal'&&camp.rations>0)camp.rations--;
   else if(d.type==='sleep')simTime=6.3;
   else if(d.type==='waypoint')camp.waypoint=d.point;
   else if(d.type==='restock'){camp.rations=8;camp.water=5;camp.wood=8}
   else if(d.type==='chat'){let name=String(d.name||'Camper').slice(0,24),msg=String(d.msg||'').slice(0,160);addChat(name,msg);broadcast({type:'chat',name,msg})}
  }else{
   if(d.type==='world')unpackWorld(d.state);
   if(d.type==='voice-roster')features.setRoster(d.ids||[]);
   if(d.type==='chat')addChat(String(d.name||'Camper').slice(0,24),String(d.msg||'').slice(0,160));
  }
 });
 c.on('close',()=>{
  if(network!==n)return;
  if(n.role==='host'){n.connections.delete(c.peer);voiceMembers.delete(c.peer);sendVoiceRoster();remotePlayers.delete(c.peer);remoteControls.delete(c.peer);if(rvState.driver===c.peer)rvState.driver=null;toast('Camper left')}
  else{clearTimeout(timer);disconnect();toast('Host disconnected')}
 });
 c.on('error',()=>{if(n.role==='guest'&&network===n){clearTimeout(timer);disconnect();openOnline();$('netMessage').textContent='Connection failed. Try the room code again.'}});
}
function packWorld(){
 let s=rvState;return {hostId:network?.id,rv:{x:s.x,z:s.z,y:s.y,yaw:s.yaw,speed:s.speed,roll:s.roll,pitch:s.pitch,steer:s.steer,gear:s.gear,diff:s.diff,health:s.health,damage:s.damage,fuel:s.fuel,water:s.water,battery:s.battery,door:s.door,awning:s.awning,fireplace:s.fireplace,sofaBed:s.sofaBed,lights:s.lights,highBeam:s.highBeam,cabinLights:s.cabinLights,tv:s.tv,tvYoutubeId:s.tvYoutubeId,radio:s.radio,radioFuse:s.radioFuse,roofLights:s.roofLights,awningLights:s.awningLights,driver:s.driver,type:s.type,paint:s.paint,trim:s.trim,roof:s.roof,jacks:s.jacks},
  camp,simTime,animals:animals.map(a=>({x:a.x,z:a.z,yaw:a.yaw})),players:[...remotePlayers.entries()],hostPlayer:packPlayer()};
}
let remoteWorldTarget=null,hostMeshId='host';
function unpackWorld(s){
 if(!s)return;remoteWorldTarget=s.rv;
 let oldItems=JSON.stringify(camp.items);camp=s.camp;simTime=s.simTime;
 if(JSON.stringify(camp.items)!==oldItems)syncCampObjects();
 let rebuild=['type','roof'].some(k=>rvState[k]!==s.rv[k]);
 for(let k of ['type','paint','trim','roof'])rvState[k]=s.rv[k];
 if(rebuild)buildRV();else{paintMat.color.set(rvState.paint);trimMat.color.set(rvState.trim)}
 for(let k of ['gear','diff','health','damage','fuel','water','battery','door','awning','fireplace','sofaBed','lights','highBeam','cabinLights','tv','tvYoutubeId','radio','radioFuse','roofLights','awningLights','driver','jacks'])rvState[k]=s.rv[k];
 animals.forEach((a,i)=>{if(s.animals[i])Object.assign(a,s.animals[i])});
 hostMeshId=s.hostId||network?.host?.peer||'host';
 remotePlayers=new Map(s.players||[]);remotePlayers.set(hostMeshId,s.hostPlayer);remotePlayers.delete(network?.id);
}
function packPlayer(){
 let p=people[active];return {name:profiles[active].name,profile:profiles[active],pos:p.pos.toArray(),local:p.local.toArray(),yaw:p.yaw,mode:p.mode,seat:p.seat,walk:p.walk,jumpHeight:p.jumpHeight||0,activity:p.activity?.kind==='cook'&&performance.now()<p.activity.until?'cook':null};
}
function networkTick(){
 if(!network)return;
 if(network.role==='guest'){sendHost({type:'player',player:packPlayer(),control:people[active].mode==='drive'?localControl():{throttle:0,steer:0,brake:true}})}
 else broadcast({type:'world',state:packWorld()});
}
function updateRemoteMeshes(t){
 let seen=new Set();
 for(let [id,p] of remotePlayers){
  if(!p||!p.profile)continue;seen.add(id);
  let key=JSON.stringify(p.profile),m=remoteMeshes.get(id);
  if(!m||m.key!==key){
   if(m){m.g.userData.releaseAsset?.();scene.remove(m.g);m.tag.remove()}let g=makePerson(p.profile);scene.add(g);m={g,key,tag:document.createElement('div')};
   m.tag.style.cssText='position:fixed;pointer-events:none;color:#fff0c9;text-shadow:0 1px 4px #000;font-size:12px;font-weight:700;transform:translate(-50%,-50%);z-index:2';
   document.body.append(m.tag);remoteMeshes.set(id,m);
  }
  // The shared RV owns the driver seat. Player and RV updates can arrive
  // between frames, so anchor its occupant even before the pose packet arrives.
  const driving=!!rvState.driver&&rvState.driver===id;
  const mode=driving?'drive':p.mode==='drive'?'inside':p.mode;
  const attached=mode==='inside'||mode==='drive'||mode==='sit'||(mode==='sleep'&&p.seat==='bed');
  m.g.position.y-=m.jumpHeight||0;
  const rdt=m.lastT===undefined?1:clamp(t-m.lastT,0,.06);m.lastT=t;
  const blend=rdt===1?1:1-Math.exp(-12*rdt);
  // Smooth cabin movement in vehicle space, then apply the current RV transform.
  // World-space smoothing leaves seated passengers behind a fast-moving RV.
  if(attached){
   const layout=cabinLayout();
   const local=driving?V(layout.driverX,layout.floor,layout.driverZ):new THREE.Vector3().fromArray(p.local);
   if(!m.local||!m.attached||driving||m.mode==='drive')m.local=local.clone();
   else m.local.lerp(local,blend);
   m.g.position.copy(rvRoot.localToWorld(m.local.clone()));
  }else{
   const pos=new THREE.Vector3().fromArray(p.pos);
   if(m.attached||rdt===1)m.g.position.copy(pos);else m.g.position.lerp(pos,blend);
   m.local=null;
  }
  m.attached=attached;m.mode=mode;
  m.jumpHeight=driving?0:(p.jumpHeight||0);m.g.position.y+=m.jumpHeight;
  let facing=personOrientation(p.yaw,attached,driving);
  if(!m.g.userData.facingReady||driving){m.g.quaternion.copy(facing);m.g.userData.facingReady=true}
  else m.g.quaternion.slerp(facing,blend);
  posePerson(m.g,t,driving?0:p.walk,!driving&&p.jumpHeight>.025?'jump':mode,p.activity==='cook'&&!driving?{kind:'cook',until:performance.now()+200}:null);
  let q=m.g.position.clone().add(V(0,2.08,0)).project(camera);
  m.tag.textContent=p.name;m.tag.style.display=q.z<1?'block':'none';m.tag.style.left=(q.x*.5+.5)*innerWidth+'px';m.tag.style.top=(-q.y*.5+.5)*innerHeight+'px';
 }
 for(let [id,m] of remoteMeshes)if(!seen.has(id)){m.g.userData.releaseAsset?.();scene.remove(m.g);m.tag.remove();remoteMeshes.delete(id)}
}

function openShop(){
 openPanel('shop','Trail service','Roadside workshop',`<p>Service the RV and replenish supplies at this bay.</p><div class="list">
 <div class="item"><span><b>Full service</b><small>Repair hull and suspension, refill fuel and water, recharge battery.</small></span><button class="btn primary" data-ui="service">Service</button></div>
 <div class="item"><span><b>Outfitting rack</b><small>Adjust camper outfits and RV finishes.</small></span><button class="btn" data-ui="studio">Studio</button></div>
 <div class="item"><span><b>Camp supplies</b><small>Restock rations, water and firewood.</small></span><button class="btn" data-ui="restock">Restock</button></div></div>`);
}
function serviceRV(){
 requestRV({damage:0,health:100,fuel:100,water:100,battery:100,roll:0,rollVel:0,tipSide:0,tipTime:0,speed:0,side:0});
 journal.serviced=true;toast('RV serviced');closePanel();
}
function recoverRV(){
 let p=worldPos(people[active]),shop=workshops.reduce((a,b)=>!a||Math.hypot(b.x-p.x,b.z-p.z)<Math.hypot(a.x-p.x,a.z-p.z)?b:a,null);
 if(!shop){toast('No nearby service bay');return}
 const road=roadNetwork.nearest(shop.x,shop.z),x=road.x,z=road.z;
 let patch={x,z,y:height(x,z),yaw:0,speed:0,side:0,roll:0,rollVel:0,tipSide:0,tipTime:0,pitch:0,driver:null,door:false};
 requestRV(patch);serviceRV();
 people.forEach(p=>{if(p.mode==='drive'){p.mode='inside';p.local.set(0,.68,-2)}});
 toast('RV recovered to trail service');
}
function switchPerson(i){
 if(i===active||i<0||i>2)return;
 let p=people[active];switchFrom.copy(camera.position);switchTarget=i;switchUntil=performance.now()+1150;
 if(p.mode==='drive'){p.mode='inside';p.local.set(-.2,.68,-2);requestRV({driver:null})}
 active=i;binocular=false;closePanel();toast(profiles[i].name+' · '+profiles[i].role);
}
function syncStudioRV(){
 if(network?.role==='guest')sendHost({type:'rv',patch:{type:rvState.type,paint:rvState.paint,trim:rvState.trim,roof:rvState.roof}});
 saveProfiles();
}
document.addEventListener('click',e=>{
 let b=e.target.closest('button');if(!b)return;
 if(b.dataset.place){placeItem(b.dataset.place);return}
 if(b.dataset.mission!==undefined){journal.mission=Number(b.dataset.mission);openJournal();toast('Tracking '+missions[journal.mission].title);return}
 if(b.dataset.switch!==undefined){switchPerson(Number(b.dataset.switch));if(panelType==='switch')closePanel();return}
 if(b.dataset.tab&&panelType==='studio'&&b.closest('#panelBody')){studioTab=b.dataset.tab;renderStudio();return}
 let u=b.dataset.ui;if(!u)return;
 if(u==='camp')openCamp();else if(u==='journal')openJournal();else if(u==='studio')openStudio();
 else if(u==='awning'){toggleAwning();closePanel()}
 else if(u==='wood'){if(people[active].mode!=='foot'){toast('Step outside to gather wood');return}campAction({op:'wood'});openCamp();toast('Gathered firewood')}
 else if(u==='save'){syncStudioRV();closePanel();toast('Loadout saved')}
 else if(u==='reset'){profiles[studioPerson]={...defaults[studioPerson]};rebuildPerson(studioPerson);saveProfiles();renderStudio()}
 else if(u==='waypoint'){let p=worldPos(people[active]);camp.waypoint={x:p.x,z:p.z};if(network?.role==='guest')sendHost({type:'waypoint',point:camp.waypoint});toast('Waypoint marked');closePanel()}
 else if(u==='clearpoint'){camp.waypoint=null;if(network?.role==='guest')sendHost({type:'waypoint',point:null});closePanel()}
 else if(u==='recover'){recoverRV();closePanel()}
 else if(u==='service')serviceRV();
 else if(u==='restock'){if(network?.role==='guest')sendHost({type:'restock'});else{camp.rations=8;camp.water=5;camp.wood=8}toast('Supplies replenished');closePanel()}
 else if(u==='host')startNetwork('host');
 else if(u==='disconnect')disconnect();
 else if(u==='copy'){if(navigator.clipboard)navigator.clipboard.writeText(network.id).then(()=>toast('Room code copied')).catch(()=>toast(network.id));else toast(network.id)}
});
$('online').onclick=openOnline;$('help').onclick=openHelp;$('more').onclick=openHelp;
function action(code,repeat=false){
 if(repeat)return;
 if(code==='Escape'){if(panelType||pauseActive)closePanel();else openPause();return}
 if(panelType)return;
 switch(code){
  case 'KeyE':interact();break;
  case 'KeyF':seatDriver();break;
  case 'KeyV':cycleCamera();break;
  case 'KeyK':openStudio();break;
  case 'KeyC':if(people[active].mode==='drive'){cameraRig.lookBack=true}else openCamp();break;
  case 'KeyM':features.openMap();break;
  case 'KeyN':openJournal();break;
  case 'KeyT':headFlash=!headFlash;toast('Flashlight '+(headFlash?'on':'off'));break;
  case 'F1':openHelp();break;
  case 'Space':beginJump();break;
  case 'KeyP':openSwitch();break;
  case 'KeyO':toggleAwning();break;
  case 'KeyY':openRadio();break;
  case 'KeyU':requestRV({roofLights:!rvState.roofLights});toast('Roof lights toggled');break;
  case 'KeyJ':
   if(Math.abs(rvState.speed)>.3){toast('Stop before using leveling jacks');break}
   requestRV({jacks:!rvState.jacks});toast('Leveling jacks '+(!rvState.jacks?'deployed':'retracted'));break;
  case 'KeyQ':requestRV({door:!rvState.door});toast('Side door '+(!rvState.door?'opened':'closed'));break;
  case 'KeyI':requestRV({cabinLights:!rvState.cabinLights});toast('Cabin lights '+(!rvState.cabinLights?'on':'off'));break;
  case 'KeyL':requestRV({lights:!rvState.lights,highBeam:rvState.lights?rvState.highBeam:false});toast('Headlights '+(!rvState.lights?'on':'off'));break;
  case 'KeyB':if(!rvState.lights){toast('Turn on headlights first');break}requestRV({highBeam:!rvState.highBeam});toast(rvState.highBeam?'High beam on':'Low beam on');break;
  case 'KeyH':requestRV({diff:!rvState.diff});toast('Differential lock '+(!rvState.diff?'on':'off'));break;
  case 'KeyG':requestRV({gear:rvState.gear==='4H'?'4L':'4H'});toast('Range '+rvState.gear);break;
  case 'KeyR':binocular=!binocular;toast('Binoculars '+(binocular?'on':'off'));break;
  case 'Digit1':case 'Digit2':case 'Digit3':switchPerson(Number(code.slice(-1))-1);break;
 }
}
window.addEventListener('keydown',e=>{
 startAudio();
 if(e.code==='Escape'){action(e.code);return}
 if(panelType||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
 if(e.code==='F1')e.preventDefault();
 if(e.code==='KeyG'&&e.shiftKey){e.preventDefault();if(!e.repeat)features.openSettings();return}
 if(e.code==='KeyG'){e.preventDefault();if(!e.repeat)action('KeyG');return}
 if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
 keys.add(e.code);action(e.code,e.repeat);
});
window.addEventListener('keyup',e=>keys.delete(e.code));
let wasPointerLocked=false;
document.addEventListener('pointerlockchange',()=>{
 const locked=!!document.pointerLockElement;
 if(wasPointerLocked&&!locked&&!panelType&&!pauseActive)openPause();
 wasPointerLocked=locked;
});
window.addEventListener('blur',()=>keys.clear());
let canvas=$('world');
canvas.addEventListener('contextmenu',e=>e.preventDefault());
function applyMouseLook(dx,dy){
 cameraRig.yaw-=dx*cameraSettings.sensitivity;
 cameraRig.pitch=clamp(cameraRig.pitch+dy*cameraSettings.sensitivity*(cameraSettings.invertY?-1:1),-1.40,1.40);
 orbitYaw=cameraRig.yaw;orbitPitch=cameraRig.pitch;
}
canvas.addEventListener('pointerdown',e=>{
 startAudio();if(panelType)return;
 if(e.pointerType==='mouse'&&e.button===0&&canvas.requestPointerLock){
  try{const q=canvas.requestPointerLock();q?.catch(()=>{});}catch{}
  return;
 }
 drag={x:e.clientX,y:e.clientY,id:e.pointerId};cameraRig.pointerId=e.pointerId;
 canvas.setPointerCapture(e.pointerId);
});
document.addEventListener('mousemove',e=>{
 if(document.pointerLockElement===canvas&&!panelType)applyMouseLook(e.movementX,e.movementY);
});
canvas.addEventListener('pointermove',e=>{
 if(!drag||cameraRig.pointerId!==e.pointerId||document.pointerLockElement===canvas)return;
 const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;applyMouseLook(dx,dy);
});
for(const ev of ['pointerup','pointercancel'])canvas.addEventListener(ev,()=>{drag=null;cameraRig.pointerId=null;cameraRig.freeLook=false});
document.addEventListener('pointerlockchange',()=>{drag=null;cameraRig.freeLook=false});
canvas.addEventListener('wheel',e=>{e.preventDefault();cameraRig.distanceTarget=clamp(cameraRig.distanceTarget+e.deltaY*.008,4,13);orbitDist=cameraRig.distanceTarget},{passive:false});
document.querySelectorAll('[data-key]').forEach(b=>{
 b.onpointerdown=e=>{e.preventDefault();startAudio();keys.add(b.dataset.key);b.setPointerCapture(e.pointerId)};
 b.onpointerup=b.onpointercancel=()=>keys.delete(b.dataset.key);
});
document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>{startAudio();action(b.dataset.action)});
// Touch controls are enabled only after the player chooses Mobile on the title screen.
const mobileMode=new URLSearchParams(window.__WILDLAND_QUERY__||location.search).get('device')==='mobile';
let mobileHud=null,mobileDriving=null;
if(mobileMode){
 document.body.classList.add('mobile-mode');
 const style=document.createElement('style');
 style.textContent=`
 body.mobile-mode #touch,body.mobile-mode .mobile-actions,body.mobile-mode .keybar,
 body.mobile-mode .action-dock,body.mobile-mode .bottom-left,body.mobile-mode .mission{display:none!important}
 body.mobile-mode #world{touch-action:none}
 body.mobile-mode .map-panel{top:max(70px,env(safe-area-inset-top));left:auto;right:max(12px,env(safe-area-inset-right));bottom:auto;width:clamp(76px,17vw,145px)}
 body.mobile-mode .map-ring{width:100%;height:auto;aspect-ratio:1}
 body.mobile-mode .map-panel .eyebrow{font-size:9px}
 body.mobile-mode .top{padding:10px 14px}
 body.mobile-mode .top-readout{gap:5px}
 body.mobile-mode .top-readout .readout{padding:4px;font-size:11px}
 body.mobile-mode .compass{top:12px;opacity:.75}
 body.mobile-mode .prompt{bottom:27%;max-width:65%;font-size:12px}
 #mobileHud{position:fixed;inset:0;pointer-events:none;z-index:4;font:600 12px system-ui,sans-serif;color:#f3ead8;user-select:none}
 #mobileHud[hidden],body.mobile-mode:has(#modal.open) #mobileHud{display:none}
 #mobileHud button{pointer-events:auto;touch-action:none;color:inherit;font:inherit;cursor:pointer;border:1px solid #a69b7970;background:#18251fd9;box-shadow:0 2px 8px #0005;border-radius:10px;min-height:42px;padding:7px 9px}
 #mobileHud button:active,#mobileHud button.pressed{background:#705533e8;border-color:#e9bb72}
 #mobileHud .mh-stick{position:absolute;left:max(16px,env(safe-area-inset-left));bottom:max(20px,env(safe-area-inset-bottom));width:clamp(88px,21vmin,160px);aspect-ratio:1;border-radius:50%;border:2px solid #d0bd8b8a;background:radial-gradient(circle,#293c2b99 0 30%,#19261c99 31% 66%,#a0865055 67% 70%,#18251fa6 71%);pointer-events:auto;touch-action:none;display:grid;place-items:center}
 #mobileHud .mh-knob{width:38%;aspect-ratio:1;border-radius:50%;background:#a69268b8;border:1px solid #f4deb0a0;pointer-events:none}
 #mobileHud .mh-pedals{position:absolute;right:max(12px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));display:flex;gap:8px;align-items:end}
 #mobileHud .mh-pedals button{min-width:54px;height:clamp(58px,17vmin,100px);background:repeating-linear-gradient(0deg,#26372be8 0 7px,#35483ae8 8px 10px);border-radius:10px}
 #mobileHud .mh-pedals button:last-child{height:clamp(72px,21vmin,125px)}
 #mobileHud .mh-actions{position:absolute;right:max(12px,env(safe-area-inset-right));bottom:calc(max(20px,env(safe-area-inset-bottom)) + clamp(100px,23vmin,170px));display:grid;grid-template-columns:repeat(3,minmax(43px,auto));gap:6px}
 #mobileHud .mh-tools{position:absolute;left:max(12px,env(safe-area-inset-left));top:max(65px,env(safe-area-inset-top));display:flex;flex-wrap:wrap;gap:5px;max-width:44%}
 #mobileHud .mh-tools button{min-height:36px;padding:5px 8px;font-size:11px}
 #mobileHud .mh-extra{position:absolute;left:50%;bottom:max(12px,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:5px}
 #mobileHud .mh-extra button{min-height:36px;padding:5px 7px;font-size:11px}
 #mobileHud [hidden]{display:none!important}
 @media(max-width:560px){#mobileHud .mh-extra{bottom:calc(max(20px,env(safe-area-inset-bottom)) + 5px);left:48%}
 #mobileHud .mh-extra button{font-size:10px;min-height:32px;padding:4px 5px}
 body.mobile-mode .brand .eyebrow,body.mobile-mode .weather-readout{display:none!important}
 #mobileHud .mh-actions{grid-template-columns:repeat(2,minmax(43px,auto))}}
 `;
 document.head.append(style);
 mobileHud=document.createElement('div');mobileHud.id='mobileHud';
 mobileHud.innerHTML=`
 <div class="mh-stick" aria-label="Movement and steering"><div class="mh-knob"></div></div>
 <div class="mh-tools">
  <button data-mtool="map">Map</button><button data-mtool="crew">Crew / Chat</button>
  <button data-mtool="voice">Voice</button><button data-mtool="settings">Settings</button>
 </div>
 <div class="mh-actions">
  <button data-mcode="KeyV">Camera</button><button data-mcode="KeyE">Interact</button><button data-mcode="KeyF">Seat</button>
  <button data-mcode="KeyO">Awning</button><button data-mcode="KeyQ">Door</button><button data-mcode="KeyJ">Jacks</button>
  <button data-mcode="KeyL">Lights</button><button data-mcode="KeyB">High beam</button><button data-mcode="KeyT">Torch</button>
 </div>
 <div class="mh-extra"><button data-mtool="inventory">Gear</button><button data-mtool="journal">Journal</button><button data-mtool="pause">Pause</button></div>
 <div class="mh-pedals" hidden><button data-hold="Space">Brake</button><button data-hold="KeyW">Gas</button><button data-hold="KeyS">Reverse</button></div>
 <button class="mh-jump" data-mcode="Space" style="position:absolute;left:max(16px,env(safe-area-inset-left));bottom:calc(max(20px,env(safe-area-inset-bottom)) + clamp(94px,22vmin,168px))">Jump</button>`;
 document.body.append(mobileHud);
 const stick=mobileHud.querySelector('.mh-stick'),knob=mobileHud.querySelector('.mh-knob');
 let stickPointer=null,stickKeys=new Set();
 function setStickKeys(next){
  for(const k of stickKeys)if(!next.has(k))keys.delete(k);
  for(const k of next)keys.add(k);
  stickKeys=next;
 }
 function moveStick(e){
  const r=stick.getBoundingClientRect(),radius=r.width*.35;
  let x=(e.clientX-r.left-r.width/2)/radius,y=(e.clientY-r.top-r.height/2)/radius;
  const mag=Math.hypot(x,y);if(mag>1){x/=mag;y/=mag}
  knob.style.transform='translate('+x*radius+'px,'+y*radius+'px)';
  const k=new Set();if(x<-.26)k.add('KeyA');if(x>.26)k.add('KeyD');
  if(people[active].mode!=='drive'){if(y<-.26)k.add('KeyW');if(y>.26)k.add('KeyS')}
  setStickKeys(k);
 }
 function releaseStick(){stickPointer=null;knob.style.transform='';setStickKeys(new Set())}
 stick.onpointerdown=e=>{e.preventDefault();startAudio();stickPointer=e.pointerId;stick.setPointerCapture(e.pointerId);moveStick(e)};
 stick.onpointermove=e=>{if(e.pointerId===stickPointer)moveStick(e)};
 stick.onpointerup=stick.onpointercancel=stick.onlostpointercapture=releaseStick;
 mobileHud.querySelectorAll('[data-hold]').forEach(b=>{
  const release=()=>{keys.delete(b.dataset.hold);b.classList.remove('pressed')};
  b.onpointerdown=e=>{e.preventDefault();startAudio();b.setPointerCapture(e.pointerId);keys.add(b.dataset.hold);b.classList.add('pressed')};
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=release;
 });
 mobileHud.querySelectorAll('[data-mcode]').forEach(b=>b.onclick=()=>{startAudio();action(b.dataset.mcode)});
 mobileHud.querySelectorAll('[data-mtool]').forEach(b=>b.onclick=()=>{
  startAudio();const t=b.dataset.mtool;
  if(t==='map')features.openMap();else if(t==='crew')openOnline();else if(t==='voice')features.openSettings('voice');
  else if(t==='settings')features.openSettings();else if(t==='inventory')openCamp();
  else if(t==='journal')openJournal();else if(t==='pause')openPause();
 });
 window.addEventListener('blur',releaseStick);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseStick()});
}
if(!mobileMode){
 const style=document.createElement('style');
 style.textContent='#touch,.mobile-actions{display:none!important}';document.head.append(style);
}
function updateMobileHud(){
 if(!mobileHud)return;
 const driving=people[active].mode==='drive';
 mobileHud.hidden=!!panelType||pauseActive;
 if(driving!==mobileDriving){
  mobileDriving=driving;
  mobileHud.querySelector('.mh-pedals').hidden=!driving;
  mobileHud.querySelector('.mh-jump').hidden=driving;
 }
}


// First-person forearms follow the active loadout.
const hands=new THREE.Group();scene.add(hands);
const cookHands=new THREE.Group();scene.add(cookHands);
let cookHandProfile=-1,cookHandParts=[];
function buildCookHands(){
 if(cookHandProfile===active)return;
 cookHandProfile=active;cookHands.clear();cookHandParts=[];
 const profile=profiles[active],skin=std(profile.gloves?0x594a36:profile.skin),sleeve=std(profile.top,{map:clothPbr.map});
 for(const side of [-1,1]){
  const arm=new THREE.Group();cookHands.add(arm);cookHandParts.push({arm,side});
  ball(arm,0,0,0,.052,.039,.074,skin);
  for(let f=0;f<4;f++)ball(arm,(f-1.5)*.023,-.008,-.066,.013,.018,.046,skin);
  ball(arm,-side*.055,-.008,-.015,.022,.024,.043,skin);
  const sleeveMesh=box(arm,.13,.13,.43,side*.04,-.09,.23,sleeve,.05);
  sleeveMesh.rotation.x=.38;sleeveMesh.rotation.y=side*.15;
 }
 cookHands.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=false}});
}
let handProfile=-1;
function buildHands(){
 const key=active+':'+JSON.stringify(profiles[active]);
 if(handProfile===key)return;
 handProfile=key;hands.clear();
 const p=profiles[active],sleeve=std(p.top,{map:clothPbr.map,normalMap:clothPbr.normalMap,roughnessMap:clothPbr.roughnessMap});
 const skin=std(p.gloves?0x594a36:p.skin);
 for(let side of [-1,1]){
  // Coordinates are in the steering wheel's local XY plane.
  const grip=new THREE.Group();hands.add(grip);
  grip.position.set(side*.205,-.025,.025);
  ball(grip,side*.022,-.006,.012,.058,.078,.042,skin);
  for(let f=0;f<4;f++){
   let y=.044-f*.028;
   ball(grip,-side*.012,y,-.019,.038,.014,.030,skin);
   ball(grip,-side*.037,y,-.030,.014,.013,.019,skin);
  }
  ball(grip,-side*.045,-.025,.018,.022,.044,.023,skin);
  let fore=box(hands,.125,.14,.44,side*.27,-.20,.19,sleeve,.055);
  fore.rotation.x=.62;fore.rotation.y=side*.22;
 }
 hands.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=false}});
}
const crackCanvas=document.createElement('canvas');crackCanvas.width=1024;crackCanvas.height=512;
crackCanvas.style.cssText='position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none;z-index:1';document.body.append(crackCanvas);
{
 let ctx=crackCanvas.getContext('2d'),r=rng(935);ctx.strokeStyle='#e1e8de9a';ctx.lineWidth=1;
 for(let center of [[170,110],[867,165]])for(let j=0;j<11;j++){
  let a=j*TAU/11,px=center[0],py=center[1];ctx.beginPath();ctx.moveTo(px,py);
  for(let k=0;k<5;k++){let d=12+r()*25;a+=(r()-.5)*.35;px+=Math.cos(a)*d;py+=Math.sin(a)*d;ctx.lineTo(px,py)}
  ctx.stroke();
 }
}
const rainGeo=new THREE.BufferGeometry(),rainCount=650,rainPos=new Float32Array(rainCount*6);
rainGeo.setAttribute('position',new THREE.BufferAttribute(rainPos,3));
let rainLines=new THREE.LineSegments(rainGeo,new THREE.LineBasicMaterial({color:0xc7d2d0,transparent:true,opacity:.46,depthWrite:false}));rainLines.frustumCulled=false;scene.add(rainLines);
function updateRain(t,at){
 rainLines.visible=raining;if(!raining)return;
 const count=smartRender()?160:rainCount;rainGeo.setDrawRange(0,count*2);
 for(let i=0;i<count;i++){let x=at.x+(hash(i,4)-.5)*32,z=at.z+(hash(i,5)-.5)*32,y=at.y+((hash(i,6)*18-t*11)%18+18)%18;
  rainPos.set([x,y,z,x-.07,y+.38,z],i*6)}
 rainGeo.attributes.position.needsUpdate=true;
}
function updateCamera(dt,t){
 let p=people[active],pos=worldPos(p),inside=p.mode==='inside'||p.mode==='drive'||p.mode==='sit'||(p.mode==='sleep'&&p.seat==='bed');
 let isDrive=p.mode==='drive',yaw=isDrive?rvState.yaw:orbitYaw;
 let eye=pos.clone().add(V(0,inside?1.52:1.62,0));
 let f=forward(yaw),r=right(yaw);
 let pitch=orbitPitch,desired,look;
 if(view===0){
  if(isDrive){eye=rvPoint(-.67,1.93,-2.78);pitch=.06}
  else if(!inside)eye.y+=Math.sin(t*10)*.026*clamp(p.walk/4,0,1);
  desired=eye.clone();look=eye.clone().addScaledVector(f,12);look.y-=Math.sin(pitch)*8;
 }else{
  let d=view===1?2.6:orbitDist;
  if(inside)d=view===1?1.0:1.75;
  if(isDrive&&!inside)d=8;
  let target=pos.clone().add(V(0,inside?1.38:1.3,0)).addScaledVector(f,view===1?.65:2.0);
  if(view===2&&!inside&&Math.hypot(pos.x-rvState.x,pos.z-rvState.z)<18){
   let focus=V(rvState.x,rvState.y+1.45,rvState.z);
   target.lerp(focus,.27*(1-smooth(10,18,Math.hypot(pos.x-rvState.x,pos.z-rvState.z))));
  }
  if(isDrive){target=rvPoint(0,1.45,-1.4);d=view===1?5.5:9}
  desired=target.clone().addScaledVector(f,-d*Math.cos(pitch)).addScaledVector(r,view===1?.65:0);
  desired.y+=d*Math.sin(pitch)+.35;look=target;
  if(inside&&!isDrive){
   let q=rvLocal(desired);q.x=clamp(q.x,-1.16,1.16);q.z=clamp(q.z,-3.28,3.32);q.y=clamp(q.y,.83,2.85);desired=rvRoot.localToWorld(q);
  }else{desired.y=Math.max(desired.y,height(desired.x,desired.z)+.45)}
 }
 if(switchUntil>performance.now()){
  let a=1-(switchUntil-performance.now())/1150,arc=Math.sin(a*Math.PI)*28;
  desired.lerp(switchFrom,1-smooth(0,1,a));desired.y+=arc;
 }
 let blend=view===0?1:1-Math.exp(-dt*10);
 if(t<.2)blend=1;
 camPos.lerp(desired,blend);camera.position.copy(camPos);
 camLook.lerp(look,view===0?1:1-Math.exp(-dt*12));camera.lookAt(camLook);
 camera.fov=binocular?26:63;camera.updateProjectionMatrix();
 hands.visible=view===0&&isDrive; if(hands.visible)buildHands();
 crackCanvas.style.display=view===0&&isDrive&&rvState.damage>25?'block':'none';
 $('cross').style.display=view===0?'block':'none';
}
const meterNames=['Health','Hunger','Stamina','Fuel','Battery','Water','Hull'];
$('meters').innerHTML=meterNames.map((n,i)=>`<div class="meter"><span>${n}</span><div class="track"><i id="bar${i}"></i></div><b id="val${i}"></b></div>`).join('');
function updateHUD(){
 let p=people[active],s=rvState,vals=[p.health,p.hunger,p.energy,s.fuel,s.battery,s.water,100-s.damage];
 vals.forEach((v,i)=>{$('bar'+i).style.width=clamp(v,0,100)+'%';$('bar'+i).style.background=v<25?'#d1795b':i>2?'#a7b7a1':'#b4c998';$('val'+i).textContent=Math.round(v)});
 $('playerName').textContent=profiles[active].name;$('modeLabel').textContent=({foot:'ON FOOT',inside:'CABIN',drive:'DRIVING',sleep:'RESTING',sit:'SITTING'})[p.mode];
 let n=nightAmount(),hour=Math.floor(simTime)%24,minute=Math.floor(simTime%1*60),ampm=hour>=12?'PM':'AM',displayHour=hour%12||12;
 let env=window.__wildlandEnvironment;
 $('seasonLabel').textContent=env?.season?.toUpperCase()||'SUMMER';$('weatherLabel').textContent=env?`${env.weather.toUpperCase()} · ${env.temperature}°C`:(n>.62?'NIGHT':n>.18?'DUSK':'DAYLIGHT');$('clockLabel').textContent=`${displayHour.toString().padStart(2,'0')}:${minute.toString().padStart(2,'0')} ${ampm}`;$('crewLabel').textContent=profiles[active].name;
 let kmh=Math.round(Math.abs(s.speed)*3.6),rpm=Math.round(750+Math.abs(s.speed)*92);
 $('telemetry').textContent=`${kmh} km/h · ${rpm} rpm · ${s.gear}${s.diff?' · LOCK':''}${s.jacks?' · JACKS':''}\n${surface(s.x,s.z).toUpperCase()} · ${Math.floor(simTime).toString().padStart(2,'0')}:${Math.floor(simTime%1*60).toString().padStart(2,'0')}${env?`\n${env.fogVisibility} m VIS · LIGHTS ${env.headlights}`:''}${typeof cameraRig!=='undefined'?`\nCAM ${cameraModeNames[cameraRig.mode]||cameraRig.mode}`:''}`;
 $('telemetry').textContent+='\nRV · '+(window.__wildlandMotorhomeLoaded?'80s Motorhome (3D)':window.__wildlandRvLoadState==='failed'?'3D model failed to load':'Loading 3D model');
 $('telemetry').style.whiteSpace='pre-line';
 let m=missions[journal.mission],checks=m.check(),done=checks.filter(Boolean).length;
 $('missionTitle').textContent=m.title;$('missionText').textContent=done===checks.length?'Objectives complete. Open the field journal to track another mission.':m.steps[checks.findIndex(x=>!x)]+'.';
 $('missionProgress').style.width=100*done/checks.length+'%';$('missionCount').textContent=done+' / '+checks.length+' objectives';
 let w=worldPos(p),mark=camp.waypoint;$('missionRange').textContent=mark?Math.round(Math.hypot(w.x-mark.x,w.z-mark.z))+' m mark':'Field log';
 let deg=((orbitYaw*180/Math.PI)%360+360)%360,dir=['N','NW','W','SW','S','SE','E','NE'][Math.round(deg/45)%8];
 $('bearing').textContent=dir+' · '+Math.round((360-deg)%360).toString().padStart(3,'0')+'°';
 let a=nearbyAction(),prompt=$('prompt');
 if(a&&!panelType){prompt.replaceChildren();let k=document.createElement('kbd');k.textContent='E';prompt.append(k,'  '+a.label);prompt.style.display='block'}
 else{prompt.style.display='none'}
}
const mapCtx=$('map').getContext('2d');
let miniTerrain=null,miniBounds=null;
function drawMap(){
 const g=mapCtx,p=worldPos(people[active]),S=280,scale=1.55;
 // Cache the relief in world space. The map rotates around the player.
 const cx=Math.round(p.x/80)*80,cz=Math.round(p.z/80)*80;
 if(!miniBounds||miniBounds.cx!==cx||miniBounds.cz!==cz){
  miniBounds={cx,cz,x0:cx-160,z0:cz-160,x1:cx+160,z1:cz+160};
  miniTerrain=WildlandCartography.render(miniBounds,200,200,height,fbm);
 }
 g.clearRect(0,0,S,S);g.save();g.beginPath();g.arc(140,140,139,0,TAU);g.clip();
 g.fillStyle='#566746';g.fillRect(0,0,S,S);g.translate(140,140);g.rotate(orbitYaw);g.scale(scale,scale);g.translate(-p.x,-p.z);
 g.drawImage(miniTerrain,miniBounds.x0,miniBounds.z0,320,320);
 const bounds={x0:p.x-120,z0:p.z-120,x1:p.x+120,z1:p.z+120};
 WildlandCartography.drawRoads(g,bounds,(x,z)=>[x,z],roadNetwork,1);
 for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
  const l=lakeCell(Math.round((p.x-400)/LAKE_SPACING)+i,Math.round((p.z+450)/LAKE_SPACING)+j);
  if(l.r){g.fillStyle='#527f86';g.beginPath();g.arc(l.x,l.z,l.r*1.06,0,TAU);g.fill()}
 }
 g.fillStyle='#e4b568';for(const o of camp.items){g.beginPath();g.arc(o.x,o.z,1.7,0,TAU);g.fill()}
 g.fillStyle='#e8cf91';g.fillRect(rvState.x-2,rvState.z-3,4,6);
 if(camp.waypoint){g.fillStyle='#ffc96e';g.beginPath();g.arc(camp.waypoint.x,camp.waypoint.z,3,0,TAU);g.fill()}
 g.restore();g.save();g.translate(140,140);g.fillStyle='#f6e4ad';g.strokeStyle='#273328';g.lineWidth=2;
 g.beginPath();g.moveTo(0,-12);g.lineTo(8,9);g.lineTo(0,5);g.lineTo(-8,9);g.closePath();g.fill();g.stroke();g.restore();
 g.fillStyle='#f4e7c8';g.font='bold 17px sans-serif';g.textAlign='center';g.fillText('N',140,22);
}

// Main loop. Fixed-size vehicle substeps keep suspension stable on slow frames.
const clock=new THREE.Clock();let elapsed=0,hudTimer=0,netTimer=0,mapTimer=0,audioTimer=0;
const visualSettings={motionBlur:.25,reflections:.65,roughness:.5};
try{
 const saved=JSON.parse(localStorage.getItem('wildland-visual-settings')||'{}');
 for(const key of Object.keys(visualSettings))if(Number.isFinite(saved[key]))visualSettings[key]=clamp(saved[key],0,1);
}catch{}
const originalRoughness=new WeakMap();
function applySurfaceSettings(){
 const materials=new Set([paintMat,trimMat,glass,metal,chromeMat,headlampGlass,terrainMat,pavedRoadMat,shoulderMat]);
 rvRoot.traverse(o=>{if(o.isMesh)for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m)});
 for(const m of materials){
  if(!m?.isMeshStandardMaterial)continue;
  if(!originalRoughness.has(m))originalRoughness.set(m,m.roughness);
  m.roughness=clamp(originalRoughness.get(m)+(visualSettings.roughness-.5)*.7,.04,1);
 }
}
function setVisualSetting(key,value){
 if(!(key in visualSettings)||!Number.isFinite(value))return;
 visualSettings[key]=clamp(value,0,1);
 if(key==='roughness')applySurfaceSettings();
 try{localStorage.setItem('wildland-visual-settings',JSON.stringify(visualSettings))}catch{}
}
const performanceSettings={quality:mobileMode?'Smart Render':'High',fps:60,showFps:false};
try{
 const saved=JSON.parse(localStorage.getItem('wildland-performance')||'{}');
 if(['Smart Render','Low','Medium','High','Very High','Ultra','Max'].includes(saved.quality))performanceSettings.quality=saved.quality;
 if([30,45,60,90,120,0].includes(saved.fps))performanceSettings.fps=saved.fps;
 if(typeof saved.showFps==='boolean')performanceSettings.showFps=saved.showFps;
}catch{}
let qualityMode='High',renderScale=Math.min(devicePixelRatio,1),frameSamples=0,frameStart=performance.now(),nextRenderAt=0;
let goodScaleSamples=0,smartWorkTime=0,lastRaf=0,refreshPeriod=1000/60;
const fpsBadge=document.createElement('div');
fpsBadge.style.cssText='position:fixed;top:42px;right:12px;z-index:5;pointer-events:none;padding:3px 7px;border-radius:5px;background:#17231cce;color:#dcebcf;font:600 11px system-ui,sans-serif';
fpsBadge.style.display=performanceSettings.showFps?'block':'none';document.body.append(fpsBadge);
function savePerformance(){
 try{localStorage.setItem('wildland-performance',JSON.stringify(performanceSettings))}catch{}
}
function getPerformance(){return {...performanceSettings}}
function setPerformance(key,value){
 if(key==='fps'&&[30,45,60,90,120,0].includes(value)){
  performanceSettings.fps=value;nextRenderAt=0;frameSamples=0;frameStart=performance.now();goodScaleSamples=0;
 }else if(key==='showFps')performanceSettings.showFps=!!value;
 else return;
 fpsBadge.style.display=performanceSettings.showFps?'block':'none';savePerformance();
}
function smartRender(){return qualityMode==='Smart Render'}
function setQuality(mode){
 if(mode==='Balanced')mode='High';
 const scales={'Smart Render':.8,'Low':.65,'Medium':.8,'High':1,'Very High':1.15,'Ultra':1.35,'Max':1.5};
 if(!(mode in scales))mode='High';
 qualityMode=mode;performanceSettings.quality=mode;savePerformance();goodScaleSamples=0;smartWorkTime=0;
 renderScale=Math.min(devicePixelRatio,scales[mode]);
 renderer.setPixelRatio(renderScale);
 renderer.shadowMap.enabled=!smartRender();
 cine?.shafts?.setEnabled(!smartRender());cine?.particles?.setEnabled(!smartRender());
 if(smartRender()&&cine?.post){cine.post.dispose();cine.post=null}
 if($('graphics')){let label=$('graphics').querySelector('.action-label');(label||$('graphics')).textContent=label?'Settings · '+mode:'Graphics · '+mode;}
 renderer.shadowMap.autoUpdate=mode==='Ultra'||mode==='Max';renderer.shadowMap.needsUpdate=true;
 refreshSmartDetails();
 cine?.water?.quality(['Ultra','Max'].includes(mode)?'Ultra':'Balanced');cine?.post?.quality(['Ultra','Max'].includes(mode)?'Ultra':'Balanced');
}
function toggleCinematicQuality(){
 setQuality(['Ultra','Max'].includes(qualityMode)?'Balanced':'Ultra');
 toast('Graphics · '+qualityMode);
}
function adaptiveQuality(){
 frameSamples++;let now=performance.now();
 if(now-frameStart<3000)return;
 let fps=frameSamples*1000/(now-frameStart);frameStart=now;frameSamples=0;
 if(performanceSettings.showFps)fpsBadge.textContent=Math.round(fps)+' FPS · '+Math.round(renderScale*100)+'%';
 if(document.hidden)return;
 if(smartRender()){
  refreshSmartDetails();
  const target=Math.min(performanceSettings.fps||120,1000/refreshPeriod);
  let next=renderScale;
  if(fps<target*.88){next=Math.max(.35,renderScale-.10);goodScaleSamples=0}
  else if(fps>target*.97&&++goodScaleSamples>=2){next=Math.min(.85,devicePixelRatio,renderScale+.035);goodScaleSamples=0}
  else if(fps<=target*.97)goodScaleSamples=0;
  if(Math.abs(next-renderScale)>.01){renderScale=next;renderer.setPixelRatio(next);cine?.post?.resize()}
  return;
 }
 if(!['Low','Medium','High'].includes(qualityMode))return;
 let next=renderScale;
 const target=Math.min(performanceSettings.fps||120,1000/refreshPeriod);
 if(fps<target*.85)next=Math.max(.65,renderScale-.08);
 else if(fps>target*.96)next=Math.min(devicePixelRatio,qualityMode==='Low'?.65:qualityMode==='Medium'?.8:1,renderScale+.04);
 if(Math.abs(next-renderScale)>.01){renderScale=next;renderer.setPixelRatio(next);cine?.post?.resize()}
}

function lighting(t){
 let n=nightAmount(),a=(simTime-12)/12*Math.PI,dir=V(-.45*Math.cos(a*.55),Math.max(.035,Math.sin((simTime-5)/14*Math.PI)*.8),-.84).normalize();
 skyUniforms.uSun.value.copy(dir);skyUniforms.uTime.value=t;skyUniforms.uNight.value=n;
 waterMat.uniforms.uTime.value=t;waterMat.uniforms.uNight.value=n;
 sky.position.copy(camera.position);
 let focus=worldPos(people[active]);
 let shop=workshops.reduce((a,b)=>!a||Math.hypot(b.x-focus.x,b.z-focus.z)<Math.hypot(a.x-focus.x,a.z-focus.z)?b:a,null);
 if(shop){workshopGlow.position.set(shop.x-1.4,shop.y+3.4,shop.z);
  workshopGlow.intensity=Math.hypot(shop.x-focus.x,shop.z-focus.z)<45?6:0;}
 sun.position.copy(focus).addScaledVector(dir,140);sun.target.position.copy(focus);
 let span=['Ultra','Max'].includes(qualityMode)?30:25;
 if(sun.shadow.camera.right!==span){
  Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span});
  sun.shadow.camera.updateProjectionMatrix();
 }
 sun.intensity=mix(3.05,.14,n);hemi.intensity=mix(1.5,.38,n);
 scene.fog.color.copy(fogDayColor).lerp(fogNightColor,n);
 hazeUniforms.time.value=t;windClock.value=t;hazeUniforms.color.value.copy(scene.fog.color).convertLinearToSRGB();
 renderer.toneMappingExposure=mix(1.08,.95,n);
}
// Cinematic rendering. Simulation and interaction remain in the original loop.
const cinematicWaterSurfaces=new Set();
let cine=null;
const foliageSunView={value:V(0,1,0)},foliageDay={value:1};
function addFoliageTranslucency(mat){
 const prev=mat.onBeforeCompile,key=mat.customProgramCacheKey();
 mat.onBeforeCompile=(shader,renderer)=>{
  prev.call(mat,shader,renderer);
  shader.uniforms.uFoliageSunView=foliageSunView;shader.uniforms.uFoliageDay=foliageDay;
  shader.fragmentShader='uniform vec3 uFoliageSunView;uniform float uFoliageDay;\n'+shader.fragmentShader.replace(
   '#include <lights_fragment_end>', '#include <lights_fragment_end>\n'+
   'float leafBack=max(0.0,dot(-normal,uFoliageSunView));\n'+
   'float leafView=pow(max(0.0,dot(normalize(vViewPosition),-uFoliageSunView)),2.0);\n'+
   'reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.0,0.74,0.39)*leafBack*(0.14+0.48*leafView)*uFoliageDay;'
  );
 };
 mat.customProgramCacheKey=()=>key+'|leaf-translucency-v1';mat.needsUpdate=true;
}
for(const m of [needles,sprayMat,farPineMat,grassMat,meadowMat,fernMat,shrubMat])addFoliageTranslucency(m);

function makeSandNormals(){
 const n=128,h=new Float32Array(n*n),r=new Uint8Array(n*n);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const u=(x+.5)/n,v=(y+.5)/n;
  const warp=tileNoise(u,v,4,4,408)*1.7+tileNoise(u,v,8,8,59)*.45;
  const ripple=.5+.5*Math.sin(TAU*(v*18+warp));
  const grain=tileNoise(u,v,128,128,819);
  const cell=tileWorley(u,v,32,32,761,sandCell);
  h[y*n+x]=clamp(.20+Math.pow(ripple,2)*.38+grain*.13+cell.f1*.05);
  r[y*n+x]=Math.round(232+grain*16);
 }
 const maps=makeDerivedMaps(h,r,null,n,3.5);
 const t=new THREE.DataTexture(maps.normal,n,n,THREE.RGBAFormat,THREE.UnsignedByteType);
 t.colorSpace=THREE.NoColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;
 t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.needsUpdate=true;
 t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());return t;
}
const sandCell={};
const sandNormal=makeSandNormals();
// World-space biome masks break up the small, repeating terrain texture tiles.
{
 const prev=terrainMat.onBeforeCompile,key=terrainMat.customProgramCacheKey();
 terrainMat.onBeforeCompile=(shader,renderer)=>{
  prev.call(terrainMat,shader,renderer);shader.uniforms.uWorldRenderOrigin=worldRenderOrigin;shader.uniforms.uSandNormal={value:sandNormal};
  shader.vertexShader='uniform vec3 uWorldRenderOrigin;varying vec3 vBiomeWorld;varying float vBiomeUp;\n'+shader.vertexShader.replace(
   '#include <begin_vertex>','#include <begin_vertex>\n vBiomeWorld=(modelMatrix*vec4(position,1.0)).xyz+uWorldRenderOrigin;vBiomeUp=normal.y;'
  );
  shader.fragmentShader=[
   'varying vec3 vBiomeWorld;varying float vBiomeUp;uniform sampler2D uSandNormal;',
   'float biomeHash(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return fract((q.x+q.y)*q.z);}',
   'float biomeNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(biomeHash(i),biomeHash(i+vec2(1,0)),f.x),mix(biomeHash(i+vec2(0,1)),biomeHash(i+1.),f.x),f.y);}'
  ].join('\n')+'\n'+shader.fragmentShader
  .replace('#include <color_fragment>',[
   '#include <color_fragment>',
   'float biomeM=biomeNoise(vBiomeWorld.xz*.009+31.)*.68+biomeNoise(vBiomeWorld.xz*.027)*.32;',
   'float biomeSand=smoothstep(.56,.72,biomeM)*(1.-smoothstep(13.,36.,vBiomeWorld.y))*smoothstep(.72,.96,vBiomeUp);',
   'float biomeRock=(1.-smoothstep(.64,.92,vBiomeUp))*(1.-biomeSand);',
   'vec3 sandCol=vec3(.36,.235,.108)*(.83+biomeNoise(vBiomeWorld.xz*.17)*.24);',
   'diffuseColor.rgb=mix(diffuseColor.rgb,sandCol,biomeSand*.92);',
   'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.19,.16)*(.78+biomeNoise(vBiomeWorld.xz*.11)*.30),biomeRock*.65);'
  ].join('\n'))
  .replace('#include <normal_fragment_maps>',[
   '#include <normal_fragment_maps>',
   'vec3 sandN=texture2D(uSandNormal,vBiomeWorld.xz*.25).xyz*2.-1.;',
   'normal=normalize(normal+mat3(viewMatrix)*vec3(sandN.x,0.,sandN.y)*biomeSand*.65);'
  ].join('\n'))
  .replace('#include <roughnessmap_fragment>',[
   '#include <roughnessmap_fragment>',
   'roughnessFactor=mix(roughnessFactor,.94,biomeSand);'
  ].join('\n'));
 };
 terrainMat.customProgramCacheKey=()=>key+'|biomes-v1';terrainMat.needsUpdate=true;
}

function createProceduralSky(){
 const fallback=reflectionEnvironment();
 const pmrem=new THREE.PMREMGenerator(renderer);pmrem.compileEquirectangularShader();
 let texture=null,target=null,lastKey='',job=null,fallbackLive=true;
 function begin(time,dir,night,width,key){
  const height=width/2,cosT=new Float32Array(width),sinT=new Float32Array(width);
  for(let x=0;x<width;x++){
   let t=((x+.5)/width-.5)*TAU;cosT[x]=Math.cos(t);sinT[x]=Math.sin(t);
  }
  return {time,dir:dir.clone(),night,width,height,key,cosT,sinT,y:0,data:new Uint16Array(width*height*4)};
 }
 function update(time,dir,night,ultra){
  const width=ultra?1024:512,key=Math.floor(time*2)+'/'+width;
  if(key===lastKey){job=null;return}
  if(!job||job.key!==key)job=begin(time,dir,night,width,key);
  const j=job,half=THREE.DataUtils.toHalfFloat,deadline=performance.now()+2.5;
  // Spread CPU synthesis across frames to avoid a periodic simulation hitch.
  do {
   const y=j.y++,lat=((y+.5)/j.height-.5)*Math.PI,dy=Math.sin(lat),cl=Math.cos(lat);
   for(let x=0;x<j.width;x++){
    const dx=j.cosT[x]*cl,dz=j.sinT[x]*cl,mu=clamp(dx*j.dir.x+dy*j.dir.y+dz*j.dir.z,-1,1);
    const ray=.75*(1+mu*mu),g=.76;
    const mie=(1-g*g)/Math.pow(Math.max(.025,1+g*g-2*g*mu),1.5);
    const horizon=Math.exp(-Math.abs(dy)*5),alt=clamp(dy*1.5);
    let r=mix(.52,.075,alt)*ray*.68+(.15+.06*horizon)*mie;
    let b=mix(.65,.37,alt)*ray*.78+(.10+.035*horizon)*mie;
    let green=mix(.61,.23,alt)*ray*.73+(.13+.045*horizon)*mie;
    if(dy<0){let k=clamp(-dy*3);r=mix(r,.13,k);green=mix(green,.15,k);b=mix(b,.095,k)}
    if(dy>.035){
     const cx=dx/(dy+.17)*2.5,cz=dz/(dy+.17)*2.5;
     const billow=fbm(cx*.72+j.time*.015,cz*.72)*.78+fbm(cx*2.3,cz*2.3)*.22;
     const cloud=smooth(.48,.70,billow)*smooth(.035,.22,dy)*.76;
     r=mix(r,.92,cloud);green=mix(green,.86,cloud);b=mix(b,.75,cloud);
    }
    const disk=smooth(Math.cos(.021),Math.cos(.012),mu)*(1-j.night);
    r=mix(r,.018,j.night)+disk*38;green=mix(green,.029,j.night)+disk*30;b=mix(b,.065,j.night)+disk*18;
    const k=(y*j.width+x)*4;
    j.data[k]=half(Math.min(r,64));j.data[k+1]=half(Math.min(green,64));
    j.data[k+2]=half(Math.min(b,64));j.data[k+3]=half(1);
   }
  }while(j.y<j.height&&performance.now()<deadline);
  if(j.y<j.height)return;
  const next=new THREE.DataTexture(j.data,j.width,j.height,THREE.RGBAFormat,THREE.HalfFloatType);
  next.mapping=THREE.EquirectangularReflectionMapping;next.colorSpace=THREE.LinearSRGBColorSpace;
  next.minFilter=next.magFilter=THREE.LinearFilter;next.needsUpdate=true;
  const envData=j.data.slice();
  for(let y=0;y<j.height;y++){
   const dy=Math.sin(((y+.5)/j.height-.5)*Math.PI);
   if(dy>.19)continue;
   for(let x=0;x<j.width;x++){
    const a=x/j.width*TAU;
    const ridge=.045+.025*Math.sin(a*3+.8)+.018*Math.sin(a*7-1);
    const treetop=ridge+.012+.022*hash(x,0,178);
    if(dy>treetop)continue;
    const k=(y*j.width+x)*4,tree=dy>ridge,variation=.75+.25*hash(x,y,29);
    const rgb=tree?[.065,.092,.057]:[.095,.105,.077];
    for(let ch=0;ch<3;ch++)envData[k+ch]=half(rgb[ch]*variation);
   }
  }
  const envTex=new THREE.DataTexture(envData,j.width,j.height,THREE.RGBAFormat,THREE.HalfFloatType);
  envTex.mapping=THREE.EquirectangularReflectionMapping;envTex.colorSpace=THREE.LinearSRGBColorSpace;
  envTex.minFilter=envTex.magFilter=THREE.LinearFilter;envTex.needsUpdate=true;
  let env;
  try{env=pmrem.fromEquirectangular(envTex)}catch(e){next.dispose();job=null;throw e}
  finally{envTex.dispose()}
  const oldTexture=texture,oldTarget=target;texture=next;target=env;lastKey=j.key;job=null;
  scene.background=next;sky.visible=false;
  if(!assets.environmentTarget)scene.environment=env.texture;
  scene.environmentIntensity=.55;
  if(fallbackLive){fallback?.dispose();fallbackLive=false}
  oldTexture?.dispose();oldTarget?.dispose();
 }
 return {update,ready(time,ultra){return lastKey===Math.floor(time*2)+'/'+(ultra?1024:512)},dispose(){
  texture?.dispose();target?.dispose();if(fallbackLive)fallback?.dispose();pmrem.dispose();job=null;
 }};
}

const mirrorShader={
 name:'RippledPlanarWater',
 uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},
  uNormal:{value:null},uTime:{value:0},uNight:{value:0},uSun:{value:null},
  uReflection:{value:1},uRoughness:{value:.5}},
 vertexShader:
 'uniform mat4 textureMatrix;varying vec4 vMirror;varying vec3 vWorld;\n'+
 'void main(){vMirror=textureMatrix*vec4(position,1.);vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
 fragmentShader:[
  'uniform sampler2D tDiffuse,uNormal;uniform float uTime,uNight,uReflection,uRoughness;uniform vec3 uSun;',
  'varying vec4 vMirror;varying vec3 vWorld;',
  'void main(){',
  'vec2 uv=vWorld.xz*.052;',
  'vec3 a=texture2D(uNormal,uv+vec2(uTime*.009,uTime*.004)).xyz*2.-1.;',
  'vec3 b=texture2D(uNormal,uv*1.73+vec2(-uTime*.006,uTime*.003)).xyz*2.-1.;',
  'vec3 N=normalize(vec3((a.x+b.x*.55)*.26,1.,(a.y+b.y*.55)*.26));',
  'vec3 V=normalize(cameraPosition-vWorld),R=reflect(-V,N);',
  'float fres=.035+.965*pow(1.-max(dot(N,V),0.),5.);',
  'vec2 proj=vMirror.xy/vMirror.w+(a.xy+b.xy*.55)*.008;',
  'float spread=uRoughness*.006;vec2 p=clamp(proj,.008,.992);',
  'vec3 reflected=texture2D(tDiffuse,p).rgb*.4;',
  'reflected+=(texture2D(tDiffuse,p+vec2(spread,0.)).rgb+texture2D(tDiffuse,p-vec2(spread,0.)).rgb',
  '+texture2D(tDiffuse,p+vec2(0.,spread)).rgb+texture2D(tDiffuse,p-vec2(0.,spread)).rgb)*.15;',
  'vec3 body=mix(vec3(.028,.115,.102),vec3(.009,.024,.035),uNight);',
  'float sun=pow(max(dot(R,uSun),0.),180.)*(1.-uNight);',
  'gl_FragColor=vec4(mix(body,reflected,clamp((.17+fres*.80)*uReflection,0.,.98))+vec3(1.,.78,.44)*sun*1.4*uReflection,.96);',
  '#include <tonemapping_fragment>',
  '#include <colorspace_fragment>',
  '}'
 ].join('\n')
};
function createWaterMirror(){
 const mirror=new Reflector(new THREE.CircleGeometry(1,64),{
  textureWidth:384,textureHeight:216,multisample:0,clipBias:.001,shader:mirrorShader
 });
 mirror.rotation.x=-Math.PI/2;mirror.visible=false;mirror.material.transparent=true;
 mirror.material.depthWrite=false;mirror.material.uniforms.uNormal.value=waterNormal;
 mirror.material.uniforms.uSun.value=skyUniforms.uSun.value;scene.add(mirror);
 const original=mirror.onBeforeRender;let lastFrame=-100;
 mirror.onBeforeRender=function(...args){
  const interval=['Ultra','Max'].includes(qualityMode)?1:3;
  if(cine.frame-lastFrame>=interval){lastFrame=cine.frame;original.apply(this,args)}
 };
 let selected=null;
 return {
  update(pos,t,night){
   if(selected)selected.visible=true;selected=null;
   let best=Infinity;
   for(const w of cinematicWaterSurfaces){
    if(!w.parent?.visible)continue;const wp=w.position.clone().add(w.parent.position);let d=Math.hypot(pos.x-wp.x,pos.z-wp.z);
    if(d<125&&d<best){best=d;selected=w}
   }
   mirror.visible=!!selected;
   if(selected){
    selected.visible=false;mirror.position.copy(selected.position).add(selected.parent.position);
    mirror.scale.set(selected.scale.x,selected.scale.z,1);
    mirror.material.uniforms.uTime.value=t;mirror.material.uniforms.uNight.value=night;
    mirror.material.uniforms.uReflection.value=visualSettings.reflections/.65;
    mirror.material.uniforms.uRoughness.value=visualSettings.roughness;
   }
  },
  quality(mode){mirror.getRenderTarget().setSize(mode==='Ultra'?768:384,mode==='Ultra'?432:216);lastFrame=-100},
  dispose(){if(selected)selected.visible=true;scene.remove(mirror);mirror.geometry.dispose();mirror.dispose()}
 };
}

const shaftSun={value:V(0,1,0)},shaftDay={value:1};
function shaftMaterial(local=false){
 return new THREE.ShaderMaterial({
  uniforms:{uSun:shaftSun,uDay:shaftDay,uLocal:{value:local?1:0},uPower:{value:0}},
  transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
  vertexShader:[
   'varying vec3 vWorld,vN,vEye;varying vec2 vUv;',
   'void main(){vec4 w=modelMatrix*vec4(position,1.);vec4 mv=viewMatrix*w;',
   'vWorld=w.xyz;vN=normalize(normalMatrix*normal);vEye=normalize(-mv.xyz);vUv=uv;',
   'gl_Position=projectionMatrix*mv;}'
  ].join('\n'),
  fragmentShader:[
   'uniform vec3 uSun;uniform float uDay,uLocal,uPower;varying vec3 vWorld,vN,vEye;varying vec2 vUv;',
   'void main(){float facing=pow(max(dot(normalize(vN),normalize(vEye)),0.),2.);',
   'float endFade=sin(3.14159265*clamp(vUv.y,0.,1.));',
   'float viewSun=pow(max(dot(normalize(vWorld-cameraPosition),uSun),0.),5.);',
   'float scatter=mix(viewSun,1.,uLocal);',
   'vec3 col=mix(vec3(1.,.76,.42),vec3(1.,.84,.58),uLocal);',
   'gl_FragColor=vec4(col,facing*endFade*scatter*uPower*mix(uDay,1.,uLocal));',
   '#include <tonemapping_fragment>','#include <colorspace_fragment>','}'
  ].join('\n')
 });
}
function createShafts(){
 const group=new THREE.Group();scene.add(group);
 const geo=new THREE.CylinderGeometry(.08,1,1,12,1,true),mat=shaftMaterial(false);
 const beams=[];
 for(let i=0;i<14;i++){let b=new THREE.Mesh(geo,mat);b.frustumCulled=true;group.add(b);beams.push(b)}
 const headMat=shaftMaterial(true),headGeo=new THREE.CylinderGeometry(.10,1,1,16,1,true),heads=[];
 for(let i=0;i<2;i++){let b=new THREE.Mesh(headGeo,headMat);scene.add(b);heads.push(b)}
 let cell='';
 function update(pos,dir,night,ultra){
  const cx=Math.floor(pos.x/24)*24,cz=Math.floor(pos.z/24)*24,k=cx+','+cz;
  if(k!==cell){cell=k;
   beams.forEach((b,i)=>{
    let x=cx+(hash(i,71)-.5)*56,z=cz+(hash(i,82)-.5)*56;
    b.position.set(x,height(x,z)+12+hash(i,9)*7,z);
    b.scale.set(.55+hash(i,13)*1.4,22+hash(i,35)*16,.55+hash(i,13)*1.4);
   });
  }
  mat.uniforms.uPower.value=.021*(1-night);
  beams.forEach((b,i)=>{b.visible=i<(ultra?14:5);b.quaternion.setFromUnitVectors(V(0,1,0),dir)});
  const fogLevel=window.__wildlandEnvironment?.fog||0;
  const enabled=rvState.lights&&(night>.12||fogLevel>.34);
  headMat.uniforms.uPower.value=.035*(.35+fogLevel*1.8)*(night>.12?1:.55);
  heads.forEach((b,i)=>{
   b.visible=enabled;if(!enabled)return;
   const start=rvRoot.localToWorld(window.__wildlandMotorhomeLoaded?V(i?.93:-.91,.85,-5.12):V(i?.92:-.92,1.19,-5.10));
   const dir=V(i?-.008:.008,-.045,-1).normalize().applyQuaternion(rvRoot.quaternion);
   b.position.copy(start).addScaledVector(dir,10);
   b.quaternion.setFromUnitVectors(V(0,1,0),dir.clone().negate());
   b.scale.set((rvState.highBeam?1.2:1.65)+fogLevel*1.8,rvState.highBeam?27:18,(rvState.highBeam?1.2:1.65)+fogLevel*1.8);
  });
 }
 return {update,setEnabled(on){group.visible=on;heads.forEach(h=>h.visible=on)}};
}

function createSpritePool(){
 const capacity=480,items=Array.from({length:capacity},()=>({p:V(),v:V(),life:0,max:1,size:1,kind:0,drag:0,gravity:0}));
 const geo=new THREE.InstancedBufferGeometry(),quad=new THREE.PlaneGeometry(1,1);
 geo.index=quad.index;geo.setAttribute('position',quad.attributes.position);geo.setAttribute('uv',quad.attributes.uv);
 const positions=new Float32Array(capacity*3),sizes=new Float32Array(capacity),alphas=new Float32Array(capacity),kinds=new Float32Array(capacity);
 const ap=new THREE.InstancedBufferAttribute(positions,3),as=new THREE.InstancedBufferAttribute(sizes,1);
 const aa=new THREE.InstancedBufferAttribute(alphas,1),ak=new THREE.InstancedBufferAttribute(kinds,1);
 for(const a of [ap,as,aa,ak])a.setUsage(THREE.DynamicDrawUsage);
 geo.setAttribute('iPosition',ap);geo.setAttribute('iSize',as);geo.setAttribute('iAlpha',aa);geo.setAttribute('iKind',ak);
 const mat=new THREE.ShaderMaterial({
  uniforms:{uTime:{value:0}},transparent:true,depthWrite:false,blending:THREE.NormalBlending,
  vertexShader:[
   'attribute vec3 iPosition;attribute float iSize,iAlpha,iKind;',
   'varying vec2 vUv;varying float vAlpha,vKind;',
   'void main(){vUv=uv;vAlpha=iAlpha;vKind=iKind;vec4 p=modelViewMatrix*vec4(iPosition,1.);',
   'p.xy+=position.xy*iSize;gl_Position=projectionMatrix*p;}'
  ].join('\n'),
  fragmentShader:[
   'uniform float uTime;varying vec2 vUv;varying float vAlpha,vKind;',
   'void main(){vec2 p=vUv*2.-1.;float d=dot(p,p);',
   'float a=pow(max(0.,1.-d),2.)*vAlpha;',
   'a*=.85+.15*sin(p.x*12.+uTime*.8)*sin(p.y*10.-uTime*.6);',
   'vec3 c=vec3(.36,.26,.15);',
   'if(vKind>0.5)c=vec3(.16,.12,.075);',
   'if(vKind>1.5)c=vec3(.37,.36,.32);',
   'if(vKind>2.5)c=vec3(2.9,.72,.10);',
   'if(vKind>3.5)c=vec3(4.0,1.6,.25);',
   'if(vKind>4.5)c=vec3(.88,.72,.44);',
   'gl_FragColor=vec4(c,a);',
   '#include <tonemapping_fragment>','#include <colorspace_fragment>','}'
  ].join('\n')
 });
 const mesh=new THREE.Mesh(geo,mat);mesh.frustumCulled=false;mesh.renderOrder=4;scene.add(mesh);
 let cursor=0,seed=1741,spawnCarry=0,fireCarry=0,moteCarry=0;
 function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 function spawn(p,v,life,size,kind,drag,gravity){
  const o=items[cursor++%capacity];o.p.copy(p);o.v.copy(v);o.life=o.max=life;o.size=size;o.kind=kind;o.drag=drag;o.gravity=gravity;
 }
 function update(dt,t,pos,ultra){
  const s=rvState,speed=Math.abs(s.speed),slip=Math.abs(s.side||0)+Math.abs(s.steer||0)*speed*.07;
  if(speed>2&&surface(s.x,s.z)!=='asphalt'){
   spawnCarry+=dt*Math.min(90,speed*2.8+slip*12);
   while(spawnCarry>=1){
    spawnCarry--;let side=rand()<.5?-1:1;
    let p=rvRoot.localToWorld(V(side*1.23,.12,2.42));
    const f=forward(s.yaw),wet=surface(s.x,s.z)==='mud';
    let v=V(-f.x*(.5+speed*.08)+(rand()-.5)*1.8,.3+rand()*(wet?1.8:.8),-f.z*(.5+speed*.08)+(rand()-.5)*1.8);
    spawn(p,v,wet?.55:1.35,wet?.12:.42,wet?1:0,1.5,wet?5:.10);
   }
  }else spawnCarry=0;
  fireCarry+=dt*(ultra?12:6);
  while(fireCarry>=1){
   fireCarry--;
   for(const item of camp.items)if(item.kind==='fire'){
    const p=V(item.x+(rand()-.5)*.24,height(item.x,item.z)+.55,item.z+(rand()-.5)*.24);
    const ember=rand()<.28;
    spawn(p,V(.22+rand()*.30,.65+rand()*1.15,(rand()-.5)*.3),
     ember?1.8:2.4,ember?.045:.27,ember?4:rand()<.45?3:2,.6,ember?.2:-.12);
   }
  }
  moteCarry+=dt*(ultra?15:6);
  while(moteCarry>=1){
   moteCarry--;spawn(V(pos.x+(rand()-.5)*20,pos.y+.6+rand()*5,pos.z+(rand()-.5)*20),
    V(.05+rand()*.10,rand()*.05,(rand()-.5)*.08),4,.018+rand()*.024,5,.1,0);
  }
  mesh.position.copy(pos);const limit=ultra?capacity:240;let count=0;
  for(const o of items){
   if(o.life<=0)continue;o.life-=dt;if(o.life<=0)continue;
   o.v.multiplyScalar(Math.exp(-o.drag*dt));o.v.y-=o.gravity*dt;o.p.addScaledVector(o.v,dt);
   const age=1-o.life/o.max,fade=Math.min(1,age*12)*(1-age);
   if(count>=limit)continue;
   positions[count*3]=o.p.x-pos.x;positions[count*3+1]=o.p.y-pos.y;positions[count*3+2]=o.p.z-pos.z;
   sizes[count]=o.size*(.65+age*(o.kind===2?5:2.3));
   alphas[count]=fade*(o.kind===2?.22:o.kind===5?.20:o.kind===3?.60:.65);
   kinds[count]=o.kind;count++;
  }
  geo.instanceCount=count;for(const a of [ap,as,aa,ak])a.needsUpdate=true;
  mat.uniforms.uTime.value=t;
 }
 return {update,setEnabled(on){mesh.visible=on}};
}

function createContacts(){
 const group=new THREE.Group();scene.add(group);
 const wheels=Array.from({length:4},()=>{
  const mat=contactMat.clone();mat.opacity=.82;
  let m=new THREE.Mesh(contactGeo,mat);m.renderOrder=2;group.add(m);return m;
 });
 const feet=people.map(()=>{
  const mat=contactMat.clone();mat.opacity=.62;
  let m=new THREE.Mesh(contactGeo,mat);m.renderOrder=2;group.add(m);return m;
 });
 const up=V(0,1,0),normal=V(),q=new THREE.Quaternion(),yawQ=new THREE.Quaternion();
 function place(m,x,z,yaw,sx,sz,opacity){
  const y=height(x,z),e=.28;
  normal.set(height(x-e,z)-height(x+e,z),2*e,height(x,z-e)-height(x,z+e)).normalize();
  q.setFromUnitVectors(up,normal);yawQ.setFromAxisAngle(up,yaw);
  m.quaternion.copy(q).multiply(yawQ);m.position.set(x,y+.035,z);
  m.scale.set(sx,1,sz);m.material.opacity=opacity;
 }
 return {update(){
  wheelParts.forEach((w,i)=>{
   const p=rvRoot.localToWorld(w.w.position.clone());
   const gap=Math.max(0,p.y-height(p.x,p.z)-(w.radius??.54)*RV_SCALE);
   wheels[i].visible=gap<.7;place(wheels[i],p.x,p.z,rvState.yaw,.65*RV_SCALE,1.02*RV_SCALE,.82*(1-clamp(gap/.7)));
  });
  people.forEach((p,i)=>{
   const m=feet[i];m.visible=p.mode==='foot';if(!m.visible)return;
   const w=worldPos(p);place(m,w.x,w.z,p.yaw,.75,.68,.62);
  });
 }};
}

function createPostPipeline(){
 if(!renderer.extensions.has('EXT_color_buffer_float'))return null;
 const composer=new EffectComposer(renderer),renderPass=new RenderPass(scene,camera);
 const blur=new ShaderPass({
  uniforms:{tDiffuse:{value:null},uVelocity:{value:new THREE.Vector2()},uRadial:{value:0}},
  vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:[
   'uniform sampler2D tDiffuse;uniform vec2 uVelocity;uniform float uRadial;varying vec2 vUv;',
   'void main(){vec2 delta=(vUv-.5)*uRadial+uVelocity;vec4 sum=vec4(0.);float w=0.;',
   'for(int i=0;i<9;i++){float t=float(i)/8.;float k=1.-abs(t-.5)*.9;',
   'sum+=texture2D(tDiffuse,clamp(vUv+delta*(t-.5),.001,.999))*k;w+=k;}',
   'gl_FragColor=sum/w;}'
  ].join('\n')
 });
 const bloom=new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),.16,.30,1.25);
 let bloomScale=.55;const resizeBloom=bloom.setSize.bind(bloom);
 bloom.setSize=(w,h)=>resizeBloom(Math.max(1,Math.round(w*bloomScale)),Math.max(1,Math.round(h*bloomScale)));
 const grade=new ShaderPass({
  uniforms:{tDiffuse:{value:null}},
  vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:[
   'uniform sampler2D tDiffuse;varying vec2 vUv;',
   'void main(){vec3 c=max(texture2D(tDiffuse,vUv).rgb,vec3(0.));',
   'float l=dot(c,vec3(.2126,.7152,.0722));float high=smoothstep(.30,1.6,l);',
   'c*=mix(vec3(.94,.98,1.055),vec3(1.055,1.015,.94),high);',
   'c=pow(c,vec3(1.025));vec2 q=vUv-.5;',
   'c*=1.-.20*smoothstep(.15,.50,dot(q,q));gl_FragColor=vec4(c,1.);}'
  ].join('\n')
 });
 const output=new OutputPass();
 composer.addPass(renderPass);composer.addPass(blur);composer.addPass(bloom);composer.addPass(grade);composer.addPass(output);
 const prevDir=V(),dir=V(),view=V();let ready=false;
 return {
  resize(){composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(innerWidth,innerHeight)},
  quality(mode){bloomScale=mode==='Ultra'?1:.55;this.resize()},
  render(dt){
   camera.updateMatrixWorld();camera.getWorldDirection(dir);
   const driving=people[active].mode==='drive';
   const speed=driving?clamp(Math.abs(rvState.speed)/27):clamp(people[active].walk/5)*.35;
   if(!ready){prevDir.copy(dir);ready=true}
   view.copy(prevDir).transformDirection(camera.matrixWorldInverse);
   const turn=1/Math.max(dt,1/120);
   const strength=visualSettings.motionBlur;
   blur.uniforms.uVelocity.value.set(clamp(-view.x*turn*.0015,-.012,.012)*strength,
    clamp(view.y*turn*.0015,-.012,.012)*strength);
   blur.uniforms.uRadial.value=speed*.018*(driving?Math.sign(rvState.speed):1)*strength;
   blur.enabled=strength>0&&(speed>.015||Math.abs(view.x)+Math.abs(view.y)>.0001);
   bloom.enabled=['Ultra','Max'].includes(qualityMode);grade.enabled=['Ultra','Max'].includes(qualityMode);prevDir.copy(dir);
   composer.render(dt);
  },
  dispose(){for(const p of [blur,bloom,grade,output])p.dispose?.();composer.dispose()}
 };
}

function initCinematic(){
 const result={frame:0,sky:null,water:null,shafts:null,particles:null,contacts:null,post:null};
 sky.visible=true;scene.background=null;
 const hdr=renderer.extensions.has('EXT_color_buffer_float');
 
 result.shafts=createShafts();result.particles=createSpritePool();result.contacts=createContacts();
 return result;
}
function updateCinematic(dt,t){
 cine.frame++;
 const pos=worldPos(people[active]),dir=skyUniforms.uSun.value,night=nightAmount(),ultra=['Ultra','Max'].includes(qualityMode);
 camera.updateMatrixWorld();foliageSunView.value.copy(dir).transformDirection(camera.matrixWorldInverse);
 foliageDay.value=shaftDay.value=1-night;shaftSun.value.copy(dir);
 if(cine.sky)try{cine.sky.update(simTime,dir,night,ultra)}catch(e){console.warn('HDR sky update stopped',e);cine.sky.dispose();cine.sky=null;sky.visible=true;scene.background=null;try{reflectionEnvironment()}catch{}}
 cine.water?.update(camera.position,t,night);
 if(!smartRender()){cine.shafts.update(pos,dir,night,ultra);cine.particles.update(dt,t,pos,ultra)}
 cine.contacts.update();
 scene.environmentIntensity=.48*visualSettings.reflections/.65;
 if(!smartRender()&&!ultra&&cine.frame%(qualityMode==='Low'?20:qualityMode==='Medium'?12:6)===0)renderer.shadowMap.needsUpdate=true;
}
const renderSceneSave=V();
function renderCinematic(dt){
 // Render the world and camera in the same coordinate system. Moving the
 // scene root during rendering also moves camera children and leaves cached
 // world matrices inconsistent with view-dependent effects.
 worldRenderOrigin.value.set(0,0,0);
 updateYoutubeScreen();
 camera.updateMatrixWorld(true);
 renderer.setRenderTarget(null);
 if(!smartRender()&&(visualSettings.motionBlur>0||['Ultra','Max'].includes(qualityMode))){
  if(!cine.post&&!cine.postFailed){
   try{cine.post=createPostPipeline()}catch(e){console.warn('Post processing unavailable',e);cine.postFailed=true}
  }
  if(cine.post){cine.post.render(dt);return}
 }
 renderer.render(scene,camera);
}

// Local, tileable forest litter. Height and colour share the same stamped details.
function createLitterSurface(){
 const n=512,col=document.createElement('canvas'),hei=document.createElement('canvas');
 col.width=col.height=hei.width=hei.height=n;
 const c=col.getContext('2d'),h=hei.getContext('2d'),ci=c.createImageData(n,n),hi=h.createImageData(n,n);
 const cell={};
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const u=x/n,v=y/n,i=(y*n+x)*4;
  const broad=tileFbm(u,v,5,187,3),grain=tileNoise(u,v,128,128,392);
  tileWorley(u,v,68,68,782,cell);
  const pebble=1-smooth(.13,.39,cell.f1);
  const grit=hash(x,y,933),tone=clamp(185+broad*46+grain*20+grit*12+pebble*10,0,255);
  ci.data.set([tone,Math.min(255,tone+2),Math.max(0,tone-5),255],i);
  const z=clamp(75+broad*54+grain*32+grit*18+pebble*58,0,255);
  hi.data.set([z,z,z,255],i);
 }
 c.putImageData(ci,0,0);h.putImageData(hi,0,0);
 const r=rng(4551);
 function wrapped(x,y,pad,fn){
  const xs=[x],ys=[y];
  if(x<pad)xs.push(x+n);if(x>n-pad)xs.push(x-n);
  if(y<pad)ys.push(y+n);if(y>n-pad)ys.push(y-n);
  for(const xx of xs)for(const yy of ys)fn(xx,yy);
 }
 const stoneColors=['#c4bbaa','#a5a297','#d5cbb5','#969588','#b0a799'];
 for(let j=0;j<2600;j++){
  const x=r()*n,y=r()*n,rx=.6+r()**2*4.3,ry=rx*(.35+r()*.5),a=r()*TAU;
  const color=stoneColors[Math.floor(r()*stoneColors.length)],z=145+Math.floor(r()*60);
  wrapped(x,y,7,(xx,yy)=>{
   c.fillStyle='#8c887b';c.beginPath();c.ellipse(xx+.5,yy+.8,rx+.5,ry+.4,a,0,TAU);c.fill();
   c.fillStyle=color;c.beginPath();c.ellipse(xx,yy,rx,ry,a,0,TAU);c.fill();
   h.fillStyle='rgb('+z+','+z+','+z+')';h.beginPath();h.ellipse(xx,yy,rx,ry,a,0,TAU);h.fill();
  });
 }
 for(let j=0;j<1750;j++){
  const x=r()*n,y=r()*n,a=r()*TAU,len=3+r()*12,dx=Math.cos(a)*len,dy=Math.sin(a)*len;
  const color=['#b0a283','#b9ad8e','#a89d7e','#c4b48f'][Math.floor(r()*4)];
  wrapped(x,y,18,(xx,yy)=>{
   for(const [ctx,stroke,width] of [[c,'#a49e8a',1.15],[c,color,.85],[h,'#aaaaaa',1.1]]){
    ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(xx,yy);
    ctx.quadraticCurveTo(xx+dx*.5-dy*.09,yy+dy*.5+dx*.09,xx+dx,yy+dy);ctx.stroke();
   }
  });
 }
 const hd=h.getImageData(0,0,n,n).data,heights=new Float32Array(n*n),rough=new Uint8Array(n*n);
 for(let i=0;i<n*n;i++){heights[i]=hd[i*4]/255;rough[i]=Math.round(220+heights[i]*26)}
 const maps=makeDerivedMaps(heights,rough,null,n,4.2);
 const map=new THREE.CanvasTexture(col);map.colorSpace=THREE.SRGBColorSpace;
 function configure(t){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());t.needsUpdate=true;return t}
 function data(a){const t=new THREE.DataTexture(a,n,n,THREE.RGBAFormat);t.colorSpace=THREE.NoColorSpace;t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;return configure(t)}
 return {map:configure(map),normal:data(maps.normal),rough:data(maps.roughData),ao:data(maps.ao)};
}
const litterSurface=createLitterSurface();
bark.color.set(0xbcbeb3);
terrainMat.map=litterSurface.map;terrainMat.normalMap=litterSurface.normal;
terrainMat.normalScale.set(.38,.38);terrainMat.roughnessMap=litterSurface.rough;terrainMat.aoMap=litterSurface.ao;terrainMat.aoMapIntensity=.82;
terrainMat.bumpMap=null;terrainMat.needsUpdate=true;
// Road verges share the same linear data maps, but at a softer relief scale.
shoulderMat.normalMap=litterSurface.normal;shoulderMat.roughnessMap=litterSurface.rough;
shoulderMat.aoMap=litterSurface.ao;shoulderMat.aoMapIntensity=.62;
shoulderMat.normalScale.set(.24,.24);shoulderMat.needsUpdate=true;
// Damp wheel paths retain a stronger, narrower specular response.
{
 const previous=roadMat.onBeforeCompile,key=roadMat.customProgramCacheKey();
 roadMat.onBeforeCompile=(shader,renderer)=>{
  previous.call(roadMat,shader,renderer);
  shader.fragmentShader=shader.fragmentShader
  .replace('#include <color_fragment>','#include <color_fragment>\n'+
   'float rutDist=min(abs(vMapUv.x-.28),abs(vMapUv.x-.72));\n'+
   'float roadWet=(1.-smoothstep(.035,.12,rutDist))*(.66+.20*sin(vMapUv.y*4.7)+.14*sin(vMapUv.y*11.3));\n'+
   'diffuseColor.rgb*=mix(vec3(1.),vec3(.55,.53,.49),roadWet*.70);')
  .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.30,roadWet*.85);');
 };
 roadMat.customProgramCacheKey=()=>key+'|damp-ruts';roadMat.needsUpdate=true;
}
// Low, narrow blades give the ground a continuous scale near the camera.
const naturalGrassGeo=(()=>{
 const p=[],col=[],r=rng(541),c=new THREE.Color();
 function tri(a,b,d,color){for(const v of [a,b,d])p.push(v.x,v.y,v.z);c.set(color);for(let i=0;i<3;i++)col.push(c.r,c.g,c.b)}
 for(let i=0;i<14;i++){
  const a=r()*TAU,dir=V(Math.cos(a),0,Math.sin(a)),side=V(-dir.z,0,dir.x);
  const base=dir.clone().multiplyScalar(r()*.075);base.y=-.02;
  const height=.07+r()*.23,tip=base.clone().addScaledVector(dir,.035+r()*.11);tip.y=height;
  const mid=base.clone().lerp(tip,.57);mid.y+=height*.12;
  const w=.003+r()*.004;
  const l=base.clone().addScaledVector(side,-w),rr=base.clone().addScaledVector(side,w);
  const ml=mid.clone().addScaledVector(side,-w*.55),mr=mid.clone().addScaledVector(side,w*.55);
  tri(l,rr,ml,0x687746);tri(ml,rr,mr,0x768653);tri(ml,mr,tip,i%3?0x89925e:0x9a9568);
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
 g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.computeVertexNormals();return g;
})();
const naturalGrassMat=withWind(std(0xffffff,{vertexColors:true,side:THREE.DoubleSide,roughness:1}),.035);
// The campsite is a worn gravel clearing, with a soft and irregular edge.
{
 const previous=terrainMat.onBeforeCompile,key=terrainMat.customProgramCacheKey();
 terrainMat.onBeforeCompile=(shader,renderer)=>{
  previous.call(terrainMat,shader,renderer);
  shader.uniforms.uLitter={value:litterSurface.map};
  shader.uniforms.uGravelNormal={value:roadMat.normalMap};
  shader.fragmentShader='uniform sampler2D uLitter,uGravelNormal;\n'+shader.fragmentShader
   .replace('#include <color_fragment>',[
    '#include <color_fragment>',
    'float campD=length((vBiomeWorld.xz-vec2(9.,3.))*vec2(.80,1.));',
    'float campMask=1.-smoothstep(8.,19.,campD+biomeNoise(vBiomeWorld.xz*.19)*3.5);',
    'vec3 gravelTex=texture2D(uLitter,vBiomeWorld.xz*.23).rgb;',
    'vec3 gravelCol=vec3(.31,.235,.145)*gravelTex*1.55;',
    'diffuseColor.rgb=mix(diffuseColor.rgb,gravelCol,campMask*.94);'
   ].join('\n'))
   .replace('#include <normal_fragment_maps>',[
    '#include <normal_fragment_maps>',
    'vec3 gravelN=texture2D(uGravelNormal,vBiomeWorld.xz*.23).xyz*2.-1.;',
    'normal=normalize(normal+mat3(viewMatrix)*vec3(gravelN.x,0.,gravelN.y)*campMask*.46);'
   ].join('\n'))
   .replace('#include <roughnessmap_fragment>',
    '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.86,campMask);');
 };
 terrainMat.customProgramCacheKey=()=>key+'|camp-gravel';terrainMat.needsUpdate=true;
}
// Dust collects around the truck's lower panels in vehicle space.
const truckWorldInverse={value:new THREE.Matrix4()};
for(const mat of [paintMat,trimMat]){
 const previous=mat.onBeforeCompile,key=mat.customProgramCacheKey();
 mat.onBeforeCompile=(shader,renderer)=>{
  previous.call(mat,shader,renderer);shader.uniforms.uTruckInverse=truckWorldInverse;shader.uniforms.uWorldRenderOrigin=worldRenderOrigin;
  shader.vertexShader='uniform mat4 uTruckInverse;uniform vec3 uWorldRenderOrigin;varying vec3 vTruck;\n'+shader.vertexShader.replace(
   '#include <begin_vertex>','#include <begin_vertex>\nvTruck=(uTruckInverse*vec4((modelMatrix*vec4(position,1.)).xyz+uWorldRenderOrigin,1.)).xyz;');
  shader.fragmentShader=`
   varying vec3 vTruck;
   float truckHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yxz+33.33);return fract((q.x+q.y)*q.z);}
   float truckNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(truckHash(i),truckHash(i+vec2(1,0)),f.x),
      mix(truckHash(i+vec2(0,1)),truckHash(i+1.),f.x),f.y);}
  `+shader.fragmentShader.replace('#include <color_fragment>',`
   #include <color_fragment>
   float dustBand=1.-smoothstep(.78,1.85,vTruck.y);
   float dustGrain=truckNoise(vTruck.xz*19.+vTruck.y*8.);
   float dirtPatch=truckNoise(vTruck.xz*2.7+vTruck.y*.6);
   float dust=dustBand*(.12+.23*dirtPatch+.09*dustGrain);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.19,.14,.085),dust);
   diffuseColor.rgb*=.96+.065*truckNoise(vTruck.xz*1.8+vTruck.y*.7);
  `);
 };
 mat.customProgramCacheKey=()=>key+'|truck-dust';mat.needsUpdate=true;
}

addFoliageTranslucency(naturalGrassMat);
// Match the two fixed road families in world-core.js on distant terrain.
{
 const previous=terrainMat.onBeforeCompile,key=terrainMat.customProgramCacheKey();
 terrainMat.onBeforeCompile=(shader,renderer)=>{
  previous.call(terrainMat,shader,renderer);
  shader.uniforms.uRockColor={value:graniteMat.map};
  shader.uniforms.uRockNormal={value:graniteMat.normalMap};
  shader.fragmentShader=`
   uniform sampler2D uRockColor,uRockNormal;
   float roadWrap(float x){return x-floor(x/2600.+.5)*2600.;}
   float longitudinal(float z){return 220.*(1.-cos(z/700.))+90.*(1.-cos(z/330.))+35.*(1.-cos(z/155.));}
   float crossRoad(float x){return 850.+180.*(1.-cos(x/650.))+60.*sin(x/400.);}
   float roadMask(vec2 p){
    float a=220./700.*sin(p.y/700.)+90./330.*sin(p.y/330.)+35./155.*sin(p.y/155.);
    float b=180./650.*sin(p.x/650.)+60./400.*cos(p.x/400.);
    float d=min(abs(roadWrap(p.x-longitudinal(p.y)))/sqrt(1.+a*a),
                abs(roadWrap(p.y-crossRoad(p.x)))/sqrt(1.+b*b));
    return 1.-smoothstep(3.15,4.7,d);
   }
  `+shader.fragmentShader.replace('#include <color_fragment>',`
   #include <color_fragment>
   float roadBlend=roadMask(vBiomeWorld.xz);
   vec3 trackTone=vec3(.23,.18,.12)*(.82+biomeNoise(vBiomeWorld.xz*.34)*.28);
   diffuseColor.rgb=mix(diffuseColor.rgb,trackTone,roadBlend);
  `).replace('#include <alphamap_fragment>',`
   float alpineRockMask=max(smoothstep(.17,.52,1.-vBiomeUp),smoothstep(220.,385.,vBiomeWorld.y)*.82)*(1.-roadBlend);
   if(alpineRockMask>.015){
    vec3 wn=abs(normalize(cross(dFdx(vBiomeWorld),dFdy(vBiomeWorld))));
    wn=pow(wn,vec3(4.));wn/=max(.0001,wn.x+wn.y+wn.z);
    vec3 rockTex=texture2D(uRockColor,vBiomeWorld.zy*.22).rgb*wn.x
      +texture2D(uRockColor,vBiomeWorld.xz*.22).rgb*wn.y
      +texture2D(uRockColor,vBiomeWorld.xy*.22).rgb*wn.z;
    float warp=biomeNoise(vBiomeWorld.xz*.021)*5.;
    float strata=sin(vBiomeWorld.y*.29+vBiomeWorld.x*.019+vBiomeWorld.z*.014+warp);
    float joint=pow(1.-abs(2.*biomeNoise(vec2(vBiomeWorld.x*.047+vBiomeWorld.z*.032,vBiomeWorld.y*.071))-1.),9.);
    float broad=biomeNoise(vBiomeWorld.xz*.013+vBiomeWorld.y*.009);
    vec3 stone=vec3(.23,.225,.205)*rockTex*2.65*(.76+broad*.43+strata*.095-joint*.25);
    float snow=smoothstep(420.,545.,vBiomeWorld.y)*smoothstep(.48,.86,vBiomeUp);
    stone=mix(stone,vec3(.69,.74,.74)*(.89+broad*.14),snow);
    diffuseColor.rgb=mix(diffuseColor.rgb,stone,alpineRockMask*.94);
   }
   #include <alphamap_fragment>
  `).replace('#include <normal_fragment_maps>',`
   #include <normal_fragment_maps>
   if(alpineRockMask>.015){
    vec3 wn=abs(normalize(cross(dFdx(vBiomeWorld),dFdy(vBiomeWorld))));
    wn=pow(wn,vec3(4.));wn/=max(.0001,wn.x+wn.y+wn.z);
    vec3 nx=texture2D(uRockNormal,vBiomeWorld.zy*.22).xyz*2.-1.;
    vec3 ny=texture2D(uRockNormal,vBiomeWorld.xz*.22).xyz*2.-1.;
    vec3 nz=texture2D(uRockNormal,vBiomeWorld.xy*.22).xyz*2.-1.;
    vec3 relief=vec3(0.,nx.y,nx.x)*wn.x+vec3(ny.x,0.,ny.y)*wn.y+vec3(nz.x,nz.y,0.)*wn.z;
    normal=normalize(normal+mat3(viewMatrix)*relief*alpineRockMask*.60);
   }
  `).replace('#include <roughnessmap_fragment>',`
   #include <roughnessmap_fragment>
   roughnessFactor=mix(roughnessFactor,.69,roadBlend);
  `);
 };
 terrainMat.customProgramCacheKey=()=>key+'|fixed-road-network';terrainMat.needsUpdate=true;
}
// Fade detailed ribbons into the matching terrain trace at the edge of the near field.
{
 const previous=roadMat.onBeforeCompile,key=roadMat.customProgramCacheKey();
 roadMat.onBeforeCompile=(shader,renderer)=>{
  previous.call(roadMat,shader,renderer);
  shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`
   diffuseColor.a*=1.-smoothstep(235.,340.,length(cameraPosition-vMistWorld));
   #include <alphatest_fragment>
  `);
 };
 roadMat.customProgramCacheKey=()=>key+'|road-distance-fade';roadMat.needsUpdate=true;
}

// Integrated season, weather, atmosphere, and vehicle-light response.
// This is deliberately a small state layer over the existing renderer rather
// than a second weather engine: the current geometry, PBR materials, sky,
// streamed world, and gameplay loop remain the source of truth.
const seasonProfiles=[
 {name:'Spring',temp:15,dayLength:1.04,sun:0xffe4bc,hemi:0xb9d5c0,ground:0x708c5a,sky:0x9db9b0,leaf:V(.78,1.02,.72),rainBias:.24,snowBias:0,fogBias:.08,wind:.25,flowers:1,autumn:0,frost:0,snow:0},
 {name:'Summer',temp:27,dayLength:1.12,sun:0xffe6ad,hemi:0xc7d6b4,ground:0xa1875d,sky:0x80a9bd,leaf:V(.88,1.02,.72),rainBias:.08,snowBias:0,fogBias:.02,wind:.16,flowers:.35,autumn:0,frost:0,snow:0},
 {name:'Monsoon',temp:22,dayLength:.98,sun:0xc6d1d2,hemi:0x81979a,ground:0x516c55,sky:0x536e78,leaf:V(.60,.84,.58),rainBias:.82,snowBias:0,fogBias:.24,wind:.52,flowers:.15,autumn:0,frost:0,snow:0},
 {name:'Autumn',temp:11,dayLength:.92,sun:0xffc783,hemi:0xb5a27d,ground:0x866445,sky:0xa98776,leaf:V(1.16,.66,.28),rainBias:.20,snowBias:.03,fogBias:.10,wind:.48,flowers:0,autumn:1,frost:.06,snow:0},
 {name:'Winter',temp:2,dayLength:.80,sun:0xc9d9e8,hemi:0x8aa3b8,ground:0x718078,sky:0x758b9c,leaf:V(.65,.75,.72),rainBias:.16,snowBias:.22,fogBias:.12,wind:.31,flowers:0,autumn:0,frost:.72,snow:.24},
 {name:'Fog Season',temp:7,dayLength:.88,sun:0xb7c7ca,hemi:0x7f9598,ground:0x66756c,sky:0x829297,leaf:V(.72,.83,.74),rainBias:.26,snowBias:.04,fogBias:.74,wind:.12,flowers:0,autumn:.12,frost:.42,snow:0},
 {name:'Snow Season',temp:-7,dayLength:.74,sun:0xb6cbe0,hemi:0x7893af,ground:0x87959b,sky:0x6e88a0,leaf:V(.62,.72,.76),rainBias:.04,snowBias:.92,fogBias:.22,wind:.44,flowers:0,autumn:0,frost:1,snow:.94}
];
const weatherProfiles={
 clear:{name:'Clear',rain:0,snow:0,fog:0,cloud:.12,wind:.12,wet:0,visibility:900,thunder:0},
 cloudy:{name:'Cloudy',rain:0,snow:0,fog:.08,cloud:.72,wind:.24,wet:.06,visibility:540,thunder:0},
 'light rain':{name:'Light Rain',rain:.32,snow:0,fog:.12,cloud:.84,wind:.34,wet:.45,visibility:420,thunder:0},
 'heavy rain':{name:'Heavy Rain',rain:.88,snow:0,fog:.24,cloud:1,wind:.66,wet:.9,visibility:260,thunder:.10},
 thunderstorm:{name:'Thunderstorm',rain:.82,snow:0,fog:.20,cloud:1,wind:.88,wet:.92,visibility:230,thunder:.85},
 'light fog':{name:'Light Fog',rain:0,snow:0,fog:.48,cloud:.30,wind:.10,wet:.18,visibility:240,thunder:0},
 'dense fog':{name:'Dense Fog',rain:0,snow:0,fog:1,cloud:.24,wind:.08,wet:.42,visibility:82,thunder:0},
 snowfall:{name:'Snowfall',rain:0,snow:.86,fog:.18,cloud:.82,wind:.48,wet:.30,visibility:250,thunder:0},
 windy:{name:'Windy',rain:0,snow:0,fog:.03,cloud:.32,wind:.95,wet:0,visibility:760,thunder:0}
};
const weatherUniforms={wet:{value:0},snow:{value:0},frost:{value:0},leaf:{value:V(1,1,1)},leafAmount:{value:0}};
const environmentState={season:'Summer',seasonIndex:1,weather:'Clear',temperature:27,fog:0,visibility:900,rain:0,snow:0,wind:0,wetness:0,lightning:0,headlights:'OFF',highBeam:false,headlightPower:0,dayLength:1};
let seasonOverride=null,weatherOverride=null,seasonForce=0,weatherForce=0,nextWeatherAt=0,nextLightningAt=0,seasonDayLength=1;
const environmentSeed={value:0};

function blendEnvironmentProfile(a,b,t){
 const out={};
 out.name=t<.5?a.name:b.name;
 for(const k of ['temp','dayLength','rainBias','snowBias','fogBias','wind','flowers','autumn','frost','snow'])out[k]=mix(a[k],b[k],t);
 out.sun=new THREE.Color(a.sun).lerp(new THREE.Color(b.sun),t).getHex();
 out.hemi=new THREE.Color(a.hemi).lerp(new THREE.Color(b.hemi),t).getHex();
 out.ground=new THREE.Color(a.ground).lerp(new THREE.Color(b.ground),t).getHex();
 out.sky=new THREE.Color(a.sky).lerp(new THREE.Color(b.sky),t).getHex();
 out.leaf=a.leaf.clone().lerp(b.leaf,t);return out;
}
function autoSeason(elapsed){
 const phase=(elapsed/10800+1.15)%seasonProfiles.length,index=Math.floor(phase),blend=smooth(0.08,.92,phase-index);
 return {index,blend,profile:blendEnvironmentProfile(seasonProfiles[index],seasonProfiles[(index+1)%seasonProfiles.length],blend)};
}
function weatherWeights(profile){
 const s=profile.name.toLowerCase(),w={clear:.42,cloudy:.24,'light rain':.10,'heavy rain':.03,thunderstorm:.02,'light fog':.04,'dense fog':.015,snowfall:.02,windy:.08};
 if(s==='spring'){w['light rain']+=.22;w.clear-=.10}
 if(s==='summer'){w.clear+=.20;w.thunderstorm+=.06;w.windy+=.04}
 if(s==='monsoon'){w['heavy rain']+=.28;w.thunderstorm+=.22;w.clear-=.22;w.cloudy+=.12}
 if(s==='autumn'){w.windy+=.20;w['light fog']+=.10;w.clear-=.10}
 if(s==='winter'){w['light fog']+=.16;w.snowfall+=.18;w.clear-=.13}
 if(s==='fog season'){w['light fog']+=.28;w['dense fog']+=.22;w.clear-=.30}
 if(s==='snow season'){w.snowfall+=.58;w.clear-=.28;w.cloudy+=.15}
 return w;
}
function chooseWeather(profile){
 const weights=weatherWeights(profile),keys=Object.keys(weights),total=keys.reduce((a,k)=>a+Math.max(0,weights[k]),0);
 let pick=(Math.sin(environmentSeed.value*12.71+profile.temp*2.3)*.5+.5)*total;
 for(const k of keys){pick-=Math.max(0,weights[k]);if(pick<=0)return k}return 'clear';
}
function addWeatherPBR(mat,options={}){
 if(!mat||mat.userData.weatherResponse)return;
 const previous=mat.onBeforeCompile,previousKey=mat.customProgramCacheKey?.()||'';
 const wetScale=Number(options.wet??1),snowScale=Number(options.snow??1),leaf=!!options.leaf;
 mat.onBeforeCompile=(shader,renderer)=>{
  previous.call(mat,shader,renderer);
  shader.uniforms.uWeatherWet=weatherUniforms.wet;shader.uniforms.uWeatherSnow=weatherUniforms.snow;shader.uniforms.uWeatherFrost=weatherUniforms.frost;
  shader.uniforms.uSeasonLeaf=weatherUniforms.leaf;shader.uniforms.uSeasonLeafAmount=weatherUniforms.leafAmount;
  shader.fragmentShader='uniform float uWeatherWet,uWeatherSnow,uWeatherFrost,uSeasonLeafAmount;uniform vec3 uSeasonLeaf;\n'+shader.fragmentShader
   .replace('#include <color_fragment>',`#include <color_fragment>
    float weatherWet=clamp(uWeatherWet*${wetScale.toFixed(3)},0.,1.);
    float weatherSnow=clamp(uWeatherSnow*${snowScale.toFixed(3)},0.,1.);
    float weatherFrost=clamp(uWeatherFrost*${Math.min(1,snowScale+.1).toFixed(3)},0.,1.);
    diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.70,.78,.84),weatherWet*.56);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.91,.95),weatherSnow*.72);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.69,.78,.82),weatherFrost*.22);
    ${leaf?'diffuseColor.rgb*=mix(vec3(1.),uSeasonLeaf,uSeasonLeafAmount);':''}`)
   .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
    roughnessFactor=mix(roughnessFactor,.23,weatherWet*.68);
    roughnessFactor=mix(roughnessFactor,.86,weatherSnow*.64);
    roughnessFactor=mix(roughnessFactor,.72,weatherFrost*.25);`);
 };
 mat.customProgramCacheKey=()=>previousKey+'|season-weather-response-v1';mat.userData.weatherResponse=true;mat.needsUpdate=true;
}

const weatherMaterials=[
 [terrainMat,{wet:.95,snow:1}], [roadMat,{wet:1,snow:1}], [shoulderMat,{wet:.9,snow:1}], [bark,{wet:.45,snow:.7,leaf:true}],
 [graniteMat,{wet:.8,snow:1}], [pebbleMat,{wet:.8,snow:1}], [paintMat,{wet:.8,snow:.8}],
 [trimMat,{wet:.7,snow:.8}], [rubber,{wet:.8,snow:.6}], [woodMat,{wet:.65,snow:.7}], [fabricMat,{wet:.35,snow:.55}],
 [bedMat,{wet:.35,snow:.55}], [shopMetal,{wet:.8,snow:.8}], [shopTimber,{wet:.65,snow:.7}], [campEndMat,{wet:.6,snow:.7}], [campCloth,{wet:.35,snow:.55}],
 [needles,{wet:.25,snow:.65,leaf:true}], [sprayMat,{wet:.2,snow:.7,leaf:true}], [farPineMat,{wet:.2,snow:.7,leaf:true}],
 [grassMat,{wet:.35,snow:.8,leaf:true}], [meadowMat,{wet:.35,snow:.8,leaf:true}], [fernMat,{wet:.3,snow:.8,leaf:true}], [shrubMat,{wet:.3,snow:.75,leaf:true}], [naturalGrassMat,{wet:.3,snow:.8,leaf:true}]
];
weatherMaterials.forEach(([m,o])=>addWeatherPBR(m,o));

const weatherRoot=new THREE.Group();scene.add(weatherRoot);
const snowCount=760,snowPositions=new Float32Array(snowCount*3),snowBase=[];
for(let i=0;i<snowCount;i++)snowBase.push({x:(hash(i,41)-.5)*38,z:(hash(i,42)-.5)*38,y:hash(i,43)*22+2,phase:hash(i,44)*TAU,size:.035+hash(i,45)*.09});
const snowGeo=new THREE.BufferGeometry();snowGeo.setAttribute('position',new THREE.BufferAttribute(snowPositions,3));
const snowMat=new THREE.PointsMaterial({color:0xe8f3ff,size:.075,transparent:true,opacity:0,depthWrite:false,sizeAttenuation:true});
const snowPoints=new THREE.Points(snowGeo,snowMat);snowPoints.frustumCulled=false;weatherRoot.add(snowPoints);
const leafCount=260,leafPositions=new Float32Array(leafCount*3),leafBase=[];
for(let i=0;i<leafCount;i++)leafBase.push({x:(hash(i,51)-.5)*34,z:(hash(i,52)-.5)*34,y:hash(i,53)*12+2,phase:hash(i,54)*TAU,fall:.25+hash(i,55)*.22});
const leafGeo=new THREE.BufferGeometry();leafGeo.setAttribute('position',new THREE.BufferAttribute(leafPositions,3));
const leafMat=new THREE.PointsMaterial({color:0xd99137,size:.13,transparent:true,opacity:0,depthWrite:false,sizeAttenuation:true});
const leafPoints=new THREE.Points(leafGeo,leafMat);leafPoints.frustumCulled=false;weatherRoot.add(leafPoints);
const flowerCount=180,flowerPositions=new Float32Array(flowerCount*3),flowerColors=new Float32Array(flowerCount*3),flowerBase=[];
for(let i=0;i<flowerCount;i++){flowerBase.push({x:(hash(i,61)-.5)*35,z:(hash(i,62)-.5)*35});let c=new THREE.Color([0xffd36d,0xf2a4bd,0xc6e9ec][i%3]);flowerColors.set([c.r,c.g,c.b],i*3)}
const flowerGeo=new THREE.BufferGeometry();flowerGeo.setAttribute('position',new THREE.BufferAttribute(flowerPositions,3));flowerGeo.setAttribute('color',new THREE.BufferAttribute(flowerColors,3));
const flowerMat=new THREE.PointsMaterial({size:.095,vertexColors:true,transparent:true,opacity:0,depthWrite:false,sizeAttenuation:true});
const flowerPoints=new THREE.Points(flowerGeo,flowerMat);flowerPoints.frustumCulled=false;weatherRoot.add(flowerPoints);
const puddleGeo=new THREE.CircleGeometry(1,24);puddleGeo.rotateX(-Math.PI/2);const puddles=[];
for(let i=0;i<7;i++){const material=waterMat.clone();material.transparent=true;material.depthWrite=false;const mesh=new THREE.Mesh(puddleGeo,material);mesh.visible=false;weatherRoot.add(mesh);puddles.push({mesh,x:(hash(i,71)-.5)*22,z:(hash(i,72)-.5)*22,size:.35+hash(i,73)*1.4})}
let weatherAnchorX=Infinity,weatherAnchorZ=Infinity;
function refreshWeatherAnchors(pos){
 if(Math.hypot(pos.x-weatherAnchorX,pos.z-weatherAnchorZ)<9)return;weatherAnchorX=pos.x;weatherAnchorZ=pos.z;
 for(let i=0;i<flowerCount;i++){let x=pos.x+flowerBase[i].x,z=pos.z+flowerBase[i].z;flowerPositions[i*3]=x;flowerPositions[i*3+1]=height(x,z)+.07;flowerPositions[i*3+2]=z}
 flowerGeo.attributes.position.needsUpdate=true;
}
function updateWeatherParticles(pos,dt,t,profile,weather){
 refreshWeatherAnchors(pos);
 const snowAmount=clamp(weather.snow+profile.snowBias*.72+profile.snow,0,1),leafAmount=clamp(profile.autumn*.9,0,1),flowerAmount=clamp(profile.flowers,0,1);
 snowMat.opacity=.76*snowAmount;snowPoints.visible=snowAmount>.025;
 for(let i=0;i<snowCount;i++){let b=snowBase[i],fall=(t*(1.3+weather.wind*.7)+b.phase)%24;snowPositions[i*3]=pos.x+b.x+Math.sin(t*.4+b.phase)*weather.wind*1.5;snowPositions[i*3+1]=pos.y+24+((b.y-fall+24)%24);snowPositions[i*3+2]=pos.z+b.z+Math.cos(t*.35+b.phase)*weather.wind*1.2}
 snowGeo.attributes.position.needsUpdate=true;
 leafMat.opacity=.72*leafAmount;leafPoints.visible=leafAmount>.025;
 for(let i=0;i<leafCount;i++){let b=leafBase[i],fall=(t*b.fall+b.phase)%14;leafPositions[i*3]=pos.x+b.x+Math.sin(t*.9+b.phase)*weather.wind*3;leafPositions[i*3+1]=pos.y+15+((b.y-fall+14)%14);leafPositions[i*3+2]=pos.z+b.z+Math.cos(t*.8+b.phase)*weather.wind*2}
 leafGeo.attributes.position.needsUpdate=true;
 flowerMat.opacity=.88*flowerAmount;flowerPoints.visible=flowerAmount>.025;
 for(const p of puddles){p.mesh.visible=environmentState.wetness>.32; p.mesh.position.set(pos.x+p.x,height(pos.x+p.x,pos.z+p.z)+.012,pos.z+p.z);p.mesh.scale.set(p.size*(.7+environmentState.wetness),1,p.size*(.55+environmentState.wetness*.45));p.mesh.material.uniforms.uTime.value=t;p.mesh.material.uniforms.uNight.value=nightAmount()}
}

function updateEnvironment(dt,t){
 const auto=autoSeason(t),current=auto.profile;
 if(seasonOverride===null){environmentState.seasonIndex=auto.index;environmentState.season=current.name||seasonProfiles[auto.index].name;seasonForce=1}
 else{seasonForce=clamp(seasonForce+dt/8);environmentState.seasonIndex=seasonOverride;environmentState.season=seasonProfiles[seasonOverride].name}
 const desiredSeason=seasonOverride===null?current:blendEnvironmentProfile(current,seasonProfiles[seasonOverride],seasonForce);
 if(weatherOverride===null&&t>=nextWeatherAt){weatherOverride=null;environmentSeed.value=t*.017+environmentState.seasonIndex;environmentState.weatherTarget=chooseWeather(desiredSeason);nextWeatherAt=t+52+((Math.sin(t*.31)+1)*18)}
 const desiredWeather=weatherOverride||environmentState.weatherTarget||'clear';
 if(environmentState.weatherKey!==desiredWeather){environmentState.weatherKey=desiredWeather;weatherForce=0}
 weatherForce=clamp(weatherForce+dt/7);const target=weatherProfiles[desiredWeather]||weatherProfiles.clear;
 const rain=mix(environmentState.rain,target.rain,weatherForce),snow=mix(environmentState.snow,target.snow,weatherForce),fog=mix(environmentState.fog,target.fog,weatherForce);
 const cloud=mix(environmentState.cloud??0,target.cloud,weatherForce),wind=mix(environmentState.wind,target.wind,weatherForce);
 environmentState.rain=clamp(rain+desiredSeason.rainBias*.08);environmentState.snow=clamp(snow+desiredSeason.snowBias*.62+desiredSeason.snow*.42);environmentState.fog=clamp(fog+desiredSeason.fogBias*.48);environmentState.wind=clamp(wind+desiredSeason.wind*.18);environmentState.wetness=clamp(mix(environmentState.wetness,target.wet,weatherForce)+environmentState.rain*.28+environmentState.snow*.08);environmentState.temperature=Math.round(desiredSeason.temp-(environmentState.rain*.9+environmentState.snow*5)-nightAmount()*3);
 environmentState.weather=target.name;environmentState.visibility=Math.round(mix(target.visibility,Math.max(65,target.visibility*(1-environmentState.fog*.7)),environmentState.fog));environmentState.dayLength=desiredSeason.dayLength;seasonDayLength=desiredSeason.dayLength;
 weatherUniforms.wet.value=environmentState.wetness;weatherUniforms.snow.value=environmentState.snow;weatherUniforms.frost.value=clamp(desiredSeason.frost+environmentState.snow*.25);weatherUniforms.leaf.value.copy(desiredSeason.leaf);weatherUniforms.leafAmount.value=clamp(desiredSeason.autumn*.9+desiredSeason.flowers*.02);
 skyUniforms.uCloud.value=clamp(.65+cloud*.72+environmentState.fog*.18);skyUniforms.uLightning.value=environmentState.lightning;skyUniforms.uSeasonTint.value.setHex(desiredSeason.sky);
 const n=nightAmount(),cloudDim=1-environmentState.fog*.12-cloud*.12;sun.color.setHex(desiredSeason.sun);hemi.color.setHex(desiredSeason.hemi);hemi.groundColor.setHex(desiredSeason.ground);sun.intensity=mix(2.8,.14,n)*cloudDim*(.82+desiredSeason.dayLength*.18)+environmentState.lightning*4;hemi.intensity=mix(1.65,.38,n)*(1-environmentState.fog*.20)+environmentState.lightning*1.6;
 scene.fog.color.setHex(desiredSeason.sky).lerp(new THREE.Color(n>.45?0x1b2940:0xc4d0c8),n*.32);scene.fog.density=.0007+environmentState.fog*.009+environmentState.rain*.0008+environmentState.snow*.0007;hazeUniforms.color.value.copy(scene.fog.color).convertLinearToSRGB();windClock.value=t*(1+environmentState.wind*.75);
 if(environmentState.thunder>0&&t>=nextLightningAt&&Math.random()<dt*(.02+target.thunder*.12)){environmentState.lightning=1;nextLightningAt=t+2+Math.random()*7}else environmentState.lightning*=Math.exp(-dt*7);environmentState.thunder=target.thunder||0;
 raining=environmentState.rain>.045;rainLines.material.opacity=.12+environmentState.rain*.42;rainLines.material.color.setHex(environmentState.rain>.62?0xd9e7ee:0xc7d2d0);
 snowMat.color.setHex(n>.45?0xdcecff:0xf4fbff);updateWeatherParticles(worldPos(people[active]),dt,t,desiredSeason,target);
 const fogLevel=environmentState.fog,headOn=rvState.lights;environmentState.headlights=headOn?(rvState.highBeam?'HIGH BEAM':'LOW BEAM'):'OFF';environmentState.highBeam=!!rvState.highBeam;environmentState.headlightPower=headOn?(rvState.highBeam?170:85):0;environmentState.fogVisibility=Math.round(1/Math.max(scene.fog.density,.0001));
 window.__wildlandEnvironment=environmentState;
 const telemetry=document.documentElement.dataset;
 telemetry.wildlandSeason=environmentState.season;telemetry.wildlandWeather=environmentState.weather;telemetry.wildlandTemp=String(environmentState.temperature);telemetry.wildlandFog=environmentState.fog.toFixed(3);telemetry.wildlandVisibility=String(environmentState.visibility);telemetry.wildlandHeadlights=environmentState.headlights;telemetry.wildlandHeadlightPower=String(environmentState.headlightPower);
}

window.__wildlandEnvironment=environmentState;
window.__wildlandEnvironmentControl={
 setSeason(name){const k=seasonProfiles.findIndex(p=>p.name.toLowerCase()===String(name).toLowerCase());if(k<0)throw new Error('Unknown season: '+name);seasonOverride=k;seasonForce=0;return seasonProfiles[k].name},
 clearSeason(){seasonOverride=null;seasonForce=0},
 setWeather(name){const k=String(name).toLowerCase();if(!weatherProfiles[k])throw new Error('Unknown weather: '+name);weatherOverride=k;weatherForce=0;environmentState.weatherTarget=k;return weatherProfiles[k].name},
 clearWeather(){weatherOverride=null;weatherForce=0;nextWeatherAt=0},
 setTime(hour){simTime=((Number(hour)%24)+24)%24;return simTime},
 setHeadlights(on=true,high=false){requestRV({lights:!!on,highBeam:!!high});return environmentState.headlights},
 profiles:seasonProfiles.map(p=>p.name),weather:Object.keys(weatherProfiles)
};
function applyEnvironmentTest(d){
 const api=window.__wildlandEnvironmentControl;
 try{
  if(d.season)api.setSeason(d.season);if(d.weather)api.setWeather(d.weather);
  if(d.time!==undefined)api.setTime(d.time);if(d.headlights!==undefined)api.setHeadlights(d.headlights,!!d.highBeam);
 }catch(error){console.error(error)}
}
window.addEventListener('wildland-environment-test',event=>applyEnvironmentTest(event.detail||{}));
new MutationObserver(records=>{for(const record of records)if(record.attributeName==='data-wildland-test'){try{applyEnvironmentTest(JSON.parse(document.documentElement.dataset.wildlandTest||'{}'))}catch(error){console.error(error)}}}).observe(document.documentElement,{attributes:true,attributeFilter:['data-wildland-test']});
const urlEnvironmentTest=new URLSearchParams(window.__WILDLAND_QUERY__||location.search);
if(urlEnvironmentTest.has('envSeason')||urlEnvironmentTest.has('envWeather')||urlEnvironmentTest.has('envTime')||urlEnvironmentTest.has('envHeadlights'))applyEnvironmentTest({season:urlEnvironmentTest.get('envSeason'),weather:urlEnvironmentTest.get('envWeather'),time:urlEnvironmentTest.has('envTime')?Number(urlEnvironmentTest.get('envTime')):undefined,headlights:urlEnvironmentTest.has('envHeadlights')?urlEnvironmentTest.get('envHeadlights')==='true':undefined,highBeam:urlEnvironmentTest.get('envHighBeam')==='true'});

// Unified open-world camera controller.
// It owns view state and camera motion, but deliberately leaves player movement,
// RV physics, animation, and world streaming in their existing systems.
const cameraSettings={
 sensitivity:.005,
 distance:7.4,
 height:1.42,
 smoothing:.12,
 follow:0,
 fov:63,
 invertY:false,
 recenter:false,
 preference:'first'
};
const cameraRig={
 mode:'walk-first',
 previousMode:'walk-first',
 lastPlayerMode:'',
 yaw:orbitYaw,
 pitch:orbitPitch,
 distance:cameraSettings.distance,
 distanceTarget:cameraSettings.distance,
 height:cameraSettings.height,
 freeLook:false,
 lookBack:false,
 pointerId:null,
 transition:1,
 transitionFrom:V(),
 speedLag:0,
 previousSpeed:0,
 acceleration:0,
 lastTime:0,
 gamepadAt:0,
 stickX:0,
 stickY:0
};
const cameraRaycaster=new THREE.Raycaster(),cameraTmpA=V(),cameraTmpB=V(),cameraTmpC=V(),cameraUp=V(0,1,0);
const cameraModeNames={
 'walk-first':'First-person walking',
 'walk-shoulder':'Shoulder walking',
 'walk-chase':'Third-person walking',
 'drive-first':'First-person driving',
 'drive-chase':'Third-person driving',
 cinematic:'Cinematic vehicle'
};
function cameraModeIsFirst(){return cameraRig.mode==='walk-first'||cameraRig.mode==='drive-first'}
function cameraModeIsDrive(){return cameraRig.mode==='drive-first'||cameraRig.mode==='drive-chase'||cameraRig.mode==='cinematic'}
function cameraDamp(dt,seconds){return 1-Math.exp(-dt/Math.max(.025,seconds))}
function cameraSmoothstep(t){t=clamp(t,0,1);return t*t*(3-2*t)}
function cameraReadGamepad(){
 let pads=[];try{pads=navigator.getGamepads?.()||[]}catch{}
 let pad=Array.from(pads).find(p=>p&&p.connected);
 if(!pad){cameraRig.stickX=cameraRig.stickY=0;return}
 const dz=v=>Math.abs(v)<.12?0:(Math.sign(v)*(Math.abs(v)-.12)/.88);
 cameraRig.stickX=dz(pad.axes?.[2]||0);cameraRig.stickY=dz(pad.axes?.[3]||0);
}
function cameraPlayerMode(){
 const p=people[active];return p.mode==='drive'?'drive':(['inside','sit','sleep'].includes(p.mode)&&p.seat!=='camp'?'inside':'walk');
}
function cameraSetMode(mode,notify=true){
 const valid=['walk-first','walk-shoulder','walk-chase','drive-first','drive-chase','cinematic'];
 if(!valid.includes(mode))return;
 if(mode==='cinematic'&&cameraPlayerMode()!=='drive')mode='walk-chase';
 if(cameraPlayerMode()==='drive'&&!mode.startsWith('drive')&&mode!=='cinematic')mode='drive-chase';
 if(cameraPlayerMode()!=='drive'&&mode.startsWith('drive'))mode=mode==='drive-first'?'walk-first':'walk-chase';
 if(mode===cameraRig.mode)return;
 cameraRig.previousMode=cameraRig.mode;cameraRig.mode=mode;cameraRig.transition=0;cameraRig.transitionFrom.copy(camera.position);
 view=cameraModeIsFirst()?0:mode==='walk-shoulder'?1:2;
 if(notify)toast(cameraModeNames[mode]);
}
function cameraSyncContext(){
 const nowMode=cameraPlayerMode();
 if(nowMode===cameraRig.lastPlayerMode)return;
 const old=cameraRig.lastPlayerMode;cameraRig.lastPlayerMode=nowMode;
 if(nowMode==='drive'){
  cameraRig.yaw=rvState.yaw;cameraRig.pitch=.035;
  cameraSetMode(cameraModeIsFirst()||old==='inside'&&cameraRig.mode==='walk-first'?'drive-first':'drive-chase',false);
 }else if(old==='drive'){
  cameraSetMode(cameraRig.previousMode.startsWith('walk')?cameraRig.previousMode:(cameraSettings.preference==='first'?'walk-first':'walk-chase'),false);
 }else if(nowMode==='inside'&&cameraRig.mode==='walk-chase'){
  // Cabin exploration remains first-person by default; it uses the same look rig.
  cameraSetMode('walk-first',false);
 }
}
function cycleCamera(){
 cameraSyncContext();
 if(cameraPlayerMode()==='drive'){
  cameraSetMode(cameraRig.mode==='drive-first'?'drive-chase':cameraRig.mode==='drive-chase'?'cinematic':'drive-first');
 }else{
  cameraSetMode(cameraRig.mode==='walk-first'?'walk-shoulder':cameraRig.mode==='walk-shoulder'?'walk-chase':'walk-first');
 }
}
function cameraMovementYaw(p,isDrive){
 if(cameraRig.lookBack)return cameraRig.yaw+Math.PI;
 const moving=Math.abs(isDrive?rvState.speed:p.walk)>.15;
 if(cameraRig.recenter!==false&&cameraSettings.recenter&&!cameraRig.freeLook&&moving){
  const followYaw=isDrive?rvState.yaw:p.yaw;
  const followStrength=isDrive?cameraSettings.follow:cameraSettings.follow*.42;
  cameraRig.yaw+=angleDiff(followYaw,cameraRig.yaw)*clamp(followStrength*.035,0,.08);
 }
 return cameraRig.yaw;
}
function cameraObstaclePoint(target,desired,inside){
 if(inside)return desired;
 const dir=desired.clone().sub(target),length=dir.length();if(length<.05)return desired;
 dir.multiplyScalar(1/length);let safe=length;
 // Streamed chunks already maintain cheap gameplay collision proxies. Reuse
 // those proxies for camera obstruction rather than raycasting every foliage
 // mesh, then use a terrain floor clamp for slopes and road verges.
 if(typeof worldObstacleAt==='function'){
  for(let i=1;i<=14;i++){
   const d=length*i/14,p=target.clone().addScaledVector(dir,d);
   if(worldObstacleAt(p.x,p.z,.28)){safe=Math.max(.85,d-.55);break}
  }
 }
 const out=target.clone().addScaledVector(dir,Math.min(length,safe));
 out.y=Math.max(out.y,height(out.x,out.z)+.52);
 return out;
}
function cameraApplyInput(dt){
 cameraReadGamepad();
 const sx=cameraRig.stickX,sy=cameraRig.stickY;
 if(Math.abs(sx)+Math.abs(sy)>.01){
  cameraRig.yaw-=sx*dt*2.35;
  cameraRig.pitch+=sy*dt*1.55*(cameraSettings.invertY?-1:1);
 }
 cameraRig.pitch=clamp(cameraRig.pitch,-1.40,1.40);
 orbitYaw=cameraRig.yaw;orbitPitch=cameraRig.pitch;
}
function cameraLookVector(yaw,pitch){
 const f=forward(yaw),flat=Math.cos(pitch),look=f.multiplyScalar(flat);look.y=-Math.sin(pitch);return look.normalize();
}
function cameraBuildCinematic(t,target){
 const shot=(Math.floor(t/11)%4),phase=(t%11)/11;
 let yaw=rvState.yaw,dist=11,heightOffset=4.0;
 if(shot===0){yaw=rvState.yaw;dist=10;heightOffset=3.0}
 if(shot===1){yaw=rvState.yaw+Math.PI*.62+Math.sin(phase*Math.PI)*.22;dist=12;heightOffset=2.6}
 if(shot===2){yaw=rvState.yaw+Math.PI;dist=9;heightOffset=3.8}
 if(shot===3){yaw=rvState.yaw+Math.PI*.05;dist=13;heightOffset=5.4}
 const shotYaw=yaw;
 const f=forward(shotYaw),r=right(shotYaw);
 const pos=target.clone().addScaledVector(f,-dist).addScaledVector(r,Math.sin(phase*TAU)*1.4);pos.y+=heightOffset+Math.sin(phase*Math.PI)*.7;
 return {position:pos,look:target.clone().add(V(0,1.25,0)),fov:58};
}
updateCamera=function(dt,t){
 const p=people[active],playerMode=cameraPlayerMode(),isDrive=playerMode==='drive',inside=playerMode==='inside';
 cameraSyncContext();cameraApplyInput(dt);
 const moving=Math.abs(isDrive?rvState.speed:p.walk)>.15;
 const speed=isDrive?Math.abs(rvState.speed):p.walk;
 const accel=dt>0?((isDrive?rvState.speed:p.walk)-cameraRig.previousSpeed)/dt:0;
 cameraRig.previousSpeed=isDrive?rvState.speed:p.walk;
 cameraRig.acceleration=mix(cameraRig.acceleration,accel,cameraDamp(dt,.22));
 cameraRig.speedLag=mix(cameraRig.speedLag,speed,cameraDamp(dt,.18));
 const followYaw=cameraMovementYaw(p,isDrive),pitch=cameraRig.pitch;
 let target=worldPos(p).clone().add(V(0,inside||cameraModeIsFirst()&&isDrive?1.58:1.35,0)),desired,look,fov=cameraSettings.fov;
 if(cameraRig.mode==='cinematic'&&isDrive){
  const cinematic=cameraBuildCinematic(t,rvPoint(0,1.1,-1.0));desired=cinematic.position;look=cinematic.look;fov=cinematic.fov;
 }else if(cameraRig.mode==='walk-first'||cameraRig.mode==='drive-first'){
  if(isDrive)target=window.__wildlandMotorhomeLoaded?rvPoint(-.67,1.93,-3.63):rvPoint(-.67,1.93,-2.78);
  else target=worldPos(p).add(V(0,p.mode==='sit'?1.18:p.mode==='sleep'&&p.seat==='bed'?.25:1.62,0));
  // First-person view is an independent head/look rig.  Do not snap it back
  // to the vehicle heading after the pointer is released; the player expects
  // the last mouse direction to remain exactly where they left it.
  let lookYaw=cameraRig.lookBack&&isDrive?cameraRig.yaw+Math.PI:cameraRig.yaw;
  const headBob=!isDrive?Math.sin(t*10)*.018*clamp(p.walk/4,0,1):Math.sin(t*8)*.008*clamp(Math.abs(rvState.speed)/12,0,1);
  target.y+=headBob;
  desired=target.clone();look=target.clone().add(cameraLookVector(lookYaw,pitch).multiplyScalar(12));
  if(isDrive){
   const bump=clamp(rvState.pitch*.28+rvState.roll*.12+cameraRig.acceleration*.0025,-.12,.12);desired.y+=bump;look.y+=bump;
  }
  fov=cameraSettings.fov;
 }else{
  if(isDrive)target=rvPoint(0,1.36,-1.28);
  else target=worldPos(p).add(V(0,p.mode==='sit'?1.03:1.33,0));
  const shoulder=cameraRig.mode==='walk-shoulder'?.72:0;
  let d=cameraRig.mode==='walk-shoulder'?2.85:cameraRig.distanceTarget;
  if(isDrive)d=8.5+clamp(cameraRig.speedLag,0,27)*.085+Math.abs(cameraRig.acceleration)*.018;
  cameraRig.distance=mix(cameraRig.distance,d,cameraDamp(dt,.16));
  const f=forward(followYaw),r=right(followYaw);
  desired=target.clone().addScaledVector(f,-cameraRig.distance).addScaledVector(r,shoulder);
  desired.y+=cameraSettings.height+cameraRig.distance*Math.sin(pitch);
  if(isDrive){
   desired.y+=clamp(rvState.pitch*.42+rvState.roll*.18+cameraRig.acceleration*.004,-.35,.35);
   desired.addScaledVector(f,-clamp(-cameraRig.acceleration*.025,-.5,.5));
   fov=cameraSettings.fov+clamp(cameraRig.speedLag*.18,0,5.2);
  }
  look=target.clone().add(V(0,isDrive?1.05:.12,0));
 }
 desired=cameraObstaclePoint(target,desired,inside||cameraModeIsFirst());
 // Keep the orbit in player space. Blending world positions can carry the
 // camera through the player or underground during a fast turn or a teleport.
 // Mode changes snap to the safe orbit instead of crossing the scene.
 cameraRig.transition=1;
 camPos.copy(desired);
 if(!inside&&!cameraModeIsFirst()){
  camPos.y=Math.max(camPos.y,height(camPos.x,camPos.z)+1.0);
 }
 camera.position.copy(camPos);
 camLook.copy(look);
 // Build a roll-free orientation explicitly. Object3D.lookAt can become
 // singular when the camera passes directly above or below its target.
 let yaw,pitchOut;
 if(cameraModeIsFirst()){
  yaw=cameraRig.yaw+(cameraRig.lookBack&&isDrive?Math.PI:0);
  pitchOut=-cameraRig.pitch;
 }else{
  const dx=camLook.x-camPos.x,dy=camLook.y-camPos.y,dz=camLook.z-camPos.z;
  const flat=Math.hypot(dx,dz);
  yaw=flat>.08?Math.atan2(-dx,-dz):cameraRig.yaw;
  pitchOut=clamp(Math.atan2(dy,Math.max(flat,.08)),-1.35,1.35);
 }
 camera.quaternion.setFromEuler(new THREE.Euler(pitchOut,yaw,0,'YXZ'));
 camera.updateMatrixWorld(true);
 const nextFov=binocular?26:fov;if(camera.fov!==nextFov){camera.fov=nextFov;camera.updateProjectionMatrix()}
 const cooking=p.activity?.kind==='cook'&&performance.now()<p.activity.until;
 cookHands.visible=cameraModeIsFirst()&&!!cooking;
 if(cookHands.visible){
  buildCookHands();cookHands.position.copy(camera.position);cookHands.quaternion.copy(camera.quaternion);
  const phase=performance.now()*.006;
  for(const {arm,side} of cookHandParts){
   arm.position.set(side*.17,-.22+Math.sin(phase+side*1.7)*.035,-.58+Math.cos(phase+side)*.06);
   arm.rotation.set(Math.sin(phase+side)*.17,side*.15,0);
  }
 }
 hands.visible=cameraRig.mode==='drive-first'&&!!steeringWheel;
 if(hands.visible){
  buildHands();
  steeringWheel.updateWorldMatrix(true,false);
  steeringWheel.getWorldPosition(hands.position);
  steeringWheel.getWorldQuaternion(hands.quaternion);
  // Hands share the wheel's transform and therefore remain attached during turns.
 }
 crackCanvas.style.display=cameraRig.mode==='drive-first'&&rvState.damage>25?'block':'none';$('cross').style.display=cameraModeIsFirst()?'block':'none';
 view=cameraModeIsFirst()?0:cameraRig.mode==='walk-shoulder'?1:2;orbitYaw=cameraRig.yaw;orbitPitch=cameraRig.pitch;
};
function openCameraSettings(){
 openPanel('camera','Camera settings','View & control',`
  <p>Adjust the open-world camera without changing player or RV state. Click the world for continuous mouse look. Press Esc to release the cursor. Drag with the right mouse button or on touch to orbit.</p>
  ${field('Sensitivity',`<input id="cameraSensitivity" type="range" min=".001" max=".012" step=".001" value="${cameraSettings.sensitivity}">`)}
  ${field('Distance',`<input id="cameraDistance" type="range" min="4" max="13" step=".1" value="${cameraSettings.distance}">`)}
  ${field('Height',`<input id="cameraHeight" type="range" min=".8" max="2.8" step=".05" value="${cameraSettings.height}">`)}
  ${field('Smoothing',`<input id="cameraSmoothing" type="range" min=".04" max=".30" step=".01" value="${cameraSettings.smoothing}">`)}
  ${field('Follow behaviour',`<input id="cameraFollow" type="range" min="0" max="1" step=".05" value="${cameraSettings.follow}">`)}
  ${field('Field of view',`<input id="cameraFov" type="range" min="52" max="78" step="1" value="${cameraSettings.fov}">`)}
  ${field('Preference',`<select id="cameraPreference"><option value="third" ${cameraSettings.preference==='third'?'selected':''}>Third person</option><option value="first" ${cameraSettings.preference==='first'?'selected':''}>First person</option></select>`)}
  ${field('Vertical look',`<select id="cameraInvert"><option value="false" ${!cameraSettings.invertY?'selected':''}>Normal</option><option value="true" ${cameraSettings.invertY?'selected':''}>Inverted</option></select>`)}
  <div class="divider"></div><div class="row"><button class="btn primary" id="cameraReset">Reset camera</button><button class="btn" id="cameraCinematic">Cinematic drive</button></div>`);
 const bind=(id,key,parse=Number)=>{const el=$(id);el.oninput=()=>{cameraSettings[key]=parse(el.value);if(key==='distance')cameraRig.distanceTarget=cameraSettings.distance;if(key==='height')cameraRig.height=cameraSettings.height}};
 bind('cameraSensitivity','sensitivity');bind('cameraDistance','distance');bind('cameraHeight','height');bind('cameraSmoothing','smoothing');bind('cameraFollow','follow');bind('cameraFov','fov');
 $('cameraPreference').onchange=e=>cameraSettings.preference=e.target.value;
 $('cameraInvert').onchange=e=>cameraSettings.invertY=e.target.value==='true';
 $('cameraReset').onclick=()=>{Object.assign(cameraSettings,{sensitivity:.005,distance:7.4,height:1.42,smoothing:.12,follow:0,fov:63,invertY:false,recenter:false,preference:'first'});cameraRig.distanceTarget=7.4;closePanel();toast('Camera settings reset')};
 $('cameraCinematic').onclick=()=>{closePanel();if(cameraPlayerMode()==='drive')cameraSetMode('cinematic');else toast('Take the driver seat for cinematic camera')};
}
window.addEventListener('keydown',e=>{if(e.code==='KeyV'&&!panelType){e.preventDefault();cycleCamera()}if(e.code==='KeyC'&&people[active]?.mode==='drive'&&!panelType){e.preventDefault();cameraRig.lookBack=true}});
window.addEventListener('keyup',e=>{if(e.code==='KeyC')cameraRig.lookBack=false});
window.addEventListener('blur',()=>{cameraRig.lookBack=false;cameraRig.freeLook=false});
if($('graphics'))$('graphics').onclick=()=>features.openSettings();

const menuReturn=document.createElement('button');
menuReturn.id='returnToMenuButton';menuReturn.textContent='Main menu';
menuReturn.style.cssText='position:fixed;right:16px;bottom:12px;z-index:20;background:#202b25;color:#eee4ce;border:1px solid #827a62;border-radius:6px;padding:7px 12px;cursor:pointer';
menuReturn.onclick=()=>{
 if(document.pointerLockElement)document.exitPointerLock();if(network)disconnect();
 if(window.parent!==window)window.parent.postMessage({type:'wildland-menu'},'*');
 else location.href='index.html?menu=1';
};
document.body.append(menuReturn);
// Cabin fixtures and the player's handheld flashlight.
const cabinFixtureGroup=new THREE.Group();rvRoot.add(cabinFixtureGroup);
const fixtureMat=new THREE.MeshStandardMaterial({color:0xffd69c,emissive:0xffaa55,emissiveIntensity:1.8});
const importedCabinLights=[];
for(const z of [-2.35,.15,2.75]){
 box(cabinFixtureGroup,.45,.035,.20,0,2.60,z,fixtureMat,.025);
 const l=new THREE.PointLight(0xffbd78,5,5,2);l.position.set(0,2.48,z);cabinFixtureGroup.add(l);importedCabinLights.push(l);
}
const fireplace=new THREE.Group();rvRoot.add(fireplace);
const fireFrame=std(0x302b24,{metalness:.45,roughness:.5});
box(fireplace,.54,.40,.095,0,0,0,fireFrame,.035);
const flamePanel=new THREE.Mesh(new THREE.PlaneGeometry(.44,.30),campFlame);
flamePanel.position.z=.052;fireplace.add(flamePanel);
const fireGlow=new THREE.PointLight(0xff822f,0,3,2);fireGlow.position.z=.28;fireplace.add(fireGlow);
const sofaPlatform=new THREE.Group();rvRoot.add(sofaPlatform);sofaPlatform.scale.x=.001;sofaPlatform.visible=false;
box(sofaPlatform,.72,.12,1.53,0,0,0,woodMat,.035);
box(sofaPlatform,.69,.12,1.49,0,.11,0,bedMat,.055);
const lensCanvas=document.createElement('canvas');lensCanvas.width=128;lensCanvas.height=64;
const lensCtx=lensCanvas.getContext('2d');
lensCtx.beginPath();lensCtx.roundRect(2,2,124,60,9);lensCtx.clip();
const lensGrad=lensCtx.createRadialGradient(64,28,3,64,32,69);
lensGrad.addColorStop(0,'#fff0cf');lensGrad.addColorStop(.65,'#c6b99c');lensGrad.addColorStop(1,'#746e59');
lensCtx.fillStyle=lensGrad;lensCtx.fillRect(0,0,128,64);
lensCtx.fillStyle='#75684e45';for(let x=6;x<128;x+=7)lensCtx.fillRect(x,0,2,64);
const lensTexture=new THREE.CanvasTexture(lensCanvas);lensTexture.colorSpace=THREE.SRGBColorSpace;
const lampLensMat=new THREE.MeshStandardMaterial({map:lensTexture,color:0xffffff,emissive:0xffd49c,emissiveMap:lensTexture,emissiveIntensity:0,alphaTest:.35,roughness:.25});
const lensGroup=new THREE.Group();rvRoot.add(lensGroup);
for(const x of [-.94,.94]){
 const lens=new THREE.Mesh(new THREE.PlaneGeometry(.34,.21),lampLensMat);
 lens.position.set(x,1.19,-5.099);lens.rotation.y=Math.PI;lensGroup.add(lens);
}
const torchModel=new THREE.Group();scene.add(torchModel);
const torchBody=std(0x242c27,{metalness:.6,roughness:.35});
const barrel=cylinder(torchModel,.046,.036,.25,0,0,0,torchBody,16);barrel.rotation.x=Math.PI/2;
const rim=cylinder(torchModel,.064,.064,.045,0,0,-.13,metal,16);rim.rotation.x=Math.PI/2;
const torchLens=new THREE.Mesh(new THREE.CircleGeometry(.052,16),fixtureMat);
torchLens.position.z=-.156;torchLens.rotation.y=Math.PI;torchModel.add(torchLens);
const torchLight=new THREE.SpotLight(0xffebc9,95,42,.31,.42,2);
const torchTarget=new THREE.Object3D();scene.add(torchLight,torchTarget);torchLight.target=torchTarget;
function updatePlayerLights(){
 const imported=!!window.__wildlandMotorhomeLoaded;
 cabinFixtureGroup.visible=imported&&rvState.cabinLights;
 for(const l of importedCabinLights)l.intensity=rvState.cabinLights?5.5:0;
 fireplace.position.set(imported?-.03:-1.23,imported?1.62:1.66,imported?1.37:1.83);
 fireplace.rotation.y=imported?Math.PI:Math.PI/2;
 flamePanel.visible=rvState.fireplace;fireGlow.intensity=rvState.fireplace?2.5+Math.sin(performance.now()*.009)*.3:0;
 const foldTarget=rvState.sofaBed?1:.001;
 sofaPlatform.scale.x=mix(sofaPlatform.scale.x,foldTarget,.12);
 sofaPlatform.visible=sofaPlatform.scale.x>.015;
 if(imported)sofaPlatform.position.set(.12,1.24,-2.24);
 else sofaPlatform.position.set(.28,1.20,1.08);
 lampLensMat.emissiveIntensity=rvState.lights?1.1:0;
 for(const mat of importedLampMaterials)mat.emissiveIntensity=rvState.lights?(rvState.highBeam?5:3.5):0;
 lensGroup.visible=!imported;
 const p=people[active],on=headFlash&&p.mode!=='drive'&&p.mode!=='sleep';
 torchModel.visible=on;torchLight.intensity=on?95:0;
 if(!on)return;
 if(cameraModeIsFirst()){
  torchModel.position.copy(V(.24,-.24,-.48).applyQuaternion(camera.quaternion).add(camera.position));
  torchModel.quaternion.copy(camera.quaternion);
 }else{
  torchModel.position.copy(worldPos(p).addScaledVector(right(cameraRig.yaw),.24).addScaledVector(forward(cameraRig.yaw),.20));torchModel.position.y+=1.13;
  torchModel.quaternion.setFromEuler(new THREE.Euler(-cameraRig.pitch,cameraRig.yaw,0,'YXZ'));
 }
 torchLight.position.copy(V(0,0,-.16).applyQuaternion(torchModel.quaternion).add(torchModel.position));
 torchTarget.position.copy(V(0,0,-30).applyQuaternion(torchModel.quaternion).add(torchModel.position));
}
// Photograph the loaded world from directly overhead for the aerial atlas.
// Unloaded areas retain the sampled relief layer beneath the transparent image.
const atlasMaterials=new WeakMap();
function captureAerial(bounds,width,height){
 const target=new THREE.WebGLRenderTarget(width,height,{format:THREE.RGBAFormat,depthBuffer:true});
 target.texture.colorSpace=THREE.SRGBColorSpace;
 const survey=new THREE.Scene(),sun=new THREE.DirectionalLight(0xfff1d4,2.15);
 sun.position.set(-4500,9000,-3500);survey.add(sun,new THREE.HemisphereLight(0xddeeff,0x80906c,1.25));
 const cx=(bounds.x0+bounds.x1)/2,cz=(bounds.z0+bounds.z1)/2;
 const hw=(bounds.x1-bounds.x0)/2,hh=(bounds.z1-bounds.z0)/2;
 const top=new THREE.OrthographicCamera(-hw,hw,hh,-hh,1,30000);
 top.position.set(cx,14000,cz);top.up.set(0,0,-1);top.lookAt(cx,0,cz);top.updateMatrixWorld();
 const parent=terrainGroup.parent,swapped=[],hidden=[],crowns=[],oldTarget=renderer.getRenderTarget();
 const oldColor=renderer.getClearColor(new THREE.Color()).clone(),oldAlpha=renderer.getClearAlpha();
 const oldShadow=renderer.shadowMap.enabled,oldTone=renderer.toneMapping,oldExposure=renderer.toneMappingExposure;
 try{
  terrainGroup.updateWorldMatrix(true,true);
  const matrix=new THREE.Matrix4(),world=new THREE.Matrix4();
  terrainGroup.traverse(o=>{
   if(!o.isMesh||Array.isArray(o.material))return;
   if(o.isInstancedMesh&&[farPineGeo,broadleafGeometry].includes(o.geometry)){
    let visible=true;for(let q=o;q&&q!==terrainGroup;q=q.parent)if(!q.visible)visible=false;
    if(visible){
     for(let i=0;i<o.count;i++){
      o.getMatrixAt(i,matrix);world.multiplyMatrices(o.matrixWorld,matrix);
      const e=world.elements,x=e[12],z=e[14];
      if(x<bounds.x0-15||x>bounds.x1+15||z<bounds.z0-15||z>bounds.z1+15)continue;
      const sx=Math.hypot(e[0],e[1],e[2]),sy=Math.hypot(e[4],e[5],e[6]);
      const broad=o.geometry===broadleafGeometry;
      crowns.push({x,z,y:e[13]+sy,r:sx*(broad?1.1:Math.min(1.7,Math.max(1,sy/Math.max(.01,sx)/5))),broad});
     }
    }
    hidden.push([o,o.visible]);o.visible=false;return;
   }
   if(o.geometry===contactGeo||o.material.transparent){
    hidden.push([o,o.visible]);o.visible=false;return;
   }
   if(o.isInstancedMesh&&[pineSprayGeo,trunkGeo,naturalGrassGeo,fernGeo,shrubGeo,twigGeo].includes(o.geometry)){
    hidden.push([o,o.visible]);o.visible=false;return;
   }
   const original=o.material;let mat=atlasMaterials.get(original);
   if(!mat){
    mat=new THREE.MeshLambertMaterial({color:original.color||0xffffff,map:original.map||null,
     vertexColors:!!original.vertexColors,side:original.side,alphaTest:original.alphaTest||0});
    atlasMaterials.set(original,mat);
   }
   swapped.push([o,original]);o.material=mat;
  });
  survey.add(terrainGroup);renderer.shadowMap.enabled=false;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
  renderer.setClearColor(0x000000,0);renderer.setRenderTarget(target);renderer.clear();
  renderer.render(survey,top);
  const pixels=new Uint8Array(width*height*4);renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const g=canvas.getContext('2d'),im=g.createImageData(width,height),row=width*4;
  for(let y=0;y<height;y++)im.data.set(pixels.subarray((height-1-y)*row,(height-y)*row),y*row);
  g.putImageData(im,0,0);
  // Draw the actual tree positions as overhead crowns. The game meshes use
  // crossed foliage cards whose edges are hard to read from directly above.
  const sx=width/(bounds.x1-bounds.x0),sz=height/(bounds.z1-bounds.z0);
  const tones=['#597344','#69814b','#798b53','#4e683e','#70814b'];
  crowns.sort((a,b)=>a.y-b.y);
  for(const tree of crowns){
   const x=(tree.x-bounds.x0)*sx,y=(tree.z-bounds.z0)*sz,r=Math.max(.8,tree.r*(sx+sz)*.5);
   const seed=hash(Math.floor(tree.x*3),Math.floor(tree.z*3),901),angle=seed*TAU;
   g.fillStyle='rgba(35,47,29,.42)';g.beginPath();g.ellipse(x+r*.46,y+r*.49,r*.92,r*.73,0,0,TAU);g.fill();
   g.fillStyle=tones[Math.min(4,Math.floor(seed*5))];g.beginPath();
   const count=tree.broad?10:12;
   for(let k=0;k<count;k++){
    const a=angle+k*TAU/count,rr=r*(tree.broad?(.88+.1*Math.sin(k*2.4+angle)):(k%2?.69:1));
    const xx=x+Math.cos(a)*rr,yy=y+Math.sin(a)*rr;
    if(k)g.lineTo(xx,yy);else g.moveTo(xx,yy);
   }
   g.closePath();g.fill();
   if(r>1.3){
    g.fillStyle='rgba(169,183,109,.48)';g.beginPath();
    g.ellipse(x-r*.25,y-r*.28,r*.38,r*.29,-.6,0,TAU);g.fill();
   }
  }
  return canvas;
 }catch(e){console.warn('Aerial atlas unavailable, using relief.',e);return null}
 finally{
  parent.add(terrainGroup);for(const [o,mat] of swapped)o.material=mat;
  for(const [o,visible] of hidden)o.visible=visible;
  renderer.setRenderTarget(oldTarget);renderer.setClearColor(oldColor,oldAlpha);
  renderer.shadowMap.enabled=oldShadow;renderer.toneMapping=oldTone;renderer.toneMappingExposure=oldExposure;target.dispose();
 }
}
const matrixFog=window.createWildlandFog(THREE,scene,renderedGround);
const features=window.installWildlandFeatures({
 THREE,scene,renderer,camera,skyUniforms,openPanel,closePanel,toast,openHelp,openOnline,
 openCamera:openCameraSettings,returnMenu:()=>menuReturn.onclick(),
 setFogMode:matrixFog.setMode,getFogMode:matrixFog.getMode,audio:WildlandAudio,
 getNetwork:()=>network,announceVoice,getRV:()=>rvState,getPlayerPosition:()=>worldPos(people[active]),
 getCampItems:()=>camp.items,getWorkshops:()=>workshops,getWaypoint:()=>camp.waypoint,
 setWaypoint:point=>{camp.waypoint=point;if(network?.role==='guest')sendHost({type:'waypoint',point})},
 mapNoise:fbm,getHeight:height,captureAerial,roadNetwork,lakeCell,lakeSpacing:LAKE_SPACING,
 getRemotePosition:id=>{
  const key=network?.host?.peer===id?hostMeshId:id;
  return remoteMeshes.get(key)?.g.position||null;
 },setQuality,getPerformance,setPerformance,visualSettings,setVisualSetting,canMotionBlur:()=>renderer.extensions.has('EXT_color_buffer_float')
});
cine=initCinematic();applySurfaceSettings();$('graphics').onclick=()=>features.openSettings();setQuality(performanceSettings.quality);
setTimeout(()=>features.makeSky(),0);
$('map').addEventListener('click',()=>features.openMap());
function frame(now){
 requestAnimationFrame(frame);
 now=now??performance.now();
 if(lastRaf){
  const delta=now-lastRaf;
  if(delta>=4&&delta<=40)refreshPeriod+=((delta<refreshPeriod*1.15?.16:.015)*(delta-refreshPeriod));
 }
 lastRaf=now;
 if(performanceSettings.fps){
  const interval=1000/performanceSettings.fps;
  if(nextRenderAt&&now+.75<nextRenderAt)return;
  if(!nextRenderAt||now-nextRenderAt>interval*2)nextRenderAt=now+interval;
  else nextRenderAt+=interval;
 }
 let dt=Math.min(clock.getDelta(),.05);
 if(pauseActive&&!network)return;
 elapsed+=dt;
 if(isHost()){
  simTime=(simTime+dt*24/7200)%24;
  let c={throttle:0,steer:0,brake:true};
  if(rvState.driver===localIdentity()&&people[active].mode==='drive')c=localControl();
  else if(rvState.driver&&remoteControls.has(rvState.driver)){
   let v=remoteControls.get(rvState.driver);if(performance.now()-v.at<600)c=v;
  }
  let steps=Math.max(1,Math.ceil(dt/.016));for(let i=0;i<steps;i++)driveStep(dt/steps,c);
 }else if(remoteWorldTarget){
  let s=rvState,q=remoteWorldTarget,a=1-Math.exp(-dt*12);
  for(let k of ['x','z','y','speed','roll','pitch','steer'])s[k]=mix(s[k],q[k],a);
  s.yaw+=angleDiff(q.yaw,s.yaw)*a;
 }
 updateMobileHud();
 updateRVVisual(dt);
 updateJump(people[active],dt);movePerson(people[active],dt);
 for(let p of people){p.hunger=clamp(p.hunger-dt*.008,0,100);if(p.hunger<10)p.energy=clamp(p.energy-dt*.05,0,100)}
 updatePeople(dt,elapsed);
 let pos=worldPos(people[active]);
 smartWorkTime+=dt;
 const doWorld=!smartRender()||smartWorkTime>=1/30,worldDt=smartWorkTime;
 if(doWorld){
  smartWorkTime=0;
  updateChunks(pos.x,pos.z);updateAlps(pos.x,pos.z);updateWorkshops(pos.z);
  updateAnimals(worldDt,elapsed,isHost());particleTick(worldDt,elapsed);
 }
 for(const g of campObjects.values()){
  const a=smooth(0,.45,(now-g.userData.placedAt)*.001);g.scale.setScalar(Math.max(.01,a));
 }
 weatherClock+=dt;raining=Math.sin(simTime*1.2+1.5)>.93&&Math.sin(simTime*.41)>.0;
 // Look input and the camera remain responsive on every displayed frame.
 updateCamera(dt,elapsed);updatePlayerLights();
 if(doWorld){
  lighting(elapsed);updateEnvironment(worldDt,elapsed);updateRain(elapsed,pos);
  matrixFog.update(pos,elapsed,nightAmount(),environmentState.fog,smartRender()?'Low':qualityMode);features.updateSky(nightAmount());
  assets.tick(worldDt,elapsed);updateCinematic(worldDt,elapsed);
 }
 updateTvAudio(dt);
 let predator=animals.some(a=>a.pred&&Math.hypot(a.x-pos.x,a.z-pos.z)<12);
 if(predator&&nightAmount()>.35)journal.encounter=true;
 if(journal.encounter&&people[active].mode==='inside'&&!rvState.door)journal.sheltered=true;
 if(Math.hypot(rvState.x-overlookPoint.x,rvState.z-overlookPoint.z)<18)journal.overlook=true;
 if(people[active].mode==='drive')journal.drove=true;
 if(nearShop(pos))journal.shop=true;
 updateRemoteMeshes(elapsed);features.voiceTick(now);
 hudTimer+=dt;netTimer+=dt;mapTimer+=dt;audioTimer+=dt;
 if(hudTimer>.15){updateHUD();hudTimer=0}
 if(mapTimer>.4){drawMap();mapTimer=0}
 if(netTimer>.08){networkTick();netTimer=0}
 if(audioTimer>.18){audioTick();audioTimer=0}
 const activity=people[active].activity;
 if(activity?.kind==='cook'&&performance.now()<activity.until&&performance.now()>=activity.nextSteam){
  const c=cabinLayout().cook;steamBurst(rvPoint(c.x,.48,c.z));activity.nextSteam=performance.now()+550;
 }
 adaptiveQuality();previewTick();renderCinematic(dt);
}
window.addEventListener('resize',()=>{
 camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);cine?.post?.resize();
});
document.addEventListener('visibilitychange',()=>{keys.clear();clock.getDelta()});
updateRVVisual(0);updateWorkshops(8);syncCampObjects();
updateHUD();drawMap();const assetsReady=assets.start();
$('assetFolder').addEventListener('change',async e=>{await assets.loadFolder(e.target.files);e.target.value=''});
async function startStreamedWorld(){
 const report=(n,stage)=>window.wildlandLoad?.(n,stage);
 try{
  report(15,'Preparing the RV');
  // Build the nearby terrain first; distant tiles continue streaming during play.
  updateChunks(16,-6);
  const nearCount=worldPending.filter(t=>t.d<200).length;
  let built=0;
  while(worldPending.length&&worldPending[0].d<200){
   updateChunks(16,-6);built++;
   report(25+Math.round(55*built/Math.max(1,nearCount)),'Building nearby wilderness');
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  report(85,'Finishing the cabin');
  await assetsReady;
  updateRVVisual(0);
  report(95,'Starting the world');
  frame();
  document.documentElement.classList.add('wildland-ready');
  report(100,'World ready');
  return true;
 }catch(error){
  document.documentElement.classList.add('wildland-ready');
  report(0,'Unable to start the world. Return to the menu and try again.');
  $('errorText').textContent='The world could not start. Check WebGL support and reload.';
  $('error').style.display='grid';console.error(error);
  return false;
 }
}
startStreamedWorld().then(ready=>{
 if(!ready)return;
 const q=new URLSearchParams(window.__WILDLAND_QUERY__||location.search);
 const role=q.get('multiplayer');
 if(role==='host')startNetwork('host');
 else if(role==='join'){
  openOnline();const code=q.get('code')||'';
  if(code&&$('joinCode')){$('joinCode').value=code;startNetwork('guest',code)}
 }
});
