## Purpose
Prototype custom SAP Analytics Cloud (SAC) widget that performs headless write-back to planning models via the Data Import Service (DIS). Demonstrates how to bypass table widgets/hidden-table anti-pattern by authenticating with `x-sap-sac-custom-auth`, fetching CSRF tokens, and pushing JSON payloads directly to `/api/v1/dataimport` endpoints.

## Structure
- `docs/` – whitepaper-style reference (“SAC Custom Widget - Customisation.md”) explaining motivation, architecture, and SAP guidance for DIS-based write-back, auth headers, eventing, batching, etc.
- `test-widget/main.json` – widget manifest exposing props (`apiUrl`, `modelId`, `chunkSize`), method `generateAndUpload`, and event `uploadCompleted`.
- `test-widget/main.js` – vanilla Web Component implementing the DIS upload (UI button hook, CSRF fetch, POST to factData, sample payload generator, event emitter).