const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/USBTMC.js");
require("../js/SCPI.js");
const {USBTMC,makeHeader,SCPI}=globalThis.OSCILLOSCOPE;

function makeDevice(answers)
{
    const transport=new USBTMC();
    transport.packetSize=64;
    transport.inEndpoint=2;
    transport.outEndpoint=3;
    const requests=[];
    let packets=[];
    transport.device=
    {
        opened:true,
        close:async function(){this.opened=false;},
        transferOut:async function(endpoint,packet)
        {
            if(packet[0]===2)
            {
                const size=new DataView(packet.buffer,packet.byteOffset,packet.byteLength).getUint32(4,true);
                requests.push(size);
                const answer=answers.shift();
                if(!answer)throw new Error("Unexpected request");
                const bytes=answer.bytes;
                const frame=new Uint8Array(12+Math.ceil(bytes.length/4)*4);
                frame.set(makeHeader(2,packet[1],bytes.length,answer.eom?1:0));
                frame.set(bytes,12);
                for(let offset=0;offset<frame.length;offset+=64)
                {
                    packets.push(frame.slice(offset,offset+64));
                }
            }
            return {status:"ok",bytesWritten:packet.length};
        },
        transferIn:async function(endpoint,size)
        {
            assert.equal(size,64);
            const bytes=packets.shift();
            if(!bytes)throw new Error("Unexpected bulk read");
            return {status:"ok",data:new DataView(bytes.buffer)};
        }
    };
    return {transport,requests};
}
const encode=s=>new TextEncoder().encode(s);

test("exact binary block separates header, image and terminator",async function()
{
    const image=Uint8Array.from({length:137},(_,i)=>(i*31)%256);
    const {transport,requests}=makeDevice([
        {bytes:encode("#")},{bytes:encode("3")},{bytes:encode("137")},
        {bytes:image.slice(0,53)},{bytes:image.slice(53)},
        {bytes:encode("\n"),eom:true}
    ]);
    const scpi=new SCPI(transport);
    const result=await scpi.execute(":DISP:DATA? ON,OFF,PNG",{binary:true,exactBlock:true,packetReads:true});
    assert.deepEqual(result,image);
    assert.deepEqual(requests,[1,1,3,137,84,2]);
});

test("exact block accepts EOM on final image without extra terminator read",async function()
{
    const {transport,requests}=makeDevice([
        {bytes:encode("#")},{bytes:encode("1")},{bytes:encode("3")},
        {bytes:Uint8Array.of(0,10,255),eom:true}
    ]);
    assert.deepEqual(await transport.queryBinary(":DISP:DATA?",{exactBlock:true}),Uint8Array.of(0,10,255));
    assert.deepEqual(requests,[1,1,1,3]);
});

test("exact block rejects premature EOM",async function()
{
    const {transport}=makeDevice([
        {bytes:encode("#")},{bytes:encode("1")},{bytes:encode("5")},
        {bytes:Uint8Array.of(1,2),eom:true}
    ]);
    await assert.rejects(transport.queryBinary(":DISP:DATA?",{exactBlock:true}),/Early EOM/);
    assert.equal(transport.connected,false);
});
