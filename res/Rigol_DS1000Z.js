"use strict";

function parsePreamble(text)
{
    if (typeof text !== "string")
    {
        throw Error("Expected text waveform preamble");
    }
    const fields = text.trim().split(",");
    if (fields.length !== 10 || fields.some(x => !x.trim()))
    {
        throw Error("Invalid waveform preamble");
    }
    const [format,type,points,count,dx,x0,xref,dy,y0,yref] = fields.map(Number);
    if (![format,type,points,count,dx,x0,xref,dy,y0,yref].every(Number.isFinite) || format !== 0 || type !== 0 || !Number.isInteger(points) || points<1 || points>1200 || dx <= 0 || dy <= 0)
    {
        throw Error("Invalid NORMAL/BYTE waveform calibration");
    }
    return {format,type,points,count,dx,x0,xref,dy,y0,yref};
}

function decodeWaveform(raw,p,channel)
{
    if (!(raw instanceof Uint8Array) || !raw.length || raw.length !== p.points)
    {
        throw Error("Waveform length differs from preamble: "+raw?.length+" / "+p.points);
    }
    const time = new Float64Array(raw.length),voltage = new Float64Array(raw.length);
    for (let i = 0;i<raw.length;i++)
    {
        time[i] = (i-p.xref)*p.dx+p.x0;
        voltage[i] = (raw[i]-p.y0-p.yref)*p.dy;
    }
    return {channel,preamble:p,time,voltage,raw,sampleInterval:p.dx,voltageResolution:p.dy,capturedAt:new Date().toISOString()};
}

function validatePNG(bytes,{allowRigolTextCRC = false} = {})
{
    function crc32(bytes,start,end)
    {
        let crc = 0xffffffff;
        for (let i = start;i<end;i++)
        {
            crc^=bytes[i];
            for (let bit = 0;bit<8;bit++)
            {
                crc = (crc>>>1)^((crc&1) ? 0xedb88320:0);
            }
        }
        return (crc^0xffffffff)>>>0;
    }

    const signature = [137,80,78,71,13,10,26,10];
    if (!(bytes instanceof Uint8Array) || !signature.every((v,i) => bytes[i] === v))
    {
        throw new Error("Instrument response is not a PNG image");
    }
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    let offset = 8,width = 0,height = 0,hasData = false,headerCRC = null;
    const parts = [bytes.subarray(0,8)], warnings = [];
    while (offset+12 <= bytes.length)
    {
        const length = view.getUint32(offset);
        const type = String.fromCharCode(...bytes.subarray(offset+4,offset+8));
        const end = offset+12+length;
        if (end>bytes.length)
        {
            throw new Error("Truncated PNG "+type+": need "+end+" bytes, received "+bytes.length);
        }
        const expected = view.getUint32(end-4);
        const calculated = crc32(bytes,offset+4,end-4);
        if (calculated !== expected)
        {
            const detail = "PNG CRC mismatch in "+type+" at byte "+offset+
            " (stored=0x"+expected.toString(16).padStart(8,"0")+
            ", calculated=0x"+calculated.toString(16).padStart(8,"0")+
            ", chunkLength="+length+", imageBytes="+bytes.length+")";
            // Text metadata is optional and cannot change the image pixels.
            // Never repair or ignore a bad CRC in IHDR, PLTE, IDAT or IEND.
            // DS1202Z-E firmware 00.06.04 was observed to reuse the IHDR CRC.
            if (allowRigolTextCRC && type === "tEXt" && headerCRC !== null && expected === headerCRC)
            {
                warnings.push(detail+"; omitted Rigol tEXt with reused IHDR CRC");
                offset = end;
                continue;
            }
            throw new Error(detail);
        }
        parts.push(bytes.subarray(offset,end));
        if (offset === 8)
        {
            if (type !== "IHDR" || length !== 13)
            {
                throw new Error("Invalid PNG IHDR");
            }
            width = view.getUint32(offset+8);
            height = view.getUint32(offset+12);
            headerCRC = expected;
            if (!width || !height || width>8192 || height>8192)
            {
                throw new Error("Invalid PNG dimensions");
            }
        }
        if (type === "IDAT")
        {
            hasData = true;
        }
        if (type === "IEND")
        {
            if (length !== 0 || !hasData)
            {
                throw new Error("Invalid PNG ending");
            }
            if (bytes.subarray(end).some(b => b !== 0 && b !== 10 && b !== 13))
            {
                throw new Error("Unexpected data after PNG IEND");
            }
            const output = new Uint8Array(parts.reduce((sum,part) => sum+part.length,0));
            let position = 0;
            for (const part of parts)
            {
                output.set(part,position);
                position += part.length;
            }
            return {bytes:output,width,height,warnings};
        }
        offset = end;
    }
    throw new Error("Incomplete PNG: IEND missing ("+bytes.length+" bytes received)");
}

function validateBMP24(bytes)
{
    if (!(bytes instanceof Uint8Array) || bytes.length<54 || bytes[0] !== 66 || bytes[1] !== 77)
    {
        throw new Error("Instrument response is not a BMP file");
    }
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const fileSize = view.getUint32(2,true);
    const pixelOffset = view.getUint32(10,true);
    const headerSize = view.getUint32(14,true);
    const width = view.getInt32(18,true),height = view.getInt32(22,true);
    const rowSize = Math.ceil(width*3/4)*4;
    if (fileSize !== bytes.length || headerSize<40 || pixelOffset<14+headerSize ||
    width !== 800 || Math.abs(height) !== 480 || view.getUint16(26,true) !== 1 ||
    view.getUint16(28,true) !== 24 || view.getUint32(30,true) !== 0 ||
    pixelOffset+rowSize*Math.abs(height)>bytes.length)
    {
        throw new Error("Invalid BMP24 layout: "+width+" x "+height+
        ", declared="+fileSize+", received="+bytes.length+", pixels="+pixelOffset);
    }
    return {width,height:Math.abs(height),bytes};
}

function RigolDS1000Z(scpi)
{
    this.scpi = scpi;
    this.lastScreenshotBytes = null;

    this.getCapabilities = function()
    {
        return {
            "channels": [1,2],
            "waveform": true,
            "waveformDescription": "NORMAL mode · 1200 display samples maximum · single-channel snapshot.",
            "screenshotFormats": ["PNG","BMP"],
            "liveScreenshot": true,
            "acquisition": ["run","stop","single"]
        };
    };

    this.getQuickCommands = function()
    {
        return {
            "error": ":SYST:ERR?",
            "trigger": ":TRIG:STAT?",
            "timebase": ":TIM:SCAL?",
            "ch1Scale": ":CHAN1:SCAL?",
            "ch1Frequency": ":MEAS:ITEM? FREQ,CHAN1",
            "run": ":RUN",
            "stop": ":STOP"
        };
    };

    this.run = function() { return this.scpi.execute(":RUN"); };
    this.stop = function() { return this.scpi.execute(":STOP"); };
    this.single = function() { return this.scpi.execute(":SING"); };

    this.getWaveform = function(channel) { return this.waveform(channel); };

    this.getScreenshot = function(format = "PNG")
    {
        if (format !== "PNG" && format !== "BMP")
        {
            throw new Error("Unsupported screenshot format");
        }
        return this.screenshot(format === "BMP" ? "BMP24" : "PNG");
    };

    this.getRawScreenshot = function() { return this.lastScreenshotBytes; };


    this.identify = function()
    {
        return this.scpi.execute("*IDN?");
    };

    this.waveform = async function(channel)
    {
        if (channel !== 1 && channel !== 2)
        {
            throw Error("Select CH1 or CH2");
        }
        const q = c => this.scpi.execute(c);
        if (Number(await q(":CHAN"+channel+":DISP?")) !== 1)
        {
            throw Error("Enable the selected channel on the scope first");
        }
        await q(":WAV:SOUR CHAN"+channel);
        await q(":WAV:MODE NORM");
        await q(":WAV:FORM BYTE");
        await q(":WAV:STAR 1");
        await q(":WAV:STOP 1200");
        const preamble = parsePreamble(await q(":WAV:PRE?"));
        const bytes = await this.scpi.execute(":WAV:DATA?",{binary:true});
        return decodeWaveform(bytes,preamble,channel);
    };

    this.screenshot = async function(format = "PNG")
    {
        if (format !== "PNG" && format !== "BMP24")
        {
            throw new Error("Unsupported screenshot format");
        }
        this.lastScreenshotBytes = null;
        const bytes = await this.scpi.execute(":DISP:DATA? ON,OFF,"+format,
        {binary:true,exactBlock:true,trace:true,packetReads:true});
        // Preserve the untouched payload for diagnosis, including on CRC failure.
        this.lastScreenshotBytes = bytes;
        if (format === "BMP24")
        {
            const bmp = validateBMP24(bytes);
            this.scpi.log("INFO","Validated BMP24 layout "+bmp.width+" x "+bmp.height+", "+bytes.length+" bytes");
            return new Blob([bmp.bytes],{type:"image/bmp"});
        }
        const png = validatePNG(bytes,{allowRigolTextCRC:true});
        for (const warning of png.warnings)
        {
            this.scpi.log("WARN",warning);
        }
        this.scpi.log("INFO","Validated PNG "+png.width+" x "+png.height+", "+png.bytes.length+" bytes");
        return new Blob([png.bytes],{type:"image/png"});
    };
}

function registerRigolDS1000Z(oRegistry)
{
    oRegistry.register({
        id: "rigol-ds1000z",
        usbFilters: [{vendorId: 0x1ab1, productId: 0x0517},{vendorId: 0x1ab1}],
        matches: identity => /^(RIGOL|RIGOL TECHNOLOGIES(?:,? INC\.?)?)$/i.test(identity.manufacturer) &&
            identity.model.toUpperCase() === "DS1202Z-E",
        create: scpi => new RigolDS1000Z(scpi)
    });
}
