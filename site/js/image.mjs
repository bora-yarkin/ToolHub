import {canvas,canvasBlob} from './pdf.mjs';
import {gridCells} from './model.mjs';

export const imageMime = type => ({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'})[type] || 'image/png';

export async function picture(blob) {
  try { return await createImageBitmap(blob); }
  catch {
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } finally { URL.revokeObjectURL(url); }
  }
}

export function paintImage(context,image,x,y,width,height,{mode='Contain',background='Transparent',upscale=true}={}) {
  if (background!=='Transparent') {
    context.fillStyle = background;
    context.fillRect(x,y,width,height);
  } else context.clearRect(x,y,width,height);
  const ratio = mode==='Cover' ? Math.max(width/image.width,height/image.height)
    : Math.min(width/image.width,height/image.height,upscale?Infinity:1);
  const w = mode==='Stretch' ? width : image.width*ratio;
  const h = mode==='Stretch' ? height : image.height*ratio;
  context.save();
  context.beginPath();
  context.rect(x,y,width,height);
  context.clip();
  context.drawImage(image,x+(width-w)/2,y+(height-h)/2,w,h);
  context.restore();
}

function positive(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number<1 || number>16384) throw new Error('Enter whole dimensions between 1 and 16,384 pixels.');
  return number;
}

export async function resizeImage(blob,options) {
  const width = positive(options.width), height = positive(options.height);
  const image = await picture(blob);
  try {
    const target = canvas(width,height);
    paintImage(target.getContext('2d'),image,0,0,width,height,options);
    return await canvasBlob(target,imageMime(options.format),Number(options.quality)||.9);
  } finally { image.close?.(); }
}

export async function splitImage(blob,{rows,columns,keepRemainders}) {
  const image = await picture(blob);
  try {
    const tiles = [];
    const cells = gridCells(image.width,image.height,positive(rows),positive(columns),keepRemainders);
    for (const cell of cells) {
      const target = canvas(cell.width,cell.height);
      target.getContext('2d').drawImage(image,cell.x,cell.y,cell.width,cell.height,0,0,cell.width,cell.height);
      tiles.push(await canvasBlob(target));
    }
    return tiles;
  } finally { image.close?.(); }
}

export async function composeImages(blobs,options) {
  const rows = positive(options.rows), columns = positive(options.columns);
  if (rows*columns>400 || blobs.length>rows*columns) throw new Error('Set a grid with enough cells for all selected images.');
  const width = positive(options.width), height = positive(options.height);
  const target = canvas(columns*width,rows*height);
  const context = target.getContext('2d');
  if (options.background!=='Transparent') {
    context.fillStyle = options.background;
    context.fillRect(0,0,target.width,target.height);
  }
  for (const [index,blob] of blobs.entries()) {
    const image = await picture(blob);
    try { paintImage(context,image,(index%columns)*width,Math.floor(index/columns)*height,width,height,options); }
    finally { image.close?.(); }
  }
  return canvasBlob(target);
}
