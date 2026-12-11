# Oscilloscope Studio Coding Style Guide

This document defines the basic coding conventions for contributing to Oscilloscope Studio. The main goals are readability, predictable structure, easy debugging, and compatibility with the existing vanilla JavaScript codebase.

Adapted from the [original coding style guide](https://github.com/RetroAppleJS/RetroAppleJS.github.io/blob/main/docs/CODING_STYLE.md).

## 1. File Loading

All first-party JavaScript and CSS required by the **application and built-in UI** must be declared explicitly as static `<script src="...">` and `<link rel="stylesheet" href="...">` includes in `index.html`. This includes code and styles for optional built-in features: an optional UI may be initialized on demand, but its application files are still included statically.

**Do not dynamically load any integral project code or styles.** In particular, do not create script or stylesheet elements at runtime, use dynamic `import()`, or retrieve bundled JavaScript/CSS through `fetch()` or XHR. A built-in module must not load other built-in modules or styles behind the scenes. Use classic scripts, not ES modules (`type="module"`, static `import`, or `export`), so the application can be opened directly from the local filesystem without an HTTP server.

```html
<link rel="stylesheet" href="css/studio.css">
<script src="js/USBTMC.js"></script>
<script src="js/SCPI.js"></script>
```

The loading order in `index.html` must reflect dependencies between modules. Avoid hidden dependencies on files loaded indirectly by another module. JSON configuration belonging to the application should be declared in an appropriate static JavaScript source file rather than fetched as another application include.

**User-loaded code is a separate, ephemeral mechanism.** Users may upload their own measurement profiles or command scripts through dedicated user-facing tools. Such user-supplied content is runtime input, not part of the application's integral codebase: do not add it to `index.html`, bundle it into the application distribution, or treat its execution as an exception permitting the dynamic loading of built-in project modules. 

---

## 2. Object Containers

Major subsystems should normally be grouped inside a clearly named object container.

```javascript
var ACQUISITION =
{
    channel: 1,
    isRunning: false,
    sampleCount: 0,

    reset: function()
    {
        this.isRunning = false;
        this.sampleCount = 0;
    },

    selectChannel: function(channel)
    {
        this.channel = channel;
    }
};
```

Use the following order inside an object:

1. constants and configuration
2. state/properties
3. initialization methods
4. public methods
5. helper/internal methods

Keep related state and behaviour together rather than spreading one subsystem over unrelated global functions.

Do not create classes merely for stylistic reasons. Prefer the existing object-container style unless inheritance or independent object instances are genuinely required.

---

## 3. Naming

Use descriptive names.

```javascript
waveformData
sampleCount
selectedChannel
updateDisplay()
readSamples()
```

Avoid unnecessary abbreviations except for well-established technical terminology such as:

```text
USB
USBTMC
SCPI
FFT
RMS
I/O
```

Constants should use uppercase names where practical:

```javascript
var HEADER_SIZE = 12;
var MAX_CHANNELS = 2;
```

Boolean variables should clearly describe a state:

```javascript
isConnected
isRunning
triggerEnabled
debugEnabled
```

---

## 4. Functions

A function should have one clear responsibility.

Prefer:

```javascript
function loadWaveform(data)
{
    parseWaveform(data);
    updateWaveformUI();
}
```

over large functions that mix parsing, instrument communication, UI handling, logging, and file operations.

If the same algorithm appears more than once, consider extracting it into a reusable function.

---

## 5. Global Namespace

Avoid adding unnecessary global variables.

Subsystem state should belong to its object container:

```javascript
var DISPLAY =
{
    channel: 1,
    zoom: 1,
    offset: 0
};
```

instead of:

```javascript
var displayChannel;
var displayZoom;
var displayOffset;
```

Existing public globals used by the application may remain global when changing them would unnecessarily complicate the architecture.

---

## 6. UI and Application Logic

Keep instrument and measurement logic separate from UI logic whenever practical.

Prefer:

```javascript
ACQUISITION.selectChannel(channel);
UI.updateChannelStatus();
```

rather than making `ACQUISITION` directly manipulate unrelated DOM elements.

UI event handlers should normally call subsystem methods rather than contain instrument or measurement logic themselves.

---

## 7. DOM Access

Reuse DOM references where an element is accessed repeatedly.

```javascript
var element = document.getElementById("instrumentStatus");
```

Avoid repeatedly searching the DOM inside high-frequency acquisition or rendering loops.

Do not place expensive DOM operations in acquisition or timing-critical code.

---

## 8. Formatting

Use four spaces for indentation.

Opening braces are placed on the next line:

```javascript
if (isRunning)
{
    updateWaveform();
}
else
{
    stopAcquisition();
}
```

The same style applies to functions, loops, objects, and conditionals.

Use semicolons consistently.

Keep lines reasonably short and expressions readable.

---

## 9. Comments

Comments should explain **why**, not merely repeat what the code already says.

Good:

```javascript
// USBTMC payloads are padded to a four-byte boundary.
```

Avoid:

```javascript
// Set channel to 1.
channel = 1;
```

Hardware-specific behaviour, undocumented instrument behaviour, timing assumptions, and compatibility workarounds should be documented particularly carefully.

---

## 10. Hardware Communication

When implementing instrument communication:

- prefer behaviour documented by original manuals, protocol specifications, or measured hardware;
- preserve timing-sensitive behaviour where relevant;
- document intentional deviations or approximations;
- avoid introducing browser/UI assumptions into hardware communication code;
- use hexadecimal notation for hardware and protocol values where this improves clarity.

```javascript
var VENDOR_ID = 0x1AB1;
var PRODUCT_ID = 0x0517;
```

---

## 11. Compatibility

Oscilloscope Studio should remain based on standard browser technologies whenever practical.

Prefer:

- vanilla JavaScript;
- standard HTML;
- standard CSS;
- browser-native APIs.

Avoid introducing frameworks or external dependencies for functionality that can reasonably be implemented within the existing codebase.

---

## 12. Changes and Refactoring

Keep contributions focused.

Do not combine an unrelated architectural refactor with a small bug fix.

When refactoring:

- preserve existing behaviour;
- deduplicate repeated code;
- reuse existing buffers and utilities where appropriate;
- avoid changing public interfaces unnecessarily;
- test affected instrument and application paths.

New code should fit the existing architecture rather than creating a second competing coding pattern.

---

## Guiding Principle

Oscilloscope Studio communicates with laboratory instruments, and its source should remain straightforward to understand.

Prefer:

**clear code over clever code, explicit behaviour over hidden behaviour, and small reusable components over unnecessary abstraction.**
