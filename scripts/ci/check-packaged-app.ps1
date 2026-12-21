$ErrorActionPreference = 'Stop'

function Wait-WidgetReady {
    param($Process, [string]$Profile, [int]$TimeoutMs = 30000, [int]$StableMs = 2000)
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $readyAt = $null
    $log = $null
    while ($clock.ElapsedMilliseconds -lt $TimeoutMs) {
        if ($Process.HasExited) { throw "Packaged app exited ($($Process.ExitCode))" }
        if (-not $log) {
            $log = Get-ChildItem -Path $Profile -Recurse -Filter 'owa-widget.log' -File |
                Select-Object -First 1
        }
        if ($log) {
            $text = Get-Content -LiteralPath $log.FullName -Raw
            if ($text -match 'page failed to load|renderer gone|preload error|ipc: rejected|uncaught|unhandled') {
                throw 'The packaged app reported a runtime failure'
            }
            if ($text -match 'start: OWA Widget' -and $text -match 'renderer ready') {
                if ($null -eq $readyAt) { $readyAt = $clock.ElapsedMilliseconds }
                if ($clock.ElapsedMilliseconds - $readyAt -ge $StableMs) { return }
            } else {
                $readyAt = $null
            }
        }
        Start-Sleep -Milliseconds 250
    }
    throw "Packaged app did not become ready within $TimeoutMs ms"
}

# Tests dot-source the readiness check without launching Electron.
if ($MyInvocation.InvocationName -eq '.') { return }

$data = Join-Path $env:RUNNER_TEMP ("owa-profile-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $data | Out-Null
try {
    '{"account":{"serverUrl":""}}' | Set-Content -Path (Join-Path $data 'settings.json') -Encoding utf8
    $exe = (Resolve-Path "$env:APP_DIR/OWA Widget.exe").Path
    $app = Start-Process -FilePath $exe -ArgumentList ('--user-data-dir="{0}"' -f $data) -PassThru
    Wait-WidgetReady -Process $app -Profile $data
} finally {
    if ($app -and -not $app.HasExited) {
        $app.Kill($true)
        [void]$app.WaitForExit(5000)
    }
    Get-ChildItem -Path $data -Recurse -Filter 'owa-widget.log' -File | Get-Content
    Remove-Item -LiteralPath $data -Recurse -Force -ErrorAction SilentlyContinue
}
