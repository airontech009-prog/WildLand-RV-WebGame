/* Original procedural music and positional wilderness sound. No remote media. */
(function(root){
 'use strict';
 const defaults={master:.75,music:.34,ambience:.70,effects:.65};
 let options={...defaults};
 try{options={...options,...JSON.parse(localStorage.getItem('wildlandSoundSettings')||'{}')}}catch{}
 let ctx=null,master,ambBus,musicBus,fxBus,mode='',timer=0,next=0,step=0,radio=0,radioPower=true,menuVolume=1;
 let layers={},seed=92841,engine,engineGain,engineFilter,delay,feedback,radioLevel=0,nextStep=0,ambienceLoading=false;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
 function gain(v=0){const g=ctx.createGain();g.gain.value=v;return g}
 function target(param,v,t=.18){param.setTargetAtTime(Math.max(0,v),ctx.currentTime,t)}
 function preferences(){return {...options}}
 function setOptions(v){for(const k in defaults)if(Number.isFinite(Number(v[k])))options[k]=clamp(Number(v[k]));
  try{localStorage.setItem('wildlandSoundSettings',JSON.stringify(options))}catch{}
  if(ctx)mixBuses();
 }
 function mixBuses(){
  target(master.gain,options.master,.08);target(ambBus.gain,options.ambience);
  target(musicBus.gain,options.music*(mode==='menu'?menuVolume:mode==='game'&&radio&&radioPower?radioLevel:0));
  target(fxBus.gain,options.effects);
 }
 function buffer(seconds,fill){
  const sr=22050,b=ctx.createBuffer(1,Math.floor(sr*seconds),sr),a=b.getChannelData(0);
  fill(a,sr);
  // A short crossfade keeps looping noise beds free of hard boundaries.
  const n=Math.floor(sr*.06);
  for(let i=0;i<n;i++){const t=i/n;a[i]=a[a.length-n+i]*(1-t)+a[i]*t}
  return b;
 }
 function addEvent(a,sr,at,dur,fn){
  const start=Math.floor(at*sr),n=Math.floor(dur*sr);
  for(let j=0;j<n&&start+j<a.length;j++)a[start+j]+=fn(j/sr,j/n);
 }
 function makeBuffers(){
  const wind=buffer(10,(a,sr)=>{
   let low=0,mid=0;for(let i=0;i<a.length;i++){const n=random()*2-1;low=.993*low+.007*n;mid=.86*mid+.14*n;
    const swell=.65+.20*Math.sin(i/sr*1.7)+.15*Math.sin(i/sr*.71);a[i]=(low*2.4+mid*.22)*swell}
  });
  const rain=buffer(8,(a)=>{let lo=0;for(let i=0;i<a.length;i++){let n=random()*2-1;lo=.65*lo+.35*n;a[i]=(n-lo)*.32}});
  const fire=buffer(13,(a,sr)=>{
   let low=0;for(let i=0;i<a.length;i++){const n=random()*2-1;low=.965*low+.035*n;a[i]=low*.26}
   // Clusters of short, irregular snaps with a woody resonant tail.
   for(let i=0;i<115;i++){
    const at=random()*12.85,base=650+random()*2300,amount=.07+random()**2*.30;
    for(let j=0;j<1+Math.floor(random()*4);j++){
     const start=at+j*(.009+random()*.032),dur=.012+random()**2*.09,phase=random()*6.28;
     let last=0;
     addEvent(a,sr,start,dur,(t,u)=>{
      const n=random()*2-1;last=last*.45+n*.55;
      return amount*Math.min(1,t/.0012)*Math.exp(-u*6)*(last*.72+Math.sin(phase+6.283*base*t)*.30);
     });
    }
   }
   for(let i=0;i<9;i++){
    let phase=random()*6.28;
    addEvent(a,sr,random()*12.7,.07+random()*.08,(t,u)=>.16*Math.exp(-u*7)*Math.sin(phase+6.283*(180*t+170*t*t)));
   }
  });
  const insects=buffer(14,(a,sr)=>{
   for(let voice=0;voice<3;voice++){
    const f=3450+voice*420+random()*160,period=.45+random()*.27;
    for(let at=random()*.4;at<13.7;at+=period*(.88+random()*.24)){
     const pulses=3+Math.floor(random()*3);
     for(let k=0;k<pulses;k++){
      const phase=random()*.3;
      addEvent(a,sr,at+k*.032,.024,(t,u)=>.055/(1+voice*.7)*Math.sin(Math.PI*u)**2*
       Math.sin(6.283*(f*t+65*t*t)+phase));
     }
    }
   }
  });
  const birds=buffer(18,(a,sr)=>{
   for(let at=.3;at<17;at+=.8+random()*2.2){
    const base=1550+random()*1500;
    for(let k=0;k<2+Math.floor(random()*3);k++){
     const f=base+k*120;
     addEvent(a,sr,at+k*.13,.11+random()*.08,(t,u)=>.045*Math.sin(Math.PI*u)**2*
      Math.sin(6.283*(f*t+370*t*t)+.7*Math.sin(t*90)));
    }
   }
  });
  const water=buffer(12,(a,sr)=>{
   let low=0,mid=0;for(let i=0;i<a.length;i++){let n=random()*2-1;low=.975*low+.025*n;mid=.78*mid+.22*n;
    const t=i/sr,w=.5+.24*Math.sin(t*2.5)+.24*Math.sin(t*.9);a[i]=(low*.9+mid*.19)*w*w}
  });
  const tire=buffer(8,(a,sr)=>{
   let lo=0,mid=0;for(let i=0;i<a.length;i++){
    const n=random()*2-1;lo=.93*lo+.07*n;mid=.55*mid+.45*n;
    const t=i/sr;a[i]=(lo*.6+mid*.32)*(.7+.12*Math.sin(t*39)+.14*Math.sin(t*17));
   }
  });
  return {wind,rain,fire,insects,birds,water,tire};
 }
 function init(){
  if(ctx)return true;
  const AC=root.AudioContext||root.webkitAudioContext;if(!AC)return false;
  try{
   ctx=new AC();master=gain();master.connect(ctx.destination);
   ambBus=gain();musicBus=gain();fxBus=gain();ambBus.connect(master);musicBus.connect(master);fxBus.connect(master);
   delay=ctx.createDelay(1);delay.delayTime.value=.31;feedback=gain(.22);delay.connect(feedback).connect(delay);
   const wet=gain(.20);delay.connect(wet).connect(musicBus);
   timer=setInterval(schedule,160);return true;
  }catch(e){console.warn('Wildland audio unavailable',e);return false}
 }
 function attachAmbience(buffers){
  if(engine)return;
   for(const [name,b] of Object.entries(buffers)){
    const src=ctx.createBufferSource();src.buffer=b;src.loop=true;
    const g=gain(),pan=ctx.createStereoPanner?ctx.createStereoPanner():null;
    if(pan)src.connect(g).connect(pan).connect(ambBus);else src.connect(g).connect(ambBus);
    src.start(0,random()*b.duration);layers[name]={g,pan,src};
   }
   engine=ctx.createOscillator();engine.type='sawtooth';engine.frequency.value=39;
   engineGain=gain();engineFilter=ctx.createBiquadFilter();engineFilter.type='lowpass';engineFilter.frequency.value=145;
   engine.connect(engineFilter).connect(engineGain).connect(fxBus);engine.start();
 }
 function initAmbience(){
  if(engine||ambienceLoading)return;
  if(!root.fetch){attachAmbience(makeBuffers());return}
  ambienceLoading=true;
  const names=['wind','rain','fire','insects','birds','water','tire'];
  Promise.all(names.map(async name=>{
   const r=await root.fetch('./'+name+'.wav');
   if(!r.ok)throw Error('Audio file unavailable');
   return [name,await ctx.decodeAudioData(await r.arrayBuffer())];
  })).then(pairs=>attachAmbience(Object.fromEntries(pairs)))
   .catch(()=>attachAmbience(makeBuffers()))
   .finally(()=>{ambienceLoading=false});
 }
 function start(which='game'){
  if(!init())return;
  if(which==='game')initAmbience();
  if(mode!==which){mode=which;next=ctx.currentTime+.12;step=0;mixBuses()}
  if(ctx.state==='suspended')ctx.resume().catch(()=>{});
 }
 function stop(){
  mode='';if(!ctx)return;mixBuses();
  for(const l of Object.values(layers))target(l.g.gain,0,.08);
  if(engineGain)target(engineGain.gain,0,.08);
 }
 function setMenuVolume(v){menuVolume=clamp(v);if(ctx)mixBuses()}
 // Three original, slowly evolving arrangements. Radio uses a wall-clock grid
 // so clients tuned to the same station follow the same beat approximately.
 const arrangements=[
  {beat:.52,chords:[[45,52,59,64],[41,48,55,62],[48,55,62,67],[43,50,57,62]],arp:[0,2,1,3,2,1,3,2]},
  {beat:.43,chords:[[50,57,64,69],[46,53,60,65],[53,60,67,72],[48,55,62,67]],arp:[0,1,3,2,1,2,3,1]},
  {beat:.65,chords:[[40,47,54,59],[43,50,57,62],[45,52,59,64],[38,45,52,57]],arp:[0,2,3,1,2,0,1,3]}
 ];
 const hz=n=>440*Math.pow(2,(n-69)/12);
 function note(n,t,d,vol,type='sine',bus=musicBus,radioTone=false){
  const osc=ctx.createOscillator(),env=gain(),filter=ctx.createBiquadFilter();
  osc.type=type;osc.frequency.value=hz(n);
  filter.type='lowpass';filter.frequency.value=radioTone?1450:3400;
  const p=env.gain;p.setValueAtTime(.0001,t);p.exponentialRampToValueAtTime(Math.max(.0002,vol),t+.035);
  p.exponentialRampToValueAtTime(.0001,t+d);
  osc.connect(filter).connect(env).connect(bus);
  if(bus===musicBus)env.connect(delay);
  osc.start(t);osc.stop(t+d+.02);
  osc.onended=()=>{osc.disconnect();filter.disconnect();env.disconnect()};
 }
 function schedule(){
  if(!ctx||ctx.state!=='running'||!mode||mode==='game'&&(!radio||!radioPower))return;
  const station=mode==='menu'?0:clamp(radio,1,3)-1,a=arrangements[station],now=ctx.currentTime;
  if(next<now-.1){next=now+.04;step=0}
  if(mode==='game'&&step===0)step=Math.floor(Date.now()/1000/a.beat)%64;
  while(next<now+.38){
   const chord=a.chords[Math.floor(step/16)%4],i=step%16,radioTone=mode==='game';
   if(i===0||i===8)note(chord[0]-12,next,a.beat*3,.14,'sine',musicBus,radioTone);
   if(i===0)for(const n of chord.slice(1))note(n-12,next,a.beat*7,.031,'triangle',musicBus,radioTone);
   if(i%2===0)note(chord[a.arp[(i/2)%8]]+12,next,a.beat*1.8,.05,'sine',musicBus,radioTone);
   if(i===5||i===13)note(chord[2]+12,next,a.beat*1.3,.022,'triangle',musicBus,radioTone);
   next+=a.beat;step=(step+1)%64;
  }
 }
 function update(s={}){
  if(!ctx||mode!=='game'||!engine)return;
  const oldRadio=radio,oldPower=radioPower;radioLevel=clamp(s.radioLevel??1);
  radio=Number(s.radio)||0;radioPower=s.radioPower!==false;
  if(oldRadio!==radio||oldPower!==radioPower){step=0;next=ctx.currentTime+.08;mixBuses()}
  target(musicBus.gain,options.music*(radio&&radioPower?radioLevel:0),.22);
  const night=clamp(s.night||0),wet=clamp(s.rain||0),inside=!!s.inside,driving=!!s.driving;
  const wind=clamp(s.wind??.2),shelter=inside?.30:1,shore=clamp(s.shore||0),high=clamp(s.highland||0);
  const forest=clamp(s.forest??.7);
  const levels={wind:(.12+wind*.40+high*.22)*shelter,rain:wet*.40*shelter,
   insects:night*(1-wet*.75)*(1-high*.65)*(.45+forest*.55)*.62*shelter,
   birds:(1-night)*(1-wet*.65)*(1-high*.6)*(.25+forest*.75)*.48*shelter,
   water:shore*.55*shelter,fire:clamp(s.fire||0)*.95,
   tire:driving?clamp(Math.abs(s.speed||0)/16)*.58:0};
  for(const k in levels)target(layers[k].g.gain,levels[k],.26);
  if(layers.fire.pan)targetPan(layers.fire.pan.pan,clamp(s.firePan||0,-1,1));
  const speed=Math.abs(s.speed||0);
  const now=ctx.currentTime;
  if(s.walk>.1&&!driving&&now>=nextStep){
   footstep(s.ground);nextStep=now+(s.walk>3?.28:.48);
  }else if(!s.walk)nextStep=now;

  target(engine.frequency,36+speed*3.2,.12);
  target(engineFilter.frequency,110+speed*5,.18);
  target(engineGain.gain,driving?.052:inside&&s.running?.018:0,.18);
 }
 function footstep(ground){
  const t=ctx.currentTime,src=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=gain();
  src.buffer=layers.rain.src.buffer;f.type='lowpass';
  f.frequency.value=ground==='gravel'?2500:ground==='wood'?680:ground==='mud'?450:1200;
  f.Q.value=.65;const a=g.gain;a.setValueAtTime(.0001,t);
  a.exponentialRampToValueAtTime(ground==='gravel'?.72:.52,t+.012);
  a.exponentialRampToValueAtTime(.0001,t+.14);
  src.connect(f).connect(g).connect(fxBus);src.start(t,random()*(src.buffer.duration-.2),.16);
  src.onended=()=>{src.disconnect();f.disconnect();g.disconnect()};
 }
 function targetPan(p,v){p.setTargetAtTime(v,ctx.currentTime,.15)}
 function ui(kind='hover'){
  if(!ctx)return;
  const n=kind==='select'?79:kind==='back'?62:72;
  note(n,ctx.currentTime+.005,kind==='hover'?.09:.17,.045,'sine',fxBus);
 }
 function blip(freq=100,duration=.12,vol=.04){
  if(!ctx)return;const t=ctx.currentTime,o=ctx.createOscillator(),g=gain();
  o.type='triangle';o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(Math.max(20,freq*.65),t+duration);
  g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+duration);
  o.connect(g).connect(fxBus);o.start(t);o.stop(t+duration+.02);o.onended=()=>{o.disconnect();g.disconnect()};
 }
 root.WildlandAudio={start,stop,update,ui,blip,preferences,setOptions,setMenuVolume};
 if(typeof window!=='undefined')window.addEventListener('pagehide',stop);
})(globalThis);
