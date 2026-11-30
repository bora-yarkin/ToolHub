import {attachPresentationRemote} from './presentation-remote-host.mjs';

const documentTypes={
  docx:'word',odt:'word',doc:'word',rtf:'word',
  xlsx:'cell',ods:'cell',xls:'cell',csv:'cell',
  pptx:'slide',odp:'slide',ppt:'slide',pdf:'pdf'
};

export const officeFormats=new Set(Object.keys(documentTypes).filter(type=>type!=='pdf'));
let requestedFontCache=false;

function cacheOfficeFonts() {
  const controller=navigator.serviceWorker?.controller;
  if(requestedFontCache||!navigator.onLine||!controller) return;
  controller.postMessage({type:'cache-office-fonts'});
  requestedFontCache=true;
}

export function createOfficeSession(container,file,bytes,signal,onEvent=()=>{},fonts=[]) {
  signal.throwIfAborted();
  cacheOfficeFonts();
  if(!requestedFontCache) navigator.serviceWorker?.addEventListener('controllerchange',cacheOfficeFonts,{once:true});
  const origin=location.origin;
  const frame=document.createElement('iframe');
  frame.title='ONLYOFFICE document editor';
  frame.src='/office-editor.html';
  const pending=new Map();
  let sequence=0;
  let disposed=false;
  let resolveReady,rejectReady;
  const ready=new Promise((resolve,reject)=>{ resolveReady=resolve; rejectReady=reject; });
  const timeout=setTimeout(()=>dispose(new Error('ONLYOFFICE did not open the file in time.')),120000);

  function dispose(reason=new DOMException('Office session closed','AbortError')) {
    if(disposed) return;
    disposed=true;
    clearTimeout(timeout);
    signal.removeEventListener('abort',abort);
    window.removeEventListener('message',receive);
    frame.remove();
    rejectReady(reason);
    for(const {reject,timer} of pending.values()) {
      clearTimeout(timer);
      reject(reason);
    }
    pending.clear();
  }

  function abort() { dispose(signal.reason); }
  function post(data,transfer=[]) { frame.contentWindow.postMessage(data,origin,transfer); }

  function receive(event) {
    if(event.origin!==origin||event.source!==frame.contentWindow) return;
    const data=event.data;
    if(data?.type==='office-ready') {
      post({type:'office-open',name:file.name,bytes,format:file.type,kind:documentTypes[file.type],
        theme:'theme-dark',fonts},[bytes,...fonts]);
    } else if(data?.type==='office-opened') {
      clearTimeout(timeout);
      resolveReady();
    } else if(data?.type==='office-saved'||data?.type==='office-error'&&data.id!==undefined) {
      const request=pending.get(data.id);
      if(!request) return;
      pending.delete(data.id);
      clearTimeout(request.timer);
      if(data.type==='office-error') request.reject(new Error(data.message));
      else request.resolve(data.bytes);
    } else if(data?.type==='office-error') {
      dispose(new Error(data.message));
    } else if(['office-modified','office-native-save','office-close','office-progress','office-presentation-state','office-presentation-error'].includes(data?.type)) onEvent(data);
  }

  async function save(format=file.type) {
    await ready;
    signal.throwIfAborted();
    if(disposed) throw new Error('The Office file is closed.');
    const id=++sequence;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        pending.delete(id);
        reject(new Error('ONLYOFFICE did not finish saving the file in time.'));
      },120000);
      pending.set(id,{resolve,reject,timer});
      post({type:'office-save',id,format});
    });
  }

  window.addEventListener('message',receive);
  signal.addEventListener('abort',abort,{once:true});
  container.append(frame);
  return {ready,save,dispose,presentation(action,index) {
    if(!disposed) post({type:'office-presentation-command',action,index});
  }};
}

export async function openOfficeEditor(file,bytes,signal,fonts) {
  const dialog=document.querySelector('#hub-office-dialog');
  dialog.innerHTML='<div class="office-header"><span data-office-name></span>'+
    '<div class="office-actions"><button type="button" data-office-close>Back to ToolHub</button>'+
    '<button type="button" data-office-save disabled>Save and close</button></div></div>'+
    '<div class="office-status" role="status"><progress aria-label="Opening Office"></progress><span>Opening ONLYOFFICE</span></div>';
  dialog.querySelector('[data-office-name]').textContent=file.name;
  const close=dialog.querySelector('[data-office-close]');
  const save=dialog.querySelector('[data-office-save]');
  const status=dialog.querySelector('.office-status');
  const remoteButton=documentTypes[file.type]==='slide'?document.createElement('button'):null;
  if(remoteButton) {
    remoteButton.type='button';
    remoteButton.textContent='Presentation remote';
    remoteButton.disabled=true;
    close.before(remoteButton);
  }
  const controller=new AbortController();
  const listeners={signal:controller.signal};
  let modified=false;
  let nativeSave=null;
  let saving=false;
  dialog.showModal();
  try {
    return await new Promise(resolve=>{
      let updateRemote;
      const session=createOfficeSession(dialog,file,bytes,signal,event=>{
        if(event.type==='office-modified'&&event.modified) modified=true;
        if(event.type==='office-native-save') {
          nativeSave=event.bytes;
          modified=false;
        }
        if(event.type==='office-close') discard();
        if(event.type==='office-presentation-state') updateRemote?.(event.state);
        if(event.type==='office-presentation-error') updateRemote?.({error:true});
      },fonts);
      if(remoteButton) updateRemote=attachPresentationRemote(dialog,remoteButton,session.presentation,controller.signal);

      function finish(value) {
        session.dispose();
        resolve(value);
      }
      function discard() {
        if(!saving&&(!modified||confirm('Discard the unsaved changes?'))) finish(nativeSave);
      }
      function showError(error) {
        status.hidden=false;
        status.textContent=error.message;
      }

      signal.addEventListener('abort',()=>finish(null),listeners);
      close.addEventListener('click',discard,listeners);
      dialog.addEventListener('cancel',event=>{event.preventDefault();discard();},listeners);
      save.addEventListener('click',async()=>{
        saving=true;
        save.disabled=close.disabled=true;
        status.hidden=false;
        status.textContent='Saving '+file.name;
        try {
          finish(await session.save());
        } catch(error) {
          showError(error);
          save.disabled=close.disabled=false;
          saving=false;
        }
      },listeners);
      session.ready.then(()=>{
        save.disabled=false;
        if(remoteButton) remoteButton.disabled=false;
        status.hidden=true;
      },showError);
    });
  } finally {
    controller.abort();
    dialog.close();
    dialog.replaceChildren();
  }
}
