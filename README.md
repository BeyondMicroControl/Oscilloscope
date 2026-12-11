# Oscilloscope
SCPI web interface for vibe analysis

## Oscilloscope Studio v0.2

A dependency-free browser console for direct USBTMC communication with laboratory instruments. Initial target: RIGOL DS1202Z-E (USB VID 1AB1, PID 0517).

### Run locally on macOS

Clone the repository and from its root run:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open http://localhost:8000 in Chrome or Edge for local testing, or use the hosted application at https://beyondmicrocontrol.github.io/Oscilloscope/ when the changes are deployed. HTTPS static hosting also works; no server-side USB bridge is required. Do not open index.html directly as a file.

Disconnect WebUSBTMC, Ultra Sigma, and any VM that holds the USB device. Use the rear USB device port; choose Computer for the USB device setting where applicable. Click Connect USB, select the Rigol, then Identify. The USB descriptor may identify it as DS1000Z Series rather than the precise model.

On Windows, Chrome may need a WinUSB binding; changing drivers can break VISA/Ultra Sigma. On Linux, USB permissions may be required. Safari and Firefox do not support WebUSB.

### First hardware acceptance checks

1. Identify returns the instrument model, serial and firmware.
2. Execute `:CHAN1:DISP ON;:CHAN2:DISP OFF;:TIM:SCAL 0.001`.
3. Query `:CHAN1:DISP?`, `:CHAN2:DISP?`, and `:TIM:SCAL?` individually (expect 1, 0, and 0.001), then `:SYST:ERR?`.
4. Capture PNG and verify the image matches the scope display.
5. Import profiles/read-only.json, review the script, execute, and export the log.
6. Disconnect and reconnect.

### Architecture

- js/USBTMC.js: interface discovery, bulk endpoints, USBTMC framing, EOM response assembly, timeout and disconnect handling.
- js/SCPI.js: text commands, binary blocks, sequential scripts and logging.
- js/Rigol_DS1000Z.js: model-specific identification and PNG screenshot and NORMAL/BYTE waveform acquisition.
- js/Studio.js: user interface, file import and export.
- profiles/: example measurement profiles. Import never executes automatically.

JSON profiles accept a name, description, commands array, and optional measurements array. Each entry is one SCPI message; each query is read before continuing. Binary screenshots use a dedicated button. Manual waveform snapshots are supported; no continuous acquisition or automatic capture flags yet. Commands can alter instrument state; inspect before running. The app does not set physical probe switches or establish electrical safety. Scope grounds are earth-referenced.

Transport failures invalidate the connection; disconnect/reconnect, and power-cycle the instrument if pending I/O remains. Standard USBTMC framing is implemented; firmware-specific quirks, USBTMC class clear/abort, and sustained large-data transfer still need hardware testing. Instrument SCPI errors do not necessarily raise USB errors; query the error queue separately.

### Tests

Run `npm test` (Node 18+). No npm dependencies. Tests exercise packet framing, response validation, binary block parsing and command sequencing using mocks. Physical instrument testing is still required.

References: [RIGOL DS1000Z-E programming guide](https://www.batronix.com/files/Rigol/Oszilloskope/DS1000Z-E/DS1000Z-E-ProgrammingGuide.pdf), [USB-IF USBTMC specification](https://www.usb.org/document-library/test-measurement-class-specification).

### Waveform acquisition (v0.2)
Select CH1 or CH2 and click Acquire waveform. The selected channel must be enabled. NORMAL/BYTE mode retrieves up to 1200 display points, not deep acquisition memory. For stable data, stop the scope manually first; the app does not change run/stop state. Calibration is read from the ten-field waveform preamble: t=(i-xref)*dx+x0; V=(byte-y0-yref)*dy. Plot auto-scales vertically; horizontal zoom/pan, pointer sample inspection, min/max/mean/RMS/Vpp and CSV export are provided. Statistics are calculated from the full captured display waveform, not the zoomed region. Demo mode is explicitly simulated and needs no instrument. Check real amplitudes and time coordinates against a known calibration signal before relying on them. The waveform read settings are changed by acquisition and not restored; other channel/timebase settings are left unchanged. Deep memory, live refresh and simultaneous dual-channel acquisition are deferred.

### USBTMC troubleshooting
The driver tolerates packet-alignment trailers and assembles short bulk IN fragments belonging to the same USBTMC response. Length errors report declared/received/requested sizes and the 12-byte header. Export the communication log if identification still fails. These compatibility changes require hardware verification.
