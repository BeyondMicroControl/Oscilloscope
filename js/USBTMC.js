"use strict";

function makeHeader(id,tag,size,attributes = 0)
{
    if (!Number.isInteger(tag) || tag<1 || tag>255 || !Number.isInteger(size) || size<0 || size>0xffffffff)
    {
        throw new RangeError("Invalid USBTMC header");
    }
    const h = new Uint8Array(12);
    h[0] = id;
    h[1] = tag;
    h[2] = tag^255;
    h[8] = attributes;
    new DataView(h.buffer).setUint32(4,size,true);
    return h;
}

function makeCommand(payload,tag)
{
    const result = new Uint8Array(12+Math.ceil(payload.length/4)*4);
    result.set(makeHeader(1,tag,payload.length,1));
    result.set(payload,12);
    return result;
}

function parseResponse(data,tag,limit,packetSize = 512)
{
    if (data.byteLength<12)
    {
        throw new Error("Truncated USBTMC header");
    }
    if (data.getUint8(0) !== 2 || data.getUint8(1) !== tag || data.getUint8(2) !== (tag^255))
    {
        throw new Error("Invalid USBTMC response ID/tag");
    }
    const length = data.getUint32(4,true);
    const actual = data.byteLength-12;
    const detail = "declared="+length+", received="+actual+", requested="+limit+", packet="+packetSize+", header="+Array.from(new Uint8Array(data.buffer,data.byteOffset,12),b => b.toString(16).padStart(2,"0")).join(" ");
    // Some devices pad to a USB packet boundary rather than a four-byte boundary.
    // Never expose trailer bytes to the SCPI decoder.
    const maxTrailer = Math.max(3,packetSize-1);
    if (length>limit || actual<length || actual-length>maxTrailer)
    {
        throw new Error("Invalid USBTMC response length ("+detail+")");
    }
    if (actual>Math.ceil(length/4)*4)
    {
        // Extra alignment is tolerated, but recorded for hardware diagnosis.
        console.debug("USBTMC extra trailer:",detail);
    }
    return {payload:new Uint8Array(data.buffer,data.byteOffset+12,length).slice(),eom:!!(data.getUint8(8)&1)};
}

function USBTMC({timeout = 12000,chunkSize = 1024*1024,maxBytes = 16*1024*1024} = {})
{
    this.timeout = timeout;
    this.chunkSize = chunkSize;
    this.maxBytes = maxBytes;
    this.device = null;
    this.tag = 0;
    this.busy = false;
    Object.defineProperty(this, "connected", {
        configurable: true,
        get: function()
        {
            return Boolean(this.device?.opened);
        }
    });
    this.nextTag = function()
    {
        this.tag = this.tag%255+1;
        return this.tag;
    };
    this.connect = async function(filters = [{vendorId:0x1ab1}])
    {
        if (this.busy || this.device)
        {
            throw new Error("Already connected or busy");
        }
        this.busy = true;
        try
        {
            if (!globalThis.isSecureContext || !navigator.usb)
            {
                throw new Error("Use Chrome or Edge in a secure context with WebUSB (local file, localhost or HTTPS where supported).");
            }
            const device = await navigator.usb.requestDevice({filters});
            this.device = device;
            await device.open();
            const candidates = device.configurations.flatMap(config => config.interfaces.flatMap(intf => intf.alternates.map(alt => ({config,intf,alt}))));
            const match = candidates.find(({alt}) => alt.interfaceClass === 0xfe && alt.interfaceSubclass === 3 && alt.endpoints.some(e => e.type === "bulk" && e.direction === "in") && alt.endpoints.some(e => e.type === "bulk" && e.direction === "out"));
            if (!match)
            {
                throw new Error("No USBTMC bulk interface found");
            }
            const {config,intf,alt} = match;
            if (device.configuration?.configurationValue !== config.configurationValue)
            {
                await device.selectConfiguration(config.configurationValue);
            }
            await device.claimInterface(intf.interfaceNumber);
            const current = device.configuration.interfaces.find(i => i.interfaceNumber === intf.interfaceNumber);
            if (current.alternate.alternateSetting !== alt.alternateSetting)
            {
                await device.selectAlternateInterface(intf.interfaceNumber,alt.alternateSetting);
            }
            this.inEndpoint = alt.endpoints.find(e => e.type === "bulk" && e.direction === "in").endpointNumber;
            this.outEndpoint = alt.endpoints.find(e => e.type === "bulk" && e.direction === "out").endpointNumber;
            this.packetSize = alt.endpoints.find(e => e.type === "bulk" && e.direction === "in").packetSize || 512;
            this.tag = 0;
            return {product:device.productName,vendorId:device.vendorId,productId:device.productId,serial:device.serialNumber,interface:intf.interfaceNumber,inEndpoint:this.inEndpoint,outEndpoint:this.outEndpoint,packetSize:this.packetSize};
        }
        catch (e)
        {
            await this.closeDevice();
            throw e;
        }
        finally
        {
            this.busy = false;
        }
    };
    this.closeDevice = async function()
    {
        const d = this.device;
        this.device = null;
        if (d?.opened)
        {
            // Closing releases claimed interfaces and cancels pending USB transfers.
            let timer;
            try
            {
                await Promise.race([d.close(),new Promise((_,reject) =>
                {
                    timer = setTimeout(() => reject(new Error("USB close timed out")),2000);
                })]);
            }
            catch (e)
            {
                console.warn("USB close failed",e);
            }
            finally
            {
                clearTimeout(timer);
            }
        }
    };
    this.disconnect = async function()
    {
        if (this.busy)
        {
            throw new Error("Transfer in progress");
        }
        await this.closeDevice();
    };
    this.deadline = async function(promise)
    {
        let timer;
        try
        {
            return await Promise.race([promise,new Promise((_,reject) =>
            {
                timer = setTimeout(() => reject(new Error("USB transfer timed out; reconnect before retrying")),this.timeout);
            })]);
        }
        finally
        {
            clearTimeout(timer);
        }
    };
    this.out = async function(packet)
    {
        const r = await this.deadline(this.device.transferOut(this.outEndpoint,packet));
        if (r.status !== "ok" || r.bytesWritten !== packet.length)
        {
            throw new Error("USB OUT failed: "+r.status+" ("+r.bytesWritten+" bytes)");
        }
    };
    this.send = async function(command)
    {
        const payload = new TextEncoder().encode(command.replace(/[\r\n]+$/,"")+"\n");
        if (payload.length>65536)
        {
            throw new Error("Command exceeds 64 KiB");
        }
        await this.out(makeCommand(payload,this.nextTag()));
    };
    this.readMessage = async function(size, {packetReads = false} = {})
    {
        if (!Number.isInteger(size) || size <= 0 || size>this.maxBytes)
        {
            throw new Error("Invalid USBTMC read size: "+size);
        }
        const tag = this.nextTag();
        await this.out(makeHeader(2,tag,size));
        const packetSize = this.packetSize || 512;
        const capacity = 12+Math.ceil(size/4)*4;
        const readSize = packetReads ? packetSize:Math.ceil(capacity/packetSize)*packetSize;
        let response = await this.deadline(this.device.transferIn(this.inEndpoint,readSize));
        // A boundary-aligned previous message may leave a zero-length packet.
        for (let skipped = 0;response.status === "ok" && response.data?.byteLength === 0 && skipped<2;skipped++)
        {
            response = await this.deadline(this.device.transferIn(this.inEndpoint,readSize));
        }
        if (response.status !== "ok" || !response.data)
        {
            throw new Error("USB IN failed: "+response.status);
        }
        const first = response.data;
        if (first.byteLength<12)
        {
            throw new Error("Truncated USBTMC header: "+first.byteLength+" bytes");
        }
        if (first.getUint8(0) !== 2 || first.getUint8(1) !== tag || first.getUint8(2) !== (tag^255))
        {
            throw new Error("Invalid USBTMC response ID/tag");
        }
        const declared = first.getUint32(4,true);
        if (declared>size)
        {
            throw new Error("USBTMC response exceeds request: "+declared+" > "+size);
        }
        let data = first;
        let packets = 1;
        if (data.byteLength<12+declared)
        {
            const joined = new Uint8Array(12+declared+packetSize);
            joined.set(new Uint8Array(data.buffer,data.byteOffset,data.byteLength));
            let offset = data.byteLength;
            while (offset<12+declared)
            {
                const remaining = 12+declared-offset;
                const nextSize = packetReads ? packetSize:Math.ceil(remaining/packetSize)*packetSize;
                const next = await this.deadline(this.device.transferIn(this.inEndpoint,nextSize));
                if (next.status !== "ok" || !next.data || !next.data.byteLength)
                {
                    throw new Error("Incomplete USBTMC payload: declared="+declared+", received="+(offset-12));
                }
                if (offset+next.data.byteLength>joined.length)
                {
                    throw new Error("USBTMC continuation overflow");
                }
                joined.set(new Uint8Array(next.data.buffer,next.data.byteOffset,next.data.byteLength),offset);
                offset += next.data.byteLength;
                packets++;
            }
            data = new DataView(joined.buffer,0,offset);
        }
        const {payload,eom} = parseResponse(data,tag,size,packetSize);
        return {
            payload,eom,tag,requested:size,declared,received:data.byteLength-12,
            initialBytes:first.byteLength,packets
        };
    };
    this.receive = async function({chunkSize = this.chunkSize,onFrame = () =>
    {
    },packetReads = false} = {})
    {
        const parts = [];
        let total = 0;
        for (;;)
        {
            const size = Math.min(chunkSize,this.maxBytes-total);
            if (size <= 0)
            {
                throw new Error("Response exceeds configured limit");
            }
            const {payload,...frame} = await this.readMessage(size,{packetReads});
            parts.push(payload);
            total += payload.length;
            onFrame({...frame,total});
            if (frame.eom)
            {
                break;
            }
            if (!payload.length)
            {
                throw new Error("Empty non-final USBTMC response");
            }
        }
        const result = new Uint8Array(total);
        let offset = 0;
        for (const part of parts)
        {
            result.set(part,offset);
            offset += part.length;
        }
        return result;
    };
    this.readExactly = async function(length,{packetReads = true,onFrame = () =>
    {
    },phase = "data"} = {})
    {
        if (!Number.isInteger(length) || length<1 || length>this.maxBytes)
        {
            throw new Error("Invalid exact read length: "+length);
        }
        const output = new Uint8Array(length);
        let offset = 0,eom = false;
        // Limit each request to the bytes still expected in this block field.
        while (offset<length)
        {
            const {payload,...frame} = await this.readMessage(length-offset,{packetReads});
            if (!payload.length)
            {
                throw new Error("Empty USBTMC response during "+phase);
            }
            output.set(payload,offset);
            offset += payload.length;
            eom = frame.eom;
            onFrame({...frame,phase,total:offset});
            if (eom && offset<length)
            {
                throw new Error("Early EOM during "+phase+": "+offset+" of "+length+" bytes");
            }
        }
        return {payload:output,eom};
    };
    this.receiveBlock = async function({onFrame = () =>
    {
    },packetReads = true} = {})
    {
        // Some Rigol screenshot implementations need the definite-length
        // block header requested separately before the image data.
        const options = {onFrame,packetReads};
        const marker = await this.readExactly(1,{...options,phase:"block marker"});
        if (marker.payload[0] !== 35 || marker.eom)
        {
            throw new Error("Expected IEEE 488.2 binary block marker");
        }
        const digit = await this.readExactly(1,{...options,phase:"length digit"});
        const count = digit.payload[0]-48;
        if (count<1 || count>9 || digit.eom)
        {
            throw new Error("Invalid IEEE 488.2 block length digit");
        }
        const sizeField = await this.readExactly(count,{...options,phase:"length field"});
        let size = 0;
        for (const byte of sizeField.payload)
        {
            if (byte<48 || byte>57)
            {
                throw new Error("Non-decimal block length");
            }
            size = size*10+byte-48;
        }
        if (size<1 || size>this.maxBytes || sizeField.eom)
        {
            throw new Error("Invalid or incomplete screenshot block: "+size);
        }
        const image = await this.readExactly(size,{...options,phase:"image"});
        if (!image.eom)
        {
            // Rigol normally appends LF. Do not mix it into the image payload.
            const terminator = await this.readMessage(2,{packetReads});
            const {payload,...frame} = terminator;
            onFrame({...frame,phase:"terminator",total:payload.length});
            if (!frame.eom || payload.length<1 || payload.some(b => b !== 10 && b !== 13))
            {
                throw new Error("Unexpected screenshot block terminator");
            }
        }
        return image.payload;
    };
    this.transaction = async function(command,read = false,options = {})
    {
        if (!this.connected)
        {
            throw new Error("Connect an instrument first");
        }
        if (this.busy)
        {
            throw new Error("Another USB transfer is active");
        }
        this.busy = true;
        try
        {
            await this.send(command);
            return read ? (options.exactBlock ? await this.receiveBlock(options):await this.receive(options)):undefined;
        }
        catch (e)
        {
            await this.closeDevice();
            throw e;
        }
        finally
        {
            this.busy = false;
        }
    };
    this.write = function(command)
    {
        return this.transaction(command);
    };
    this.queryBinary = function(command,options)
    {
        return this.transaction(command,true,options);
    };
}
