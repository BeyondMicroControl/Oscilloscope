const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const scripts = ["USBTMC","SCPI","Waveform","InstrumentRegistry","Rigol_DS1000Z","LiveRefresh"];
const root = path.join(__dirname, "..", "res");
for (const script of scripts)
{
    const filename = path.join(root, script + ".js");
    vm.runInThisContext(fs.readFileSync(filename, "utf8"), { filename });
}

module.exports = {
    USBTMC, makeHeader, makeCommand, parseResponse,
    SCPI, parseBlock, isQuery,
    WaveformView, parsePreamble, decodeWaveform, statistics, waveformCSV,
    RigolDS1000Z, validatePNG, validateBMP24, LiveRefresh,
    InstrumentRegistry, parseInstrumentIdentity, registerRigolDS1000Z
};
