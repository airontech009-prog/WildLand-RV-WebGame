/* Shaded relief and road traces shared by the atlas and the minimap. */
(function(root){
 'use strict';
 const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
 const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};
 const mix=(a,b,t)=>a+(b-a)*t;
 function grain(x,z){
  let h=Math.imul(x|0,374761393)^Math.imul(z|0,668265263);
  h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;
 }
 function render(bounds,w,h,getHeight,noise,style='aerial'){
  const {x0,z0,x1,z1}=bounds,c=document.createElement('canvas');c.width=w;c.height=h;
  const g=c.getContext('2d'),im=g.createImageData(w,h);
  const nx=Math.min(240,Math.max(32,Math.round(w/3))),nz=Math.min(150,Math.max(32,Math.round(h/3)));
  const sx=(x1-x0)/nx,sz=(z1-z0)/nz,stride=nx+1,hs=new Float32Array(stride*(nz+1)),veg=new Float32Array(hs.length);
  for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
   const x=x0+i*sx,z=z0+j*sz,k=j*stride+i;
   hs[k]=getHeight(x,z);veg[k]=noise(x*.009,z*.009);
  }
  const colors=new Float32Array(hs.length*3);
  for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
   const k=j*stride+i,e=hs[k],v=veg[k];
   const dx=(hs[j*stride+Math.min(nx,i+1)]-hs[j*stride+Math.max(0,i-1)])/(sx*(i>0&&i<nx?2:1));
   const dz=(hs[Math.min(nz,j+1)*stride+i]-hs[Math.max(0,j-1)*stride+i])/(sz*(j>0&&j<nz?2:1));
   const slope=Math.hypot(dx,dz),light=clamp((.78+dx*.43+dz*.50)/Math.sqrt(1+dx*dx+dz*dz),.16,1.25);
   const shade=.49+.66*light;
   // Elevation and vegetation follow the colors of the terrain material.
   const cover=clamp((v-.5)*.85+.5);
   let rgb=[mix(48,129,cover),mix(79,151,cover),mix(48,91,cover)];
   if(style==='terrain')rgb=[mix(79,143,v),mix(105,158,v),mix(65,99,v)];
   const rock=Math.max(smooth(.28,.85,slope)*.90,smooth(190,340,e)*.88);
   const snow=smooth(365,525,e)*mix(.95,.50,smooth(.75,1.5,slope));
   const rockRgb=[132,123,105],snowRgb=[205,213,204];
   for(let q=0;q<3;q++)colors[k*3+q]=mix(mix(rgb[q],rockRgb[q],rock),snowRgb[q],snow)*shade;
  }
  for(let py=0;py<h;py++)for(let px=0;px<w;px++){
   const fx=px/w*nx,fz=py/h*nz,i=Math.min(nx-1,Math.floor(fx)),j=Math.min(nz-1,Math.floor(fz));
   const u=fx-i,v=fz-j,k=(j*stride+i)*3,k2=k+stride*3;
   const wx=x0+px/w*(x1-x0),wz=z0+py/h*(z1-z0);
   const fine=grain(Math.floor(wx/Math.max(1,(x1-x0)/w)),Math.floor(wz/Math.max(1,(z1-z0)/h)));
   const canopy=grain(Math.floor(wx/7),Math.floor(wz/7));
   // Fine canopy grain and elevation contours survive printing at atlas scale.
   const elevation=mix(mix(hs[k/3],hs[k/3+1],u),mix(hs[k2/3],hs[k2/3+1],u),v);
   const phase=elevation/25,dist=Math.abs(phase-Math.round(phase));
   const contour=1-smooth(0,.065,dist);
   const forest=1-smooth(95,155,elevation);
   const stipple= fine<.28?-.15:fine>.77?.12:0;
   const texture=1+(fine-.5)*.14+(canopy-.5)*.12+stipple*forest-contour*.105;
   const n=(py*w+px)*4;
   for(let q=0;q<3;q++)im.data[n+q]=clamp(mix(mix(colors[k+q],colors[k+3+q],u),mix(colors[k2+q],colors[k2+3+q],u),v)*texture,0,255);
   im.data[n+3]=255;
  }
  g.putImageData(im,0,0);return c;
 }
 function drawRoads(g,bounds,project,network,scale){
  const edges=network.edgesInBounds(bounds.x0,bounds.z0,bounds.x1,bounds.z1);
  g.lineJoin='round';g.lineCap='round';
  function trace(e){
   g.beginPath();e.samples.forEach((p,i)=>{const q=project(p.x,p.z);if(i)g.lineTo(q[0],q[1]);else g.moveTo(q[0],q[1])});g.stroke();
  }
  // Draw all casings first so junctions connect cleanly.
  for(const paved of [false,true]){
   const list=edges.filter(e=>e.paved===paved);
   g.strokeStyle=paved?'#514633':'#65533b';g.lineWidth=Math.max(paved?4.5:2.5,10*scale);
   list.forEach(trace);
   g.strokeStyle=paved?'#dfb968':'#bca478';g.lineWidth=Math.max(paved?2.8:1.5,7.2*scale);
   list.forEach(trace);
   if(paved&&scale>.16){
    g.strokeStyle='#ddc584';g.lineWidth=Math.max(1,scale*.65);g.setLineDash([Math.max(2,scale*3),Math.max(3,scale*6)]);
    list.forEach(trace);g.setLineDash([]);
   }
  }
 }
 root.WildlandCartography={render,drawRoads};
})(globalThis);
