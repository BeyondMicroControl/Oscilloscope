const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname,"..");
const {ToolInventory,PCBSession,StudioURL,ComponentCodes} = new Function(
    ["tools/DiagnosticData.js","res/StudioURL.js","tools/ComponentID.js"].map(p => fs.readFileSync(path.join(root,p),"utf8")).join("\n")+
    "\nreturn {ToolInventory,PCBSession,StudioURL,ComponentCodes};"
)();

test("inventory and mixed manual protocol survive session export/import",function()
{
    const oSession = new PCBSession();
    oSession.inventory.add(oSession.inventory.rigolTemplate("T1"));
    oSession.inventory.add({id:"T2",category:"multimeter",label:"Bench meter"});
    oSession.addStep({id:"M1",title:"Manual check",bindings:[{role:"DMM",location:"Connector pin",referenceLocation:"Verified reference",toolId:"T2"}],observed:"Recorded result",status:"measured"});
    oSession.addStep({id:"M2",title:"Scope check",bindings:[{role:"CH1",location:"Test node",toolId:"T1"}],script:"*IDN?",scopeChannel:"2"});
    const oRestored = new PCBSession();
    oRestored.replace(JSON.parse(JSON.stringify(oSession.export())));
    assert.deepEqual(oRestored.export(),oSession.export());
    assert.equal(oRestored.report().photo,undefined);
    assert.equal(oRestored.steps[0].bindings[0].toolId,"T2");
    assert.throws(() => oRestored.addStep({id:"M3",title:"Bad link",bindings:[{role:"CH1",pointId:"missing"}]}));
});

test("photo points and probe binding are preserved",function()
{
    const oSession = new PCBSession();
    oSession.setPhoto("data:image/png;base64,AAAA");
    oSession.addPoint({id:"P1",x:.25,y:.75,label:"Test point"});
    oSession.addPoint({id:"P2",x:.1,y:.1,label:"Reference"});
    oSession.inventory.add({id:"T1",category:"passive-probe",label:"10x probe"});
    oSession.addStep({id:"M1",title:"Check signal",bindings:[{role:"CH1",pointId:"P1",referenceId:"P2",accessoryId:"T1"}]});
    const oRestored = new PCBSession();
    oRestored.replace(JSON.parse(JSON.stringify(oSession.export())));
    assert.deepEqual(oRestored.points,oSession.points);
    assert.equal(oRestored.steps[0].bindings[0].referenceId,"P2");
});

test("URI round trips reserved characters and rejects unknown or duplicate keys",function()
{
    const oURL = new StudioURL();
    const script = '*IDN?\n:DISP:TEXT "A&B=+"';
    oURL.addURI({name:"Test",script,channel:2,interval:500});
    const oParsed = new StudioURL();
    assert.equal(oParsed.parse("file:///index.html"+oURL.getURI()).script,script);
    assert.throws(() => oParsed.parse("index.html?script=x&script=y"),/Duplicate/);
    assert.throws(() => oParsed.parse("index.html?execute=true"),/Unsupported/);
});

test("component code conventions",function()
{
    const oCodes = new ComponentCodes();
    assert.deepEqual(oCodes.decodeMarking("resistor","4R7"),{value:4.7,unit:"Ω"});
    assert.deepEqual(oCodes.decodeMarking("capacitor","104"),{value:100000,unit:"pF"});
    assert.deepEqual(oCodes.decodeMarking("inductor","220"),{value:22,unit:"µH"});
    assert.equal(oCodes.decodeBands(["brown","black","red","gold"]).value,1000);
});
