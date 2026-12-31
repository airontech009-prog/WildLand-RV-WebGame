/* Deterministic, shared road network for terrain, driving and the atlas. */
(function(root){
 'use strict';
 const spacing=1500, bin=256, cap=250, nodeCache=new Map(), edgeCache=new Map(), binCache=new Map();
 function rand(x,z,s=0){
  let n=Math.imul(x|0,374761393)^Math.imul(z|0,668265263)^Math.imul(s+19,1274126177);
  n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;
 }
 function node(i,j){
  const key=i+','+j;if(nodeCache.has(key))return nodeCache.get(key);
  let p={x:i*spacing+(rand(i,j,1)-.5)*spacing*.80,z:j*spacing-700+(rand(i,j,2)-.5)*spacing*.80};
  if(i===0&&j===0)p={x:0,z:-700};
  if(i===0&&j===1)p={x:65,z:800};
  nodeCache.set(key,p);return p;
 }
 function parent(i,j){
  if(!i&&!j)return null;
  if(!i)return [i,j-Math.sign(j)];
  if(!j)return [i-Math.sign(i),j];
  return rand(i,j,3)<.5?[i-Math.sign(i),j]:[i,j-Math.sign(j)];
 }
 function pointsTo(i,j,a,b){const p=parent(i,j);return p&&p[0]===a&&p[1]===b}
 // Each cell owns its east and south links and at most one diagonal.
 const dirs=[[1,0],[0,1],[1,1],[1,-1]];
 function linked(i,j,dir){
  const d=dirs[dir];
  if(dir<2)return !!(pointsTo(i,j,i+d[0],j+d[1])||pointsTo(i+d[0],j+d[1],i,j)||rand(i,j,10+dir)<.24);
  const cellJ=dir===2?j:j-1;
  return rand(i,cellJ,14)<.08&&((rand(i,cellJ,15)<.5)===(dir===2));
 }
 const tangentCache=new Map();
 function outward(i,j,di,dj){
  const key=[i,j,di,dj].join(',');if(tangentCache.has(key))return tangentCache.get(key);
  const a=node(i,j),b=node(i+di,j+dj),len=Math.hypot(b.x-a.x,b.z-a.z);
  const ux=(b.x-a.x)/len,uz=(b.z-a.z)/len;
  let vx=ux,vz=uz,best=-.38,partner=null;
  for(let d=0;d<dirs.length;d++)for(const sign of [-1,1]){
   const d0=dirs[d][0]*sign,d1=dirs[d][1]*sign;
   if(d0===di&&d1===dj)continue;
   const ei=sign>0?i:i+d0,ej=sign>0?j:j+d1;
   if(!linked(ei,ej,d))continue;
   const n=node(i+d0,j+d1),l=Math.hypot(n.x-a.x,n.z-a.z);
   const x=(n.x-a.x)/l,z=(n.z-a.z)/l,dot=ux*x+uz*z;
   if(dot<best){best=dot;partner=[x,z]}
  }
  if(partner){
   vx=ux-partner[0];vz=uz-partner[1];const l=Math.hypot(vx,vz);vx/=l;vz/=l;
  }
  const v=[vx,vz];tangentCache.set(key,v);return v;
 }
 function edge(i,j,dir){
  const key=i+','+j+','+dir;if(edgeCache.has(key))return edgeCache.get(key);
  const d=dirs[dir],a=node(i,j),b=node(i+d[0],j+d[1]);
  if(!linked(i,j,dir)){edgeCache.set(key,null);return null}
  const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz),nx=-dz/len,nz=dx/len;
  const u=outward(i,j,d[0],d[1]),v=outward(i+d[0],j+d[1],-d[0],-d[1]);
  const m0=[u[0]*len*.88,u[1]*len*.88],m1=[-v[0]*len*.88,-v[1]*len*.88];
  const bend=(rand(i,j,20+dir)-.5)*.20;
  function at(t){
   // Keep the starting trail beside the campsite.
   if(i===0&&j===0&&dir===1){
    const wave=len*(.018*Math.sin(Math.PI*t)+.012*Math.sin(2*Math.PI*t)+.055*(Math.sin(2*Math.PI*t)-.209*Math.sin(Math.PI*t)));
    const dw=len*((.018-.055*.209)*Math.PI*Math.cos(Math.PI*t)+(.012+.055)*2*Math.PI*Math.cos(2*Math.PI*t));
    const tx=dx+nx*dw,tz=dz+nz*dw,m=Math.hypot(tx,tz);
    return {x:a.x+dx*t+nx*wave,z:a.z+dz*t+nz*wave,tx:tx/m,tz:tz/m};
   }
   const t2=t*t,t3=t2*t,h0=2*t3-3*t2+1,h1=t3-2*t2+t,h2=-2*t3+3*t2,h3=t3-t2;
   const wave=len*bend*Math.sin(Math.PI*t)**2;
   const dw=len*bend*Math.PI*Math.sin(2*Math.PI*t);
   const x=h0*a.x+h1*m0[0]+h2*b.x+h3*m1[0]+nx*wave;
   const z=h0*a.z+h1*m0[1]+h2*b.z+h3*m1[1]+nz*wave;
   const tx=(6*t2-6*t)*a.x+(3*t2-4*t+1)*m0[0]+(-6*t2+6*t)*b.x+(3*t2-2*t)*m1[0]+nx*dw;
   const tz=(6*t2-6*t)*a.z+(3*t2-4*t+1)*m0[1]+(-6*t2+6*t)*b.z+(3*t2-2*t)*m1[1]+nz*dw;
   const m=Math.hypot(tx,tz)||1;return {x,z,tx:tx/m,tz:tz/m};
  }
  const samples=Array.from({length:41},(_,k)=>at(k/40));
  const bounds={minX:Math.min(...samples.map(p=>p.x)),maxX:Math.max(...samples.map(p=>p.x)),
   minZ:Math.min(...samples.map(p=>p.z)),maxZ:Math.max(...samples.map(p=>p.z))};
  const paved=key==='0,0,1'||rand(i,j,80+dir)<.43;
  const e={key,i,j,dir,paved,at,samples,bounds};edgeCache.set(key,e);return e;
 }
 function boxDist(b,x,z){
  const dx=Math.max(b.minX-x,0,x-b.maxX),dz=Math.max(b.minZ-z,0,z-b.maxZ);return dx*dx+dz*dz;
 }
 function edgesInBounds(x0,z0,x1,z1){
  const out=[];
  const i0=Math.floor(x0/spacing)-2,i1=Math.ceil(x1/spacing)+2;
  const j0=Math.floor((z0+700)/spacing)-2,j1=Math.ceil((z1+700)/spacing)+2;
  for(let i=i0;i<=i1;i++)for(let j=j0;j<=j1;j++)for(let d=0;d<4;d++){
   const e=edge(i,j,d);if(!e)continue;const b=e.bounds;
   if(b.maxX>=x0&&b.minX<=x1&&b.maxZ>=z0&&b.minZ<=z1)out.push(e);
  }
  return out;
 }
 function candidates(x,z){
  const ix=Math.floor(x/bin),iz=Math.floor(z/bin),key=ix+','+iz;
  if(!binCache.has(key)){
   const cx=(ix+.5)*bin,cz=(iz+.5)*bin,r=cap+bin;
   binCache.set(key,edgesInBounds(cx-r,cz-r,cx+r,cz+r));
   // Bound memory during long journeys.
   if(binCache.size>2048)binCache.delete(binCache.keys().next().value);
  }
  return binCache.get(key)||[];
 }
 function closestOn(e,x,z,best){
  let hit=null;
  for(let k=0;k<40;k++){
   const a=e.samples[k],b=e.samples[k+1],dx=b.x-a.x,dz=b.z-a.z;
   const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)));
   const xx=a.x+t*dx,zz=a.z+t*dz,d=(xx-x)**2+(zz-z)**2;
   if(d<best){best=d;hit={d,t:(k+t)/40,edge:e}}
  }
  return hit;
 }
 function distance(x,z){
  let best=cap*cap;
  for(const e of candidates(x,z)){
   if(boxDist(e.bounds,x,z)>=best)continue;
   const h=closestOn(e,x,z,best);if(h)best=h.d;
  }
  return Math.sqrt(best);
 }
 function nearby(x,z){
  let best=cap*cap,hit=null;
  for(const e of candidates(x,z)){
   if(boxDist(e.bounds,x,z)>=best)continue;
   const h=closestOn(e,x,z,best);if(h){hit=h;best=h.d}
  }
  return hit?{...hit.edge.at(hit.t),edge:hit.edge,t:hit.t,distance:Math.sqrt(best)}:null;
 }
 function nearest(x,z){
  let best=Infinity,hit=null;
  for(const e of edgesInBounds(x-3000,z-3000,x+3000,z+3000)){
   if(boxDist(e.bounds,x,z)>=best)continue;
   const h=closestOn(e,x,z,best);if(h){hit=h;best=h.d}
  }
  return hit?{...hit.edge.at(hit.t),edge:hit.edge,t:hit.t,distance:Math.sqrt(best)}:null;
 }
 root.WildlandRoads={distance,nearest,nearby,edgesInBounds,random:rand};
})(globalThis);
