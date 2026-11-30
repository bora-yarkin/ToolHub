// Adapter for the pinned ONLYOFFICE 9.3 browser editor.
(() => {
  const origin=location.origin;
  let api;
  let subscribed=false;
  let revision=0;

  async function preview(slide) {
    const image=new Image();
    image.src=slide.getBase64Img();
    await image.decode();
    const scale=Math.min(1,720/Math.max(image.width,image.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    const context=canvas.getContext('2d',{alpha:false});
    context.fillStyle='white';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',.72);
  }

  function relay(message) {
    parent.postMessage(message,origin);
  }

  async function update() {
    const current=++revision;
    const presentation=api.WordControl.m_oLogicDocument;
    const slides=presentation.Slides;
    const active=api.isSlideShow();
    const manager=api.getDemoManager();
    const selected=active?manager.SlideNum:presentation.CurPage;
    const ended=active&&selected>=slides.length;
    const index=Math.max(0,Math.min(selected||0,slides.length-1));
    const slide=slides[index];
    const notes=slide?.notes?.getBodyShape()?.getDocContent()?.GetText()||'';
    const next=slides[index+1];
    const [image,nextImage]=await Promise.all([slide&&preview(slide),next&&preview(next)]);
    if(subscribed&&current===revision) relay({type:'office-presentation-state',state:{
      active,ended,index,total:slides.length,notes:notes.trim().slice(0,20000),image,nextImage
    }});
  }

  function refresh() {
    if(subscribed) void update().catch(()=>{
      if(subscribed) relay({type:'office-presentation-error'});
    });
  }

  const events=['asc_onStartDemonstration','asc_onDemonstrationSlideChanged','asc_onEndDemonstration'];
  function unsubscribe() {
    if(!subscribed) return;
    subscribed=false;
    revision++;
    for(const event of events) api.asc_unregisterCallback(event,refresh);
    api=null;
  }

  window.toolhubPresentationCommand=(frame,action,index)=>{
    if(action==='unsubscribe') {
      unsubscribe();
      return;
    }
    if(action==='subscribe') {
      const editor=frame?.Asc?.editor;
      if(!editor?.getDemoManager) return;
      if(!subscribed) {
        api=editor;
        subscribed=true;
        for(const event of events) api.asc_registerCallback(event,refresh);
      }
      refresh();
      return;
    }
    if(!subscribed) return;
    if(action==='start'&&!api.isSlideShow()) {
      api.sendEvent('asc_onStartDemonstration');
      refresh();
      return;
    }
    if(!api.isSlideShow()) return;
    if(action==='next') api.DemonstrationNextSlide();
    if(action==='previous') api.DemonstrationPrevSlide();
    if(action==='jump'&&Number.isInteger(index)&&index>=0&&index<api.WordControl.m_oLogicDocument.Slides.length)
      api.DemonstrationGoToSlide(index);
  };
  addEventListener('pagehide',unsubscribe,{once:true});
})();
