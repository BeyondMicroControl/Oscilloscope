# Oscilloscope Studio Coding Style Guide

This document defines the basic coding conventions for contributing to Oscilloscope Studio. The main goals are readability, predictable structure, easy debugging, and compatibility with the existing vanilla JavaScript codebase.

Based on the [RetroAppleJS coding style guide](https://github.com/RetroAppleJS/RetroAppleJS.github.io/blob/main/docs/CODING_STYLE.md) and the [homeEditor JavaScript coding conventions](https://github.com/flyingzebra/homeEditor/blob/main/docs/CODING_CONVENTIONS.md). The latter takes precedence for browser-side object containers, instance naming, executable-block formatting and JSON-like data layout.

## 1. File Loading

All first-party JavaScript and CSS required by the **application and built-in UI** must be declared explicitly as static `<script src="...">` and `<link rel="stylesheet" href="...">` includes in the relevant HTML entry point (`index.html` or a page under `tools/`). This includes code and styles for optional built-in features: an optional UI may be initialized on demand, but its application files are still included statically.

**Do not dynamically load any integral project code or styles.** In particular, do not create script or stylesheet elements at runtime, use dynamic `import()`, or retrieve bundled JavaScript/CSS through `fetch()` or XHR. A built-in module must not load other built-in modules or styles behind the scenes. Use classic scripts, not ES modules (`type="module"`, static `import`, or `export`), so the application can be opened directly from the local filesystem without an HTTP server.

```html
<link rel="stylesheet" href="res/studio.css">
<script src="res/USBTMC.js"></script>
<script src="res/SCPI.js"></script>
```

The loading order in each HTML entry point must reflect dependencies between modules. Avoid hidden dependencies on files loaded indirectly by another module. Default simulation data and JSON-like datasets belonging to a container must be declared inline inside that container, not retrieved using `fetch()` from a required external JSON file. Other built-in configuration may reside in explicitly loaded static JavaScript. An optional in-memory seed or user-initiated import may be supported, but must not be a required dependency. Standalone `file://` operation is a primary requirement; WebUSB permission remains subject to browser policy.

**User-loaded code is a separate, ephemeral mechanism.** Users may upload their own measurement profiles or command scripts through dedicated user-facing tools. Such user-supplied content is runtime input, not part of the application's integral codebase: do not add it as a script include, bundle private user data into the application distribution, or treat its execution as an exception permitting the dynamic loading of built-in project modules. 


### 1.1. Directory organization

- res/ contains all first-party JavaScript and CSS includes. The main page uses res/... paths; standalone pages under tools/ use ../res/... paths.
- tools/ contains standalone HTML entry points, not their JavaScript or CSS.
- data/ contains user-managed session JSON, equipment inventories, measurement profiles and exported evidence. Checked-in examples may be stored here, but private files must remain untracked by default.
- docs/ and tests/ contain documentation and optional development tests.

User data is imported through explicit file selection and exported through browser-native downloads. Do not make a data file a required runtime include, automatically fetch local data, or assume unrestricted local filesystem access. Built-in defaults and reference templates remain inline in their owning JavaScript containers.

---

## 2. Object Containers

Use a **top-level named constructor function** for new browser-side object containers. Put public state and callable methods directly on `this`; keep internal helpers local to the constructor. Each instance must own its own mutable state and datasets.

```javascript
function Acquisition()
{
    this.configuration = {
        "channel": 1,
        "sampleCount": 1200,
        "supportedChannels": [1,2]
    };
    this.isRunning = false;

    function validChannel(channel) { return channel === 1 || channel === 2; }

    this.selectChannel = function(channel)
    {
        if (!validChannel(channel))
        {
            throw new RangeError("Invalid channel");
        }
        this.configuration.channel = channel;
    };

    this.reset = function()
    {
        this.isRunning = false;
    };
}

var oAcquisition = new Acquisition();
```

Group related constants/configuration, state, initialization and public methods in the same container. Keep private helpers local and expose only the public API required by consumers.

**Do not introduce** an IIFE, UMD wrapper, factory, `class`, `prototype` forwarding, `module.exports`, `export default`, or explicit `globalThis` assignment just to define a browser-side object container. A normal static classic script makes the top-level constructor available to subsequent classic scripts. Independent instances do not require classes.

Existing classes and namespace wrappers may remain for compatibility until they are deliberately migrated. Preserve callers and behaviour when adapting actively modified code; avoid adding a second wrapper convention.

---

## 3. Naming

Use descriptive names. Constructors use PascalCase. Public methods and properties normally use camelCase, with established technical names retained.

**Primary instance naming:** use a lowercase `o` prefix followed by the constructor name, preserving capitalization, e.g. `var oAcquisition = new Acquisition();`. Clear established abbreviations are acceptable. For multiple instances, use descriptive suffixes, e.g. `oWaveformViewPreview`. Apply this to new and actively modified code; do not rename existing references solely for style.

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

Avoid unnecessary global variables. Top-level named constructors are the intended public entry points for classic scripts. Keep subsystem state inside its object instance and private helpers inside its constructor.

```javascript
function Display()
{
    this.channel = 1;
    this.zoom = 1;
    this.offset = 0;
}

var oDisplay = new Display();
```

Do not introduce an explicit global namespace or wrapper solely to expose a constructor. Consumers should call public methods instead of depending on internal data layout.

The existing `OSCILLOSCOPE` namespace and its public interfaces may remain while legacy components are migrated in focused changes. Do not remove them or rename callers solely for style.

---

## 6. UI and Application Logic

Keep instrument and measurement logic separate from UI logic whenever practical.

Prefer:

```javascript
oAcquisition.selectChannel(channel);
oUI.updateChannelStatus();
```

rather than making `oAcquisition` directly manipulate unrelated DOM elements.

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

Use **four spaces**, never tabs. Use Allman braces for multiline executable blocks: functions, conditions, loops and exception handling.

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

**Data literals are the exception:** object literal braces may follow `=` or `:` on the same line. JSON-like values are not executable blocks.

A simple function may use a single-line declaration and body when the whole line is normally under 100 characters and easier to scan inline.

```javascript
this.getChannel = function() { return this.channel; };
function clone(x) { return JSON.parse(JSON.stringify(x)); }
```

Optional alignment of related assignments is acceptable when it genuinely improves readability. Use multiline Allman formatting for functions containing branching, loops or more complex logic. Do not compress `if`, `for` or `try` blocks just to save lines. The 100-character guideline applies to one-line functions, not all source lines.

Use semicolons for assignments and expressions, but not after function declarations.

### 8.1. JSON-like datasets

Prefer compact arrays of simple scalar values, omitting unnecessary spaces after commas in compact data arrays. Keep substantial records and nested structures multiline, with one logical object per multiline block in complex arrays.

```javascript
this.DB = {
    "channels": [
        {
            "id": 1,
            "coupling": ["DC","AC","GND"],
            "probeFactors": [1,10,100]
        },
        {
            "id": 2,
            "coupling": ["DC","AC","GND"],
            "probeFactors": [1,10,100]
        }
    ]
};
```

- Wrap long arrays when needed for readability, not because of automatic pretty-printing.
- Small result objects may remain inline, e.g. `{ count: 1200, channel: 1 }`.
- Static datasets should use JSON-compatible literals: double-quoted keys and strings, no trailing commas, and no functions inside data.
- JavaScript comments may surround records; standalone JSON cannot contain comments.
- Avoid both sprawling pretty-printing and unreadable minification.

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

Apply the constructor and formatting conventions to new and actively modified code. Avoid formatting-only rewrites of unrelated legacy files unless explicitly requested. Document exceptions that improve clarity or compatibility. Preserve existing public APIs during incremental migration.

## Review Checklist

- [ ] Named plain constructor with public members directly on `this`.
- [ ] Primary instance uses an `o`-prefixed name.
- [ ] Mutable defaults are per-instance and inline; no required external JSON request.
- [ ] Allman braces for multiline executable blocks; compact simple functions where helpful.
- [ ] Short scalar arrays compact; nested data structures readable.
- [ ] No unnecessary wrappers, factories, prototype forwarding or browser module exports.
- [ ] All built-in scripts and styles loaded explicitly from `res/` by their HTML entry points.
- [ ] Public API compatible with existing callers; separate instances and relevant instrument operations tested.
- [ ] Browser demo works from `file://`, subject to browser WebUSB policy.

---

## Guiding Principle

Oscilloscope Studio communicates with laboratory instruments, and its source should remain straightforward to understand.

Prefer:

**clear code over clever code, explicit behaviour over hidden behaviour, and small reusable components over unnecessary abstraction.**
