(function(root){
 'use strict';
 const names={classic:'Classic Wildland',aero:'Glass Blue',silver:'Glass Silver',violet:'Glass Violet',emerald:'Glass Emerald',amber:'Glass Amber',graphite:'Glass Graphite'};
 const key='wildlandAppearance';
 let current='classic';
 try{const saved=localStorage.getItem(key);if(saved in names)current=saved}catch{}
 function apply(value){
  current=value in names?value:'classic';
  document.documentElement.dataset.wildlandTheme=current;
  try{localStorage.setItem(key,current)}catch{}
  document.querySelectorAll('[data-theme-select]').forEach(e=>e.value=current);
 }
 function options(){return Object.entries(names).map(([v,n])=>'<option value="'+v+'" '+(v===current?'selected':'')+'>'+n+'</option>').join('')}
 function bind(el){if(el){el.innerHTML=options();el.value=current;el.onchange=()=>apply(el.value)}}
 apply(current);
 window.addEventListener('storage',e=>{if(e.key===key&&e.newValue in names)apply(e.newValue)});
 root.WildlandThemes={apply,options,bind,get:()=>current};
 document.addEventListener('DOMContentLoaded',()=>{
  const modal=document.querySelector('#settingsModal .modal');
  if(!modal)return;
  const row=document.createElement('div');row.className='setting-row';
  row.innerHTML='<label for="introTheme">Appearance</label><select id="introTheme" data-theme-select></select>';
  modal.insertBefore(row,modal.querySelector('.modal-actions'));bind(row.querySelector('select'));
 });
})(globalThis);
