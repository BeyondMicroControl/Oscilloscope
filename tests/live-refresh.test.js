const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/USBTMC.js");
require("../js/LiveRefresh.js");
const {LiveRefresh}=globalThis.OSCILLOSCOPE;

function fixture(capture,canCapture=()=>true)
{
    const pending=new Map();
    const changes=[];
    let next=0;
    const live=new LiveRefresh({
        capture,canCapture,interval:1000,now:()=>0,
        schedule:(fn,delay)=>{pending.set(++next,{fn,delay});return next;},
        cancel:id=>pending.delete(id),
        onChange:(running,reason)=>changes.push({running,reason})
    });
    function run()
    {
        const [id,task]=pending.entries().next().value;
        pending.delete(id);
        return task.fn();
    }
    return {live,pending,changes,run};
}

test("one frame in flight, interval applied after completion",async function()
{
    let finish,captures=0;
    const f=fixture(()=>{captures++;return new Promise(resolve=>{finish=resolve;});});
    f.live.start();
    const work=f.run();
    assert.equal(captures,1);
    assert.equal(f.pending.size,0);
    f.live.start();
    assert.equal(f.pending.size,0);
    f.live.setInterval(500);
    finish(true);
    await work;
    assert.equal(f.pending.size,1);
    assert.equal([...f.pending.values()][0].delay,500);
    f.live.stop();
    assert.equal(f.pending.size,0);
});

test("pause in flight lets it finish without scheduling another frame",async function()
{
    let finish;
    const f=fixture(()=>new Promise(resolve=>{finish=resolve;}));
    f.live.start();
    const work=f.run();
    f.live.stop();
    finish(true);
    await work;
    assert.equal(f.live.running,false);
    assert.equal(f.pending.size,0);
});

test("busy instrument defers refresh without running capture",async function()
{
    let busy=true,captures=0;
    const f=fixture(async()=>{captures++;return true;},()=>!busy);
    f.live.start();
    await f.run();
    assert.equal(captures,0);
    assert.equal([...f.pending.values()][0].delay,100);
    busy=false;
    await f.run();
    assert.equal(captures,1);
    f.live.stop();
});

test("capture failure stops live refresh",async function()
{
    const f=fixture(async()=>false);
    f.live.start();
    await f.run();
    assert.equal(f.live.running,false);
    assert.equal(f.pending.size,0);
    assert.equal(f.changes.at(-1).reason,"Capture failed");
});

test("restart while old frame is finishing cannot overlap",async function()
{
    let finish,captures=0;
    const f=fixture(()=>{captures++;return new Promise(resolve=>{finish=resolve;});});
    f.live.start();
    const work=f.run();
    f.live.stop();
    f.live.start();
    assert.equal(captures,1);
    assert.equal(f.pending.size,0);
    finish(true);
    await work;
    assert.equal(f.pending.size,1);
    f.live.stop();
});
