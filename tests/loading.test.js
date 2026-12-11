const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("classic scripts are explicitly loaded in dependency order", function()
{
    const root = path.join(__dirname, "..");
    const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
    const scripts = Array.from(html.matchAll(/<script src="([^"]+)"><\/script>/g), m => m[1]);
    assert.deepEqual(scripts, ["res/USBTMC.js", "res/SCPI.js", "res/Waveform.js", "res/InstrumentRegistry.js", "res/Rigol_DS1000Z.js", "res/LiveRefresh.js", "res/Studio.js"]);
    assert.doesNotMatch(html, /type=["']module["']/);
    for (const script of scripts)
    {
        const code = fs.readFileSync(path.join(root, script), "utf8");
        assert.doesNotMatch(code, /^\s*(import|export)\s/m);
        assert.doesNotMatch(code, /\bimport\s*\(/);
        assert.doesNotMatch(code, /\bclass\s+\w+\s*\{/);
        assert.doesNotMatch(code, /\(function\s*\(scope\)/);
        assert.doesNotMatch(code, /globalThis\.OSCILLOSCOPE/);
        new vm.Script(code, { filename: script });
    }
});
