// App shell: offline start, install hint, and saving backups through the share sheet.
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(e=>console.warn(e));
window.claude={use:async n=>n!=='downloads'?null:{async save({filename,data}){
  const f=new File([data],filename,{type:'application/json'});
  if(/iPhone|iPad|Android/.test(navigator.userAgent)&&navigator.canShare?.({files:[f]}))try{return await navigator.share({files:[f]})}catch(e){if(e.name==='AbortError')throw Object.assign(Error('declined'),{code:'declined'});if(e.name!=='NotAllowedError')throw e}
  const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}}};
{const b=document.getElementById('inst'),ios=/iPhone|iPad/.test(navigator.userAgent)||(/Mac/.test(navigator.platform)&&navigator.maxTouchPoints>1);
let seen=null;try{seen=localStorage.getItem('app.hint')}catch{}
b.hidden=!ios||navigator.standalone===true||!!seen;b.querySelector('button').onclick=()=>{b.hidden=true;try{localStorage.setItem('app.hint','1')}catch{}}}
