import './compat.mjs';
import * as PDFJS from '../vendor/pdf.mjs';
import {id} from './model.mjs';

export const assets = new Map();
PDFJS.GlobalWorkerOptions.workerSrc = new URL('./pdf-worker.mjs', import.meta.url).href;

export function newPage(source, index, extras = {}) {
  return {id:id(), source, index, rotation:0, marks:[], layers:[], ...extras};
}

export function clonePage(page) {
  return {...structuredClone(page), id:id()};
}

export function canvas(width,height) {
  const element = document.createElement('canvas');
  element.width = Math.max(1,Math.floor(width));
  element.height = Math.max(1,Math.floor(height));
  if (element.width*element.height > 35000000) throw new Error('Reduce the dimensions to fit in browser memory.');
  return element;
}

export const canvasBlob = (element,type='image/png',quality) => new Promise((resolve,reject)=>{
  element.toBlob(blob=>blob ? resolve(blob) : reject(new Error('The browser could not encode this image.')),type,quality);
});

export const asBlob = (bytes,type='application/pdf') => new Blob([bytes],{type});

export async function addPDF(blob, askPassword=async()=>null) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const loading = PDFJS.getDocument({
    data:bytes.slice(), isEvalSupported:false, useWasm:false, enableXfa:false,
    disableAutoFetch:true, disableStream:true, useSystemFonts:true
  });
  let password;
  loading.onPassword = (resume,reason)=>{
    askPassword(reason).then(input=>{
      if (input===null) loading.destroy().catch(()=>{});
      else { password=input; resume(input); }
    }).catch(()=>loading.destroy().catch(()=>{}));
  };
  const document = await loading.promise;
  const key = id();
  assets.set(key,{bytes,document,password,loading});
  return Array.from({length:document.numPages},(_,index)=>newPage(key,index));
}

export async function rawPage(page) {
  if (!page.source) return null;
  const entry = assets.get(page.source);
  return entry.document.getPage(page.index+1);
}

export async function pageSize(page) {
  const original = await rawPage(page);
  if (!original) return {width:595.28,height:841.89};
  const {width,height} = original.getViewport({scale:1});
  return {width,height};
}

export async function extractRuns(page) {
  const original = await rawPage(page);
  if (!original) return (page.ocr?.words || []).map((word,index)=>({...word,id:'ocr-'+index,fontSize:word.height*841.89}));
  const viewport = original.getViewport({scale:1});
  const content = await original.getTextContent();
  if (!content.items.length && page.ocr) return page.ocr.words.map((word,index)=>({...word,id:'ocr-'+index,fontSize:word.height*viewport.height}));
  return content.items.flatMap((item,index)=>{
    if (!item.str || !item.transform) return [];
    const matrix = PDFJS.Util.transform(viewport.transform,item.transform);
    const height = Math.max(1,Math.hypot(matrix[2],matrix[3]));
    const style = content.styles[item.fontName];
    const ascent = style?.ascent ? height*style.ascent : height*.77;
    return [{
      id:String(index), text:item.str,
      x: matrix[4]/viewport.width,
      y: (matrix[5]-ascent)/viewport.height,
      width: Math.max(1,item.width)/viewport.width,
      height: (height*(1+(style?.descent ? 0.03 : 0)))/viewport.height,
      fontSize:height, endsLine:item.hasEOL,
      rotated: Math.abs(matrix[1]) > .01 || Math.abs(matrix[2]) > .01
    }];
  });
}

export function intersects(a,b) {
  return a.x < b.x+b.width && b.x < a.x+a.width && a.y < b.y+b.height && b.y < a.y+a.height;
}

export async function plainPageText(page) {
  const base = await extractRuns(page);
  const layers = page.layers.filter(item=>!page.marks.some(mark=>intersects(item,mark)));
  return base.filter(item=>!page.marks.some(mark=>intersects(item,mark))).map(item=>{
    const replacement = layers.find(layer=>layer.replaces===item.id);
    return (replacement ? replacement.text : item.text) + (item.endsLine ? '\n' : ' ');
  }).join('').trim() + (layers.some(layer=>layer.replaces===undefined) ? '\n'+layers.filter(layer=>layer.replaces===undefined).map(layer=>layer.text).join('\n') : '');
}

export async function findText(page,query) {
  const runs = await extractRuns(page);
  const groups = [];
  let line = [];
  for (const run of runs) {
    const last = line.at(-1);
    if (last && (last.endsLine || Math.abs(last.y-run.y)>Math.max(run.height,last.height)*.45)) {
      groups.push(line);
      line = [];
    }
    line.push(run);
  }
  if (line.length) groups.push(line);
  const needle = query.toLocaleLowerCase();
  const matches = [];
  for (const items of groups) {
    const offsets = [];
    let text = '';
    for (const run of items) {
      if (text && !text.endsWith(' ')) text += ' ';
      const replacement = page.layers.find(layer=>layer.replaces===run.id);
      const active = replacement || run;
      offsets.push({run:active,start:text.length,end:text.length+active.text.length});
      text += active.text;
    }
    const lower = text.toLocaleLowerCase();
    let found = lower.indexOf(needle);
    while (found>=0) {
      const touched = offsets.filter(piece=>piece.start<found+needle.length && piece.end>found);
      if (touched.length) {
        const x=Math.min(...touched.map(piece=>piece.run.x));
        const y=Math.min(...touched.map(piece=>piece.run.y));
        const right=Math.max(...touched.map(piece=>piece.run.x+piece.run.width));
        const bottom=Math.max(...touched.map(piece=>piece.run.y+piece.run.height));
        const mark={x,y,width:right-x,height:bottom-y};
        if (!page.marks.some(old=>intersects(old,mark))) matches.push(mark);
      }
      found = lower.indexOf(needle,found+needle.length);
    }
  }
  for (const layer of page.layers) {
    if (layer.replaces===undefined && layer.text.toLocaleLowerCase().includes(needle) && !page.marks.some(mark=>intersects(mark,layer))) {
      matches.push({x:layer.x,y:layer.y,width:layer.width,height:layer.height});
    }
  }
  return matches;
}

export async function renderBase(page, options={}) {
  const original = await rawPage(page);
  const size = original ? original.getViewport({scale:1}) : {width:595.28,height:841.89};
  const requested = options.width ? options.width / size.width : options.scale || 1.4;
  const scale = Math.min(requested,Math.sqrt(32000000/(size.width*size.height)));
  const target = canvas(size.width*scale,size.height*scale);
  const context = target.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0,0,target.width,target.height);
  if (original) await original.render({canvas:target,canvasContext:context,viewport:original.getViewport({scale}),annotationMode:PDFJS.AnnotationMode.ENABLE}).promise;
  return target;
}

function paintLayer(layer,context,w,h,points) {
  const x = layer.x*w, y = layer.y*h, width = layer.width*w;
  const size = (layer.fontSize || 13) * w/points;
  const family = ['Georgia','Courier New'].includes(layer.font) ? layer.font : 'Arial, "ToolHub Sans", sans-serif';
  context.save();
  if (layer.kind==='divider') {
    context.fillStyle = layer.color || '#2e5068';
    context.fillRect(x,y,width,Math.max(1,layer.height*h));
    context.restore();
    return;
  }
  context.globalAlpha = 1;
  if (layer.replaces!==undefined) {
    context.fillStyle = '#fff';
    context.fillRect(x-1,y-2,width+3,layer.height*h+5);
  }
  context.fillStyle = layer.color || '#17293b';
  if (layer.fill) {
    context.fillStyle = layer.fill;
    context.fillRect(x,y,width,layer.height*h);
    context.fillStyle = layer.color || '#17293b';
  }
  if (layer.box) {
    context.strokeStyle = '#2e5068';
    context.strokeRect(x,y,width,layer.height*h);
  }
  context.font = (layer.italic?'italic ':'')+(layer.bold?'bold ':'')+size+'px '+family;
  context.textBaseline = 'top';
  context.textAlign = layer.align || 'left';
  const padding = layer.box ? size*.25 : 0;
  const position = x + (context.textAlign==='center'?width*.5:context.textAlign==='right'?width-padding:padding);
  let lineY = y + padding;
  for (const [index,value] of layer.text.split('\n').entries()) {
    const paragraph = layer.bullets ? '• '+value : layer.numbered ? (index+1)+'. '+value : value;
    const lines = [];
    let draft = '';
    for (const word of paragraph.split(/\s+/)) {
      if (draft && context.measureText(draft+' '+word).width > width-padding*2) {
        lines.push(draft);
        draft = word;
      } else draft += (draft?' ':'')+word;
    }
    lines.push(draft);
    for (const line of lines) {
      context.fillText(line,position,lineY,width-padding*2);
      if (layer.underline||layer.strike) {
        const measure = Math.min(width-padding*2,context.measureText(line).width);
        const from = position - (context.textAlign==='center'?measure/2:context.textAlign==='right'?measure:0);
        if (layer.underline) context.fillRect(from,lineY+size,measure,Math.max(1,size*.06));
        if (layer.strike) context.fillRect(from,lineY+size*.52,measure,Math.max(1,size*.06));
      }
      lineY += size*1.25;
    }
  }
  context.restore();
}

export async function renderPage(page,{width,scale=1.4,overlays=true,rotation=false}={}) {
  const target = await renderBase(page,{width,scale});
  if (overlays) {
    const context = target.getContext('2d');
    const points = (await pageSize(page)).width;
    if(page.layers.length&&globalThis.document?.fonts) {
      const styles=new Set(page.layers.filter(layer=>!layer.font||layer.font==='Arial')
        .map(layer=>(layer.italic?'italic ':'')+(layer.bold?'700 ':'400 ')+'13px "ToolHub Sans"'));
      await Promise.all([...styles].map(style=>document.fonts.load(style).catch(()=>{})));
    }
    for (const layer of page.layers) paintLayer(layer,context,target.width,target.height,points);
    for (const mark of page.marks) {
      context.fillStyle = mark.fill || '#000';
      context.fillRect(Math.floor(mark.x*target.width)-1,Math.floor(mark.y*target.height)-1,Math.ceil(mark.width*target.width)+2,Math.ceil(mark.height*target.height)+2);
    }
  }
  if (!rotation || !page.rotation) return target;
  const angled = page.rotation%180!==0;
  const output = canvas(angled?target.height:target.width,angled?target.width:target.height);
  const context=output.getContext('2d');
  context.translate(output.width/2,output.height/2);
  context.rotate(page.rotation*Math.PI/180);
  context.drawImage(target,-target.width/2,-target.height/2);
  return output;
}

const cachedDocuments = new Map();
async function sourceDoc(key) {
  if (!cachedDocuments.has(key)) {
    const {bytes,password} = assets.get(key);
    if (password) return null;
    cachedDocuments.set(key, globalThis.PDFLib.PDFDocument.load(bytes,{updateMetadata:false}).catch(()=>null));
  }
  return cachedDocuments.get(key);
}

export function deleteAsset(key) {
  const record = assets.get(key);
  if (record) record.loading.destroy().catch(()=>{});
  assets.delete(key);
  cachedDocuments.delete(key);
}

export async function materializePDF(pages,{compression='Original',progress=()=>{},signal,bookmarks=[],searchable=true}={}) {
  if (!pages.length) throw new Error('A PDF needs at least one page.');
  const {PDFDocument,degrees,PDFName,PDFArray,PDFHexString,PDFNumber} = globalThis.PDFLib;
  const output = await PDFDocument.create();
  const links = [];
  const textLayers = [];
  for (const [index,sourcePage] of pages.entries()) {
    const page = {...sourcePage,layers:sourcePage.layers.map(layer=>layer.kind==='pageNumber'?{...layer,text:String(index+1)}:layer)};
    signal?.throwIfAborted();
    const quality = compression==='Smaller' ? .65 : compression==='Balanced' ? .82 : null;
    const source = page.source && !page.layers.length && !page.marks.length && !quality ? await sourceDoc(page.source) : null;
    let result;
    if (source) {
      const [copied] = await output.copyPages(source,[page.index]);
      result = output.addPage(copied);
      result.setRotation(degrees((result.getRotation().angle+page.rotation)%360));
    } else {
      const {width,height} = await pageSize(page);
      result = output.addPage([width,height]);
      if (page.source || page.layers.length || page.marks.length) {
        const paint = await renderPage(page,{scale:quality ? compression==='Smaller'?1.6:2:2.65});
        const imageData = await (await canvasBlob(paint,quality?'image/jpeg':'image/png',quality)).arrayBuffer();
        const image = await (quality?output.embedJpg(imageData):output.embedPng(imageData));
        result.drawImage(image,{x:0,y:0,width,height});
      }
      result.setRotation(degrees(page.rotation));
    }
    links.push(result.ref);
    if (searchable && (!source || page.ocr)) {
      const text = (source ? page.ocr.words : await extractRuns(page))
        .filter(run=>!page.marks.some(mark=>intersects(mark,run)) && !page.layers.some(layer=>layer.replaces===run.id));
      if (!source) text.push(...page.layers.filter(layer=>!page.marks.some(mark=>intersects(mark,layer))));
      if (text.length) textLayers.push({result,text});
    }
    progress(index+1,pages.length);
  }
  if (textLayers.length) {
    const {embedTextFont} = await import('./office.mjs');
    const {beginText,endText,setFontAndSize,moveText,showText,setTextRenderingMode,TextRenderingMode} = globalThis.PDFLib;
    const words = textLayers.flatMap(item=>item.text.flatMap(part=>part.text.split('\n').map(text=>({text}))));
    const font = await embedTextFont(output,words);
    for (const {result,text} of textLayers) {
      const key = font.add(result);
      for (const run of text) {
        const size = run.fontSize || run.height*result.getHeight();
        for (const [index,line] of run.text.split('\n').entries()) {
          if (!line) continue;
          result.pushOperators(beginText(),setFontAndSize(key,size),setTextRenderingMode(TextRenderingMode.Invisible),
            moveText(run.x*result.getWidth(),(1-run.y)*result.getHeight()-(index+1)*size),showText(font.encode(line)),endText());
        }
      }
    }
  }
  if (bookmarks.length) {
    const context = output.context;
    const rootRef = context.nextRef();
    const kids = bookmarks.filter(bookmark=>links[bookmark.index]).map(bookmark=>({bookmark,ref:context.nextRef()}));
    if (kids.length) {
      for (const [index,kid] of kids.entries()) {
        const entry = context.obj({});
        entry.set(PDFName.of('Title'),PDFHexString.fromText(kid.bookmark.name));
        entry.set(PDFName.of('Parent'),rootRef);
        const destination = PDFArray.withContext(context);
        destination.push(links[kid.bookmark.index]);
        destination.push(PDFName.of('Fit'));
        entry.set(PDFName.of('Dest'),destination);
        if (index) entry.set(PDFName.of('Prev'),kids[index-1].ref);
        if (index+1<kids.length) entry.set(PDFName.of('Next'),kids[index+1].ref);
        context.assign(kid.ref,entry);
      }
      const outlines = context.obj({Type:'Outlines',First:kids[0].ref,Last:kids.at(-1).ref,Count:PDFNumber.of(kids.length)});
      context.assign(rootRef,outlines);
      output.catalog.set(PDFName.of('Outlines'),rootRef);
    }
  }
  return output;
}
