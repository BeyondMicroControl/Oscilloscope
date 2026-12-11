# Instrument driver contract

Oscilloscope Studio is a standalone client-side application. Browser scripts are loaded statically in index.html and follow CODING_STYLE.md.

## Layers

- USBTMC: USB interface discovery, protocol framing, binary transfer and timeout handling.
- SCPI: generic command/query execution and IEEE 488.2 block decoding.
- InstrumentRegistry: parse *IDN?, select an explicitly registered driver, supply USB discovery filters.
- Instrument driver: model-specific SCPI commands, calibration, capabilities and screenshot validation.
- Studio / WaveformView / LiveRefresh: generic UI, calibrated signal display and serialized acquisition.

## Driver registration

A descriptor has a unique id, optional usbFilters, a matches(identity) predicate, and a create(scpi,identity) function returning a new plain constructor instance. Match only known compatible models. The identity contains manufacturer, model, serial, firmware and raw. Do not send commands when creating a driver.

## Required public API

| Method | Contract |
|---|---|
| getCapabilities() | Fresh object containing channels (number array), waveform (boolean), waveformDescription (string if available), screenshotFormats (array of "PNG"/"BMP"), liveScreenshot (boolean), acquisition (array of "run"/"stop"/"single"). Live refresh currently requires PNG. |
| getQuickCommands() | Fresh mapping from UI action keys error, trigger, timebase, ch1Scale, ch1Frequency, run, stop to supported SCPI strings. Omit unsupported actions. |
| run(), stop(), single() | Async acquisition commands, present only for advertised actions. |
| getWaveform(channel) | Async calibrated waveform, present if advertised. |
| getScreenshot(format) | Async image Blob (image/png or image/bmp), present if advertised. Translate abstract format to native commands inside the driver. |
| getRawScreenshot() | Exact untouched last screenshot payload (Uint8Array), or null when unavailable. Required if screenshots are advertised. |

A waveform has channel, time (Float64Array in seconds), voltage (Float64Array in volts), sampleInterval (seconds, positive), voltageResolution (volts, positive when known), capturedAt (ISO timestamp) and optional raw sample bytes. Time and voltage arrays must be nonempty and of equal length. The renderer and statistics must not interpret vendor preambles. Additional driver-specific diagnostic fields may be retained, but are not part of the rendering contract. The Rigol driver retains its existing waveform() and screenshot() methods for compatibility with regression tests and direct callers.

Drivers must not manipulate DOM, initiate overlapping transfers, or silently change acquisition settings beyond the requested operation. The Studio transaction guard serializes live frames, manual commands and acquisition.

## Compatibility

DS1202Z-E is the sole automatically selected driver in this increment. A vendor ID or product name alone is not a sufficient compatibility guarantee. Unknown models have no selected driver and therefore no model-specific capture or acquisition actions. The manual SCPI console remains available while connected. Manual commands and imported scripts are user-controlled and may alter instrument state. No network bridge or runtime dependencies are introduced.

Future dual-channel acquisition and diagnostic orchestration should extend this capability contract rather than placing manufacturer-specific commands in Studio.

## Optional generic configuration API (v0.4.0)

Drivers advertise a fresh `configuration` object in `getCapabilities()` only for supported groups. Existing drivers and callers without these capabilities continue to work. A configuration group lists writable fields and supported enumerations/ranges; capability flags indicate acquisition status, acquisition settings and instrument error reporting. The engine must check both capabilities and method availability before use. The DS1202Z-E is the initial implementation.

| Method | Contract |
|---|---|
| configureChannel(channel, settings) | Apply a nonempty partial settings object and read back channel settings. |
| getChannelSettings(channel) | Return current channel settings in generic units. |
| configureTimebase(settings) | Apply a nonempty partial timebase configuration and read back settings. |
| getTimebaseSettings() | Return current main timebase and delayed-sweep status. |
| configureTrigger(settings) | Apply a nonempty partial trigger configuration and read back settings. |
| getTriggerSettings() | Return active trigger mode, sweep, source, slope and level when supported. |
| getAcquisitionStatus() | Return normalized state, raw instrument state and isStopped. |
| getAcquisitionSettings() | Return mode, memoryDepth, sampleRateHz and averages (null unless averaging). |
| getInstrumentErrors(maxEntries = 32) | Destructively drain error queue up to the bounded limit (1–100). Return {errors,complete}. |

### Setting definitions and initial Rigol capabilities

| Group | Fields and semantics |
|---|---|
| Channel | enabled (boolean), coupling (DC/AC/GND), probeRatio (numeric multiplier), voltsPerDiv (positive V/div), offset (instrument vertical display offset in volts), bandwidthLimitHz (null = off or 20000000), inverted (boolean), unit ("V" writable). |
| Timebase | mode (MAIN = YT, ROLL; XY reported but not writable), delayed (false writable; true indicates an active delayed sweep), secondsPerDiv (main scale, seconds/div), offsetSeconds (instrument horizontal offset in seconds). |
| Trigger | mode (EDGE writable), source (1 or 2), slope (RISING/FALLING/EITHER), levelVolts (finite volts), sweep (AUTO/NORMAL/SINGLE). External/line sources and other trigger types are not configurable through this subset. |
| Acquisition | Read-only status: TRIGGERED, WAITING, RUNNING, AUTO, STOPPED. Read-only mode: NORMAL, AVERAGE, PEAK, HIGH_RESOLUTION. Memory depth is points or "AUTO"; hardware sample rate is not the display waveform sample rate. |

All values use numbers in SI units, not strings containing engineering units. A channel unit other than volts is reported as the instrument's unit token; voltsPerDiv and offset are null rather than mislabeled. Non-edge trigger readback preserves the raw mode token and returns null for edge-only fields. External/line trigger source is reported as EXT/AC, with null levelVolts. Only normal analog voltage channels are supported for voltage settings. Physical probe attenuation switches and grounding remain the operator's responsibility.

Each setter returns `{requested,actual,mismatches}`, with one mismatch record per changed/rounded/rejected field: `{field,requested,actual}`. Numeric comparison uses relative tolerance 1e-6 (zero is compared exactly). Readback is sequential, not an atomic snapshot. A mismatch is not an exception; callers must reject or explicitly accept it. Invalid input or malformed/missing responses throw. Settings are validated before configuration writes where possible; dependent offset/level ranges and rounding are left to the instrument and must be checked through readback and the error queue. No rollback is implied if a transaction fails after a write. Unspecified fields are not written, but instrument-dependent changes (e.g. scale after changing probe ratio) may still occur; inspect full readback.

The error queue is not automatically cleared or drained by setters, preserving pre-existing errors. A diagnostic caller should explicitly drain/report prior errors, perform the configuration, check readback and then drain/report new errors. `complete:false` means the bound was reached before a zero code and the caller must not treat the queue as clean. Each error includes code, message and raw response. A stopped state alone does not establish that a fresh triggered acquisition exists.

All API calls must be serialized by the caller using the existing Studio exclusive transaction guard. Do not execute concurrent driver calls or invoke them while live screenshot refresh is transferring. This increment does not change run/stop state automatically, implement synchronized waveforms, or add diagnostic script orchestration.

Example:

```javascript
const result = await oInstrument.configureChannel(1,{
    enabled:true,unit:"V",probeRatio:10,coupling:"DC",
    voltsPerDiv:5,offset:0,bandwidthLimitHz:20000000,inverted:false
});
console.log(result.actual,result.mismatches);
const errorReport = await oInstrument.getInstrumentErrors();
console.log(errorReport);
```

The model-specific SCPI implementation follows the [Rigol DS1000Z-E programming guide](https://www.rigol.com/dam/global/downloads/brochures/en/program-guide/oscilloscopes/DS1000ZE_ProgrammingGuide_EN.pdf), especially the channel, acquisition, timebase, trigger and system command sections.

### Hardware acceptance (developer console, no UI changes)

Use a safe isolated calibration signal, not the faulty PCB. Open the standalone application in Chrome or Edge, pause live refresh and disconnect Studio before using a separate transport. In DevTools, run the following as a user-initiated test. This is a developer acceptance procedure; do not paste untrusted commands into DevTools.

```javascript
var oTestTransport = new USBTMC();
var oTestRegistry = new InstrumentRegistry();
registerRigolDS1000Z(oTestRegistry);
var oTestSCPI = new SCPI(oTestTransport,(direction,message) => console.log(direction,message));
await oTestTransport.connect(oTestRegistry.getUSBFilters());
var oTestInstrument = oTestRegistry.select(await oTestSCPI.execute("*IDN?"),oTestSCPI).instrument;
```

If no supported driver is selected, disconnect and stop testing. For a supported model, record the current settings first, then test:

```javascript
console.log(await oTestInstrument.getChannelSettings(1));
console.log(await oTestInstrument.getChannelSettings(2));
console.log(await oTestInstrument.getTimebaseSettings());
console.log(await oTestInstrument.getTriggerSettings());
console.log(await oTestInstrument.getAcquisitionSettings());
console.log(await oTestInstrument.getAcquisitionStatus());
console.log(await oTestInstrument.getInstrumentErrors());
console.log(await oTestInstrument.configureChannel(1,{
    enabled:true,unit:"V",coupling:"DC",probeRatio:10,
    voltsPerDiv:1,offset:0,bandwidthLimitHz:20000000,inverted:false
}));
console.log(await oTestInstrument.configureTimebase({
    mode:"MAIN",delayed:false,secondsPerDiv:0.0005,offsetSeconds:0
}));
console.log(await oTestInstrument.configureTrigger({
    mode:"EDGE",source:1,slope:"RISING",levelVolts:0.5,sweep:"AUTO"
}));
console.log(await oTestInstrument.getInstrumentErrors());
await oTestInstrument.run();
console.log(await oTestInstrument.getAcquisitionStatus());
await oTestInstrument.stop();
console.log(await oTestInstrument.getAcquisitionStatus());
await oTestTransport.disconnect();
```

Set the physical probe to 10X before testing the channel configuration. Verify actual settings against the Rigol display, verify empty mismatch arrays and a clean error report, and compare reported states with the front panel. Restore the desired physical scope settings after the test. On any failure, record console output, disconnect the test transport (power-cycle if required), and reconnect through Studio. Repeat the existing screenshot and live-refresh acceptance checks to confirm unchanged behaviour.

