# Build native x64 and ARM64 standalone adapters from matching official Node archives.
# Node SEA requires the exact same runtime version as the blob generator.
#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
Import-Module Microsoft.PowerShell.Security
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Use the built-in cryptography API even when the file hash cmdlet is unavailable.
function Get-ArchiveSha256([string]$path) {
    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    $stream = $null
    try {
        $stream = [System.IO.File]::OpenRead($path)
        return [System.BitConverter]::ToString($sha256.ComputeHash($stream)).Replace('-', '')
    } finally {
        if ($null -ne $stream) { $stream.Dispose() }
        $sha256.Dispose()
    }
}

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$pinnedNode = [System.IO.File]::ReadAllText((Join-Path $root '.nvmrc')).Trim()
$version = (& node -p 'process.version').Trim()
if ($LASTEXITCODE -ne 0 -or $version -ne "v$pinnedNode") {
    throw "Use the pinned Node.js $pinnedNode runtime to build standalone MCP."
}
$work = Join-Path ([System.IO.Path]::GetTempPath()) ("owa-sea-" + [guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $base = "https://nodejs.org/dist/$version"
    $checksums = (Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt").Content
    foreach ($arch in @('x64', 'arm64')) {
        $name = "node-$version-win-$arch.zip"
        $archive = Join-Path $work $name
        $escaped = [regex]::Escape($name)
        $match = [regex]::Match($checksums, "(?m)^([a-fA-F0-9]{64})\s+$escaped\r?$")
        if (-not $match.Success) { throw "No official checksum for $name" }
        Invoke-WebRequest -UseBasicParsing "$base/$name" -OutFile $archive
        if ((Get-ArchiveSha256 $archive) -ne $match.Groups[1].Value) {
            throw "Checksum mismatch: $name"
        }
        [System.IO.Compression.ZipFile]::ExtractToDirectory($archive, $work)
        $nodeDir = Join-Path $work "node-$version-win-$arch"
        $target = Join-Path $nodeDir 'node.exe'
        # The upstream signature covers the unmodified Node binary, not our application.
        # Remove it using the Windows SDK before resource injection; never ship a stale signature.
        $signTool = (Get-Command signtool.exe -ErrorAction SilentlyContinue).Source
        if (-not $signTool) {
            $sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
            if (Test-Path $sdk) {
                $signTool = Get-ChildItem $sdk -Recurse -Filter signtool.exe -File |
                    Where-Object { $_.Directory.Name -eq 'x64' } |
                    Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
            }
        }
        if ((Get-AuthenticodeSignature $target).Status -ne 'NotSigned') {
            if (-not $signTool) { throw 'Windows SDK SignTool is required to remove the upstream Node signature.' }
            & $signTool remove /s $target
            if ($LASTEXITCODE -ne 0) { throw 'Could not remove upstream signature' }
        }
        $out = Join-Path $root "dist/mcp-standalone/$arch"
        New-Item -ItemType Directory -Force $out | Out-Null
        & node (Join-Path $PSScriptRoot 'build-mcp-sea.mjs') $target (Join-Path $out 'owa-widget-mcp.exe') (Join-Path $root 'dist/mcp/index.cjs')
        if ($LASTEXITCODE -ne 0) { throw "SEA build failed for $arch" }
        if ((Get-AuthenticodeSignature (Join-Path $out 'owa-widget-mcp.exe')).Status -ne 'NotSigned') {
            throw 'The generated adapter still contains an invalid upstream signature.'
        }
        Copy-Item (Join-Path $nodeDir 'LICENSE') (Join-Path $out 'NODE-LICENSE.txt') -Force
    }
} finally {
    Remove-Item $work -Recurse -Force
}
