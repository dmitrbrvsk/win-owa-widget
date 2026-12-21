$ErrorActionPreference = 'Stop'

New-Item -ItemType Directory -Force smoke | Out-Null
$env:OWA_DEMO = '1'
$env:OWA_SMOKE_SHOT = (Resolve-Path smoke).Path + '\popup.png'
# The app exits 0 only when all six pages rendered and the calendar is maximized (see OWA_SMOKE_SHOT in src/main/index.ts).
yarn exec electron .
if ($LASTEXITCODE -ne 0) { throw "Smoke failed with exit code $LASTEXITCODE" }
