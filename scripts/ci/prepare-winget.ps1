$ErrorActionPreference = 'Stop'

$version = node -p "require('./package.json').version"
if ($LASTEXITCODE -ne 0) { throw 'Cannot read the package version' }
if ($version -notmatch '^\d+\.\d+\.\d+$') {
    Write-Host 'Skipping WinGet manifests for a prerelease'
    exit 0
}
$manifest = node scripts/generate-winget.mjs
if ($LASTEXITCODE -ne 0) { throw 'WinGet manifest generation failed' }
if (Get-Command winget -ErrorAction SilentlyContinue) {
    winget validate --manifest "$manifest" --disable-interactivity
    if ($LASTEXITCODE -ne 0) { throw 'WinGet manifest validation failed' }
} else {
    Write-Warning 'WinGet CLI unavailable on the runner; validate before submitting to winget-pkgs.'
}
Compress-Archive -Path release/winget/manifests -DestinationPath "release/OWA-Widget-WinGet-$version.zip" -Force
