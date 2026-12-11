const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/USBTMC.js");
const {makeHeader,makeCommand,parseResponse,USBTMC} = globalThis.OSCILLOSCOPE;
require("../js/SCPI.js");
const {parseBlock,isQuery,SCPI} = globalThis.OSCILLOSCOPE;
test("IDN packet, EOM and alignment",()=>{
  assert.deepEqual([...makeCommand(new TextEncoder().encode("*IDN?\n"),1)],[1,1,254,0,6,0,0,0,1,0,0,0,42,73,68,78,63,10,0,0]);
});
test("request size is little endian",()=>assert.deepEqual([...makeHeader(2,255,65536)],[2,255,0,0,0,0,1,0,0,0,0,0]));
test("response framing and invalid tags",()=>{
  const b=new Uint8Array(16);b.set(makeHeader(2,7,3,1));b.set([1,2,3],12);
  const result=parseResponse(new DataView(b.buffer),7,8);
  assert.deepEqual([...result.payload],[1,2,3]);assert.equal(result.eom,true);
  assert.throws(()=>parseResponse(new DataView(b.buffer),8,8));
  assert.throws(()=>parseResponse(new DataView(b.buffer),7,2));
});
test("binary block preserves binary bytes, rejects truncation",()=>{
  assert.deepEqual([...parseBlock(Uint8Array.of(35,49,51,0,255,10,10))],[0,255,10]);
  assert.throws(()=>parseBlock(Uint8Array.of(35,49,53,0)));
});
test("query detection ignores quoted question marks",()=>{
  assert.equal(isQuery(':DISP:TEXT "?"'),false);
  assert.equal(isQuery(':TIM:SCAL?'),true);
});
test("script sequences writes and queries",async()=>{
  const calls=[];
  const scpi=new SCPI({write:async c=>calls.push(c),queryBinary:async c=>{calls.push(c);return new TextEncoder().encode("1\n");}});
  const r=await scpi.script([":RUN","// comment",":CHAN1:DISP?"]);
  assert.deepEqual(calls,[":RUN",":CHAN1:DISP?"]);assert.equal(r[1].response,"1");
});
test("mock USB transaction assembles multiple response messages",async()=>{
  const t=new USBTMC({chunkSize:4});t.inEndpoint=1;t.outEndpoint=2;
  let tag=0,reads=0;
  t.device={opened:true,transferOut:async(_,packet)=>{tag=packet[1];return {status:"ok",bytesWritten:packet.length};},transferIn:async()=>{
    const b=new Uint8Array(16);b.set(makeHeader(2,tag,2,reads===1?1:0));b.set(reads++===0?[65,66]:[67,10],12);
    return {status:"ok",data:new DataView(b.buffer)};
  }};
  assert.equal(new TextDecoder().decode(await t.queryBinary("*IDN?")),"ABC\n");
});

test("packet-aligned extra trailer is discarded",()=>{
  const b=new Uint8Array(64);b.set(makeHeader(2,7,5,1));b.set([65,66,67,68,10],12);
  assert.deepEqual([...parseResponse(new DataView(b.buffer),7,100,64).payload],[65,66,67,68,10]);
});
test("length error exposes declared and received sizes",()=>{
  const b=makeHeader(2,7,10,1);
  assert.throws(()=>parseResponse(new DataView(b.buffer),7,100,64),/declared=10, received=0/);
});
test("short USB packets are assembled without a new request header",async()=>{
  const t=new USBTMC({chunkSize:128});t.packetSize=64;t.inEndpoint=2;t.outEndpoint=3;
  let tag=0,reads=0,requests=0;
  t.device={opened:true,transferOut:async(_,packet)=>{tag=packet[1];if(packet[0]===2)requests++;return {status:"ok",bytesWritten:packet.length};},transferIn:async()=>{
    if(reads++===0){const b=new Uint8Array(64);b.set(makeHeader(2,tag,60,1));b.fill(65,12);return {status:"ok",data:new DataView(b.buffer)};}
    const b=new Uint8Array(8).fill(66);return {status:"ok",data:new DataView(b.buffer)};
  }};
  const result=await t.queryBinary("*IDN?");
  assert.equal(result.length,60);assert.equal(result[51],65);assert.equal(result[52],66);assert.equal(requests,1);
});
