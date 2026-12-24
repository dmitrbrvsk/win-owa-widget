# Code signing policy

[Русский](CODE_SIGNING.md) | English

**OWA Widget does not yet sign Windows releases with Authenticode.** The [SignPath Foundation](https://signpath.org/terms) acknowledged receipt of the application on December 24, 2026 (Moscow time). The Foundation has not approved the project or signed its releases.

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

## Enabling SignPath after approval

Leave `SIGNPATH_ENABLED` unset or `false` until approval. Without PFX settings the build stays unsigned. Pull requests, local builds and skipped releases cannot submit requests.

1. Agree on the [GitHub integration](https://docs.signpath.io/trusted-build-systems/github) with the Foundation. Restrict signing to this repository, `master` and `build.yml`. Require manual approval for each of the two requests. Configure two strict ZIP profiles with a required string parameter `version` from `package.json`.
2. Limit the GitHub environment `signpath` to `master`. Store the submitter-only secret `SIGNPATH_API_TOKEN` there. Keep it out of builds and the release environment.
3. Set repository variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG`, `SIGNPATH_APPS_SLUG`, `SIGNPATH_INSTALLERS_SLUG` and `SIGNPATH_PUBLISHER` (exact approved `SignerCertificate.Subject`). Remove any legacy PFX secrets `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` before switching. The PFX path uses a separate `OWA_UPDATE_PUBLISHER`.
4. Set `SIGNPATH_ENABLED=true` last. Configure required reviewers on `release` before the first run if you want to inspect the results before publication. Build can publish on success. A rejected request, timeout or verification error stops the release.

Allow only `x64/OWA Widget.exe`, `arm64/OWA Widget.exe` and `portable/OWA Widget.exe` in the first profile. Portable self-installation stays disabled. Allow only `OWA-Widget-Setup-<version>.exe` and `OWA-Widget-Setup-<version>-arm64.exe` in the second. Reject extra files and recursive NSIS signing. Require `ProductName=OWA Widget`, the full `FileVersion` and matching `ProductVersion` (Electron can use numeric `x.y.z.0`). Confirm version handling with the Foundation.

Verified signed apps are packaged with `--prepackaged`. After installer verification a clean runner regenerates both blockmaps, `latest.yml` and `arm64.yml` with final sizes and SHA-512. WinGet and SHA-256 use final files. Release verifies the checksums before GitHub attestations. Run `python3 scripts/ci/test_workflow.py` and `python3 scripts/ci/test_signpath.py` on Linux after `yarn install --immutable`. Tests simulate SignPath responses and Windows packaging.

## Attribution for future releases signed under this program

> Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)

## Privacy policy

See the [privacy policy](PRIVACY.en.md) for local storage, automatic update checks, Exchange and optional integrations.
