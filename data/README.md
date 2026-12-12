# Local diagnostic data

Use this directory for user-managed data, separate from application resources in ../res/ and standalone tool pages in ../tools/.

Suggested filenames:

| File | Purpose |
| --- | --- |
| equipment-inventory.json | Reusable equipment and probe specifications (oscilloscope.inventory.v1) |
| diagnostic-session.json | Complete AI-prepared session, embedded PCB images, overlays, equipment snapshot, storyboard, actual findings and evidence (vibediagnostics.session.v2) |
| diagnostic-report.json | Legacy optional report; v2 uses the complete session for AI exchange |
| pcb-annotated.png | Annotated board image |
| oscilloscope-log.json | Exported communication log |
| CH1-waveform.csv | Example waveform export filename |
| example-session.json | Loadable text-only v2 example (no real hardware or PCB assumed) |
| read-only.json | Version-controlled Rigol-compatible SCPI example, imported manually |

Use distinct filenames or local subdirectories for different cases and keep backups as needed.

Open and save these files using the application's browser file picker and save/download controls. Supported browsers may update the explicitly selected session file directly after permission; other browsers download the complete document. Choose this directory in the browser's save dialog or move the downloaded files here. A normal browser page cannot silently select a local folder or write arbitrary filesystem paths. The application does not fetch files from this directory on startup; no server or network connection is required.

Private user data is excluded from Git by default. Only this README and the two checked-in examples are explicitly allowlisted. Do not commit or publish actual equipment inventories, serial numbers, PCB images, session evidence, credentials or other sensitive material. Ignoring files does not remove previously tracked data.
