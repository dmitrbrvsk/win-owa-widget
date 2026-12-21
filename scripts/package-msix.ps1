#Requires -Version 7.0
# Package the same hardened Electron directory as NSIS, without modifying its contents.
param([Parameter(Mandatory)][ValidateSet('x64', 'arm64')][string]$Arch)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/msix.ps1"
$root = (Resolve-Path "$PSScriptRoot/..").Path
$version = (Get-Content -LiteralPath "$root/package.json" -Raw | ConvertFrom-Json).version
$manifest = New-MsixManifest -Arch $Arch -Version $version
$folder = if ($Arch -eq 'arm64') { 'win-arm64-unpacked' } else { 'win-unpacked' }
$app = "$root/release/$folder"
Assert-MsixPayload -AppDir $app -Arch $Arch

$kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
$makeAppx = Get-ChildItem -Path "$kits/10.0.*/x64/makeappx.exe" -File |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending |
    Select-Object -First 1 -ExpandProperty FullName
if (!$makeAppx) { throw 'Install the Windows 10 or 11 SDK with x64 MakeAppx.exe' }

function New-MsixLogos([string]$Directory) {
    Add-Type -AssemblyName System.Drawing
    $source = [Drawing.Image]::FromFile("$root/build/icon.png")
    try {
        $sizes = @{ StoreLogo = 50; Square44x44Logo = 44; Square150x150Logo = 150 }
        foreach ($asset in $sizes.GetEnumerator()) {
            $size = $asset.Value
            $image = [Drawing.Bitmap]::new($size, $size)
            try {
                $graphics = [Drawing.Graphics]::FromImage($image)
                try {
                    $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                    $graphics.DrawImage($source, 0, 0, $size, $size)
                } finally { $graphics.Dispose() }
                $image.Save("$Directory/$($asset.Key).png", [Drawing.Imaging.ImageFormat]::Png)
            } finally { $image.Dispose() }
        }
    } finally { $source.Dispose() }
}

# Stage next to the output so that a failed build cannot publish a partial package.
$work = "$root/release/msix-$([guid]::NewGuid())"
$layout = "$work/layout"
$unpacked = "$work/unpacked"
$filename = "OWA-Widget-$version-$Arch.msix"
try {
    New-Item -ItemType Directory -Path "$layout/Assets" -Force | Out-Null
    Copy-Item -LiteralPath $app -Destination "$layout/app" -Recurse
    $manifest.Save("$layout/AppxManifest.xml")
    New-MsixLogos "$layout/Assets"

    & $makeAppx pack /d $layout /p "$work/$filename" /h SHA256 | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "MakeAppx pack failed ($LASTEXITCODE)" }
    & $makeAppx unpack /p "$work/$filename" /d $unpacked | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "MakeAppx unpack failed ($LASTEXITCODE)" }

    [xml]$packed = Get-Content -LiteralPath "$unpacked/AppxManifest.xml" -Raw
    if ($packed.Package.Identity.ProcessorArchitecture -cne $Arch -or
        $packed.Package.Identity.Version -ne "$version.0" -or
        $packed.Package.Applications.Application.Executable -ne 'app\OWA Widget.exe') {
        throw 'Packed MSIX manifest does not match the requested build'
    }
    Assert-MsixPayload -AppDir "$unpacked/app" -Arch $Arch
    foreach ($file in 'OWA Widget.exe', 'resources/app.asar') {
        if ((Get-FileHash -LiteralPath "$app/$file").Hash -ne
            (Get-FileHash -LiteralPath "$unpacked/app/$file").Hash) {
            throw "MSIX payload mismatch: $file"
        }
    }
    Move-Item -LiteralPath "$work/$filename" -Destination "$root/release/$filename" -Force
    Write-Host "Verified unsigned package: $filename"
} finally {
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
