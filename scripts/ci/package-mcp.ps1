$ErrorActionPreference = 'Stop'

New-Item -ItemType Directory -Force release | Out-Null
$runtime = (Resolve-Path 'dist/mcp-standalone/x64/owa-widget-mcp.exe').Path
$armRuntime = (Resolve-Path 'dist/mcp-standalone/arm64/owa-widget-mcp.exe').Path
node scripts/check-mcp-sea.mjs $runtime $armRuntime
if ($LASTEXITCODE -ne 0) { throw 'Standalone MCP smoke test failed' }
$version = node -p "require('./package.json').version"
if ($LASTEXITCODE -ne 0) { throw 'Cannot read the package version' }
foreach ($arch in @('x64', 'arm64')) {
    $dir = "dist/mcp-standalone/$arch"
    Copy-Item THIRD_PARTY_NOTICES.txt "$dir/THIRD_PARTY_NOTICES.txt" -Force
    Copy-Item LICENSE "$dir/LICENSE" -Force
    if ((Get-Item -LiteralPath "$dir/NODE-LICENSE.txt").Length -eq 0) { throw "Missing Node license for $arch" }
    Compress-Archive -Path "$dir/*" -DestinationPath "release/OWA-Widget-MCP-$version-$arch.zip" -Force
}
