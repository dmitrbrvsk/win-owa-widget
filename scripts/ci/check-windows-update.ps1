param([Parameter(Mandatory)][ValidateSet('x64', 'arm64', 'portable')][string]$Target)
$ErrorActionPreference = 'Stop'

if ($env:OWA_UPDATE_PUBLISHER) {
    $files = @("$env:APP_DIR/OWA Widget.exe")
    if ($Target -ne 'portable') {
        $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
        $suffix = if ($Target -eq 'arm64') { '-arm64' } else { '' }
        $files += "release/OWA-Widget-Setup-$version$suffix.exe"
    }
    foreach ($file in $files) {
        $signature = Get-AuthenticodeSignature -LiteralPath $file
        if ($signature.Status -ne 'Valid' -or
            $signature.SignerCertificate.Subject -cne $env:OWA_UPDATE_PUBLISHER.Trim()) {
            throw "Expected $file to be signed by the configured publisher"
        }
    }
}

# A ZIP build may produce its own latest.yml. Only the NSIS jobs supply update channels.
if ($Target -ne 'portable') {
    node scripts/check-update-metadata.mjs $Target
    if ($LASTEXITCODE -ne 0) { throw "Invalid update metadata for $Target" }
}
