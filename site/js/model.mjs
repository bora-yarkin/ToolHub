export const extension = name => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

export const stem = name => extension(name) ? name.slice(0, name.lastIndexOf('.')) : name;

export const withExtension = (name, type) => extension(name) === type.toLowerCase()
  ? name : stem(name) + '.' + type;

export const isImage = type => ['png','jpg','jpeg','webp','bmp','gif','svg','avif','tif','tiff','heic'].includes(type);

export function id() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),part=>part.toString(16).padStart(2,'0')).join('');
}

export function reorder(items, moving, anchor, after, key = item => item.id) {
  if (moving === anchor) return items;
  const current = items.find(item => key(item) === moving);
  const rest = items.filter(item => key(item) !== moving);
  const index = rest.findIndex(item => key(item) === anchor);
  if (!current || index < 0) return items;
  rest.splice(index + Number(after), 0, current);
  return rest;
}

export function splitAt(pages, value) {
  if (!value.trim()) return pages.map(page => [page]);
  const points = [...new Set(value.split(',').map(chunk => Number(chunk.trim())))].sort((a,b) => a-b);
  if (points.some(point => !Number.isInteger(point) || point < 1 || point >= pages.length)) {
    throw new Error('Enter comma-separated page numbers before the last page.');
  }
  const bounds = [0, ...points, pages.length];
  return bounds.slice(0,-1).map((start,index) => pages.slice(start,bounds[index+1]));
}

export function uniqueZipNames(names) {
  const used = new Set();
  return names.map(name => {
    const safe = name.replaceAll('/', '∕').replaceAll('\\', '∖').replace(/[\x00-\x1f]/g, '');
    if (!safe || safe === '.' || safe === '..') throw new Error('Choose a valid filename.');
    let candidate = safe;
    let count = 2;
    const suffix = extension(safe) ? safe.slice(safe.lastIndexOf('.')) : '';
    while (used.has(candidate.toLocaleLowerCase('en-US'))) {
      candidate = stem(safe) + ' (' + count + ')' + suffix;
      count++;
    }
    used.add(candidate.toLocaleLowerCase('en-US'));
    return candidate;
  });
}

export function updatePositions(items, moving, anchor, after) {
  const order = reorder(items, moving, anchor, after, item => item.id);
  return order.map((item,index) => ({
    id: item.id,
    x: items[index].left - item.left,
    y: items[index].top - item.top
  }));
}

export function gridCells(width,height,rows,columns,keepRemainders) {
  if (![width,height,rows,columns].every(Number.isInteger) || rows<1 || columns<1 || rows>height || columns>width || rows*columns>400) {
    throw new Error('Choose up to 400 cells that fit within the image.');
  }
  const cellWidth = Math.floor(width/columns);
  const cellHeight = Math.floor(height/rows);
  return Array.from({length:rows*columns},(_,index)=>{
    const row = Math.floor(index/columns), column = index%columns;
    return {x:column*cellWidth,y:row*cellHeight,
      width:keepRemainders && column===columns-1 ? width-column*cellWidth : cellWidth,
      height:keepRemainders && row===rows-1 ? height-row*cellHeight : cellHeight};
  });
}
