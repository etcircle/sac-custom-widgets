When finishing changes:
1. Run `node --check test-widget\main.js` to catch syntax errors.
2. Validate the widget manifest with `Get-Content test-widget\main.json | ConvertFrom-Json | Out-Null` (fails if JSON invalid).
3. Rebuild the distributable ZIP if the widget code changed: `if (!(Test-Path dist)) { New-Item dist -ItemType Directory | Out-Null }; Compress-Archive -Path test-widget\* -DestinationPath dist\dis-headless-writer.zip -Force`.
4. (Manual) Upload the ZIP in SAC > Administration > Custom Widgets, drop it onto a story, run the `generateAndUpload` flow, and confirm data reaches the target model.