# Security

[Русский](SECURITY.md) | English

[Code signing policy](CODE_SIGNING.en.md) · [Privacy policy](PRIVACY.en.md)

See the [security model](docs/SECURITY-MODEL.en.md) for how the app stores and transmits data.

## Supported versions

Security fixes are released only for the [latest release](https://github.com/dmitrbrvsk/win-owa-widget/releases/latest). If you have an older version, update first.

## Reporting a vulnerability

Report privately through [Security → Report a vulnerability](https://github.com/dmitrbrvsk/win-owa-widget/security/advisories/new) or by email to [dmitr.borovskij@gmail.com](mailto:dmitr.borovskij@gmail.com). Include the app version, steps to reproduce and the possible impact. Do not attach passwords, cookies or calendar data.

We aim to reply within 7 days. Please do not publish technical details in public issues until a fix is released.

## How to verify a downloaded file

SmartScreen may warn about unsigned builds. Verify the file before running it.

```powershell
Get-FileHash .\OWA-Widget-Setup-<version>.exe -Algorithm SHA256
```

The result must match the corresponding line in `SHA256SUMS.txt` on the release page. Each `.exe` also has a build attestation: it shows that the file was built from this repository by its GitHub Actions workflow rather than uploaded manually.

```powershell
gh attestation verify .\OWA-Widget-Setup-<version>.exe --repo dmitrbrvsk/win-owa-widget
```

Download only from this repository's [Releases](https://github.com/dmitrbrvsk/win-owa-widget/releases) page.

## Known limitations

- **Windows release configuration.** Set the GitHub Actions variable `OWA_UPDATE_PUBLISHER` to the exact `SignerCertificate.Subject` and configure secrets `WIN_CSC_LINK` (base64 PFX) and `WIN_CSC_KEY_PASSWORD`. Only master builds receive signing credentials. CI verifies both installer signatures and the embedded publisher metadata. Without signing, use manual installation and check the release attestation.
- The app installs in your user profile, so anything running as you can write to its files. `app.asar` integrity checks and disabled fuses protect against replacing the code archive, but not the `.exe` itself: both the hash and fuses are stored inside it.
- Protection against programs running **under your account** is limited. DPAPI protects the password from other users of the computer, but a program running as you can call DPAPI on your behalf. It can also change the settings file (server address, pinned certificate) without the native confirmation dialog. The saved password remains bound to the original server, but Windows authentication with an empty login will use whichever server is in the file. This follows the Windows user-data protection model.
- A link in an invitation can lead to an attacker's site if the attacker sent it. As in Outlook, check who sent the message and where the link goes (the host appears in the tooltip, and unfamiliar sites also show it on the button).
- CI audits the full dependency tree, including Electron and development tools. High or Critical findings and technical audit failures stop the build. Moderate findings generate warnings. Low findings appear as notices. Dependency Review separately fails on pull requests that introduce High or Critical vulnerabilities. A [weekly audit](.github/workflows/dependency-audit.yml) checks the default branch even without new commits. The [patch notes](.yarn/patches/README.en.md) explain each exception and when to review it.
- A program running **under your account** can contact the server in the same way as the app, including creating a meeting. Confirmation protects against accidental or manipulated sends from the app's own windows, not code already running as your user.
- Windows notifications with buttons, the native sending-confirmation dialog, flashing in the real Windows tray and Windows authentication against real Exchange have not been tested, nor have **meeting creation, people suggestions and free-time search against real Exchange**. Test the app on your own server first, and create your first meeting without attendees.
