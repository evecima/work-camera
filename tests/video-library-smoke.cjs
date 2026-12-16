const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {File}=require('node:buffer');
class El{
  constructor(tag='div'){
    this.tag=tag;this.children=[];this.listeners={};this.attrs={};this.style={};
    this.textContent='';this.className='';this.hidden=false;this.disabled=false;this.open=false;
    const classes=new Set();
    this.classList={add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),
      toggle:(c,val)=>{const yes=val===undefined?!classes.has(c):!!val;yes?classes.add(c):classes.delete(c);return yes;}};
  }
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this[k];}
  addEventListener(k,fn){this.listeners[k]=fn;}
  click(){this.listeners.click?.();}
  remove(){}
  pause(){this.paused=true;}
  load(){}
  showModal(){this.open=true;}
  close(){this.open=false;}
}
async function run(){
  const elems=new Map(),$=id=>{
    if(!elems.has(id))elems.set(id,new El());
    return elems.get(id);
  };
  const revoked=[],downloads=[];
  let n=0,confirmed=false,typed='NO',shared=null,homeRenders=0;
  const doc={getElementById:$,createElement:tag=>new El(tag),body:{append:a=>downloads.push(a)}};
  const sandbox={window:{},document:doc,Date,Blob,File,Map,Set,TextEncoder,
    URL:{createObjectURL:()=> 'blob:work-video-'+(++n),revokeObjectURL:url=>revoked.push(url)},
    navigator:{share:args=>{shared=args;return Promise.resolve();},canShare:()=>true},
    confirm:()=>confirmed,prompt:()=>typed,setTimeout:(fn,ms)=>ms>=60000?0:setTimeout(fn,ms),clearTimeout,console};
  for(const name of ['photo-naming.js','gallery-bulk.js','video-library.js'])
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../'+name),'utf8'),sandbox,{filename:name});
  const mod=sandbox.window.WC_VIDEO_LIBRARY;
  assert(mod&&typeof mod.init==='function'&&typeof mod.render==='function');
  const video=(id,building,area,unit,name,type)=>({
    id,createdAt:Date.parse('2026-12-15T19:35:22Z'),createdTimezoneOffsetMinutes:300,
    filename:name,mime:type,blob:new Blob(['original work video '+id],{type}),
    location:{group:'buildings',building,area,unit,key:'b:'+building,path:'Building '+building+' / '+(area==='apartment'?'Apartment / Apt '+unit:'Boiler Room')}
  });
  let records=[
    video('one','3525','apartment','22C','IMG_0001.MOV','video/quicktime'),
    video('two','3525','apartment','22C','clip.mp4','video/mp4'),
    video('three','3544','boiler',null,'inspection.mov','video/quicktime')
  ];
  let removed=[];
  mod.init({
    listVideos:async()=>records,
    updateVideo:async v=>{records=records.map(x=>x.id===v.id?v:x);},
    deleteVideo:async id=>{removed.push(id);records=records.filter(v=>v.id!==id);},
    renderHome:async()=>{homeRenders++;},
    facilities:[{id:'school',label:'Montessori School'}]
  });
  assert(mod.validateVideo(new File(['clip'],'x.MOV',{type:'video/quicktime'})).ok);
  assert(mod.validateVideo(new File(['clip'],'x.mp4',{type:'video/mp4'})).ok);
  assert(!mod.validateVideo(new File(['file'],'x.pdf',{type:'application/pdf'})).ok);
  assert(!mod.validateVideo({size:mod.MAX_VIDEO_BYTES+1,name:'huge.mov',type:'video/quicktime'}).ok);
  assert.match(mod.videoFileName(records[0]),/^Building_3525_Apt_22C_2026-12-15_14-35-22_one\.mov$/);
  assert.match(mod.videoFileName(records[1]),/\.mp4$/);
  assert.match(mod.videoFileName(records[2]),/Building_3544_Boiler_Room/);
  const buttons=()=> $('video-library-grid').children;
  const folder=label=>buttons().find(el=>el.attrs['aria-label']?.startsWith('Open '+label+','));
  await mod.render();
  assert.match($('video-library-summary').textContent,/3 videos/);
  assert(folder('Building 3525')&&folder('Building 3544'),'Root shows only buildings with videos');
  folder('Building 3525').click();await new Promise(ok=>setTimeout(ok,5));
  assert(folder('Apartments'),'Building folder contains Apartments area');
  folder('Apartments').click();await new Promise(ok=>setTimeout(ok,5));
  assert(folder('Apt 22C'),'Apartment area contains unit folder');
  folder('Apt 22C').click();await new Promise(ok=>setTimeout(ok,5));
  assert.equal(buttons().length,2,'Only videos belonging to selected apartment are visible');
  assert(buttons().every(x=>x.className==='video-card'));
  buttons()[0].click();
  assert($('video-dialog').open,'Tap opens playback');
  assert.match($('work-video-player').src,/^blob:work-video-/);
  assert.match($('video-detail-info').textContent,/Building 3525/);
  assert.match($('video-detail-info').textContent,/2026/);
  $('video-share').click();await Promise.resolve();
  assert.deepEqual(Object.keys(shared),['files'],'Video share must contain only the file, not caption/text');
  assert.equal(shared.files.length,1);
  assert.match(shared.files[0].name,/Building_3525_Apt_22C.*\.mov$/);
  assert.equal(shared.files[0].type,'video/quicktime');
  $('video-download').click();
  assert.equal(downloads.length,1,'Download must use a single named video file');
  assert.match(downloads[0].download,/\.mov$/);
  assert($('video-dialog-status').textContent.includes('Verify'));
  $('video-verify').click();
  await new Promise(ok=>setTimeout(ok,5));
  assert(!records[0].backupVerifiedAt,'Confirmation declined must not mark copy verified');
  confirmed=true;
  $('video-verify').click();await new Promise(ok=>setTimeout(ok,15));
  assert(records[0].backupVerifiedAt,'Backup verification must be stored only after explicit confirmation');
  assert.match($('video-detail-info').textContent,/Computer backup verified/);
  assert.equal($('video-verify').disabled,true,'Verified status updated without restarting player');
  assert.equal(homeRenders,1);
  confirmed=false;
  $('video-delete').click();await new Promise(ok=>setTimeout(ok,5));
  assert.equal(removed.length,0,'Delete canceled must keep the video');
  confirmed=true;typed='NO';
  $('video-delete').click();await new Promise(ok=>setTimeout(ok,5));
  assert.equal(removed.length,0,'Typed DELETE is mandatory');
  typed='DELETE';
  $('video-delete').click();await new Promise(ok=>setTimeout(ok,20));
  assert.deepEqual(removed,['one']);
  assert(records.some(v=>v.id==='two'),'Unselected videos remain');
  assert(records.some(v=>v.id==='three'),'Other building videos remain');
  assert(!$('video-dialog').open,'Deleting video closes playback');
  assert(revoked.length>0,'Object URLs are released');
  $('video-folder-back').click();await new Promise(ok=>setTimeout(ok,5));
  assert(folder('Apt 22C'),'Back returns to apartment folder list');
  const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  const worker=fs.readFileSync(path.join(__dirname,'../service-worker.js'),'utf8');
  assert(app.includes("indexedDB.open('work-camera-v1',2)"),'IndexedDB version upgrade required');
  assert(app.includes("db.createObjectStore('videos'"),'New videos store required');
  assert(!app.includes("deleteObjectStore('photos'"),'Never touch existing photo store');
  assert(html.includes('accept="video/*" capture="environment"'),'iPhone native video capture required');
  assert(html.indexOf('video-library.js?v=3.14.0')<html.indexOf('app.js?v=3.14.0'),'Video browser module must load before app');
  assert(worker.includes('video-library.js?v=3.14.0'),'Offline shell must cache video module');
  assert(app.includes("await addVideo(file,file.name)"),'App must persist chosen video');
  assert(app.includes("if(view==='videos')await window.WC_VIDEO_LIBRARY.render()"),'Video library navigation must be wired');
  assert(app.includes("window.WC_VIDEO_LIBRARY.close()"),'Playback must stop on navigation');
  console.log('PASS: Native video capture wiring, folder hierarchy, video playback, safe naming/sharing/download, verified backup and protected deletion');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
