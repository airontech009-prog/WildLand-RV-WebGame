// Regenerate the original procedural ambience loops bundled with the game.
// Run with Node.js from the project directory.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
class Param {setTargetAtTime(){} setValueAtTime(){} exponentialRampToValueAtTime(){}}
class Node {
 constructor(){for(const k of ['gain','frequency','Q','pan','delayTime'])this[k]=new Param()}
 connect(n){return n} disconnect(){} start(){} stop(){}
}
const buffers=[];
class AudioContext {
 constructor(){this.currentTime=0;this.state='running';this.destination=new Node()}
 createGain(){return new Node()} createDelay(){return new Node()}
 createOscillator(){return new Node()} createBiquadFilter(){return new Node()}
 createStereoPanner(){return new Node()} createBufferSource(){return new Node()}
 createBuffer(ch,n,sr){
  const a=new Float32Array(n),b={duration:n/sr,sampleRate:sr,getChannelData:()=>a};
  buffers.push({a,sr});return b;
 }
 resume(){return Promise.resolve()}
}
const env={AudioContext,console,localStorage:{getItem:()=>null,setItem:()=>{}},setInterval:()=>0,addEventListener:()=>{}};
env.window=env;vm.createContext(env);
vm.runInContext(fs.readFileSync(path.join(__dirname,'wildland_audio.js'),'utf8'),env);
env.WildlandAudio.start('game');
const names=['wind','rain','fire','insects','birds','water','tire'];
if(buffers.length!==names.length)throw Error('Unexpected buffer count');
const dir=__dirname;fs.mkdirSync(dir,{recursive:true});
for(let k=0;k<names.length;k++){
 const {a,sr}=buffers[k],b=Buffer.alloc(44+a.length*2);
 b.write('RIFF',0);b.writeUInt32LE(36+a.length*2,4);b.write('WAVEfmt ',8);
 b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
 b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
 b.write('data',36);b.writeUInt32LE(a.length*2,40);
 for(let i=0;i<a.length;i++)b.writeInt16LE(Math.round(Math.max(-1,Math.min(1,a[i]))*32767),44+i*2);
 fs.writeFileSync(path.join(dir,names[k]+'.wav'),b);
}
console.log('Generated',names.length,'original ambience loops');
