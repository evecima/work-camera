const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const begin=app.indexOf('  function setViewerInfo(open){'),end=app.indexOf('  function localImages(',begin);
assert(begin>0&&end>begin,'Viewer code must remain directly testable');
// Unlike simple state tests, simulate actual DOM node reparenting. The end-of-swipe
// defect was caused by re-centering the OLD image and replacing its src with the
// incoming blob, which allowed WebKit to paint an unwanted final jump.
function node(id){
 const flags=new Set();
 return {id,style:{},attributes:{},textContent:'',disabled:false,hidden:false,open:false,alt:'',
  offsetWidth:393,src:undefined,
  classList:{toggle:(n,yes)=>{yes?flags.add(n):flags.delete(n);return flags.has(n)},contains:n=>flags.has(n)},
  setAttribute(name,val){this.attributes[name]=val;},removeAttribute(name){
    if(name==='src')delete this.src;
    else if(name==='id')this.id=null;
    else delete this.attributes[name];
  },showModal(){this.open=true;},close(){this.open=false;}};
}
const prev=node('viewer-prev-image'),center=node('detail-image'),next=node('viewer-next-image');
center.naturalWidth=1200;center.naturalHeight=1600;
prev.naturalWidth=1200;prev.naturalHeight=1600;
next.naturalWidth=1200;next.naturalHeight=1600;
const pages=[prev,center,next].map(img=>{
 const el=node(null);el.image=img;img.parentElement=el;return el;
});
const track=node('photo-viewer-track');
track.children=[...pages];
track.appendChild=function(page){
 this.children.splice(this.children.indexOf(page),1);this.children.push(page);return page;
};
track.insertBefore=function(page,reference){
 this.children.splice(this.children.indexOf(page),1);
 this.children.splice(this.children.indexOf(reference),0,page);return page;
};
Object.defineProperty(track,'firstChild',{get(){return this.children[0];}});
const other=new Map([['photo-viewer-track',track]]);
function get(id){
 for(const img of [prev,center,next])if(img.id===id)return img;
 if(!other.has(id)){
  const e=node(id);
  if(id==='photo-viewer-stage'){
    e.clientWidth=393;e.clientHeight=760;
    e.getBoundingClientRect=()=>({left:0,top:0,width:393,height:760});
  }
  other.set(id,e);
 }
 return other.get(id);
}
let count=0,timerId=0;const revoked=[],timers=new Map();
const ctx={$:get,Date,Math,Object,
 URL:{createObjectURL:()=> 'blob:view-'+(++count),revokeObjectURL:u=>revoked.push(u)},
 window:{WC_PHOTO_NAMING:{photoFileName:p=>'Building_3544_Boiler_'+p.id+'.jpg'},matchMedia:()=>({matches:false})},
 setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},
 clearTimeout:id=>timers.delete(id),console};
vm.runInNewContext("let viewerPhotos=[],viewerIndex=-1,viewerGesture=null,viewerZoom={scale:1,x:0,y:0},viewerControlsVisible=true,viewerSuppressClick=false,selectedPhoto=null,detailURL=null,viewerSlideUrls={prev:null,next:null},viewerAnimating=false,viewerSlideStep=0,viewerSlideTimer=null;\n"+app.slice(begin,end),ctx);
const photo=id=>({id,createdAt:Date.parse('2026-11-08T19:10:23Z'),blob:{size:1024},location:{path:'Building 3544 / Boiler Room'}});
const photos=[photo('one'),photo('two'),photo('three'),photo('four')],t=(x,y)=>({clientX:x,clientY:y});
const ts=a=>ctx.startViewerTouch({touches:a}),tm=a=>ctx.moveViewerTouch({touches:a,preventDefault(){}}),
 te=(changed,touches=[])=>ctx.endViewerTouch({changedTouches:changed,touches,cancelable:true,preventDefault(){}});
const finish=()=>ctx.viewerSlideTransitionEnd({target:track,propertyName:'transform'});
const tap=()=>ctx.tapViewerStage({target:{closest:()=>null}});
ctx.showDetails(photos[0],photos);
assert.equal(get('photo-dialog').open,true);
assert.equal(get('viewer-position').textContent,'1 of 4');
assert.equal(get('viewer-info-panel').hidden,true);
assert.equal(get('viewer-prev-image').src,undefined);
assert.equal(get('viewer-next-image').src,'blob:view-2','Next photo must be loaded before swipe begins');
assert.equal(get('detail-image').src,'blob:view-1');
assert.strictEqual(track.children[1].image,get('detail-image'));
ctx.setViewerInfo(true);
assert.match(get('detail-info').textContent,/Building_3544_Boiler_one\.jpg/);
ctx.setViewerInfo(false);
// The outgoing picture follows the finger while the preloaded incoming picture enters.
const arriving=get('viewer-next-image'),arrivingUrl=arriving.src;
ts([t(320,130)]);tm([t(180,142)]);
assert.match(track.style.transform,/-140px/,'Slide follows the moving finger');
assert.strictEqual(track.children[2].image,arriving);
te([t(180,142)]);
assert.match(track.style.transition,/275ms/,'Slide eases to next image');
assert.equal(get('viewer-position').textContent,'1 of 4','Current photo remains active until transition completes');
finish();
assert.equal(get('viewer-position').textContent,'2 of 4');
assert.strictEqual(get('detail-image'),arriving,
 'Critical: decoded incoming IMG node itself becomes the center, without swapping its src');
assert.equal(get('detail-image').src,arrivingUrl,'The already visible incoming bitmap must not reload');
assert(!revoked.includes(arrivingUrl),'Incoming photo URL must remain valid after transition');
assert.equal(get('viewer-prev-image').src,'blob:view-1','Outgoing center becomes previous photo');
assert.equal(get('viewer-next-image').src,'blob:view-3','Only the off-screen new neighbor is loaded');
assert.strictEqual(track.children[1].image,get('detail-image'),'Track re-centers on the same visible image node');
assert.match(track.style.transform,/-33\.333333%/);
assert.equal(track.style.transition,'none');
assert.equal(timers.size,0,'Completion cancels fallback timer');
// Reverse direction preserves the previously visible IMG, without a sudden jump.
const arrivingBack=get('viewer-prev-image'),arrivingBackUrl=arrivingBack.src;
ts([t(80,220)]);tm([t(260,235)]);te([t(260,235)]);
finish();
assert.equal(get('viewer-position').textContent,'1 of 4');
assert.strictEqual(get('detail-image'),arrivingBack);
assert.equal(get('detail-image').src,arrivingBackUrl);
assert(!revoked.includes(arrivingBackUrl));
assert.strictEqual(track.children[1].image,get('detail-image'));
// Cancelled gesture snaps back without DOM reparenting or photo replacement.
const current=get('detail-image');
ts([t(220,100)]);tm([t(201,102)]);te([t(201,102)]);
finish();
assert.strictEqual(get('detail-image'),current);
assert.equal(get('viewer-position').textContent,'1 of 4');
// First-photo edge gently resists and returns to the same bitmap.
ts([t(180,230)]);tm([t(340,232)]);
assert(Math.abs(Number(track.style.transform.match(/\+ ([0-9.]+)px/)[1])-36.8)<1e-6);
te([t(340,232)]);finish();
assert.strictEqual(get('detail-image'),current);
// Going through 4 images keeps their original JPEG blobs and decoded element stable.
for(let i=0;i<3;i++){
 const incoming=get('viewer-next-image'),src=incoming.src;
 ctx.moveViewer(1);finish();
 assert.strictEqual(get('detail-image'),incoming);
 assert.equal(get('detail-image').src,src);
 assert.strictEqual(track.children[1].image,incoming);
 assert.equal(get('viewer-position').textContent,(i+2)+' of 4');
}
assert.equal(get('viewer-next-image').src,undefined,'Last image has no new neighbor');
// Pinch-to-zoom and pan remain separate and cannot trigger slide navigation.
ts([t(145,230),t(245,230)]);tm([t(110,230),t(280,230)]);
assert.match(get('detail-image').style.transform,/scale\(1\.7\)/);
te([t(110,230),t(280,230)]);
ctx.moveViewer(-1);assert.equal(get('viewer-position').textContent,'4 of 4');
const beforePan=get('detail-image').style.transform;
ts([t(180,260)]);tm([t(230,320)]);te([t(230,320)]);
assert.notEqual(get('detail-image').style.transform,beforePan);
ts([t(95,230),t(285,230)]);tm([t(165,230),t(215,230)]);te([t(165,230),t(215,230)]);
assert.equal(get('detail-image').style.transform,'');
ctx.moveViewer(-1);finish();assert.equal(get('viewer-position').textContent,'3 of 4');
// Metadata remains private in Info.
ctx.setViewerInfo(true);ts([t(210,290)]);te([t(210,290)]);tap();assert.equal(get('viewer-info-panel').hidden,true);
ts([t(210,290)]);te([t(210,290)]);tap();assert.equal(get('photo-dialog').classList.contains('photo-viewer-controls-hidden'),true);
tap();assert.equal(get('photo-dialog').classList.contains('photo-viewer-controls-hidden'),false);
const last=get('detail-image').src;
ctx.closeDialog();
assert.equal(get('photo-dialog').open,false);
assert(revoked.includes(last),'Closing viewer revokes the current image');
assert.equal(get('viewer-prev-image').src,undefined);
assert.equal(get('viewer-next-image').src,undefined);
assert.equal(timers.size,0);
// Reduced-motion settings still rotate decoded nodes without animated movement.
ctx.window.matchMedia=()=>({matches:true});
ctx.showDetails(photos[0],photos);
const reducedIncoming=get('viewer-next-image'),reducedUrl=reducedIncoming.src;
ctx.moveViewer(1);
assert.equal(get('viewer-position').textContent,'2 of 4');
assert.strictEqual(get('detail-image'),reducedIncoming);
assert.equal(get('detail-image').src,reducedUrl);
ctx.closeDialog();
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
for(const id of ['photo-dialog','photo-viewer-track','viewer-prev-image','viewer-next-image','viewer-position','viewer-share','viewer-info-toggle','viewer-info-panel','photo-viewer-stage','detail-image','close-dialog'])
 assert(html.includes('id="'+id+'"'),'Viewer control missing '+id);
assert(app.includes('track.appendChild(previous.parentElement)')&&app.includes('track.insertBefore(following.parentElement,track.firstChild)'),
 'The fix must rotate DOM pages instead of changing the currently displayed image file');
assert(app.includes("addEventListener('transitionend',viewerSlideTransitionEnd)"));
assert(app.includes("navigator.share({files:[file]})"),'File-only share remains intact');
console.log('PASS: Zero-jump slide continuity, actual DOM image reuse, neighboring photos, zoom, Info, and cleanup');
