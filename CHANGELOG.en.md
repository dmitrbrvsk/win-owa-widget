# Changelog

[Русский](CHANGELOG.md) | English

Notable OWA Widget changes for users and contributors, from newest to oldest. Publication dates use Moscow time (UTC+3).

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Installation instructions and build files are available in [GitHub Releases](https://github.com/dmitrbrvsk/win-owa-widget/releases).

## [Unreleased]

### Added

- Experimental Exchange mail supports folders, folder and mailbox search, conversation threads, attachment preview and saving, replies to the sender or to everyone, forwarding and new messages with a Sent Items copy.
- In the mail window, mark a message or a whole conversation read or unread, flag it, move it or send it to Deleted Items. No native confirmation is needed, and the last move can be undone.
- An opened conversation is marked as read; this can be turned off in Settings.
- New mail: a Windows notification and a **Mail** block in the tray popup with the unread count and the latest unread conversations. A click opens the message in the mail window. Each can be turned off on its own.
- The mail window shows folders on the left and one list of conversations that loads more on scroll, has keys for the main actions and keeps a typed draft from being closed by accident.
- The mail window is disabled by default and explicitly enabled in Settings. Disabling hides its entry points, closes its window and blocks new requests from that window. Privacy mode closes the mail window and removes the mail block and notifications. MCP permissions are independent.
- Native send confirmation with recipients. Uncertain delivery instructs the user to check Sent Items in OWA; sending is never retried automatically.

## [1.18.0] — 2026-12-27

### Changed

- Tray popup: the day schedule is visible at once. Invitations, favorites, colleagues, the briefing and Focus Time fold into a row of cards, and Focus Time only appears when there is a free window.
- Finding a time opens next week once this week has no working hours left.
- Meeting card: the reply buttons sit higher, preparation is folded, and Decline asks for a second click.
- Full calendar: the daily briefing and Focus Time moved to the right panel, and the current week opens at the current time, any other week at its first meeting.
- Settings: a single **Save** button, a section list on top, **Invitation checks** under **New meetings**, and reminder rules are turned off with checkboxes instead of −1.
- Reminder: **Join** is the first button, and the default lead time is 5 minutes. Right before the start **Snooze** shortens its wait, so the reminder does not come after the meeting has begun.
- New meeting: **All day** sits next to the date, rare options are folded, and frequent places sit under the location field.
- Errors stay on screen until closed, and the footer says how old the data is.

### Fixed

- Unfinished replies, checklists and links survive when the window hides, is reopened from the tray or is closed by the widget.
- Contrast of past meetings and secondary text, labels of settings fields, and attendee responses that no longer rely on color alone.
- Privacy mode opens at the current or next meeting.
- Texts and formats: the same date style in every window, empty days read “Free”, namesakes under “Frequent” show their address, and the day's meetings are counted one way everywhere.
- `Esc` in a text field of the meeting card, or in a dialog over it, no longer closes the card and discards the typed reply.
- The Join items in the tray menu appear and disappear with the meeting times, without waiting for a sync.
- With “Free windows and back-to-back meetings” off, the widget no longer says that no free windows are left.
- The new meeting and settings windows ask before closing with unsaved input.
- Layout fixes: narrow meetings in the day and week views show their title, invitation dates and the connection error are no longer cut off, and margins, section headers and reminder settings are aligned.

## [1.17.0] — 2026-12-26

### Added

- A daily and weekly workload estimate before replying to an invitation.
- A vacation planner for rescheduling meetings, notifying colleagues and setting internal Exchange replies.
- Meeting drafts from English or Russian phrases in the Ctrl+K command palette.
- Favorite colleague cards with shared time, meetings, tasks and a private note.
- A calendar changes panel for invitations, reschedules, cancellations, room changes and updated links.
- Grouped invitations and conflict counts across loaded occurrences of a series.
- Suggested times for new and duplicated meetings that respect working hours and skip weekends.
- Six reminder tones, six window positions, tray icon modes and settings search.

[Using these features](docs/PLANNING.en.md)

### Fixed

- A delayed Windows notification failure no longer brings back reminders for cancelled, removed, declined or rescheduled meetings.
- In English, the smart tray icon now uses “h” for hours during meetings.

## [1.16.1] — 2026-12-24

### Fixed

- Snoozed reminders wait the full interval and stop when the meeting ends.
- Meeting and email drafts survive privacy mode in the same window for the same mailbox owner. The widget asks before replacing an edited invitation or discarding an unsent message.
- The undo countdown for outgoing mail starts at the selected 10, 20 or 30 seconds.
- Fields and adjacent buttons now line up. Meeting descriptions fit the form, and search results remain accessible in small windows.
- The availability grid aligns with the start of today even at the end of the week. The attendee column no longer hides the start of a selected time slot.
- Start and end times wrap together in narrow windows when creating a meeting or proposing another time. The current time line no longer crosses meeting labels in the weekly calendar.
- Free slots appear only for days loaded across all accounts. The schedule stays visible during refresh. After a cache reset, free slots return once sync succeeds.
- The resize handle on a short meeting no longer overlaps the next meeting in the weekly calendar. Clicking the handle opens the meeting and dragging shows the change in minutes.
- A meeting that starts later than its neighbour by more than the reminder time gets its own reminder. It used to be lost.
- Creating a meeting, changing its start or adding attendees triggers a warning if the meeting started more than five minutes ago.

### Security

- **Local MCP shows what will be sent.** New meeting confirmations include availability, recipients and the full description. Replies show the complete comment (up to 1000 characters) and the organizer's email address or a warning if it is unknown. Replies stop if the invitation changes during confirmation.
- Cancellations count guests without SMTP addresses. Creating and cancelling meetings and answering with a comment share the widget's limits of 10 operations and 300 recipients per hour. Each confirmation page counts towards the limit of 12 dialogs per 10 minutes.
- When several accounts may create meetings, specify `account_id` from `get_status.calendar_accounts`. Directory and availability lookups through a secondary account also require its `account_id`. The confirmation dialog names the account.

## [1.16.0] — 2026-12-23

### Added

- Four read-only [MCP tools](docs/MCP.en.md) provide a morning briefing, email context for meetings, possible commitments from Sent Items and topic search across meeting invitations.
- A single click on a Windows reminder lets the organizer know you will be five minutes late. The meeting card offers 5, 10 and 15 minutes.
- The widget warns you about the next meeting during a call, changes to call links and rooms, and missing links ten minutes before a meeting. Join the next call from the mini widget.
- The meeting editor compares availability for the first 12 occurrences of a series. Meeting statistics can estimate person-hours for meetings you organize.
- The [outbox](docs/GUIDE.en.md#outbox) lets you schedule new messages or choose 10, 20 or 30 seconds to undo sending. Delivery needs the widget running and connected to Exchange.
- Meeting attachments with a timeline paperclip, inline previews, individual downloads and Save all.
- Replies to one occurrence or the whole series, with an option to skip notifying the organizer.
- Confirmed removal of one or all loaded cancelled meetings in the selected account.
- Formatted agendas and a description editor with tables, lists and emphasis.
- All 25 Outlook category colors, including categories with custom names.
- Favorite colleagues in the tray window with calendar availability, next free slots and personal room links.
- A day wrap-up after the last meeting with a shortcut to the next meeting day.

### Changed

- The server address field is empty on first launch. It used to contain a specific company's server. Saved accounts are unchanged.
- Spacing and drop-down lists now look consistent across the widget windows.
- The security policy now starts with how to report a vulnerability. Data protection details moved to the [security model](docs/SECURITY-MODEL.en.md).

### Fixed

- Enabling privacy now stops MCP topic search and meeting preparation in progress. Fixed missed results in long meeting descriptions and subsequent pages of commitments.
- Text is no longer lost from invitations with incomplete HTML tags and links.
- The first-launch notification follows the app language. The “OWA Widget is already running” dialog uses the system language.

### Security

- Updated `semver` in the update module to 7.8.6, which fixes [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6).

## [1.15.0] — 2026-12-22

### Added

- **Mail through Local MCP.** An assistant can search and read messages, summarize the inbox, retrieve attachments and send messages. Five permissions are off by default and configured separately for each account. The widget asks for confirmation before sending, moving, marking or flagging mail. [Set up mail access](docs/MCP.en.md#mail)

### Changed

- Builds and CI now use Node.js 26.15.1 LTS. Running MCP from source requires Node.js 26.15.1 or later within 26.x. The standalone MCP archive already includes Node.js.
- You now have five minutes instead of one to confirm an MCP action in the native dialog, including meeting actions.

### Fixed

- An answer to an invitation is no longer undone by a sync that was already running.
- Editing a meeting longer than a day keeps its end, and a meeting with a description over 20,000 characters can be edited while the description is left alone. Extra spaces in the subject and location do not count as changes.
- The pre-send check no longer reports guests as busy because of the meeting being edited. If Exchange gives no address for some guests, the widget refuses to change that guest list, because they would lose their invitation.
- The meeting card reloads its description and guests after the meeting changes.
- A duplicated meeting invites the original organizer and no longer invites you.
- Links in the forms `zoom.us/j/…`, `zoom.us/my/…`, `teams.microsoft.com/meet/…` and `*.webex.com/…/j.php?MTID=…` are recognized.
- Old invitations reached by the moving load period are no longer announced as new.
- After a Windows time zone change, meetings load in the new zone without a restart.
- The time finder, My team, slot watches and the invitation check wait for each other instead of failing.
- Smart reminder and repeat count fields accept typed values, including −1. A pasted name with a space is looked up in the address book.
- A series can end on the day of its first meeting, also in the afternoon.
- In privacy mode, meetings shown as Free no longer take up time.
- Statistics leave out timed meetings shown as Free, as Meeting Insights does.
- MCP free time search offers starts at :00 and :30, in the future only.
- The tray menu is translated into English. Connection errors while changing or cancelling a meeting name that action. Quotes, dashes and other HTML characters are readable in descriptions.
- The next meeting card and the timeline no longer collapse in a short widget window: the content scrolls and the bottom bar stays in place.
- The Russian “Video conference” label in the meeting form is no longer cut off.
- In the web demo, the time search respects calendar meetings and Focus Time suggests a free slot.

## [1.14.0] — 2026-12-21

### Added

- **Update from the widget on Windows.** In a signed installation, select **Download update** and then **Install and restart**. The widget checks SHA-512 and the Authenticode signature. The system prompt shows the version number. After confirmation the widget rechecks the release and signature. Unsigned builds, portable copies and other operating systems use the release page for manual updates.

### Changed

- New profiles start with Windows startup and scheduled GitHub update checks off. Choose either option during the introduction or in Settings. Existing preferences are preserved. Both screens now link to the privacy policy.
- Bundled third-party licenses are available in `resources/THIRD_PARTY_NOTICES.txt` and the MCP ZIP. CI checks the list against the production bundles.
- Windows builds verify separate unsigned x64 and ARM64 MSIX packages in CI. Public downloads remain EXE and ZIP files.

## [1.13.0] — 2026-12-20

### Added

- **14 new [Local MCP](docs/MCP.en.md) tools.** Clients can show current and upcoming meetings, calendar changes and schedule statistics, look up colleagues in Exchange and find shared free time. Update the separate MCP adapter to 1.13.0 to use the new tools.
- **Calendar actions via MCP.** Creating meetings, cancelling meetings you organize and responding to invitations each have a separate permission per account. New permissions default to off. Every action requires native confirmation.

### Fixed

- Exchange certificate trust now includes the server port. You may need to confirm trust again for a nonstandard port. Repeated certificate errors no longer create a network session for every check.
- Older accounts with oversized domain names no longer block startup. You can correct the address in Settings or remove the account.
- When an account changes owners and the previous Talk key file is busy, the widget retries removal on the next launch.
- Each application window can only invoke the commands it needs.

## [1.12.0] — 2026-12-18

### Added

- **My team.** The Find free time window now shows attendees' calendar availability in 30-minute steps and refreshes every two minutes. Select the people you need and click **Shared 30 min**.
- **Watch for a slot.** Run up to three background watches for a common slot: every five minutes the widget checks all your calendars and everyone selected, including optional attendees. The watch lives in the tray and sends a notification with **Create meeting** and **Skip** actions when a slot appears.
- **Share availability.** Choose a period (1, 2, 5 or 7 days), a minimum interval and a time zone, or use the tray shortcut for today and tomorrow from 30 minutes.
- **Invitation checks.** Before sending, the widget checks the agenda, location or link, working hours, external addresses and attendee availability. Configure internal domains and disable individual checks in Settings.
- **Conflict resolution.** A meeting suggests up to three alternative times within seven days, shortening by 15 minutes, and sending the options to the organizer in a **Tentative** reply.
- **Reply check before a meeting.** For your own meeting you can enable a check during the last hour and mark key attendees; the widget warns about declines and tentative replies.
- **Video conferences.** The meeting editor can save a permanent HTTPS room link or create a Kontur Talk room on a `*.ktalk.ru` subdomain with a personal key after native confirmation.

[Scheduling guide](docs/SMART-SCHEDULING.en.md)

## [1.11.1] — 2026-12-16

### Fixed

- The widget retries update notifications at the next daily check if Windows did not confirm that they appeared.

## [1.11.0] — 2026-12-16

### Added

- Meeting cards bring together the agenda, personal notes, open tasks, pinned HTTPS links and context from the previous loaded occurrence.
- All-day events support inclusive end dates. Added availability and privacy settings in Exchange and presets for time off and lunch.
- Organizers can move and resize meetings in 15-minute steps in day and week views and review conflicts before confirming.
- Weekly Focus Time checks availability across connected calendars before creating blocks and suggests replacements for conflicts. The widget reports partial results without automatic retries.

[Planning guide](docs/PLANNING.en.md)

## [1.10.0] — 2026-12-09

### Added

- A shared calendar scale selector with Auto, Compact, and Large modes. The selection is retained when switching between day, week, and month.

### Fixed

- Short day and week meetings show the time and title on one line; taller cards allow titles to wrap.
- Month view shows all loaded meetings without a “+N” button and grows rows to keep meetings inside their day cells.

## [1.9.0] — 2026-12-09

### Added

- Connect multiple Exchange accounts. View meetings together or filter by calendar, and choose the organizer account when creating a meeting.
- Calendars sync independently and local account data is kept separate. MCP access and permission to read meeting titles can be configured for each account.

## [1.8.0] — 2026-12-07

### Changed

- The toolbar can be customized in Appearance settings. Search, Create meeting, Find free time, and Refresh are visible by default. Meeting statistics can be enabled separately.
- Background release notifications are on by default. Existing opt-outs are preserved.
- The MCP adapter ships in separate x64 and ARM64 archives. MCP users need to install the adapter and update their client configuration.
- Added a Russian and English language switch to the site and demo. The mobile site presents the features as descriptions and a screenshot.
- Updated Electron, Vite, and dependencies with reported vulnerabilities.

### Fixed

- Exchange sync has a 60-second limit per attempt. Retries account for temporary network and server failures. Incomplete responses are retried by date.
- Cache write failures leave the loaded calendar available. Meeting metadata can be recovered from a backup, and snoozed reminders survive a restart.

## [1.7.0] — 2026-12-04

### Added

- Week calendar with a shared time axis and overlapping events, and a monthly workload overview. Dates outside the loaded range are marked unknown.
- Focus Time: find a 30/60/90/120-minute gap and reserve a busy personal appointment through the usual Exchange confirmation.
- Meeting templates with title, duration, attendees, location and description. Up to 30 per account, encrypted local storage, unavailable in privacy mode.
- Daily briefing in the widget and full calendar: counts, busy time, overlaps, unanswered invitations and the next gap.
- Command palette: Ctrl+Alt+P globally or Ctrl+K in the calendar. Find meetings and run quick actions without bypassing existing confirmations.
- New stable release notifications: explicit opt-in, at-most-daily checks, Windows notifications and an in-widget card with Update, Later and Skip version. Opens the official GitHub release; installation remains manual.
- Meeting Insights: week, month and four-week comparisons, hourly occupancy heatmap, recurring and one-off meetings, 60-minute focus gaps, short breaks, outside-work occupancy, recommendations and local aggregate CSV export.
- Smart scheduling: required and optional attendees, 15–240-minute durations, buffers before and after, preferred hours, lunch, local Focus Time, strict unknown-availability mode, and explained rankings. Roles and the selected interval are passed to the meeting draft.

- Meeting cards can pin upcoming meetings, mark them as important, assign a local category in one of six colors, and track action items. Duplicate a meeting to start a new draft with its details and attendee roles.
- Advanced search filters loaded meetings by organizer, category, attendee and date range. The full calendar can open the filters with an empty search field.
- Smart reminders for ordinary, important and recurring meetings, four notification profiles, a movable mini widget and a history of up to 200 entries.
- Edit one occurrence of a series. Exchange verifies the item type and version before the change.
- Windows builds package a standalone read-only MCP adapter for x64 and ARM64 and produce WinGet manifests. See the [MCP setup guide](docs/MCP.en.md).

### Changed

- Made the daily briefing more compact above the schedule in the full calendar.
- Updated development and CI to Node.js 26.14.0 LTS and `arui-presets-lint` 11.8.1. Windows MCP packaging uses PowerShell 7.

### Fixed

- Concurrent meeting cards preserve changes to different fields and reject conflicts in the same field.
- Attendee search uses a separate request budget and caches results by meeting version so opening a meeting or replying remains available.
- Long meeting descriptions open in a duplicate draft with a warning when the form limit is reached. Saving reminder settings preserves the mini widget's current state.

## [1.6.0] — 2026-10-25

### New features

- Keyboard shortcuts that work from any program: Ctrl+Alt+J joins the current meeting, Ctrl+Alt+W shows or hides the widget, Ctrl+Alt+N starts a new meeting. Change or turn them off in the settings; combinations held by another program are flagged.
- Free windows on the timeline (in the widget and the large calendar window): gaps of 30 minutes or more within working hours, today's next free window and a warning about 3 hours of meetings with no break. Clicking a window starts a new meeting at that time.
- Frequent people and places in the new meeting form: added in one click and offered first in suggestions.

### Security and data

- Frequent people are stored locally, per account and encrypted; they are hidden in privacy mode and can be deleted in the settings.
- The app registers only the combinations from the settings and does not see any other keyboard input. In privacy mode Ctrl+Alt+J opens no call.
- Electron is updated to 44.9.3, which stops trusting the compromised eMudhra intermediate certificates (GHSA-jr5w-w6x2-84p9). `undici` in the build tooling is updated.

## [1.5.0] — 2026-10-16

### New features

- Local read-only MCP: a connected client can check synchronization status, list loaded meeting times, search permitted titles and retrieve a meeting's allowed fields. Native consent is required; titles need a separate permission, privacy mode hides them and account changes revoke access. [MCP setup](docs/MCP.en.md).
- Recovery for older participant groups and notes: ordinary manual accounts migrate automatically; ambiguous records can be assigned to the selected account through native confirmation.

### Security and data preservation

- Windows SSO and a manual `windows` login no longer share an owner key. Server, sign-in mode and principal are separate; one legacy source cannot be assigned to two accounts.
- Encrypted originals are preserved during migration. Only the reserved owner can resume an interrupted migration; edits remain blocked until completion. Current notes win conflicts and duplicate group names receive a numeric suffix. Unreadable files are not overwritten; ownerless notes remain separate.
- Certificate consent is bound to the displayed server, fingerprint and account revision. Switching accounts during note-deletion consent cannot delete the replacement account's notes.
- An unavailable manual password stops the connection instead of falling back to Windows SSO under a different cache owner.
- JSON structure and parser work are bounded before expensive processing. Invalid MCP requests cannot consume the authenticated operation quota; slow headers and body streams have an absolute deadline.
- Updated KaTeX and added tested local fixes for `braces` and `sprintf-js` in development-tool dependencies.

### Performance and reliability

- Availability preserves manual scrolling during clock and calendar updates, while handling local date and timezone changes.
- Synchronization status updates no longer copy the entire calendar into every window. Account/privacy changes and invitation responses still refresh the affected data.
- Very dense days and all-day meetings use 50-record pages with totals. All meetings remain accessible; overlap layout uses priority queues instead of scanning columns.
- Date formatting reuses formatters. Production JS is minified, screens load separately and MCP keeps only the used English Zod locale while preserving validation. Browser demos use the separate `yarn build:browser-demo` command.
- Opening a meeting from a notification waits for the interface to become ready, including on a cold window.

### Documentation and development

- Added the MIT LICENSE, complete English documentation and safe bug-report forms. Compatibility, build/version/license badges and direct release-file links are visible before installation.
- Added `arui-presets-lint`, consistent formatting and required CI checks. Kept one current release guide and paired release-note templates.

### Updating

- Legacy calendar cache is fetched from the server again. MCP grants stored under the old owner are not restored: grant consent again if needed.
- Ambiguous groups and notes remain separate until you choose “Recover for the current account” in Settings. The older ownerless `notes.bin` is not imported. [Data migration](docs/GUIDE.en.md#migrating-older-account-data).
- MCP is off by default, reads only loaded meetings and requires a separate Node.js 24.22+ runtime within 24.x. An empty result does not prove free time. A connected client may forward permitted data to its provider.

## [1.4.4] — 2026-10-16

### Security

- Moved the interface from `file://` to the internal `owa-widget://app/` scheme. Additional file-scheme privileges are disabled; IPC accepts only the interface page from the new origin.
- The scheme handler serves only the interface HTML and bundled JS/CSS. Other files, other hosts and directory traversal are blocked.

### Reliability

- The packaged Windows build check requires confirmation that the interface has loaded with styles and a working preload, rather than only checking for a running process.

### Documentation

- Added this release history, including an explanation of the skipped 1.4.1 version.
- Updated the manual personal-meeting confirmation scenario.

## [1.4.3] — 2026-10-16

### Security

- Native confirmation is also required for personal meetings without attendees: creation, editing and cancellation. The interface can no longer authorize an external link through an unconfirmed calendar entry.
- Cache clearing and certificate operations no longer release the lock after a failed sign-in. Connection checks also respect and set this lock.
- Retrying sign-in after an error requires native confirmation. Recovery requests are limited to one per 30 seconds; cancellation and saving errors do not authorize further attempts.
- Added regression checks for complete IPC flows, including changing the session during confirmation.

## [1.4.2] — 2026-10-15

### Security

- Results and errors from old requests are rejected after switching accounts; old requests are cancelled, and the previous session's windows and reminders close.
- The calendar cache is account-bound. The lock after an incorrect password applies to all calendar operations, including meeting details, responses and availability requests.
- A full connection reset clears Chromium HTTP authentication and closes old connections before the new client starts work.
- Blocked-navigation logs exclude meeting link paths, query parameters and fragments.

### Fixed

- Cache and note reading errors do not interrupt startup. An unreadable note file is preserved and protected against overwriting.
- Faster sign-in page parsing for input containing repeated headers.
- README now shows the actual meeting statistics screen.

**Why there is no 1.4.1:** the version was prepared, but CI stopped at a performance test; the Windows build and publication did not run. All of its changes were included in 1.4.2 together with subsequent fixes. [Failed run](https://github.com/dmitrbrvsk/win-owa-widget/actions/runs/38662967786).

## [1.4.0] — 2026-10-15

### Added

- A larger calendar window opened from the tray: schedule and meeting card side by side, day selection, local search and familiar meeting actions.
- The selected meeting and day are preserved when opening from the compact widget; privacy mode is available in the larger window.

### Development

- Migrated to Yarn 4 and Node.js 24 LTS with pinned versions and immutable dependency installation.

## [1.3.0] — 2026-10-15

### Added

- Saved attendee groups for quickly finding a shared time, with local encrypted storage separated by account.
- Privacy mode: hides titles, names, addresses and notes in all windows, new notifications and the tray tooltip.
- Step-by-step connection diagnostics and a safe support report.
- Manual update checks through GitHub, without automatic downloading or installation.

### Fixed

- An outdated availability response is not used after changing the attendees or time period.

## [1.2.0] — 2026-10-10

### Added

- Invitation responses with comments and alternative time suggestions, with confirmation before sending.
- Warnings about overlaps with accepted meetings and meetings you organize.
- Personal meeting notes stored locally and never sent to Exchange.

## [1.1.1] — 2026-10-08

### Performance

- The hidden widget window is released after three minutes; the icon, countdown and reminders continue to work in the main process.
- Smaller distribution files by removing unnecessary Chromium language files and separating architectures.

### Added

- Separate Windows ARM64 installer.

## [1.1.0] — 2026-10-08

### Added

- Meeting statistics: hours and share of working time, daily workload, organizers and call platforms.
- Editing and cancelling your meetings, with confirmation of changes and attendee notifications.
- Recurring meetings: daily, on weekdays, weekly and every two weeks; ending on a date or after a number of occurrences.

## [1.0.0] — 2026-10-08

### First published release

- Exchange/OWA calendar in the Windows tray: a daily timeline, the next meeting, invitations and access to calls.
- Meeting creation, address book suggestions and finding a shared free time.
- Local search, a copy menu, countdown and reminders.
- First-run introduction, light and dark themes, and Russian and English interfaces.
- RSVP result confirmation and protection against automatic resending when meeting creation has an uncertain outcome.

[Unreleased]: https://github.com/dmitrbrvsk/win-owa-widget/compare/v1.18.0...master
[1.18.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.18.0
[1.17.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.17.0
[1.16.1]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.16.1
[1.16.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.16.0
[1.15.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.15.0
[1.14.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.14.0
[1.13.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.13.0
[1.12.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.12.0
[1.11.1]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.11.1
[1.11.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.11.0
[1.10.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.10.0
[1.9.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.9.0
[1.8.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.8.0
[1.7.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.7.0
[1.6.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.6.0
[1.5.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.5.0
[1.4.4]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.4.4
[1.4.3]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.4.3
[1.4.2]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.4.2
[1.4.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.4.0
[1.3.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.3.0
[1.2.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.2.0
[1.1.1]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.1.1
[1.1.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.1.0
[1.0.0]: https://github.com/dmitrbrvsk/win-owa-widget/releases/tag/v1.0.0
