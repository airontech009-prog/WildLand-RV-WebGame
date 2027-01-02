/* Wildland map, crew voice and display settings. */
window.installWildlandFeatures = function (ctx) {
 'use strict';
 const {THREE,scene,renderer,skyUniforms,openPanel,closePanel,toast}=ctx;
 const $=id=>document.getElementById(id);
 const settings={quality:'High',voiceEnabled:false,muted:false,radio:false,spoken:true};
 const qualityNames=['Smart Render','Low','Medium','High','Very High','Ultra','Max'];
 let voiceContext=null, microphone=null, roster=[], calls=new Map(), peer=null, lastVoiceTick=0, lastVoiceRetry=0;
 let dayEnvironment=null,nightEnvironment=null,nightActive=false;
 const shoreCache=new Map();
 let mapView={x:0,z:0,zoom:1,marks:[]}, mapCanvas=null, mapDrag=null, mapImage=null, mapTimer=null, mapSignature="", mapStyle="aerial";
 const extent=5200;
 let mapImageX=0,mapImageZ=0;
 function say(text) {
  if(!settings.spoken||!window.speechSynthesis)return;
  try {
   const line=new SpeechSynthesisUtterance(text);
   line.rate=.92;line.pitch=.9;line.volume=.45;
   speechSynthesis.cancel();speechSynthesis.speak(line);
  } catch {}
 }
 function stopCall(id) {
  const c=calls.get(id);if(!c)return;
  calls.delete(id);
  clearTimeout(c.timeout);
  try{c.call.close()}catch{}
  if(c.audio){c.audio.pause();c.audio.srcObject=null}
  try{c.source?.disconnect();c.gain?.disconnect();c.pan?.disconnect()}catch{}
 }
 function playFallback(c) {
  if(!c.stream)return;
  if(!c.audio){c.audio=new Audio();c.audio.srcObject=c.stream;c.audio.autoplay=true;c.audio.volume=c.volume??1}
  if(c.audio.paused&&!c.playPending&&!c.playBlocked){
   c.playPending=true;
   c.audio.play().catch(()=>{c.playBlocked=true}).finally(()=>{c.playPending=false});
  }
 }
 function recoverVoicePlayback() {
  if(!microphone)return;
  if(voiceContext?.state==='suspended')voiceContext.resume().catch(()=>{});
  for(const c of calls.values()){
   if(!c.stream)continue;
   c.playBlocked=false;
   if(voiceContext?.state==='running'&&c.gain){if(c.audio)c.audio.pause()}
   else playFallback(c);
  }
 }
 document.addEventListener('pointerdown',recoverVoicePlayback);
 document.addEventListener('keydown',recoverVoicePlayback);
 function clearVoice() {
  const wasEnabled=!!microphone;
  for(const id of [...calls.keys()])stopCall(id);
  microphone?.getTracks().forEach(t=>t.stop());microphone=null;
  settings.voiceEnabled=false;settings.muted=false;
  if(wasEnabled)ctx.announceVoice?.(false);
 }
 function attachCall(call,id) {
  if(!microphone||!voiceContext){call.close();return}
  if(calls.has(id))stopCall(id);
  const c={call,source:null,gain:null,pan:null,stream:null,audio:null,volume:1};calls.set(id,c);
  c.timeout=setTimeout(()=>{if(calls.get(id)===c&&!c.source)stopCall(id)},15000);
  call.on('stream',stream=>{
   if(calls.get(id)!==c)return;
   c.stream=stream;
   clearTimeout(c.timeout);
   try {
    if(voiceContext.state==='suspended')voiceContext.resume().catch(()=>{});
    c.source=voiceContext.createMediaStreamSource(stream);
    c.gain=voiceContext.createGain();c.gain.gain.value=settings.radio?1:.75;
    c.pan=voiceContext.createStereoPanner?voiceContext.createStereoPanner():null;
    c.source.connect(c.gain);
    if(c.pan){c.gain.connect(c.pan);c.pan.connect(voiceContext.destination)}
    else c.gain.connect(voiceContext.destination);
   } catch {
    try{c.source?.disconnect();c.gain?.disconnect();c.pan?.disconnect()}catch{}
    c.source=null;c.gain=null;c.pan=null;playFallback(c);
   }
   if(voiceContext.state!=='running')playFallback(c);
  });
  const ended=()=>{if(calls.get(id)===c)stopCall(id)};
  call.on('close',ended);call.on('error',ended);
 }
 function connectRoster() {
  const n=ctx.getNetwork();
  if(!peer||!n?.id||!microphone)return;
  for(const id of roster){
   // Only one side starts the call, after both have announced voice readiness.
   if(id===n.id||n.id>id||calls.has(id))continue;
   try{const call=peer.call(id,microphone);if(call)attachCall(call,id)}catch{}
  }
 }
 function bindPeer(p) {
  peer=p;
  p.on('call',call=>{
   const id=call.peer,n=ctx.getNetwork();
   if(!microphone||!n){call.close();return}
   if(calls.has(id)){call.close();return}
   attachCall(call,id);call.answer(microphone);
  });
 }
 function setRoster(ids) {
  roster=[...new Set(ids.filter(x=>typeof x==='string'))];
  for(const id of [...calls.keys()])if(!roster.includes(id))stopCall(id);
  connectRoster();
 }
 async function enableVoice() {
  if(!ctx.getNetwork()?.id){toast('Join a crew to use voice');return}
  if(microphone){clearVoice();openSettings('voice');return}
  try {
   if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone unavailable');
   // Start the audio context while handling the user's click.
   voiceContext=voiceContext||new AudioContext();
   const resume=voiceContext.resume().catch(()=>{});
   const session=ctx.getNetwork();
   const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   if(ctx.getNetwork()!==session){stream.getTracks().forEach(t=>t.stop());return}
   microphone=stream;settings.voiceEnabled=true;settings.muted=false;
   resume.then(recoverVoicePlayback);
   ctx.announceVoice?.(true);connectRoster();toast('Voice enabled');openSettings('voice');
  } catch {toast('Microphone unavailable. Check browser permission.');}
 }
 function voiceTick(now) {
  if(now-lastVoiceTick<90)return;lastVoiceTick=now;
  if(!ctx.getNetwork()){
   if(microphone||calls.size)clearVoice();
   peer=null;roster=[];return;
  }
  if(!microphone)return;
  if(now-lastVoiceRetry>4000){lastVoiceRetry=now;connectRoster()}
  const status=$('crewVoiceStatus');
  if(status){
   const playing=[...calls.values()].filter(c=>c.stream&&(voiceContext?.state==='running'&&c.gain||c.audio&&!c.audio.paused)).length;
   const others=roster.filter(id=>id!==ctx.getNetwork()?.id).length;
   status.textContent=playing?`Receiving ${playing} voice stream${playing===1?'':'s'}`:others?'Connecting to crew voice…':'Waiting for another player to enable voice';
  }
  const me=ctx.getPlayerPosition(),right=new THREE.Vector3(1,0,0).applyQuaternion(ctx.camera.quaternion);
  for(const [id,c] of calls){
   if(!c.stream)continue;
   const pos=ctx.getRemotePosition(id);
   const delta=pos?pos.clone().sub(me):null,dist=delta?delta.length():Infinity;
   // Keep playback audible while the remote avatar is still spawning.
   const gain=settings.radio||!pos?1:Math.pow(Math.max(0,1-dist/45),2);
   c.volume=gain;
   if(voiceContext.state==='running'&&c.gain){
    if(c.audio&&!c.audio.paused)c.audio.pause();
    c.gain.gain.setTargetAtTime(gain,voiceContext.currentTime,.08);
    if(c.pan)c.pan.pan.setTargetAtTime(settings.radio||!delta?0:Math.max(-1,Math.min(1,delta.normalize().dot(right))),voiceContext.currentTime,.08);
   }else{
    playFallback(c);if(c.audio)c.audio.volume=gain;
   }
  }
 }
 function field(label,control){return '<label class="field"><span>'+label+'</span>'+control+'</label>'}
 function openSettings(tab='graphics') {
  const n=ctx.getNetwork();
  const perf=ctx.getPerformance();settings.quality=perf.quality;
  const options=qualityNames.map(x=>'<option '+(perf.quality===x?'selected':'')+'>'+x+'</option>').join('');
  openPanel('settings','Game settings','Wildland',
   '<div class="row"><button class="btn" id="graphicsTab">Graphics</button><button class="btn" id="voiceTab">Audio</button><button class="btn" id="themeTab">Themes</button></div><div class="divider"></div>'+
   (tab==='themes'?
    '<div class="eyebrow">Appearance</div><p>Choose the interface finish. Classic Wildland keeps the original look.</p>'+
    field('Theme','<select id="gameTheme" data-theme-select></select>'):
    tab==='voice'?
    '<div class="eyebrow">Sound mix</div>'+
    ['master','music','ambience','effects'].map(k=>field(k[0].toUpperCase()+k.slice(1),'<input type="range" min="0" max="100" id="mix-'+k+'" value="'+Math.round(ctx.audio.preferences()[k]*100)+'">')).join('')+
    '<div class="divider"></div><div class="eyebrow">Crew voice</div><p>Both players must enable their microphones in a multiplayer session. Proximity voice fades with distance. Radio works at any distance.</p>'+
    '<div class="row"><button class="btn primary" id="voiceEnable">'+(microphone?'Disable microphone':'Enable microphone')+'</button><button class="btn" id="voiceMute">'+(settings.muted?'Unmute':'Mute')+'</button></div><p id="crewVoiceStatus">'+(microphone?'Connecting to crew voice…':'Microphone off')+'</p>'+
    field('Voice range','<select id="voiceRange"><option value="near" '+(!settings.radio?'selected':'')+'>Proximity</option><option value="radio" '+(settings.radio?'selected':'')+'>Radio</option></select>')+
    field('Spoken game cues','<input id="spoken" type="checkbox" '+(settings.spoken?'checked':'')+'>'):
    field('Graphics quality','<select id="qualitySelect">'+options+'</select>')+
    field('FPS limit','<select id="fpsSelect">'+[30,45,60,90,120,0].map(v=>'<option value="'+v+'" '+(perf.fps===v?'selected':'')+'>'+(v?v+' FPS':'Unlimited')+'</option>').join('')+'</select>')+
    field('Show FPS counter','<input id="showFps" type="checkbox" '+(perf.showFps?'checked':'')+'>')+
    '<p>Smart Render adjusts resolution and reduces scenery, shadows and effects automatically. Motion blur is skipped in Smart Render. Available FPS depends on your device and display.</p>'+
    field('Matrix fog','<select id="fogSelect">'+['Off','Subtle','Cinematic','Dense'].map(v=>'<option '+(ctx.getFogMode()===v?'selected':'')+'>'+v+'</option>').join('')+'</select>')+
    '<div class="divider"></div><div class="eyebrow">Visual effects</div>'+
    [['motionBlur','Motion blur'],['reflections','Reflections'],['roughness','Surface roughness']].map(([key,label])=>
     field(label+' <output id="visualValue-'+key+'">'+Math.round(ctx.visualSettings[key]*100)+'%</output>',
      '<input type="range" min="0" max="100" step="1" id="visual-'+key+'" value="'+Math.round(ctx.visualSettings[key]*100)+'" '+(key==='motionBlur'&&!ctx.canMotionBlur()?'disabled':'')+'>')).join('')+
    (!ctx.canMotionBlur()?'<p>Motion blur requires compatible WebGL post processing.</p>':'')+
    '<p>Resolution scaling adjusts rendering load. Browser WebGL does not provide NVIDIA DLSS.</p>'+
    '<div class="row"><button class="btn" id="settingsControls">Controls</button><button class="btn" id="settingsCrew">Multiplayer</button><button class="btn" id="settingsCamera">Camera</button><button class="btn" id="settingsMenu">Main menu</button></div>'));
  $('graphicsTab').onclick=()=>openSettings();$('voiceTab').onclick=()=>openSettings('voice');
  $('themeTab').onclick=()=>openSettings('themes');
  if(tab==='themes'){WildlandThemes.bind($('gameTheme'))}
  else if(tab==='voice'){
   for(const k of ['master','music','ambience','effects'])$('mix-'+k).oninput=e=>ctx.audio.setOptions({[k]:Number(e.target.value)/100});
   $('voiceEnable').onclick=enableVoice;$('voiceEnable').disabled=!n;
   $('voiceMute').disabled=!microphone;$('voiceMute').onclick=()=>{
    settings.muted=!settings.muted;microphone?.getAudioTracks().forEach(t=>t.enabled=!settings.muted);openSettings('voice');
   };
   $('voiceRange').onchange=e=>settings.radio=e.target.value==='radio';
   $('spoken').onchange=e=>settings.spoken=e.target.checked;
  }else{
   $('qualitySelect').onchange=e=>{settings.quality=e.target.value;ctx.setQuality(settings.quality);};
   $('fpsSelect').onchange=e=>ctx.setPerformance('fps',Number(e.target.value));
   $('showFps').onchange=e=>ctx.setPerformance('showFps',e.target.checked);
   $('fogSelect').onchange=e=>ctx.setFogMode(e.target.value);
   for(const key of ['motionBlur','reflections','roughness']){
    $('visual-'+key).oninput=e=>{
     const value=Number(e.target.value);ctx.setVisualSetting(key,value/100);
     $('visualValue-'+key).textContent=value+'%';
    };
   }
   $('settingsControls').onclick=ctx.openHelp;$('settingsCrew').onclick=ctx.openOnline;
   $('settingsCamera').onclick=ctx.openCamera;$('settingsMenu').onclick=ctx.returnMenu;
  }
 }
 function project(x,z) {
  const c=mapCanvas,scale=c.width/(extent*2/mapView.zoom);
  return [(x-mapView.x)*scale+c.width/2,(z-mapView.z)*scale+c.height/2];
 }
 function unproject(px,py) {
  const c=mapCanvas,scale=c.width/(extent*2/mapView.zoom);
  return [(px-c.width/2)/scale+mapView.x,(py-c.height/2)/scale+mapView.z];
 }
 function terrainSignature(){return [mapView.x,mapView.z,mapView.zoom,mapStyle].join(',')}
 function refreshTerrain(){
  if(!mapCanvas?.isConnected)return;
  const c=mapCanvas,a=unproject(-c.width*.18,-c.height*.18),b=unproject(c.width*1.18,c.height*1.18);
  const bounds={x0:a[0],z0:a[1],x1:b[0],z1:b[1]};
  const image=WildlandCartography.render(bounds,720,422,ctx.getHeight,ctx.mapNoise,mapStyle);
  const player=ctx.getPlayerPosition(),radius=Math.hypot((bounds.x1-bounds.x0)/2,(bounds.z1-bounds.z0)/2);
  // The detailed scene is streamed around the player. Use it only when the
  // whole survey fits inside the loaded area, avoiding visible tile boundaries.
  if(mapStyle==='aerial'&&mapView.zoom>=8&&ctx.captureAerial&&Math.hypot(mapView.x-player.x,mapView.z-player.z)+radius<1500){
   const aerial=ctx.captureAerial(bounds,720,422);
   if(aerial)image.getContext('2d').drawImage(aerial,0,0);
  }
  mapImage={bounds,image};
  mapSignature=terrainSignature();
 }
 function drawPaperMap() {
  if(!mapCanvas?.isConnected)return;
  const c=mapCanvas,g=c.getContext('2d'),w=c.width,h=c.height;
  if(!mapImage){refreshTerrain()}
  if(mapSignature!==terrainSignature()){
   clearTimeout(mapTimer);mapTimer=setTimeout(()=>{refreshTerrain();drawPaperMap()},180);
  }
  g.fillStyle='#667b51';g.fillRect(0,0,w,h);
  if(mapImage){
   const b=mapImage.bounds,a=project(b.x0,b.z0),z=project(b.x1,b.z1);
   g.drawImage(mapImage.image,a[0],a[1],z[0]-a[0],z[1]-a[1]);
  }
  const tl=unproject(0,0),br=unproject(w,h),bounds={x0:tl[0],z0:tl[1],x1:br[0],z1:br[1]};
  // The water footprints and road paths use the same coordinates as the world.
  for(let ix=Math.floor(tl[0]/ctx.lakeSpacing)-1;ix<=Math.ceil(br[0]/ctx.lakeSpacing)+1;ix++)
   for(let iz=Math.floor(tl[1]/ctx.lakeSpacing)-1;iz<=Math.ceil(br[1]/ctx.lakeSpacing)+1;iz++){
    const l=ctx.lakeCell(ix,iz);if(!l.r)continue;
    const p=project(l.x,l.z),r=l.r*1.14*w*mapView.zoom/(extent*2);
    const key=ix+','+iz;
    let shore=shoreCache.get(key);
    if(!shore){
     shore=[];
     for(let j=0;j<48;j++){
      const a=j*Math.PI*2/48,dx=Math.cos(a),dz=Math.sin(a);
      let lo=0,hi=l.r*1.14;
      for(let n=0;n<7;n++){
       const d=(lo+hi)/2;
       if(ctx.getHeight(l.x+dx*d,l.z+dz*d)<l.level)lo=d;else hi=d;
      }
      shore.push([l.x+dx*lo,l.z+dz*lo]);
     }
     shoreCache.set(key,shore);
    }
    const grad=g.createRadialGradient(p[0]-r*.25,p[1]-r*.3,0,p[0],p[1],Math.max(.1,r));
    grad.addColorStop(0,'#34778d');grad.addColorStop(.72,'#5295a4');grad.addColorStop(1,'#93afa6');
    g.fillStyle=grad;g.strokeStyle='#658675';g.lineWidth=1;g.beginPath();
    shore.forEach(([x,z],j)=>{const q=project(x,z);if(j)g.lineTo(...q);else g.moveTo(...q)});
    g.closePath();g.fill();g.stroke();
   }
  WildlandCartography.drawRoads(g,bounds,project,ctx.roadNetwork,w*mapView.zoom/(extent*2));
  const roadLabels=[];
  for(const edge of ctx.roadNetwork.edgesInBounds(bounds.x0,bounds.z0,bounds.x1,bounds.z1)){
   if(!edge.paved)continue;
   const mid=edge.at(.53),q=project(mid.x,mid.z);
   if(q[0]<30||q[0]>w-50||q[1]<28||q[1]>h-42||roadLabels.some(p=>Math.hypot(p[0]-q[0],p[1]-q[1])<75))continue;
   roadLabels.push(q);
   const label='R-'+String(1000+Math.floor(ctx.roadNetwork.random(edge.i,edge.j,90+edge.dir)*9000));
   g.font='bold 11px system-ui';g.fillStyle='#e8d6a2';g.strokeStyle='#51452e';g.lineWidth=1.5;
   g.fillRect(q[0]-22,q[1]-9,44,15);g.strokeRect(q[0]-22,q[1]-9,44,15);
   g.fillStyle='#403b29';g.textAlign='center';g.fillText(label,q[0]+1,q[1]+2);g.textAlign='left';
  }
  function pin(x,z,color,label) {
   const p=project(x,z);g.fillStyle=color;g.strokeStyle='#483d2d';g.lineWidth=1.5;
   g.beginPath();g.arc(p[0],p[1],5,0,Math.PI*2);g.fill();g.stroke();
   if(label){g.font='bold 13px system-ui';g.lineWidth=3;g.strokeStyle='#e1d6b6';g.strokeText(label,p[0]+8,p[1]-5);g.fillStyle='#293a2a';g.fillText(label,p[0]+8,p[1]-5)}
  }
  const rv=ctx.getRV();pin(rv.x,rv.z,'#d69e43','RV');
  for(const item of ctx.getCampItems())pin(item.x,item.z,'#9b5838','Camp');
  for(const shop of ctx.getWorkshops())pin(shop.x,shop.z,'#8d5c3c','Service');
  for(const m of mapView.marks)pin(m.x,m.z,'#b75f3b',m.name);
  const wp=ctx.getWaypoint();if(wp)pin(wp.x,wp.z,'#e6ae3f','Waypoint');
  const me=ctx.getPlayerPosition(),p=project(me.x,me.z);pin(me.x,me.z,'#344b39','You');
  // Printed north arrow and distance bar.
  g.save();g.fillStyle='#f1e8cb';g.strokeStyle='#334331';g.lineWidth=1.5;
  g.beginPath();g.moveTo(w-27,28);g.lineTo(w-35,49);g.lineTo(w-27,44);g.lineTo(w-19,49);g.closePath();g.fill();g.stroke();
  g.font='bold 13px system-ui';g.textAlign='center';g.fillText('N',w-27,23);
  const meters=mapView.zoom>12?100:mapView.zoom>4?250:1000,bar=meters*w*mapView.zoom/(extent*2);
  g.fillStyle='#27372a';g.fillRect(12,h-36,Math.max(70,bar+22),25);
  g.strokeStyle='#f1e8cb';g.beginPath();g.moveTo(22,h-21);g.lineTo(22+bar,h-21);g.stroke();
  g.fillStyle='#f1e8cb';g.font='11px system-ui';g.textAlign='left';g.fillText(meters>=1000?'1 km':meters+' m',22,h-25);g.restore();
  const list=$('mapMarks');if(list)list.textContent=mapView.marks.length+' saved markers';
 }
 function mapEventPoint(e) {
  const r=mapCanvas.getBoundingClientRect();
  return [(e.clientX-r.left)*mapCanvas.width/r.width,(e.clientY-r.top)*mapCanvas.height/r.height];
 }
 function openMap() {
  const pos=ctx.getPlayerPosition();mapView.x=pos.x;mapView.z=pos.z;mapView.zoom=1;
  openPanel('map','Trail map','Wildland atlas',
   '<p>Click to place a waypoint. Shift-click to save a marker. Drag to pan and scroll to zoom.</p>'+
   '<div style="background:#e1d5b1;padding:10px 10px 7px;border-radius:3px;box-shadow:0 3px 12px #0006;color:#384332"><div style="display:flex;justify-content:space-between;font:700 11px Georgia,serif;letter-spacing:2px;padding:0 2px 8px"><span>WILDLAND · TOPOGRAPHIC SURVEY</span><span>TOP VIEW</span></div><canvas id="paperMap" width="820" height="480" style="display:block;width:100%;height:auto;border:3px solid #b9a77f;border-radius:1px;touch-action:none;cursor:crosshair"></canvas><div style="font:10px Georgia,serif;letter-spacing:1px;padding:6px 2px 0">GREEN · FOREST &nbsp; / &nbsp; BLUE · WATER &nbsp; / &nbsp; TAN · TRAIL &nbsp; / &nbsp; GOLD · PAVED ROAD</div></div>'+
   '<div class="row" style="margin-top:12px"><button class="btn" id="mapStyle">Terrain colors</button><button class="btn" id="mapFly">Fly view</button><button class="btn" id="mapCenter">World overview</button><button class="btn" id="mapClear">Clear waypoint</button><button class="btn" id="mapClearMarks">Clear markers</button></div>'+
   '<p id="mapMarks"></p>');
  mapCanvas=$('paperMap');drawPaperMap();
  mapCanvas.onpointerdown=e=>{const p=mapEventPoint(e);mapDrag={p,x:mapView.x,z:mapView.z,moved:false};mapCanvas.setPointerCapture(e.pointerId)};
  mapCanvas.onpointermove=e=>{
   if(!mapDrag)return;const p=mapEventPoint(e),dx=p[0]-mapDrag.p[0],dy=p[1]-mapDrag.p[1];
   if(Math.hypot(dx,dy)>5)mapDrag.moved=true;
   if(mapDrag.moved){const scale=mapCanvas.width/(extent*2/mapView.zoom);mapView.x=mapDrag.x-dx/scale;mapView.z=mapDrag.z-dy/scale;drawPaperMap()}
  };
  mapCanvas.onpointerup=e=>{
   if(!mapDrag)return;
   if(!mapDrag.moved){
    const [x,z]=unproject(...mapEventPoint(e));
    if(e.shiftKey){mapView.marks.push({x,z,name:'Mark '+(mapView.marks.length+1)})}
    else{ctx.setWaypoint({x,z});toast('Waypoint placed')}
    drawPaperMap();
   }
   mapDrag=null;
  };
  mapCanvas.onpointercancel=()=>mapDrag=null;
  mapCanvas.onwheel=e=>{
   e.preventDefault();const p=mapEventPoint(e),before=unproject(...p);
   mapView.zoom=Math.max(1,Math.min(32,mapView.zoom*Math.exp(-e.deltaY*.0015)));
   const after=unproject(...p);mapView.x+=before[0]-after[0];mapView.z+=before[1]-after[1];drawPaperMap();
  };
  $('mapStyle').onclick=()=>{
   mapStyle=mapStyle==='aerial'?'terrain':'aerial';
   $('mapStyle').textContent=mapStyle==='aerial'?'Terrain colors':'Aerial colors';
   refreshTerrain();drawPaperMap();
  };
  $('mapFly').onclick=()=>{const p=ctx.getPlayerPosition();mapView.x=p.x;mapView.z=p.z;mapView.zoom=12;mapStyle='aerial';$('mapStyle').textContent='Terrain colors';refreshTerrain();drawPaperMap()};
  $('mapCenter').onclick=()=>{const p=ctx.getPlayerPosition();mapView.x=p.x;mapView.z=p.z;mapView.zoom=1;drawPaperMap()};
  $('mapClear').onclick=()=>{ctx.setWaypoint(null);drawPaperMap()};
  $('mapClearMarks').onclick=()=>{mapView.marks=[];drawPaperMap()};
 }
 function makeSky() {
  // Linear high dynamic range panorama used for reflections and the sky shader.
  const w=256,h=128,data=new Float32Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const v=y/(h-1),u=x/w,up=Math.max(0,Math.sin((v-.5)*Math.PI));
   const sun=Math.exp(-((u-.68)**2/.00028+(v-.61)**2/.00018))*12;
   const cloud=Math.max(0,ctx.mapNoise(u*14,v*14)-.48)*.6*up;
   const i=(y*w+x)*4;
   data[i]=.48*(1-up)+.10*up+sun+cloud;
   data[i+1]=.57*(1-up)+.24*up+sun*.77+cloud;
   data[i+2]=.64*(1-up)+.44*up+sun*.45+cloud;
   data[i+3]=1;
  }
  const tex=new THREE.DataTexture(data,w,h,THREE.RGBAFormat,THREE.FloatType);
  tex.colorSpace=THREE.LinearSRGBColorSpace;tex.mapping=THREE.EquirectangularReflectionMapping;
  tex.needsUpdate=true;tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearFilter;
  skyUniforms.uHdri.value=tex;skyUniforms.uHdriMix.value=.32;
  // Linear HDR night panorama with a textured galactic band.
  const nw=256,nh=128,nightData=new Uint16Array(nw*nh*4),half=THREE.DataUtils.toHalfFloat;
  for(let y=0;y<nh;y++)for(let x=0;x<nw;x++){
   const lat=((y+.5)/nh-.5)*Math.PI,lon=((x+.5)/nw-.5)*Math.PI*2;
   const dy=Math.sin(lat),dx=Math.cos(lat)*Math.cos(lon),dz=Math.cos(lat)*Math.sin(lon);
   const band=Math.exp(-Math.abs(dx*.38+dy*.83-dz*.40)*9);
   const cloud=ctx.mapNoise(dx*10+dz*4,dy*10-dz*3);
   const dust=Math.pow(Math.max(0,cloud-.29)*1.9,2)*band;
   const horizon=Math.exp(-Math.abs(dy)*10),k=(y*nw+x)*4;
   const rgb=[.009+.025*horizon+dust*.22,.015+.034*horizon+dust*.36,.037+.052*horizon+dust*.65];
   for(let c=0;c<3;c++)nightData[k+c]=half(rgb[c]);nightData[k+3]=half(1);
  }
  const nightTex=new THREE.DataTexture(nightData,nw,nh,THREE.RGBAFormat,THREE.HalfFloatType);
  nightTex.mapping=THREE.EquirectangularReflectionMapping;nightTex.colorSpace=THREE.LinearSRGBColorSpace;
  nightTex.minFilter=nightTex.magFilter=THREE.LinearFilter;nightTex.needsUpdate=true;
  skyUniforms.uNightHdri.value=nightTex;skyUniforms.uNightReady.value=1;
  try{
   const pmrem=new THREE.PMREMGenerator(renderer);
   dayEnvironment=pmrem.fromEquirectangular(tex);nightEnvironment=pmrem.fromEquirectangular(nightTex);
   scene.environment=dayEnvironment.texture;scene.environmentIntensity=.48;pmrem.dispose();
  }catch{}
 }
 function updateSky(night){
  if(!dayEnvironment||!nightEnvironment)return;
  if(!nightActive&&night>.68){nightActive=true;scene.environment=nightEnvironment.texture}
  else if(nightActive&&night<.35){nightActive=false;scene.environment=dayEnvironment.texture}
  scene.environmentIntensity=.48;

 }
 return {say,openMap,openSettings,bindPeer,setRoster,voiceTick,clearVoice,makeSky,updateSky,settings};
};
