const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.join(__dirname,"..");
const {ToolInventory,ImageAnnotations}=new Function(fs.readFileSync(path.join(root,"res/DiagnosticData.js"),"utf8")+"\nreturn {ToolInventory,ImageAnnotations};")();
const probe=()=>JSON.parse(fs.readFileSync(path.join(root,"data/equipment/rigol-pvp2350.json"),"utf8"));
test("individual probe import preserves existing items and typed options",()=>{
 const inv=new ToolInventory();inv.add({id:"T1",category:"multimeter",label:"Meter"});
 const p=inv.importEquipment(probe());assert.equal(inv.items.length,2);
 assert.deepEqual(p.configurationOptions[0].options.map(x=>x.value),[1,10]);
 assert.equal(inv.export().schema,"vibediagnostics.inventory.v2");
 assert.throws(()=>inv.importEquipment(probe()));assert.equal(inv.items.length,2);
 const copy=inv.importEquipment(probe(),"copy");assert.notEqual(copy.id,p.id);
 const restored=new ToolInventory();restored.replace(JSON.parse(JSON.stringify(inv.export())));
 assert.deepEqual(restored.export(),inv.export());
});
test("reject dangling photographs and unknown preset values atomically",()=>{
 const inv=new ToolInventory();const p=probe();p.item.configurationOptions[0].options[0].imageIds=["missing"];
 assert.throws(()=>inv.importEquipment(p));assert.equal(inv.items.length,0);
 const q=probe();q.item.configurations=[{id:"P",label:"Bad",settings:{attenuation:"x20"}}];
 assert.throws(()=>inv.importEquipment(q));assert.equal(inv.items.length,0);
});
test("circle crop uses shorter intrinsic dimension and excludes out-of-bounds circles",()=>{
 const g=new ImageAnnotations();const a={x:.5,y:.5,radius:.1,zoom:{padding:1.5}};
 assert.deepEqual(g.circle(a,1000,500),{x:500,y:250,r:50});
 assert.deepEqual(g.crop(a,1000,500),{x:425,y:175,size:150});
 assert.throws(()=>g.circle({...a,x:0},1000,500));
});
