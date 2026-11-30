const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {gunzipSync}=require('node:zlib');
const {join}=require('node:path');

async function main() {
  const path=join(__dirname,'../site/vendor');
  const initialize=require(join(path,'tesseract-core.wasm.js'));
  const module=await initialize({print:()=>{},printErr:()=>{}});
  const label=process.argv[2];
  if(!label) throw new Error('Pass a PNG fixture with the words TEST DOKUMENT.');
  const language=gunzipSync(await readFile(join(path,'deu.traineddata.gz')));
  module.FS.writeFile('/deu.traineddata',language);
  const api=new module.TessBaseAPI();
  assert.equal(api.Init('/','deu',1),0,'Load a real German language model');
  module.FS.writeFile('/input',await readFile(label));
  assert.equal(api.SetImageFile(1,0),0,'Decode the fixture image');
  assert.equal(api.Recognize(null),0);
  assert.match(api.GetUTF8Text(),/TEST DOKUMENT/);
  assert.match(api.GetHOCRText(0),/ocrx_word/);
  api.End();
  module.destroy(api);
  console.log('Recognized text and word rectangles from an actual PNG using the bundled WASM and language data.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
