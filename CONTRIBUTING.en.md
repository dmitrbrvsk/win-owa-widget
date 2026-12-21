# Contributing

[Русский](CONTRIBUTING.md) | English

Thank you for your interest in OWA Widget. The project is shaped by its community, and every contribution — a bug fix, a feature, documentation or a test — matters.

## Before you start

- Search existing issues and pull requests first.
- Report bugs with the [bug report template](https://github.com/dmitrbrvsk/win-owa-widget/issues/new?template=bug_report_en.yml).
- Share ideas with the [feature request template](https://github.com/dmitrbrvsk/win-owa-widget/issues/new?template=feature_request_en.yml) or in [GitHub Discussions](https://github.com/dmitrbrvsk/win-owa-widget/discussions).
- Do not report vulnerabilities in public issues; follow the [security policy](SECURITY.en.md).
- Never include passwords, cookies, tokens, calendar or participant data, internal server addresses or unredacted logs. Use only a reviewed support report in public reports.

## Requirements

You need:

- Node.js **26.14.0 LTS**;
- Yarn **4.18.1** through Corepack;
- Windows 10/11 to build installers and test native notifications.

Node.js versions are pinned in `.nvmrc`, `.node-version` and `package.json`. CI uses the same version.

## Local setup

```sh
nvm install
nvm use
npm install --global --ignore-scripts corepack@0.36.0
corepack enable
yarn install --immutable
yarn setup:electron
yarn dev:demo
```

`yarn dev:demo` starts the app with fictional meetings and needs no Exchange account. `yarn dev` connects to a real account. Neither mode requires administrator rights.

After `yarn build`, run `yarn demo:updates` to try an update in Electron. The widget offers the next patch version in a temporary profile. It simulates download and installation without contacting GitHub or launching an installer. Quit the app to end the demo.

Run `yarn test:updates` after building to exercise updates in the popup and Settings, including an interrupted download, retry and cancelled installation. Screenshots are saved to `smoke/update-*.png` and included in the Windows CI artifact `smoke-screenshots`.

## Checks before sending

Run these before opening a pull request:

```sh
yarn typecheck
yarn lint
yarn test
yarn build
```

CI runs the same checks. Also:

- after changing the browser demo, refresh `docs/demo/index.html` with `yarn build:pages-demo`;
- on Windows with PowerShell 7, run `yarn dist` if packaging, icons or the native part changed;
- tests must pass without warnings. CI rejects linter warnings and audits dependencies with `yarn npm audit`.

Formatting rules and preset adaptations are described in [docs/LINTING.en.md](docs/LINTING.en.md).

## Third-party licenses

Run `yarn licenses` after changing dependencies or imports, review the diff and commit `THIRD_PARTY_NOTICES.txt`. Run `yarn check:licenses` to reproduce the CI check. The generator reads production esbuild and Vite outputs for the main process, preload, renderer and MCP adapter. It includes license and notice files for the npm packages that contributed code. Electron, Chromium and Node.js ship their own runtime notices.

A missing text, a conflicting copy or an unreviewed license stops the check. Review the upstream package and its redistribution terms before changing the allowlist. The sole fallback is for `lazy-val@1.0.5`, which declares MIT and the author's name in its manifest but omits the license file. The repository supplies the MIT text with that attribution.

## Building MSIX packages for Windows

On x64 Windows, install PowerShell 7 and the Windows 10 or 11 SDK with x64 MakeAppx.exe. Run `yarn dist:msix` after `yarn install --immutable`. For a single architecture, run `yarn build` followed by `yarn package:x64:msix` or `yarn package:arm64:msix`.

For a stable version `X.Y.Z`, the outputs are `release/OWA-Widget-X.Y.Z-x64.msix` and `release/OWA-Widget-X.Y.Z-arm64.msix`. The package version is `X.Y.Z.0`. CI skips MSIX packaging for prereleases.

The Windows jobs reuse the unpacked applications prepared for NSIS. The script unpacks each MSIX and checks the executable architecture, manifest and hashes of the executable and app.asar. GitHub Actions retains `msix-x64` and `msix-arm64` for 30 days. These artifacts are excluded from GitHub Releases and WinGet.

**Packages are unsigned.** Local installation requires signing with a certificate trusted by the test machine. Before submitting to Microsoft Store, replace the development identity in the [manifest](build/msix/AppxManifest.xml) with the package name, publisher and publisher display name assigned by Partner Center. Store submission is separate.

## Code style

- Follow the style of neighboring files and the explicit size and complexity limits in `eslint.config.mjs`.
- Electron-independent logic belongs in `src/shared/`, the interface in `src/renderer/`, and Exchange and windows work in `src/main/`.
- Do not disable security or type checks just to get CI green.
- Add tests for new logic. For interface changes, a screenshot and a description of the manual check are helpful.
- When behavior changes, update the documentation and both `CHANGELOG.md` and `CHANGELOG.en.md` if the change is notable for users. The release process is described in [docs/releases/README.en.md](docs/releases/README.en.md).

## Branches and commits

- Branch from `master` and use a descriptive name: `fix/...`, `feat/...`, `docs/...`.
- Keep each pull request focused on one task.
- Follow the project's commit style: `fix(scope): ...`, `feat(scope): ...`, `docs: ...`, `chore: ...`.

## Pull request

Describe in the pull request:

- the problem the change solves;
- what changed and why this approach was chosen;
- how it was checked and what remains unverified;
- related issues, for example `Closes #123`.

Make sure the diff, tests, screenshots and logs contain no secrets or personal data.

## Code of Conduct

By participating in the project, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.en.md).

## License

By submitting a contribution, you confirm that it is distributed under the project's [MIT License](LICENSE).
