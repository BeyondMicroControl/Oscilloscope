# VibeDiagnostics — Equipment JSON API (proposal)

Status: proposed interchange contract; not yet implemented. It extends `docs/SESSION_API.md` and the existing `ToolInventory` model. All documents are local UTF-8 JSON files, not HTTP requests. Examples below are synthetic and are not verified equipment specifications or measurement instructions.

## 1. Documents and versioning

- Individual equipment: `{ "schema": "vibediagnostics.equipment.v1", "item": { ... } }`.
- Inventory: `{ "schema": "vibediagnostics.inventory.v2", "items": [ ... ] }`.
- Session: `vibediagnostics.session.v3` for sessions containing the new equipment contract and structured setup references. Keep the existing session structure and findings; v3 changes the equipment snapshot and adds optional structured setup fields to steps and connections. New readers accept the legacy `oscilloscope.inventory.v1` and `vibediagnostics.session.v2` formats. Do not silently downgrade v3 sessions: older readers cannot reliably render the required preparation.
- Preserve the existing `category` field as the canonical equipment type; no duplicate `type` property. A registered category defines the standard configuration keys, value types, units, labels and constraints. An item declares the subset actually available on that physical device. Unknown capability is not supported capability.
- Stable IDs use `[A-Za-z0-9_-]{1,80}`. Item IDs are unique per inventory; image, axis, option and preset IDs are scoped to their owners. Each physical instance has a distinct equipment ID, even when the manufacturer and model match.

## 2. Equipment item

| Field | Type | Meaning |
| --- | --- | --- |
| id | string | Physical equipment identifier |
| category | string | Registered equipment type |
| label | string | Human-readable inventory label |
| manufacturer, model, connection, source, notes | string | Existing fields; blank if unknown |
| specifications | object | Existing static specifications, including verified ratings and limitations |
| images | array | Embedded equipment images; default [] |
| overviewImageId | string | Optional preferred overview image ID |
| annotations | array | Shared image annotations with equipment-specific links; default [] |
| configurationOptions | array | Available configuration axes; default [] |
| configurations | array | Optional named reusable presets; default [] |
| extensions | object | Optional namespaced, non-executable metadata |

Do not infer available options from a generic category. Sources should identify where the actual capability or limitation was established. A configuration option is not a safety certification.

### Example: individual passive probe definition

```json
{
  "schema": "vibediagnostics.equipment.v1",
  "item": {
    "id": "PROBE-01",
    "category": "passive-probe",
    "label": "Illustrative passive probe",
    "manufacturer": "",
    "model": "",
    "connection": "BNC",
    "source": "Illustrative example only; verify actual hardware",
    "notes": "Ratings, accessories and settings must be verified before use.",
    "specifications": {},
    "images": [],
    "annotations": [],
    "configurationOptions": [
      {
        "id": "attenuation",
        "label": "Attenuation",
        "kind": "enum",
        "options": [
          { "id": "x1", "label": "×1", "value": 1 },
          { "id": "x20", "label": "×20", "value": 20 }
        ]
      },
      {
        "id": "tip",
        "label": "Probe tip",
        "kind": "enum",
        "options": [
          { "id": "needle", "label": "Exposed probe tip", "value": "needle" },
          { "id": "hook", "label": "Spring-loaded hook tip", "value": "hook" }
        ]
      },
      {
        "id": "groundAccessory",
        "label": "Ground accessory",
        "kind": "enum",
        "options": [
          { "id": "clip", "label": "Ground lead with clip", "value": "clip" },
          { "id": "spring", "label": "Ground spring", "value": "spring" }
        ]
      },
      {
        "id": "colourRing",
        "label": "Identification ring",
        "kind": "enum",
        "options": [
          { "id": "yellow", "label": "Yellow", "value": "yellow" },
          { "id": "blue", "label": "Blue", "value": "blue" }
        ]
      }
    ],
    "configurations": [
      {
        "id": "x20-hook-yellow",
        "label": "×20, hook tip, yellow ring",
        "settings": {
          "attenuation": "x20",
          "tip": "hook",
          "colourRing": "yellow"
        },
        "imageIds": [],
        "notes": "Ground accessory and all safety conditions remain unspecified."
      }
    ]
  }
}
```

The ×1/×20 ratios and accessories are examples of what one actual probe might declare; do not assume any real model supports them. A fixed or installed identification marking is a static specification unless the ring can actually be changed. Presets can be partial; they do not imply unlisted settings or safety approval.

## 3. Configuration axes and presets

Each axis has `id`, `label`, `kind`, optional `notes`, and one of these definitions:

- `enum`: nonempty `options` array; each option has `id`, `label`, typed scalar `value`, optional `imageIds`, `notes`. A setting selects an option ID, not its display label.
- `number`: finite `min`, `max`, optional positive `step`, `unit`; a setting is a number in the specified unit. A range is a verified supported capability, not a generic default. If actual instrument supports only discrete values, use enum instead.
- `boolean`: setting is a JSON boolean.

Registered axes specify semantic units (e.g. Hz, V, s, ratio); use numeric values in these units rather than parsing display text. A preset consists of `id`, `label`, `settings` (axis ID to selected option ID or typed value), optional `imageIds` and `notes`. Presets reference declared axes/options, never duplicate them. No executable expressions, scripts or HTML. In the first release, incompatible combinations may be documented in notes; the engine must not present them as verified safe. A later structured constraint vocabulary can express dependencies and exclusions, with explicit versioning. Unknown required constraints should block automated preparation rather than being ignored.

## 4. Equipment type registry

Keep existing categories, and add standard typed axes for the most common equipment. Examples (not default capabilities):

| Category | Typical configuration keys |
| --- | --- |
| passive-probe | attenuation, tip, groundAccessory, colourRing |
| differential-probe | attenuation, inputAccessory, bandwidthLimitHz |
| current-probe | sensitivity, currentRangeA, coupling, orientation |
| oscilloscope, mini-scope | probeRatio, coupling, voltsPerDiv, bandwidthLimitHz, secondsPerDiv, triggerSource, triggerSlope, triggerLevelV |
| multimeter | mode, range, inputJack, leadAccessory |
| logic-analyser | logicThresholdV, sampleRateHz, channel, inputAccessory |
| conductivity-tester | mode, thresholdOhm, leadAccessory |
| waveform-generator | waveform, frequencyHz, amplitudeVpp, offsetV, outputLoadOhm |
| power-supply | voltageV, currentLimitA, outputChannel |
| shunt-resistor | connectionMode |
| other | locally described axes with explicit kinds |

The registry is separate from individual inventory documents. A new built-in category or standard axis requires a registry entry and documentation. Namespaced custom axes (e.g. `custom_fixtureMode`) can be represented by the same declarative schema and shown as manual instructions; unknown types should render generically as unsupported for automation, never map to arbitrary driver methods. Model-specific driver capabilities and device safety limits remain independent. Output activation is not a configuration preset action.

## 5. Equipment images and shared visual annotations

### 5.1 Image collection

Use the existing session image approach: `images` is an array of `{id,label,view,data}`. `view` is one of `overview`, `controls`, `connectors`, `accessory`, `configuration`, `other`. `data` contains the real Base64 data URI, MIME PNG/JPEG/WebP only. Optional `notes` describes the actual view. `overviewImageId` optionally identifies the preferred initial overview; it must reference an image of view `overview` on the same item. If absent, use the first overview in image array order; if none exists, the equipment remains usable with text-only guidance. Images on options, annotations and presets must reference an image owned by the same item. Photos are portable with the individual equipment file and with the inventory/session snapshot. No remote URLs or file paths are required.

Use the existing session limits as a baseline (8 MB raw per image, 40 megapixels, 64 MB aggregate JSON); allow up to 100 images and 500 annotations per equipment item, subject to the aggregate document limit. Browser decoding and dimension-dependent validation must occur before committing an import. Do not invent image bytes. All examples in this section are fragments, not complete importable files.

### 5.2 Common annotation geometry (PCB and equipment)

Extract the existing overlay rendering into a common JavaScript module, proposed `res/ImageAnnotations.js`. It receives an image, annotations, active annotation IDs and a selection callback; it owns geometry, overlay rendering, hit testing, coordinate conversion and crop extraction. It must not know about PCB test connections, equipment categories or configuration options. Calling applications resolve those semantic links. Reuse it for PCB mapping, Equipment Manager and Test Bench.

The shared annotation record has `id`, `imageId`, `shape`, `x`, `y`, `label` and optional `notes`. Existing `point` and `rect` shapes remain unchanged. Add `circle` in the v3 session and new equipment model. Circle geometry:

| Field | Type | Contract |
| --- | --- | --- |
| shape | string | `circle` |
| x, y | number | Centre, normalized against intrinsic image width and height respectively, each in [0,1] |
| radius | number | Radius as a fraction of the **shorter intrinsic image dimension**; > 0 and <= 0.5 |
| marker | string | Optional generic visible marker; required for equipment configuration circles, positive decimal integer string, 1–3 digits, no leading zero |

For decoded, orientation-normalized width `W` and height `H`, compute `cx=x*W`, `cy=y*H`, `r=radius*min(W,H)`. Require `cx-r >= 0`, `cy-r >= 0`, `cx+r <= W`, `cy+r <= H` (with a tiny floating-point tolerance). This keeps the geometry circular on portrait and landscape images alike. The renderer must preserve the image aspect ratio, account for letterboxing, and use the same transform for pointer hit testing, overlay positions and radii. Do not normalize the two radii independently or stretch the photo. The generic renderer uses a numbered circular badge when `marker` is present (no separate `markerStyle` property is required); the selected annotation also shows the circle extent. Keep badge text legible at different display sizes. Marker values are unique per image, not global IDs; changing a marker never changes its annotation ID or semantic link. Existing PCB point and rectangle records remain readable; optional markers on those shapes follow the same per-image uniqueness rule. PCB circle annotations may indicate regions but must not be used as precise electrical connection points; use a point for a node.

### 5.3 Equipment-specific annotation metadata

Equipment items gain `annotations` (default `[]`) and optional `overviewImageId`. In addition to common geometry, an equipment annotation may have:

| Field | Type | Contract |
| --- | --- | --- |
| configurationOptionId | string | References an existing configuration axis ID on the same equipment item. Configuration-linked annotations must be circles with numbered markers on an overview image. Omitted for ordinary equipment annotations. |
| detailImageIds | string[] | Optional ordered feature-level reference photographs, independent of any selected value; default [] |
| zoom | object | Optional automatic zoom parameters; currently only `padding` (finite number 1–4, default 1.5) |

`configurationOptionId` identifies the axis (e.g. `tip`), not the selected enum value (e.g. `hook`). Multiple circles may reference the same axis across overview images or on one image; a circle references at most one axis. Enum options retain `imageIds` for value-specific photos and optional `notes` for preparation instructions. Preset `imageIds` are whole-preset photos, not a substitute for value-specific evidence. Number/boolean axes can have feature-level images via annotations; a future value-specific media extension would require explicit semantics rather than treating a reference photo as proof of a numeric setting.

Example equipment fragment; actual images with the referenced IDs must be present in `images`:

```json
{
  "overviewImageId": "IMG-OVERVIEW",
  "annotations": [
    {
      "id": "ANN-01",
      "imageId": "IMG-OVERVIEW",
      "shape": "circle",
      "x": 0.24,
      "y": 0.45,
      "radius": 0.10,
      "marker": "1",
      "label": "Attenuation switch",
      "configurationOptionId": "attenuation",
      "detailImageIds": [],
      "zoom": {"padding": 1.5}
    },
    {
      "id": "ANN-02",
      "imageId": "IMG-OVERVIEW",
      "shape": "circle",
      "x": 0.82,
      "y": 0.30,
      "radius": 0.12,
      "marker": "2",
      "label": "Probe tip",
      "configurationOptionId": "tip",
      "detailImageIds": ["IMG-TIP-CONTEXT"],
      "zoom": {"padding": 1.5}
    }
  ],
  "configurationOptions": [
    {
      "id": "attenuation",
      "label": "Attenuation",
      "kind": "enum",
      "options": [
        {"id":"x1","label":"×1","value":1,"imageIds":["IMG-SWITCH-X1"]},
        {"id":"x20","label":"×20","value":20,"imageIds":["IMG-SWITCH-X20"]}
      ]
    },
    {
      "id": "tip",
      "label": "Probe tip",
      "kind": "enum",
      "options": [
        {"id":"needle","label":"Exposed needle tip","value":"needle","imageIds":["IMG-TIP-NEEDLE"]},
        {"id":"hook","label":"Spring-loaded hook tip","value":"hook","imageIds":["IMG-TIP-HOOK"],"notes":"Fit the hook tip and verify the actual installed accessory."}
      ]
    }
  ]
}
```

A photograph record has the same `id`, `label`, `view`, `data` structure as above. The bytes for `IMG-TIP-HOOK`, for example, must depict the actual hook configuration; do not generate or fabricate documentary photos of the user's equipment. The example ratios and geometry are illustrative only.

### 5.4 Automatic zoom and detail panel

Generate a square crop from original decoded image pixels, excluding overlay graphics. For a circle with pixel radius `r`, choose `side=min(2*r*padding,W,H)`, centre the square on `(cx,cy)`, then clamp its top-left to `[0,W-side]` and `[0,H-side]`. Round to pixel coordinates while keeping the crop nonempty and inside the image. Display the crop with its aspect ratio intact; upscaling cannot recover missing detail. This is a derived view and is not stored as a second Base64 image unless the user explicitly saves an editable copy. With no circle or a missing image, omit automatic zoom rather than invent a crop. A live zoom always reflects the currently saved overview and annotation geometry.

The side panel may display both the live overview crop and a dedicated photo together, or let the user toggle between them in limited space. Default priority for the selected axis/value is:

1. First value-specific photo from the selected enum option's `imageIds`, with other photos accessible in array order.
2. Feature-level photos from the focused annotation's `detailImageIds`.
3. Live crop from the focused circle.
4. Text-only instruction if no visual reference is available.

Even when a dedicated photo takes precedence, the live crop remains accessible if available. A preset photo may be displayed separately as a whole-configuration reference; it does not override the above order. Feature-level images and live crops must be labelled as overview/reference views, not as confirmation of the required option. If no value-specific photograph exists, show the required setting as text and clearly identify the absence of a matching photo. Do not show photos of unselected alternatives as the requested setting. Clicking a circle in Equipment Manager opens its axis editor and available values; selecting a value opens its matching photographs. In Test Bench, it selects visual guidance for the prepared setup only; it does not change the requested setting.

### 5.5 Photograph editing and lifecycle

The Equipment Manager supports upload, preview, labelling, reassignment, replacement, deletion, crop and rotation of equipment photographs. Allow the user to adjust a circle centre/radius and zoom padding interactively; the resulting live crop updates immediately. Allow saving a live crop as a new independent editable detail image with a fresh ID, then explicitly linking it to a feature or option. Never infer a configuration value from a crop. Optional image adjustments must not obscure or falsify relevant markings, switch position or physical accessories. Edits happen in a draft with Apply/Cancel; validate the candidate and all references before committing. Save the actual edited image bytes (orientation baked in), not CSS transforms, so imported copies display identically. Keeping the original as an additional image is supported; an automatic revision history is not required.

- Editing a photograph in place preserves its image ID and all valid references, provided it still depicts the same feature or option. An image depicting a different configuration must get a new ID and be explicitly reassigned.
- When editing an annotated image, transform every associated annotation into the new intrinsic coordinate system for crop/rotation or require the user to review and reposition affected annotations before committing. For a crop starting at `(left,top)` and new dimensions `W2,H2`, circle centre becomes `((cx-left)/W2,(cy-top)/H2)` and radius becomes `r/min(W2,H2)`. For 90° clockwise rotation, centre in continuous pixel coordinates becomes `(H-cy,cx)` and dimensions swap; radius in pixels stays unchanged. For other transformations or arbitrary replacement, require review; if geometry cannot be represented accurately, reposition it. A circle or region that would be clipped or invalid must be repositioned or explicitly removed; do not silently clamp its meaning or leave stale coordinates. Apply corresponding transforms to point/rect shapes. Do not discard configuration links or renumber automatically.
- A saved crop is a snapshot, not a live derivative; later edits to the overview do not alter it. The user can replace or recreate it. No stored source/provenance reference is required in this version.
- Deleting a referenced image or configuration axis requires a clear reference summary and explicit removal/reassignment of dependent links, or cancellation. A deleted overview also affects all its annotations and the primary overview selector. Reject dangling references and duplicate IDs/markers.
- Changes in Equipment Manager affect the inventory only. Prepared sessions retain their embedded image snapshots and requested settings; editing inventory photos cannot silently change an existing session or its historical findings.

## 6. Session integration

A session keeps a self-contained snapshot of the equipment inventory used by the AI. An individual item import is merged into the inventory, not into an already prepared session. Existing session snapshots remain unchanged.

Add `equipmentSetups` to a step: array of `{id,equipmentId,role,configurationId?,settings?,instructions?}`. `configurationId` references a preset on that item; `settings` may add or override its axis values. The effective settings are the preset settings merged with explicit settings. Omitted values remain unspecified. A role is a human-readable application context (e.g. CH1, CH2, global timebase). Each setup ID is unique within its step. Add optional `toolSetupId` and `accessorySetupId` to each existing connection; they must refer to a setup for that connection's tool and accessory, respectively. All setup equipment IDs must be in the snapshot and should be listed in `equipmentIds`.

Illustrative step fragment (the referenced scope, probe and PCB point must exist in the full session; this is not a standalone session):

```json
{
  "equipmentIds": ["SCOPE-01", "PROBE-01"],
  "equipmentSetups": [
    {
      "id": "probe-ch1",
      "equipmentId": "PROBE-01",
      "role": "CH1 probe",
      "configurationId": "x20-hook-yellow"
    },
    {
      "id": "scope-ch1",
      "equipmentId": "SCOPE-01",
      "role": "CH1",
      "settings": {"probeRatio": "x20", "coupling": "dc"}
    }
  ],
  "connections": [
    {
      "role": "CH1",
      "toolId": "SCOPE-01",
      "accessoryId": "PROBE-01",
      "toolSetupId": "scope-ch1",
      "accessorySetupId": "probe-ch1",
      "pointId": "P1",
      "referenceLocation": "Unspecified; verify before connecting",
      "setup": "Do not connect until ratings and the reference point are verified."
    }
  ]
}
```

The scope must declare the selected `probeRatio` and `coupling` option IDs. Check that the numeric probe attenuation and corresponding scope ratio match. If support is not established, do not specify unsupported settings; mark the test blocked pending verification. Distinct per-channel setups support different settings on one instrument. One physical probe cannot simultaneously be assigned conflicting configurations on different channels. Physical preparation and device command execution remain separate; no commands execute automatically on import or setup selection.

### 6.1 Automatic visual focus in a session

Add optional `visualFocus` to each `equipmentSetups` entry. It is an object containing required `configurationOptionId` and optional `annotationId`. The axis must exist on the referenced equipment and have an effective setting after resolving the preset plus overrides. If supplied, `annotationId` must refer to a circle on the same item linked to that axis. Focus cannot specify a different option value; the effective setup settings are authoritative. Example setup fragment:

```json
{
  "id": "probe-ch1",
  "equipmentId": "PROBE-01",
  "role": "CH1 probe",
  "settings": {"attenuation":"x20","tip":"hook","colourRing":"yellow"},
  "visualFocus": {"configurationOptionId":"tip","annotationId":"ANN-02"}
}
```

On entering a step, resolve all setup settings, then determine an initial visual focus for each setup. When an explicit focus exists, use its axis and optional annotation. Otherwise choose the first effective axis with a linked circle or a selected option photograph, in the item's `configurationOptions` array order; if no visual guidance is available, show the first effective axis as text. For an axis without an explicit annotation, choose the first matching circle on the preferred overview in annotation array order, then the first matching circle on another overview. Display the chosen circle's actual overview image, not a different primary image. If no circle exists, show the primary overview (if available) and the option photo or text independently. A setup with no settings displays general equipment details only. If only one shared preparation panel is visible, initially show the first setup in `equipmentSetups` order that has effective settings, else the first setup. Provide access to all assigned setups and all requested axes, including those without images.

Highlight the relevant circle, resolve the selected enum option's photographs, and show the automatic zoom and/or dedicated photograph using section 5.4. Subsequent user selection changes only the displayed focus, not the prepared configuration. Do not reset focus on checklist updates or other incidental re-renders. Recompute the initial focus when entering a different step or reopening a session. Focus is transient UI state; it is not a measurement, a confirmation, or a change to the original plan. A focus selection must never trigger SCPI commands or activate equipment.

### 6.2 Findings

The Test Bench displays effective settings, option/preset photos, reference and safety instructions, and user-checkable preparation actions before measurement. Findings should optionally retain `setupChecks` records `{setupId, status, notes}` with status `confirmed`, `different`, or `not-verified`. Actual deviations are observations, not edits to the prepared plan; revised measurements should have a new step if the original plan must change. Existing findings, action IDs, evidence and readings survive migration.

## 7. Import, export and compatibility

- Import equipment validates an individual definition, previews it and adds it to the current inventory. On duplicate equipment ID, explicitly choose cancel, replace, or add as a new physical instance with a fresh ID. Never silently overwrite or merge by model name.
- Import inventory retains its existing whole-inventory replacement semantics, with a clear warning/confirmation when unsaved changes exist. All imports validate atomically before mutation.
- Export equipment writes a self-contained individual item file; export inventory writes the entire inventory. Files belong under the project's local `data/` directory; browser download fallback remains supported.
- New readers migrate legacy items without losing specifications, notes or IDs. Legacy entries get empty configuration/image/annotation lists; do not infer equipment capabilities from free-text specifications. Existing sessions remain readable and need not be upgraded unless using new features. New sessions using structured configurations are v3; update session authoring docs and example files together.
- Reject duplicate or dangling references, malformed and oversized images, unsupported schema versions, invalid numeric values, and invalid settings. Preserve namespaced metadata when round-tripping. Unknown executable content is never interpreted. Validate setup references before opening a session; a syntactically valid setup is not proof of safe measurement.

## 8. Proposed implementation and acceptance tests

`res/ImageAnnotations.js` (shared geometry, rendering, selection, hit testing and crop extraction); `res/DiagnosticData.js` (inventory/individual validation and migration); a dedicated equipment type registry module (shared UI/model registry); `res/ToolManager.js` and `tools/ToolManager.html` (individual import/export, image management, typed controls and preset editor); `res/DiagnosticSession.js` (v3 validation and migration); `res/TestBench.js` (setup cards and findings); `docs/EQUIPMENT_API.md` and `docs/SESSION_API.md` (authoring contract); `data/` (illustrative examples); tests.

Acceptance criteria: one-item import does not delete existing items; duplicate IDs require an explicit choice; images round-trip and remain linked to configuration options; changing category cannot silently retain incompatible settings; invalid imports leave current data intact; old inventory/session examples still open; session references resolve to the right physical instance and channel; unavailable options and mismatched probe ratios are flagged; findings save without modifying the prepared equipment snapshot; all existing tests continue to pass. Additional visual acceptance criteria:

- A single equipment file round-trips overview images, circle geometry, marker numbers, axis links and per-value photographs without losing data.
- Circle stays circular at different display sizes, image orientations and letterboxed layouts; normalized position and hit testing remain correct.
- Automatic zoom uses the unannotated source pixels and remains in bounds near image edges; saved crops remain independent.
- Crop, rotation, replacement and cancellation preserve valid annotations and links or explicitly require review; stale geometry cannot be committed.
- A step requesting `tip=hook` initially focuses the correct linked circle and shows the hook photo, not a needle photo. Explicit focus overrides default axis order; manual navigation does not change requested settings.
- Multiple setups, multiple annotated views, missing photos and legacy text-only equipment render predictably; no image availability is mistaken for physical configuration verification.
- Invalid focus IDs, dangling references, duplicate markers and invalid circle geometry are rejected atomically; session v2/legacy data remain readable.
- Editing an inventory image does not alter a previously opened/saved session snapshot or historical findings.

Browser integration tests should cover uploads, image editing, overlay hit testing, focus, preview and manual confirmation. No driver automation is required in this increment.
