#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/../msix.ps1"

function Assert-Rejected([scriptblock]$Action, [string]$Expected) {
    try { & $Action | Out-Null }
    catch {
        if ($_.Exception.Message -like "*$Expected*") { return }
        throw
    }
    throw "Expected error containing '$Expected'"
}

foreach ($invalid in '1.2.3-beta.1', '1.2.3.4', '0.2.1', '65536.1.1', '1.65536.1', '1.0.65536', '01.2.3') {
    Assert-Rejected { New-MsixManifest x64 $invalid } 'Unsupported MSIX version'
}
Assert-Rejected { New-MsixManifest ia32 '1.2.3' } 'Arch'

$testApp = Join-Path ([IO.Path]::GetTempPath()) "owa msix test $([guid]::NewGuid())"
try {
    New-Item -ItemType Directory -Path "$testApp/resources" -Force | Out-Null
    Assert-Rejected { Assert-MsixPayload $testApp x64 } 'app.asar'
    Set-Content -LiteralPath "$testApp/resources/app.asar" -Value fixture
    foreach ($arch in 'x64', 'arm64') {
        $manifest = New-MsixManifest $arch '1.13.65535'
        $identity = $manifest.Package.Identity
        $application = $manifest.Package.Applications.Application
        if ($identity.Version -ne '1.13.65535.0' -or $identity.ProcessorArchitecture -cne $arch -or
            $application.Executable -cne 'app\OWA Widget.exe' -or
            $application.EntryPoint -ne 'Windows.FullTrustApplication' -or
            $manifest.Package.Capabilities.Capability.Name -ne 'runFullTrust') {
            throw "Incorrect manifest for $arch"
        }
        # A PE header with no sections or code is enough to test the machine check.
        $header = [byte[]]::new(512)
        $header[0] = 0x4d
        $header[1] = 0x5a
        $header[60] = 64
        $header[64] = 0x50
        $header[65] = 0x45
        $machine = if ($arch -eq 'x64') { 0x8664 } else { 0xaa64 }
        [BitConverter]::GetBytes([uint16]$machine).CopyTo($header, 68)
        $header[84] = 240
        $header[88] = 0x0b
        $header[89] = 0x02
        [IO.File]::WriteAllBytes("$testApp/OWA Widget.exe", $header)
        Assert-MsixPayload $testApp $arch
        $wrong = if ($arch -eq 'x64') { 'arm64' } else { 'x64' }
        Assert-Rejected { Assert-MsixPayload $testApp $wrong } 'executable'
    }
    New-Item -ItemType Directory -Path "$testApp/resources/mcp" | Out-Null
    Assert-Rejected { Assert-MsixPayload $testApp arm64 } 'MCP'
} finally {
    Remove-Item -LiteralPath $testApp -Recurse -Force
}
Write-Host 'MSIX manifest and payload tests passed'
