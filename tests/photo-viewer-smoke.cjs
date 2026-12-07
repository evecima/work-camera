const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const start=app.indexOf('  function setViewerInfo(open){'),end=app.indexOf('  function localImages(',start);
assert(start>0&&end>start,'Viewer functions must remain extractable for regression test');
const nodes=new Map();
function get(id){
 if(!nodes.has(id)){
  const flags=new Set();
  const e={disabled:false,textContent:'',src:'',open:false,hidden:false,style:{},attributes:{},
   classList:{toggle:(name,force)=>{force?flags.add(name):flags.delete(name);return flags.has(name)},contains:name=>flags.has(name)},
   setAttribute(name,val){this.attributes[name]=val;},showModal(){this.open=true;},close(){this.open=false;},
   removeAttribute(name){delete this[name];}};
  if(id==='photo-viewer-stage'){e.clientWidth=393;e.clientHeight=760;e.getBoundingClientRect=()=>({left:0,top:0,width:393,height:760});}
  if(id==='detail-image'){e.naturalWidth=1200;e.naturalHeight=1600;}
  nodes.set(id,e);
 }
 return nodes.get(id);
}
let count=0;const revoked=[];
const ctx={$:get,Date,Math,URL:{createObjectURL:()=> 'blob:view-'+(++count),revokeObjectURL:u=>revoked.push(u)},window:{WC_PHOTO_NAMING:{photoFileName:p=>'Building_3544_Boiler_'+p.id+'.jpg'}},console};
vm.runInNewContext("let viewerPhotos=[],viewerIndex=-1,viewerGesture=null,viewerZoom={scale:1,x:0,y:0},viewerControlsVisible=true,viewerSuppressClick=false,selectedPhoto=null,detailURL=null;\n"+app.slice(start,end),ctx);
const photo=id=>({id,createdAt:Date.parse('2026-11-08T19:10:23Z'),blob:{size:1024},location:{path:'Building 3544 / Boiler Room'}});
const photos=[photo('one'),photo('two'),photo('three')],t=(x,y)=>({clientX:x,clientY:y});
const ts=a=>ctx.startViewerTouch({touches:a}),tm=a=>ctx.moveViewerTouch({touches:a,preventDefault(){}}),
 te=(changed,touches=[])=>ctx.endViewerTouch({changedTouches:changed,touches,cancelable:true,preventDefault(){}});
const tap=()=>ctx.tapViewerStage({target:{closest:()=>null}});
ctx.showDetails(photos[0],photos);
assert.equal(get('photo-dialog').open,true);
assert.equal(get('viewer-position').textContent,'1 of 3');
assert.equal(get('viewer-info-panel').hidden,true,'Photo detail panel hidden by default');
assert.equal(get('viewer-info-toggle').attributes['aria-expanded'],'false');
assert.equal(get('viewer-previous').disabled,true);
assert.equal(get('detail-image').src,'blob:view-1');
ctx.setViewerInfo(true);
assert.equal(get('viewer-info-panel').hidden,false,'Info opens metadata on demand');
assert.match(get('detail-info').textContent,/Building 3544 \/ Boiler Room/);
assert.match(get('detail-info').textContent,/Building_3544_Boiler_one\.jpg/);
ctx.setViewerInfo(false);assert.equal(get('viewer-info-panel').hidden,true);
ctx.moveViewer(1);assert.equal(get('viewer-position').textContent,'2 of 3');
assert.deepEqual(revoked,['blob:view-1'],'Old object URL released on navigation');
ts([t(320,130)]);te([t(115,142)]);assert.equal(get('viewer-position').textContent,'3 of 3','Swipe left advances photo');
ts([t(80,220)]);te([t(260,235)]);assert.equal(get('viewer-position').textContent,'2 of 3','Swipe right goes back');
ts([t(150,100)]);te([t(160,320)]);assert.equal(get('viewer-position').textContent,'2 of 3','Vertical gesture does not navigate');
ts([t(145,230),t(245,230)]);tm([t(110,230),t(280,230)]);
assert.match(get('detail-image').style.transform,/scale\(1\.7\)/,'Pinch enlarges photograph');
te([t(110,230),t(280,230)]);
ctx.moveViewer(1);assert.equal(get('viewer-position').textContent,'2 of 3','Zoomed image must not swipe to next');
const beforePan=get('detail-image').style.transform;
ts([t(180,260)]);tm([t(230,320)]);te([t(230,320)]);
assert.notEqual(get('detail-image').style.transform,beforePan,'One-finger pan shifts magnified photo');
assert.equal(get('viewer-position').textContent,'2 of 3');
ts([t(95,230),t(285,230)]);tm([t(165,230),t(215,230)]);te([t(165,230),t(215,230)]);
assert.equal(get('detail-image').style.transform,'','Pinching down to fit resets zoom');
ctx.moveViewer(1);assert.equal(get('viewer-position').textContent,'3 of 3','Navigation resumes after zooming out');
ts([t(210,290)]);te([t(210,290)]);tap();
assert.equal(get('photo-dialog').classList.contains('photo-viewer-controls-hidden'),true,'Tap hides viewer controls');
tap();assert.equal(get('photo-dialog').classList.contains('photo-viewer-controls-hidden'),false,'Tap again shows controls');
ctx.setViewerInfo(true);tap();assert.equal(get('viewer-info-panel').hidden,true,'Image tap dismisses metadata');
ctx.moveViewer(-1);assert.equal(get('viewer-info-panel').hidden,true);
ctx.showDetails(photos[2],photos);assert.equal(get('viewer-position').textContent,'3 of 3');
const lastUrl=get('detail-image').src;
ctx.closeDialog();assert.equal(get('photo-dialog').open,false);
assert.equal(get('detail-image').src,undefined);
assert.equal(get('detail-image').style.transform,'');
assert(revoked.includes(lastUrl),'Closing viewer releases displayed full image');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
for(const id of ['photo-dialog','viewer-position','viewer-previous','viewer-next','viewer-share','viewer-info-toggle','viewer-info-panel','viewer-info-close','photo-viewer-stage','detail-image','close-dialog'])
 assert(html.includes('id="'+id+'"'),'Missing viewer UI: '+id);
assert(!html.includes('class="photo-viewer-footer"'),'No permanent bottom metadata footer');
assert(app.includes("addEventListener('touchmove',moveViewerTouch,{passive:false})"),'Touch zoom must prevent page zoom');
assert(app.includes("addEventListener('click',tapViewerStage)"),'Tap to hide or show chrome');
assert(app.includes("navigator.share({files:[file]})"),'Sharing remains file-only');
console.log('PASS: Clean viewer, on-demand Info, pinch zoom, pan, swipe navigation and object URL cleanup');
