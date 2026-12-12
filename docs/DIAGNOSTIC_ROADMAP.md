# Diagnostic test bench roadmap

The central abstraction is the diagnostic session and interactive test protocol. Instruments, probes and other test equipment are resources chosen per measurement, not the application's centre. Automation is optional: SCPI instruments may execute validated requests, whereas manual devices produce explicitly entered observations. Every result should retain its point, setup, equipment and uncertainty provenance.

## Protocol flow

Case and board → hypothesis / objective → ordered measurement step → equipment and connection plan → user verifies physical setup → manual measurement or explicit instrument action → recorded result → interpretation → next step.

An interactive PCB map and protocol editor are available as an early foundation preview, brought forward from v0.5.2 without claiming the completed milestone. Equipment manager and component marking helper are standalone pages. The scope console is one tool. Version remains 0.4.0 until the next complete release.

| Version | Milestone |
|---|---|
| v0.4.1 | Synchronized multi-channel acquisition, with actual acquisition identity/timing and explicit distinction from sequential channel reads |
| v0.4.2 | Diagnostic requests and automated measurements, capability validation, readback and manual safety gates |
| v0.4.3 | Unified results and AI clipboard exchange; capture-to-step association and structured evidence |
| v0.5.0 | Advanced numerical signal analysis |
| v0.5.1 | Persistent diagnostic sessions, multiple evidence attachments and history |
| v0.5.2 | Interactive PCB mapping, multiple board views, richer annotations and measurement overlays |
| v0.6.0 | Optional direct AI connectivity, explicit opt-in and local/manual workflow preserved |

## Current preview

One photo per session with normalized point coordinates, ordered measurement steps, multiple equipment/probe bindings per step, manual expected/observed results, saved inventory snapshots, session JSON export/import, annotated PNG and structured text report. Text-only connections permit diagnosis before a photo is available. Equipment records include user-entered specifications and source references; reference templates are not a safety certification. A URI can stage one protocol step or a scope script. No automatic hardware execution, cross-tab result transfer, multiple photo views, automatic component recognition, persistent browser database, or AI service calls yet.

Local session and equipment files belong in data/ alongside exported evidence. This is a user-managed directory, not an automatically loaded runtime dependency. See [data directory guidance](../data/README.md).

## Next steps

Provide a typed measurement request and evidence model spanning manual and SCPI tools, attach scope captures/CSV to stable step IDs, then integrate equipment capability and safety validation. Keep all runtime code client-side and classic script loaded. Keep a user-controlled file workflow even when optional AI connectivity is added.
