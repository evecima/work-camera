/* Work Camera V3.14 — private, local video gallery. Photos remain untouched.
 * One video per export, no cloud calls, and deletion requires explicit confirmation.
 */
(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  const MAX_VIDEO_BYTES=250*1024*1024;
  const MIME_EXT={'video/quicktime':'mov','video/mp4':'mp4','video/x-m4v':'m4v','video/webm':'webm','video/mov':'mov'};
  let api=null,all=[],trail=[],current=null,currentUrl=null,busy=false;
  function describeError(error){return error?.message||String(error||'Unknown error');}
  function notice(message,error=false){
    $('video-library-notice').textContent=message;
    $('video-library-notice').classList.toggle('error',error);
    $('video-dialog-status').textContent=message;
    $('video-dialog-status').classList.toggle('error',error);
  }
  function validateVideo(file){
    if(!file||!file.size)return {ok:false,error:'Empty video: nothing saved.'};
    const mime=String(file.type||'').toLowerCase();
    const filename=String(file.name||'');
    const knownExtension=/\.(mov|mp4|m4v|webm)$/i.test(filename);
    if(!(mime.startsWith('video/')||(knownExtension&&(!mime||mime==='application/octet-stream'))))
      return {ok:false,error:'Select an MOV, MP4, M4V or WebM video, not another file type.'};
    if(file.size>MAX_VIDEO_BYTES)
      return {ok:false,error:'Video exceeds the 250 MB safety limit. Trim it in Apple Photos, then import the shorter clip. No existing files were changed.'};
    return {ok:true,error:null};
  }
  function videoFileName(video){
    if(!root.WC_PHOTO_NAMING)throw new Error('Photo naming helper not loaded.');
    const basename=root.WC_PHOTO_NAMING.photoFileName({
      id:video.id,createdAt:video.createdAt,
      createdTimezoneOffsetMinutes:video.createdTimezoneOffsetMinutes,
      location:video.location,mime:'image/jpeg',filename:'work.jpg',
      blob:{type:'image/jpeg'}
    });
    const mime=String(video.blob?.type||video.mime||'').toLowerCase();
    const original=String(video.filename||'').match(/\.(mov|mp4|m4v|webm)$/i);
    const ext=original?original[1].toLowerCase():(MIME_EXT[mime]||'mp4');
    return basename.replace(/\.jpg$/i,'.'+ext);
  }
  function countText(number){return number+' video'+(number===1?'':'s');}
  function getPlan(){
    if(!root.WC_GALLERY_BULK?.folderPlan)throw new Error('Gallery folders are not available.');
    return root.WC_GALLERY_BULK.folderPlan(all,'all',trail,api.facilities||[]);
  }
  function folderIcon(kind,id){
    if(kind==='building')return '🏢';
    if(kind==='area')return id==='boiler'?'🔥':id==='apartment'?'🏠':id==='laundry'?'🧺':id==='hallways'?'🚪':'📁';
    return '📁';
  }
  function showFolders(folders){
    const grid=$('video-library-grid');
    for(const f of folders){
      const button=document.createElement('button');
      button.type='button';button.className='gallery-folder';
      button.setAttribute('aria-label','Open '+f.label+', '+countText(f.count));
      const symbol=document.createElement('span');symbol.className='gallery-folder-icon';
      symbol.textContent=folderIcon(f.kind,f.id);
      const info=document.createElement('span');info.className='gallery-folder-info';
      const name=document.createElement('strong');name.textContent=f.label;
      const count=document.createElement('small');
      count.textContent=countText(f.count)+(f.sublabel?' · '+f.sublabel:'');
      info.append(name,count);
      const arrow=document.createElement('span');arrow.className='gallery-folder-chevron';arrow.textContent='›';
      button.append(symbol,info,arrow);
      button.addEventListener('click',()=>{
        if(busy)return;
        trail.push({kind:f.kind,id:f.id,label:f.label});
        void render();
      });
      grid.append(button);
    }
  }
  function showVideos(videos){
    const grid=$('video-library-grid');
    for(const v of videos){
      const button=document.createElement('button');button.type='button';button.className='video-card';
      const symbol=document.createElement('span');symbol.className='video-card-icon';symbol.textContent='▶';
      const info=document.createElement('span');info.className='video-card-details';
      const title=document.createElement('strong');
      title.textContent=new Date(v.createdAt).toLocaleString();
      const sub=document.createElement('small');
      sub.textContent=((v.blob?.size||0)/1024/1024).toFixed(1)+' MB · '+(v.backupVerifiedAt?'Computer backup verified':'Backup not verified');
      info.append(title,sub);
      const next=document.createElement('span');next.className='gallery-folder-chevron';next.textContent='›';
      button.append(symbol,info,next);
      button.setAttribute('aria-label','Play video saved '+new Date(v.createdAt).toLocaleString());
      button.addEventListener('click',()=>open(v));
      grid.append(button);
    }
  }
  async function render(){
    if(!api)return;
    try{
      all=(await api.listVideos()).filter(v=>v?.blob?.size>0);
      $('video-library-summary').textContent=countText(all.length)+' saved on this device · '+
        all.filter(v=>!v.backupVerifiedAt).length+' awaiting verified computer backup';
      let plan=getPlan();
      while(trail.length&&((plan.kind==='photos'&&!plan.photos.length)||(plan.kind==='folders'&&!plan.folders.length))){
        trail.pop();plan=getPlan();
      }
      $('video-folder-path').textContent=['All locations',...trail.map(item=>item.label)].join(' / ');
      $('video-folder-back').hidden=!trail.length;
      $('video-library-grid').replaceChildren();
      const empty=plan.kind==='folders'?!plan.folders.length:!plan.photos.length;
      $('video-library-empty').classList.toggle('hide',!empty);
      if(plan.kind==='folders')showFolders(plan.folders);else showVideos(plan.photos);
    }catch(error){notice('Cannot read video library: '+describeError(error),true);}
  }
  function back(){
    if(busy||!trail.length)return;
    trail.pop();void render();
  }
  function refreshVideoDetails(video){
    $('video-detail-info').textContent=(video.location?.path||'Unknown location')+
      ' · Saved in Work Camera: '+new Date(video.createdAt).toLocaleString()+
      ' · '+(video.blob.size/1024/1024).toFixed(1)+' MB · '+videoFileName(video)+
      ' · '+(video.backupVerifiedAt?'Computer backup verified':'Computer backup NOT verified');
    $('video-verify').disabled=!!video.backupVerifiedAt;
    $('video-verify').textContent=video.backupVerifiedAt?'✓ Backup verified':'✓ Verify computer backup';
  }
  function open(video){
    if(busy||!video?.blob)return;
    close();
    current=video;currentUrl=URL.createObjectURL(video.blob);
    const player=$('work-video-player');
    player.src=currentUrl;
    refreshVideoDetails(video);
    notice('');
    if(!$('video-dialog').open)$('video-dialog').showModal();
  }
  function close(){
    const player=$('work-video-player');
    player.pause();
    player.removeAttribute('src');
    player.load();
    if(currentUrl)URL.revokeObjectURL(currentUrl);
    currentUrl=null;current=null;
    if($('video-dialog').open)$('video-dialog').close();
  }
  function share(){
    if(!current||busy)return;
    try{
      const filename=videoFileName(current),type=current.blob.type||current.mime||'video/quicktime';
      const file=new File([current.blob],filename,{type});
      if(typeof navigator.share!=='function'||typeof navigator.canShare!=='function'||!navigator.canShare({files:[file]})){
        notice('This device cannot share this video as a file. Use Download video and save it to Files.',true);return;
      }
      Promise.resolve(navigator.share({files:[file]}))
        .then(()=>notice('Share sheet closed. Confirm the file was saved to Files or your computer.'))
        .catch(e=>{if(e?.name!=='AbortError')notice('Sharing failed: '+describeError(e),true);});
    }catch(error){notice('Could not prepare video: '+describeError(error),true);}
  }
  function download(){
    if(!current||busy)return;
    const filename=videoFileName(current);
    const url=URL.createObjectURL(current.blob);
    const link=document.createElement('a');link.href=url;link.download=filename;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    notice('Download requested: '+filename+'. Verify it on your computer before marking backup verified.');
  }
  async function verify(){
    if(!current||busy||current.backupVerifiedAt)return;
    if(!confirm('Have you OPENED the exported original video on your computer, verified it plays, and kept a separate copy? Only confirm if you actually checked it.'))return;
    busy=true;
    try{
      const updated={...current,backupVerifiedAt:Date.now()};
      await api.updateVideo(updated);
      current=updated;refreshVideoDetails(updated);
      await render();await api.renderHome();
      notice('Computer backup marked verified. The original video remains on this iPhone.');
    }catch(error){notice('Could not confirm backup: '+describeError(error),true);}
    finally{busy=false;}
  }
  async function deleteVideo(){
    if(!current||busy)return;
    const target=current;
    const warning=target.backupVerifiedAt?
      'The backup was marked verified, but deletion from Work Camera is permanent.':
      'WARNING: This video has NO verified computer backup and could be your only copy.';
    if(!confirm('Permanently delete this work video?\n'+warning+'\nThis cannot be undone.'))return;
    if(prompt('Type DELETE to permanently erase this video:')!=='DELETE'){
      notice('Deletion canceled. The video remains stored.');return;
    }
    busy=true;
    try{
      await api.deleteVideo(target.id);
      close();await render();await api.renderHome();
      notice('Video deleted. No photos or other videos were changed.');
    }catch(error){notice('Could not delete video: '+describeError(error),true);}
    finally{busy=false;}
  }
  function init(options){
    api=options;
    $('video-folder-back').addEventListener('click',back);
    $('video-dialog-close').addEventListener('click',close);
    $('video-dialog').addEventListener('cancel',event=>{event.preventDefault();close();});
    $('work-video-player').addEventListener('error',()=>{
      if(current)notice('This video could not be played here. The original file is still available to Download or Share.',true);
    });
    $('video-share').addEventListener('click',share);
    $('video-download').addEventListener('click',download);
    $('video-verify').addEventListener('click',()=>void verify());
    $('video-delete').addEventListener('click',()=>void deleteVideo());
  }
  root.WC_VIDEO_LIBRARY={init,render,close,videoFileName,validateVideo,MAX_VIDEO_BYTES};
})(window);
