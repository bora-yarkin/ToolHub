import {asBlob,canvasBlob,plainPageText,renderPage} from './pdf.mjs';
import {picture} from './image.mjs';
import {extension} from './model.mjs';

const textDecoder = new TextDecoder();
const converter = new DOMParser();
const xml = value => String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[char]);
const NS = 'http://schemas.openxmlformats.org';
const REL = NS+'/officeDocument/2006/relationships/';
const PACKAGE = NS+'/package/2006/relationships';
const CONTENT = NS+'/package/2006/content-types';
const WORD = NS+'/wordprocessingml/2006/main';
const SHEET = NS+'/spreadsheetml/2006/main';
const PRESENTATION = NS+'/presentationml/2006/main';
const DRAW = NS+'/drawingml/2006/main';

function parsed(text,kind='application/xml') {
  const value = converter.parseFromString(text,kind);
  if (kind!=='text/html' && value.querySelector('parsererror')) throw new Error('This document contains invalid XML.');
  return value;
}

function htmlBlocks(text) {
  const html = parsed(text,'text/html');
  html.querySelectorAll('script,style,template,noscript,iframe,object,svg,video,audio').forEach(element=>element.remove());
  const result = [];
  function collect(element) {
    const name = element.localName;
    if (name==='tr') result.push({text:Array.from(element.cells).map(cell=>cell.textContent.trim()).join('  |  '),table:true});
    else if (/^h[1-6]$|^p$|^li$|^pre$|^blockquote$/.test(name)) result.push({text:element.textContent.trim(),size:/^h/.test(name)?17:11,bold:/^h/.test(name)});
    else for (const child of element.childNodes) {
      if (child.nodeType===1) collect(child);
      else if (child.nodeType===3 && child.textContent.trim()) result.push({text:child.textContent.trim()});
    }
  }
  collect(html.body);
  return result;
}

export async function blocksFrom(blob,type) {
  const text = textDecoder.decode(await blob.arrayBuffer());
  if (type==='html'||type==='htm') return htmlBlocks(text);
  return text.split(/\r?\n/).map(line=>{
    if (type!=='md' && type!=='markdown') return {text:line};
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    return heading ? {text:heading[2],size:heading[1].length===1?21:16,bold:true} :
      {text:line.replace(/^\s*[-*]\s+/,'• ').replace(/[*_](.+?)[*_]/g,'$1')};
  });
}

export async function imagePDF(blob) {
  const {PDFDocument} = globalThis.PDFLib;
  const pdf = await PDFDocument.create();
  const image = await picture(blob);
  try {
    const element = document.createElement('canvas');
    const ratio = Math.min(1,Math.sqrt(28000000/(image.width*image.height)));
    element.width = Math.ceil(image.width*ratio);
    element.height = Math.ceil(image.height*ratio);
    element.getContext('2d').drawImage(image,0,0,element.width,element.height);
    const embedded = await pdf.embedPng(await (await canvasBlob(element)).arrayBuffer());
    const page = pdf.addPage([embedded.width,embedded.height]);
    page.drawImage(embedded,{x:0,y:0,width:embedded.width,height:embedded.height});
    return asBlob(await pdf.save());
  } finally { image.close?.(); }
}

function ttfTables(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16 = at=>view.getUint16(at);
  const s16 = at=>view.getInt16(at);
  const u32 = at=>view.getUint32(at);
  const tables = {};
  for (let i=0;i<u16(4);i++) {
    const at=12+i*16;
    const name=String.fromCharCode(...bytes.subarray(at,at+4));
    tables[name]=u32(at+8);
  }
  const location=tables.cmap;
  const choices=Array.from({length:u16(location+2)},(_,i)=>{
    const base=location+4+i*8;
    const at=location+u32(base+4);
    return {at,format:u16(at),platform:u16(base)};
  });
  const best=choices.find(x=>x.format===12 && x.platform===3)||choices.find(x=>x.format===12)||choices.find(x=>x.format===4);
  const glyph=code=>{
    if (best.format===12) {
      let low=0,high=u32(best.at+12)-1;
      while (low<=high) {
        const mid=(low+high)>>1, row=best.at+16+mid*12;
        if (u32(row)>code) high=mid-1;
        else if (u32(row+4)<code) low=mid+1;
        else return u32(row+8)+code-u32(row);
      }
      return 0;
    }
    const n=u16(best.at+6)/2,ends=best.at+14,starts=ends+2*n+2,delta=starts+2*n,offset=delta+2*n;
    for (let i=0;i<n;i++) if (code<=u16(ends+2*i)&&code>=u16(starts+2*i)) {
      const slot=offset+2*i,range=u16(slot);
      return range ? (u16(slot+range+2*(code-u16(starts+2*i)))+s16(delta+2*i))&65535 : (code+s16(delta+2*i))&65535;
    }
    return 0;
  };
  const em=u16(tables.head+18);
  const metrics=u16(tables.hhea+34);
  return {glyph,width:g=>Math.round(u16(tables.hmtx+Math.min(g,metrics-1)*4)*1000/em)};
}

let ttf;
export async function embedTextFont(pdf,blocks) {
  const {PDFName,PDFHexString,PDFArray,PDFNumber} = globalThis.PDFLib;
  ttf ||= new Uint8Array(await (await fetch(new URL('../vendor/NotoSans-Regular.ttf', import.meta.url))).arrayBuffer());
  const info = ttfTables(ttf);
  const chars = [...new Set(blocks.flatMap(block=>[...block.text]))];
  const mapping = new Map(chars.map((char,index)=>[char,{cid:index+1,gid:info.glyph(char.codePointAt(0))}]));
  const context = pdf.context;
  const fontFile = context.register(context.flateStream(ttf,{Length1:ttf.length}));
  const descriptor = context.register(context.obj({Type:'FontDescriptor',FontName:'NotoSans',Flags:32,
    FontBBox:[-620,-390,2800,1400],ItalicAngle:0,Ascent:1069,Descent:-293,CapHeight:714,StemV:80,FontFile2:fontFile}));
  const map = new Uint8Array((mapping.size+1)*2);
  const widths = PDFArray.withContext(context);
  widths.push(PDFNumber.of(1));
  const list = PDFArray.withContext(context);
  for (const {cid,gid} of mapping.values()) {
    map[cid*2]=gid>>8; map[cid*2+1]=gid&255;
    list.push(PDFNumber.of(info.width(gid)));
  }
  widths.push(list);
  const cmap = context.register(context.flateStream(map));
  const descendant = context.register(context.obj({Type:'Font',Subtype:'CIDFontType2',BaseFont:'NotoSans',
    CIDSystemInfo:{Registry:globalThis.PDFLib.PDFString.of('Adobe'),Ordering:globalThis.PDFLib.PDFString.of('Identity'),Supplement:0},
    FontDescriptor:descriptor,CIDToGIDMap:cmap,W:widths}));
  const pad = word=>word.toString(16).padStart(4,'0');
  const items = [...mapping].map(([char,{cid}])=>{
    const units=Array.from({length:char.length},(_,i)=>pad(char.charCodeAt(i))).join('');
    return '<'+pad(cid)+'> <'+units+'>';
  });
  const rows = [];
  for(let i=0;i<items.length;i+=100) {
    const group=items.slice(i,i+100);
    rows.push(group.length+' beginbfchar\n'+group.join('\n')+'\nendbfchar');
  }
  const unicode = context.register(context.flateStream('/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n'+rows.join('\n')+'\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend'));
  const ref=context.register(context.obj({Type:'Font',Subtype:'Type0',BaseFont:'NotoSans',Encoding:'Identity-H',DescendantFonts:[descendant],ToUnicode:unicode}));
  return {
    add:page=>page.node.newFontDictionary('NotoSans',ref),
    measure:(word,size)=>[...word].reduce((sum,char)=>sum+info.width(mapping.get(char)?.gid||0),0)*size/1000,
    encode:word=>PDFHexString.of([...word].map(char=>pad(mapping.get(char)?.cid||0)).join(''))
  };
}

export async function textPDF(blocks) {
  const {PDFDocument,beginText,endText,setFontAndSize,moveText,showText} = globalThis.PDFLib;
  const pdf = await PDFDocument.create();
  const normalized = blocks.map(block=>({...block,text:block.text.replaceAll('\t','    ')}));
  const font = await embedTextFont(pdf,normalized);
  let page, fontKey, y;
  const create = ()=>{
    page=pdf.addPage([595.28,841.89]);
    fontKey=font.add(page);
    y=794;
  };
  create();
  for (const block of normalized) {
    if (block.breakBefore&&y!==794) create();
    const size=block.size||11;
    let current = '';
    const lines=[];
    for (const word of block.text.split(' ')) {
      if (current && font.measure(current+' '+word,size)>495) {
        lines.push(current);
        current=word;
      } else current += (current?' ':'')+word;
    }
    lines.push(current);
    for (const line of lines) {
      if (y<47) create();
      if (line) page.pushOperators(beginText(),setFontAndSize(fontKey,size),moveText(49,y),showText(font.encode(line)),endText());
      y-=size*1.45;
    }
    y-=block.table?1:4;
  }
  return asBlob(await pdf.save());
}

function zipSetup(zip,main,contentType) {
  zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="'+CONTENT+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+contentType+'</Types>');
  zip.file('_rels/.rels',relationships([{id:'rId1',type:'officeDocument',target:main}]));
}

function relationships(entries) {
  return '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="'+PACKAGE+'">'+entries.map(({id,type,target})=>'<Relationship Id="'+id+'" Type="'+REL+type+'" Target="'+target+'"/>').join('')+'</Relationships>';
}

function override(part,type) {
  return '<Override PartName="/'+part+'" ContentType="application/vnd.openxmlformats-officedocument.'+type+'+xml"/>';
}

function columnName(index) {
  let number=index+1, label='';
  while(number) {
    number--;
    label=String.fromCharCode(65+number%26)+label;
    number=Math.floor(number/26);
  }
  return label;
}
async function excel(pages) {
  const zip = new globalThis.JSZip();
  const notes = [];
  for (const page of pages) notes.push(await plainPageText(page));
  const custom = override('xl/workbook.xml','spreadsheetml.sheet.main')+notes.map((_,i)=>override('xl/worksheets/sheet'+(i+1)+'.xml','spreadsheetml.worksheet')).join('');
  zipSetup(zip,'xl/workbook.xml',custom);
  zip.file('xl/workbook.xml','<workbook xmlns="'+SHEET+'" xmlns:r="'+REL.slice(0,-1)+'"><sheets>'+notes.map((_,i)=>'<sheet name="Page '+(i+1)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels',relationships(notes.map((_,i)=>({id:'rId'+(i+1),type:'worksheet',target:'worksheets/sheet'+(i+1)+'.xml'}))));
  for (const [i,note] of notes.entries()) {
    const rows=note.split('\n').map((line,index)=>'<row r="'+(index+1)+'">'+line.split(/\t+|\s{2,}|\s+\|\s+/).map((cell,col)=>'<c r="'+columnName(col)+(index+1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(cell)+'</t></is></c>').join('')+'</row>').join('');
    zip.file('xl/worksheets/sheet'+(i+1)+'.xml','<worksheet xmlns="'+SHEET+'"><sheetData>'+rows+'</sheetData></worksheet>');
  }
  return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

async function powerpoint(pages) {
  const zip = new globalThis.JSZip();
  const custom = override('ppt/presentation.xml','presentationml.presentation.main')+
    override('ppt/slideMasters/slideMaster1.xml','presentationml.slideMaster')+
    override('ppt/slideLayouts/slideLayout1.xml','presentationml.slideLayout')+
    pages.map((_,i)=>override('ppt/slides/slide'+(i+1)+'.xml','presentationml.slide')).join('')+
    '<Default Extension="png" ContentType="image/png"/>';
  zipSetup(zip,'ppt/presentation.xml',custom);
  const ns=' xmlns:p="'+PRESENTATION+'" xmlns:a="'+DRAW+'" xmlns:r="'+REL.slice(0,-1)+'"';
  const emptyTree='<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>';
  zip.file('ppt/slideMasters/slideMaster1.xml','<p:sldMaster'+ns+'>'+emptyTree+
    '<p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/>'+
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>');
  zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels',relationships([{id:'rId1',type:'slideLayout',target:'../slideLayouts/slideLayout1.xml'}]));
  zip.file('ppt/slideLayouts/slideLayout1.xml','<p:sldLayout'+ns+' type="blank">'+emptyTree+'<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>');
  zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels',relationships([{id:'rId1',type:'slideMaster',target:'../slideMasters/slideMaster1.xml'}]));
  zip.file('ppt/presentation.xml','<p:presentation'+ns+'><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="master1"/></p:sldMasterIdLst><p:sldIdLst>'+
    pages.map((_,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+(i+1)+'"/>').join('')+
    '</p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>');
  zip.file('ppt/_rels/presentation.xml.rels',relationships([{id:'master1',type:'slideMaster',target:'slideMasters/slideMaster1.xml'},...pages.map((_,i)=>({id:'rId'+(i+1),type:'slide',target:'slides/slide'+(i+1)+'.xml'}))]));
  for (const [i,page] of pages.entries()) {
    const image=await renderPage(page,{width:1200,rotation:true});
    const scale=Math.min(9144000/image.width,6858000/image.height);
    const w=Math.round(image.width*scale),h=Math.round(image.height*scale);
    const x=Math.round((9144000-w)/2), y=Math.round((6858000-h)/2);
    zip.file('ppt/media/page'+(i+1)+'.png',await (await canvasBlob(image)).arrayBuffer());
    zip.file('ppt/slides/_rels/slide'+(i+1)+'.xml.rels',relationships([{id:'rId1',type:'image',target:'../media/page'+(i+1)+'.png'},{id:'layout1',type:'slideLayout',target:'../slideLayouts/slideLayout1.xml'}]));
    zip.file('ppt/slides/slide'+(i+1)+'.xml','<p:sld xmlns:p="'+PRESENTATION+'" xmlns:a="'+DRAW+'" xmlns:r="'+REL.slice(0,-1)+'"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:pic><p:nvPicPr><p:cNvPr id="2" name="Page"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld></p:sld>');
  }
  return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.presentationml.presentation'});
}

export async function pdfTo(pages,type) {
  if(type==='xlsx') return excel(pages);
  if(type==='pptx') return powerpoint(pages);
  const notes = [];
  for(const page of pages) notes.push(await plainPageText(page));
  if(type==='docx') {
    const zip=new globalThis.JSZip();
    zipSetup(zip,'word/document.xml',override('word/document.xml','wordprocessingml.document.main'));
    const result=notes.map(note=>note.split('\n').map(line=>'<w:p><w:r><w:t xml:space="preserve">'+xml(line)+'</w:t></w:r></w:p>').join(''));
    const divider='<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    zip.file('word/document.xml','<w:document xmlns:w="'+WORD+'"><w:body>'+result.join(divider)+'<w:sectPr/></w:body></w:document>');
    return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  }
  if(type==='html') return asBlob('<!doctype html><meta charset="utf-8">'+notes.map(note=>'<section><pre>'+xml(note)+'</pre></section>').join('\n'),'text/html;charset=utf-8');
  return asBlob(notes.join(type==='md'?'\n\n---\n\n':'\n\f\n'),'text/plain;charset=utf-8');
}
