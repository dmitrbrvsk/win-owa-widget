# Install with WinGet

[Русский](WINGET.md) | English

Package identifier: `DmitrBrvsk.OWAWidget`. After acceptance into the Microsoft catalog:

```powershell
winget install --id DmitrBrvsk.OWAWidget --exact
winget upgrade --id DmitrBrvsk.OWAWidget --exact
```

WinGet selects the native x64 or ARM64 NSIS installer. Installation is per-user, as with the existing GitHub installer. Upgrades use the same application identity and preserve settings.

## Prepare and publish a release (maintainers)

1. Build a new stable release with a new version in `package.json`. Windows CI generates manifests from the **actual** x64 and ARM64 installers and archives them in `OWA-Widget-WinGet-<version>.zip`. SHA-256 hashes are calculated after the installers are built. CI runs the WinGet validator when the CLI is available on the runner.
2. After the GitHub release is published, unpack the ZIP. The files are in `manifests/d/DmitrBrvsk/OWAWidget/<version>/`. Verify both URLs and hashes against the published artifacts, then run:
   ```powershell
   winget validate --manifest .\manifests\d\DmitrBrvsk\OWAWidget\<version>
   ```
3. Open a PR to [microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs) with those three files at the same paths. See [Microsoft's submission guide](https://learn.microsoft.com/windows/package-manager/package/repository). Installation by ID becomes available only after acceptance and catalog indexing.
4. Repeat for each new version. Do not replace binaries for an accepted version: changing an installer invalidates the published SHA-256.

After `yarn dist`, locally run `yarn winget:manifest`. The generator only reads release files and writes YAML; it needs no submission token and never opens a PR. The GitHub release itself does not update the public catalog.
