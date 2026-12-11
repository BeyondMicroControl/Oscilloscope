(function (scope)
{
    "use strict";

    const {parsePreamble,decodeWaveform} = scope;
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
      async screenshot(){
        const bytes=await this.scpi.execute(":DISP:DATA? ON,0,PNG",{binary:true});
        const sig=[137,80,78,71,13,10,26,10];
        if(!bytes||!sig.every((v,i)=>bytes[i]===v))throw new Error("Instrument response is not a PNG image");
        return new Blob([bytes],{type:"image/png"});
      }
    }

    Object.assign(scope, {RigolDS1000Z});
})(globalThis.OSCILLOSCOPE);
