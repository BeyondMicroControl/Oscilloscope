globalThis.OSCILLOSCOPE = globalThis.OSCILLOSCOPE || {};

(function (scope)
{
    "use strict";

    function makeHeader(id,tag,size,attributes=0) {
      if (!Number.isInteger(tag)||tag<1||tag>255||!Number.isInteger(size)||size<0||size>0xffffffff) throw new RangeError("Invalid USBTMC header");
      const h=new Uint8Array(12);
      h[0]=id; h[1]=tag; h[2]=tag^255; h[8]=attributes;
      new DataView(h.buffer).setUint32(4,size,true);
      return h;
    }

    function makeCommand(payload,tag) {
      const result=new Uint8Array(12+Math.ceil(payload.length/4)*4);
      result.set(makeHeader(1,tag,payload.length,1)); result.set(payload,12);
      return result;
    }

    function parseResponse(data,tag,limit,packetSize=512) {
      if(data.byteLength<12) throw new Error("Truncated USBTMC header");
      if(data.getUint8(0)!==2||data.getUint8(1)!==tag||data.getUint8(2)!==(tag^255)) throw new Error("Invalid USBTMC response ID/tag");
      const length=data.getUint32(4,true);
      const actual=data.byteLength-12;
      const detail="declared="+length+", received="+actual+", requested="+limit+", packet="+packetSize+", header="+Array.from(new Uint8Array(data.buffer,data.byteOffset,12),b=>b.toString(16).padStart(2,"0")).join(" ");
      // Some devices pad to a USB packet boundary rather than a four-byte boundary.
      // Never expose trailer bytes to the SCPI decoder.
      const maxTrailer=Math.max(3,packetSize-1);
      if(length>limit||actual<length||actual-length>maxTrailer) throw new Error("Invalid USBTMC response length ("+detail+")");
      if(actual>Math.ceil(length/4)*4) {
        // Extra alignment is tolerated, but recorded for hardware diagnosis.
        console.debug("USBTMC extra trailer:",detail);
      }
      return {payload:new Uint8Array(data.buffer,data.byteOffset+12,length).slice(),eom:!!(data.getUint8(8)&1)};
    }

    class USBTMC {
      constructor({timeout=12000,chunkSize=1024*1024,maxBytes=16*1024*1024}={}) {
        this.timeout=timeout; this.chunkSize=chunkSize; this.maxBytes=maxBytes;
        this.device=null; this.tag=0; this.busy=false;
      }
      get connected(){return Boolean(this.device?.opened);}
      nextTag(){this.tag=this.tag%255+1;return this.tag;}
      async connect(filters=[{vendorId:0x1ab1}]) {
        if(this.busy||this.device) throw new Error("Already connected or busy");
        this.busy=true;
        try {
          if(!globalThis.isSecureContext||!navigator.usb) throw new Error("Use Chrome or Edge in a secure context with WebUSB (local file, localhost or HTTPS where supported).");
          const device=await navigator.usb.requestDevice({filters});
          this.device=device; await device.open();
          const candidates=device.configurations.flatMap(config=>config.interfaces.flatMap(intf=>intf.alternates.map(alt=>({config,intf,alt}))));
          const match=candidates.find(({alt})=>alt.interfaceClass===0xfe&&alt.interfaceSubclass===3&&alt.endpoints.some(e=>e.type==="bulk"&&e.direction==="in")&&alt.endpoints.some(e=>e.type==="bulk"&&e.direction==="out"));
          if(!match) throw new Error("No USBTMC bulk interface found");
          const {config,intf,alt}=match;
          if(device.configuration?.configurationValue!==config.configurationValue) await device.selectConfiguration(config.configurationValue);
          await device.claimInterface(intf.interfaceNumber);
          const current=device.configuration.interfaces.find(i=>i.interfaceNumber===intf.interfaceNumber);
          if(current.alternate.alternateSetting!==alt.alternateSetting) await device.selectAlternateInterface(intf.interfaceNumber,alt.alternateSetting);
          this.inEndpoint=alt.endpoints.find(e=>e.type==="bulk"&&e.direction==="in").endpointNumber;
          this.outEndpoint=alt.endpoints.find(e=>e.type==="bulk"&&e.direction==="out").endpointNumber;
          this.packetSize=alt.endpoints.find(e=>e.type==="bulk"&&e.direction==="in").packetSize||512;
          this.tag=0;
          return {product:device.productName,vendorId:device.vendorId,productId:device.productId,serial:device.serialNumber,interface:intf.interfaceNumber,inEndpoint:this.inEndpoint,outEndpoint:this.outEndpoint,packetSize:this.packetSize};
        } catch(e){await this.closeDevice();throw e;} finally{this.busy=false;}
      }
      async closeDevice(){
        const d=this.device; this.device=null;
        if(d?.opened) {
          // Closing releases claimed interfaces and cancels pending USB transfers.
          let timer;
          try{await Promise.race([d.close(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("USB close timed out")),2000);})]);}
          catch(e){console.warn("USB close failed",e);}
          finally{clearTimeout(timer);}
        }
      }
      async disconnect(){if(this.busy)throw new Error("Transfer in progress");await this.closeDevice();}
      async deadline(promise){
        let timer;
        try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("USB transfer timed out; reconnect before retrying")),this.timeout);})]);}
        finally{clearTimeout(timer);}
      }
      async out(packet){
        const r=await this.deadline(this.device.transferOut(this.outEndpoint,packet));
        if(r.status!=="ok"||r.bytesWritten!==packet.length) throw new Error("USB OUT failed: "+r.status+" ("+r.bytesWritten+" bytes)");
      }
      async send(command){
        const payload=new TextEncoder().encode(command.replace(/[\r\n]+$/,"")+"\n");
        if(payload.length>65536)throw new Error("Command exceeds 64 KiB");
        await this.out(makeCommand(payload,this.nextTag()));
      }
      async receive({chunkSize=this.chunkSize,onFrame=()=>{},packetReads=false}={}){
        const parts=[];let total=0;
        for(;;){
          const size=Math.min(chunkSize,this.maxBytes-total);
          if(size<=0)throw new Error("Response exceeds configured limit");
          const tag=this.nextTag();
          await this.out(makeHeader(2,tag,size));
          const packetSize=this.packetSize||512;
          const capacity=12+Math.ceil(size/4)*4;
          const readSize=packetReads?packetSize:Math.ceil(capacity/packetSize)*packetSize;
          let r=await this.deadline(this.device.transferIn(this.inEndpoint,readSize));
          if(r.status!=="ok"||!r.data)throw new Error("USB IN failed: "+r.status);
          // A boundary-aligned previous transfer may have left a zero-length packet.
          if(r.data.byteLength===0){
            r=await this.deadline(this.device.transferIn(this.inEndpoint,readSize));
            if(r.status!=="ok"||!r.data)throw new Error("USB IN failed after empty packet: "+r.status);
          }
          if(r.data.byteLength<12)throw new Error("Truncated USBTMC header: "+r.data.byteLength+" bytes");
          const declared=r.data.getUint32(4,true);
          let data=r.data;
          // Some Rigol firmware emits short USB packets inside one USBTMC message.
          // Continue the same bulk read, without issuing a new REQUEST_DEV_DEP_MSG_IN.
          if(declared<=size&&data.byteLength<12+declared){
            const joined=new Uint8Array(12+declared+packetSize);
            joined.set(new Uint8Array(data.buffer,data.byteOffset,data.byteLength));
            let offset=data.byteLength;
            while(offset<12+declared){
              const remaining=12+declared-offset;
              const next=await this.deadline(this.device.transferIn(this.inEndpoint,packetReads?packetSize:Math.ceil(remaining/packetSize)*packetSize));
              if(next.status!=="ok"||!next.data||!next.data.byteLength)throw new Error("Incomplete USBTMC payload: declared="+declared+", received="+(offset-12));
              if(offset+next.data.byteLength>joined.length)throw new Error("USBTMC continuation overflow");
              joined.set(new Uint8Array(next.data.buffer,next.data.byteOffset,next.data.byteLength),offset);
              offset+=next.data.byteLength;
            }
            data=new DataView(joined.buffer,0,offset);
          }
          const {payload,eom}=parseResponse(data,tag,size,packetSize);
          parts.push(payload);total+=payload.length;
          onFrame({tag,requested:size,declared,received:data.byteLength-12,initialBytes:r.data.byteLength,eom,total});
          if(eom)break;
          if(!payload.length)throw new Error("Empty non-final USBTMC response");
        }
        const result=new Uint8Array(total);let offset=0;
        for(const part of parts){result.set(part,offset);offset+=part.length;}
        return result;
      }
      async transaction(command,read=false,options={}){
        if(!this.connected)throw new Error("Connect an instrument first");
        if(this.busy)throw new Error("Another USB transfer is active");
        this.busy=true;
        try{await this.send(command);return read?await this.receive(options):undefined;}
        catch(e){await this.closeDevice();throw e;}
        finally{this.busy=false;}
      }
      write(command){return this.transaction(command);}
      queryBinary(command,options){return this.transaction(command,true,options);}
    }

    Object.assign(scope, {USBTMC,makeHeader,makeCommand,parseResponse});
})(globalThis.OSCILLOSCOPE);
