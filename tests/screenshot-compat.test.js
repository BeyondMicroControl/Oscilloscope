const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/USBTMC.js");
require("../js/Waveform.js");
require("../js/Rigol_DS1000Z.js");
const {validatePNG,validateBMP24,USBTMC,makeHeader}=globalThis.OSCILLOSCOPE;

test("bad text metadata can be discarded but bad image CRC cannot",function()
{
    const fixture=Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c02000000004944415435af061e0000000049454e44ae426082","hex");
    const text=Buffer.from("000000037445587441004200000000","hex");
    const withText=Buffer.concat([fixture.subarray(0,33),text,fixture.subarray(33)]);
    assert.throws(()=>validatePNG(withText),/CRC mismatch/);
    const repaired=validatePNG(withText,{discardBadText:true});
    assert.deepEqual(Buffer.from(repaired.bytes),fixture);
    assert.equal(repaired.warnings.length,1);
    const corrupt=fixture.slice();corrupt[41]^=1;
    assert.throws(()=>validatePNG(corrupt,{discardBadText:true}),/CRC mismatch/);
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
