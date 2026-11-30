import {createOfficeSession,officeFormats} from './office-editor.mjs';

export {officeFormats};

const fontParts = {
  docx:/^word\/(?:document|fontTable|styles|header\d+|footer\d+|theme\/theme\d+)\.xml$/,
  xlsx:/^xl\/(?:styles|theme\/theme\d+)\.xml$/,
  pptx:/^ppt\/(?:slides\/slide\d+|slideMasters\/slideMaster\d+|theme\/theme\d+)\.xml$/,
  odt:/^(styles|content)\.xml$/,
  ods:/^(styles|content)\.xml$/,
  odp:/^(styles|content)\.xml$/
};

export async function installedOfficeFonts(files) {
  const available=await globalThis.queryLocalFonts();
  const wanted=new Set();
  const parser=new DOMParser();
  for (const file of files) {
    if (!fontParts[file.type]) continue;
    const zip=await globalThis.JSZip.loadAsync(await file.blob.arrayBuffer());
    for (const [name,part] of Object.entries(zip.files)) {
      if (!fontParts[file.type].test(name)) continue;
      const doc=parser.parseFromString(await part.async('string'),'application/xml');
      for (const element of doc.getElementsByTagName('*')) {
        for (const attribute of element.attributes) {
          const key=attribute.localName;
          if (key==='typeface'||['ascii','hAnsi','eastAsia','cs','font-family'].includes(key)||
              key==='name'&&element.localName==='font'||key==='val'&&element.localName==='name'&&element.parentElement?.localName==='font') {
            wanted.add(attribute.value.replace(/^['"]|['"]$/g,'').toLowerCase());
          }
        }
      }
    }
  }
  const matches=available.filter(font=>wanted.has(font.family.toLowerCase()));
  return Promise.all(matches.map(async font=>new File([await font.blob()],font.postscriptName+'.ttf')));
}


export function loadOfficeFonts(files) {
  return Promise.all(files.map(file=>file.arrayBuffer()));
}

export async function officePDF(blob,type,signal,onProgress,fontFiles=[]) {
  const container=document.createElement('div');
  container.className='hub-office-conversion';
  container.setAttribute('aria-hidden','true');
  document.body.append(container);
  let session;
  try {
    onProgress?.('Opening in ONLYOFFICE');
    const [bytes,fonts]=await Promise.all([blob.arrayBuffer(),loadOfficeFonts(fontFiles)]);
    session=createOfficeSession(container,{type,name:'Document.'+type},bytes,signal,event=>{
      if(event.type==='office-progress') onProgress?.(event.message);
    },fonts);
    await session.ready;
    const pdf=await session.save('pdf');
    if(new TextDecoder().decode(pdf.slice(0,5))!=='%PDF-') throw new Error('ONLYOFFICE did not return a PDF.');
    return new Blob([pdf],{type:'application/pdf'});
  } finally {
    session?.dispose();
    container.remove();
  }
}
