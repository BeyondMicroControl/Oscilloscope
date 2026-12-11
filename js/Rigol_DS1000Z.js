(function (scope)
{
    "use strict";

    const {parsePreamble,decodeWaveform} = scope;
    function crc32(bytes,start,end)
    {
        let crc=0xffffffff;
        for(let i=start;i<end;i++)
        {
            crc^=bytes[i];
            for(let bit=0;bit<8;bit++)
            {
                crc=(crc>>>1)^((crc&1)?0xedb88320:0);
            }
        }
        return (crc^0xffffffff)>>>0;
    }

    function validatePNG(bytes)
    {
        const signature=[137,80,78,71,13,10,26,10];
        if(!(bytes instanceof Uint8Array)||!signature.every((v,i)=>bytes[i]===v))
        {
            throw new Error("Instrument response is not a PNG image");
        }
        const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
        let offset=8,width=0,height=0,hasData=false;
        while(offset+12<=bytes.length)
        {
            const length=view.getUint32(offset);
            const type=String.fromCharCode(...bytes.subarray(offset+4,offset+8));
            const end=offset+12+length;
            if(end>bytes.length)
            {
                throw new Error("Truncated PNG "+type+": need "+end+" bytes, received "+bytes.length);
            }
            if(crc32(bytes,offset+4,end-4)!==view.getUint32(end-4))
            {
                throw new Error("PNG CRC mismatch in "+type+" at byte "+offset+" ("+bytes.length+" bytes received)");
            }
            if(offset===8)
            {
                if(type!=="IHDR"||length!==13)throw new Error("Invalid PNG IHDR");
                width=view.getUint32(offset+8);
                height=view.getUint32(offset+12);
                if(!width||!height||width>8192||height>8192)throw new Error("Invalid PNG dimensions");
            }
            if(type==="IDAT")hasData=true;
            if(type==="IEND")
            {
                if(length!==0||!hasData)throw new Error("Invalid PNG ending");
                if(bytes.subarray(end).some(b=>b!==0&&b!==10&&b!==13))throw new Error("Unexpected data after PNG IEND");
                return {bytes:bytes.slice(0,end),width,height};
            }
            offset=end;
        }
        throw new Error("Incomplete PNG: IEND missing ("+bytes.length+" bytes received)");
    }

    class RigolDS1000Z {
      constructor(scpi){this.scpi=scpi;}
      identify(){return this.scpi.execute("*IDN?");}

      async waveform(channel){
        if(channel!==1&&channel!==2)throw Error("Select CH1 or CH2");
        const q=c=>this.scpi.execute(c);
        if(Number(await q(":CHAN"+channel+":DISP?"))!==1)throw Error("Enable the selected channel on the scope first");
        await q(":WAV:SOUR CHAN"+channel);
        await q(":WAV:MODE NORM");
        await q(":WAV:FORM BYTE");
        await q(":WAV:STAR 1");
        await q(":WAV:STOP 1200");
        const preamble=parsePreamble(await q(":WAV:PRE?"));
        const bytes=await this.scpi.execute(":WAV:DATA?",{binary:true});
        return decodeWaveform(bytes,preamble,channel);
      }
      async screenshot()
      {
          // Limit each USBTMC request and log framing for the larger image transfer.
          const bytes=await this.scpi.execute(":DISP:DATA? ON,0,PNG",
              {binary:true,chunkSize:4096,trace:true});
          const png=validatePNG(bytes);
          this.scpi.log("INFO","Validated PNG "+png.width+" x "+png.height+", "+png.bytes.length+" bytes");
          return new Blob([png.bytes],{type:"image/png"});
      }
    }

    Object.assign(scope, {RigolDS1000Z,validatePNG});
})(globalThis.OSCILLOSCOPE);
