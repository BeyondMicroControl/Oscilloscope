const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/USBTMC.js");
require("../js/Waveform.js");
require("../js/Rigol_DS1000Z.js");
const {validatePNG,validateBMP24,USBTMC,makeHeader}=globalThis.OSCILLOSCOPE;

const fixture=Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c02000000004944415435af061e0000000049454e44ae426082","hex");

function makeTextChunk(value,crc)
{
    const bytes=Buffer.from(value,"utf8");
    const chunk=Buffer.alloc(12+bytes.length);
    chunk.writeUInt32BE(bytes.length,0);
    chunk.write("tEXt",4);
    bytes.copy(chunk,8);
    chunk.writeUInt32BE(crc,chunk.length-4);
    return chunk;
}

test("Rigol reused IHDR checksums are discarded only with opt-in",function()
{
    const crc=fixture.readUInt32BE(29);
    const text=["Author\0RIGOL","Source\0DSZ series","Description\0DSZ_Printing equipment output","Copyright\0RIGOL TECHNOLOGIES"]
        .map(value=>makeTextChunk(value,crc));
    const input=Buffer.concat([fixture.subarray(0,33),...text,fixture.subarray(33)]);
    const original=Buffer.from(input);
    assert.throws(()=>validatePNG(input),/CRC mismatch/);
    const repaired=validatePNG(input,{allowRigolTextCRC:true});
    assert.deepEqual(Buffer.from(repaired.bytes),fixture);
    assert.equal(repaired.warnings.length,4);
    assert.deepEqual(input,original);
});

test("unknown text CRC and image CRC corruption remain rejected",function()
{
    const input=Buffer.concat([fixture.subarray(0,33),makeTextChunk("Author\0RIGOL",0),fixture.subarray(33)]);
    assert.throws(()=>validatePNG(input,{allowRigolTextCRC:true}),/CRC mismatch/);
    const corrupt=Buffer.from(fixture);
    corrupt[41]^=1;
    assert.throws(()=>validatePNG(corrupt,{allowRigolTextCRC:true}),/CRC mismatch/);
});

test("BMP requires full pixel storage",function()
{
    const bmp=new Uint8Array(54+800*480*3);
    const v=new DataView(bmp.buffer);
    bmp.set([66,77]);v.setUint32(2,bmp.length,true);v.setUint32(10,54,true);
    v.setUint32(14,40,true);v.setInt32(18,800,true);v.setInt32(22,480,true);
    v.setUint16(26,1,true);v.setUint16(28,24,true);
    assert.equal(validateBMP24(bmp).height,480);
    assert.throws(()=>validateBMP24(bmp.slice(0,-1)),/Invalid BMP24 layout/);
});
test("packet reads use endpoint size for header and continuation",async function()
{
    const t=new USBTMC({chunkSize:4096});t.packetSize=64;t.inEndpoint=2;t.outEndpoint=3;
    let tag=0,reads=0;
    t.device={opened:true,transferOut:async(_,p)=>{tag=p[1];return {status:"ok",bytesWritten:p.length};},transferIn:async(_,size)=>{
        assert.equal(size,64);
        const b=new Uint8Array(reads++===0?64:8);
        if(reads===1){b.set(makeHeader(2,tag,60,1));b.fill(65,12);}else b.fill(66);
        return {status:"ok",data:new DataView(b.buffer)};
    }};
    const bytes=await t.queryBinary("*IDN?",{packetReads:true});
    assert.equal(bytes.length,60);assert.equal(bytes[52],66);
});
