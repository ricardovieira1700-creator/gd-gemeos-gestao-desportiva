import { readFile, writeFile } from "node:fs/promises";
import { deflateSync, inflateSync } from "node:zlib";

// Generate the installed app icons from the club's existing transparent crest.
const signature = Buffer.from([137,80,78,71,13,10,26,10]);
const source = await readFile(new URL("../public/gd-gemeos-logo.png", import.meta.url));
const chunks = [];
let width, height, depth, color;
for (let offset = 8; offset < source.length;) {
  const length = source.readUInt32BE(offset);
  const type = source.toString("ascii", offset + 4, offset + 8);
  const data = source.subarray(offset + 8, offset + 8 + length);
  if (type === "IHDR") {
    width = data.readUInt32BE(0); height = data.readUInt32BE(4);
    depth = data[8]; color = data[9];
    if (data[12] !== 0) throw new Error("Interlaced PNG is unsupported.");
  }
  if (type === "IDAT") chunks.push(data);
  offset += 12 + length;
}
if (depth !== 8 || color !== 6) throw new Error("Expected an 8-bit RGBA crest.");
const raw = inflateSync(Buffer.concat(chunks));
const stride = width * 4;
const pixels = Buffer.alloc(stride * height);
function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p-a), pb = Math.abs(p-b), pc = Math.abs(p-c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
for (let y = 0; y < height; y++) {
  const filter = raw[y * (stride + 1)];
  for (let x = 0; x < stride; x++) {
    const i = y * stride + x;
    const a = x >= 4 ? pixels[i-4] : 0;
    const b = y ? pixels[i-stride] : 0;
    const c = y && x >= 4 ? pixels[i-stride-4] : 0;
    const predictor = [0, a, b, (a+b) >>> 1, paeth(a,b,c)][filter];
    if (predictor === undefined) throw new Error("Invalid PNG filter.");
    pixels[i] = (raw[y*(stride+1)+1+x] + predictor) & 255;
  }
}
let left=width, top=height, right=0, bottom=0;
for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
  if (pixels[(y*width+x)*4+3] > 80) {
    left=Math.min(left,x); right=Math.max(right,x); top=Math.min(top,y); bottom=Math.max(bottom,y);
  }
}
if (right <= left || bottom <= top) throw new Error("Empty crest.");
const crcTable = Array.from({length:256}, (_, n) => {
  let c=n; for (let k=0;k<8;k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type, data) {
  const name=Buffer.from(type), body=Buffer.concat([name,data]);
  let crc=0xffffffff;
  for (const byte of body) crc=crcTable[(crc ^ byte)&255] ^ (crc >>> 8);
  const size=Buffer.alloc(4), end=Buffer.alloc(4);
  size.writeUInt32BE(data.length); end.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([size,body,end]);
}
function png(size, rgba) {
  const header=Buffer.alloc(13); header.writeUInt32BE(size,0); header.writeUInt32BE(size,4);
  header[8]=8; header[9]=6;
  const rows=Buffer.alloc(size*(size*4+1));
  for (let y=0;y<size;y++) rgba.copy(rows,y*(size*4+1)+1,y*size*4,(y+1)*size*4);
  return Buffer.concat([signature,chunk("IHDR",header),chunk("IDAT",deflateSync(rows,{level:9})),chunk("IEND",Buffer.alloc(0))]);
}
const span=Math.max(right-left+1,bottom-top+1);
function render(size) {
  const out=Buffer.alloc(size*size*4);
  // The crest stays within the central safe area of maskable launcher icons.
  const scale=size*.74/span, cx=(left+right)/2, cy=(top+bottom)/2;
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const i=(y*size+x)*4;
    const dx=(x-size/2)/size, dy=(y-size/2)/size;
    const light=Math.max(0,1-Math.hypot(dx+.2,dy+.3)*1.45);
    const bg=Math.round(15+13*light);
    const sx=(x-size/2)/scale+cx, sy=(y-size/2)/scale+cy;
    let alpha=0;
    // Area sampling keeps the fine lettering and linework clean at 192px.
    for (let yy=0;yy<3;yy++) for (let xx=0;xx<3;xx++) {
      const px=Math.floor(sx+(xx-1)/3/scale), py=Math.floor(sy+(yy-1)/3/scale);
      if (px>=0 && px<width && py>=0 && py<height) alpha+=pixels[(py*width+px)*4+3]/9;
    }
    const a=alpha/255;
    for (let c=0;c<3;c++) out[i+c]=Math.round(bg*(1-a)+250*a);
    out[i+3]=255;
  }
  return png(size,out);
}
// Safari pinned tabs use a single-colour, transparent vector silhouette.
const grid = 256, silhouette = [];
for (let y=0;y<grid;y++) {
  let start=-1;
  for (let x=0;x<=grid;x++) {
    const sx=Math.floor(left+(x+.5)*(right-left+1)/grid);
    const sy=Math.floor(top+(y+.5)*(bottom-top+1)/grid);
    const filled=x<grid && pixels[(sy*width+sx)*4+3]>100;
    if (filled && start<0) start=x;
    if (!filled && start>=0) {
      silhouette.push(`M${start} ${y}h${x-start}v1h-${x-start}z`);
      start=-1;
    }
  }
}
await writeFile(new URL("../public/safari-pinned-tab.svg",import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="#000" d="${silhouette.join("")}"/></svg>\n`);
const icon32=render(32), icon64=render(64), icon256=render(256);
const icoHeader=Buffer.alloc(6+3*16);
icoHeader.writeUInt16LE(1,2); icoHeader.writeUInt16LE(3,4);
let icoOffset=icoHeader.length;
for (const [index,[size,data]] of [[32,icon32],[64,icon64],[256,icon256]].entries()) {
  const at=6+index*16;
  icoHeader[at]=size===256?0:size; icoHeader[at+1]=size===256?0:size;
  icoHeader.writeUInt16LE(1,at+4); icoHeader.writeUInt16LE(32,at+6);
  icoHeader.writeUInt32LE(data.length,at+8); icoHeader.writeUInt32LE(icoOffset,at+12);
  icoOffset+=data.length;
}
await writeFile(new URL("../public/favicon.ico",import.meta.url),Buffer.concat([icoHeader,icon32,icon64,icon256]));
await writeFile(new URL("../public/apple-touch-icon.png",import.meta.url),render(180));
for (const size of [32,64,180,192,512]) {
  const data=render(size);
  await writeFile(new URL(`../public/gd-app-icon-${size}.png`,import.meta.url),data);
  if (size===512) {
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><image width="512" height="512" href="data:image/png;base64,${data.toString("base64")}"/></svg>\n`;
    await writeFile(new URL("../public/icon.svg",import.meta.url),svg);
  }
}
console.log("Ícones do GD Gémeos gerados.");
