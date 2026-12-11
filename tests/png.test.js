const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/USBTMC.js");
require("../js/Waveform.js");
require("../js/Rigol_DS1000Z.js");
const {validatePNG} = globalThis.OSCILLOSCOPE;
const png=Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=","base64"));
test("reject incomplete PNG",function()
{
    assert.throws(()=>validatePNG(png.slice(0,20)),/Truncated PNG|Incomplete PNG/);
});
test("reject corrupted PNG",function()
{
    const corrupt=png.slice();
    corrupt[20]^=1;
    assert.throws(()=>validatePNG(corrupt),/CRC mismatch/);
});
test("accept structurally valid PNG chunks",function()
{
    // Build a structural fixture with known CRC values for IHDR and IEND,
    // plus a CRC-correct empty IDAT. Browser decoding is checked separately.
    const fixture=Uint8Array.from(Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c02000000004944415435af061e0000000049454e44ae426082","hex"));
    const result=validatePNG(fixture);
    assert.equal(result.width,1);
    assert.equal(result.height,1);
    assert.deepEqual(result.bytes,fixture);
});
