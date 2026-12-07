const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const code=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const start=code.indexOf('  function showViewerPhoto(){');
const end=code.indexOf('  function localImages(',start);
assert(start>0&&end>start,'Gallery viewer functions must remain available');
const viewerCode=code.slice(start,end);
const elements=new Map();
const get=id=>{
  if(!elements.has(id))elements.set(id,{
    disabled:false,textContent:'',src:'',open:false,
    showModal(){this.open=true;},close(){this.open=false;},
    removeAttribute(name){delete this[name];}
  });
  return elements.get(id);
};
let n=0;const revoked=[];
const ctx={
  $:get,Date,
  URL:{createObjectURL:()=>`blob:view-${++n}`,revokeObjectURL:url=>revoked.push(url)},
  window:{WC_PHOTO_NAMING:{photoFileName:p=>'B_3544_Boiler_'+p.id+'.jpg'}},
  console
};
vm.runInNewContext(
  'let viewerPhotos=[],viewerIndex=-1,viewerTouch=null,selectedPhoto=null,detailURL=null;\n'+viewerCode,
  ctx
);
const p=id=>({id,createdAt:Date.parse('2026-11-08T19:10:23Z'),blob:{size:1024},location:{path:'Building 3544 / Boiler Room'},backupVerifiedAt:null});
const items=[p('one'),p('two'),p('three')];
ctx.showDetails(items[0],items);
assert.equal(get('photo-dialog').open,true);
assert.equal(get('viewer-position').textContent,'1 of 3');
assert.equal(get('viewer-previous').disabled,true);
assert.equal(get('viewer-next').disabled,false);
assert.equal(get('detail-image').src,'blob:view-1');
ctx.moveViewer(1);
assert.equal(get('viewer-position').textContent,'2 of 3');
assert.equal(get('detail-image').src,'blob:view-2');
assert.deepEqual(revoked,['blob:view-1'],'Release previous full-size object URL on navigation');
ctx.startViewerTouch({touches:[{clientX:320,clientY:130}]});
ctx.endViewerTouch({changedTouches:[{clientX:115,clientY:142}]});
assert.equal(get('viewer-position').textContent,'3 of 3','Swipe left advances to next photo');
assert.equal(get('viewer-next').disabled,true);
ctx.startViewerTouch({touches:[{clientX:80,clientY:220}]});
ctx.endViewerTouch({changedTouches:[{clientX:260,clientY:235}]});
assert.equal(get('viewer-position').textContent,'2 of 3','Swipe right goes to previous photo');
ctx.startViewerTouch({touches:[{clientX:150,clientY:100}]});
ctx.endViewerTouch({changedTouches:[{clientX:160,clientY:320}]});
assert.equal(get('viewer-position').textContent,'2 of 3','Vertical scrolling must not change photo');
ctx.moveViewer(-1);
ctx.moveViewer(-1);
assert.equal(get('viewer-position').textContent,'1 of 3','Must stop at first image');
ctx.showDetails(items[2],items);
assert.equal(get('viewer-position').textContent,'3 of 3','Tapping last image opens viewer at its correct index');
ctx.closeDialog();
assert.equal(get('photo-dialog').open,false);
assert.equal(get('detail-image').src,undefined);
assert(revoked.includes('blob:view-6'),'Viewer must revoke its active image URL on close');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
for(const id of ['photo-dialog','viewer-position','viewer-previous','viewer-next','viewer-share','photo-viewer-stage','detail-image','close-dialog']){
  assert(html.includes('id="'+id+'"'),'Missing photo viewer control '+id);
}
assert(!html.includes('id="select-preview-photo"'),'Photo view should not have a selection button');
assert(code.includes("addEventListener('touchstart',startViewerTouch"),'Touch events must be wired');
assert(code.includes("addEventListener('touchend',endViewerTouch"),'Touch swipe completion must be wired');
assert(code.includes("event.key==='ArrowLeft'||event.key==='ArrowRight'"),'Keyboard previous/next support required');
assert(code.includes("navigator.share({files:[file]})"),'Viewer Share must send one original named file, without separate text');
assert(code.includes("$('viewer-share').addEventListener('click',shareViewerPhoto)"),'Viewer Share button must be wired');

console.log('PASS: Full-screen viewer navigates photos by swipe and buttons, respects folder order, cleans object URLs');
