import {configure,lock,unlockInPlace} from '../vendor/pdf-encrypt.mjs';

export function initEncryption() { configure(globalThis.PDFLib); }

export async function protect(bytes,password) {
  if (!password) return bytes;
  return lock(bytes,password,{algo:'aes256'});
}

export async function unlockOriginal(bytes,password) {
  const document = await globalThis.PDFLib.PDFDocument.load(bytes,{ignoreEncryption:true,updateMetadata:false,throwOnInvalidObject:true});
  await unlockInPlace(document,password);
  return document.save({useObjectStreams:false});
}
