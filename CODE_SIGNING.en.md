# Code signing policy

[Русский](CODE_SIGNING.md) | English

**OWA Widget releases on GitHub are not signed with Authenticode.**

Download from [GitHub Releases](https://github.com/dmitrbrvsk/win-owa-widget/releases) and [verify the SHA-256 checksum and GitHub build attestation](SECURITY.en.md#how-to-verify-a-downloaded-file). The attestation identifies the build workflow. Windows checks a separate Authenticode signature to identify the publisher. If verification fails, do not run the file. [Report the discrepancy privately](SECURITY.en.md#reporting-a-vulnerability).

## Who can approve a signature

The [project maintainer](.github/CODEOWNERS) covers all three roles.

| Role | Maintainer | Responsibility |
| --- | --- | --- |
| Author / committer | [@dmitrbrvsk](https://github.com/dmitrbrvsk) | Maintains the source, dependencies and build scripts. |
| Reviewer | [@dmitrbrvsk](https://github.com/dmitrbrvsk) | Reviews every change from outside contributors before merging, including workflow changes. |
| Approver | [@dmitrbrvsk](https://github.com/dmitrbrvsk) | Checks the commit, build run, version and requested files, then manually approves or rejects each signing request. |

All team members must use multi-factor authentication on GitHub. Passing CI alone cannot authorize a signature.

## Signing requirements

Only official releases built from `master` by the [Build workflow](.github/workflows/build.yml) qualify for signing. Eligible files include the NSIS installers and `OWA Widget.exe` for x64 and ARM64, including the copy in the x64 portable archive. For ZIP archives, verify the checksum and build attestation.

The product name must be `OWA Widget` and the product version must match the release version across all signed files.

Pull request builds, local uploads, third-party executables and libraries are excluded. The [standalone MCP adapter](scripts/build-mcp-windows.ps1) embeds application code in a Node.js executable and requires a separate review.

## Privacy policy

See the [privacy policy](PRIVACY.en.md) for local storage, automatic update checks, Exchange and optional integrations.
