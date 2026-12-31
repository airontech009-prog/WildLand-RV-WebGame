/* World-space, terrain-following layers of animated night mist. */
window.createWildlandFog=function(THREE,scene,ground){
 const group=new THREE.Group();group.name='Matrix mist';scene.add(group);
 const geo=new THREE.PlaneGeometry(320,320,24,24);geo.rotateX(-Math.PI/2);
 const uniforms={uTime:{value:0},uNight:{value:1},uWeather:{value:0},uStrength:{value:1},uCenter:{value:new THREE.Vector2()}};
 const levels=[.40,1.3,2.8,5.5,9.5,15],layers=[];
 for(let i=0;i<levels.length;i++){
  const mat=new THREE.ShaderMaterial({
   uniforms:{...uniforms,uLayer:{value:i},uOpacity:{value:[.13,.105,.085,.065,.043,.025][i]}},
   transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
   vertexShader:`
    varying vec3 p;varying vec2 vUv;
    void main(){vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;vUv=uv;gl_Position=projectionMatrix*viewMatrix*w;}
   `,
   fragmentShader:`
    varying vec3 p;varying vec2 vUv;
    uniform float uTime,uNight,uWeather,uStrength,uLayer,uOpacity;uniform vec2 uCenter;
    float hash(vec2 q){vec3 a=fract(vec3(q.xyx)*vec3(.1031,.1030,.0973));a+=dot(a,a.yxz+33.33);return fract((a.x+a.y)*a.z);}
    float noise(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);
     return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
    void main(){
     vec2 q=p.xz*.023+vec2(uTime*.009,-uTime*.004);
     float a=noise(q+vec2(p.y*.023,uLayer*.17));
     float b=noise(q*2.1+vec2(7.3,-4.1)+p.y*.035);
     float c=noise(q*5.3-vec2(uTime*.013,p.y*.10));
     float wisps=smoothstep(.32,.74,a*.57+b*.30+c*.13);
     float ribbons=noise(vec2(p.x*.10+p.z*.035,p.z*.025+p.y*.09-uTime*.008));
     float matrix=noise(vec2(p.x*.43+p.z*.17,p.y*.075-uTime*.018));
     float filaments=smoothstep(.65,.93,matrix)*smoothstep(.48,.8,ribbons);
     float radial=1.-smoothstep(92.,155.,length(p.xz-uCenter));
     float dist=length(p-cameraPosition);
     float nearFade=smoothstep(2.,12.,dist);
     vec3 ray=normalize(p-cameraPosition);
     float grazing=clamp(.38/max(abs(ray.y),.13),.55,2.5);
     float alpha=uOpacity*(.08+.92*uNight+uWeather*.55)*uStrength*radial*nearFade*grazing;
     alpha*=clamp(wisps*(.57+.55*ribbons)+filaments*.23,0.,1.);
     vec3 color=mix(vec3(.53,.62,.62),mix(vec3(.085,.19,.16),vec3(.20,.34,.29),wisps),uNight);
     gl_FragColor=vec4(color,clamp(alpha,0.,.30));
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
    }
   `
  });
  const m=new THREE.Mesh(geo,mat);m.position.y=levels[i];m.frustumCulled=false;m.renderOrder=12-i;group.add(m);layers.push(m);
 }
 let cx=Infinity,cz=Infinity,lastSample=-1;
 let mode='Cinematic';
 function setMode(value){mode=['Off','Subtle','Cinematic','Dense'].includes(value)?value:'Cinematic';
  try{localStorage.setItem('wildlandMatrixFog',mode)}catch{}}
 try{const v=localStorage.getItem('wildlandMatrixFog');if(v)setMode(v)}catch{}
 function update(pos,time,night,weather,quality){
  group.visible=mode!=='Off';if(!group.visible)return;
  uniforms.uTime.value=time;uniforms.uNight.value=night;uniforms.uWeather.value=weather||0;
  uniforms.uStrength.value=mode==='Subtle'?.45:mode==='Dense'?1.9:1.25;
  const x=Math.round(pos.x/24)*24,z=Math.round(pos.z/24)*24;
  if(x!==cx||z!==cz||time-lastSample>2){
   cx=x;cz=z;lastSample=time;group.position.set(x,0,z);uniforms.uCenter.value.set(x,z);
   const a=geo.attributes.position;
   for(let i=0;i<a.count;i++)a.setY(i,ground(x+a.getX(i),z+a.getZ(i)));
   a.needsUpdate=true;geo.computeBoundingSphere();
  }
  const count=quality==='Low'?3:quality==='Medium'?4:6;
  layers.forEach((l,i)=>l.visible=i<count);
 }
 return {update,setMode,getMode:()=>mode};
};
