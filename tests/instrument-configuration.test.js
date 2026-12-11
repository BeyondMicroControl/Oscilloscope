const test = require("node:test");
const assert = require("node:assert/strict");
const {RigolDS1000Z} = require("./load-browser-scripts.js");

function mockInstrument(overrides = {},errorQueue = ["0,No error"])
{
    const responses = {
        ":CHAN1:UNIT?":"VOLT",":CHAN1:DISP?":"1",":CHAN1:COUP?":"DC",
        ":CHAN1:PROB?":"1.0e1",":CHAN1:SCAL?":"5.0e0",":CHAN1:OFFS?":"0",
        ":CHAN1:BWL?":"20M",":CHAN1:INV?":"0",
        ":TIM:MODE?":"MAIN",":TIM:DEL:ENAB?":"0",":TIM:MAIN:SCAL?":"5e-4",
        ":TIM:MAIN:OFFS?":"0",":TRIG:MODE?":"EDGE",":TRIG:SWE?":"AUTO",
        ":TRIG:EDGE:SOUR?":"CHAN1",":TRIG:EDGE:SLOP?":"POS",":TRIG:EDGE:LEV?":"3",
        ":TRIG:STAT?":"WAIT",":ACQ:TYPE?":"NORM",":ACQ:MDEP?":"12000",":ACQ:SRAT?":"2e6",
        ...overrides
    };
    const calls = [];
    const queue = [...errorQueue];
    const oInstrument = new RigolDS1000Z({
        execute:async command =>
        {
            calls.push(command);
            if (command === ":SYST:ERR?")
            {
                return queue.shift();
            }
            if (command.endsWith("?"))
            {
                assert.ok(Object.hasOwn(responses,command),"Unexpected query "+command);
                return responses[command];
            }
        }
    });
    return {oInstrument,calls};
}

test("channel configuration sends dependency-ordered commands and verifies readback",async function()
{
    const {oInstrument,calls} = mockInstrument();
    const settings = {enabled:true,probeRatio:10,voltsPerDiv:5,offset:0,coupling:"DC",bandwidthLimitHz:20000000,inverted:false,unit:"V"};
    const result = await oInstrument.configureChannel(1,settings);
    assert.deepEqual(calls.filter(c => !c.endsWith("?")),[
        ":CHAN1:DISP ON",":CHAN1:UNIT VOLT",":CHAN1:PROB 10",":CHAN1:COUP DC",
        ":CHAN1:SCAL 5",":CHAN1:OFFS 0",":CHAN1:BWL 20M",":CHAN1:INV OFF"
    ]);
    assert.deepEqual(result.requested,settings);
    assert.deepEqual(result.actual,{channel:1,...settings});
    assert.deepEqual(result.mismatches,[]);
});

test("partial settings preserve unspecified commands and reveal rounded values",async function()
{
    const {oInstrument,calls} = mockInstrument();
    const result = await oInstrument.configureChannel(1,{voltsPerDiv:4.7});
    assert.deepEqual(calls.filter(c => !c.endsWith("?")),[":CHAN1:SCAL 4.7"]);
    assert.deepEqual(result.mismatches,[{field:"voltsPerDiv",requested:4.7,actual:5}]);
});

test("invalid settings never send configuration writes",async function()
{
    const {oInstrument,calls} = mockInstrument();
    for (const settings of [{enabled:"ON"},{probeRatio:3},{voltsPerDiv:NaN},{probeRatio:10,voltsPerDiv:0.001},
        {coupling:"DC;:RUN"},{bandwidthLimitHz:5000000},{offset:Infinity},{unknown:true},{}])
    {
        await assert.rejects(oInstrument.configureChannel(1,settings));
    }
    await assert.rejects(oInstrument.configureChannel(3,{enabled:true}));
    await assert.rejects(oInstrument.configureTimebase({secondsPerDiv:-1}));
    await assert.rejects(oInstrument.configureTimebase({mode:"ROLL",secondsPerDiv:1e-6}));
    await assert.rejects(oInstrument.configureTrigger({mode:"PULSE"}));
    await assert.rejects(oInstrument.configureTrigger({source:3}));
    await assert.rejects(oInstrument.configureTrigger({slope:"constructor"}));
    assert.deepEqual(calls,[]);
});

test("timebase configuration uses SI seconds and reports delayed sweep",async function()
{
    const {oInstrument,calls} = mockInstrument();
    const result = await oInstrument.configureTimebase({mode:"MAIN",delayed:false,secondsPerDiv:0.0005,offsetSeconds:0});
    assert.deepEqual(calls.filter(c => !c.endsWith("?")),[
        ":TIM:MODE MAIN",":TIM:DEL:ENAB OFF",":TIM:MAIN:SCAL 0.0005",":TIM:MAIN:OFFS 0"
    ]);
    assert.deepEqual(result.actual,{mode:"MAIN",delayed:false,secondsPerDiv:0.0005,offsetSeconds:0});
    assert.deepEqual(result.mismatches,[]);
});

test("trigger configuration translates abstract values to Rigol edge commands",async function()
{
    const {oInstrument,calls} = mockInstrument();
    const result = await oInstrument.configureTrigger({mode:"EDGE",source:1,slope:"RISING",levelVolts:3,sweep:"AUTO"});
    assert.deepEqual(calls.filter(c => !c.endsWith("?")),[
        ":TRIG:MODE EDGE",":TRIG:EDGE:SOUR CHAN1",":TRIG:EDGE:SLOP POS",":TRIG:EDGE:LEV 3",":TRIG:SWE AUTO"
    ]);
    assert.deepEqual(result.mismatches,[]);
    assert.deepEqual(result.actual,{mode:"EDGE",source:1,slope:"RISING",levelVolts:3,sweep:"AUTO"});
});

test("non-edge trigger and non-voltage units are not mislabeled",async function()
{
    const a = mockInstrument({":TRIG:MODE?":"PULS"});
    assert.deepEqual(await a.oInstrument.getTriggerSettings(),{mode:"PULS",sweep:"AUTO",source:null,slope:null,levelVolts:null});
    await assert.rejects(a.oInstrument.configureTrigger({slope:"RISING"}),/require mode EDGE/);
    const b = mockInstrument({":CHAN1:UNIT?":"AMP"});
    assert.equal((await b.oInstrument.getChannelSettings(1)).voltsPerDiv,null);
    assert.equal((await b.oInstrument.getTriggerSettings()).levelVolts,null);
    await assert.rejects(b.oInstrument.configureChannel(1,{voltsPerDiv:5}),/unit V/);
    assert.deepEqual(b.calls.filter(c => !c.endsWith("?")),[]);
});

test("acquisition state and metadata are normalized",async function()
{
    const {oInstrument} = mockInstrument();
    assert.deepEqual(await oInstrument.getAcquisitionStatus(),{state:"WAITING",raw:"WAIT",isStopped:false});
    assert.deepEqual(await oInstrument.getAcquisitionSettings(),{mode:"NORMAL",memoryDepth:12000,sampleRateHz:2000000,averages:null});
    const a = mockInstrument({":TRIG:STAT?":"STOP",":ACQ:TYPE?":"AVER",":ACQ:MDEP?":"AUTO",":ACQ:AVER?":"16"});
    assert.equal((await a.oInstrument.getAcquisitionStatus()).isStopped,true);
    assert.deepEqual(await a.oInstrument.getAcquisitionSettings(),{mode:"AVERAGE",memoryDepth:"AUTO",sampleRateHz:2000000,averages:16});
});

test("malformed numeric or enum readback fails instead of producing zero",async function()
{
    await assert.rejects(mockInstrument({":CHAN1:SCAL?":""}).oInstrument.getChannelSettings(1),/Missing/);
    await assert.rejects(mockInstrument({":CHAN1:OFFS?":"0x10"}).oInstrument.getChannelSettings(1),/Invalid numeric/);
    await assert.rejects(mockInstrument({":TRIG:STAT?":"UNKNOWN"}).oInstrument.getAcquisitionStatus(),/Unexpected/);
});

test("instrument errors drain to zero or report a bounded incomplete queue",async function()
{
    const {oInstrument,calls} = mockInstrument({},['-113,"Undefined header"','-222,"Data out of range"',"0,No error"]);
    assert.deepEqual(await oInstrument.getInstrumentErrors(),{errors:[
        {code:-113,message:"Undefined header",raw:'-113,"Undefined header"'},
        {code:-222,message:"Data out of range",raw:'-222,"Data out of range"'}
    ],complete:true});
    assert.equal(calls.length,3);
    const a = mockInstrument({},["-113,Undefined header","-222,Data out of range"]);
    assert.equal((await a.oInstrument.getInstrumentErrors(1)).complete,false);
    assert.equal(a.calls.length,1);
    await assert.rejects(a.oInstrument.getInstrumentErrors(0));
    await assert.rejects(mockInstrument({},["garbage"]).oInstrument.getInstrumentErrors(),/Invalid instrument error/);
});

test("capability declarations are fresh and describe supported subset",function()
{
    const {oInstrument} = mockInstrument();
    const caps = oInstrument.getCapabilities().configuration;
    caps.channel.probeRatios.push(7);
    caps.trigger.sources.push(3);
    assert.ok(!oInstrument.getCapabilities().configuration.channel.probeRatios.includes(7));
    assert.deepEqual(oInstrument.getCapabilities().configuration.trigger.sources,[1,2]);
});
