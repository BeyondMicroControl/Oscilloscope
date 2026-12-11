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

Future channel, timebase, trigger and dual-channel controls should extend this capability contract rather than placing manufacturer-specific commands in Studio.
