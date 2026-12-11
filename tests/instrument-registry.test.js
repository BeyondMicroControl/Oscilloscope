const test = require("node:test");
const assert = require("node:assert/strict");
const {InstrumentRegistry,parseInstrumentIdentity,registerRigolDS1000Z,RigolDS1000Z} = require("./load-browser-scripts.js");

function registry()
{
    const oRegistry = new InstrumentRegistry();
    registerRigolDS1000Z(oRegistry);
    return oRegistry;
}

test("USB discovery is manufacturer-neutral with Rigol compatibility filters", function()
{
    const oRegistry = registry();
    const filters = oRegistry.getUSBFilters();
    assert.deepEqual(filters[0],{classCode:0xfe,subclassCode:3});
    assert.ok(filters.some(filter => filter.vendorId === 0x1ab1 && filter.productId === 0x0517));
    filters[1].vendorId = 0;
    assert.equal(oRegistry.getUSBFilters()[1].vendorId,0x1ab1);
});

test("identification selects only the verified model", function()
{
    const oRegistry = registry();
    const calls = [];
    const scpi = {execute: command => calls.push(command)};
    const result = oRegistry.select("RIGOL TECHNOLOGIES,DS1202Z-E,DS123,00.06.04",scpi);
    assert.equal(result.driverId,"rigol-ds1000z");
    assert.ok(result.instrument instanceof RigolDS1000Z);
    assert.equal(result.identity.firmware,"00.06.04");
    assert.deepEqual(result.instrument.getCapabilities().channels,[1,2]);
    assert.deepEqual(calls,[]);
});

test("unknown manufacturer or model receives no driver or commands", function()
{
    const oRegistry = registry();
    const scpi = {execute: () => { throw new Error("Unexpected command"); }};
    for (const identity of ["SIGLENT,SDS1104X-E,123,1.0","RIGOL,DHO804,123,1.0","OTHER,DS1202Z-E,123,1.0"])
    {
        const selected = oRegistry.select(identity,scpi);
        assert.equal(selected.instrument,null);
        assert.equal(selected.driverId,null);
    }
    assert.throws(() => parseInstrumentIdentity("invalid response"),/Unrecognized/);
});

test("common controls map to the existing Rigol commands", async function()
{
    const calls = [];
    const oInstrument = registry().select("RIGOL,DS1202Z-E,1,1",{execute: async command => calls.push(command)}).instrument;
    await oInstrument.run();
    await oInstrument.stop();
    await oInstrument.single();
    assert.deepEqual(calls,[":RUN",":STOP",":SING"]);
    assert.equal(oInstrument.getQuickCommands().ch1Frequency,":MEAS:ITEM? FREQ,CHAN1");
    assert.deepEqual(oInstrument.getCapabilities().screenshotFormats,["PNG","BMP"]);
    oInstrument.getCapabilities().channels.push(3);
    assert.deepEqual(oInstrument.getCapabilities().channels,[1,2]);
});

test("common screenshot API translates BMP and exposes untouched payload", async function()
{
    const oInstrument = new RigolDS1000Z({});
    const formats = [];
    oInstrument.screenshot = async format =>
    {
        formats.push(format);
        oInstrument.lastScreenshotBytes = Uint8Array.of(1,2);
        return "image";
    };
    assert.equal(await oInstrument.getScreenshot("PNG"),"image");
    assert.equal(await oInstrument.getScreenshot("BMP"),"image");
    assert.deepEqual(formats,["PNG","BMP24"]);
    assert.deepEqual([...oInstrument.getRawScreenshot()],[1,2]);
    assert.throws(() => oInstrument.getScreenshot("JPEG"),/Unsupported/);
});

test("new drivers can be registered independently", function()
{
    const oRegistry = registry();
    const mock = {};
    const descriptor = {
        id:"test-scope",
        matches:identity => identity.manufacturer === "TEST",
        create:() => mock
    };
    oRegistry.register(descriptor);
    assert.equal(oRegistry.select("TEST,MODEL,1,1",{}).instrument,mock);
    assert.throws(() => oRegistry.register(descriptor),/duplicate/);
    assert.equal(registry().select("TEST,MODEL,1,1",{}).instrument,null);
});
