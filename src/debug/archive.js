// Stored ZIP entries. JPEGs are already compressed, and keeping Blob parts
// lets the browser back a whole game's download with files instead of RAM.
function makeArchive(){
 const parts=[],directory=[],encoder=new TextEncoder();
 let offset=0;
 const crcTable=Uint32Array.from({length:256},(_,c)=>{
  for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);
  return c;
 });
 async function add(name,blob){
  if(typeof blob==='string')blob=new Blob([blob]);
  const path=encoder.encode(name);
  if(directory.length>=65535||offset+30+path.length+blob.size>0xffffffff)throw Error('ZIP size limit');
  let crc=-1;
  for(const byte of new Uint8Array(await blob.arrayBuffer()))crc=crcTable[(crc^byte)&255]^(crc>>>8);
  const entry=new Uint8Array(46+path.length),view=new DataView(entry.buffer);
  view.setUint32(0,0x02014b50,true);
  view.setUint16(4,20,true);view.setUint16(6,20,true);
  view.setUint16(8,0x800,true); // UTF-8, stored
  view.setUint16(14,33,true); // DOS epoch, actual scan times are in the manifest
  view.setUint32(16,~crc,true);
  view.setUint32(20,blob.size,true);view.setUint32(24,blob.size,true);
  view.setUint16(28,path.length,true);
  view.setUint32(42,offset,true);
  entry.set(path,46);
  const header=new Uint8Array(30);
  new DataView(header.buffer).setUint32(0,0x04034b50,true);
  header.set(entry.subarray(6,32),4);
  parts.push(header,path,blob);
  directory.push(entry);
  offset+=header.length+path.length+blob.size;
 }
 function finish(){
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,directory.length,true);end.setUint16(10,directory.length,true);
  end.setUint32(12,directory.reduce((n,entry)=>n+entry.length,0),true);
  end.setUint32(16,offset,true);
  return new Blob([...parts,...directory,end],{type:'application/zip'});
 }
 return {add,finish};
}
