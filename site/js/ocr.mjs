import {canvasBlob,renderPage} from './pdf.mjs';

export const languages = new Map();
const bundled = new Set(['deu','fra','por']);

export async function importLanguage(file) {
  const code = file.name.match(/^([a-zA-Z_]{2,20})\.traineddata(\.gz)?$/)?.[1];
  if (!code) throw new Error('Choose a Tesseract .traineddata or .traineddata.gz file.');
  languages.set(code,file);
  return code;
}

async function languageData(code) {
  let resource = languages.get(code);
  if (!resource && bundled.has(code)) {
    const response = await fetch('/vendor/'+code+'.traineddata.gz');
    if (!response.ok) throw new Error('This OCR language model is unavailable.');
    resource = await response.blob();
  }
  if (!resource) throw new Error('Add the OCR language model from a local file first.');
  const magic = new Uint8Array(await resource.slice(0,2).arrayBuffer());
  if (magic[0]===31&&magic[1]===139) {
    return new Response(resource.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return resource.arrayBuffer();
}

export async function recognize(pages,code,progress=()=>{},signal) {
  const model = await languageData(code);
  const worker = new Worker('/js/ocr-worker.js');
  const result = [];
  const stop = ()=>worker.terminate();
  signal?.addEventListener('abort',stop,{once:true});
  try {
    for (const [index,page] of pages.entries()) {
      signal?.throwIfAborted();
      const surface = await renderPage(page,{scale:2.8});
      const image = await (await canvasBlob(surface)).arrayBuffer();
      const output = await new Promise((resolve,reject)=>{
        const onAbort = ()=>reject(signal.reason);
        signal?.addEventListener('abort',onAbort,{once:true});
        worker.onmessage = ({data})=>{
          signal?.removeEventListener('abort',onAbort);
          if (data.error) reject(new Error(data.error));
          else resolve(data);
        };
        worker.onerror = event=>reject(new Error(event.message||'Could not start the OCR engine.'));
        worker.postMessage({id:index,language:code,model,image},[image]);
      });
      const parsed = new DOMParser().parseFromString(output.hocr,'text/html');
      const words = [...parsed.querySelectorAll('.ocrx_word')].flatMap(word=>{
        const bbox = word.title.match(/bbox\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/);
        if (!bbox) return [];
        const [x,y,right,bottom] = bbox.slice(1).map(Number);
        return [{text:word.textContent,x:x/surface.width,y:y/surface.height,width:(right-x)/surface.width,height:(bottom-y)/surface.height}];
      });
      result.push({text:output.text,words});
      progress(index+1,pages.length);
    }
    return result;
  } finally {
    signal?.removeEventListener('abort',stop);
    stop();
  }
}
