{
const $=i=>document.getElementById(i),stage=$('stage'),cv=$('screen'),cx=cv.getContext('2d');
const BITS={b:0,y:1,select:2,start:3,up:4,down:5,left:6,right:7,a:8,x:9,l:10,r:11,l2:12,r2:13,cu:16,cd:17,cl:18,cr:19};
const KEYS={up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight',b:'KeyX',a:'KeyS',y:'KeyZ',x:'KeyA',l:'KeyQ',r:'KeyW',l2:'KeyE',r2:'KeyR',cu:'KeyI',cd:'KeyK',cl:'KeyJ',cr:'KeyL',start:'Enter',select:'ShiftRight'};
const NAMES={up:'Hoch',down:'Runter',left:'Links',right:'Rechts',b:'B',a:'A',y:'Y',x:'X',l:'L',r:'R',l2:'L2, Z (N64)',r2:'R2 (PS1)',cu:'C oben (N64)',cd:'C unten (N64)',cl:'C links (N64)',cr:'C rechts (N64)',start:'Start',select:'Select'};
const PAD={b:0,a:1,y:2,x:3,l:4,r:5,l2:6,r2:7,select:8,start:9,up:12,down:13,left:14,right:15};

// ---------- consoles: which emulator runs them, picture shape, and what their buttons are called
const SYS={snes:{name:'Super Nintendo',tv:4/3,px:8/7,ext:['sfc','smc','fig','swc']},
  ps1:{name:'PlayStation',core:'ps1',big:true,tv:4/3,px:4/3,ext:['cue','bin','img','iso','chd','pbp','exe'],lab:{b:'✕',a:'○',y:'□',x:'△',l:'L1',r:'R1'}},
  n64:{name:'Nintendo 64',core:'n64',big:true,tv:4/3,px:4/3,ext:['z64','n64','v64'],lab:{l2:'Z'},hide:'xy'},
  nes:{name:'NES',core:'nes',tv:4/3,px:16/15,ext:['nes','unf','unif'],hide:'xylr'},
  gb:{name:'Game Boy',core:'gb',tv:10/9,px:10/9,ext:['gb','gbc'],hide:'xylr'},
  gba:{name:'Game Boy Advance',core:'gba',tv:3/2,px:3/2,ext:['gba'],hide:'xy'},
  md:{name:'Mega Drive',core:'md',tv:4/3,px:10/7,ext:['md','gen','smd'],lab:{y:'A',b:'B',a:'C',l:'X',x:'Y',r:'Z',select:'Mode'}},
  sms:{name:'Master System',core:'md',tv:4/3,px:4/3,ext:['sms'],lab:{b:'1',a:'2'},hide:'xylr'},
  gg:{name:'Game Gear',core:'md',tv:4/3,px:10/9,ext:['gg'],lab:{b:'1',a:'2'},hide:'xylr'}};
const extOf=n=>(n.match(/\.([^.\/]+)$/)||[])[1]?.toLowerCase()||'',sysOf=g=>SYS[g?.sys]?g.sys:'snes';

// ---------- settings
const DEF={volume:.8,aspect:'tv',filter:'sharp',region:'0',sprites:'34',padshow:'1',model:'eu',diag:'15',padsize:'big',ps1speed:'auto',ps1pad:'digital',n64gfx:'auto',n64pad:'stick',mute:false,keys:{},pos:{}};
let set={...DEF};try{set={...DEF,...JSON.parse(localStorage.getItem('snes.settings')||'{}')}}catch{}
const saveSet=()=>{try{localStorage.setItem('snes.settings',JSON.stringify(set))}catch{}};
const keyOf=k=>set.keys[k]||KEYS[k];

// ---------- storage: IndexedDB, or memory when the browser refuses it
const mem={games:new Map,sram:new Map,states:new Map};
const dbp=new Promise(r=>{try{const q=indexedDB.open('snes-player',1);
  q.onupgradeneeded=()=>['games','sram','states'].forEach(s=>q.result.createObjectStore(s));
  q.onsuccess=()=>r(q.result);q.onerror=q.onblocked=()=>r(null)}catch{r(null)}});
async function op(store,mode,fn){const db=await dbp;if(!db)return null;
  return new Promise((ok,no)=>{const t=db.transaction(store,mode),q=fn(t.objectStore(store));t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>no(t.error)})}
// Local layer: IndexedDB first, memory for whatever it refuses.
const lget=async(s,k)=>{try{const v=await op(s,'readonly',o=>o.get(k));if(v)return v}catch{}return mem[s].get(k)};
async function lput(s,k,v){try{if(await dbp){await op(s,'readwrite',o=>o.put(v,k));mem[s].delete(k);return true}}catch(e){console.warn(e)}mem[s].set(k,v);return false}
const lall=async s=>{let a=[];try{a=await op(s,'readonly',o=>o.getAll())||[]}catch{}return[...a,...mem[s].values()]};

// Account layer: browsers may throw local data away, so every game and save also goes to this viewer's
// private part of the page's store. One small document per item, its bytes gzipped in numbered parts.
let cloud=null,cloudState='wait',pumping=null,timer=0;
const idx=new Map,todo=new Map,sentAt=new Map,cid=(s,k)=>s+'~'+k.replace(':','~'),PART=180000;
const pipe=async(d,T)=>new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(T)).arrayBuffer());
const again=async f=>{try{return await f()}catch(e){if(!['unavailable','resource_exhausted'].includes(e?.code))throw e;await new Promise(r=>setTimeout(r,1500+Math.random()*1500));return f()}};
const cloudReady=(async()=>{try{
    const[d,u]=await Promise.all([window.claude?.use?.('db'),window.claude?.use?.('user')]),uid=d&&u&&await u.id();
    if(!uid)throw Error('no private store in this view');
    const col=d.collection('data/users/'+uid),q=await again(()=>col.get());
    for(const x of q.docs)idx.set(x.id,x.data());
    cloud=col;cloudState='on';pump()}
  catch(e){console.warn('account store is off',e);cloudState='off';todo.clear()}})();
const cloudSoon=ms=>Promise.race([cloudReady,new Promise(r=>setTimeout(r,ms))]);
async function fetchParts(id,m){const ps=cloud.doc(id).collection('parts'),out=[];
  for(let i=0;i<m.n;i+=4)out.push(...await Promise.all(Array.from({length:Math.min(4,m.n-i)},(_,j)=>again(()=>ps.doc(m.gen+'-'+(i+j)).get()))));
  if(out.some(x=>!x.exists))throw Error('Die gespeicherten Daten sind unvollständig.');
  const bs=out.map(x=>un64(x.data().d)),all=new Uint8Array(bs.reduce((a,b)=>a+b.length,0));let o=0;for(const b of bs){all.set(b,o);o+=b.length}
  return m.gz?pipe(all,new DecompressionStream('gzip')):all}
async function dropParts(id,m){const ps=cloud.doc(id).collection('parts');for(let i=0;i<(m?.n||0);i++)await again(()=>ps.doc(m.gen+'-'+i).delete())}
async function send(id,{s,v}){
  const old=idx.get(id);
  if(!v){if(old){await again(()=>cloud.doc(id).delete());idx.delete(id);await dropParts(id,old)}return}
  const{rom,data,...meta}=s==='sram'?{data:v.data,t:v.t}:v;
  if(s==='games'&&old){await again(()=>cloud.doc(id).update(meta));idx.set(id,{...old,...meta});return}
  const raw=rom||data,gz=!!window.CompressionStream,b=gz?await pipe(raw,new CompressionStream('gzip')):raw;
  const gen=Date.now().toString(36)+Math.random().toString(36).slice(2,6),n=Math.ceil(b.length/PART),ps=cloud.doc(id).collection('parts');
  const m={...meta,gen,n,gz};
  try{for(let i=0;i<n;i++)await again(()=>ps.doc(gen+'-'+i).set({d:b64(b.subarray(i*PART,(i+1)*PART))}));
    await again(()=>cloud.doc(id).set(m))}               // the entry comes last, so a half upload never replaces a good one
  catch(e){dropParts(id,m).catch(()=>{});throw e}
  idx.set(id,m);if(old)dropParts(id,old).catch(()=>{});
  if(s==='games')toast('„'+v.name+'“ ist dauerhaft gespeichert')}
// One write at a time, newest value wins. Automatic saves wait their turn unless the page is going away.
const gap=id=>id.endsWith('~auto')?(/~(ps1|n64)-/.test(id)?300000:60000):id.startsWith('sram')?20000:0;
function pump(force){clearTimeout(timer);if(!cloud)return;if(pumping){if(force)pumping.then(()=>pump(true));return pumping}
  return pumping=(async()=>{let wait=0;
    for(;;){const now=Date.now(),e=[...todo].find(([id,x])=>force||!x.v||now-(sentAt.get(id)||0)>=gap(id));if(!e)break;
      const[id,x]=e;todo.delete(id);sentAt.set(id,now);
      try{await send(id,x)}catch(err){console.warn(err);
        if(x.s==='games'||!send.told){send.told=1;toast(err?.code==='quota_exceeded'?'Der dauerhafte Speicher ist voll. Entferne ein Spiel unter „Meine Spiele“.':(x.s==='games'?'Das Spiel':'Der Spielstand')+' konnte nicht dauerhaft gespeichert werden.',7000)}}}
    for(const id of todo.keys())wait=Math.max(wait,gap(id));
    if(wait)timer=setTimeout(pump,Math.min(wait,15000))})().finally(()=>{pumping=null;if([...todo].some(([id])=>!gap(id)))pump()})}
const queue=(s,k,v)=>{if(cloudState==='off'||k.startsWith('demo')||v?.local)return;todo.set(cid(s,k),{s,v});pump()};

const stamp=v=>v?.t||v?.time||0;
async function get(s,k){
  const l=await lget(s,k),id=cid(s,k),m=idx.get(id),plain=v=>s==='sram'?(v instanceof Uint8Array?v:v?.data):v;
  if(!m||!cloud||todo.get(id)||(l&&(s==='games'||stamp(l)>=stamp(m))))return plain(l);
  try{const d=await fetchParts(id,m),{gen,n,gz,...meta}=m,v={...meta,[s==='games'?'rom':'data']:d};await lput(s,k,v);return plain(v)}
  catch(e){console.warn(e);if(l)return plain(l);throw Error('Die gespeicherten Daten konnten nicht geladen werden. Prüfe deine Verbindung und versuche es noch einmal.')}}
async function put(s,k,v){const t=Date.now(),x=s==='sram'?{data:v,t}:s==='states'?{...v,t}:v;
  const ok=await lput(s,k,x);queue(s,k,x);if(!ok&&cloudState==='off'&&await dbp)throw Error('Kein Speicherplatz')}
async function del(s,k){mem[s].delete(k);try{await op(s,'readwrite',o=>o.delete(k))}catch{}queue(s,k,null)}
// Picture and time only, without fetching the bytes.
async function peek(k){const l=await lget('states',k),m=idx.get(cid('states',k));return m&&stamp(m)>stamp(l)?m:l}
async function allGames(){const o=new Map;for(const[id,m]of idx)if(id.startsWith('games~')&&!(todo.has(id)&&!todo.get(id).v))o.set(m.id,m);
  for(const g of await lall('games'))if(g.id&&!(o.get(g.id)?.played>g.played))o.set(g.id,g);return[...o.values()]}

// PS1 discs are far too big for the account layer. They live in a store of their own on this device.
const discs=new Map,discDb=new Promise(r=>{try{const q=indexedDB.open('player-discs',1);q.onupgradeneeded=()=>q.result.createObjectStore('discs');q.onsuccess=()=>r(q.result);q.onerror=q.onblocked=()=>r(null)}catch{r(null)}});
async function discOp(mode,fn){const db=await discDb;if(!db)throw Error('no store');
  return new Promise((ok,no)=>{const t=db.transaction('discs',mode),q=fn(t.objectStore('discs'));t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>no(t.error||Error('aborted'))})}
const discGet=async id=>discs.get(id)||await discOp('readonly',o=>o.get(id)).catch(()=>null);
async function discKeep(id,files){try{toast('Das Spiel wird auf diesem Gerät gespeichert …',4000);await discOp('readwrite',o=>o.put(files,id));discs.delete(id);toast('Das Spiel ist gespeichert')}
  catch(e){console.warn(e);toast('Für das Spiel ist auf diesem Gerät kein Platz. Öffne die Datei beim nächsten Mal wieder, deine Spielstände bleiben.',8000)}}

// ---------- messages
let toastT;const toast=(m,ms=2600)=>{const t=$('toast');(document.querySelector('dialog[open]')||stage).append(t);t.textContent=m;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),ms)};
const veil=m=>{$('veil').hidden=!m;if(m)$('veil').textContent=m};

// ---------- audio
let ac,sink,gain,queued=0,sentSince=0,audioT=-1,audioWall=0;
async function initAudio(){
  try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}   // iPhone: play despite the silent switch
  try{ac=new AudioContext({latencyHint:'interactive'});await ac.audioWorklet.addModule('worklet.js');
    sink=new AudioWorkletNode(ac,'sink',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});
    gain=ac.createGain();sink.connect(gain).connect(ac.destination);applyVolume();
    sink.port.onmessage=e=>{queued=e.data;sentSince=0}}
  catch(e){console.warn('sound is off',e);sink=null}}
const applyVolume=()=>{if(gain)gain.gain.value=set.mute?0:+set.volume};
const unlock=()=>{if(ac&&ac.state!=='running'&&!paused)ac.resume().catch(()=>{})};
// A gamepad press does not count as permission to play sound, so say what does.
setInterval(()=>{$('hear').hidden=!(sink&&!paused&&!set.mute&&ac.state!=='running')},700);
for(const e of['pointerdown','pointerup','keydown'])addEventListener(e,unlock,true);
const audioLive=now=>{if(!sink||ac.state!=='running')return false;
  if(ac.currentTime!==audioT){audioT=ac.currentTime;audioWall=now}return now-audioWall<500};

// ---------- core
let wasm,M=null,game=null,paused=true,held=false,fast=false,rate=44100,img,iw=0,ih=0,lastSram=null,busy=false;
const compile=()=>wasm??=(async()=>{const r=await fetch('snes9x.wasm');if(!r.ok)throw Error('Der Emulator wurde nicht geladen. Prüfe deine Verbindung und lade die Seite neu.');return WebAssembly.compile(await r.arrayBuffer())})().catch(e=>{wasm=null;throw e});
const same=(a,b)=>a&&b&&a.length===b.length&&a.every((v,i)=>v===b[i]);
const quiet=()=>{sink?.port.postMessage(null);queued=sentSince=0};
const speak=a=>{if(a.length&&sink){sentSince+=a.length>>1;sink.port.postMessage(a,[a.buffer])}};
function paint(w,h,bytes){if(w!==iw||h!==ih||!img){cv.width=iw=w;cv.height=ih=h;img=cx.createImageData(w,h);shape()}img.data.set(bytes);cx.putImageData(img,0,0)}
// Every engine offers the same: run(frames,sound) save() load() sram() setSram() reset() input() close().
async function snesEngine(files,sram){
  const bytes=new Uint8Array(await files[0].blob.arrayBuffer()),mod=await compile();
  const m=await createSnes9xModule({instantiateWasm:(info,ok)=>{WebAssembly.instantiate(mod,info).then(i=>ok(i,mod))}});
  m._s9xwasm_set_loglevel(0);
  if(!m._s9xwasm_setup(rate,+set.region,2))throw Error('Der Emulator konnte nicht starten.');
  m._s9xwasm_set_sprite_tiles_per_line?.(+set.sprites);
  const p=m._malloc(bytes.length);m.HEAPU8.set(bytes,p);const ok=m._s9xwasm_load_rom(p,bytes.length);m._free(p);
  if(!ok)throw Error('Diese Datei ist kein Super-Nintendo-Spiel, das der Emulator lesen kann.');
  m._s9xwasm_reset();
  const e={sys:'snes',buffer:.075,fps:m._s9xwasm_framerate_micro()/1e6,
    draw(){const w=m._s9xwasm_frame_width(),h=m._s9xwasm_frame_height();if(w<1||h<1)return;
      const sy=h===239?7:h===478?14:0,oh=h-(h===239?15:h===478?30:0),q=m._s9xwasm_frame_rgba()+sy*w*4;paint(w,oh,m.HEAPU8.subarray(q,q+w*oh*4))},
    run(n,sound){for(let i=0;i<n;i++){m._s9xwasm_skip_render(i<n-1?1:0);const c=m._s9xwasm_exec();if(sound&&c>0){const q=m._s9xwasm_audio_ptr()>>1;speak(m.HEAP16.slice(q,q+c))}}e.draw()},
    save(){const n=m._s9xwasm_state_size(),q=m._s9xwasm_state_save();return q?m.HEAPU8.slice(q,q+n):null},
    load(d){const q=m._malloc(d.length);m.HEAPU8.set(d,q);const ok=m._s9xwasm_state_load(q,d.length);m._free(q);quiet();return!!ok},
    sram(){const n=m._s9xwasm_sram_size(),q=n&&m._s9xwasm_sram_ptr();return n?m.HEAPU8.slice(q,q+n):null},
    setSram(d){if(d.length!==m._s9xwasm_sram_size())return false;m.HEAPU8.set(d,m._s9xwasm_sram_ptr());return true},
    reset(){m._s9xwasm_reset()},input(i,v){m._s9xwasm_input(i,v&0xfff)},sprites(v){m._s9xwasm_set_sprite_tiles_per_line?.(v)},close(){}};
  if(sram)e.setSram(sram);return e}
// All other consoles run in a worker (core-worker.js), so a heavy game does not block the page.
async function workerEngine(sys,files,sram){
  const w=new Worker('core-worker.js',{type:'module'}),wait=new Map;let id=0,dead=null,slow=0,seen=0,step=0;
  const fail=x=>{dead=x;for(const[,q]of wait)q.no(x);wait.clear()};
  w.onmessage=({data:d})=>{const q=wait.get(d.id);if(!q)return;wait.delete(d.id);d.error?q.no(Error(d.error)):q.ok(d)};
  w.onerror=x=>{x.preventDefault?.();fail(Error('Der Emulator konnte auf diesem Gerät nicht starten.'))};
  const call=(o,a={})=>new Promise((ok,no)=>{if(dead)return no(dead);const t=setTimeout(()=>{fail(Error('Das Spiel reagiert nicht. Vielleicht ist die Datei beschädigt, oder der Emulator kann dieses Spiel nicht.'));w.terminate()},o==='init'?25000:15000);
    wait.set(++id,{ok:d=>{clearTimeout(t);ok(d)},no:x=>{clearTimeout(t);no(x)}});w.postMessage({op:o,id,...a})});
  const clock=()=>set.ps1speed==='exact'?'57':set.ps1speed==='fast'?'38':['57','47','38'][step];
  const gfx=()=>set.n64gfx!=='auto'?set.n64gfx:document.body.classList.contains('touch')?'light':'sharp';
  let info;try{info=await call('init',{core:SYS[sys].core,files,rate,region:+set.region,analog:set.ps1pad==='analog',clock:clock(),gfx:sys==='n64'?gfx():'',sram})}catch(x){w.terminate();throw x}
  const e={sys,buffer:.1,fresh:20,fps:info.fps,pads:[0,0],axes:null,pending:false,
    async run(n,sound){e.pending=true;
      try{const d=await call('run',{n,...sys==='n64'?n64Input(e.pads):{pads:e.pads,axes:e.axes},sound});if(M!==e&&M)return;e.fps=d.fps;
        if(d.s)speak(d.s);if(d.f?.bmp){if(iw!==d.f.w||ih!==d.f.h){cv.width=iw=d.f.w;cv.height=ih=d.f.h;img=null;shape()}cx.drawImage(d.f.bmp,0,0);d.f.bmp.close()}
        else if(d.f)paint(d.f.w,d.f.h,new Uint8Array(d.f.px.buffer));
        slow+=d.ms;seen+=n;if(e.fresh){e.fresh--;slow=seen=0}
        if(seen>=150){const load=slow/seen*e.fps/1000;slow=seen=0;                  // share of real time the console needs
          if(sys==='ps1'&&set.ps1speed==='auto'&&load>.85&&step<2){step++;call('option',{key:'pcsx_rearmed_psxclock',value:clock()}).catch(()=>{})}
          else if(load>1.05&&!e.told){e.told=1;toast('Dieses Gerät ist für das Spiel etwas zu langsam. Es kann ruckeln.',6000)}}
      }finally{e.pending=false}},
    async save(){return(await call('save')).d},async load(d){const r=await call('load',{data:d});quiet();return r.ok},
    async sram(){return(await call('sram')).d},async setSram(d){return(await call('setSram',{data:d})).ok},
    reset(){return call('reset')},input(i,v){e.pads[i]=v},close(){fail(Error('closed'));w.terminate()}};
  return e}
const engine=(sys,files,sram)=>{rate=Math.round(ac?.sampleRate||44100);return sys==='snes'?snesEngine(files,sram):workerEngine(sys,files,sram)};
function thumb(){const c=document.createElement('canvas');c.width=192;c.height=144;c.getContext('2d').drawImage(cv,0,0,192,144);return c.toDataURL('image/jpeg',.75)}
const shape=()=>{stage.style.setProperty('--ar',SYS[M?.sys||'snes'][set.aspect==='tv'?'tv':'px']);cv.classList.toggle('smooth',set.filter==='smooth')};

let wall=0,done=0;
function crash(e){console.error(e);paused=true;M?.close();M=null;document.body.classList.remove('play');veil('Das Spiel ist abgestürzt. Öffne es erneut, um beim letzten automatischen Spielstand weiterzumachen.')}
function tick(now){
  requestAnimationFrame(tick);if(!M||paused||busy)return;
  const e=M;
  try{pads();if(e.pending)return;let n;
    if(audioLive(now)&&!fast){n=Math.ceil((rate*e.buffer-queued-sentSince)/(rate/e.fps));wall=0}
    else{if(!wall){wall=now;done=0}const due=Math.floor((now-wall)/1000*e.fps*(fast?3:1));n=due-done;done=due}
    n=Math.max(0,Math.min(fast?9:4,n));if(n)e.run(n,audioLive(now)&&!fast)?.catch(x=>{if(M===e)crash(x)})}
  catch(x){crash(x)}}

// ---------- play, pause, save
function pause(on,msg){paused=on;document.body.classList.toggle('play',!on);wall=0;$('pause').textContent=on?'Weiter':'Pause';
  if(on){ac?.suspend().catch(()=>{});veil(msg||'Pause. Zum Weiterspielen drücken')}else{veil('');unlock()}release()}
let flushing=null;
function flush(){return flushing||=(async()=>{if(!M||!game||busy)return;const id=game.id,e=M;
  try{const pic=thumb(),s=await e.sram(),t=await e.save();
    if(s&&!same(s,lastSram)){lastSram=s;await put('sram',id,s)}
    if(t)await put('states',id+':auto',{id,slot:'auto',data:t,time:Date.now(),pic})}
  catch(x){if(M!==e)return;console.warn(x);if(!flush.told){flush.told=1;toast('Der Browser konnte deinen Spielstand nicht speichern. Schaffe Platz oder lade eine Sicherung herunter.',6000)}}})().finally(()=>{flushing=null})}
let beat=0;
setInterval(()=>{if(!paused&&(++beat%3===0||!SYS[M?.sys]?.big))flush()},10000);   // these states are 4 to 16 MB, so less often
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(!paused&&M){held=true;pause(true)}flush().then(()=>pump(true))}else if(held){held=false;if(!document.querySelector('dialog[open]'))pause(false)}});
addEventListener('pagehide',()=>flush().then(()=>pump(true)));

const DEMO={id:'demo',name:'Star Catcher (Demo)'};
async function filesOf(g){
  if(g.id==='demo')return[{name:'demo.sfc',blob:new Blob([Uint8Array.from(atob(window.DEMO_ROM),c=>c.charCodeAt(0))])}];
  const missing=()=>Error('Die Spieldatei ist nicht auf diesem Gerät. Öffne sie erneut, deine Spielstände sind noch da.');
  if(SYS[sysOf(g)].big){const f=await discGet(g.id);if(!f)throw missing();return f}
  const rec=await get('games',g.id);if(!rec?.rom)throw missing();return[{name:'game.'+(rec.ext||'sfc'),blob:new Blob([rec.rom])}]}
function dress(sys){                                                       // names and number of the buttons follow the console
  const y=SYS[sys];document.body.dataset.sys=sys;document.body.classList.toggle('stick',sys==='n64'&&set.n64pad==='stick');$('dpad').setAttribute('aria-label',sys==='n64'&&set.n64pad==='stick'?'Analogstick':'Steuerkreuz');$('sysname').textContent=y.name;
  document.querySelectorAll('.b[data-k]').forEach(b=>{const k=b.dataset.k;if(k[0]==='c')return;const names={l:'L',r:'R',l2:'L2',r2:'R2',start:'Start',select:'Select'};
    b.querySelector('span').firstChild.data=y.lab?.[k]||names[k]||k.toUpperCase();b.style.visibility=k.length===1&&y.hide?.includes(k)?'hidden':''});shape()}
async function play(g,{resume=true,wait=false}={}){
  if(busy)return;
  await flushing;await flush();busy=true;veil('Lädt…');
  try{
    const sys=sysOf(g),files=await filesOf(g),[s,a]=await Promise.all([get('sram',g.id),resume?get('states',g.id+':auto'):null]);
    const m=await engine(sys,files,s);
    try{await m.run(1,false)}catch(x){m.close();throw x}      // a broken file shows here, while the old game is still there
    M?.close();M=m;game={id:g.id,name:g.name};img=null;quiet();lastSram=s||null;dress(sys);
    if(a)await m.load(a.data);
    await m.run(1,false);
    $('name').textContent=g.name;try{localStorage.setItem('snes.last',g.id)}catch{}
    if(g.id!=='demo'){const rec=await get('games',g.id);if(rec){rec.played=Date.now();await put('games',g.id,rec)}}
    busy=false;fastSet(false);pause(wait,wait?'Zum Weiterspielen drücken':'');
    return true;
  }catch(e){busy=false;console.error(e);
    if(M){pause(false);toast(e.message,6000)}else veil(e.message);return false}}

// ---------- opening files
const known=n=>Object.keys(SYS).find(k=>SYS[k].ext.includes(extOf(n)));
// Reads a .zip piece by piece, so a packed CD does not have to fit into memory.
async function unzip(z){
  const buf=async(a,b)=>new DataView(await z.slice(a,b).arrayBuffer()),from=Math.max(0,z.size-65557),t=await buf(from,z.size);let e=t.byteLength-22;
  while(e>=0&&t.getUint32(e,true)!==0x06054b50)e--;if(e<0)throw Error('Diese .zip-Datei ist beschädigt.');
  const at=t.getUint32(e+16,true),v=await buf(at,at+t.getUint32(e+12,true)),list=[];
  for(let n=t.getUint16(e+10,true),p=0;n--&&p+46<=v.byteLength;){
    const nl=v.getUint16(p+28,true),name=new TextDecoder().decode(new Uint8Array(v.buffer,p+46,nl));
    if(known(name)&&!/^__MACOSX/.test(name))list.push({name,how:v.getUint16(p+10,true),size:v.getUint32(p+20,true),o:v.getUint32(p+42,true)});
    p+=46+nl+v.getUint16(p+30,true)+v.getUint16(p+32,true)}
  if(!list.length)throw Error('In dieser .zip-Datei ist kein Spiel, das die Seite kennt.');
  const rom=list.find(f=>known(f.name)!=='ps1'),out=[];
  for(const f of rom?[rom]:list){
    if(f.how!==0&&f.how!==8)throw Error('Diese .zip-Datei ist auf eine Art gepackt, die die Seite nicht lesen kann. Entpacke sie zuerst.');
    const h=await buf(f.o,f.o+30),a=f.o+30+h.getUint16(26,true)+h.getUint16(28,true),d=z.slice(a,a+f.size);
    out.push({name:f.name.split('/').pop(),blob:f.how?await new Response(d.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob():d})}
  return out}
const headOf=async(f,a,b)=>new TextDecoder('latin1').decode(await f.blob.slice(a,b).arrayBuffer());
async function identify(files){
  if(files.length===1&&extOf(files[0].name)==='bin'&&files[0].blob.size<=(8<<20)&&(await headOf(files[0],0x100,0x110)).includes('SEGA'))return'md';
  const rom=files.find(f=>known(f.name)&&known(f.name)!=='ps1');if(rom){files.splice(0,files.length,rom);return known(rom.name)}
  if(!files.some(f=>known(f.name)==='ps1'))return null;
  const only=files.length===1&&files[0];
  if(only&&extOf(only.name)==='cue')throw Error('Zur .cue-Datei gehört noch mindestens eine .bin-Datei. Wähle beide zusammen aus.');
  if(only&&extOf(only.name)==='exe'&&!(await headOf(only,0,8)).startsWith('PS-X EXE'))throw Error('Das ist ein Windows-Programm und kein PlayStation-Spiel.');
  if(files.filter(f=>['cue','chd','pbp','iso','exe'].includes(extOf(f.name))).length>1)throw Error('Bitte öffne immer nur eine CD auf einmal.');
  return'ps1'}
async function gameId(sys,files){
  const f=files.reduce((a,b)=>b.blob.size>a.blob.size?b:a),part=sys==='ps1'?new Blob([f.blob.slice(0,2<<20),String(f.blob.size)]):f.blob;
  const h=new Uint8Array(await crypto.subtle.digest('SHA-1',await part.arrayBuffer()));return(sys==='snes'?'':sys+'-')+[...h].map(x=>x.toString(16).padStart(2,'0')).join('')}
async function openFiles(list){
  let files=[...list||[]].map(f=>({name:f.name,blob:f}));if(!files.length||busy)return;
  try{
    let title=files[0].name;
    if(files.length===1&&(await headOf(files[0],0,4)).startsWith('PK\x03\x04')){toast('Wird entpackt …',60000);files=await unzip(files[0].blob);if(files.length===1)title=files[0].name}
    else if(files.some(f=>/\.(7z|rar)$/i.test(f.name)))throw Error('Entpacke zuerst das .7z- oder .rar-Archiv und öffne dann die Spieldatei darin.');
    const sys=await identify(files);
    if(!sys)throw Error('Dieses Dateiformat kennt die Seite nicht. Welche passen, steht unter „Meine Spiele“.');
    const small=!SYS[sys].big,size=files.reduce((a,f)=>a+f.blob.size,0);
    if(sys!=='ps1'&&(size<1024||size>(64<<20)))throw Error('Diese Datei ist kein '+SYS[sys].name.replace(/ /g,'-')+'-Spiel.');
    if(sys==='snes'&&size<0x8000)throw Error('Diese Datei ist kein Super-Nintendo-Spiel. Achte auf .sfc oder .smc.');
    const c=files.find(f=>extOf(f.name)==='cue');if(c&&!/\.zip$/i.test(title))title=c.name;
    const name=title.split('/').pop().replace(/\.[^.]+$/,'').replace(/ *\(Track \d+\)/i,''),id=await gameId(sys,files);
    toast('Wird geprüft …',20000);
    (await engine(sys,files)).close();                 // refuse a bad file before it reaches the shelf
    const old=await get('games',id),rec={id,name:old?.name||name,sys,added:old?.added||Date.now(),played:Date.now()};
    if(small)Object.assign(rec,{ext:extOf(files[0].name)==='bin'?'md':extOf(files[0].name),rom:new Uint8Array(await files[0].blob.arrayBuffer())});
    else{rec.local=true;rec.size=size;discs.set(id,files)}
    try{await put('games',id,rec)}
    catch{throw Error('Der Browser hat keinen Platz für das Spiel. Entferne eines unter „Meine Spiele“ und versuche es noch einmal.')}
    navigator.storage?.persist?.().catch(()=>{});
    $('toast').classList.remove('on');closeAll();
    const ok=await play(rec);if(!ok)return;
    if(!small&&!await discOp('readonly',o=>o.getKey(id)).catch(()=>null))discKeep(id,files);
    else if(cloudState==='off'&&!await dbp)toast('Dieser Browser lässt die Seite nichts dauerhaft speichern. Das Spiel bleibt nur bis zum Neuladen.',7000);
    else if(old)toast('Weiter an der letzten Stelle')
  }catch(e){console.warn(e);toast(e.message,7000)}}
for(const b of['open','open2'])$(b).onclick=()=>$('file').click();
$('file').onchange=e=>{const f=[...e.target.files];e.target.value='';openFiles(f)};
addEventListener('dragover',e=>{e.preventDefault();$('drop').hidden=false});
addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').hidden=true});
addEventListener('drop',e=>{e.preventDefault();$('drop').hidden=true;openFiles(e.dataTransfer.files)});

// ---------- dialogs
let resumeAfter=false;
const closeAll=()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close());
function show(d){closeAll();resumeAfter=!paused;if(!paused)pause(true);$(d).showModal()}
document.querySelectorAll('dialog').forEach(d=>{d.addEventListener('close',()=>{if(d.contains($('toast')))stage.append($('toast'));waitKey=null;if(resumeAfter&&!busy&&!document.querySelector('dialog[open]')){resumeAfter=false;pause(false)}});
  d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-close]'))d.close()})});
const when=t=>new Date(t).toLocaleString('de-DE',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
async function drawShelf(){
  $('where').textContent=cloudState==='on'?'Spiele und Spielstände werden dauerhaft in deinem privaten Speicher dieser Seite abgelegt und sind auch auf deinen anderen Geräten da. Nur du kannst sie sehen. PlayStation- und N64-Spiele sind dafür zu groß: Das Spiel bleibt auf diesem Gerät, nur die Spielstände wandern mit.':cloudState==='wait'?'Der dauerhafte Speicher wird noch verbunden …':'Spiele und Spielstände liegen nur auf diesem Gerät. Wenn du die App löschst, sind sie weg. Sichere wichtige Spielstände unter „Spielstände“.';
  const gs=(await allGames()).sort((a,b)=>b.played-a.played),out=[];
  for(const g of[...gs,DEMO]){
    const a=await peek(g.id+':auto'),pic=el(a?.pic?'img':'div',{className:'th'});if(a?.pic){pic.alt='';pic.src=a.pic}
    const li=el('li',{},pic,el('div',{},el('b',{textContent:g.name}),el('small',{textContent:SYS[sysOf(g)].name+(g.size?', '+Math.max(1,Math.round(g.size/1048576))+' MB':'')+(g.played?' · '+when(g.played):' · gehört zu dieser Seite')})),
      el('button',{textContent:game?.id===g.id?'Läuft':'Spielen',disabled:game?.id===g.id&&!!M,onclick:async()=>{resumeAfter=false;closeAll();await play(g)}}));
    if(g.id!=='demo'){const rm=el('button',{className:'rm',textContent:'Entfernen'});
      rm.onclick=async()=>{if(!rm.dataset.sure){rm.dataset.sure=1;rm.textContent='Samt Spielständen löschen?';return}
        const cur=game?.id===g.id;if(cur){M?.close();M=null;game=null}discs.delete(g.id);await discOp('readwrite',o=>o.delete(g.id)).catch(()=>{});
        await del('games',g.id);await del('sram',g.id);for(const s of['auto',1,2,3,4])await del('states',g.id+':'+s);
        if(cur){resumeAfter=false;await play(DEMO,{wait:true})}drawShelf()};li.append(rm)}
    out.push(li)}
  $('shelf').replaceChildren(...out)}
$('shelfBtn').onclick=async()=>{await flush();show('dShelf');drawShelf()};
async function drawSlots(){
  const id=game.id,out=[];
  for(const s of[1,2,3,4,'auto']){
    const r=await peek(id+':'+s),pic=el(r?.pic?'img':'div',{className:'th'});if(r?.pic){pic.alt='';pic.src=r.pic}
    const row=el('div',{className:'row'});
    if(s!=='auto')row.append(el('button',{textContent:r?'Ersetzen':'Speichern',onclick:()=>saveTo(s)}));
    if(r)row.append(el('button',{className:'main',textContent:'Laden',onclick:()=>loadFrom(s)}));
    out.push(el('div',{className:'slot'},pic,el('b',{textContent:s==='auto'?'Automatisch':'Platz '+s}),el('small',{textContent:r?when(r.time):'Leer'}),row))}
  $('slots').replaceChildren(...out)}
async function saveTo(s){if(!M)return;const pic=thumb(),d=await M.save();if(!d)return toast('Das Spiel lässt sich gerade nicht speichern');
  try{await put('states',game.id+':'+s,{id:game.id,slot:s,data:d,time:Date.now(),pic});toast('Auf Platz '+s+' gespeichert')}catch{toast('Kein Platz für diesen Spielstand',5000)}
  if($('dStates').open)drawSlots()}
async function loadFrom(s){if(!M)return;const r=await get('states',game.id+':'+s);if(!r)return toast('Platz '+s+' ist leer');
  if(!await M.load(r.data))return toast('Dieser Spielstand passt nicht zum Spiel');
  closeAll();if(!M.pending)await M.run(1,false);if(paused)pause(false);toast(s==='auto'?'Automatischer Spielstand geladen':'Platz '+s+' geladen')}
$('states').onclick=()=>{if(!M)return;show('dStates');drawSlots()};

// ---------- backups
let dl=null;window.claude?.use?.('downloads').then(d=>{dl=d;$('backup').hidden=!d}).catch(()=>{});
const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)},un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
$('backup').onclick=async()=>{const s=await M.sram(),o={type:'snes-player-saves',game:game.name,id:game.id,sram:s&&b64(s),states:[]};
  for(const k of['auto',1,2,3,4]){const r=await get('states',game.id+':'+k);if(r){const gz=!!(SYS[M.sys].big&&window.CompressionStream);o.states.push({slot:k,time:r.time,pic:r.pic,gz,data:b64(gz?await pipe(r.data,new CompressionStream('gzip')):r.data)})}}
  try{await dl.save({filename:game.name.replace(/[^\wäöüÄÖÜß ().-]+/g,'_')+' Spielstände.json',data:JSON.stringify(o)});toast('Sicherung heruntergeladen')}catch(e){if(e.code!=='declined')toast('Die Sicherung konnte hier nicht heruntergeladen werden',5000)}};
$('restore').onclick=()=>$('bfile').click();
$('bfile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f||!M)return;
  try{let s;
    if(/\.json$/i.test(f.name)){let o;try{o=JSON.parse(await f.text())}catch{}
      if(o?.type!=='snes-player-saves')throw Error('Das ist keine Sicherung von dieser Seite.');
      if(o.id!==game.id)throw Error('Diese Sicherung gehört zu '+String(o.game).slice(0,60)+'. Öffne zuerst dieses Spiel.');
      for(const r of o.states)if(['auto',1,2,3,4].includes(r.slot))await put('states',game.id+':'+r.slot,{id:game.id,slot:r.slot,time:+r.time||Date.now(),pic:/^data:image\/jpeg;/.test(r.pic)?r.pic:'',data:r.gz?await pipe(un64(r.data),new DecompressionStream('gzip')):un64(r.data)});
      s=o.sram&&un64(o.sram)}
    else s=new Uint8Array(await f.arrayBuffer());
    if(s){if(!await M.setSram(s))throw Error('Dieser Batteriespeicher passt nicht zum Spiel.');
      lastSram=s;await put('sram',game.id,s);await M.reset()}
    drawSlots();toast(s?'Spielstände wiederhergestellt, Spiel neu gestartet':'Spielstände wiederhergestellt',4000)}
  catch(x){toast(x.message,6000)}};

// ---------- input
const src={key:0,touch:0,pad:0};let sent=-1,sent2=-1,pad2=0,waitKey=null;
function push(){const v=src.key|src.touch|src.pad;if(M&&v!==sent){sent=v;M.input(0,v)}if(M&&pad2!==sent2){sent2=pad2;M.input(1,pad2)}
  document.querySelectorAll('.side [data-k]').forEach(e=>e.classList.toggle('on',!!(v>>BITS[e.dataset.k]&1)))}
function release(){src.key=src.touch=src.pad=pad2=0;sent=sent2=-1;ptr.clear();sum()}
const ctl=c=>Object.keys(BITS).find(k=>keyOf(k)===c);
addEventListener('keydown',e=>{
  if(waitKey){e.preventDefault();if(e.code!=='Escape'){const o=ctl(e.code),prev=keyOf(waitKey);if(o&&o!==waitKey)set.keys[o]=prev;set.keys[waitKey]=e.code;saveSet()}waitKey=null;drawKeys();return}
  if(arranging){if(e.code==='Escape')arrange(false);return}
  if(document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey)return;
  const onBtn=document.activeElement?.matches?.('button:focus-visible')&&/^(Enter|Space|Tab)$/.test(e.code);if(onBtn)return;
  const k=ctl(e.code);
  if(k){e.preventDefault();if(!e.repeat){if(paused&&M&&k==='start')return pause(false);src.key|=1<<BITS[k];push()}return}
  if(e.repeat)return;
  const f={Escape:()=>inFocus()?focusSet(false):M&&pause(!paused),KeyP:()=>M&&pause(!paused),F2:()=>saveTo(1),F4:()=>loadFrom(1),Space:()=>fastSet(!fast),KeyM:()=>$('mute').click(),KeyF:()=>$('full').click()}[e.code];
  if(f){e.preventDefault();f()}});
addEventListener('keyup',e=>{const k=ctl(e.code);if(k){src.key&=~(1<<BITS[k]);push()}});
addEventListener('blur',()=>{src.key=0;push()});

const ptr=new Map;
// N64: the page's buttons and sticks as the core wants them. The stick is analog from a thumb or gamepad and full from keys.
const thumbStick=[0,0],padSticks=[[0,0,0,0],[0,0,0,0]];
function n64Input(raw){const out={pads:[],axes:[]};
  for(const i of[0,1]){const v=raw[i],on=k=>v>>BITS[k]&1,g=padSticks[i],t=i?[0,0]:thumbStick,cross=set.n64pad==='dpad';
    let p=(on('a')?1:0)|(on('b')?2:0)|(on('start')?8:0)|(on('l')?4:0)|(on('r')?1<<13:0)|(on('cd')||g[3]>.5?1<<8:0)|(on('cu')||g[3]<-.5?1<<9:0)|(on('cl')||g[2]<-.5?1<<10:0)|(on('cr')||g[2]>.5?1<<11:0)|(on('l2')||on('r2')?1<<12:0)|(v>>20&15)<<4;
    let x=g[0]||t[0],y=g[1]||t[1];
    if(cross)p|=v&0xf0;else{x||=on('right')-on('left');y||=on('down')-on('up')}
    out.pads.push(p);out.axes.push([x,y,0,0])}
  return out}
const stickMode=()=>M?.sys==='n64'&&set.n64pad==='stick';
// Eight directions from an angle. Straight ones get most of the circle (set.diag is half the width of a
// diagonal, in degrees), and the current direction is a little sticky so a resting thumb does not flicker.
const CARD=[['right',0],['down',90],['left',180],['up',270]],one=m=>m&&!(m&m-1);
function dirs(x,y,prev=0){
  const a=Math.atan2(y,x)*180/Math.PI,w=+set.diag,c=CARD.map(([k,t])=>({m:1<<BITS[k],d:Math.abs((a-t+900)%360-180)}));
  const s=c.map(o=>({...o,s:o.d-(w===0&&prev===o.m?6:0)})).sort((p,q)=>p.s-q.s);
  return w>0&&s[0].d>45-w+(one(prev)?4:prev?-4:0)?s[0].m|s[1].m:s[0].m}
const inside=(r,e,g)=>e.clientX>=r.left-r.width*g&&e.clientX<=r.right+r.width*g&&e.clientY>=r.top-r.height*g&&e.clientY<=r.bottom+r.height*g;
function hit(e){
  const old=ptr.get(e.pointerId),t=document.elementsFromPoint(e.clientX,e.clientY).map(x=>x.closest('.b')).find(Boolean),d=$('dpad').getBoundingClientRect();
  if(old?.dpad||(!t&&!old&&inside(d,e,.25))){
    let cx=old?old.cx:d.left+d.width/2,cy=old?old.cy:d.top+d.height/2,x=e.clientX-cx,y=e.clientY-cy;const n=Math.hypot(x,y),max=d.width*.4;
    if(n>max){const f=1-max/n;cx+=x*f;cy+=y*f;x=e.clientX-cx;y=e.clientY-cy}   // the centre follows a thumb that slides off
    if(stickMode()){const l=Math.hypot(x,y),f=l?Math.max(0,l/max-.12)/.88/l:0;return{dpad:1,cx,cy,m:0,x:x*f,y:y*f}}
    return{dpad:1,cx,cy,m:n<d.width*.1?0:dirs(x,y,old?.m)}}
  if(t)return{m:1<<BITS[t.dataset.k]};
  const f=$('face').getBoundingClientRect();if(!inside(f,e,.12))return{m:0};
  let best=null,bd=f.width*.36;                                            // a near miss counts for the nearest button
  for(const b of $('face').children){if(b.style.visibility)continue;const q=b.getBoundingClientRect(),n=Math.hypot(e.clientX-q.left-q.width/2,e.clientY-q.top-q.height/2);if(n<bd){bd=n;best=b}}
  return{m:best?1<<BITS[best.dataset.k]:0}}
const sum=()=>{const st=[...ptr.values()].find(p=>p.dpad&&'x'in p),k=$('knob');thumbStick[0]=st?.x||0;thumbStick[1]=st?.y||0;k.style.translate=(thumbStick[0]*32)+'% '+(thumbStick[1]*32)+'%';
  src.touch=[...ptr.values()].reduce((a,p)=>a|p.m,0);push()};
for(const s of['L','R']){const e=$(s);
  e.addEventListener('pointerdown',v=>{v.preventDefault();if(v.pointerType==='touch')document.body.classList.add('touch');try{e.setPointerCapture(v.pointerId)}catch{}ptr.set(v.pointerId,hit(v));sum();if(src.touch&&v.pointerType==='touch')navigator.vibrate?.(8)});
  e.addEventListener('pointermove',v=>{if(ptr.has(v.pointerId)){const o=ptr.get(v.pointerId).m,n=hit(v);ptr.set(v.pointerId,n);if('x'in n)sum();else if(n.m!==o){sum();if(n.m&&v.pointerType==='touch')navigator.vibrate?.(6)}}});
  for(const n of['pointerup','pointercancel','lostpointercapture'])e.addEventListener(n,v=>{if(ptr.delete(v.pointerId))sum()});
  e.addEventListener('contextmenu',v=>v.preventDefault())}
document.body.classList.toggle('touch',matchMedia('(hover:none) and (pointer:coarse)').matches);

let padOff=false;
function readPads(){if(padOff||!navigator.getGamepads)return[];try{return[...navigator.getGamepads()].filter(p=>p?.connected)}catch{padOff=true;return[]}}
const stick=[0,0];
const N64PAD={a:0,b:2,cd:1,cl:3,l:4,r:5,l2:6,r2:7,start:9};
function pads(){const m=(p,i)=>{if(!p){padSticks[i].fill(0);return 0}let v=0;
    if(M?.sys==='n64'){for(const k in N64PAD)if(p.buttons[N64PAD[k]]?.pressed)v|=1<<BITS[k];
      for(const j of[0,1,2,3]){if(p.buttons[12+j]?.pressed)v|=1<<20+j;const a=p.axes[j]||0;padSticks[i][j]=Math.abs(a)<.12?0:Math.max(-1,Math.min(1,a))}
      return v}
    for(const k in PAD)if(p.buttons[PAD[k]]?.pressed)v|=1<<BITS[k];
    const[x=0,y=0]=p.axes;if(set.ps1pad==='analog'&&M?.sys==='ps1'){(M.axes||=[[0,0,0,0],[0,0,0,0]])[i]=p.axes.slice(0,4).map(a=>Math.abs(a)<.12?0:Math.max(-1,Math.min(1,a)));return v}
    stick[i]=Math.hypot(x,y)>(stick[i]?.35:.45)?dirs(x,y,stick[i]):0;return v|stick[i]};
  const[a,b]=readPads(),x=m(a,0),y=m(b,1);if(x!==src.pad||y!==pad2){src.pad=x;pad2=y;push()}}
addEventListener('gamepadconnected',()=>{toast('Gamepad verbunden');gpText()});addEventListener('gamepaddisconnected',()=>{toast('Gamepad getrennt');gpText()});
const gpText=()=>{const g=readPads();$('gp').textContent=padOff||!navigator.getGamepads?'Dieser Browser lässt die Seite nicht auf Gamepads zugreifen.':g.length?g.slice(0,2).map((p,i)=>'Spieler '+(i+1)+': '+p.id).join('. '):'Verbinde eines per USB oder Bluetooth und drücke einen beliebigen Knopf. Ein zweites Gamepad wird Spieler 2.'};

// ---------- toolbar and settings
// Labels follow the keyboard: QWERTZ first, corrected by the letters actually typed.
const lay={KeyY:'Z',KeyZ:'Y'};
addEventListener('keydown',e=>{if(/^Key/.test(e.code)&&/^[a-z]$/i.test(e.key)){const k=e.key.toUpperCase(),o=lay[e.code]||e.code[3];if(k!==o){lay[e.code]=k;if(!waitKey)drawKeys()}}},true);
const keyName=c=>lay[c]||({ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',ShiftRight:'Shift rechts',ShiftLeft:'Shift links',Enter:'Enter'})[c]||c.replace(/^(Key|Digit)/,'').replace(/^Numpad/,'Num ');
function drawKeys(){$('keys').replaceChildren(...['up','down','left','right','a','b','x','y','l','r','l2','r2','cu','cd','cl','cr','start','select'].map(k=>{
    const b=el('button',{onclick:()=>{waitKey=k;drawKeys()}},NAMES[k],el('small',{textContent:waitKey===k?'Taste drücken':keyName(keyOf(k))}));if(waitKey===k)b.classList.add('main');return b}));
  document.querySelectorAll('.b small').forEach(s=>s.textContent=keyName(keyOf(s.closest('.b').dataset.k)))}
$('keyreset').onclick=()=>{set.keys={};waitKey=null;saveSet();drawKeys()};
function fastSet(v){fast=v;wall=0;$('fast').setAttribute('aria-pressed',v);sink?.port.postMessage(null);queued=sentSince=0}
$('fast').onclick=()=>fastSet(!fast);
$('pause').onclick=()=>M&&pause(!paused);$('veil').onclick=()=>M&&pause(false);
const muteShow=()=>{$('mute').textContent=set.mute?'Ton einschalten':'Ton ausschalten';$('mute').classList.toggle('main',set.mute)};
$('mute').onclick=()=>{set.mute=!set.mute;saveSet();muteShow();applyVolume();toast(set.mute?'Ton ist aus':'Ton ist an')};
$('hear').onclick=()=>unlock();
$('testtone').onclick=async()=>{const say=t=>$('sndinfo').textContent=t;
  if(!ac||!sink)return say('Dieser Browser kann hier keinen Ton abspielen.');
  if(set.mute)return say('Der Ton ist ausgeschaltet. Drücke unten auf „Ton einschalten“.');
  if(+set.volume===0)return say('Die Lautstärke steht auf null.');
  try{await ac.resume();const o=ac.createOscillator(),g=ac.createGain();g.gain.value=.25;o.frequency.value=523;o.connect(g).connect(gain);o.start();o.stop(ac.currentTime+.7);
    say('Testton läuft. Wenn du nichts hörst, prüfe Lautstärke und Stummschaltung deines Geräts.');o.onended=()=>{if(paused)ac.suspend().catch(()=>{})}}
  catch{say('Der Browser hat den Ton blockiert.')}};
let sure;$('reset').onclick=()=>{if(!M)return;const b=$('reset');if(!sure){b.textContent='Wirklich?';sure=setTimeout(()=>{sure=0;b.textContent='Neustart'},2500);return}
  clearTimeout(sure);sure=0;b.textContent='Neustart';M.reset();if(paused)pause(false)};
// Full screen hides everything but game and controller; it also works where the browser refuses real full screen (iPhone).
// ---------- where the thumb controls sit: set.pos holds the middle of each moved group as a share of the screen,
// counted from the bottom, apart for upright (p) and sideways (l).
const GROUPS={dpad:$('dpad'),face:$('face'),shL:document.querySelector('#L .shs'),shR:document.querySelector('#R .shs'),select:document.querySelector('#L .pill'),start:document.querySelector('#R .pill')};
const way=()=>innerWidth>innerHeight?'l':'p';let arranging=false,drag=null;
function place(){
  const pos=set.pos?.[way()]||{},d=$('deck').getBoundingClientRect(),t=$('tools').getBoundingClientRect();
  const top=way()==='p'&&t.height&&!inFocus()?t.bottom:d.top;                 // upright, never cover the row of keys
  for(const k in GROUPS){const e=GROUPS[k];e.style.translate='';const p=pos[k];if(!p)continue;
    const b=e.getBoundingClientRect();if(!b.width)continue;
    const mid=(v,a,z,h)=>Math.max(a+h,Math.min(z-h,v)),x=mid(p[0]*innerWidth,d.left,d.right,b.width/2),y=mid((1-p[1])*innerHeight,top,d.bottom,b.height/2);
    e.style.translate=(x-b.left-b.width/2)+'px '+(y-b.top-b.height/2)+'px'}}
// Safari can still zoom on a double tap or with two thumbs: stop it here, but keep quick taps on real buttons working
{let last=0;const free=e=>!e.target.closest?.('button,select,input,label,a,dialog');
document.addEventListener('touchend',e=>{const n=e.timeStamp;if(free(e)&&n-last<500&&e.cancelable)e.preventDefault();last=n},{passive:false});
document.addEventListener('dblclick',e=>e.preventDefault());
const vv=window.visualViewport,big=()=>!!vv&&vv.scale>1.02,mark=()=>document.documentElement.classList.toggle('zoomed',big());mark();vv?.addEventListener('resize',mark);
const no=e=>{if(!big()&&e.cancelable)e.preventDefault()},o={passive:false,capture:true};
for(const n of['gesturestart','gesturechange','gestureend'])document.addEventListener(n,no,o);
document.addEventListener('touchstart',e=>{if(e.touches.length>1&&free(e))no(e)},o);
document.addEventListener('touchmove',e=>{if(e.touches.length>1)no(e)},o);
document.addEventListener('wheel',e=>{if(e.ctrlKey)no(e)},o)}
new ResizeObserver(place).observe($('deck'));addEventListener('resize',place);
function arrange(on){
  if(on&&set.padshow==='0')return toast('Blende zuerst den Controller auf dem Bildschirm ein');
  arranging=on;drag=null;if(on){resumeAfter=false;closeAll();if(!paused)pause(true);veil('')}
  document.body.classList.toggle('arrange',on);$('arr').hidden=!on;if(!on&&M)pause(false)}
$('arrBtn').onclick=()=>arrange(true);$('arrOk').onclick=()=>arrange(false);
$('arrReset').onclick=()=>{set.pos={...set.pos,[way()]:{}};saveSet();place()};
for(const s of['L','R']){const e=$(s),stop=v=>{v.preventDefault();v.stopImmediatePropagation()};
  e.addEventListener('pointerdown',v=>{if(!arranging)return;stop(v);const at=document.elementsFromPoint(v.clientX,v.clientY),k=Object.keys(GROUPS).find(k=>at.includes(GROUPS[k]));if(!k)return;
    const b=GROUPS[k].getBoundingClientRect();drag={k,id:v.pointerId,dx:b.left+b.width/2-v.clientX,dy:b.top+b.height/2-v.clientY};try{e.setPointerCapture(v.pointerId)}catch{}},true);
  e.addEventListener('pointermove',v=>{if(!arranging)return;stop(v);if(drag?.id!==v.pointerId)return;const w=way();
    set.pos={...set.pos,[w]:{...set.pos?.[w],[drag.k]:[(v.clientX+drag.dx)/innerWidth,1-(v.clientY+drag.dy)/innerHeight]}};place()},true);
  for(const n of['pointerup','pointercancel'])e.addEventListener(n,v=>{if(!arranging)return;stop(v);if(!drag)return;
    const b=GROUPS[drag.k].getBoundingClientRect(),w=way();if(set.pos?.[w]?.[drag.k])set.pos[w][drag.k]=[(b.left+b.width/2)/innerWidth,1-(b.top+b.height/2)/innerHeight];drag=null;saveSet()},true)}

function focusSet(on){document.body.classList.toggle('focus',on);place();$('full').textContent=on?'Vollbild beenden':'Vollbild';
  if(on)document.documentElement.requestFullscreen?.().catch(()=>{});else if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});release()}
const inFocus=()=>document.body.classList.contains('focus');
$('full').onclick=()=>focusSet(!inFocus());$('exit').onclick=()=>{focusSet(false);$('exit').blur()};
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&inFocus())focusSet(false)});
$('settings').onclick=()=>{show('dSettings');gpText()};
$('more').onclick=()=>{show('dMore')};
// On a phone held sideways the toolbar has no room, so the same buttons open in a dialog.
{const d=el('dialog',{id:'dMore',ariaLabel:'Menü'}),r=el('div',{className:'row'});
 for(const[i,t]of[['shelfBtn','Meine Spiele'],['open','Spiel öffnen'],['states','Spielstände'],['fast','Vorspulen'],['mute','Ton an/aus'],['full','Vollbild'],['reset','Neustart'],['settings','Einstellungen']])if(!$(i).hidden)r.append(el('button',{textContent:t,onclick:()=>{const was=resumeAfter;d.close();if(i==='reset'){M?.reset()}else $(i).click();if(was&&document.querySelector('dialog[open]'))resumeAfter=true}}));
 d.append(el('div',{},el('header',{},el('h2',{textContent:'Menü'}),el('button',{textContent:'Schließen',onclick:()=>d.close()})),r));
 d.addEventListener('close',()=>{if(resumeAfter&&!document.querySelector('dialog[open]')){resumeAfter=false;pause(false)}});document.body.append(d)}
function apply(k){if(k==='volume')applyVolume();if(k==='aspect'||k==='filter')shape();if(k==='sprites')M?.sprites?.(+set.sprites);
  if(k==='padshow')document.body.classList.toggle('keys-only',set.padshow==='0');
  if(k==='n64pad'&&M)dress(M.sys);
  if(k==='padsize')document.body.classList.toggle('bigpad',set.padsize==='big');
  if(k==='padsize'||k==='padshow')place();
  if(k==='model')document.body.dataset.model=set.model==='us'?'us':'eu';
  if((k==='region'||((k==='ps1speed'||k==='ps1pad')&&M?.sys==='ps1')||(k==='n64gfx'&&M?.sys==='n64'))&&M)toast('Das gilt ab dem nächsten Öffnen des Spiels',4000)}
for(const k of['volume','aspect','filter','region','sprites','padshow','model','diag','padsize','ps1speed','ps1pad','n64gfx','n64pad']){$(k).value=set[k];$(k).oninput=()=>{set[k]=$(k).value;saveSet();apply(k)}}
document.querySelectorAll('#tools button,#top button').forEach(b=>b.addEventListener('pointerup',()=>setTimeout(()=>b.blur())));

// ---------- start
apply('padshow');apply('model');apply('padsize');dress('snes');muteShow();drawKeys();
(async()=>{await initAudio();requestAnimationFrame(tick);
  let last;try{last=localStorage.getItem('snes.last')}catch{}
  veil('Lädt…');await cloudSoon(8000);
  const pick=async()=>{const gs=(await allGames()).sort((a,b)=>b.played-a.played);return gs.find(g=>g.id===last)||(last==='demo'?null:gs[0])};
  const g=await pick();
  if(cloudState==='wait')cloudReady.then(async()=>{if($('dShelf').open)drawShelf();if(cloud&&!g&&(await allGames()).length)toast('Deine Spiele sind jetzt unter „Meine Spiele“',5000)});
  if(!(g&&await play(g,{wait:true})))await play(DEMO)})();
}
