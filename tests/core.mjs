import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const require=createRequire(import.meta.url);
globalThis.PDFLib=require('../site/vendor/pdf-lib.js');
globalThis.JSZip=require('../site/vendor/jszip.js');
globalThis.DOMMatrix=class {};
globalThis.DOMParser=class {};
const originalFetch=globalThis.fetch;
globalThis.fetch=(input,options)=>{
  if(input instanceof URL && input.protocol==='file:') return readFile(input).then(bytes=>new Response(bytes));
  return originalFetch(input,options);
};

const model=await import('../site/js/model.mjs');
const pdf=await import('../site/js/pdf.mjs');
const office=await import('../site/js/office.mjs');
const encryption=await import('../site/js/security.mjs');
encryption.initEncryption();

assert.equal(model.withExtension('Kasım Faturası.PDF','pdf'),'Kasım Faturası.PDF');
assert.equal(model.withExtension('2026 Kasım Faturası.docx','pdf'),'2026 Kasım Faturası.pdf');
assert.deepEqual(model.uniqueZipNames(['My file.pdf','My file.pdf','MY FILE.pdf']),['My file.pdf','My file (2).pdf','MY FILE (3).pdf']);
const items=[{id:1,left:0,top:0},{id:2,left:0,top:40},{id:3,left:0,top:80}];
assert.deepEqual(model.reorder(items,3,1,false).map(item=>item.id),[3,1,2]);
assert.deepEqual(model.updatePositions(items,3,1,false),[{id:3,x:0,y:-80},{id:1,x:0,y:40},{id:2,x:0,y:40}]);
assert.deepEqual(model.splitAt([1,2,3,4,5],'2, 4'),[[1,2],[3,4],[5]]);
assert.throws(()=>model.splitAt([1,2],'2'));
assert.deepEqual(model.gridCells(7,5,2,2,true),[
  {x:0,y:0,width:3,height:2},{x:3,y:0,width:4,height:2},
  {x:0,y:2,width:3,height:3},{x:3,y:2,width:4,height:3}
]);
assert.equal(model.gridCells(7,5,2,2,false).at(-1).width,3);
assert.throws(()=>model.gridCells(3,3,1,4,true));

const original=await PDFLib.PDFDocument.create();
const regular=await original.embedFont(PDFLib.StandardFonts.Helvetica);
for (const [index,label] of ['First document','Confidential project Cedar','Last page'].entries()) {
  original.addPage([400,600]).drawText(label,{font:regular,size:16,x:40,y:420-index*20});
}
const file=new Blob([await original.save()]);
const pages=await pdf.addPDF(file);
assert.equal(pages.length,3);
assert.match(await pdf.plainPageText(pages[1]),/project Cedar/);
assert.equal((await pdf.findText(pages[1],'project Cedar')).length,1);
assert.equal((await pdf.findText(pages[0],'project Cedar')).length,0);
const ordered=[pages[2],pages[0],pages[1]];
ordered[0].rotation=90;
const materialized=await pdf.materializePDF(ordered,{bookmarks:[{name:'Source with spaces',index:1}]});
assert.equal(materialized.getPage(0).getRotation().angle,90);
assert.ok(materialized.catalog.get(PDFLib.PDFName.of('Outlines')));
const bytes=await materialized.save();
const reopened=await pdf.addPDF(new Blob([bytes]));
assert.match(await pdf.plainPageText(reopened[0]),/Last page/);

const unicode=await office.textPDF([{text:'2026 Kasım Faturası — Çağrı Şirketi'},{text:'Düsseldorf 3.400,00 €'}]);
const unicodePages=await pdf.addPDF(unicode);
assert.match(await pdf.plainPageText(unicodePages[0]),/Kasım Faturası — Çağrı Şirketi/);
const markdown=await office.blocksFrom(new Blob(['# Office move plan\n\n- A list item']),'md');
assert.equal(markdown[0].text,'Office move plan');
assert.equal(markdown[2].text,'• A list item');
const officeExports=[];
for(const [type,expected] of [['docx','word/document.xml'],['xlsx','xl/workbook.xml']]) {
  const blob=await office.pdfTo(pages,type);
  const zip=await JSZip.loadAsync(await blob.arrayBuffer());
  assert.ok(zip.file(expected));
  officeExports.push([type,await blob.arrayBuffer()]);
}
const html=await office.pdfTo(pages,'html');
assert.match(await html.text(),/Confidential project Cedar/);

const protectedBytes=await encryption.protect(bytes,'Büro password 2026');
const unlocked=await encryption.unlockOriginal(protectedBytes,'Büro password 2026');
assert.equal((await PDFLib.PDFDocument.load(unlocked)).getPageCount(),3);
await assert.rejects(()=>encryption.unlockOriginal(protectedBytes,'wrong-password'),/Wrong password/);
const passwordPages=await pdf.addPDF(new Blob([protectedBytes]),async()=> 'Büro password 2026');
assert.equal(passwordPages.length,3);

const fixtureFolder=await mkdtemp(join(tmpdir(),'toolhub-real-files-'));
await writeFile(join(fixtureFolder,'protected.pdf'),protectedBytes);
for(const [ext,bytes] of officeExports) await writeFile(join(fixtureFolder,'converted.'+ext),new Uint8Array(bytes));
await writeFile(join(fixtureFolder,'unicode.pdf'),new Uint8Array(await unicode.arrayBuffer()));
const fixturePython=process.env.TOOLHUB_FIXTURE_PYTHON;
if(fixturePython) {
  const verification=spawnSync(fixturePython,['-c',[
    'import pymupdf as fitz, pathlib, sys',
    'from docx import Document',
    'from openpyxl import load_workbook',
    'path = pathlib.Path(sys.argv[1])',
    'encrypted = fitz.open(path / "protected.pdf")',
    'assert encrypted.needs_pass and not encrypted.authenticate("wrong-password")',
    'assert encrypted.authenticate("Büro password 2026") and encrypted.page_count == 3',
    'assert "Last page" in encrypted[0].get_text()',
    'assert "AES" in encrypted.metadata["encryption"] and "256" in encrypted.metadata["encryption"]',
    'assert "Çağrı Şirketi" in fitz.open(path / "unicode.pdf")[0].get_text()',
    'assert any("First document" in p.text for p in Document(path / "converted.docx").paragraphs)',
    'assert load_workbook(path / "converted.xlsx").active["A1"].value == "First document"',
    'print("Independent readers verified AES-256, Unicode, page content, DOCX and XLSX.")'
  ].join('\n'),fixtureFolder],{encoding:'utf-8'});
  assert.equal(verification.status,0,verification.stderr||verification.stdout);
  process.stdout.write(verification.stdout);
}
for(const key of pdf.assets.keys()) pdf.deleteAsset(key);
console.log('Verified filename preservation, ZIP collision handling, grid dimensions, live reorder offsets, PDF assembly and page rotation, text matching, Unicode conversion, Office package structure, and PDF encryption.');
