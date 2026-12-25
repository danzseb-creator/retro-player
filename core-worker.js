// Runs one libretro core (PS1, NES, Game Boy, GBA, Mega Drive ...) away from the page.
// Messages in: {op, id, ...}. Every one is answered with {id, ...} or {id, error}.
const CORES={ps1:'pcsx_rearmed',nes:'fceumm',gb:'gambatte',gba:'mgba',md:'genesis_plus_gx',n64:'parallel_n64'};
let m,fmt=0,frame=null,keep=[],opts={},optsNew=false,pads=[0,0],axes=[[0,0,0,0],[0,0,0,0]],rate=44100,out=48000,fps=60,snd=[],pos=0,last=[0,0],lutKey=-1,lut;
const str=s=>{const b=new TextEncoder().encode(s+'\0'),p=m._malloc(b.length);m.HEAPU8.set(b,p);keep.push(p);return p};
const strs=new Map,cstr=s=>{if(!strs.has(s))strs.set(s,str(s));return strs.get(s)};
const u32=(p,v)=>m.setValue(p,v,'i32'),u8=(p,v)=>m.setValue(p,v,'i8');
let logFn=0,gl=null,glCv=null,copy=null,ctxReset=0;const seen=new Map;
function env(cmd,p){switch(cmd&0xffff){
  case 3:u8(p,1);return 1;                                                 // may repeat a frame
  case 2:u8(p,0);return 1;
  case 10:fmt=m.getValue(p,'i32');return 1;
  case 9:u32(p,cstr('/system'));return 1;
  case 31:case 30:u32(p,cstr('/save'));return 1;
  case 27:logFn||=m.addFunction(()=>{},'viii');u32(p,logFn);return 1;
  case 15:{const k=m.UTF8ToString(m.getValue(p,'i32')),v=opts[k];if(v===undefined){u32(p+4,0);return 0}u32(p+4,cstr(v));return 1}
  case 17:u8(p,optsNew?1:0);optsNew=false;return 1;
  case 52:u32(p,0);return 1;case 39:u32(p,0);return 1;
  case 47:u32(p,7);return 1;case 49:u8(p,0);return 1;case 61:u32(p,2);return 1;
  case 24:u32(p,(1<<1)|(1<<5));return 1;
  case 32:fps=m.getValue(p+24,'double')||fps;rate=m.getValue(p+32,'double')||rate;return 1;
  case 14:{if(!glCv)return 0;                                              // the core draws with WebGL
    ctxReset=m.getValue(p+4,'i32');u32(p+8,m.addFunction(()=>0,'i'));
    u32(p+12,m.addFunction(q=>m._emscripten_GetProcAddress?m._emscripten_GetProcAddress(q):(()=>{const n=m.UTF8ToString(q);if(!seen.has(n))seen.set(n,m.addFunction(()=>0,'i'));return seen.get(n)})(),'ii'));return 1}
  case 6:case 8:case 11:case 13:case 16:case 18:case 34:case 35:case 36:case 37:case 42:case 44:case 51:case 53:case 54:case 55:case 57:case 58:case 60:case 65:case 67:case 68:case 69:return cmd===57?(u32(p,0),1):1;
  default:return 0}}
function wire(){
  const f=(g,s)=>m.addFunction(g,s);
  m._retro_set_environment(f(env,'iii'));
  m._retro_set_video_refresh(f((d,w,h,pitch)=>{if(d&&w&&h&&(d!==-1||glCv))frame={d,w,h,pitch}},'viiii'));
  m._retro_set_audio_sample_batch(f((d,n)=>{if(d&&n)snd.push(new Int16Array(m.HEAPU8.buffer,d,n*2).slice());return n},'iii'));
  m._retro_set_audio_sample(f((l,r)=>{snd.push(new Int16Array([l,r]))},'vii'));
  m._retro_set_input_poll(f(()=>{},'v'));
  m._retro_set_input_state(f((port,dev,idx,id)=>{if(port>1)return 0;
    if((dev&255)===5)return idx<2&&id<2?Math.round(axes[port][idx*2+id]*32767):0;
    return id===256?pads[port]&0xffff:pads[port]>>id&1},'iiiii'))}
// A frame as RGBA. 16-bit colours go through a table.
function rgba(){
  if(frame.d===-1){const{w,h}=frame;if(copy?.canvas.width!==w||copy.canvas.height!==h)copy=new OffscreenCanvas(w,h).getContext('2d',{alpha:false});
    copy.drawImage(glCv,0,glCv.height-h,w,h,0,0,w,h);return{bmp:copy.canvas.transferToImageBitmap(),w,h}}
  const{d,w,h,pitch}=frame,px=new Uint32Array(w*h);
  if(fmt===1){for(let y=0;y<h;y++){const s=new Uint32Array(m.HEAPU8.buffer,d+y*pitch,w);for(let x=0,o=y*w;x<w;x++){const v=s[x];px[o+x]=0xff000000|(v&255)<<16|v&0xff00|v>>16&255}}return{px,w,h}}
  if(lutKey!==fmt){lutKey=fmt;lut=new Uint32Array(65536);for(let v=0;v<65536;v++){const r=fmt===2?v>>11:v>>10&31,g=fmt===2?(v>>5&63)*255/63:(v>>5&31)*255/31,b=v&31;lut[v]=0xff000000|Math.round(b*255/31)<<16|Math.round(g)<<8|Math.round(r*255/31)}}
  for(let y=0;y<h;y++){const s=new Uint16Array(m.HEAPU8.buffer,d+y*pitch,w);for(let x=0,o=y*w;x<w;x++)px[o+x]=lut[s[x]]}
  return{px,w,h}}
// Everything the core played since the last call, at the speaker's sample rate.
function sound(){
  let n=0;for(const s of snd)n+=s.length;const a=new Int16Array(n+2);a[0]=last[0];a[1]=last[1];let o=2;for(const s of snd){a.set(s,o);o+=s.length}snd=[];
  const frames=n>>1,step=rate/out,r=new Int16Array(Math.max(0,Math.ceil((frames-pos)/step))*2);let k=0;
  if(!frames)return r;
  while(pos<frames){const i=pos|0,t=pos-i;r[k++]=a[i*2]+(a[i*2+2]-a[i*2])*t;r[k++]=a[i*2+1]+(a[i*2+3]-a[i*2+1])*t;pos+=step}
  pos-=frames;last=[a[n],a[n+1]];return r.subarray(0,k).slice()}

// A file on the user's device, read block by block when the game asks for it.
function lazyFile(dir,name,blob){
  const node=m.FS.create(dir+'/'+name,0o444)&&m.FS.lookupPath(dir+'/'+name).node,B=1<<18,cache=new Map,rd=new FileReaderSync;
  const block=i=>{let b=cache.get(i);if(b){cache.delete(i);cache.set(i,b);return b}
    b=new Uint8Array(rd.readAsArrayBuffer(blob.slice(i*B,(i+1)*B)));cache.set(i,b);if(cache.size>32)cache.delete(cache.keys().next().value);return b};
  node.usedBytes=blob.size;
  node.node_ops={...node.node_ops,getattr:n=>({dev:1,ino:n.id,mode:n.mode,nlink:1,uid:0,gid:0,rdev:0,size:blob.size,atime:new Date(0),mtime:new Date(0),ctime:new Date(0),blksize:4096,blocks:Math.ceil(blob.size/4096)})};
  node.stream_ops={...node.stream_ops,
    llseek:(s,off,wh)=>{const p=off+(wh===1?s.position:wh===2?blob.size:0);if(p<0)throw new m.FS.ErrnoError(28);return p},
    read:(s,buf,o,len,p)=>{len=Math.min(len,blob.size-p);if(len<=0)return 0;let done=0;
      while(done<len){const i=Math.floor((p+done)/B),b=block(i),at=(p+done)-i*B,n=Math.min(len-done,b.length-at);if(n<=0)break;buf.set(b.subarray(at,at+n),o+done);done+=n}return done}}}

const base=n=>n.split(/[\\/]/).pop(),ext=n=>(n.match(/\.([^.]+)$/)||[])[1]?.toLowerCase()||'';
async function cue(files){                                                  // a cue sheet that names the files exactly as mounted
  const c=files.find(f=>ext(f.name)==='cue'),bins=files.filter(f=>ext(f.name)!=='cue').sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
  if(c){let missing=null;const txt=(await c.blob.text()).replace(/^(\s*FILE\s+)"?(.+?)"?(\s+\w+\s*)$/gmi,(_,a,n,z)=>{
      const want=base(n).toLowerCase(),f=bins.find(b=>b.name.toLowerCase()===want)||(bins.length===1?bins[0]:null);if(!f)missing||=base(n);return a+'"'+(f?.name||n)+'"'+z});
    if(missing)throw Error('Zu diesem Spiel fehlt die Datei „'+missing+'“. Wähle die .cue-Datei und alle .bin-Dateien zusammen aus.');return txt}
  return bins.map((b,i)=>`FILE "${b.name}" BINARY\n  TRACK ${String(i+1).padStart(2,'0')} ${i?'AUDIO\n    INDEX 00 00:00:00\n    INDEX 01 00:02:00':'MODE2/2352\n    INDEX 01 00:00:00'}`).join('\n')+'\n'}

const api={
  async init({core:sys,files,rate:r,region,analog,clock,gfx,sram}){
    const glue=await import('./cores/'+CORES[sys]+'_libretro.js');
    const gles=sys==='n64'&&gfx!=='soft';if(gles)glCv=new OffscreenCanvas(640,480);
    m=await glue.default({...gles&&{canvas:glCv},print:()=>{},printErr:()=>{},noInitialRun:true});out=r;
    for(const d of['/system','/save','/game'])try{m.FS.mkdir(d)}catch{}
    opts={pcsx_rearmed_psxclock:clock||'57',pcsx_rearmed_region:['auto','NTSC','PAL'][region]||'auto',pcsx_rearmed_show_bios_bootlogo:'disabled',pcsx_rearmed_memcard2:'disabled',
      genesis_plus_gx_region_detect:['auto','ntsc-u','pal'][region]||'auto',fceumm_region:['Auto','NTSC','PAL'][region]||'Auto',gambatte_gb_colorization:'auto',mgba_skip_bios:'ON'};
    if(sys==='n64')Object.assign(opts,{'parallel-n64-gfxplugin':gles?'glide64':'angrylion','parallel-n64-rspplugin':gles?'auto':'cxd4','parallel-n64-cpucore':'cached_interpreter',
      'parallel-n64-screensize':gfx==='light'?'320x240':'640x480','parallel-n64-pak1':'memory','parallel-n64-astick-deadzone':'0','parallel-n64-alt-map':'enabled'});
    if(gles){const c=m.GL.createContext(glCv,{majorVersion:2,alpha:false,depth:true,stencil:true,antialias:false,preserveDrawingBuffer:true});if(!c)throw Error('Dieses Gerät oder dieser Browser unterstützt die Grafik für das Nintendo 64 nicht.');m.GL.makeContextCurrent(c)}
    wire();m._retro_init();
    let path;
    if(sys==='ps1'){
      const list=files.map(f=>({name:base(f.name).replace(/["]/g,''),blob:f.blob}));
      for(const f of list)if(ext(f.name)!=='cue')lazyFile('/game',f.name,f.blob);
      const main=list.find(f=>['chd','pbp','iso','exe'].includes(ext(f.name)));
      if(main&&list.length===1)path='/game/'+main.name;
      else{path='/game/disc.cue';m.FS.writeFile(path,await cue(list))}
    }else if(sys==='n64')path='/game/'+base(files[0].name);
    else{path='/game/'+base(files[0].name);m.FS.writeFile(path,new Uint8Array(await files[0].blob.arrayBuffer()))}
    const gi=m._malloc(16);let data=0,size=0;
    if(sys!=='ps1'){const b=sys==='n64'?new Uint8Array(await files[0].blob.arrayBuffer()):m.FS.readFile(path);size=b.length;data=m._malloc(size);m.HEAPU8.set(b,data);keep.push(data)}
    u32(gi,str(path));u32(gi+4,data);u32(gi+8,size);u32(gi+12,0);
    if(!(m._retro_load_game(gi)&255))throw Error(sys==='ps1'?'Diese Datei ist keine PlayStation-CD, die der Emulator lesen kann.':'Diese Datei ist kein Spiel, das der Emulator lesen kann.');
    if(sys==='n64'){m._free(data);keep.splice(keep.indexOf(data),1)}
    const av=m._malloc(64);m._retro_get_system_av_info(av);fps=m.getValue(av+24,'double')||60;rate=m.getValue(av+32,'double')||44100;m._free(av);
    if(ctxReset)m.dynCall?m.dynCall('v',ctxReset,[]):m.dynCall_v(ctxReset);
    for(const p of[0,1])m._retro_set_controller_port_device(p,sys==='ps1'&&analog?517:1);
    if(sram)api.setSram({data:sram});
    return{fps}},
  run({n,pads:p,axes:x,sound:want}){pads=p;if(x)axes=x;frame=null;
    const t=performance.now();for(let i=0;i<n;i++)m._retro_run();
    const f=frame?rgba():null,s=sound();return{f,s:want?s:null,fps,ms:performance.now()-t,$t:[f?.px?.buffer,f?.bmp,want?s.buffer:null].filter(Boolean)}},
  save(){const n=m._retro_serialize_size(),p=m._malloc(n);let d=null;if(p&&m._retro_serialize(p,n)&255)d=m.HEAPU8.slice(p,p+n);m._free(p);return{d,$t:d?[d.buffer]:[]}},
  load({data}){const p=m._malloc(data.length);m.HEAPU8.set(data,p);const ok=m._retro_unserialize(p,data.length)&255;m._free(p);snd=[];pos=0;return{ok:!!ok}},
  sram(){const n=m._retro_get_memory_size(0),p=n&&m._retro_get_memory_data(0);return{d:p?m.HEAPU8.slice(p,p+n):null}},
  setSram({data}){const n=m._retro_get_memory_size(0),p=n&&m._retro_get_memory_data(0);if(!p)return{ok:false};m.HEAPU8.set(data.subarray(0,n),p);return{ok:data.length<=n}},
  option({key,value}){opts[key]=value;optsNew=true},reset(){m._retro_reset()}};
let line=Promise.resolve();
onmessage=e=>{const{op,id,...a}=e.data;line=line.then(async()=>{try{const{$t=[],...r}=await api[op](a)||{};postMessage({id,...r},$t)}catch(x){postMessage({id,error:x?.message||String(x)})}})};
