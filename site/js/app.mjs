import {extension,stem,withExtension,isImage,id,reorder,splitAt,uniqueZipNames,updatePositions} from './model.mjs';
import {addPDF,assets,deleteAsset,clonePage,newPage,pageSize,renderBase,renderPage,extractRuns,intersects,findText,materializePDF,canvasBlob,asBlob} from './pdf.mjs';
import {blocksFrom,textPDF,imagePDF,pdfTo} from './office.mjs';
import {installedOfficeFonts,loadOfficeFonts,officeFormats,officePDF} from './office-render.mjs';
import {openOfficeEditor} from './office-editor.mjs';
import {imageMime,resizeImage,splitImage,composeImages} from './image.mjs';
import {initEncryption,protect,unlockOriginal} from './security.mjs';
import {languages,importLanguage,recognize} from './ocr.mjs';

initEncryption();
if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});

const root = document.querySelector('#toolhub-desktop');
const $ = selector=>root.querySelector(selector);
const dialog = document.querySelector('#hub-dialog');
const picker = $('[data-picker]');
const drawer = $('[data-drawer]');
const toolDialog = $('[data-tool-dialog]');
const toolMount = $('[data-tool-mount]');
const toolDock = $('[data-tool-dock]');
const popupStatus = $('[data-popup-status]');
const board = $('[data-board]');
const menu = $('[data-context]');
const escape = text=>String(text).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const plural = (number,word)=>number+' '+word+(number===1?'':'s');
const isPDF = source=>source?.type==='pdf';
const docs = new Set([...officeFormats,'md','markdown','txt','html','htm']);
const convertible = file=>file && (isPDF(file)||isImage(file.type)||docs.has(file.type));
const icons = {
  choose:'folder-open',demo:'new',export:'download',convert:'convert',merge:'merge',split:'split',extract:'extract',rotate:'rotate',
  delete:'trash',ocr:'scan',redact:'redact',draw:'redact',compress:'compress',protect:'lock',unlock:'unlock',fit:'fit',resize:'resize',
  grid:'grid',history:'history',text:'text',box:'text-box',blank:'new',duplicate:'copy',removeBox:'trash',edit:'edit',find:'search',
  divider:'divider',pageNumber:'number',context:'more','open-office':'edit'
};
const icon = name=>'<svg class="hub-icon" aria-hidden="true" focusable="false"><use href="/icons.svg#'+name+'"></use></svg>';
const buttons = {
  choose:'Add files',demo:'Blank PDF',undo:'Undo',export:'Export',convert:'Convert',merge:'Merge',
  split:'Split',extract:'Extract',rotate:'Rotate',delete:'Delete pages',ocr:'OCR',redact:'Redact',
  draw:'Draw redaction',compress:'Compress',protect:'Protect',unlock:'Unlock',fit:'Fit canvas',
  resize:'Resize',grid:'Image grid',history:'History',rename:'Rename',text:'Text',box:'Text box',
  blank:'Blank page',duplicate:'Duplicate page',removeBox:'Remove box',edit:'Edit text',find:'Find',divider:'Divider',pageNumber:'Page number',
  'open-office':'Open in Office'
};
const tabs = {
  Home:['edit'],Edit:['edit','text','box','divider','pageNumber','find','draw','open-office'],Insert:['text','box','divider','pageNumber','blank','duplicate'],Pages:['merge','split','extract','rotate','delete','duplicate'],
  Convert:['convert','merge'],Review:['find','redact','draw','ocr','history'],
  Export:['compress','protect','unlock','export'],Image:['resize','fit','grid','convert'], 'Text Box':['removeBox']
};
const tabFor = {convert:'Convert',merge:'Pages',split:'Pages',extract:'Pages',rotate:'Pages',delete:'Pages',find:'Review',redact:'Review',draw:'Review',
  ocr:'Review',history:'Review',compress:'Export',protect:'Export',unlock:'Export',export:'Export',resize:'Image',fit:'Image',grid:'Image'};

let files = [];
let active = null;
let activePage = null;
let selected = new Set();
let marked = new Set();
let tab = 'Home';
let openPanel = '';
let panelStamp = '';
let conversionFormat = '';
let mergeOrder = [];
let findings = [];
let currentFont = {font:'Arial',fontSize:13,color:'#17293b',align:'left'};
let editing = true;
let activeLayer = null;
let activeBlock = null;
let activeRun = null;
let zoom = 100;
let busy = null;
let drag = null;
let gesture = null;
let drawing = false;
let viewVersion = 0;
let thumbVersion = 0;
let imageURL = null;
let undoBatch = null;
let menuTarget = null;
const undoStack = [];
const activity = [];
let addingLanguage = false;
let officeFontFiles = [];

function current() { return files.find(item=>item.id===active); }
function selection() { return files.filter(item=>selected.has(item.id)); }
function page() { return current()?.pages?.find(item=>item.id===activePage); }
function pdfSelection() { return selected.size>0 && selection().every(isPDF); }
function imageSelection() { return selected.size>0 && selection().every(item=>isImage(item.type)); }
function visiblePages() {
  const file = current();
  if (!isPDF(file)) return [];
  return marked.size ? file.pages.filter(item=>marked.has(item.id)) : page() ? [page()] : [];
}
function status(message) {
  $('[data-status]').textContent=message;
  if (toolDialog.open) {
    popupStatus.textContent=message;
    popupStatus.hidden=false;
  }
}
function record(message) { activity.push(message); status(message); }
function snapshot() {
  undoStack.push({files:structuredClone(files),selected:new Set(selected),active,activePage,marked:new Set(marked),history:activity.length});
  if (undoStack.length>30) undoStack.shift();
}
function cleanAssets() {
  const used = new Set([...files,...undoStack.flatMap(item=>item.files)].flatMap(file=>previewPages(file).map(item=>item.source)));
  for (const key of assets.keys()) if (!used.has(key)) deleteAsset(key);
}
function switchFile(file,focus=file?.pages?.[0]?.id) {
  active = file?.id ?? null;
  activePage = focus ?? null;
  marked = new Set();
  activeLayer = null;
  activeBlock = null;
  activeRun = null;
  undoBatch = null;
}
function fixPage() {
  if (isPDF(current()) && !page()) activePage=current().pages[0]?.id;
}
function closePanel() {
  if (toolDialog.open) {
    const previous=openPanel;
    toolDialog.close();
    requestAnimationFrame(()=>{
      if (openPanel || document.activeElement!==document.body) return;
      const trigger=$('[data-ribbon] [data-do="'+previous+'"]:enabled')||$('[data-tabs] [aria-selected="true"]');
      trigger?.focus({preventScroll:true});
    });
  }
  popupStatus.hidden=true;
  popupStatus.replaceChildren();
  openPanel='';
  panelStamp='';
  conversionFormat='';
  drawing=false;
  findings=[];
}
function setPanel(key,refresh=false) {
  if (openPanel===key && key==='convert') return;
  const updateView=refresh||liveTools.has(openPanel)||liveTools.has(key);
  closePanel();
  openPanel=key;
  if (key==='merge') mergeOrder=selection().map(file=>file.id);
  if (key==='draw') drawing=true;
  if (tabFor[key]) tab=tabFor[key];
  paint(updateView);
  if (key==='find'||key==='redact') drawer.querySelector('[name="query"]')?.focus();
}
function dismissPanel() {
  const refresh=liveTools.has(openPanel);
  closePanel();
  paint(refresh);
}
function setSelected(ids) {
  selected=new Set(ids);
  if (openPanel==='merge') {
    mergeOrder=[...mergeOrder.filter(key=>selected.has(key)),...selection().filter(item=>!mergeOrder.includes(item.id)).map(item=>item.id)];
  }
}
function syncMode(kind) {
  if (openPanel && !allowed(openPanel)) closePanel();
  if (kind==='pages') tab='Pages';
  else if (imageSelection()||isImage(current()?.type)) tab='Image';
  else if (selected.size>1) tab='Convert';
  else tab='Home';
}

function actionButton(action,label=buttons[action],options={}) {
  const {key,style='',disabled=false,pressed,aria,graphic,title}=options;
  return '<button type="button" data-do="'+action+'" '+(key===undefined?'':'data-key="'+escape(key)+'"')+
    ' class="'+style+'" '+(disabled?'disabled ':'')+(pressed===undefined?'':'aria-pressed="'+pressed+'" ')+
    (aria?'aria-label="'+escape(aria)+'" ':'')+(title?'title="'+escape(title)+'" ':'')+'>'+(graphic?icon(graphic):'')+escape(label)+'</button>';
}
function field(label,name,value='',type='text',attributes='') {
  return '<label class="hub-field">'+escape(label)+'<input name="'+name+'" type="'+type+'" value="'+escape(value)+'" '+attributes+'></label>';
}
function list(label,name,values,value) {
  return '<label class="hub-field">'+escape(label)+'<select name="'+name+'" aria-label="'+escape(label)+'">'+values.map(item=>'<option'+(item===value?' selected':'')+'>'+escape(item)+'</option>').join('')+'</select></label>';
}
function check(label,name,checked=false) {
  return '<label class="hub-rail-scope"><input type="checkbox" name="'+name+'" '+(checked?'checked':'')+'>'+escape(label)+'</label>';
}
function scope(input,count,total) {
  input.checked=total>0&&count===total;
  input.indeterminate=count>0&&count<total;
  input.disabled=total===0;
}
function promptFields(title,contents,submit) {
  return new Promise(resolve=>{
    const form=dialog.querySelector('form');
    form.innerHTML='<h2>'+escape(title)+'</h2><div class="hub-form">'+contents+'</div><footer>'+
      '<button value="cancel" formnovalidate>Cancel</button><button class="hub-primary" value="ok">'+escape(submit)+'</button></footer>';
    dialog.returnValue='cancel';
    dialog.addEventListener('close',()=>{
      const result=dialog.returnValue==='ok'?Object.fromEntries(new FormData(form)):null;
      form.innerHTML='';
      resolve(result);
    },{once:true});
    dialog.showModal();
  });
}
async function passwordFor(name,reason) {
  const request = await promptFields(reason===2?'Incorrect password for '+name:'Open '+name,
    field('Password','password','','password','required autocomplete="off"'),'Unlock');
  return request?.password??null;
}

async function io(message,callback) {
  if (busy) return;
  busy=new AbortController();
  const {signal}=busy;
  const form=toolDialog.open?drawer.querySelector('form'):null;
  if (form) {
    form.inert=true;
    toolDialog.setAttribute('data-working','');
  }
  progress(message);
  paintRibbon();
  try { await callback(signal); }
  catch(error) { status(error?.name==='AbortError'?'Operation cancelled.':error.message||String(error)); }
  finally {
    if (form) {
      form.inert=false;
      toolDialog.removeAttribute('data-working');
    }
    busy=null;
    cleanAssets();
    paint(false);
  }
}
function progress(title,value=0,total=0) {
  const target=toolDialog.open?popupStatus:$('[data-status]');
  target.hidden=false;
  target.innerHTML='<span>'+escape(title)+'</span> <progress class="hub-progress" aria-label="Operation progress" '+
    (total?'value="'+value+'" max="'+total+'"':'')+'></progress>'+
    ' '+actionButton('cancel','Cancel');
}
function fileEntry(name,type,extras={}) { return {id:id(),name,type,...extras}; }
async function read(file) {
  const type=extension(file.name);
  if (type==='pdf') {
    const pages=await addPDF(file,reason=>passwordFor(file.name,reason));
    const password=assets.get(pages[0]?.source)?.password;
    return fileEntry(file.name,type,{blob:file,pages,password,security:password?'protected':'plain',originalSource:pages[0]?.source,originalSecurity:password?'protected':'plain'});
  }
  if (isImage(type)) return fileEntry(file.name,type,{blob:file});
  if (docs.has(type)) return fileEntry(file.name,type,{blob:file});
  throw new Error('Unsupported format: '+(type||file.name)+'.');
}
function addFiles(incoming) {
  const batch=Array.from(incoming);
  if (!batch.length) return;
  io('Opening files',async signal=>{
    const added=[];
    const errors=[];
    for (const [index,file] of batch.entries()) {
      signal.throwIfAborted();
      try { added.push(await read(file)); } catch(error) { errors.push(file.name+' — '+error.message); }
      progress('Opening files',index+1,batch.length);
    }
    signal.throwIfAborted();
    if (added.length) {
      snapshot();
      files.push(...added);
      setSelected(added.map(item=>item.id));
      switchFile(added[0]);
      closePanel();
      syncMode('files');
      record('Opened '+plural(added.length,'file'));
    }
    if (errors.length) {
      status(errors.join(' · '));
    }
    paint();
  });
}

async function createFile() {
  const templates={
    'Word document':{type:'docx',name:'Untitled document.docx'},
    'Excel workbook':{type:'xlsx',name:'Untitled workbook.xlsx'},
    'PowerPoint presentation':{type:'pptx',name:'Untitled presentation.pptx'},
    'PDF':{type:'pdf',name:'Untitled.pdf'}
  };
  const fields=await promptFields('New file',list('Format','format',Object.keys(templates),'Word document'),'Create');
  if(!fields||busy) return;
  const {type,name}=templates[fields.format];
  let file;
  await io('Creating '+name,async signal=>{
    if(type==='pdf') {
      file=fileEntry(name,type,{pages:[newPage(null,0)],security:'plain'});
    } else {
      const response=await fetch('/templates/blank.'+type,{signal});
      if(!response.ok) throw new Error('The blank Office template could not be loaded.');
      const blob=await response.blob();
      file=fileEntry(name,type,{blob});
    }
    snapshot();
    files.push(file);
    setSelected([file.id]);
    switchFile(file);
    record('Created '+file.name);
    paint(type==='pdf');
  });
  if(file&&type!=='pdf') launchOffice(file);
}

function allowed(key) {
  const items=selection();
  const file=current();
  if (['add','choose','demo','history','help'].includes(key)) return true;
  if (key==='undo') return undoStack.length>0;
  if (key==='export') return items.length>0;
  if (key==='edit') return isPDF(file);
  if (key==='open-office') return isPDF(file)||officeFormats.has(file?.type);
  if (['text','box','divider','pageNumber'].includes(key)) return isPDF(file)&&Boolean(page());
  if (key==='removeBox') return Boolean(activeLayer?.box);
  if (['rotate','extract','duplicate','blank','split','delete','draw'].includes(key)) {
    if (!isPDF(file)) return key==='blank'&&!files.length;
    if (key==='split') return file.pages.length>1;
    if (key==='delete') return file.pages.length>Math.max(1,visiblePages().length);
    return Boolean(page());
  }
  if (['find','redact','compress','protect','unlock'].includes(key)) return pdfSelection() && (key!=='unlock'||items.some(item=>item.security==='protected'));
  if (key==='ocr') return pdfSelection()||imageSelection();
  if (key==='rename') return items.length===1;
  if (key==='convert'||key==='merge') return items.length>=(key==='merge'?2:1)&&items.every(convertible);
  if (['resize','fit','grid'].includes(key)) return imageSelection();
  return false;
}

function paintRibbon() {
  const file=current();
  const visible=Object.keys(tabs).filter(name=>name!=='Image'&&name!=='Text Box'||name==='Image'&&(imageSelection()||isImage(file?.type))||name==='Text Box'&&activeLayer?.box);
  if (!visible.includes(tab)) tab='Home';
  $('[data-tabs]').innerHTML=visible.map((name,index)=>'<button type="button" id="tab-'+index+'" role="tab" aria-controls="hub-ribbon-panel" aria-selected="'+(name===tab)+'" data-do="tab" data-key="'+name+'">'+name+'</button>').join('');
  const ribbon=$('[data-ribbon]');
  ribbon.setAttribute('aria-labelledby','tab-'+visible.indexOf(tab));
  const tools=tabs[tab].map(key=>actionButton(key,undefined,{graphic:icons[key],disabled:busy||!allowed(key),pressed:key==='edit'?editing:openPanel===key||key==='draw'&&drawing}));
  const settings=['Home','Edit','Text Box'].includes(tab)?formatGroup():'';
  ribbon.innerHTML=tab==='Edit'?
    '<div class="hub-tool-group" aria-label="Text">'+tools.slice(0,3).join('')+'</div>'+settings+
    '<div class="hub-tool-group" aria-label="Document">'+tools.slice(3).join('')+'</div>':
    '<div class="hub-tool-group">'+tools.join('')+'</div>'+settings;
  root.querySelector('[data-action="undo"]').disabled=Boolean(busy)||!undoStack.length;
  root.querySelector('[data-action="export"]').disabled=Boolean(busy)||!selected.size;
  root.querySelector('[data-action="add"]').disabled=Boolean(busy);
  root.querySelector('[data-action="new"]').disabled=Boolean(busy);
}
function formatGroup() {
  const style=activeLayer||currentFont;
  const disabled=busy||!isPDF(current());
  const controls=[
    [['bold','B','Bold'],['italic','I','Italic'],['underline','U','Underline'],['strike','S','Strikethrough'],['highlight','','Highlight']],
    [['align-left','','Align left'],['align-center','','Center'],['align-right','','Align right'],
      ['bullets','','Bulleted list'],['numbered','','Numbered list'],['clear','','Clear formatting']]
  ];
  const select=(key,label,values,value)=>'<select aria-label="'+label+'" data-format="'+key+'" '+(disabled?'disabled':'')+'>'+
     values.map(option=>'<option '+(String(value)===String(option)?'selected':'')+'>'+escape(option)+'</option>').join('')+'</select>';
  const command=([key,glyph,label])=>actionButton('format',glyph,{
    key,aria:label,title:label,graphic:glyph?undefined:key,style:'hub-symbol',disabled,
    pressed:key.startsWith('align-')?style.align===key.split('-')[1]:key==='highlight'?Boolean(style.fill):key==='clear'?undefined:Boolean(style[key])
  });
  return '<div class="hub-tool-group">'+select('font','Font',['Arial','Georgia','Courier New'],style.font)+
    select('fontSize','Font size',[8,10,11,12,13,14,16,18,20,24,32,40],style.fontSize)+
    '<input type="color" data-format="color" aria-label="Text color" title="Text color" value="'+escape(style.color||'#17293b')+'" '+(disabled?'disabled':'')+'></div>'+
    controls.map(group=>'<div class="hub-tool-group">'+group.map(command).join('')+'</div>').join('');
}

function rail() {
  const file=current();
  const pages=previewPages(file);
  const writable=isPDF(file);
  $('[data-file-count]').textContent=files.length;
  $('[data-page-count]').textContent=pages.length;
  $('[data-file-scope]').textContent=selected.size?plural(selected.size,'file')+' selected':'Select all';
  $('[data-page-scope]').textContent=marked.size?plural(marked.size,'page')+' selected':'Select all';
  scope($('[data-files-all]'),selected.size,files.length);
  scope($('[data-pages-all]'),marked.size,writable?pages.length:0);
  $('[data-files]').innerHTML=files.map(item=>'<div class="hub-file" data-kind="files" data-id="'+item.id+'" draggable="true" '+(active===item.id?'data-current':'')+'>'+
    '<span class="hub-grip" aria-hidden="true"></span><input type="checkbox" data-file-check="'+item.id+'" aria-label="Select '+escape(item.name)+'" '+(selected.has(item.id)?'checked':'')+'>'+
    '<button type="button" class="hub-file-name" data-do="focus-file" data-key="'+item.id+'" aria-label="'+escape(item.name)+'" title="'+escape(item.name)+'">'+
    icon(isImage(item.type)?'image':'file')+'<span class="hub-file-label"><span class="hub-ellipsize">'+escape(item.name)+'</span>'+
    '<span class="hub-extension">'+escape(item.type.toUpperCase())+'</span></span></button>'+
    actionButton('context','',{key:item.id,graphic:icons.context,style:'hub-ellipsis hub-hover-action',aria:'Actions for '+item.name})+'</div>').join('');
  $('[data-pages]').innerHTML=pages.map((item,index)=>'<div class="hub-pageitem" data-kind="pages" data-id="'+item.id+'" draggable="'+writable+'" '+(activePage===item.id?'data-current ':'')+(marked.has(item.id)?'data-chosen':'')+'>'+
    (writable?'<span class="hub-grip" aria-hidden="true"></span><input type="checkbox" data-page-check="'+item.id+'" aria-label="Select page '+(index+1)+'" '+(marked.has(item.id)?'checked':'')+'>':'<span></span><span></span>')+
    '<button type="button" class="hub-page-click" data-do="focus-page" data-key="'+item.id+'" aria-label="Preview page '+(index+1)+'"><span class="hub-thumb" data-thumb="'+item.id+'"></span><span class="hub-page-caption">Page '+(index+1)+'</span></button>'+
    (writable?actionButton('context','',{key:item.id,graphic:icons.context,style:'hub-ellipsis hub-hover-action',aria:'Actions for page '+(index+1)}):'')+'</div>').join('')||'<p class="hub-inactive">Open a document to see its pages.</p>';
  const sequence=++thumbVersion;
  thumbObserver?.disconnect();
  const list=$('[data-pages]');
  const items=new Map(pages.map(item=>[item.id,item]));
  thumbObserver=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries) {
      if(!isIntersecting||sequence!==thumbVersion) continue;
      thumbObserver.unobserve(target);
      renderPage(items.get(target.dataset.thumb),{width:88,rotation:true}).then(canvas=>{
        if(sequence!==thumbVersion||!target.isConnected) return;
        canvas.style.cssText='width:100%;height:100%;object-fit:contain';
        target.replaceChildren(canvas);
      }).catch(()=>{});
    }
  },{root:list,rootMargin:'130px 0px'});
  list.querySelectorAll('[data-thumb]').forEach(target=>thumbObserver.observe(target));
}

function layoutRect(element,record) {
  for (const [prop,value] of Object.entries({left:record.x,top:record.y,width:record.width,height:record.height})) {
    element.style[prop]=(100*value)+'%';
  }
}
function formatElement(element,style,points) {
  const text=element.querySelector('[data-block-text]')||element;
  const container=element.closest('.hub-document');
  const ratio=(container?.offsetWidth||points)/points;
  text.style.fontFamily=style.font&&style.font!=='Arial'?style.font:'Arial, "ToolHub Sans", sans-serif';
  text.style.fontSize=Math.max(6,(style.fontSize||13)*ratio)+'px';
  text.style.fontWeight=style.bold?'700':'400';
  text.style.fontStyle=style.italic?'italic':'normal';
  text.style.textDecoration=[style.underline?'underline':'',style.strike?'line-through':''].join(' ').trim();
  text.style.textAlign=style.align||'left';
  text.style.color=style.color||'#17293b';
  if(style.bullets||style.numbered) text.dataset.listType=style.bullets?'•':'1.'; else delete text.dataset.listType;
  element.style.background=style.fill||'#fff';
}
function addLayerElement(layer,target,points,index) {
  const box=document.createElement('div');
  if(layer.kind==='divider') {
    box.className='hub-divider';
    layoutRect(box,layer);
    target.append(box);
    return;
  }
  box.className='hub-block';
  box.dataset.layer=layer.id;
  box.dataset.points=points;
  if(!layer.box) box.style.borderColor='transparent';
  if(activeLayer?.id===layer.id) box.setAttribute('data-selected','');
  layoutRect(box,layer);
  const text=document.createElement('div');
  text.dataset.blockText='';
  text.contentEditable=editing&&layer.kind!=='pageNumber'?'true':'false';
  if(text.contentEditable==='true') {
    text.setAttribute('role','textbox');
    text.setAttribute('aria-multiline','true');
  }
  text.spellcheck=false;
  text.ariaLabel=layer.box?'Text box':'Page text';
  text.textContent=layer.kind==='pageNumber'?String(index+1):layer.text;
  box.append(text);
  if(editing&&layer.replaces===undefined) {
    box.insertAdjacentHTML('beforeend','<button type="button" class="hub-move" data-gesture="move" aria-label="Move text box">'+icon('move')+'</button>'+
      '<button type="button" class="hub-move hub-resize" data-gesture="resize" aria-label="Resize text box">'+icon('resize')+'</button>');
  }
  target.append(box);
  formatElement(box,layer,points);
}
const officePreviews = new WeakMap();
let previewLoading = null;
let pageObserver = null;
let thumbObserver = null;
let displayedFile = null;
let displayedPage = null;
let shownPages = [];
let scrollFrame = 0;

function previewPages(file) {
  return file?.pages||officePreviews.get(file?.blob)?.pages||[];
}

function stopPreview() {
  previewLoading?.controller.abort();
  previewLoading=null;
}

function officePreview(file) {
  const previous=officePreviews.get(file.blob);
  if(previous) return Promise.resolve(previous);
  if(previewLoading?.blob===file.blob) return previewLoading.promise;
  stopPreview();
  const controller=new AbortController();
  const {signal}=controller;
  const job={blob:file.blob,controller};
  const notify=title=>{
    const message=board.querySelector('[data-office-preview-status]');
    if(message&&current()?.blob===file.blob) message.textContent=title;
  };
  previewLoading=job;
  job.promise=(async()=>{
    try {
      const pdf=await officePDF(file.blob,file.type,signal,notify,officeFontFiles);
      signal.throwIfAborted();
      const pages=await addPDF(pdf);
      if(signal.aborted) {
        deleteAsset(pages[0]?.source);
        signal.throwIfAborted();
      }
      const result={pdf,pages};
      officePreviews.set(file.blob,result);
      return result;
    } finally {
        if(previewLoading===job) previewLoading=null;
    }
  })();
  return job.promise;
}

function updateCurrentPage(item) {
  if(!item) return;
  if(displayedPage!==item.id) {
    displayedPage=item.id;
    activePage=item.id;
    if(!board.contains(document.activeElement)) {
      activeLayer=null;
      activeRun=null;
    }
  }
  const index=shownPages.indexOf(item);
  const label=$('[data-page-position]');
  if(label) label.textContent='Page '+(index+1)+' of '+shownPages.length;
  const row=$('[data-pages] [data-current]');
  if(row?.dataset.id!==item.id) {
    row?.removeAttribute('data-current');
    $('[data-pages] [data-id="'+item.id+'"]')?.setAttribute('data-current','');
  }
}

function pageFromElement(element) {
  const key=element.closest('[data-document-page]')?.dataset.documentPage;
  return shownPages.find(item=>item.id===key);
}

board.addEventListener('scroll',()=>{
  if(scrollFrame||!shownPages.length||gesture||board.contains(document.activeElement)) return;
  scrollFrame=requestAnimationFrame(()=>{
    scrollFrame=0;
    const bounds=board.getBoundingClientRect();
    const focus=bounds.top+Math.min(300,bounds.height*.4);
    const sheet=Array.from(board.querySelectorAll('[data-document-page]')).find(item=>item.getBoundingClientRect().bottom>=focus);
    const page=sheet&&pageFromElement(sheet);
    if(page) updateCurrentPage(page);
  });
},{passive:true});

function paintPageStack(file,pages,token,scroll,jump,wanted) {
  shownPages=pages;
  const isEditable=isPDF(file);
  const stack=document.createElement('div');
  stack.className='hub-page-stack';
  const scheduled=new Map();
  let loading=0;
  const elements=pages.map((item,index)=>{
    const paper=document.createElement('article');
    paper.className='hub-document';
    paper.dataset.documentPage=item.id;
    paper.ariaLabel='Page '+(index+1);
    paper.style.width='min(100%, '+Math.round(710*zoom/100)+'px)';
    paper.style.aspectRatio='595.28 / 841.89';
    stack.append(paper);
    return paper;
  });
  board.replaceChildren(stack);
  const selected=pages.find(item=>item.id===wanted)||pages[0];
  updateCurrentPage(selected);
  const target=elements[pages.indexOf(selected)];
  if(jump&&target) board.scrollTop=target.getBoundingClientRect().top-board.getBoundingClientRect().top+board.scrollTop-17;
  else board.scrollTop=scroll;
  let seen=new Set();
  const pump=()=>{
    while(token===viewVersion&&loading<2&&scheduled.size) {
      const [target,item]=scheduled.entries().next().value;
      scheduled.delete(target);
      if(target.dataset.rendering||target.firstChild) continue;
      target.dataset.rendering='';
      loading++;
      renderPaper(target,item,pages.indexOf(item),isEditable,()=>token===viewVersion&&seen.has(target)).catch(error=>{
        if(token===viewVersion&&seen.has(target)) target.textContent=error.message||'Unable to render this page.';
      }).finally(()=>{
        delete target.dataset.rendering;
        loading--;
        pump();
      });
    }
  };
  pageObserver=new IntersectionObserver(entries=>{
    if(token!==viewVersion) return;
    for(const entry of entries) {
      const sheet=entry.target;
      if(entry.isIntersecting) {
        seen.add(sheet);
        if(!sheet.firstChild&&!sheet.hasAttribute('data-rendering')) scheduled.set(sheet,pageFromElement(sheet));
      } else if(!sheet.contains(document.activeElement)) {
        seen.delete(sheet);
        scheduled.delete(sheet);
        sheet.replaceChildren();
      }
    }
    pump();
  },{root:board,rootMargin:'450px 0px'});
  elements.forEach(element=>pageObserver.observe(element));
  if(target) {
    seen.add(target);
    scheduled.set(target,selected);
    pump();
  }
}

async function renderPaper(paper,item,index,isEditable,valid) {
  const [rendered,runs,size]=await Promise.all([
    renderBase(item,{width:1300}),isEditable?extractRuns(item):[],pageSize(item)
  ]);
  if(!valid()) return;
  paper.style.aspectRatio=size.width+' / '+size.height;
  paper.replaceChildren(rendered);
  if(item.rotation) {
    const scale=item.rotation%180?Math.min(1,rendered.width/rendered.height):1;
    paper.style.transform='rotate('+item.rotation+'deg) scale('+scale+')';
  }
  if(!isEditable) return;
  const layer=document.createElement('div');
  layer.className='hub-layer';
  if(drawing) layer.dataset.drawing='';
  paper.append(layer);
  for(const run of runs) {
    if(item.layers.some(record=>record.replaces===run.id)||item.marks.some(mark=>intersects(mark,run))) continue;
    const span=document.createElement('span');
    span.textContent=run.text;
    span.className='hub-span';
    span.dataset.run=run.id;
    span.dataset.info=JSON.stringify(run);
    span.dataset.points=size.width;
    span.contentEditable=editing&&!run.rotated?'true':'false';
    span.spellcheck=false;
    span.style.fontSize=Math.max(5,paper.offsetWidth/size.width*run.fontSize)+'px';
    layoutRect(span,run);
    layer.append(span);
  }
  for(const part of item.layers) if(!item.marks.some(mark=>intersects(mark,part))) addLayerElement(part,layer,size.width,index);
  for(const mark of [...item.marks,...findings.filter(hit=>hit.page===item.id&&hit.checked).map(hit=>({...hit.rect,highlight:true}))]) {
    const block=document.createElement('div');
    block.className='hub-mask';
    if(mark.highlight) block.style.background='#b99d3460';
    layoutRect(block,mark);
    layer.append(block);
  }
}

async function view() {
  const token=++viewVersion;
  const file=current();
  const previous=displayedFile;
  const scroll=previous===file?.id?board.scrollTop:0;
  const wanted=activePage;
  const jump=Boolean(wanted&&(previous!==file?.id||wanted!==displayedPage));
  displayedFile=file?.id;
  pageObserver?.disconnect();
  shownPages=[];
  if(previewLoading&&previewLoading.blob!==file?.blob) stopPreview();
  if(imageURL) { URL.revokeObjectURL(imageURL); imageURL=null; }
  const docbar=$('[data-docbar]');
  board.replaceChildren();
  if(!file) {
    displayedPage=null;
    docbar.innerHTML='<span class="hub-docname">Workspace</span>';
    board.innerHTML='<div class="hub-pad"><span class="hub-drop-icon">'+icon('folder-open')+'</span><h2>Drop files here</h2><p>PDFs, Office documents, and images</p>'+
      '<div class="hub-pad-actions">'+actionButton('choose','Browse files',{style:'hub-primary',graphic:'folder-open'})+
      actionButton('demo','Blank PDF',{style:'hub-outline',graphic:'new'})+'</div></div>';
    return;
  }
  docbar.innerHTML='<div class="hub-doc-title">'+icon(isImage(file.type)?'image':'file')+'<span class="hub-docname hub-ellipsize" title="'+escape(file.name)+'">'+escape(file.name)+'</span></div><div class="hub-doc-meta">'+
    '<span data-page-position></span>'+
    (file.security==='protected'?'<span>Protected</span>':'')+(file.compression&&file.compression!=='Original'?'<span>'+escape(file.compression)+'</span>':'')+
    '<select data-zoom aria-label="Preview zoom">'+[50,75,100,125,150].map(number=>'<option '+(number===zoom?'selected':'')+'>'+number+'%</option>').join('')+'</select></div>';
  if(isImage(file.type)) {
    imageURL=URL.createObjectURL(file.blob);
    const image=document.createElement('img');
    image.className='hub-image';
    image.alt=file.name;
    image.src=imageURL;
    image.style.width=Math.min(100,zoom)+'%';
    board.append(image);
    return;
  }
  try {
    if(isPDF(file)) {
      if(file.pages.length) paintPageStack(file,file.pages,token,scroll,jump,wanted);
      return;
    }
    if(officeFormats.has(file.type)) {
      if(!officePreviews.has(file.blob)) {
        board.innerHTML='<div class="hub-pad"><h2>Opening Office preview</h2><progress class="hub-progress" aria-label="Loading preview"></progress>'+
          '<p data-office-preview-status>Loading ONLYOFFICE</p><div class="hub-pad-actions">'+
          actionButton('cancel-preview','Cancel preview',{style:'hub-outline'})+'</div></div>';
      }
      const {pages}=await officePreview(file);
      if(token!==viewVersion) return;
      rail();
      paintPageStack(file,pages,token,scroll,jump,wanted);
      return;
    }
    const blocks=file.blocks||await blocksFrom(file.blob,file.type);
    if(token!==viewVersion) return;
    const paper=document.createElement('article');
    paper.className='hub-fit';
    const body=document.createElement('div');
    body.className='hub-text-editor';
    body.textContent=blocks.map(block=>block.text).join('\n');
    paper.append(body);
    board.replaceChildren(paper);
  } catch(error) {
    if(token!==viewVersion) return;
    if(officeFormats.has(file.type)) {
      const cancelled=error.name==='AbortError';
      board.innerHTML='<div class="hub-pad"><h2>'+(cancelled?'Preview cancelled':'Office preview failed')+'</h2>'+
        (cancelled?'':'<p>'+escape(error.message||'Unable to open this preview.')+'</p>')+
        '<div class="hub-pad-actions">'+actionButton('retry-preview','Retry preview',{style:'hub-outline'})+'</div></div>';
    } else board.textContent=error.message||'Unable to open this preview.';
  }
}

const imageFormats=['PNG','JPEG','WebP'];
const documentFormats=['DOCX','XLSX','PPTX','TXT','Markdown','HTML'];
const liveTools=new Set(['find','redact','draw']);
const languageNames={deu:'German',fra:'French',por:'Portuguese',eng:'English',tur:'Turkish',spa:'Spanish',ita:'Italian',nld:'Dutch',pol:'Polish',rus:'Russian',jpn:'Japanese',chi_sim:'Simplified Chinese'};
const bundledLanguages=['deu','fra','por'];

function conversionFormats(items) {
  if (!items.length) return [];
  if (items.every(isPDF)) return [...documentFormats,...imageFormats];
  if (items.every(item=>isImage(item.type))) {
    return ['PDF',...imageFormats.filter(format=>items.some(item=>outputType(item.type)!==outputType(format)))];
  }
  return ['PDF'];
}

function conversionSettings() {
  const items=selection();
  const formats=conversionFormats(items);
  if (!formats.includes(conversionFormat)) conversionFormat=formats.length===1?formats[0]:'';
  const options=formats.map(format=>'<label class="hub-format-choice"><input type="radio" name="type" value="'+format+'"'+
    (format===conversionFormat?' checked':'')+'><span>'+icon(isImage(outputType(format))?'image':'file')+format+'</span></label>').join('');
  const scope=items.length===1&&isPDF(items[0])&&items[0]===current()
    ? items[0].pages.flatMap((item,index)=>marked.has(item.id)?[index+1]:[]).join(', ') : '';
  const ranges=items.every(isPDF)?'<label class="hub-field">Pages<input name="range" type="text" value="'+scope+'" placeholder="All pages" '+
    'aria-describedby="hub-convert-range-help"></label><p id="hub-convert-range-help" class="hub-muted">Enter a range such as 1–3, 5.'+
    (items.length>1?' This applies to every selected PDF.':'')+'</p><p data-convert-error class="hub-error" role="alert" hidden></p>':'';
  const pdfOptions=formats.includes('PDF')?'<div class="hub-convert-options" data-pdf-options hidden>'+
    '<label class="hub-rail-scope"><input type="checkbox" name="flat">Flatten to image-only PDF</label>'+
    (items.some(item=>officeFormats.has(item.type))?'<p class="hub-muted">Office files are rendered by ONLYOFFICE in this browser.</p>'+
      '<input type="file" data-office-fonts accept=".ttf,.otf,.ttc" multiple hidden>'+
      '<div class="hub-office-fonts">'+(typeof globalThis.queryLocalFonts==='function'?
        actionButton('office-system-fonts','Use installed fonts',{style:'hub-outline'}):'')+
      actionButton('office-fonts','Add custom fonts',{style:'hub-outline',graphic:'text'})+'</div>'+
      (officeFontFiles.length?'<p class="hub-muted">'+plural(officeFontFiles.length,'font')+' loaded for this tab.</p>':''):'')+'</div>':'';
  const rows=items.map(item=>'<li><div class="hub-convert-source">'+icon(isImage(item.type)?'image':'file')+
    '<span class="hub-ellipsize" title="'+escape(item.name)+'">'+escape(item.name)+'</span><span class="hub-extension">'+escape(item.type.toUpperCase())+'</span></div>'+
    '<div class="hub-convert-result hub-ellipsize" data-result-for="'+item.id+'" hidden></div></li>').join('');
  return '<form class="hub-convert-form" data-convert-form><div class="hub-convert-body"><div class="hub-convert-files">'+
    '<h3>Selected files <span>'+items.length+'</span></h3><ul aria-label="Selected files">'+rows+'</ul></div>'+
    '<div class="hub-convert-controls"><fieldset><legend>Output format</legend><div class="hub-format-choices">'+options+
    '</div></fieldset>'+ranges+pdfOptions+'</div></div><footer class="hub-popup-actions"><p class="hub-muted" data-convert-summary></p>'+
    actionButton('close','Cancel',{style:'hub-outline'})+'<button class="hub-primary" type="submit">Convert '+plural(items.length,'file')+'</button></footer></form>';
}

function updateConversion(form) {
  const format=form.querySelector('[name="type"]:checked')?.value||'';
  const type=outputType(format);
  const range=form.elements.range?.value;
  const pdfOptions=form.querySelector('[data-pdf-options]');
  if (pdfOptions) {
    pdfOptions.hidden=type!=='pdf';
    form.elements.flat.disabled=type!=='pdf';
  }
  const results=form.querySelectorAll('[data-result-for]');
  for (const result of results) result.hidden=true;
  const error=form.querySelector('[data-convert-error]');
  let count=0;
  let message='';
  try {
    if (type) {
      const previews=selection().map(item=>{
        const pages=isPDF(item)?pageRange(item.pages,range):[];
        const size=isPDF(item)&&isImage(type)?pages.length:1;
        return {size,text:size>1?plural(size,format+' image'):conversionName(item,type)};
      });
      for (const [index,preview] of previews.entries()) {
        const result=results[index];
        result.textContent=preview.text;
        result.title=preview.text;
        result.hidden=false;
        count+=preview.size;
      }
    }
  } catch (exception) {
    message=exception.message;
  }
  if (error) {
    error.textContent=message;
    error.hidden=!message;
    form.elements.range.setAttribute('aria-invalid',Boolean(message));
  }
  form.querySelector('[data-convert-summary]').textContent=message?'':type
    ? plural(count,'output file')+' · Results stay in the workspace'
    : 'Choose an output format';
  form.querySelector('[type="submit"]').disabled=!type||Boolean(message);
}

function settings() {
  const file=current();
  const stamp=[openPanel,active,Array.from(selected),Array.from(marked),mergeOrder].flat().join('|');
  drawer.hidden=!openPanel;
  if (!openPanel) { drawer.replaceChildren(); panelStamp=''; return; }
  const popup=!liveTools.has(openPanel);
  const surface=popup?toolMount:toolDock;
  if (drawer.parentElement!==surface) surface.append(drawer);
  toolDialog.dataset.tool=openPanel;
  if (stamp===panelStamp) return;
  panelStamp=stamp;
  const title=openPanel==='convert'?'Convert files':buttons[openPanel]||openPanel;
  const header='<div class="hub-drawer-head"><h2 id="hub-tool-title" tabindex="-1" autofocus>'+escape(title)+'</h2>'+
    actionButton('close','',{graphic:'close',aria:'Close settings'})+'</div>';
  if (openPanel==='convert') {
    drawer.innerHTML=header+conversionSettings();
    updateConversion(drawer.querySelector('[data-convert-form]'));
    if (!toolDialog.open) toolDialog.showModal();
    return;
  }
  const imageOptions=list('Mode','mode',['Contain','Cover','Stretch'])+
    list('Background','background',['Transparent','White','Black'])+check('Allow upscaling','upscale',true);
  const dimensions=field('Width (px)','width',1200,'number','required min="1" max="16384"')+
    field('Height (px)','height',900,'number','required min="1" max="16384"');
  const ranges=field('Pages','range','','text','placeholder="All pages, or 1–3, 5"');
  let fields='',submit='';
  if (openPanel==='merge') {
    fields='<ol class="hub-order" data-drop-list="merge" aria-label="Merge order">'+mergeOrder.map((key,index)=>{
      const item=files.find(file=>file.id===key);
      return '<li data-kind="merge" data-id="'+key+'" draggable="true"><span class="hub-grip" aria-hidden="true"></span><span class="hub-order-number">'+
        (index+1)+'</span><span class="hub-ellipsize">'+escape(item.name)+'</span><span>'+escape(item.type.toUpperCase())+'</span></li>';
    }).join('')+'</ol>'+check('Bookmark source files','bookmarks');
    submit='Merge '+plural(mergeOrder.length,'file');
  } else if (openPanel==='split') {
    fields=field('Split after pages','break','','text','placeholder="2, 4"')+
      '<p class="hub-full hub-muted">Leave blank to split into individual pages.</p>';
    submit='Split PDF';
  } else if (openPanel==='extract') {
    fields=ranges+'<p class="hub-muted hub-full">Leaving this blank uses your current page selection.</p>';
    submit='Extract pages';
  } else if (openPanel==='rotate') {
    fields=list('Rotation','angle',['90° clockwise','90° counterclockwise','180°'])+
      '<p class="hub-muted">'+plural(visiblePages().length,'page')+'</p>';
    submit='Rotate pages';
  } else if (openPanel==='delete') {
    fields='<p class="hub-muted">Delete '+escape(plural(visiblePages().length,'page'))+' from '+escape(file.name)+'?</p>';
    submit='Delete pages';
  } else if (openPanel==='find'||openPanel==='redact') {
    fields=field('Find text','query',findings[0]?.query||'','search','placeholder="Enter a word or phrase"')+
      actionButton('find-start','Find matches',{style:'hub-outline'})+
      (openPanel==='redact'?actionButton('draw','Draw region',{style:'hub-outline'}):'')+
      '<ul class="hub-hits" data-results></ul>';
    submit=openPanel==='redact'?'Apply redactions':'';
  } else if(openPanel==='draw') {
    fields='<p class="hub-muted">Drag across the preview to mark a region. Regions are removed on export.</p>'+
      actionButton('close','Done',{style:'hub-primary'});
  } else if(openPanel==='compress') {
    fields=list('Compression','quality',['Lossless','Balanced','Smaller'],file.compression)+
      '<p class="hub-full hub-muted">Balanced and Smaller rasterize pages and add a searchable text layer. Lossless keeps page content.</p>';
    submit='Apply compression';
  } else if(['protect','unlock'].includes(openPanel)) {
    fields=field('Password','password','','password','required autocomplete="off"');
    submit=openPanel==='protect'?'Set AES-256 password':'Unlock PDF';
  } else if(openPanel==='ocr') {
    const choices=[...new Set([...bundledLanguages,...languages.keys()])].map(code=>(languageNames[code]||code)+' · '+code);
    fields=list('Language','language',choices)+actionButton('ocr-load','Add language model',{style:'hub-outline'});
    if(pdfSelection()) fields+=ranges;
    submit='Run OCR';
  } else if(openPanel==='resize'||openPanel==='fit') {
    fields=dimensions+imageOptions+list('Output format','format',['PNG','JPEG','WebP']);
    submit=openPanel==='resize'?'Resize images':'Fit images to canvas';
  } else if(openPanel==='grid') {
    fields=list('Operation','type',['Build grid','Split into tiles'])+
      field('Rows','rows',2,'number','min="1" max="400" required')+field('Columns','columns',2,'number','min="1" max="400" required')+
      dimensions+imageOptions+check('Keep remainder pixels when splitting','remainders',true)+field('Tile prefix','prefix','')+
      field('Tile number digits','digits',2,'number','min="0" max="8" required');
    submit='Apply grid';
  } else if(openPanel==='rename') {
    fields=field('Filename','name',file.name,'text','required');
    submit='Rename';
  } else if(openPanel==='export') {
    fields=field('Filename','filename',selected.size===1?selection()[0].name:'ToolHub files.zip','text','required');
    submit=selected.size===1?'Download file':'Download ZIP';
  } else if(openPanel==='history') {
    fields=activity.length?'<ol class="hub-full">'+activity.slice().reverse().map(item=>'<li>'+escape(item)+'</li>').join('')+'</ol>':'<p class="hub-muted">No changes yet.</p>';
  }
  const actions=submit?(popup?'<footer class="hub-popup-actions">'+actionButton('close','Cancel',{style:'hub-outline'}):'')+
    '<button class="hub-primary" type="submit">'+escape(submit)+'</button>'+(popup?'</footer>':''):'';
  drawer.innerHTML=header+'<form class="hub-form">'+fields+actions+'</form>';
  paintFindings();
  if (popup&&!toolDialog.open) toolDialog.showModal();
}

function paintFindings() {
  const container=drawer.querySelector('[data-results]');
  if (!container) return;
  container.innerHTML=findings.map((hit,index)=>{
    const label=hit.name+' · p. '+hit.number;
    const choice=openPanel==='redact'?'<input type="checkbox" data-hit="'+index+'" aria-label="Redact match in '+escape(label)+'" '+(hit.checked?'checked':'')+'>':'';
    return '<li class="hub-hit">'+choice+actionButton('match',label,{key:index})+'</li>';
  }).join('');
}

function paint(refresh=true) {
  fixPage();
  paintRibbon();
  settings();
  if (refresh) { rail(); view(); }
}

function pageRange(pages,value) {
  if (!value?.trim()) return pages;
  const indices=new Set();
  for(const part of value.trim().split(/\s*,\s*/)) {
    const range=part.match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if(!range) throw new Error('Use a page number or range such as 1–3, 5.');
    const first=Number(range[1]),last=Number(range[2]||range[1]);
    if(first<1||last<first||last>pages.length) throw new Error('The page range is outside this document.');
    for(let n=first;n<=last;n++) indices.add(n-1);
  }
  return [...indices].map(index=>pages[index]);
}
async function toPDF(file,signal) {
  if(isPDF(file)) return {...file,pages:file.pages.map(clonePage)};
  let content;
  if(isImage(file.type)) content=await imagePDF(file.blob);
  else if(officeFormats.has(file.type)) content=officePreviews.get(file.blob)?.pdf||await officePDF(file.blob,file.type,signal,progress,officeFontFiles);
  else content=await textPDF(file.blocks||await blocksFrom(file.blob,file.type));
  signal.throwIfAborted();
  const pages=await addPDF(content);
  return fileEntry(withExtension(file.name,'pdf'),'pdf',{
    blob:content,pages,security:'plain',originalSource:pages[0]?.source,originalSecurity:'plain'
  });
}

async function pdfForExport(file,signal) {
  if (file.blob && file.originalSource && file.security===file.originalSecurity &&
      file.compression===undefined && file.pages.length===assets.get(file.originalSource)?.document.numPages &&
      file.pages.every((item,index)=>item.source===file.originalSource && item.index===index &&
        !item.rotation && !item.marks.length && !item.layers.length && !item.ocr) &&
      (!file.password || assets.get(file.originalSource)?.password===file.password)) return file.blob;
  const bookmarks=(file.bookmarks||[]).map(item=>({name:item.name,index:file.pages.findIndex(page=>page.id===item.page)})).filter(item=>item.index>=0);
  const pdf=await materializePDF(file.pages,{compression:file.compression,signal,bookmarks,
    progress:(value,total)=>progress('Writing '+file.name,value,total)});
  let bytes=await pdf.save({useObjectStreams:file.security!=='protected',addDefaultPage:false});
  if(file.security==='protected') {
    if(!file.password) throw new Error('Set an output password before exporting '+file.name+'.');
    bytes=await protect(bytes,file.password);
  }
  return asBlob(bytes);
}
async function zipFiles(items) {
  const zip=new globalThis.JSZip();
  const names=uniqueZipNames(items.map(item=>item.name));
  for (const [index,item] of items.entries()) zip.file(names[index],await item.blob.arrayBuffer());
  return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/zip'});
}
function download(blob,name) {
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download=name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function replaceSelection(replacements,remove=true) {
  const before=files.findIndex(item=>selected.has(item.id));
  const others=remove?files.filter(item=>!selected.has(item.id)):[...files];
  others.splice(before<0?0:before,0,...replacements);
  files=others;
  setSelected(replacements.map(item=>item.id));
  switchFile(replacements[0]);
}
function copyPages(file,pages,name) {
  return fileEntry(name,'pdf',{pages:pages.map(clonePage),security:'plain',compression:file.compression});
}
function safeName(name) {
  if (!name?.trim()||/[\\/\x00-\x1f]/.test(name)||name==='.'||name==='..') throw new Error('Enter a filename without directory separators.');
  return name;
}
function ensureImageFormat(blob,requested) {
  if (blob.type!==imageMime(requested)) throw new Error('This browser cannot encode '+requested.toUpperCase()+' images.');
  return blob;
}
function outputType(label) {
  const type=label.toLowerCase();
  return ({markdown:'md',jpeg:'jpg'})[type]||type;
}
function conversionName(file,type) {
  return outputType(file.type)===type?file.name:withExtension(file.name,type);
}
async function flatten(file,signal) {
  const pdf=await materializePDF(file.pages,{compression:'Balanced',searchable:false,signal});
  const bytes=asBlob(await pdf.save());
  return {...file,pages:await addPDF(bytes),blob:bytes,security:'plain'};
}
async function converted(file,type,fields,signal) {
  if(type==='pdf') {
    const result=isPDF(file)?file:await toPDF(file,signal);
    return fields.flat ? [await flatten(result,signal)] : [result];
  }
  if(isImage(file.type)) {
    if(outputType(file.type)===type) return [file];
    const source=await createImageBitmap(file.blob);
    const {width,height}=source;
    source.close();
    const blob=ensureImageFormat(await resizeImage(file.blob,{width,height,format:type,mode:'Stretch',background:type==='jpg'?'White':'Transparent'}),type);
    return [fileEntry(conversionName(file,type),type,{blob})];
  }
  const pages=pageRange(file.pages,fields.range);
  if(isImage(type)) {
    const images=[];
    const numbers=new Map(file.pages.map((page,index)=>[page,index+1]));
    for(const page of pages) {
      signal.throwIfAborted();
      const surface=await renderPage(page,{scale:2,rotation:true});
      const blob=ensureImageFormat(await canvasBlob(surface,imageMime(type),.94),type);
      const suffix=pages.length>1?' · Page '+numbers.get(page):'';
      images.push(fileEntry(stem(file.name)+suffix+'.'+type,type,{blob}));
    }
    return images;
  }
  return [fileEntry(conversionName(file,type),type,{blob:await pdfTo(pages,type)})];
}

function search() {
  const input=drawer.querySelector('[name="query"]');
  const query=input.value.trim();
  if(!query) { status('Enter a word or phrase.'); return; }
  io('Finding text',async signal=>{
    const matches=[];
    const requested=selection();
    let index=0;
    const total=requested.reduce((sum,file)=>sum+file.pages.length,0);
    for(const file of requested) for(const [number,page] of file.pages.entries()) {
      signal.throwIfAborted();
      for(const rect of await findText(page,query)) matches.push({query,file:file.id,page:page.id,number:number+1,name:file.name,rect,checked:true});
      progress('Finding text',++index,total);
    }
    findings=matches;
    paintFindings();
    view();
    status(matches.length===1?'1 match':matches.length?matches.length+' matches':'No matches.');
  });
}

function applyPanel(fields) {
  const action=openPanel;
  if(!allowed(action)) return;
  const requested=selection();
  const file=current();
  if (action==='convert'&&!conversionFormats(requested).includes(fields.type)) return;
  if(action==='redact'&&!findings.some(hit=>hit.checked)) { status('Find and select a match first.'); return; }
  io(buttons[action],async signal=>{
    let message;
    if(action==='convert') {
      const convertedFiles=[];
      if(outputType(fields.type)==='pdf') prepareConversion(requested);
      for(const [index,source] of requested.entries()) {
        signal.throwIfAborted();
        convertedFiles.push(...await converted(source,outputType(fields.type),fields,signal));
        progress('Converting files',index+1,requested.length);
      }
      signal.throwIfAborted();
      snapshot();
      replaceSelection(convertedFiles);
      message='Converted '+plural(requested.length,'file');
    } else if(action==='merge') {
      const pages=[];
      const bookmarks=[];
      prepareConversion(requested);
      for(const [index,key] of mergeOrder.entries()) {
        signal.throwIfAborted();
        const input=await toPDF(files.find(item=>item.id===key),signal);
        bookmarks.push({name:input.name,page:input.pages[0].id});
        pages.push(...input.pages);
        progress('Merging files',index+1,mergeOrder.length);
      }
      signal.throwIfAborted();
      snapshot();
      const result=fileEntry('Merged document.pdf','pdf',{pages,security:'plain',bookmarks:fields.bookmarks?bookmarks:[]});
      replaceSelection([result]);
      message='Merged '+plural(requested.length,'file')+' · '+plural(pages.length,'page');
    } else if(action==='split') {
      const parts=splitAt(file.pages,fields.break);
      snapshot();
      setSelected([file.id]);
      replaceSelection(parts.map((pages,index)=>copyPages(file,pages,stem(file.name)+' · Part '+(index+1)+'.pdf')),false);
      message='Created '+plural(parts.length,'PDF');
    } else if(action==='extract') {
      const pages=fields.range?.trim()?pageRange(file.pages,fields.range):visiblePages();
      const part=copyPages(file,pages,stem(file.name)+' · Extract.pdf');
      snapshot();
      setSelected([file.id]);
      replaceSelection([part],false);
      message='Extracted '+plural(pages.length,'page');
    } else if(action==='rotate'||action==='delete') {
      const pages=visiblePages();
      snapshot();
      if(action==='rotate') {
        const angle={'90° clockwise':90,'90° counterclockwise':270,'180°':180}[fields.angle];
        for(const item of pages) item.rotation=(item.rotation+angle)%360;
      } else {
        const before=file.pages.findIndex(item=>item.id===activePage);
        const removed=new Set(pages.map(item=>item.id));
        file.pages=file.pages.filter(item=>!removed.has(item.id));
        activePage=file.pages[Math.min(before,file.pages.length-1)].id;
        marked.clear();
      }
      message=(action==='rotate'?'Rotated ':'Deleted ')+plural(pages.length,'page');
    } else if(action==='redact') {
      snapshot();
      const selected=findings.filter(hit=>hit.checked);
      for(const hit of selected) {
        const target=files.find(item=>item.id===hit.file)?.pages.find(item=>item.id===hit.page);
        target?.marks.push(hit.rect);
      }
      message='Redacted '+selected.length+' match'+(selected.length===1?'':'es');
    } else if(action==='compress') {
      snapshot();
      for(const item of requested) item.compression=fields.quality;
      message='Set '+fields.quality.toLowerCase()+' compression';
    } else if(action==='protect') {
      if(!fields.password) throw new Error('Enter an output password.');
      snapshot();
      for(const item of requested) { item.security='protected'; item.password=fields.password; }
      message='Set AES-256 password for '+plural(requested.length,'PDF');
    } else if(action==='unlock') {
      if(!fields.password) throw new Error('Enter the PDF password.');
      const verified=[];
      for(const item of requested.filter(item=>item.security==='protected')) {
        if(item.password!==fields.password) throw new Error('Incorrect password for '+item.name+'.');
        const map=new Map();
        for(const page of item.pages) {
          const original=assets.get(page.source);
          if(!original?.password||map.has(page.source)) continue;
          try {
            const bytes=await unlockOriginal(original.bytes,fields.password);
            const cleared=await addPDF(asBlob(bytes));
            map.set(page.source,cleared[0].source);
          } catch { map.set(page.source,page.source); }
        }
        verified.push({item,map});
      }
      snapshot();
      for(const {item,map} of verified) {
        if(map.size) for(const page of item.pages) if(map.has(page.source)) page.source=map.get(page.source);
        item.security='plain';
        delete item.password;
      }
      message='Unlocked '+plural(verified.length,'PDF');
    } else if(action==='ocr') {
      const code=fields.language.split(' · ').at(-1);
      const transactions=[];
      for(const item of requested) {
        signal.throwIfAborted();
        const pdf=await toPDF(item,signal);
        const pages=pageRange(pdf.pages,fields.range);
        const results=await recognize(pages,code,(n,total)=>progress('OCR · '+item.name,n,total),signal);
        pages.forEach((page,index)=>{ page.ocr=results[index]; });
        transactions.push({...pdf,id:item.id});
      }
      signal.throwIfAborted();
      snapshot();
      const outputs=new Map(transactions.map(item=>[item.id,item]));
      files=files.map(item=>outputs.get(item.id)||item);
      switchFile(outputs.get(active)||transactions[0]);
      message='Ran OCR on '+plural(requested.length,'file');
    } else if(action==='resize'||action==='fit') {
      const options={...fields,upscale:Boolean(fields.upscale),format:outputType(fields.format)};
      if(options.format==='jpg'&&options.background==='Transparent') options.background='White';
      const resized=[];
      for(const item of requested) {
        signal.throwIfAborted();
        const blob=ensureImageFormat(await resizeImage(item.blob,options),options.format);
        resized.push(fileEntry(withExtension(item.name,options.format),options.format,{blob}));
      }
      snapshot();
      replaceSelection(resized);
      message='Resized '+plural(resized.length,'image');
    } else if(action==='grid') {
      const result=[];
      if(fields.type==='Build grid') {
        const blob=await composeImages(requested.map(item=>item.blob),{...fields,upscale:Boolean(fields.upscale)});
        result.push(fileEntry(stem(file.name)+' · Grid.png','png',{blob}));
      } else {
        for(const item of requested) {
          signal.throwIfAborted();
          const blobs=await splitImage(item.blob,{rows:fields.rows,columns:fields.columns,keepRemainders:Boolean(fields.remainders)});
          const digits=Math.min(8,Math.max(0,Number(fields.digits)||0));
          const prefix=fields.prefix?safeName(fields.prefix):stem(item.name)+' · Tile';
          blobs.forEach((blob,index)=>result.push(fileEntry(prefix+' '+String(index+1).padStart(digits,'0')+'.png','png',{blob})));
        }
      }
      snapshot();
      replaceSelection(result,false);
      message='Created '+plural(result.length,'image');
    } else if(action==='rename') {
      const name=safeName(fields.name);
      if(extension(name)!==file.type) throw new Error('Keep the current extension or use Convert to change formats.');
      snapshot();
      file.name=name;
      message='Renamed '+name;
    } else if(action==='export') {
      let name=safeName(fields.filename);
      const prepared=[];
      for(const item of requested) {
        signal.throwIfAborted();
        prepared.push({name:item.name,blob:isPDF(item)?await pdfForExport(item,signal):item.blob});
      }
      signal.throwIfAborted();
      if(prepared.length===1) {
        if(!extension(name)) name=withExtension(name,requested[0].type);
        download(prepared[0].blob,name);
      } else {
        if(extension(name)!=='zip') name=withExtension(name,'zip');
        const archive=await zipFiles(prepared);
        signal.throwIfAborted();
        download(archive,name);
      }
      message='Exported '+name;
    }
    closePanel();
    record(message);
    paint();
  });
}

function setOfficeFonts(fonts) {
  stopPreview();
  for(const file of files) officePreviews.delete(file.blob);
  officeFontFiles=fonts;
  panelStamp='';
  settings();
  view();
}

function prepareConversion(files) {
  if(previewLoading&&files.some(file=>file.blob===previewLoading.blob)) stopPreview();
}

function format(key,value) {
  const original=activeRun?.isConnected && activeRun.dataset.run!==undefined;
  if(!activeLayer&&original) editInput(activeRun);
  const target=activeLayer||currentFont;
  if(activeLayer&&!original) snapshot();
  if(key.startsWith('align-')) target.align=key.slice(6);
  else if(key==='fontSize') target.fontSize=Number(value);
  else if(key==='font'||key==='color') target[key]=value;
  else if(key==='clear') {
    for(const name of ['bold','italic','underline','strike','bullets','numbered','fill']) delete target[name];
    Object.assign(target,{font:'Arial',fontSize:13,color:'#17293b',align:'left'});
  } else if(key==='highlight') target.fill=target.fill?'':'#ffe879';
  else target[key]=!target[key];
  if(key==='bullets'&&target.bullets) target.numbered=false;
  if(key==='numbered'&&target.numbered) target.bullets=false;
  if(activeLayer) {
    const element=board.querySelector('[data-layer="'+activeLayer.id+'"]');
    if(element) formatElement(element,activeLayer,Number(element.dataset.points));
    else if(original) formatElement(activeRun,activeLayer,Number(activeRun.dataset.points));
    record('Formatted page text');
  }
  paintRibbon();
}
function useLayer(layer) {
  activeLayer=layer;
  for(const item of board.querySelectorAll('[data-layer]')) item.toggleAttribute('data-selected',item.dataset.layer===layer?.id);
  tab=layer?.box?'Text Box':'Home';
  paintRibbon();
}
function insertLayer(box) {
  const target=page();
  if(!target) return;
  snapshot();
  const offset=target.layers.filter(item=>item.replaces===undefined).length%4;
  const layer={...currentFont,id:id(),box,text:'',x:.13+offset*.04,y:.25+offset*.09,width:box?.45:.65,height:.085};
  target.layers.push(layer);
  activeLayer=layer;
  activeBlock=layer.id;
  editing=true;
  tab=box?'Text Box':'Home';
  record(box?'Added text box':'Added text');
  paint();
  const version=viewVersion;
  let attempts=0;
  const until=()=>{
    if(viewVersion!==version||++attempts>100) return;
    const input=board.querySelector('[data-layer="'+layer.id+'"] [data-block-text]');
    if(input) input.focus(); else requestAnimationFrame(until);
  };
  requestAnimationFrame(until);
}
function editInput(element) {
  const pageRecord=page();
  if(!pageRecord) return;
  const box=element.closest('[data-layer]');
  const existing=box&&pageRecord.layers.find(item=>item.id===box.dataset.layer);
  const original=element.dataset.run!==undefined?JSON.parse(element.dataset.info):null;
  if(!existing&&!original) return;
  if(undoBatch!==element) { snapshot(); undoBatch=element; }
  let output=existing;
  if(!output) {
    output=pageRecord.layers.find(layer=>layer.replaces===original.id);
    if(!output) {
      output={...currentFont,id:id(),replaces:original.id,x:original.x,y:original.y,width:original.width,height:original.height,
        fontSize:original.fontSize, originalWidth:original.width,originalHeight:original.height,text:original.text};
      pageRecord.layers.push(output);
    }
  }
  output.text=(original?element.textContent:element.innerText||element.textContent)?.replace(/\u00a0/g,' ')||'';
  if(original) formatElement(element,output,Number(element.dataset.points));
  if(box) {
    const ratio=element.closest('.hub-document').offsetHeight;
    output.height=Math.max(output.height,(element.scrollHeight+4)/Math.max(1,ratio));
  }
  activeLayer=output;
  activeBlock=output.id;
  status('Edited page text');
  $('[data-action="undo"]').disabled=false;
}

function openMenu(kind,key,x,y) {
  const item=kind==='files'?files.find(file=>file.id===key):null;
  if (kind==='files'&&!item) return;
  menuTarget={kind,key};
  const options=kind==='files' ? [
    ['open','Open preview'],...(isPDF(item)||officeFormats.has(item.type)?[['office','Open in Office']]:[]),
    ['rename','Rename…'],['copy','Duplicate'],['convert','Convert…'],['remove','Remove from workspace']
  ] : [['open','Open page'],['rotate','Rotate…'],['extract','Extract page'],['copy','Duplicate page'],['remove','Delete page…']];
  menu.innerHTML=options.map(([key,label])=>actionButton('ctx',label,{key,style:key==='remove'?'hub-danger':''})).join('');
  menu.hidden=false;
  const rect=root.getBoundingClientRect();
  menu.style.left=Math.max(4,Math.min(x-rect.left,rect.width-menu.offsetWidth-4))+'px';
  menu.style.top=Math.max(4,Math.min(y-rect.top,rect.height-menu.offsetHeight-4))+'px';
  menu.querySelector('button')?.focus();
}
function closeMenu() { menu.hidden=true; menuTarget=null; }
function contextCommand(command) {
  const info=menuTarget;
  if(!info) return;
  closeMenu();
  if(info.kind==='files') {
    const original=files.find(file=>file.id===info.key);
    if(!original) return;
    if(command==='office') { launchOffice(original); return; }
    if(command==='remove') {
      snapshot();
      files=files.filter(file=>file!==original);
      selected.delete(original.id);
      if(active===original.id) switchFile(files[0]);
      if(!files.length) selected.clear();
      record('Removed '+original.name);
      closePanel();
      syncMode('files');
    } else if(command==='copy') {
      snapshot();
      const clone={...structuredClone(original),id:id(),name:stem(original.name)+' copy'+(original.type?'.'+original.name.split('.').at(-1):'')};
      if(clone.pages) {
        const old=clone.pages;
        clone.pages=old.map(clonePage);
        if(clone.bookmarks) clone.bookmarks=clone.bookmarks.map(bookmark=>({...bookmark,page:clone.pages[old.findIndex(page=>page.id===bookmark.page)]?.id}));
      }
      files.splice(files.indexOf(original)+1,0,clone);
      setSelected([clone.id]);
      switchFile(clone);
      record('Duplicated '+original.name);
    } else {
      setSelected([original.id]);
      switchFile(original);
      syncMode('files');
      if(command!=='open'&&allowed(command)) { setPanel(command,true); return; }
    }
  } else {
    activePage=info.key;
    marked=new Set([info.key]);
    activeLayer=null;
    tab='Pages';
    if(command==='copy') { pageAction('duplicate'); return; }
    if(command!=='open') { setPanel(command==='remove'?'delete':command,true); return; }
  }
  cleanAssets();
  paint();
}

function launchOffice(file) {
  if(!file||busy) return;
  stopPreview();
  closePanel();
  io('Opening Office',async signal=>{
    const source=isPDF(file)?await pdfForExport({...file,security:'plain',password:undefined},signal):file.blob;
    const [bytes,fonts]=await Promise.all([source.arrayBuffer(),loadOfficeFonts(officeFontFiles)]);
    const saved=await openOfficeEditor(file,bytes,signal,fonts);
    if(!saved) {
      status('Returned from Office');
      paint();
      return;
    }
    const updated=await read(new File([saved],file.name,{type:file.blob?.type||'application/octet-stream'}));
    updated.id=file.id;
    if(file.security==='protected') {
      updated.security=file.security;
      updated.password=file.password;
    }
    snapshot();
    files=files.map(item=>item===file?updated:item);
    setSelected([updated.id]);
    switchFile(updated);
    tab=isPDF(updated)?'Edit':'Home';
    record('Saved '+updated.name+' from Office');
    paint();
  });
}
function pageAction(key) {
  const file=current();
  if(key==='blank'&&!file) {
    snapshot();
    const entry=fileEntry('Untitled.pdf','pdf',{pages:[newPage(null,0)],security:'plain'});
    files.push(entry);
    setSelected([entry.id]);
    switchFile(entry);
    record('Created a blank PDF');
  } else {
    if(!page()) return;
    snapshot();
    const result=key==='blank'?newPage(null,0):clonePage(page());
    file.pages.splice(file.pages.findIndex(item=>item.id===activePage)+1,0,result);
    activePage=result.id;
    marked.clear();
    activeLayer=null;
    record(key==='blank'?'Inserted a blank page':'Duplicated page');
  }
  paint();
}

function dropPosition(event) {
  const zone=event.target.closest('[data-drop-list]');
  if(!drag||zone?.dataset.dropList!==drag.kind) return null;
  const bounds=drag.parent.getBoundingClientRect();
  const x=event.clientX-bounds.left+drag.parent.scrollLeft;
  const y=event.clientY-bounds.top+drag.parent.scrollTop;
  const {slots}=drag;
  const first=slots[0],last=slots.at(-1);
  if(y<first.top) return {id:first.id,after:false};
  if(y>=last.top+last.height) return {id:last.id,after:true};
  const grid=slots.some(slot=>Math.abs(slot.left-first.left)>2);
  const distance=slot=>Math.max(0,slot.top-y,y-slot.top-slot.height)**2*2+(grid?Math.max(0,slot.left-x,x-slot.left-slot.width)**2:0);
  const nearest=slots.reduce((best,item)=>distance(item)<distance(best)?item:best,first);
  return {id:nearest.id,after:grid?x>=nearest.left+nearest.width/2:y>=nearest.top+nearest.height/2};
}
function adjustDrag(target) {
  if(!drag) return;
  const slots=drag.slots;
  const positions=target?updatePositions(slots,drag.id,target.id,target.after):slots.map(item=>({id:item.id,x:0,y:0}));
  for(const position of positions) {
    const item=slots.find(slot=>slot.id===position.id);
    item.element.style.translate=position.x||position.y?position.x+'px '+position.y+'px':'';
  }
  drag.target=target;
}
function endDrag() {
  if(drag) {
    adjustDrag(null);
    drag.element.removeAttribute('data-dragged');
    drag=null;
  }
  $('.hub-files').removeAttribute('data-external-drop');
}
function moveItem(kind,moving,anchor,after) {
  if(moving===anchor) return;
  if(kind==='merge') {
    mergeOrder=reorder(mergeOrder,moving,anchor,after,item=>item);
    panelStamp='';
    settings();
  } else {
    snapshot();
    if(kind==='pages') {
      current().pages=reorder(current().pages,moving,anchor,after);
      displayedPage=null;
    }
    else files=reorder(files,moving,anchor,after);
    record(kind==='pages'?'Reordered pages':'Reordered files');
    paint();
  }
}

root.addEventListener('dragstart',event=>{
  if(busy||event.target.closest('input,.hub-hover-action')) { event.preventDefault(); return; }
  const element=event.target.closest('[data-kind]');
  if(!element) return;
  const {kind,id}=element.dataset;
  const parent=element.parentElement;
  const bounds=parent.getBoundingClientRect();
  const slots=[...parent.children].filter(row=>row.dataset.kind===kind).map(row=>{
    const r=row.getBoundingClientRect();
    return {id:row.dataset.id,element:row,left:r.left-bounds.left+parent.scrollLeft,top:r.top-bounds.top+parent.scrollTop,width:r.width,height:r.height};
  });
  drag={kind,id,parent,element,slots,target:null};
  event.dataTransfer.effectAllowed='move';
  event.dataTransfer.setData('text/plain',element.textContent.trim());
  element.setAttribute('data-dragged','');
});
root.addEventListener('dragover',event=>{
  if(Array.from(event.dataTransfer.types).includes('Files')) {
    event.preventDefault();
    event.dataTransfer.dropEffect=busy?'none':'copy';
    if(!busy) $('.hub-files').setAttribute('data-external-drop','');
    return;
  }
  const target=dropPosition(event);
  if(!target) { if(drag?.target) adjustDrag(null); return; }
  event.preventDefault();
  event.dataTransfer.dropEffect='move';
  if(drag.target?.id!==target.id||drag.target.after!==target.after) adjustDrag(target);
});
root.addEventListener('dragleave',event=>{
  if(event.relatedTarget&&!root.contains(event.relatedTarget)) {
    $('.hub-files').removeAttribute('data-external-drop');
    if(drag) adjustDrag(null);
  }
});
root.addEventListener('drop',event=>{
  event.preventDefault();
  if(event.dataTransfer.files.length) {
    endDrag();
    if(!busy) addFiles(event.dataTransfer.files);
    return;
  }
  const target=dropPosition(event);
  const previous=drag;
  endDrag();
  if(target&&previous&&!busy) moveItem(previous.kind,previous.id,target.id,target.after);
});
root.addEventListener('dragend',endDrag);
root.addEventListener('contextmenu',event=>{
  const row=event.target.closest('[data-kind]');
  if(!row||row.dataset.kind==='merge'||busy) return;
  if(row.dataset.kind==='pages'&&!isPDF(current())) return;
  event.preventDefault();
  openMenu(row.dataset.kind,row.dataset.id,event.clientX,event.clientY);
});

function coordinates(event,layer) {
  const bounds=layer.getBoundingClientRect();
  let x=(event.clientX-bounds.left)/bounds.width;
  let y=(event.clientY-bounds.top)/bounds.height;
  if(page().rotation===90) [x,y]=[y,1-x];
  else if(page().rotation===180) [x,y]=[1-x,1-y];
  else if(page().rotation===270) [x,y]=[1-y,x];
  return {x:Math.min(1,Math.max(0,x)),y:Math.min(1,Math.max(0,y))};
}
root.addEventListener('pointerdown',event=>{
  if(menuTarget&&!event.target.closest('[data-context]')&&!event.target.closest('[data-do="context"]')) closeMenu();
  if(event.button!==0||busy) return;
  const layer=event.target.closest('.hub-layer');
  if(!layer||!page()) return;
  updateCurrentPage(pageFromElement(layer));
  const handle=event.target.closest('[data-gesture]');
  if(drawing||handle) {
    event.preventDefault();
    const start=coordinates(event,layer);
    if(drawing) {
      const rectangle=document.createElement('div');
      rectangle.dataset.drawRect='';
      layer.append(rectangle);
      gesture={kind:'redact',pointer:event.pointerId,layer,start,element:rectangle};
    } else {
      const element=handle.closest('[data-layer]');
      const box=page().layers.find(item=>item.id===element.dataset.layer);
      if(!box) return;
      gesture={kind:handle.dataset.gesture,pointer:event.pointerId,layer,start,element,box,before:{x:box.x,y:box.y,width:box.width,height:box.height}};
      useLayer(box);
    }
    layer.setPointerCapture(event.pointerId);
  }
});
root.addEventListener('pointermove',event=>{
  if(!gesture||gesture.pointer!==event.pointerId) return;
  const point=coordinates(event,gesture.layer),start=gesture.start;
  const dx=point.x-start.x,dy=point.y-start.y;
  const {before,kind}=gesture;
  if(kind==='redact') gesture.rect={x:Math.min(point.x,start.x),y:Math.min(point.y,start.y),width:Math.abs(dx),height:Math.abs(dy)};
  else if(kind==='move') gesture.rect={...before,x:Math.min(1-before.width,Math.max(0,before.x+dx)),y:Math.min(1-before.height,Math.max(0,before.y+dy))};
  else gesture.rect={...before,width:Math.min(1-before.x,Math.max(.06,before.width+dx)),height:Math.min(1-before.y,Math.max(.025,before.height+dy))};
  layoutRect(gesture.element,gesture.rect);
});
function finishGesture(event) {
  if(!gesture||gesture.pointer!==event.pointerId) return;
  const gu=gesture;
  gesture=null;
  if(!gu.rect||event.type==='pointercancel') {
    if(gu.kind==='redact') gu.element.remove();
    else layoutRect(gu.element,gu.before);
    return;
  }
  if(gu.kind==='redact') {
    gu.element.remove();
    if(gu.rect.width<.005||gu.rect.height<.005) return;
    snapshot();
    page().marks.push(gu.rect);
    record('Marked region for redaction');
  } else {
    snapshot();
    Object.assign(gu.box,gu.rect);
    record(gu.kind==='move'?'Moved text box':'Resized text box');
  }
  paint();
}
root.addEventListener('pointercancel',finishGesture);
root.addEventListener('pointerup',finishGesture);

root.addEventListener('focusin',event=>{
  if(event.target.matches('[data-block-text],[data-run]')) updateCurrentPage(pageFromElement(event.target));
  if(event.target.matches('[data-block-text]')) {
    activeRun=null;
    const element=event.target.closest('[data-layer]');
    const block=page()?.layers.find(item=>item.id===element.dataset.layer);
    if(block) { activeBlock=block.id; useLayer(block); }
  } else if(event.target.matches('[data-run]')) {
    activeRun=event.target;
    activeBlock=event.target.dataset.run;
    useLayer(null);
  }
});
root.addEventListener('input',event=>{
  const element=event.target;
  const conversion=element.closest('[data-convert-form]');
  if(conversion&&element.name==='range') { updateConversion(conversion); return; }
  if(element.matches('[contenteditable="true"][data-run], [contenteditable="true"][data-block-text]')) editInput(element);
});
root.addEventListener('paste',event=>{
  if(!event.target.closest('[contenteditable="true"]')) return;
  event.preventDefault();
  document.execCommand('insertText',false,event.clipboardData?.getData('text/plain')||'');
});
root.addEventListener('beforeinput',event=>{
  if(event.target.matches('[data-run]')&&event.inputType==='insertParagraph') event.preventDefault();
  if(event.inputType==='insertFromDrop'&&event.target.closest('[contenteditable="true"]')) event.preventDefault();
});

root.addEventListener('change',event=>{
  const element=event.target;
  if(element.matches('[data-office-fonts]')) {
    const fonts=Array.from(element.files).filter(file=>/\.(ttf|otf|ttc)$/i.test(file.name));
    element.value='';
    setOfficeFonts(fonts);
    return;
  }
  if(element===picker) {
    const files=Array.from(picker.files);
    picker.value='';
    if(addingLanguage) {
      addingLanguage=false;
      picker.removeAttribute('accept');
      if(files[0]) importLanguage(files[0]).then(code=>{
        panelStamp=''; settings(); status('Loaded OCR language '+code);
      }).catch(error=>status(error.message));
    } else addFiles(files);
    return;
  }
  const conversion=element.closest('[data-convert-form]');
  if(conversion&&element.name==='type') {
    conversionFormat=element.value;
    updateConversion(conversion);
    return;
  }
  if(element.dataset.format) { format(element.dataset.format,element.value); return; }
  if(element.matches('[data-zoom]')) { zoom=Number.parseInt(element.value,10); view(); return; }
  if(element.matches('[data-hit]')) { findings[Number(element.dataset.hit)].checked=element.checked; view(); return; }
  if(busy) return;
  if(element.matches('[data-files-all]')) setSelected(element.checked?files.map(file=>file.id):[]);
  else if(element.dataset.fileCheck) {
    const key=element.dataset.fileCheck;
    setSelected(element.checked?[...selected,key]:[...selected].filter(item=>item!==key));
    if(element.checked) switchFile(files.find(file=>file.id===key));
  } else if(element.matches('[data-pages-all]')) marked=new Set(element.checked?current().pages.map(item=>item.id):[]);
  else if(element.dataset.pageCheck) {
    if(element.checked) marked.add(element.dataset.pageCheck);
    else marked.delete(element.dataset.pageCheck);
    activePage=element.dataset.pageCheck;
    activeLayer=null;
  } else return;
  syncMode(element.matches('[data-pages-all],[data-page-check]')?'pages':'files');
  paint();
});
root.addEventListener('submit',event=>{
  if(!drawer.contains(event.target)) return;
  event.preventDefault();
  applyPanel(Object.fromEntries(new FormData(event.target)));
});
root.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button||button.disabled) return;
  const action=button.dataset.do||button.dataset.action;
  const key=button.dataset.key;
  if(!action) return;
  if(action==='cancel') { busy?.abort(); return; }
  if(busy) return;
  if(action==='cancel-preview') { stopPreview(); return; }
  if(action==='retry-preview') { view(); return; }
  if(action==='add'||action==='choose') { addingLanguage=false; picker.removeAttribute('accept'); picker.click(); return; }
  if(action==='new') { void createFile(); return; }
  if(action==='open-office') { launchOffice(current()); return; }
  if(action==='office-fonts') { drawer.querySelector('[data-office-fonts]').click(); return; }
  if(action==='office-system-fonts') {
    installedOfficeFonts(selection()).then(fonts=>{
      if(fonts.length) setOfficeFonts(fonts);
      else status('No installed fonts matched the selected documents.');
    }).catch(()=>status('Installed fonts could not be read. The built-in fonts are still available.'));
    return;
  }
  if(action==='ocr-load') { addingLanguage=true; picker.accept='.traineddata,.gz'; picker.click(); return; }
  if(action==='ctx') { contextCommand(key); return; }
  if(action==='context') {
    const row=button.closest('[data-kind]');
    const rect=button.getBoundingClientRect();
    openMenu(row.dataset.kind,key,rect.left,rect.bottom);
    return;
  }
  closeMenu();
  if(action==='tab') {
    if(openPanel&&tabFor[openPanel]!==key) dismissPanel();
    tab=key;
    paintRibbon();
    $('[data-tabs] [data-key="'+key+'"]')?.focus({preventScroll:true});
    return;
  }
  if(action==='focus-file') {
    const file=files.find(item=>item.id===key);
    if(event.shiftKey&&active) {
      const [a,b]=[files.indexOf(file),files.findIndex(item=>item.id===active)].sort((a,b)=>a-b);
      setSelected(files.slice(a,b+1).map(item=>item.id));
    } else if(event.metaKey||event.ctrlKey) setSelected(selected.has(key)?[...selected].filter(item=>item!==key):[...selected,key]);
    else setSelected([key]);
    switchFile(file);
    if(openPanel&&!allowed(openPanel)) closePanel();
    if(!openPanel) syncMode('files');
    paint();
  } else if(action==='focus-page') {
    if(!isPDF(current())) {
      activePage=key;
      view();
      return;
    }
    if(event.shiftKey) {
      const pages=current().pages;
      const [a,b]=[pages.findIndex(item=>item.id===activePage),pages.findIndex(item=>item.id===key)].sort((a,b)=>a-b);
      marked=new Set(pages.slice(a,b+1).map(item=>item.id));
    } else if(event.metaKey||event.ctrlKey) {
      if(marked.has(key)) marked.delete(key); else marked.add(key);
    } else marked.clear();
    activePage=key;
    activeLayer=null;
    activeBlock=null;
    activeRun=null;
    if(marked.size) tab='Pages';
    paint();
  } else if(action==='close') dismissPanel();
  else if(action==='find-start') search();
  else if(action==='match') {
    const result=findings[Number(key)];
    switchFile(files.find(item=>item.id===result.file),result.page);
    paint();
  } else if(action==='divider'||action==='pageNumber') {
    const target=page();
    if(!target) return;
    snapshot();
    const original=action==='pageNumber'&&target.layers.find(item=>item.kind==='pageNumber');
    if(original) target.layers=target.layers.filter(item=>item!==original);
    else target.layers.push(action==='divider'?{id:id(),kind:'divider',text:'',x:.13,y:.7,width:.72,height:.002}:
      {id:id(),kind:'pageNumber',text:'1',x:.72,y:.92,width:.14,height:.03,fontSize:12,align:'right'});
    record(action==='divider'?'Inserted a divider':original?'Removed page number':'Inserted page number');
    paint();
  } else if(action==='format') format(key);
  else if(action==='edit') { editing=!editing; paint(); }
  else if(action==='text'||action==='box') insertLayer(action==='box');
  else if(action==='removeBox') {
    if(!page()||!activeLayer?.box) return;
    snapshot();
    page().layers=page().layers.filter(item=>item!==activeLayer);
    activeLayer=null; activeBlock=null; tab='Insert';
    record('Removed text box');
    paint();
  } else if(['blank','duplicate','demo'].includes(action)) pageAction(action==='demo'?'blank':action);
  else if(action==='undo') {
    const before=undoStack.pop();
    if(!before) return;
    ({files,selected,active,activePage,marked}=before);
    activity.splice(before.history);
    activeLayer=null; activeBlock=null; activeRun=null; undoBatch=null;
    closePanel();
    record('Undid last change');
    cleanAssets();
    paint();
  } else if(allowed(action)) setPanel(action);
});
root.addEventListener('keydown',event=>{
  if(event.key==='Escape') {
    if(menuTarget) closeMenu();
    else if(openPanel) {
      event.preventDefault();
      if(!busy) dismissPanel();
    }
    return;
  }
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z'&&!event.target.matches('input,textarea,select')) {
    event.preventDefault();
    $('[data-action="undo"]').click();
  }
  if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10') {
    const row=event.target.closest('[data-kind]');
    if(!row||row.dataset.kind==='merge') return;
    if(row.dataset.kind==='pages'&&!isPDF(current())) return;
    event.preventDefault();
    const box=row.getBoundingClientRect();
    openMenu(row.dataset.kind,row.dataset.id,box.right,box.top);
  }
  if(event.altKey&&['BracketLeft','BracketRight'].includes(event.code)) {
    const row=event.target.closest('[data-kind]');
    if(!row) return;
    const after=event.code==='BracketRight';
    const neighbor=after?row.nextElementSibling:row.previousElementSibling;
    if(neighbor?.dataset.kind===row.dataset.kind) {
      event.preventDefault();
      moveItem(row.dataset.kind,row.dataset.id,neighbor.dataset.id,after);
    }
  }
});
toolDialog.addEventListener('cancel',event=>{
  event.preventDefault();
  if(!busy) dismissPanel();
});

status('Ready');
paint();
