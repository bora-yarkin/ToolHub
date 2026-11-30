const assert=require('node:assert/strict');
const {mkdtemp,readFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
const {chromium}=require(process.env.TOOLHUB_PLAYWRIGHT||'playwright');
const {PDFDocument,StandardFonts}=require('../site/vendor/pdf-lib.js');
const JSZip=require('../site/vendor/jszip.js');

const url=process.env.TOOLHUB_TEST_URL||'http://127.0.0.1:8766';

async function ready() {
  for(let attempt=0;attempt<40;attempt++) {
    if((await fetch(url).catch(()=>null))?.ok) return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error('Could not start ToolHub.');
}

async function fixture() {
  const pdf=await PDFDocument.create();
  const font=await pdf.embedFont(StandardFonts.Helvetica);
  for(const text of ['Office move plan','Project Cedar','End of packet']) {
    pdf.addPage([400,500]).drawText(text,{font,size:18,x:30,y:390});
  }
  return {name:'Office move plan.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())};
}


async function wordFixture(name,body) {
  const zip=new JSZip();
  zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>');
  return {name,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:await zip.generateAsync({type:'nodebuffer'})};
}

const paragraph=text=>'<w:p><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr><w:t>'+text+'</w:t></w:r></w:p>';

async function officeBatch() {
  const files=[];
  for(let index=0;index<10;index++) {
    const text=index===1?'Project Cedar office handover':'Office handover document '+(index+1);
    if(index%2) {
      files.push(await wordFixture('Handover '+(index+1)+'.docx',paragraph(text)));
    } else files.push({name:(index===0?'Kasım toplantı notları':'Meeting notes '+(index+1))+'.md',mimeType:'text/markdown',buffer:Buffer.from('# '+text)});
  }
  return files;
}

const button=(page,name)=>page.getByRole('button',{name,exact:true});
const chooseTab=(page,name)=>page.getByRole('tab',{name,exact:true}).click();
const drawer=page=>page.locator('[data-drawer]');
const readyStatus=(page,text)=>page.locator('[data-status]').getByText(text,{exact:true}).waitFor();
async function exportFile(page,folder,name,action='Download file') {
  await page.locator('.hub-top').getByRole('button',{name:'Export',exact:true}).click();
  const download=page.waitForEvent('download');
  await button(page,action).click();
  const exported=await download;
  assert.equal(exported.suggestedFilename(),name);
  const path=join(folder,name);
  await exported.saveAs(path);
  return path;
}

function inspectPDF(path,expected) {
  const python=process.env.TOOLHUB_FIXTURE_PYTHON;
  if(!python) return;
  const result=spawnSync(python,['-c',[
    'import json, pymupdf, sys',
    'doc = pymupdf.open(sys.argv[1])',
    'expect = json.loads(sys.argv[2])',
    'if expect.get("password"):',
    '    assert doc.needs_pass and not doc.authenticate("wrong-password")',
    '    assert doc.authenticate(expect["password"])',
    '    assert "AES" in doc.metadata["encryption"] and "256" in doc.metadata["encryption"]',
    'assert doc.page_count == expect["pages"]',
    'text = "\\n".join(page.get_text() for page in doc)',
    'for token in expect.get("contains", []): assert token in text, (token, text)',
    'for token in expect.get("excludes", []): assert token not in text, (token, text)',
    'if expect.get("producer"): assert expect["producer"] in doc.metadata["producer"]',
    'if expect.get("row"):',
    '    row = [doc[0].search_for(cell)[0] for cell in expect["row"]]',
    '    assert abs(row[0].y0-row[1].y0) < 3 and row[1].x0-row[0].x0 > 125, row',
    '    assert len(doc[0].get_drawings()) >= 5',
    'if expect.get("first"): assert expect["first"] in doc[0].get_text(), doc[0].get_text()',
    'if expect.get("blackout"):',
    '    number, x, y = expect["blackout"]',
    '    pixels = doc[number-1].get_pixmap(clip=pymupdf.Rect(x, y, x+2, y+2), alpha=False)',
    '    assert pixels.samples and max(pixels.samples) < 8, tuple(pixels.samples[:12])'
  ].join('\n'),path,JSON.stringify(expected)],{encoding:'utf-8'});
  assert.equal(result.status,0,result.stderr||result.stdout);
}

async function officeTableWorkflow(page,folder) {
  await page.goto(url);
  await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
  const borders=['top','bottom','left','right','insideH','insideV'].map(edge=>'<w:'+edge+' w:val="single" w:sz="8" w:color="224488"/>').join('');
  const cell=(text,properties='')=>'<w:tc><w:tcPr>'+properties+'</w:tcPr>'+paragraph(text)+'</w:tc>';
  const title=cell('Merged table heading','<w:tcW w:w="7800" w:type="dxa"/><w:gridSpan w:val="2"/><w:shd w:fill="DDEEFF"/>');
  const columns=['Description','Geprüft: görüşme'].map(text=>cell(text,'<w:tcW w:w="3900" w:type="dxa"/>')).join('');
  const table='<w:tbl><w:tblPr><w:tblW w:w="7800" w:type="dxa"/><w:tblBorders>'+borders+'</w:tblBorders></w:tblPr>'+
    '<w:tblGrid><w:gridCol w:w="3900"/><w:gridCol w:w="3900"/></w:tblGrid><w:tr>'+title+'</w:tr><w:tr>'+columns+'</w:tr></w:tbl>';
  const breakPage='<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  await page.locator('[data-picker]').setInputFiles(await wordFixture('Bilingual table.docx',paragraph('Original office layout')+table+breakPage+paragraph('Second page')));
  await readyStatus(page,'Opened 1 file');
  await page.locator('.hub-document canvas').first().waitFor({timeout:60000});
  await button(page,'Bilingual table.docx').waitFor();
  assert.equal(await page.locator('[data-document-page]').count(),2);
  await chooseTab(page,'Convert');
  await button(page,'Convert').click();
  await button(page,'Convert 1 file').click();
  await page.locator('[data-status]').getByText('Converted 1 file',{exact:true}).waitFor({timeout:60000});
  const path=await exportFile(page,folder,'Bilingual table.pdf');
  inspectPDF(path,{pages:2,row:['Description','Geprüft: görüşme'],
    contains:['Merged table heading','Second page'],excludes:['|']});
}

async function batchWorkflow(page,folder) {
  await page.goto(url);
  await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
  await page.locator('[data-picker]').setInputFiles(await officeBatch());
  await readyStatus(page,'Opened 10 files');
  await chooseTab(page,'Convert');
  await button(page,'Convert').click();
  const converter=page.getByRole('dialog',{name:'Convert files',exact:true});
  await converter.waitFor();
  assert.equal(await converter.getByRole('list',{name:'Selected files'}).getByRole('listitem').count(),10);
  assert.equal(await converter.getByRole('radio',{name:'PDF',exact:true}).isChecked(),true);
  assert.equal(await converter.getByText('Kasım toplantı notları.pdf',{exact:true}).count(),1);
  await converter.getByRole('button',{name:'Convert 10 files',exact:true}).click();
  await page.locator('[data-status]').getByText('Converted 10 files',{exact:true}).waitFor({timeout:60000});
  await page.getByRole('button',{name:'Kasım toplantı notları.pdf',exact:true}).waitFor();
  await chooseTab(page,'Review');
  await button(page,'Redact').click();
  await page.getByRole('searchbox',{name:'Find text',exact:true}).fill('Project Cedar');
  await button(page,'Find matches').click();
  await readyStatus(page,'1 match');
  await button(page,'Apply redactions').click();
  await readyStatus(page,'Redacted 1 match');
  await chooseTab(page,'Pages');
  await button(page,'Merge').click();
  const rows=page.locator('[data-drop-list="merge"] li');
  await rows.last().dragTo(rows.first(),{sourcePosition:{x:8,y:10},targetPosition:{x:7,y:2}});
  assert.match(await rows.first().innerText(),/Handover 10\.pdf/);
  await drawer(page).getByRole('button',{name:'Merge 10 files',exact:true}).click();
  await readyStatus(page,'Merged 10 files · 10 pages');
  const thumbs=page.locator('[data-page-check]');
  assert.equal(await thumbs.count(),10);
  await thumbs.last().check();
  await button(page,'Delete pages').click();
  await drawer(page).getByRole('button',{name:'Delete pages',exact:true}).click();
  await readyStatus(page,'Deleted 1 page');
  await chooseTab(page,'Export');
  await button(page,'Compress').click();
  await page.getByLabel('Compression',{exact:true}).selectOption('Balanced');
  await button(page,'Apply compression').click();
  await readyStatus(page,'Set balanced compression');
  await button(page,'Protect').click();
  await page.getByLabel('Password',{exact:true}).fill('batch-development-only-2026');
  await button(page,'Set AES-256 password').click();
  await readyStatus(page,'Set AES-256 password for 1 PDF');
  const merged=await exportFile(page,folder,'Merged document.pdf');
  inspectPDF(merged,{password:'batch-development-only-2026',pages:9,first:'Office handover document 10',excludes:['Project Cedar']});
}

async function conversionPopup(page,folder) {
  await page.goto(url);
  await page.locator('[data-picker]').setInputFiles(await fixture());
  await readyStatus(page,'Opened 1 file');
  await chooseTab(page,'Review');
  await button(page,'Find').click();
  const liveSearch=page.locator('[data-tool-dock]');
  await liveSearch.getByRole('searchbox',{name:'Find text'}).fill('p');
  await liveSearch.getByRole('button',{name:'Find matches'}).click();
  await readyStatus(page,'3 matches');
  await liveSearch.getByRole('button',{name:'Office move plan.pdf · p. 3',exact:true}).click();
  await page.locator('[data-docbar]').getByText('Page 3 of 3').waitFor();
  await chooseTab(page,'Pages');
  await page.getByRole('checkbox',{name:'Select page 2',exact:true}).check();
  await chooseTab(page,'Convert');
  await page.locator('.hub-document canvas').first().waitFor();
  const board=page.locator('[data-board]');
  const scroll=await board.evaluate(element=>{
    element.scrollTop=90;
    return element.scrollTop;
  });
  assert.ok(scroll>0);
  await button(page,'Convert').click();
  const converter=page.getByRole('dialog',{name:'Convert files',exact:true});
  const submit=converter.getByRole('button',{name:'Convert 1 file',exact:true});
  const range=converter.getByRole('textbox',{name:'Pages',exact:true});
  assert.equal(await range.inputValue(),'2');
  assert.equal(await submit.isDisabled(),true);
  await converter.getByText('PNG',{exact:true}).click();
  assert.equal(await converter.getByRole('radio',{name:'PNG',exact:true}).isChecked(),true);
  await range.fill('8');
  await converter.getByRole('alert').getByText('The page range is outside this document.').waitFor();
  assert.equal(await submit.isDisabled(),true);
  await page.keyboard.press('Escape');
  await converter.waitFor({state:'hidden'});
  assert.equal(await board.evaluate(element=>element.scrollTop),scroll);
  await button(page,'Convert').click();
  await converter.getByText('PNG',{exact:true}).click();
  await range.fill('2–3');
  await converter.getByText('2 PNG images',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:740});
  assert.equal(await converter.evaluate(element=>element.scrollWidth<=element.clientWidth),true);
  await page.setViewportSize({width:1280,height:720});
  await submit.click();
  await readyStatus(page,'Converted 1 file');
  const path=await exportFile(page,folder,'ToolHub files.zip','Download ZIP');
  const archive=await JSZip.loadAsync(await readFile(path));
  assert.deepEqual(Object.keys(archive.files),['Office move plan · Page 2.png','Office move plan · Page 3.png']);
}

async function imageWorkflow(page,folder) {
  const image=join(__dirname,'fixtures','ocr-deu.png');
  await page.goto(url);
  await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
  await page.locator('[data-picker]').setInputFiles(image);
  await readyStatus(page,'Opened 1 file');
  await page.locator('.hub-image').waitFor();
  await chooseTab(page,'Image');
  await button(page,'Resize').click();
  await page.getByLabel('Width (px)',{exact:true}).fill('320');
  await page.getByLabel('Height (px)',{exact:true}).fill('160');
  await button(page,'Resize images').click();
  await readyStatus(page,'Resized 1 image');
  const resized=await readFile(await exportFile(page,folder,'ocr-deu.png'));
  assert.equal(resized.readUInt32BE(16),320);
  assert.equal(resized.readUInt32BE(20),160);
  await chooseTab(page,'Image');
  await button(page,'Image grid').click();
  await page.getByLabel('Operation',{exact:true}).selectOption('Split into tiles');
  await button(page,'Apply grid').click();
  await readyStatus(page,'Created 4 images');
  const archive=await JSZip.loadAsync(await readFile(await exportFile(page,folder,'ToolHub files.zip','Download ZIP')));
  const names=Object.keys(archive.files);
  assert.deepEqual(names,['ocr-deu · Tile 01.png','ocr-deu · Tile 02.png','ocr-deu · Tile 03.png','ocr-deu · Tile 04.png']);
  for(const name of names) {
    const tile=await archive.file(name).async('nodebuffer');
    assert.equal(tile.readUInt32BE(16),160);
    assert.equal(tile.readUInt32BE(20),80);
  }

  await page.goto(url);
  await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
  await page.locator('[data-picker]').setInputFiles(image);
  await readyStatus(page,'Opened 1 file');
  await chooseTab(page,'Review');
  await button(page,'OCR').click();
  await button(page,'Run OCR').click();
  await readyStatus(page,'Ran OCR on 1 file');
  const recognized=await exportFile(page,folder,'ocr-deu.pdf');
  inspectPDF(recognized,{pages:1,contains:['TEST','DOKUMENT']});
}

async function nativeOfficeWorkflow(page,folder) {
  await page.goto(url);
  const editor=page.frameLocator('iframe[title="ONLYOFFICE document editor"]').frameLocator('iframe[name="frameEditor"]');
  const waitForEditor=()=>page.waitForFunction(()=>document.querySelector('[data-office-save]')?.disabled===false,null,{timeout:60000});
  const save=async name=>{
    await button(page,'Save and close').click();
    await readyStatus(page,'Saved '+name+' from Office');
    return exportFile(page,folder,name);
  };
  const create=async format=>{
    await button(page,'New file').click();
    await page.getByLabel('Format',{exact:true}).selectOption(format);
    await button(page,'Create').click();
    await waitForEditor();
  };
  await page.locator('[data-picker]').setInputFiles(await wordFixture('Office notes.docx',paragraph('Original paragraph')));
  await button(page,'Office notes.docx').click({button:'right'});
  await button(page,'Open in Office').click();
  await waitForEditor();
  await editor.locator('#area_id').focus();
  await page.keyboard.insertText('Edited in Office ');
  const document=await JSZip.loadAsync(await readFile(await save('Office notes.docx')));
  const xml=await document.file('word/document.xml').async('text');
  assert.match(xml.replace(/<[^>]+>/g,''),/Edited in Office Original paragraph/);

  await create('Excel workbook');
  await page.mouse.click(95,222);
  await page.keyboard.type('=10+25');
  await page.keyboard.press('Enter');
  const workbook=await JSZip.loadAsync(await readFile(await save('Untitled workbook.xlsx')));
  assert.match(await workbook.file('xl/worksheets/sheet1.xml').async('text'),/<f[^>]*>10\+25<\/f>/);
  await chooseTab(page,'Convert');
  await button(page,'Convert').click();
  await button(page,'Convert 1 file').click();
  await readyStatus(page,'Converted 1 file');
  const workbookPDF=await exportFile(page,folder,'Untitled workbook.pdf');
  assert.equal((await PDFDocument.load(await readFile(workbookPDF))).getPageCount(),1);
  inspectPDF(workbookPDF,{pages:1,contains:['35']});

  await create('PowerPoint presentation');
  await editor.locator('#id-toolbar-btn-add-slide button').first().click();
  const slides=await JSZip.loadAsync(await readFile(await save('Untitled presentation.pptx')));
  assert.ok(slides.file('ppt/slides/slide2.xml'));

  await page.locator('[data-picker]').setInputFiles(await fixture());
  await button(page,'Office move plan.pdf').click({button:'right'});
  await button(page,'Open in Office').click();
  await waitForEditor();
  await editor.locator('.btn-header-pdf-mode').click();
  await editor.getByText('Editing',{exact:true}).last().click();
  await editor.locator('.btn-header-pdf-mode').getByText('Editing',{exact:true}).waitFor();
  await editor.locator('.slot-inspage:visible button').first().click();
  await editor.getByText(/^Page \d+ of 4$/).first().waitFor();
  const pdf=await save('Office move plan.pdf');
  assert.equal((await PDFDocument.load(await readFile(pdf))).getPageCount(),4);
  inspectPDF(pdf,{pages:4,contains:['Office move plan','Project Cedar','End of packet']});
}

async function delayedWordPreview(browser,folder) {
  const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:true});
  try {
    const page=await context.newPage();
    let delayed=false;
    await page.route('**/sdkjs/word/sdk-all.js',async route=>{
      const response=await route.fetch();
      const original=await response.text();
      const body=original.replace(/\.ContinueRecalculationLoop\(e\)\},10\)/g,'.ContinueRecalculationLoop(e)},60000)');
      delayed=body!==original;
      await route.fulfill({response,body});
    });
    const pageBreak='<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    const pageCount=75;
    const body=Array.from({length:pageCount},(_,i)=>paragraph('Delayed page '+(i+1))).join(pageBreak);
    await page.goto(url);
    await page.locator('[data-picker]').setInputFiles(await wordFixture('Delayed layout.docx',body));
    await page.locator('[data-office-preview-status]').getByText(/^Laying out document/).waitFor();
    await button(page,'Cancel preview').click();
    await page.getByRole('heading',{name:'Preview cancelled'}).waitFor();
    await button(page,'Delayed layout.docx').waitFor();
    await button(page,'Retry preview').click();
    await page.locator('.hub-document canvas').first().waitFor({timeout:15000});
    assert.ok(delayed);
    assert.equal(await page.locator('[data-document-page]').count(),pageCount);
    await chooseTab(page,'Convert');
    await button(page,'Convert').click();
    await button(page,'Convert 1 file').click();
    await readyStatus(page,'Converted 1 file');
    const pdf=await exportFile(page,folder,'Delayed layout.pdf');
    assert.equal((await PDFDocument.load(await readFile(pdf))).getPageCount(),pageCount);
    inspectPDF(pdf,{pages:pageCount,contains:['Delayed page 1','Delayed page '+pageCount]});
  } finally {
    await context.close();
  }
}

async function main() {
  const server=process.env.TOOLHUB_TEST_URL ? null :
    spawn(process.env.TOOLHUB_PYTHON||'python3',['server.py','--port','8766'],{stdio:'ignore',cwd:join(__dirname,'..')});
  let browser;
  try {
    await ready();
    const args=process.env.TOOLHUB_BROWSER_SINGLE_PROCESS==='1'
      ? ['--single-process','--in-process-gpu','--disable-gpu','--no-zygote'] : [];
    const launchOptions={headless:true,channel:process.env.TOOLHUB_BROWSER_CHANNEL||undefined,args};
    browser=await chromium.launch(launchOptions);
    const page=await browser.newPage({acceptDownloads:true,reducedMotion:'no-preference'});
    page.setDefaultTimeout(10000);
    const errors=[];
    const requests=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>requests.push([request.method(),request.url()]));
    await page.goto(url);
    await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
    await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    const glyphs=await page.locator('.hub-top-actions svg').evaluateAll(items=>items.map(icon=>{
      const bounds=icon.querySelector('use').getBBox();
      return icon.clientWidth>=18&&icon.clientWidth===icon.clientHeight&&bounds.width>0&&bounds.height>0;
    }));
    assert.deepEqual(glyphs,[true,true,true,true]);
    await page.locator('[data-picker]').setInputFiles(await fixture());
    await page.getByText('Opened 1 file',{exact:true}).waitFor();
    await page.locator('.hub-document canvas').first().waitFor();
    assert.equal(requests.some(([,address])=>address.includes('/vendor/onlyoffice-')),false);
    assert.equal(await page.locator('[data-document-page]').count(),3);
    assert.equal(await page.locator('[data-pages] [data-kind]').count(),3);
    const fileRow=page.locator('[data-files] [data-kind]').first();
    const pageRows=page.locator('[data-pages] [data-kind]');
    await fileRow.hover();
    const hoverAction=button(page,'Actions for Office move plan.pdf');
    assert.equal(await hoverAction.evaluate(element=>getComputedStyle(element).opacity),'1');
    await hoverAction.click();
    await page.locator('[data-context]').getByRole('button',{name:'Rename…',exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await pageRows.first().click({button:'right'});
    await page.locator('[data-context]').getByRole('button',{name:'Duplicate page',exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('tab',{name:'Pages',exact:true}).click();
    const moving=await pageRows.nth(2).boundingBox();
    const target=await pageRows.first().boundingBox();
    await page.mouse.move(moving.x+moving.width/2,moving.y+moving.height/2);
    await page.mouse.down();
    await page.mouse.move(target.x+28,target.y+20,{steps:12});
    await page.mouse.move(target.x+29,target.y+21);
    await page.waitForFunction(()=>{
      const firstRow=document.querySelector('[data-pages] [data-kind]');
      return parseFloat(firstRow.style.translate.split(' ')[1])>0&&getComputedStyle(firstRow).transitionProperty==='translate';
    });
    await page.mouse.up();
    await page.getByText('Reordered pages',{exact:true}).waitFor();
    await page.getByRole('tab',{name:'Review',exact:true}).click();
    await page.getByRole('button',{name:'Redact',exact:true}).click();
    await page.getByRole('searchbox',{name:'Find text',exact:true}).fill('Project Cedar');
    await page.getByRole('button',{name:'Find matches',exact:true}).click();
    await page.getByText('1 match',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Apply redactions',exact:true}).click();
    await page.getByText('Redacted 1 match',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Preview page 2',exact:true}).click();
    await page.locator('[data-run]').filter({hasText:'Office move plan'}).fill('Updated office plan');
    await readyStatus(page,'Edited page text');
    await page.getByRole('tab',{name:'Insert',exact:true}).click();
    await page.getByRole('button',{name:'Text box',exact:true}).click();
    const box=page.getByRole('textbox',{name:'Text box',exact:true});
    await box.fill('Revised office handover\nBring signed forms');
    await page.getByRole('tab',{name:'Text Box',exact:true}).waitFor();
    await page.getByRole('tab',{name:'Export',exact:true}).click();
    await page.getByRole('button',{name:'Protect',exact:true}).click();
    await page.getByLabel('Password',{exact:true}).fill('only-for-development-2026');
    await page.getByRole('button',{name:'Set AES-256 password',exact:true}).click();
    await page.getByText('Set AES-256 password for 1 PDF',{exact:true}).waitFor();
    await page.locator('.hub-top').getByRole('button',{name:'Export',exact:true}).click();
    const download=page.waitForEvent('download');
    await page.getByRole('button',{name:'Download file',exact:true}).click();
    const exported=await download;
    assert.equal(exported.suggestedFilename(),'Office move plan.pdf');
    const folder=await mkdtemp(join(tmpdir(),'toolhub-browser-'));
    const location=join(folder,'verified.pdf');
    await exported.saveAs(location);
    assert.match((await readFile(location)).toString('latin1'),/\/AESV3/);
    inspectPDF(location,{password:'only-for-development-2026',pages:3,first:'End of packet',
      contains:['Updated office plan','Revised office handover\nBring signed forms'],excludes:['Office move plan','Project Cedar'],blackout:[3,55,103]});
    console.log('PDF preview, context menus, page drag, redaction, existing text and text box edits, and encrypted download passed.');
    await batchWorkflow(page,folder);
    console.log('Ten DOCX/Markdown files converted, redacted, reordered, merged, compressed, protected, and exported.');
    await officeTableWorkflow(page,folder);
    console.log('ONLYOFFICE exported a merged, bordered DOCX table with aligned columns, Unicode text, and a page break.');
    await nativeOfficeWorkflow(page,folder);
    console.log('The native Office editors saved changes to a Word document, Excel workbook, PowerPoint presentation and PDF.');
    await conversionPopup(page,folder);
    console.log('Convert dialog verified selected files, format choices, checked pages, range validation, Escape, and named PNG exports.');
    await imageWorkflow(page,folder);
    console.log('Image resizing, grid tiling to ZIP, and searchable OCR export passed.');
    await page.context().setOffline(true);
    await page.reload();
    await page.locator('[data-picker]').setInputFiles(await wordFixture('Offline notes.docx',paragraph('Offline Office preview')));
    await page.locator('.hub-document canvas').first().waitFor({timeout:60000});
    await chooseTab(page,'Convert');
    await button(page,'Convert').click();
    await button(page,'Convert 1 file').click();
    await readyStatus(page,'Converted 1 file');
    await page.context().setOffline(false);
    console.log('The cached app reloaded, previewed, and converted a DOCX with the browser offline.');
    await page.reload();
    await page.getByRole('tab',{name:'Home',exact:true}).waitFor();
    assert.equal(await fileRow.count(),0);
    assert.equal(await pageRows.count(),0);
    assert.deepEqual(await page.evaluate(async()=>[localStorage.length,sessionStorage.length,(await indexedDB.databases()).length]),[0,0,0]);
    console.log('Reload cleared the workspace, and no localStorage, sessionStorage or IndexedDB entries were created.');
    assert.deepEqual(errors,[]);
    const origin=new URL(url).origin;
    const unexpected=requests.map(([method,address])=>({method,url:new URL(address)})).filter(({method,url})=>{
      if(url.protocol==='blob:') return url.origin!==origin;
      if(url.protocol==='data:') return false;
      return !['GET','HEAD'].includes(method)||url.origin!==origin||Boolean(url.search&&!url.pathname.startsWith('/vendor/onlyoffice-9.3/'));
    });
    assert.deepEqual(unexpected.map(({method,url})=>[method,url.origin,url.pathname.slice(0,120)]),[]);
    console.log('All observed HTTP requests were same-origin GET or HEAD requests for static resources.');
    await browser.close();
    browser=await chromium.launch(launchOptions);
    await delayedWordPreview(browser,folder);
    console.log('Word preview recovered from delayed layout timers. Cancellation, retry and PDF export passed.');
  } finally {
    await browser?.close();
    server?.kill();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
