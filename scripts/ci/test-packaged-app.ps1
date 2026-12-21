$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/check-packaged-app.ps1"

$profileDir = Join-Path $env:RUNNER_TEMP ("readiness-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $profileDir | Out-Null
$path = Join-Path $profileDir 'owa-widget.log'
$mock = [pscustomobject]@{ HasExited = $false; ExitCode = 1 }
function Assert-Failure([string]$Expected) {
    try {
        Wait-WidgetReady -Process $mock -Profile $profileDir -TimeoutMs 500 -StableMs 0
    } catch {
        if ($_.Exception.Message -like "*$Expected*") { return }
        throw
    }
    throw "Expected $Expected"
}
try {
    Assert-Failure 'did not become ready'
    'start: OWA Widget' | Set-Content $path
    Assert-Failure 'did not become ready'
    'renderer ready' | Add-Content $path
    Wait-WidgetReady -Process $mock -Profile $profileDir -TimeoutMs 3000 -StableMs 100
    'renderer gone' | Add-Content $path
    Assert-Failure 'runtime failure'
    $mock.HasExited = $true
    Assert-Failure 'app exited'
} finally {
    Remove-Item -LiteralPath $profileDir -Recurse -Force
}
