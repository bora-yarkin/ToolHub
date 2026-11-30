import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const python=process.env.TOOLHUB_FIXTURE_PYTHON;
if(!python) throw new Error('Set TOOLHUB_FIXTURE_PYTHON to a Python with PyMuPDF and Pillow.');
const require=createRequire(import.meta.url);
globalThis.PDFLib=require('../site/vendor/pdf-lib.js');
globalThis.DOMMatrix=class {};
globalThis.DOMParser=class {};
const nativeFetch=globalThis.fetch;
globalThis.fetch=(input,options)=>input instanceof URL&&input.protocol==='file:'
  ? readFile(input).then(bytes=>new Response(bytes)) : nativeFetch(input,options);
const directory=await mkdtemp(join(tmpdir(),'toolhub-redaction-'));
const source=join(directory,'original.pdf');
const output=join(directory,'redacted.pdf');

function imageBridge(code,args) {
  const result=spawnSync(python,['-c',code,...args],{maxBuffer:20000000});
  assert.equal(result.status,0,result.stderr.toString());
  return result.stdout;
}
globalThis.document={createElement(name){
  assert.equal(name,'canvas');
  const value={commands:[],width:0,height:0,source:null};
  const context={fillStyle:'#fff',fillRect(x,y,w,h){value.commands.push([this.fillStyle,x,y,w,h]);}};
  value.getContext=()=>context;
  value.toBlob=(callback,type)=>{
    const bytes=imageBridge([
      'import sys, io, json, pymupdf',
      'from PIL import Image, ImageDraw',
      'source,width,height,commands=sys.argv[1:]; width,height=int(width),int(height)',
      'doc=pymupdf.open(source); page=doc[0]',
      'pix=page.get_pixmap(matrix=pymupdf.Matrix(width/page.rect.width,height/page.rect.height),alpha=False)',
      'image=Image.open(io.BytesIO(pix.tobytes("png"))).resize((width,height))',
      'draw=ImageDraw.Draw(image)',
      'for color,x,y,w,h in json.loads(commands): draw.rectangle((x,y,x+w-1,y+h-1),fill=color)',
      'image.save(sys.stdout.buffer,format="PNG")'
    ].join('\n'),[value.source,String(value.width),String(value.height),JSON.stringify(value.commands)]);
    callback(new Blob([bytes],{type}));
  };
  return value;
}};
globalThis.JSZip=require('../site/vendor/jszip.js');
const pdf=await import('../site/js/pdf.mjs');
const office=await import('../site/js/office.mjs');
const input=await PDFLib.PDFDocument.create();
const font=await input.embedFont(PDFLib.StandardFonts.Helvetica);
const first=input.addPage([400,500]);
first.drawText('Public statement',{x:40,y:410,size:16,font});
first.drawText('Secret access phrase',{x:40,y:330,size:16,font});
const original=await input.save({useObjectStreams:false});
await writeFile(source,original);
const [page]=await pdf.addPDF(new Blob([original]));
const entry=pdf.assets.get(page.source);
const worker=entry.document;
entry.document={
  getPage:async number=>{
    const actual=await worker.getPage(number);
    return {
      getViewport:options=>actual.getViewport(options),
      getTextContent:()=>actual.getTextContent(),
      render:({canvas})=>{
        canvas.source=source;
        canvas.commands=[];
        return {promise:Promise.resolve()};
      }
    };
  }
};
const hits=await pdf.findText(page,'Secret access phrase');
assert.equal(hits.length,1);
page.marks=hits;
const processed=await pdf.materializePDF([page]);
await writeFile(output,await processed.save());
const validation=imageBridge([
  'import sys, pymupdf',
  'old,new=sys.argv[1:]',
  'original=pymupdf.open(old)[0]',
  'redacted=pymupdf.open(new)[0]',
  'text=redacted.get_text()',
  'assert "Secret" not in text and "access phrase" not in text',
  'assert "Public statement" in text',
  'area=original.search_for("Secret access phrase")[0]',
  'pixels=redacted.get_pixmap(clip=area,alpha=False)',
  'x,y=pixels.width//2,pixels.height//2',
  'assert all(channel < 8 for channel in pixels.pixel(x,y))',
  'print("Independent reader verified redaction pixels and that the secret was absent from the text layer.")'
].join('\n'),[source,output]);
process.stdout.write(validation);
const slide=await office.pdfTo([page],'pptx');
const slidePath=join(directory,'redacted.pptx');
await writeFile(slidePath,new Uint8Array(await slide.arrayBuffer()));
const packageCheck=imageBridge([
  'import sys, zipfile, xml.etree.ElementTree as et',
  'with zipfile.ZipFile(sys.argv[1]) as doc:',
  '    for name in doc.namelist():',
  '        if name.endswith((".xml", ".rels")): et.fromstring(doc.read(name))',
  '    for part in ("ppt/media/page1.png","ppt/slideMasters/slideMaster1.xml","ppt/slideLayouts/slideLayout1.xml"): assert part in doc.namelist()',
  'print("PowerPoint export package includes a real slide image, a layout, and a master.")'
].join('\n'),[slidePath]);
process.stdout.write(packageCheck);
pdf.deleteAsset(page.source);
