#Requires -Version 7.0
# Manifest generation and payload checks also run in the cross-platform tests.
function New-MsixManifest {
    param([ValidateSet('x64', 'arm64')][string]$Arch, [string]$Version)

    # Store reserves the fourth component. Never silently truncate a prerelease suffix.
    if ($Version -cnotmatch '^[1-9][0-9]{0,4}\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$' -or
        ($Version.Split('.') | Where-Object { [int]$_ -gt 65535 })) {
        throw "Unsupported MSIX version: $Version"
    }
    [xml]$manifest = Get-Content -LiteralPath "$PSScriptRoot/../build/msix/AppxManifest.xml" -Raw
    $manifest.Package.Identity.ProcessorArchitecture = $Arch
    $manifest.Package.Identity.Version = "$Version.0"
    return $manifest
}

function Assert-MsixPayload {
    param([string]$AppDir, [ValidateSet('x64', 'arm64')][string]$Arch)

    if (!(Test-Path -LiteralPath "$AppDir/resources/app.asar" -PathType Leaf) -or
        (Get-Item -LiteralPath "$AppDir/resources/app.asar").Length -eq 0) {
        throw "Missing or empty app.asar in $AppDir"
    }
    if (Test-Path -LiteralPath "$AppDir/resources/mcp") {
        throw 'MCP must be packaged separately'
    }
    # The build host is x64 even for ARM64 packages. Inspect the actual Electron executable.
    $expected = if ($Arch -eq 'arm64') { 'Arm64' } else { 'Amd64' }
    $stream = [IO.File]::OpenRead("$AppDir/OWA Widget.exe")
    try {
        $reader = [System.Reflection.PortableExecutable.PEReader]::new($stream)
        try {
            $machine = $reader.PEHeaders.CoffHeader.Machine.ToString()
            if ($machine -ne $expected) { throw "Expected $expected executable, found $machine" }
        } finally { $reader.Dispose() }
    } finally { $stream.Dispose() }
}
