const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const begin=app.indexOf('  function setViewerInfo(open){'),end=app.indexOf('  function localImages(',begin);
assert(begin>0&&end>begin,'Viewer code must remain directly testable');
const nodes=new Map();
function get(id){
 if(!nodes.has(id)){
  const flags=new Set();
  const e={disabled:false,textContent:'',src:'',open:false,hidden:false,offsetWidth:393,style:{},attributes:{},
   classList:{toggle:(name,force)=>{force?flags.add(name):flags.delete(name);return flags.has(name)},contains:name=>flags.has(name)},
   setAttribute(name,val){this.attributes[name]=val;},showModal(){this.open=true;},close(){this.open=false;},
   removeAttribute(name){delete this[name];}};
  if(id==='photo-viewer-stage'){e.clientWidth=393;e.clientHeight=760;e.getBoundingClientRect=()=>({left:0,top:0,width:393,height:760});}
  if(id==='detail-image'){e.naturalWidth=1200;e.naturalHeight=1600;}
  nodes.set(id,e);
 }
 return nodes.get(id);
}
let count=0,timerId=0;const revoked=[],timers=new Map();
const ctx={$:get,Date,Math,
 URL:{createObjectURL:()=> 'blob:view-'+(++count),revokeObjectURL:u=>revoked.push(u)},
 window:{WC_PHOTO_NAMING:{photoFileName:p=>'Building_3544_Boiler_'+p.id+'.jpg'},matchMedia:()=>({matches:false})},
 setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},
 clearTimeout:id=>timers.delete(id),console};
vm.runInNewContext("let viewerPhotos=[],viewerIndex=-1,viewerGesture=null,viewerZoom={scale:1,x:0,y:0},viewerControlsVisible=true,viewerSuppressClick=false,selectedPhoto=null,detailURL=null,viewerSlideUrls=[],viewerAnimating=false,viewerSlideStep=0,viewerSlideTimer=null;\n"+app.slice(begin,end),ctx);
const photo=id=>({id,createdAt:Date.parse('2026-11-08T19:10:23Z'),blob:{size:1024},location:{path:'Building 3544 / Boiler Room'}});
const photos=[photo('one'),photo('two'),photo('three')],t=(x,y)=>({clientX:x,clientY:y});
const ts=a=>ctx.startViewerTouch({touches:a}),tm=a=>ctx.moveViewerTouch({touches:a,preventDefault(){}}),
 te=(changed,touches=[])=>ctx.endViewerTouch({changedTouches:changed,touches,cancelable:true,preventDefault(){}});
const finish=()=>ctx.viewerSlideTransitionEnd({target:get('photo-viewer-track'),propertyName:'transform'});
const tap=()=>ctx.tapViewerStage({target:{closest:()=>null}});
ctx.showDetails(photos[0],photos);
assert.equal(get('photo-dialog').open,true);
assert.equal(get('viewer-position').textContent,'1 of 3');
assert.equal(get('viewer-info-panel').hidden,true);
assert.equal(get('viewer-prev-image').src,undefined,'First photo has no preceding photo');
assert.equal(get('viewer-next-image').src,'blob:view-2','Adjacent image is already prepared');
assert.equal(get('viewer-previous').disabled,true);
assert.equal(get('detail-image').src,'blob:view-1');
assert.match(get('photo-viewer-track').style.transform,/-33\.333333%/);
ctx.setViewerInfo(true);
assert.equal(get('viewer-info-panel').hidden,false,'Info appears only on request');
assert.match(get('detail-info').textContent,/Building 3544 \/ Boiler Room/);
ctx.setViewerInfo(false);
// The outgoing image stays visible while the incoming photo slides with the finger.
ts([t(320,130)]);tm([t(180,142)]);
assert.match(get('photo-viewer-track').style.transform,/-140px/,'Track follows finger while dragging');
assert.equal(get('viewer-position').textContent,'1 of 3','Metadata does not jump during drag');
assert(get('viewer-next-image').src,'Neighbor photo remains rendered during gesture');
te([t(180,142)]);
assert.match(get('photo-viewer-track').style.transition,/275ms/,'Swipe settles using easing');
assert.equal(get('viewer-position').textContent,'1 of 3','Current image remains until animation completes');
finish();
assert.equal(get('viewer-position').textContent,'2 of 3','Transition completion updates current photo');
assert.equal(get('viewer-prev-image').src,'blob:view-4','After snap, previous neighbor is reloaded');
assert(get('viewer-next-image').src,'Third image is ready for the next swipe');
assert(revoked.includes('blob:view-1'),'Outgoing object URLs are released after animation');
assert.equal(timers.size,0,'Animation fallback timer is canceled when CSS transition finishes');
// Opposite swipe should animate backward; no hard replacement at finger release.
ts([t(80,220)]);tm([t(260,235)]);te([t(260,235)]);
assert.equal(get('viewer-position').textContent,'2 of 3');
finish();assert.equal(get('viewer-position').textContent,'1 of 3');
// Small swipe snaps back without changing images.
ts([t(220,100)]);tm([t(201,102)]);te([t(201,102)]);
assert.equal(get('viewer-position').textContent,'1 of 3');
finish();assert.equal(get('viewer-position').textContent,'1 of 3');
assert.match(get('photo-viewer-track').style.transform,/-33\.333333%/);
// Edge swipe resists instead of exposing an imaginary fourth photo.
ts([t(180,230)]);tm([t(340,232)]);
assert(Math.abs(Number(get('photo-viewer-track').style.transform.match(/\+ ([0-9.]+)px/)[1])-36.8)<1e-6,'First-photo overscroll should have resistance');
te([t(340,232)]);finish();
assert.equal(get('viewer-position').textContent,'1 of 3');
// Vertical gestures must never switch pictures.
ts([t(150,100)]);tm([t(160,320)]);te([t(160,320)]);
assert.equal(get('viewer-position').textContent,'1 of 3');
// Pinch and pan must never trigger slide navigation.
ts([t(145,230),t(245,230)]);tm([t(110,230),t(280,230)]);
assert.match(get('detail-image').style.transform,/scale\(1\.7\)/,'Pinch enlarges the picture');
te([t(110,230),t(280,230)]);
ctx.moveViewer(1);assert.equal(get('viewer-position').textContent,'1 of 3','Zoomed image cannot switch photos');
const beforePan=get('detail-image').style.transform;
ts([t(180,260)]);tm([t(230,320)]);te([t(230,320)]);
assert.notEqual(get('detail-image').style.transform,beforePan,'One finger pans an enlarged photo');
ts([t(95,230),t(285,230)]);tm([t(165,230),t(215,230)]);te([t(165,230),t(215,230)]);
assert.equal(get('detail-image').style.transform,'','Pinch out to fit resets zoom');
ctx.moveViewer(1);assert.equal(get('viewer-position').textContent,'1 of 3','Button transition should not jump immediately');
finish();assert.equal(get('viewer-position').textContent,'2 of 3');
ts([t(210,290)]);te([t(210,290)]);tap();
assert.equal(get('photo-dialog').classList.contains('photo-viewer-controls-hidden'),true);
tap();assert.equal(get('photo-dialog').classList.contains('photo-viewer-controls-hidden'),false);
ctx.setViewerInfo(true);tap();assert.equal(get('viewer-info-panel').hidden,true);
ctx.showDetails(photos[2],photos);assert.equal(get('viewer-position').textContent,'3 of 3');
const last=get('detail-image').src;ctx.closeDialog();
assert.equal(get('photo-dialog').open,false);
assert(revoked.includes(last),'Close revokes active photo URL');
assert.equal(get('viewer-next-image').src,undefined,'Close releases adjacent images');
assert.equal(get('detail-image').style.transform,'','Close resets zoom');
assert.equal(timers.size,0,'No lingering animation timers on close');
// Reduced motion must skip animation while keeping neighbor logic correct.
ctx.window.matchMedia=()=>({matches:true});
ctx.showDetails(photos[0],photos);ctx.moveViewer(1);
assert.equal(get('viewer-position').textContent,'2 of 3','Reduced-motion preference switches without animation');
ctx.closeDialog();
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
for(const id of ['photo-dialog','photo-viewer-track','viewer-prev-image','viewer-next-image','viewer-position','viewer-share','viewer-info-toggle','viewer-info-panel','photo-viewer-stage','detail-image','close-dialog'])
 assert(html.includes('id="'+id+'"'),'Viewer UI missing '+id);
assert(app.includes("addEventListener('transitionend',viewerSlideTransitionEnd)"),'Track animation must settle on transitionend');
assert(app.includes("addEventListener('touchmove',moveViewerTouch,{passive:false})"),'Finger movement must update track');
assert(!html.includes('class="photo-viewer-footer"'),'Keep the clean full-screen viewer');
assert(app.includes("navigator.share({files:[file]})"),'Sharing must still be file-only');
console.log('PASS: Finger-following photo carousel, adjacent images, smooth settle, boundaries, pinch, pan and cleanup');
