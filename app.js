/* Work Camera V3 — offline-first private photo library.
 * IndexedDB schema and existing images are preserved; backups require explicit computer verification.
 */
(() => {
  'use strict';
  const APP_VERSION='3.14.0';
  const apartments = Array.isArray(window.WC_APARTMENTS) ? window.WC_APARTMENTS : [];
  const residential = [...new Set(apartments.map(x => String(x.building)))].sort((a,b)=>Number(a)-Number(b));
  const boilers = new Set(['3514','3515','3544','3545','3570','3595','3615','3645','3685','3715','3720','3735','3770','3775','3825','3845']);
  const buildingIds = [...new Set([...residential,'3615'])].sort((a,b)=>Number(a)-Number(b));
  const facilities = [
    {id:'school',label:'3613 - Montessori School',icon:'🏫'},
    {id:'pool',label:'Swimming Pool',icon:'🏊'},
    {id:'tennis',label:'Tennis Courts',icon:'🎾'}
  ];
  const categories = [
    {id:'apartment',label:'Apartment',icon:'🏠'},
    {id:'exterior',label:'Exterior',icon:'🏢'},
    {id:'hallways',label:'Hallways',icon:'🚪'},
    {id:'laundry',label:'Laundry Room',icon:'🧺'},
    {id:'boiler',label:'Boiler Room',icon:'🔥'},
    {id:'office',label:'Office Lease',icon:'🗄️'}
  ];
  const $ = id => document.getElementById(id);
  const getCategory = id => categories.find(a=>a.id===id);
  const uniqueUnits = (building) => apartments.filter(a=>String(a.building)===building).sort((a,b)=>Number(a.number)-Number(b.number));
  const allowedAreas = building => building==='3615' ? ['office','boiler'] : ['apartment','exterior','hallways','laundry',...(boilers.has(building)?['boiler']:[])];
  let previous = {};
  try { previous=JSON.parse(localStorage.getItem('work-camera:last-location')||'{}')||{}; } catch(e) { previous={}; }
  const state = {
    group:previous.group==='facilities'?'facilities':'buildings',
    building:buildingIds.includes(previous.building)?previous.building:'3615',
    area:previous.area||'office',
    unit:previous.unit||'',
    facility:facilities.some(f=>f.id===previous.facility)?previous.facility:'pool',
    confirmed:!!previous.confirmed
  };
  let currentView='home'; let databasePromise=null; let urls=[]; let detailURL=null; let selectedPhoto=null;
  let cameraMode='native',continuousStream=null,continuousOpening=0,continuousShooting=false,continuousCount=0;
  let preparedExport=null, preparingExport=false, savingExport=false;
  let viewerPhotos=[],viewerIndex=-1,viewerGesture=null;
  let viewerZoom={scale:1,x:0,y:0},viewerControlsVisible=true,viewerSuppressClick=false;
  let viewerSlideUrls={prev:null,next:null},viewerAnimating=false,viewerSlideStep=0,viewerSlideTimer=null;
  const MAX_BATCH_BYTES=70*1024*1024, MAX_BATCH_PHOTOS=80;
  function validState(){
    const areas=allowedAreas(state.building); if(!areas.includes(state.area))state.area=areas[0];
    const units=uniqueUnits(state.building); if(state.area==='apartment'&&!units.some(x=>x.unit===state.unit))state.unit=units[0]?.unit||'';
  }
  function persist(){try{localStorage.setItem('work-camera:last-location',JSON.stringify(state));}catch(e){}}
  function locationPath(){
    if(state.group==='facilities')return facilities.find(x=>x.id===state.facility)?.label||'Facility';
    const loc=state.building==='3615'?'3615':`Building ${state.building}`;
    const category=getCategory(state.area)?.label||state.area;
    return `${loc} / ${category}${state.area==='apartment'?' / Apt '+state.unit:''}`;
  }
  function locationKey(){return state.group==='facilities'?'facility:'+state.facility:`building:${state.building}:${state.area}:${state.area==='apartment'?state.unit:''}`;}
  function currentSnapshot(){return {group:state.group,building:state.group==='buildings'?state.building:null,area:state.group==='buildings'?state.area:null,unit:state.group==='buildings'&&state.area==='apartment'?state.unit:null,facility:state.group==='facilities'?state.facility:null,path:locationPath(),key:locationKey()};}
  function markChanged(){state.confirmed=false;persist();updatePath();clearQuickApartment();}
  function clearQuickApartment(){
    $('quick-apartment-input').value='';
    $('quick-apartment-results').replaceChildren();
    $('quick-apartment-status').textContent='';
  }
  function chooseQuickApartment(candidate){
    const found=apartments.find(a=>a.unit===candidate.unit&&String(a.building)===String(candidate.building));
    if(!found)return;
    // Only the copied 500-unit catalog can select a real apartment.
    state.group='buildings';
    state.building=String(found.building);
    state.area='apartment';
    state.unit=found.unit;
    state.confirmed=false;
    persist();
    renderBuilding();
    renderGroup();
    $('quick-apartment-input').value=found.unit;
    $('quick-apartment-results').replaceChildren();
    $('quick-apartment-status').textContent='✓ Located: Building '+found.building+' / Apartment '+found.unit+'. The destination below is updated. Confirm before taking photos.';
    $('quick-apartment-input').blur();
  }
  function renderQuickApartment(){
    const input=$('quick-apartment-input'),output=$('quick-apartment-results'),status=$('quick-apartment-status');
    output.replaceChildren();
    const result=window.WC_APT_LOOKUP.search(input.value,apartments,7);
    if(result.empty){status.textContent='';return;}
    if(result.invalid){status.textContent='Enter a number such as 422, 422A or Apt 422A.';return;}
    if(!result.matches.length){
      status.textContent='No apartment found in the 500-unit catalog. Check the door number.';
      return;
    }
    if(result.exact.length===1){
      const p=result.exact[0];
      status.textContent='Found: Apartment '+p.unit+' is in Building '+p.building+'. Select it below.';
    }else{
      status.textContent='Possible matches. Keep typing or choose the correct apartment.';
    }
    for(const entry of result.matches){
      const button=document.createElement('button');
      button.type='button';button.className='quick-apartment-result';
      const unit=document.createElement('strong');unit.textContent='Apt '+entry.unit;
      const building=document.createElement('span');building.textContent='Building '+entry.building;
      button.append(unit,building);
      if(result.exact.includes(entry))button.classList.add('exact');
      button.addEventListener('click',()=>chooseQuickApartment(entry));
      output.append(button);
    }
    if(result.more){
      const more=document.createElement('p');more.className='quick-apartment-more';
      more.textContent=result.more+' more matches. Type more digits to narrow the list.';
      output.append(more);
    }
  }
  function option(value,label){const o=document.createElement('option');o.value=value;o.textContent=label;return o;}
  function renderBuilding(){
    $('building').replaceChildren(...buildingIds.map(b=>option(b,b==='3615'?'3615 — Leasing Office':`Building ${b}`)));
    $('building').value=state.building;renderAreas();
  }
  function renderAreas(){
    validState();$('areas').replaceChildren(...allowedAreas(state.building).map(id=>{
      const info=getCategory(id);const b=document.createElement('button');b.type='button';b.className='area-button'+(state.area===id?' active':'');b.setAttribute('aria-pressed',String(state.area===id));
      const emoji=document.createElement('span');emoji.className='area-icon';emoji.textContent=info.icon;
      const title=document.createElement('span');title.textContent=info.label;b.append(emoji,title);
      b.addEventListener('click',()=>{state.area=id;markChanged();renderAreas();});return b;
    }));
    const unitSection=$('unit-section');unitSection.classList.toggle('hide',state.area!=='apartment');
    if(state.area==='apartment'){
      const units=uniqueUnits(state.building);$('unit').replaceChildren(...units.map(u=>option(u.unit,`Apartment ${u.unit}`)));$('unit').value=state.unit;
    }
    updatePath();
  }
  function renderFacilities(){
    $('facilities').replaceChildren(...facilities.map(f=>{
      const b=document.createElement('button');b.type='button';b.className='facility-button'+(f.id===state.facility?' active':'');b.setAttribute('aria-pressed',String(f.id===state.facility));
      const emo=document.createElement('span');emo.textContent=f.icon;b.append(emo,document.createTextNode(f.label));
      b.addEventListener('click',()=>{state.facility=f.id;markChanged();renderFacilities();});return b;
    })); updatePath();
  }
  function renderGroup(){
    const isBuildings=state.group==='buildings';$('building-selection').classList.toggle('hide',!isBuildings);$('facility-selection').classList.toggle('hide',isBuildings);
    for(const g of ['buildings','facilities']){$('mode-'+g).classList.toggle('active',g===state.group);$('mode-'+g).setAttribute('aria-selected',String(g===state.group));}
    updatePath();
  }
  function updatePath(){$('selected-path').textContent=locationPath();$('camera-path').textContent=locationPath();}
  function openDb(){
    if(databasePromise)return databasePromise;
    databasePromise=new Promise((resolve,reject)=>{
      if(!window.indexedDB){reject(new Error('Photo storage is unavailable in this browser.'));return;}
      // Non-destructive schema upgrade: retain the entire existing photos store,
      // and add a separate video store. NEVER delete or recreate photos.
      const req=indexedDB.open('work-camera-v1',2);
      req.onupgradeneeded=()=>{
        const db=req.result;
        if(!db.objectStoreNames.contains('photos')){
          const store=db.createObjectStore('photos',{keyPath:'id'});
          store.createIndex('createdAt','createdAt');
        }
        if(!db.objectStoreNames.contains('videos')){
          const store=db.createObjectStore('videos',{keyPath:'id'});
          store.createIndex('createdAt','createdAt');
        }
      };
      req.onsuccess=()=>{
        const db=req.result;
        db.onversionchange=()=>{db.close();databasePromise=null;};
        resolve(db);
      };
      req.onerror=()=>reject(req.error||new Error('IndexedDB unavailable'));
      req.onblocked=()=>reject(new Error('Storage upgrade is blocked. Close other Work Camera windows and reopen this one. No photos were removed.'));
    }).catch(error=>{databasePromise=null;throw error;});
    return databasePromise;
  }
  async function addPhoto(blob, filename){
    const db=await openDb(); const location=currentSnapshot();
    const createdAt=Date.now();
    const photo={id:typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():String(createdAt)+'-'+Math.random().toString(36).slice(2),createdAt,createdTimezoneOffsetMinutes:new Date(createdAt).getTimezoneOffset(),filename:filename||'work-photo.jpg',mime:blob.type||'image/jpeg',size:blob.size,blob,location,status:'local-only'};
    await new Promise((resolve,reject)=>{const tx=db.transaction('photos','readwrite');tx.objectStore('photos').add(photo);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
    return photo;
  }
  async function listPhotos(){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction('photos','readonly');const r=tx.objectStore('photos').getAll();r.onsuccess=()=>resolve(r.result.sort((a,b)=>b.createdAt-a.createdAt));r.onerror=()=>reject(r.error);});}
  async function addVideo(blob,filename){
    const db=await openDb(),location=currentSnapshot(),createdAt=Date.now();
    const video={
      id:typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():String(createdAt)+'-'+Math.random().toString(36).slice(2),
      createdAt,createdTimezoneOffsetMinutes:new Date(createdAt).getTimezoneOffset(),
      filename:filename||'work-video.mov',mime:blob.type||'video/quicktime',size:blob.size,
      blob,location,status:'local-only'
    };
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('videos','readwrite');
      tx.objectStore('videos').add(video);
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||new Error('Video storage failed.'));
      tx.onabort=()=>reject(tx.error||new Error('Video save was interrupted.'));
    });
    return video;
  }
  async function listVideos(){
    const db=await openDb();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('videos','readonly');
      const req=tx.objectStore('videos').getAll();
      req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.createdAt-a.createdAt));
      req.onerror=()=>reject(req.error||new Error('Cannot read videos.'));
    });
  }
  async function updateVideo(video){
    const db=await openDb();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('videos','readwrite');
      tx.objectStore('videos').put(video);
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||new Error('Cannot update video.'));
      tx.onabort=()=>reject(tx.error||new Error('Update canceled.'));
    });
  }
  async function deleteVideo(id){
    const db=await openDb();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('videos','readwrite');
      tx.objectStore('videos').delete(id);
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||new Error('Cannot delete video.'));
      tx.onabort=()=>reject(tx.error||new Error('Deletion canceled.'));
    });
  }
  async function updatePhoto(photo){const db=await openDb();await new Promise((resolve,reject)=>{const tx=db.transaction('photos','readwrite');tx.objectStore('photos').put(photo);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
  async function getPhoto(id){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction('photos','readonly');const req=tx.objectStore('photos').get(id);req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);});}
  async function deletePhoto(id){const db=await openDb();await new Promise((resolve,reject)=>{const tx=db.transaction('photos','readwrite');tx.objectStore('photos').delete(id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
  function notify(message,isError=false){$('camera-message').textContent=message;$('camera-message').classList.toggle('error',isError);}
  async function saveBlob(blob,filename){
    if(!blob||!blob.size){notify('Empty image: nothing saved.',true);return;}
    if(!blob.type.startsWith('image/')&&!/\.(jpe?g|png|heic|heif|webp|avif|gif)$/i.test(filename||'')){notify('Select a photo file, not another document.',true);return;}
    try{
      const photo=await addPhoto(blob,filename);
      notify('✓ Photo saved: '+photo.location.path+'. Take another photo or open My Photos to review it.');
      return photo;
    }catch(e){notify('Could not save photo: '+e.message,true);return null;}
  }
  async function saveVideo(file){
    if(!window.WC_VIDEO_LIBRARY){notify('Video tools did not load. Your existing photos are safe.',true);return null;}
    const check=window.WC_VIDEO_LIBRARY.validateVideo(file);
    if(!check.ok){notify(check.error,true);return null;}
    notify('Saving video locally… Do not close Work Camera.');
    try{
      const video=await addVideo(file,file.name);
      notify('✓ Video saved under '+video.location.path+'. Open My Videos to play and back up the clip.');
      return video;
    }catch(error){
      const quota=error?.name==='QuotaExceededError';
      notify(quota?'Could not save video: iPhone web-app storage is full. Trim the clip or free space AFTER backing up your photos/videos.':
        'Could not save video: '+(error?.message||error)+'. Check the original in Apple Photos or Files.',true);
      return null;
    }
  }
  function stopContinuousCamera(){
    continuousOpening++;
    if(continuousStream){continuousStream.getTracks().forEach(track=>track.stop());continuousStream=null;}
    const video=$('continuous-video');video.pause();video.srcObject=null;
    cameraMode='native';
    $('native-camera-panel').classList.remove('hide');
    $('continuous-camera-panel').classList.add('hide');
    $('continuous-shutter').disabled=true;
  }
  async function startContinuousCamera(){
    if(cameraMode==='continuous'&&(continuousStream||$('continuous-loading').textContent==='Starting camera…'))return;
    stopContinuousCamera();
    cameraMode='continuous';
    const token=++continuousOpening;
    continuousCount=0;
    $('continuous-count').textContent='0 saved';
    $('native-camera-panel').classList.add('hide');
    $('continuous-camera-panel').classList.remove('hide');
    $('continuous-loading').classList.remove('hide');
    $('continuous-loading').textContent='Starting camera…';
    $('continuous-shutter').disabled=true;
    notify('');
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera preview not available in this browser.');
      const live=await navigator.mediaDevices.getUserMedia({
        video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},
        audio:false
      });
      if(token!==continuousOpening||currentView!=='camera'||cameraMode!=='continuous'){
        live.getTracks().forEach(track=>track.stop());return;
      }
      continuousStream=live;
      const video=$('continuous-video');video.srcObject=live;
      await video.play();
      if(token!==continuousOpening||cameraMode!=='continuous'){stopContinuousCamera();return;}
      $('continuous-loading').classList.add('hide');
      $('continuous-shutter').disabled=false;
    }catch(error){
      if(token!==continuousOpening)return;
      stopContinuousCamera();
      notify('Continuous Camera unavailable: '+(error?.message||'Check camera permission')+'. Use iPhone Camera instead.',true);
    }
  }
  async function captureContinuousPhoto(){
    if(continuousShooting||!continuousStream||cameraMode!=='continuous')return;
    const video=$('continuous-video');
    if(!video.videoWidth||!video.videoHeight){notify('Live camera not ready. Try again.',true);return;}
    continuousShooting=true;$('continuous-shutter').disabled=true;
    try{
      const canvas=$('continuous-canvas');
      const scale=Math.min(1,2400/Math.max(video.videoWidth,video.videoHeight));
      canvas.width=Math.round(video.videoWidth*scale);
      canvas.height=Math.round(video.videoHeight*scale);
      const ctx=canvas.getContext('2d');
      if(!ctx)throw new Error('Camera image buffer unavailable.');
      ctx.drawImage(video,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));
      if(!blob)throw new Error('Could not encode the image.');
      const filename='WC_'+new Date().toISOString().replace(/[.:]/g,'-')+'.jpg';
      const saved=await saveBlob(blob,filename);
      if(saved){continuousCount++;$('continuous-count').textContent=continuousCount+' saved';}
    }catch(error){notify('Could not capture: '+(error?.message||error),true);}
    finally{
      continuousShooting=false;
      $('continuous-shutter').disabled=!(continuousStream&&cameraMode==='continuous'&&currentView==='camera');
    }
  }
  function releaseUrls(){urls.forEach(u=>URL.revokeObjectURL(u));urls=[];}
  async function renderGallery(){
    return window.WC_GALLERY_BULK.render();
  }
  function setViewerInfo(open){
    const panel=$('viewer-info-panel');
    panel.hidden=!open;
    $('viewer-info-toggle').setAttribute('aria-expanded',String(open));
    if(open)setViewerControls(true);
  }
  function setViewerControls(visible){
    viewerControlsVisible=visible;
    $('photo-dialog').classList.toggle('photo-viewer-controls-hidden',!visible);
    if(!visible){
      $('viewer-info-panel').hidden=true;
      $('viewer-info-toggle').setAttribute('aria-expanded','false');
    }
  }
  function resetViewerZoom(){
    viewerZoom={scale:1,x:0,y:0};
    viewerGesture=null;
    $('detail-image').style.transform='';
  }
  function zoomLimits(scale){
    const stage=$('photo-viewer-stage'),img=$('detail-image');
    const width=stage.clientWidth||stage.getBoundingClientRect().width||1;
    const height=stage.clientHeight||stage.getBoundingClientRect().height||1;
    const naturalW=img.naturalWidth||width,naturalH=img.naturalHeight||height;
    const ratio=Math.min(width/naturalW,height/naturalH);
    const fittedW=naturalW*ratio,fittedH=naturalH*ratio;
    return {maxX:Math.max(0,(fittedW*scale-width)/2),maxY:Math.max(0,(fittedH*scale-height)/2)};
  }
  function applyViewerZoom(scale,x,y){
    const next=Math.max(1,Math.min(5,scale));
    if(next<=1.01){viewerZoom={scale:1,x:0,y:0};$('detail-image').style.transform='';return;}
    const bounds=zoomLimits(next);
    viewerZoom={scale:next,x:Math.max(-bounds.maxX,Math.min(bounds.maxX,x)),y:Math.max(-bounds.maxY,Math.min(bounds.maxY,y))};
    $('detail-image').style.transform='translate3d('+viewerZoom.x+'px,'+viewerZoom.y+'px,0) scale('+viewerZoom.scale+')';
  }
  const VIEWER_SLIDE_MS=275;
  function slideOffset(dx=0){
    return 'translate3d(calc(-33.333333% + '+dx+'px),0,0)';
  }
  function setSlidePosition(dx=0){
    $('photo-viewer-track').style.transform=slideOffset(dx);
  }
  function resetViewerSlide(){
    if(viewerSlideTimer!==null)clearTimeout(viewerSlideTimer);
    viewerSlideTimer=null;
    viewerAnimating=false;viewerSlideStep=0;
    const track=$('photo-viewer-track');
    track.style.transition='none';
    setSlidePosition(0);
  }
  function releaseViewerNeighbors(){
    for(const url of Object.values(viewerSlideUrls))if(url)URL.revokeObjectURL(url);
    viewerSlideUrls={prev:null,next:null};
  }
  function loadViewerNeighbor(side){
    const img=$(side==='prev'?'viewer-prev-image':'viewer-next-image');
    if(viewerSlideUrls[side])URL.revokeObjectURL(viewerSlideUrls[side]);
    viewerSlideUrls[side]=null;
    const photo=viewerPhotos[viewerIndex+(side==='prev'?-1:1)];
    if(photo?.blob){
      const url=URL.createObjectURL(photo.blob);
      viewerSlideUrls[side]=url;
      img.src=url;img.style.visibility='visible';
    }else{
      img.removeAttribute('src');img.style.visibility='hidden';
    }
  }
  function refreshViewerNeighbors(){
    loadViewerNeighbor('prev');
    loadViewerNeighbor('next');
  }
  function updateViewerInformation(){
    const photo=viewerPhotos[viewerIndex];
    if(!photo)return;
    selectedPhoto=photo;
    $('viewer-position').textContent=(viewerIndex+1)+' of '+viewerPhotos.length;
    $('viewer-previous').disabled=viewerIndex===0;
    $('viewer-next').disabled=viewerIndex===viewerPhotos.length-1;
    $('detail-info').textContent=photo.location.path+' · '+new Date(photo.createdAt).toLocaleString()+
      ' · '+((photo.size||0)/1024/1024).toFixed(2)+' MB · '+
      (photo.backupVerifiedAt?'Computer backup confirmed':'On this device — backup not confirmed')+
      ' · '+(window.WC_PHOTO_NAMING?window.WC_PHOTO_NAMING.photoFileName(photo):photo.filename||'Work photo');
  }
  function rotateViewerPages(step){
    const track=$('photo-viewer-track');
    const previous=$('viewer-prev-image');
    const current=$('detail-image');
    const following=$('viewer-next-image');
    // Keep the already-decoded incoming image DOM node on-screen.
    // The outgoing and incoming nodes must NOT be reassigned Blob URLs or
    // Safari may briefly paint the old picture when the track recenters.
    if(step===1){
      track.appendChild(previous.parentElement);
      if(viewerSlideUrls.prev)URL.revokeObjectURL(viewerSlideUrls.prev);
      viewerSlideUrls.prev=detailURL;
      detailURL=viewerSlideUrls.next;
      viewerSlideUrls.next=null;
    }else{
      track.insertBefore(following.parentElement,track.firstChild);
      if(viewerSlideUrls.next)URL.revokeObjectURL(viewerSlideUrls.next);
      viewerSlideUrls.next=detailURL;
      detailURL=viewerSlideUrls.prev;
      viewerSlideUrls.prev=null;
    }
    previous.removeAttribute('id');
    current.removeAttribute('id');
    following.removeAttribute('id');
    if(step===1){
      current.id='viewer-prev-image';
      following.id='detail-image';
      previous.id='viewer-next-image';
    }else{
      following.id='viewer-prev-image';
      previous.id='detail-image';
      current.id='viewer-next-image';
    }
    const pages=track.children;
    for(let i=0;i<pages.length;i++)pages[i].setAttribute('aria-hidden',i===1?'false':'true');
    $('viewer-prev-image').alt='';
    $('detail-image').alt='Work photo';
    $('viewer-next-image').alt='';
  }
  function finishViewerSlide(){
    if(!viewerAnimating)return;
    const step=viewerSlideStep;
    if(viewerSlideTimer!==null)clearTimeout(viewerSlideTimer);
    viewerSlideTimer=null;
    viewerAnimating=false;viewerSlideStep=0;
    const track=$('photo-viewer-track');
    track.style.transition='none';
    if(step!==0&&viewerIndex+step>=0&&viewerIndex+step<viewerPhotos.length){
      // Previously V3.13 centered the OLD photo and changed the IMG.src,
      // producing the unpleasant visible snap at the end of each swipe.
      // Now rotate the three existing, already-rendered DOM pages instead:
      // the incoming picture remains the EXACT same element at the same
      // screen location as the transform is reset.
      rotateViewerPages(step);
      viewerIndex+=step;
      setSlidePosition(0);
      resetViewerZoom();
      setViewerInfo(false);
      loadViewerNeighbor(step===1?'next':'prev');
      updateViewerInformation();
    }else{
      setSlidePosition(0);
    }
  }
  function settleViewerSlide(step){
    if(viewerAnimating||viewerZoom.scale>1.01)return;
    if(step!==0&&(viewerIndex+step<0||viewerIndex+step>=viewerPhotos.length))step=0;
    viewerAnimating=true;viewerSlideStep=step;
    const track=$('photo-viewer-track');
    const reduced=typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Force the finger-following position to paint before the easing animation starts.
    void track.offsetWidth;
    track.style.transition=reduced?'none':'transform '+VIEWER_SLIDE_MS+'ms cubic-bezier(.22,.72,.24,1)';
    setSlidePosition(-step*($('photo-viewer-stage').clientWidth||$('photo-viewer-stage').getBoundingClientRect().width||1));
    if(reduced){finishViewerSlide();return;}
    // This is a safety fallback only. Allow iOS extra time to dispatch
    // transitionend before considering the animation finished.
    viewerSlideTimer=setTimeout(finishViewerSlide,VIEWER_SLIDE_MS+450);
  }
  function viewerSlideTransitionEnd(event){
    if(event.target===$('photo-viewer-track')&&event.propertyName==='transform')finishViewerSlide();
  }
  function showViewerPhoto(){
    if(viewerIndex<0||viewerIndex>=viewerPhotos.length)return;
    resetViewerSlide();
    resetViewerZoom();
    setViewerInfo(false);
    const photo=viewerPhotos[viewerIndex];
    selectedPhoto=photo;
    const oldUrl=detailURL;
    detailURL=URL.createObjectURL(photo.blob);
    $('detail-image').src=detailURL;
    if(oldUrl)URL.revokeObjectURL(oldUrl);
    refreshViewerNeighbors();
    updateViewerInformation();
  }
  function showDetails(photo,orderedPhotos){
    if(!photo?.blob)return;
    viewerPhotos=(Array.isArray(orderedPhotos)?orderedPhotos:[photo]).filter(p=>p?.blob&&p.blob.size);
    viewerIndex=viewerPhotos.findIndex(p=>p.id===photo.id);
    if(viewerIndex<0){viewerPhotos=[photo];viewerIndex=0;}
    viewerSuppressClick=false;
    setViewerControls(true);
    showViewerPhoto();
    if(!$('photo-dialog').open)$('photo-dialog').showModal();
  }
  function moveViewer(step){
    if(viewerZoom.scale>1.01||viewerAnimating)return;
    const next=viewerIndex+step;
    if(next<0||next>=viewerPhotos.length)return;
    settleViewerSlide(step);
  }
  function closeDialog(){
    if($('photo-dialog').open)$('photo-dialog').close();
    resetViewerSlide();
    releaseViewerNeighbors();
    $('viewer-prev-image').removeAttribute('src');
    $('viewer-next-image').removeAttribute('src');
    if(detailURL)URL.revokeObjectURL(detailURL);
    detailURL=null;
    $('detail-image').removeAttribute('src');
    resetViewerZoom();
    setViewerInfo(false);
    setViewerControls(true);
    selectedPhoto=null;viewerPhotos=[];viewerIndex=-1;viewerSuppressClick=false;
  }
  function shareViewerPhoto(){
    const photo=selectedPhoto;
    if(!photo?.blob)return;
    try{
      const name=window.WC_PHOTO_NAMING?.photoFileName(photo)||photo.filename||'work-photo.jpg';
      const type=photo.blob.type||photo.mime||'image/jpeg';
      const file=new File([photo.blob],name,{type});
      if(typeof navigator.share!=='function'||typeof navigator.canShare!=='function'||!navigator.canShare({files:[file]})){
        alert('This iPhone cannot share this photo directly. Return to My Photos, tap Select, and use Download.');
        return;
      }
      Promise.resolve(navigator.share({files:[file]})).catch(error=>{
        if(error?.name!=='AbortError')alert('Could not share photo: '+(error?.message||error));
      });
    }catch(error){alert('Could not prepare photo for sharing: '+(error?.message||error));}
  }
  function viewerTouchPoint(touch){
    const rect=$('photo-viewer-stage').getBoundingClientRect();
    return {x:touch.clientX-rect.left-rect.width/2,y:touch.clientY-rect.top-rect.height/2};
  }
  function viewerDistance(t1,t2){
    return Math.hypot(t1.clientX-t2.clientX,t1.clientY-t2.clientY);
  }
  function viewerMidpoint(t1,t2){
    const a=viewerTouchPoint(t1),b=viewerTouchPoint(t2);
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  }
  function startViewerTouch(event){
    if(viewerAnimating)return;
    if(event.touches?.length===2){
      resetViewerSlide();
      const p=viewerMidpoint(event.touches[0],event.touches[1]);
      viewerGesture={mode:'pinch',distance:Math.max(viewerDistance(event.touches[0],event.touches[1]),1),
        startMid:p,scale:viewerZoom.scale,x:viewerZoom.x,y:viewerZoom.y};
      viewerSuppressClick=true;
    }else if(event.touches?.length===1){
      // Clear suppression on a fresh tap after a previous swipe or pinch.
      viewerSuppressClick=false;
      const t=event.touches[0];
      viewerGesture={mode:viewerZoom.scale>1.01?'pan':'swipe',
        startX:t.clientX,startY:t.clientY,startTime:Date.now(),x:viewerZoom.x,y:viewerZoom.y};
    }else viewerGesture=null;
  }
  function moveViewerTouch(event){
    if(!viewerGesture)return;
    if(event.touches.length===2&&viewerGesture.mode==='pinch'){
      event.preventDefault();
      const [a,b]=event.touches;
      const currentMid=viewerMidpoint(a,b);
      const nextScale=viewerGesture.scale*viewerDistance(a,b)/viewerGesture.distance;
      const ratio=nextScale/viewerGesture.scale;
      applyViewerZoom(nextScale,
        currentMid.x-(viewerGesture.startMid.x-viewerGesture.x)*ratio,
        currentMid.y-(viewerGesture.startMid.y-viewerGesture.y)*ratio);
    }else if(event.touches.length===1&&viewerGesture.mode==='pan'){
      event.preventDefault();
      const t=event.touches[0];
      applyViewerZoom(viewerZoom.scale,viewerGesture.x+t.clientX-viewerGesture.startX,viewerGesture.y+t.clientY-viewerGesture.startY);
      viewerSuppressClick=true;
    }else if(event.touches.length===1&&viewerGesture.mode==='swipe'){
      const dx=event.touches[0].clientX-viewerGesture.startX;
      const dy=event.touches[0].clientY-viewerGesture.startY;
      if(Math.abs(dx)>10&&Math.abs(dx)>Math.abs(dy)*1.15){
        event.preventDefault();viewerSuppressClick=true;
        const isEdge=(dx>0&&viewerIndex===0)||(dx<0&&viewerIndex===viewerPhotos.length-1);
        const width=$('photo-viewer-stage').clientWidth||1;
        setSlidePosition(Math.max(-width,Math.min(width,isEdge?dx*.23:dx)));
      }
    }
  }
  function endViewerTouch(event){
    if(event.touches?.length===1&&viewerGesture?.mode==='pinch'){
      const t=event.touches[0];
      viewerGesture={mode:viewerZoom.scale>1.01?'pan':'ignore',startX:t.clientX,startY:t.clientY,x:viewerZoom.x,y:viewerZoom.y};
      return;
    }
    if(event.touches?.length) return;
    const gesture=viewerGesture;
    viewerGesture=null;
    if(!gesture)return;
    if(gesture.mode==='pinch'||gesture.mode==='pan'||gesture.mode==='ignore'){viewerSuppressClick=true;return;}
    if(gesture.mode!=='swipe'||event.changedTouches?.length!==1)return;
    const dx=event.changedTouches[0].clientX-gesture.startX;
    const dy=event.changedTouches[0].clientY-gesture.startY;
    const width=$('photo-viewer-stage').clientWidth||1;
    const duration=Math.max(16,Date.now()-(gesture.startTime||Date.now()));
    const horizontal=Math.abs(dx)>Math.abs(dy)*1.35;
    const committed=horizontal&&(Math.abs(dx)>=Math.min(width*.23,90)||
      (Math.abs(dx)>32&&Math.abs(dx)/duration>.55));
    if(horizontal&&Math.abs(dx)>10){
      viewerSuppressClick=true;
      if(event.cancelable)event.preventDefault();
      const step=committed?(dx<0?1:-1):0;
      settleViewerSlide(step);
    }else{
      // A slightly displaced gesture must not leave the photo track out of alignment.
      resetViewerSlide();
    }
  }
  function tapViewerStage(event){
    if(event.target.closest?.('button'))return;
    if(viewerSuppressClick){viewerSuppressClick=false;return;}
    if(!$('viewer-info-panel').hidden){setViewerInfo(false);return;}
    setViewerControls(!viewerControlsVisible);
  }
  function toggleViewerInfo(){
    setViewerInfo($('viewer-info-panel').hidden);
  }
  function localImages(all){return all.filter(p=>p.blob&&p.blob.size>0);}
  function pendingBatch(all){
    const pending=localImages(all).filter(p=>p.backupBatchId&&!p.backupVerifiedAt).sort((a,b)=>(a.backupExportedAt||0)-(b.backupExportedAt||0));
    return pending.length?pending.filter(p=>p.backupBatchId===pending[0].backupBatchId):[];
  }
  function chooseBatch(all){
    const unfinished=pendingBatch(all);
    if(unfinished.length)return unfinished.sort((a,b)=>a.createdAt-b.createdAt);
    const outstanding=localImages(all).filter(p=>!p.backupVerifiedAt&&!p.backupBatchId).sort((a,b)=>a.createdAt-b.createdAt);
    let bytes=0;const batch=[];
    for(const p of outstanding){
      if(batch.length&&(batch.length>=MAX_BATCH_PHOTOS||bytes+p.blob.size>MAX_BATCH_BYTES))break;
      batch.push(p);bytes+=p.blob.size;
    }
    return batch;
  }
  function backupMessage(value,error=false){$('backup-message').textContent=value;$('backup-message').classList.toggle('error',error);}
  function updateConfirmButton(){
    $('confirm-backup').disabled=!$('backup-checked').checked||$('confirm-backup').dataset.available!=='true';
  }
  async function renderHome(){
    try{
      const [photos,videos]=await Promise.all([listPhotos(),listVideos()]);
      const all=localImages(photos),pending=all.filter(p=>!p.backupVerifiedAt).length;
      $('home-summary').textContent=all.length+' photo(s) on this iPhone · '+pending+' awaiting confirmed computer backup.';
      $('home-video-summary').textContent=videos.length+' video(s) saved locally · '+videos.filter(v=>!v.backupVerifiedAt).length+' without verified computer backup.';
    }catch(e){
      $('home-summary').textContent='Cannot read local photo/video library: '+e.message;
      $('home-video-summary').textContent='Could not check video storage.';
    }
  }
  async function renderSettings(){
    try{
      const all=await listPhotos(),local=localImages(all),pending=pendingBatch(all);
      const bytes=local.reduce((sum,p)=>sum+p.blob.size,0);
      const confirmed=local.filter(p=>p.backupVerifiedAt);
      const newPhotos=local.filter(p=>!p.backupVerifiedAt&&!p.backupBatchId);
      $('storage-number').textContent=local.length+' photos · '+(bytes/1024/1024).toFixed(1)+' MB on this device';
      $('backup-summary').textContent=newPhotos.length+' new photo(s) need export.\n'+pending.length+' photo(s) exported but NOT confirmed.\n'+confirmed.length+' photo(s) manually confirmed on computer.';
      $('export-backup').disabled=preparingExport||savingExport||!chooseBatch(all).length;
      $('export-backup').textContent=preparingExport?'Preparing…':pending.length?'Prepare current batch again':'Prepare ZIP';
      $('save-backup').disabled=!preparedExport||savingExport;
      $('confirm-backup').dataset.available=pending.length?'true':'false';
      updateConfirmButton();
      $('clear-backed-up').disabled=!confirmed.length||preparingExport||savingExport;
      if(!preparedExport)$('backup-ready').textContent=pending.length
        ? 'An exported batch is waiting for computer verification. Re-export it if needed.'
        : 'Prepare a ZIP, then tap Save / Share ZIP.';
      const videos=await listVideos();
      $('video-backup-summary').textContent=videos.length+' video(s) · '+
        videos.filter(v=>!v.backupVerifiedAt).length+' without verified computer backup.';
    }catch(e){backupMessage('Could not read storage: '+e.message,true);}
  }
  async function prepareBackup(){
    if(preparingExport||savingExport)return;
    preparingExport=true;preparedExport=null;$('backup-ready').textContent='Preparing archive…';
    await renderSettings();
    try{
      const photos=chooseBatch(await listPhotos());
      if(!photos.length){backupMessage('No unverified local photos to export.');return;}
      if(!window.WC_BACKUP)throw new Error('Offline backup module unavailable.');
      const batchId=photos[0].backupBatchId||('wc-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8));
      const blob=await window.WC_BACKUP.makeZip(photos);
      const fileName='Work_Camera_'+new Date().toISOString().slice(0,10)+'_'+batchId+'.zip';
      preparedExport={photos,blob,fileName,batchId};
      $('backup-ready').textContent='ZIP ready: '+photos.length+' photo(s) · '+(blob.size/1024/1024).toFixed(1)+' MB.\nTap Save / Share ZIP, then transfer it to your computer.';
      backupMessage('The ZIP is only prepared in memory; it has NOT yet been saved or verified.');
    }catch(e){backupMessage('Could not prepare ZIP: '+e.message,true);}
    finally{preparingExport=false;await renderSettings();}
  }
  function downloadZip(blob,fileName){
    const url=URL.createObjectURL(blob);const link=document.createElement('a');
    link.href=url;link.download=fileName;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  async function savePreparedBackup(){
    if(!preparedExport||savingExport)return;
    savingExport=true;const archive=preparedExport;let dispatched=false;
    try{
      const file=new File([archive.blob],archive.fileName,{type:'application/zip'});
      if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
        try{await navigator.share({files:[file],title:'Work Camera photo archive'});dispatched=true;}
        catch(e){if(e.name==='AbortError'){backupMessage('Share canceled. ZIP remains ready; nothing was deleted.');return;}
          downloadZip(archive.blob,archive.fileName);dispatched=true;}
      }else{downloadZip(archive.blob,archive.fileName);dispatched=true;}
    }catch(e){
      try{downloadZip(archive.blob,archive.fileName);dispatched=true;}
      catch(error){backupMessage('Cannot export ZIP: '+error.message,true);}
    }finally{
      if(dispatched){
        try{
          for(const p of archive.photos){const current=await getPhoto(p.id);
            if(current?.blob&&!current.backupVerifiedAt){current.backupBatchId=archive.batchId;current.backupExportedAt=Date.now();await updatePhoto(current);}
          }
          preparedExport=null;$('backup-checked').checked=false;
          backupMessage('ZIP sent to the share/download flow. NOT verified yet. Move it to your computer, open it and check the photos. Only then confirm step 2.');
        }catch(e){backupMessage('ZIP sent, but could not record the export: '+e.message+'. Keep every local photo.',true);}
      }
      savingExport=false;await renderSettings();
    }
  }
  async function confirmBackup(){
    if(!$('backup-checked').checked){backupMessage('First check the confirmation box after inspecting the ZIP on your computer.',true);return;}
    const pending=pendingBatch(await listPhotos());
    if(!pending.length){backupMessage('No exported batch awaits verification.',true);return;}
    if(!confirm('I have opened the exported ZIP ON MY COMPUTER and verified all '+pending.length+' photo(s). Mark this batch as backed up?'))return;
    try{
      const now=Date.now();
      for(const p of pending){const current=await getPhoto(p.id);
        if(current?.blob&&current.backupBatchId===p.backupBatchId){current.backupVerifiedAt=now;await updatePhoto(current);}
      }
      $('backup-checked').checked=false;
      backupMessage('✓ '+pending.length+' photo(s) marked as manually verified on computer. You may now delete ONLY confirmed local photos in step 3.');
      await renderSettings();
    }catch(e){backupMessage('Could not record confirmation: '+e.message,true);}
  }
  async function clearBackedUp(){
    const confirmed=localImages(await listPhotos()).filter(p=>p.backupVerifiedAt);
    if(!confirmed.length)return;
    const bytes=confirmed.reduce((n,p)=>n+p.blob.size,0);
    const response=prompt('Delete '+confirmed.length+' confirmed local photo(s) and free '+(bytes/1024/1024).toFixed(1)+' MB?\nONLY if a verified copy remains on your computer.\nType DELETE to continue:');
    if(response!=='DELETE'){backupMessage('Deletion canceled. Photos preserved.');return;}
    try{
      for(const p of confirmed){const current=await getPhoto(p.id);if(current?.blob&&current.backupVerifiedAt)await deletePhoto(p.id);}
      backupMessage('Deleted '+confirmed.length+' confirmed local photo(s). Other photos were not touched.');
      await renderSettings();await renderHome();
    }catch(e){backupMessage('Cleanup interrupted: '+e.message+'. Check remaining photos.',true);await renderSettings();}
  }
  async function refreshApp(){
    const message=$('update-message'),button=$('refresh-app');
    if(!navigator.onLine){
      message.textContent='Connect to the internet before checking for an updated version. No photos were changed.';
      return;
    }
    button.disabled=true;
    message.textContent='Checking for the latest Work Camera version. Your photos will stay on this device…';
    try{
      if('serviceWorker' in navigator){
        const registration=await navigator.serviceWorker.getRegistration('./');
        if(registration)await registration.update();
      }
      // Same origin and IndexedDB; only a new page request, never delete site data.
      const address=new URL(location.href);
      address.searchParams.set('wc-update',APP_VERSION+'-'+Date.now());
      window.location.replace(address.href);
    }catch(error){
      message.textContent='Update check failed: '+(error?.message||error)+'. No photos were deleted.';
      button.disabled=false;
    }
  }
  async function setView(view){
    if(view==='camera'&&!state.confirmed){view='locations';$('open-camera').focus();}
    if(currentView==='camera'&&view!=='camera')stopContinuousCamera();
    if(currentView==='gallery'&&view!=='gallery')window.WC_GALLERY_BULK.leaveGallery();
    if(currentView==='videos'&&view!=='videos')window.WC_VIDEO_LIBRARY.close();
    currentView=view;document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id==='view-'+view));document.querySelectorAll('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.view===view));
    if(view==='camera')updatePath();if(view==='gallery')await renderGallery();else{releaseUrls();window.WC_GALLERY_BULK.release();}if(view==='videos')await window.WC_VIDEO_LIBRARY.render();if(view==='settings')await renderSettings();if(view==='home')await renderHome();
  }
  function init(){
    $('runtime-version').textContent='V'+APP_VERSION;
    $('refresh-app').addEventListener('click',refreshApp);
    if(!window.WC_APT_LOOKUP)throw new Error('Apartment lookup module failed to load.');
    validState();renderBuilding();renderFacilities();renderGroup();
    $('quick-apartment-input').addEventListener('input',renderQuickApartment);
    $('quick-apartment-input').addEventListener('keydown',event=>{
      if(event.key!=='Enter')return;
      const found=window.WC_APT_LOOKUP.search(event.currentTarget.value,apartments);
      if(found.exact.length===1){event.preventDefault();chooseQuickApartment(found.exact[0]);}
    });
    $('quick-apartment-clear').addEventListener('click',()=>{
      clearQuickApartment();$('quick-apartment-input').focus();
    });
    $('building').addEventListener('change',e=>{state.building=e.target.value;state.area=state.building==='3615'?'office':'apartment';state.unit='';markChanged();renderAreas();});
    $('unit').addEventListener('change',e=>{state.unit=e.target.value;markChanged();});
    ['buildings','facilities'].forEach(g=>$('mode-'+g).addEventListener('click',()=>{state.group=g;markChanged();renderGroup();}));
    $('open-camera').addEventListener('click',()=>{state.confirmed=true;persist();void setView('camera');stopContinuousCamera();notify('');$('file-camera').click();});
    $('open-continuous').addEventListener('click',()=>{state.confirmed=true;persist();void setView('camera');void startContinuousCamera();});
    $('open-video').addEventListener('click',()=>{state.confirmed=true;persist();void setView('camera');stopContinuousCamera();notify('');$('file-video').click();});
    $('change-location').addEventListener('click',()=>setView('locations'));
    $('camera-view-gallery').addEventListener('click',()=>setView('gallery'));
    $('camera-start-continuous').addEventListener('click',()=>void startContinuousCamera());
    $('continuous-close').addEventListener('click',()=>{stopContinuousCamera();notify('Continuous camera closed.');});
    $('continuous-shutter').addEventListener('click',()=>void captureContinuousPhoto());
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&cameraMode==='continuous')stopContinuousCamera();});
    window.addEventListener('pagehide',stopContinuousCamera);
    $('file-camera').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(file)await saveBlob(file,file.name);});
    $('file-import').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(file)await saveBlob(file,file.name);});
    $('file-video').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(file)await saveVideo(file);});
    $('file-video-import').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(file)await saveVideo(file);});
    if(!window.WC_VIDEO_LIBRARY)throw new Error('Video library tools failed to load.');
    window.WC_VIDEO_LIBRARY.init({listVideos,updateVideo,deleteVideo,renderHome,facilities});
    // Gallery location choices now derive from saved local photo counts at render time.
    if(!window.WC_GALLERY_BULK)throw new Error('Photo gallery tools could not load.');
    window.WC_GALLERY_BULK.init({listPhotos,openDb,showDetails,renderHome,locationKey,buildingIds,facilities});
    $('gallery-filter').addEventListener('change',window.WC_GALLERY_BULK.changedFilter);
    document.querySelectorAll('.nav-item').forEach(x=>x.addEventListener('click',()=>setView(x.dataset.view)));
    $('close-dialog').addEventListener('click',closeDialog);
    $('photo-dialog').addEventListener('cancel',e=>{e.preventDefault();closeDialog();});
    $('viewer-previous').addEventListener('click',()=>moveViewer(-1));
    $('viewer-next').addEventListener('click',()=>moveViewer(1));
    $('viewer-share').addEventListener('click',shareViewerPhoto);
    $('viewer-info-toggle').addEventListener('click',toggleViewerInfo);
    $('viewer-info-close').addEventListener('click',()=>setViewerInfo(false));
    $('photo-viewer-stage').addEventListener('click',tapViewerStage);
    $('photo-viewer-stage').addEventListener('touchstart',startViewerTouch,{passive:true});
    $('photo-viewer-stage').addEventListener('touchmove',moveViewerTouch,{passive:false});
    // Safari also emits proprietary gesture events for a pinch. Prevent page-level zoom
    // while the gallery handles its own magnification inside the full-screen viewer.
    for(const name of ['gesturestart','gesturechange']){
      $('photo-viewer-stage').addEventListener(name,event=>{if(event.cancelable)event.preventDefault();},{passive:false});
    }
    $('photo-viewer-stage').addEventListener('touchend',endViewerTouch,{passive:false});
    $('photo-viewer-stage').addEventListener('touchcancel',()=>{
      if(viewerGesture?.mode==='swipe'&&!viewerAnimating)settleViewerSlide(0);
      viewerGesture=null;
    });
    $('photo-viewer-track').addEventListener('transitionend',viewerSlideTransitionEnd);
    document.addEventListener('keydown',event=>{
      if(!$('photo-dialog').open)return;
      if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
        event.preventDefault();moveViewer(event.key==='ArrowRight'?1:-1);
      }
    });
    $('home-take-photo').addEventListener('click',()=>setView('locations'));
    $('home-my-photos').addEventListener('click',()=>setView('gallery'));
    $('home-my-videos').addEventListener('click',()=>setView('videos'));
    $('camera-view-videos').addEventListener('click',()=>setView('videos'));
    $('backup-view-videos').addEventListener('click',()=>setView('videos'));
    $('home-backup').addEventListener('click',()=>setView('settings'));
    $('export-backup').addEventListener('click',prepareBackup);
    $('save-backup').addEventListener('click',savePreparedBackup);
    $('backup-checked').addEventListener('change',updateConfirmButton);
    $('confirm-backup').addEventListener('click',confirmBackup);
    $('clear-backed-up').addEventListener('click',clearBackedUp);
    void renderHome();
    if('serviceWorker' in navigator && ['https:','http:'].includes(location.protocol))navigator.serviceWorker.register('./service-worker.js?v='+APP_VERSION,{updateViaCache:'none'}).catch(()=>{});
  }
  if(apartments.length===500&&residential.length===54){init();}else{document.querySelector('.warning').textContent='Catalog failed validation: expected 500 apartments in 54 buildings. Camera disabled for safety.';$('open-camera').disabled=true;$('home-take-photo').disabled=true;}
})();
