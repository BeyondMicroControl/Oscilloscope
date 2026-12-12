const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname,"..");
const {DiagnosticSession,ToolInventory,PCBSession} = new Function(
    ["res/DiagnosticData.js","res/DiagnosticSession.js"].map(p => fs.readFileSync(path.join(root,p),"utf8")).join("\n")+
    "\nreturn {DiagnosticSession,ToolInventory,PCBSession};"
)();

function sample()
{
    return JSON.parse(fs.readFileSync(path.join(root,"data/example-session.json"),"utf8"));
}

function multiImage()
{
    const doc = sample();
    const data = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=";
    doc.images = [
        {id:"I1",label:"Top",view:"top",kind:"original",data},
        {id:"I2",label:"Detail",view:"detail",kind:"annotated",data}
    ];
    doc.annotations = [
        {id:"P1",imageId:"I1",shape:"point",x:.25,y:.75,label:"Node"},
        {id:"P2",imageId:"I2",shape:"rect",x:.1,y:.1,width:.3,height:.2,label:"Region"}
    ];
    const oInventory = new ToolInventory();
    oInventory.add({id:"T1",label:"Meter",category:"multimeter"});
    doc.equipment = oInventory.export();
    doc.steps[0].imageIds = ["I2","I1"];
    doc.steps[0].equipmentIds = ["T1"];
    doc.steps[0].connections = [{role:"DMM",pointId:"P1",referenceLocation:"Unverified",toolId:"T1"}];
    doc.steps[0].measurements.push({id:"V1",label:"Voltage",unit:"V",type:"number"});
    return doc;
}

test("complete prepared plan is preserved while updating actual findings", function()
{
    const doc = multiImage();
    const oSession = new DiagnosticSession();
    oSession.replace(doc);
    const finding = oSession.getFinding("M1");
    finding.status = "inconclusive";
    finding.notes = "Partial readings";
    finding.completedActions = ["A1"];
    finding.readings = [{measurementId:"R1",value:"unknown"},{measurementId:"V1",value:0}];
    finding.evidence = [{id:"E1",name:"result.csv",addedAt:"",data:"data:text/csv;base64,YQ=="}];
    oSession.saveFinding(finding);
    const result = oSession.export();
    assert.deepEqual({...result,findings:[]},doc);
    const oReloaded = new DiagnosticSession();
    oReloaded.replace(result);
    assert.deepEqual(oReloaded.getFinding("M1").readings,finding.readings);
    assert.deepEqual(oReloaded.getFinding("M1").evidence,finding.evidence);
    assert.equal(doc.findings.length,0);
    finding.notes = "Updated";
    oSession.saveFinding(finding);
    assert.equal(oSession.export().findings.length,1);
});

test("invalid references, coordinates and data cannot replace a valid session", function()
{
    const oSession = new DiagnosticSession();
    const doc = multiImage();
    oSession.replace(doc);
    for (const mutate of [
        d => d.annotations[0].imageId = "missing",
        d => d.annotations[1].width = 2,
        d => d.steps[0].equipmentIds = ["missing"],
        d => d.steps[0].connections[0].pointId = "missing",
        d => d.images[0].data = "https://example.com/image.jpg",
        d => d.images[0].data = "data:image/svg+xml;base64,YQ==",
        d => d.steps[0].measurements.push({...d.steps[0].measurements[0]})
    ])
    {
        const candidate = multiImage();
        mutate(candidate);
        assert.throws(() => oSession.replace(candidate));
        assert.deepEqual(oSession.export(),doc);
    }
});

test("invalid readings and evidence are rejected without modifying findings",function()
{
    const oSession = new DiagnosticSession();
    oSession.replace(multiImage());
    const finding = oSession.getFinding("M1");
    finding.readings = [{measurementId:"V1",value:"not numeric"}];
    assert.throws(() => oSession.saveFinding(finding));
    finding.readings = [];
    finding.completedActions = ["missing"];
    assert.throws(() => oSession.saveFinding(finding));
    finding.completedActions = [];
    finding.evidence = [{id:"E1",name:"invalid",addedAt:"",data:"data:text/html;base64,YQ=="}];
    assert.throws(() => oSession.saveFinding(finding));
    assert.deepEqual(oSession.export().findings,[]);
});

test("v1 migration retains photo, point and observed result",function()
{
    const oLegacy = new PCBSession();
    oLegacy.title = "Old case";
    oLegacy.setPhoto(multiImage().images[0].data);
    oLegacy.addPoint({id:"P1",label:"Pin",x:.2,y:.4});
    oLegacy.addStep({id:"M1",title:"Old measurement",bindings:[{role:"DMM",pointId:"P1"}],observed:"Old observation",status:"measured"});
    const oSession = new DiagnosticSession();
    oSession.replace(oLegacy.export());
    assert.equal(oSession.document.schema,"vibediagnostics.session.v2");
    assert.equal(oSession.document.images[0].data,oLegacy.photo);
    assert.equal(oSession.document.annotations[0].id,"P1");
    assert.equal(oSession.getFinding("M1").notes,"Old observation");
});
