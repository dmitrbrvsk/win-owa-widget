# Code signing policy

[Русский](CODE_SIGNING.md) | English

**OWA Widget does not yet sign Windows releases with Authenticode.** The project is preparing an application to the [SignPath Foundation](https://signpath.org/terms). The Foundation has not approved the project or signed its releases.

Download from [GitHub Releases](https://github.com/dmitrbrvsk/win-owa-widget/releases) and [verify the SHA-256 checksum and GitHub build attestation](SECURITY.en.md#how-to-verify-a-downloaded-file). The attestation identifies the build workflow. Windows checks a separate Authenticode signature to identify the publisher. If verification fails, do not run the file. [Report the discrepancy privately](SECURITY.en.md#reporting-a-vulnerability).

## Who can approve a signature

The proposed roles follow the project's [ownership](.github/CODEOWNERS). One maintainer currently covers all three roles.

| Role | Maintainer | Responsibility |
| --- | --- | --- |
| Author / committer | [@dmitrbrvsk](https://github.com/dmitrbrvsk) | Maintains the source, dependencies and build scripts. |
| Reviewer | [@dmitrbrvsk](https://github.com/dmitrbrvsk) | Reviews every change from outside contributors before merging, including workflow changes. |
| Approver | [@dmitrbrvsk](https://github.com/dmitrbrvsk) | Checks the commit, build run, version and requested files, then manually approves or rejects each signing request. |

All team members must use multi-factor authentication on GitHub and SignPath. Passing CI alone cannot authorize a signature.

## Scope of the application

Only official release builds from `master` produced by the [Build workflow](.github/workflows/build.yml) qualify. The initial request covers the OWA Widget x64 and ARM64 NSIS installers and the packaged `OWA Widget.exe` for each architecture, including the x64 portable copy. ZIP archives are verified by checksum and attestation.

The project will exclude pull request builds, local uploads, upstream executables and third-party libraries from signing requests. The [standalone MCP adapter](scripts/build-mcp-windows.ps1) embeds application code in a Node.js executable. It is outside the initial request pending separate review. The signing configuration must restrict product name to `OWA Widget` and product version to the same release version across all requested files.

## Attribution for future releases signed under this program

> Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)

## Privacy policy

See the [privacy policy](PRIVACY.en.md) for local storage, automatic update checks, Exchange and optional integrations.
