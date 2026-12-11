class RigolDS1000Z {
  constructor(scpi){this.scpi=scpi;}
  identify(){return this.scpi.execute("*IDN?");}
  async screenshot(){
    const bytes=await this.scpi.execute(":DISP:DATA? ON,0,PNG",{binary:true});
    const sig=[137,80,78,71,13,10,26,10];
    if(!bytes||!sig.every((v,i)=>bytes[i]===v))throw new Error("Instrument response is not a PNG image");
    return new Blob([bytes],{type:"image/png"});
  }
}

export {RigolDS1000Z};
