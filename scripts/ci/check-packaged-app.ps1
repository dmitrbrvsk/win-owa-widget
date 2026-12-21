$ErrorActionPreference = 'Stop'

$data = Join-Path $env:RUNNER_TEMP 'owa-profile'
New-Item -ItemType Directory -Force $data | Out-Null
'{"account":{"serverUrl":""}}' | Set-Content -Path (Join-Path $data 'settings.json') -Encoding utf8
$exe = (Resolve-Path "$env:APP_DIR/OWA Widget.exe").Path
$p = Start-Process -FilePath $exe -ArgumentList "--user-data-dir=$data" -PassThru
Start-Sleep -Seconds 15
$alive = -not $p.HasExited
$log = Get-ChildItem -Path $data -Recurse -Filter 'owa-widget.log' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($log) { Get-Content $log.FullName } else { Write-Host 'no log file found' }
Get-Process -Name 'OWA Widget' -ErrorAction SilentlyContinue | Stop-Process -Force
if (-not $alive) { throw 'the packaged app exited' }
if (-not $log) { throw 'the packaged app wrote no log' }
$text = Get-Content $log.FullName -Raw
if ($text -notmatch 'start: OWA Widget') { throw 'no start entry in the log' }
if ($text -notmatch 'renderer ready') { throw 'the packaged UI did not render with CSS and a working preload bridge' }
if ($text -match 'page failed to load|renderer gone|preload error|ipc: rejected|uncaught|unhandled') { throw 'the log reports a failure' }
