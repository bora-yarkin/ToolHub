importScripts('/vendor/tesseract-core.wasm.js');

let modulePromise;
let engine;
let language;

self.onmessage = async ({data}) => {
  try {
    const module = await (modulePromise ||= TesseractCore({print:()=>{},printErr:()=>{}}));
    if (language!==data.language) {
      if (engine) { engine.End(); module.destroy(engine); }
      engine = new module.TessBaseAPI();
      module.FS.writeFile('/'+data.language+'.traineddata',new Uint8Array(data.model));
      const result = engine.Init('/',data.language,1);
      module.FS.unlink('/'+data.language+'.traineddata');
      if (result!==0) throw new Error('The OCR language data could not be loaded.');
      language = data.language;
    }
    module.FS.writeFile('/input',new Uint8Array(data.image));
    try {
      if (engine.SetImageFile(1,0)!==0) throw new Error('Could not decode the page image for OCR.');
      engine.Recognize(null);
      self.postMessage({id:data.id,text:engine.GetUTF8Text(),hocr:engine.GetHOCRText(0)});
      engine.Clear();
    } finally { module.FS.unlink('/input'); }
  } catch (error) { self.postMessage({id:data.id,error:error.message||String(error)}); }
};
