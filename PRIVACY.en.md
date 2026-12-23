# OWA Widget privacy policy

[Русский](PRIVACY.md) | English

The Windows app has no analytics or telemetry service. It connects to your configured Exchange server. You control Windows startup and scheduled update checks separately in Settings. The maintainer receives no automatic support reports.

## First launch and upgrades

Version 1.13.0 enables Windows startup and scheduled GitHub checks by default. Starting with version 1.14.0, both options start off for a new profile. Choose either option on the final step. Skipping or closing the tour discards your selections. Upgrades preserve saved preferences.

- **Start when I sign in to Windows** registers the app for the current Windows user. It opens in the tray at sign-in. To remove the startup entry, turn this option off in Settings and save. If you enabled it for a portable copy, do this before deleting the folder.
- **Notify about new versions** allows scheduled GitHub checks. Confirm the system prompt to enable them. You can check manually at any time.

## Where data goes

- **Exchange.** The app authenticates over HTTPS with your configured server using your credentials or Windows sign-in. Calendar sync, directory searches, availability queries, invitations and responses use that server. Your organization's policies govern server records and retention.
- **Updates.** The app requests the [latest release](https://api.github.com/repos/dmitrbrvsk/win-owa-widget/releases/latest) when you check manually or when scheduled checks are enabled. Scheduled checks run at startup when due and at most once every 24 hours. GitHub receives the network address and request headers, including the `OWA-Widget` user agent. The request excludes Exchange credentials, cookies and calendar data. Turn off **Settings → Notify about new versions** to check only on demand. In signed NSIS builds, selecting “Download update” requests release metadata and the installer from GitHub. After you confirm installation, the widget checks the release again. Other builds open the release page for manual download. See [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
- **Calls.** Joining a meeting opens its link in your browser or calling app. The destination service's policy applies. If you confirm creation of a Kontur Talk room, the widget sends your Talk token, a random identifier and the title `OWA Widget` to the configured `*.ktalk.ru` host over HTTPS. The request excludes Exchange credentials, meeting details and attendee addresses. See [Kontur's policy](https://kontur.ru/about/policy).
- **Outbox.** The calendar form requires native confirmation. Clicking the late button in a Windows notification immediately emails the organizer a five-minute late notice through Exchange. Delivery time, recipients, subject and body from the calendar form stay in an encrypted per-account queue on this computer until sent or cancelled. Unconfirmed items remain until manually dismissed. Privacy mode pauses the queue. Removing an account or changing its owner deletes its queue.
- **Local MCP** is off by default. You choose permissions per account. A connected client can receive meeting and directory data and, since version 1.15.0, messages and attachments within those permissions. It may log this data or send it to its AI provider. Privacy mode does not hide mail; only the permissions control access to it. Check both policies before enabling access. Credentials and private notes are excluded. Revoking access cannot recall data already shared. See the [MCP guide](docs/MCP.en.md).

## Data on this computer

The widget encrypts favorite colleagues' names, email addresses and room links locally for each account. It sends their email addresses to your Exchange server for availability checks. Privacy mode hides the list and pauses these checks.

The app stores settings, a diagnostic log and calendar data in your Windows profile. Windows protects saved passwords, the meeting cache and personal notes with encryption. Notes stay local. Review support reports before sharing them. Avoid posting raw logs, internal addresses or calendar data in public issues.

To clear the meeting cache and server session, use **Settings → Diagnostics → Reset cache**. This keeps your saved password and settings. Uninstall through Windows Settings to remove the app's local profile data. For a portable copy, quit the widget and remove its folder and `%APPDATA%\OWA Widget`. This profile can also be used by an installed copy. Local deletion leaves Exchange records and previously shared exports intact.

See [Security](SECURITY.en.md) for storage details and [private reporting instructions](SECURITY.en.md#reporting-a-vulnerability).
