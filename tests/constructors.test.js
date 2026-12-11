const test = require("node:test");
const assert = require("node:assert/strict");
const {USBTMC,SCPI,RigolDS1000Z,LiveRefresh} = require("./load-browser-scripts.js");

test("plain constructors own their methods and mutable state", function()
{
    const oUSBTMC = new USBTMC();
    const oUSBTMCSecond = new USBTMC();
    assert.equal(Object.hasOwn(oUSBTMC,"connect"),true);
    assert.equal(Object.hasOwn(oUSBTMC,"connected"),true);
    oUSBTMC.device = {opened:true};
    assert.equal(oUSBTMC.connected,true);
    assert.equal(oUSBTMCSecond.connected,false);
    assert.equal(oUSBTMC.nextTag(),1);
    assert.equal(oUSBTMC.nextTag(),2);
    assert.equal(oUSBTMCSecond.nextTag(),1);

    const oSCPI = new SCPI(oUSBTMC);
    const oRigolDS1000Z = new RigolDS1000Z(oSCPI);
    assert.equal(Object.hasOwn(oSCPI,"execute"),true);
    assert.equal(Object.hasOwn(oRigolDS1000Z,"screenshot"),true);
    const options = {capture:async()=>true,canCapture:()=>true};
    const oLiveRefresh = new LiveRefresh(options);
    const oLiveRefreshSecond = new LiveRefresh(options);
    oLiveRefresh.setInterval(500);
    assert.equal(oLiveRefreshSecond.interval,1000);
    assert.equal(Object.hasOwn(oLiveRefresh,"start"),true);
});
