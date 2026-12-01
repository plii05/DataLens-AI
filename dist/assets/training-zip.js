// Store UTF-8 text without compression. CRC-32, sizes and offsets use the standard ZIP32 layout.
const crcTable = Uint32Array.from({length:256}, (_, n) => {
  for (let bit=0; bit<8; bit++) n = (n>>>1) ^ (n&1 ? 0xedb88320 : 0);
  return n>>>0;
});

export function zipTextFiles(files) {
  const encoder = new TextEncoder(), contents = [], directory = [];
  let offset = 0, directorySize = 0;
  function header(length, signature) {
    const view = new DataView(new ArrayBuffer(length));
    view.setUint32(0,signature,true);
    return view;
  }
  for (const [filename,text] of Object.entries(files)) {
    const name = encoder.encode(filename), data = encoder.encode(text);
    let crc = 0xffffffff;
    for (const value of data) crc = crcTable[(crc^value)&255] ^ (crc>>>8);
    crc = (crc^0xffffffff)>>>0;
    const local = header(30,0x04034b50), central = header(46,0x02014b50);
    local.setUint16(4,20,true);
    central.setUint16(4,20,true);
    central.setUint32(42,offset,true);
    for (const [view,shift] of [[local,0],[central,2]]) {
      view.setUint16(4+shift,20,true);
      view.setUint16(6+shift,0x800,true);
      view.setUint16(12+shift,33,true); // 1980-01-01
      view.setUint32(14+shift,crc,true);
      view.setUint32(18+shift,data.length,true);
      view.setUint32(22+shift,data.length,true);
      view.setUint16(26+shift,name.length,true);
    }
    contents.push(local.buffer,name,data);
    directory.push(central.buffer,name);
    directorySize += central.byteLength + name.length;
    offset += local.byteLength + name.length + data.length;
  }
  if (offset+directorySize>0xffffffff || directory.length/2>65535) throw RangeError('ZIP32 limit');
  const end = header(22,0x06054b50);
  end.setUint16(8,directory.length/2,true);
  end.setUint16(10,directory.length/2,true);
  end.setUint32(12,directorySize,true);
  end.setUint32(16,offset,true);
  return new Blob([...contents,...directory,end.buffer],{type:'application/zip'});
}
