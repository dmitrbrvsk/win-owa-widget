# OWA Widget privacy policy

[Русский](PRIVACY.md) | English

The Windows app has no analytics or telemetry service. It connects to your configured Exchange server and checks GitHub for updates by default. You can turn off background checks in Settings. The maintainer receives no automatic support reports.

## Where data goes

- **Exchange.** The app authenticates over HTTPS with your configured server using your credentials or Windows sign-in. Calendar sync, directory searches, availability queries, invitations and responses use that server. Your organization's policies govern server records and retention.
- **Updates.** The app requests the [latest release](https://api.github.com/repos/dmitrbrvsk/win-owa-widget/releases/latest) on startup when due and at most once every 24 hours automatically. GitHub receives the network address and request headers, including the `OWA-Widget` user agent. The request excludes Exchange credentials, cookies and calendar data. Turn off **Settings → Notify about new versions** to check only on demand. Download and installation are manual. See [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
- **Calls.** Joining a meeting opens its link in your browser or calling app. The destination service's policy applies. If you confirm creation of a Kontur Talk room, the widget sends your Talk token, a random identifier and the title `OWA Widget` to the configured `*.ktalk.ru` host over HTTPS. The request excludes Exchange credentials, meeting details and attendee addresses. See [Kontur's policy](https://kontur.ru/about/policy).
- **Local MCP** is off by default. You choose permissions per account. A connected client can receive meeting and directory data within those permissions and may log it or send it to its AI provider. Check both policies before enabling access. Credentials and private notes are excluded. Revoking access cannot recall data already shared. See the [MCP guide](docs/MCP.en.md).

## Data on this computer

The app stores settings, a diagnostic log and calendar data in your Windows profile. Windows protects saved passwords, the meeting cache and personal notes with encryption. Notes stay local. Review support reports before sharing them. Avoid posting raw logs, internal addresses or calendar data in public issues.

To clear the meeting cache and server session, use **Settings → Diagnostics → Reset cache**. This keeps your saved password and settings. Uninstall through Windows Settings to remove the app's local profile data. For a portable copy, quit the widget and remove its folder and `%APPDATA%\OWA Widget`. This profile can also be used by an installed copy. Local deletion leaves Exchange records and previously shared exports intact.

See [Security](SECURITY.en.md) for storage details and [private reporting instructions](SECURITY.en.md#reporting-a-vulnerability).
