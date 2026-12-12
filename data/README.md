# Local diagnostic data

Use this directory for user-managed data, separate from application resources in ../res/ and standalone tool pages in ../tools/.

Suggested filenames:

| File | Purpose |
| --- | --- |
| equipment-inventory.json | Reusable equipment and probe specifications (oscilloscope.inventory.v1) |
| diagnostic-session.json | Restorable session, PCB photo, annotations, ordered steps, results and equipment snapshot (oscilloscope.pcb.v1) |
| diagnostic-report.json | Structured diagnostic report for manual AI exchange (oscilloscope.pcb.report.v1) |
| pcb-annotated.png | Annotated board image |
| oscilloscope-log.json | Exported communication log |
| CH1-waveform.csv | Example waveform export filename |
| read-only.json | Version-controlled Rigol-compatible SCPI example, imported manually |

Use distinct filenames or local subdirectories for different cases and keep backups as needed.

Open and save these files using the application's existing browser file picker and download controls. Choose this directory in the browser's save dialog or move the downloaded files here. A normal browser page cannot silently select a local folder or write arbitrary filesystem paths. The application does not fetch files from this directory on startup; no server or network connection is required.

Private user data is excluded from Git by default. Only this README and the checked-in sample profile are explicitly allowlisted. Do not commit or publish actual equipment inventories, serial numbers, PCB images, session evidence, credentials or other sensitive material. Ignoring files does not remove previously tracked data.
