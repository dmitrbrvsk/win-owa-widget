# OWA Widget Guide

[Русский](GUIDE.md) | English

[← Overview and download](../README.en.md)

Details about features, connection and diagnostics. New interface demos are in the [README](../README.en.md).

[Meeting preparation, all-day appointments, drag/resize and weekly Focus Time](PLANNING.en.md)

[Meeting scheduling: team, slot watch, invitation checks and video conferences](SMART-SCHEDULING.en.md)

## Contents

- [Features](#features)
  - [Vacation planner](#vacation-planner)
  - [Internal automatic replies](#internal-automatic-replies)
  - [Create a meeting from text](#create-a-meeting-from-text)
  - [Workload before accepting an invitation](#workload-before-accepting-an-invitation)
- [Frequently asked questions](#faq)
- [Troubleshooting](#troubleshooting)
- [Groups, privacy and diagnostics](#groups-privacy-and-diagnostics)
- [Security](#security)
- [Memory](#memory)
- [For developers](#for-developers)
- [Interface gallery](#interface-gallery)

## Features

### Calendar and tray icon

- **Tray icon with a countdown.** Starting 15 minutes before a meeting, the icon shows the minutes until it starts; during the meeting, it shows the time remaining. A yellow dot in the corner means there are invitations you have not answered. In the last 2 minutes, the icon turns red; if you are attending the meeting (you accepted the invitation or are its organizer), it also flashes, alternating between filled and outlined states for no more than 2.5 minutes. When Windows animations are disabled, it stays red without flashing. The tooltip shows the meeting title and invitation count.
- **Window by the tray.** Opens next to the icon at any edge of the screen. It contains the next meeting with a “Join” button (from 30 minutes before the start until the meeting ends), a strip of the day's meetings, and a timeline with a red “now” line. Overlapping meetings appear side by side.
- **Large calendar window.** “Calendar…” in the tray menu or the widget's expand button opens the schedule and the selected meeting's details side by side. It opens maximized the first time; you can resize it and move it to another monitor. Closing it leaves the app in the tray. Opening it from a meeting's details preserves the day and selected meeting. Ctrl+F opens search; date selection and search use meetings already loaded and do not request an archive from the server. Privacy mode also applies to this window.
- **Working day.** The timeline shows working hours only (08:00–20:00 by default, configurable); meetings outside those hours still appear because the range expands to include them.
- **Free windows and back-to-back meetings.** Gaps of 30 minutes or more within working hours are outlined on the timeline; above it you see today's next free window, and a warning when meetings run for 3 hours or more with no break. Clicking a window starts a new meeting there (at most an hour long). Computed from the meetings already loaded, nothing is sent to the server; unanswered invitations count as busy, as in Exchange. Turn it off in the settings (Appearance).
- **Meeting details.** Attendees and their responses, the full description with links, copying the link or “title + time + link”. The same actions are available by right-clicking a meeting on the timeline.
- **Meeting search.** Press Ctrl+F or `/` in the window; Esc closes it. Searches the title, organizer, location, categories and the beginning of the description; every search word must match. The Russian letters U+0435 and U+0451 are treated as equivalent. Only meetings already loaded are searched; the query is neither sent to the server nor written to the log.

### Working with your calendar

1. Open the full calendar from the widget's expand button or the tray menu. Use **Day**, **Week** and **Month** to change the view. Dates outside the loaded range are marked unknown.
2. On today's schedule, expand the daily briefing in the right panel (shown while no meeting is selected) to see meetings, busy time, overlaps, unanswered invitations and the next free slot. Choose 30, 60, 90 or 120 minutes in **Focus Time** and select **Book** to open a personal appointment draft.
3. Use the filter button next to the search field to filter by organizer, category, attendee and dates. The search field can be empty. Attendee filtering looks up details for up to 30 candidate meetings per search and reports failed lookups.
4. In a meeting card, expand **Favorites, category and checklist**. Pin an upcoming meeting, mark it important, choose a category color or add action items, then select **Save locally**. **Duplicate meeting** opens a new draft with the title, location, description and attendee roles. Sending from the desktop app requires confirmation.
5. In the new meeting form, save the filled fields as a template or apply a saved template. Use Ctrl+K in the calendar to open the command palette and jump to a meeting or another screen.

Under **Settings → Reminders and mini widget**, set the lead time for ordinary, important and recurring meetings. Choose the Work, Vacation, Presentation or Quiet profile, show the movable always-on-top timer or open notification history. Quiet shows only important meetings. The global reminder switch applies across profiles.

[Watch the video demo](https://dmitrbrvsk.github.io/win-owa-widget/?lang=en#demo)

### Vacation planner

Open the full calendar and select **Vacation planner** next to the weekly Focus Time plan. Check the primary calendar name. The Vacation reminder profile controls notifications separately. Privacy mode hides the planner.

1. Set **From** and **Through**. Both dates are included. Choose today or a later date and a period of up to 366 days. Refresh the calendars if the period is stale or incomplete. The list shows only loaded meetings from the primary account.
2. Select **Create out-of-office event** to open an all-day draft. Review the dates and save it. Email and automatic replies are separate actions.
3. Review **Message**. If you enter a covering colleague, the widget appends their name. This text is shared by decline comments, the email to colleagues and internal automatic replies. Recheck any manually edited dates in the message after changing the period.
4. Select **Check roles and tasks** to check up to 20 meetings at a time. Choose **Reschedule…** for meetings you host. For invitations, check **Decline** and select **Decline individually with message**. Confirm each occurrence separately. Cancelling stops the remaining requests. Replies already sent still stand.
5. To notify colleagues, enter comma-separated email addresses and select **Send email…**. After confirmation, check the outbox. You have 20 seconds to undo the queued email.

Under **Back at work**, **Catch up on mail** opens a one-hour draft on the first weekday back. If the widget cannot verify a free hour, choose a time manually in the calendar.

### Internal automatic replies

Review the dates, message and covering colleague in the vacation planner. Select **Internal automatic reply…**. Check the mailbox, period and full text in the system dialog before selecting **Schedule**.

**Important.** Scheduling replaces the saved text of a disabled reply and turns off replies to external senders. If a reply is already active or scheduled, the widget asks you to check OWA and leaves the existing settings in place.

Once you see **Reply scheduled**, edit or cancel it in OWA. Changing fields in the planner does not update Exchange. If the connection drops, check the current status in OWA before retrying. Demo mode leaves Exchange settings unchanged.

If the mail window is enabled, its **Auto-reply** button shows whether the mailbox answers by itself and can turn that off; change the text or the period in OWA.

### Create a meeting from text

Press **Ctrl+K** in the full calendar, type “Lunch every weekday at 13:00” or “Обед каждый будний день в 13:00” and select **Create from text…**. Check the title, date, duration and guests. If several colleagues match a name, choose the correct address.

Select **Draft** next to a time. Review the recurrence and recipients in the editor. Opening the draft sends no invitations. If you see “Availability unknown”, check guest availability separately. Privacy mode hides the command.

### Workload before accepting an invitation

Open a pending invitation. Under **If accepted**, the first percentage shows your workday load without this meeting and the second includes it. The weekly estimate requires fresh data for Monday through Friday. Overlapping time across connected calendars counts once. If you are busy from 10:00 to 11:00, an invitation for 10:30–11:30 adds only 30 minutes.

If the meeting splits a free block, the widget may suggest moving it to the edge of that block. This suggestion does not check guest availability. Viewing the estimate sends no response. All-day, overnight and free events have no estimate. Privacy mode hides the estimate. Refresh the calendars if the data is stale.

### Other changes in 1.17.0

- **Meeting changes.** Enable “Notify about meeting changes” to review invitations, reschedules, cancellations, rooms and call links in one panel. Dismissing a card sends no response. For recurring invitations, expand the series under the right account and pick a date. Conflict counts cover loaded occurrences only.
- **Working hours.** If you leave the time blank, review the suggested half-hour slot. A duplicate keeps the original duration. You can choose a weekend manually.
- **Favorite colleagues.** Open a colleague’s card to find 30 minutes together or review shared meetings and tasks. A private note is stored encrypted on this computer.
- **Settings.** Press Ctrl+F, type “tray” and press Enter. Choose Smart, Countdown or Status. For the reminder window, choose one of six positions and preview six tones. Windows notifications use the system sound.

### Calls

- **Call links.** Teams, Zoom, Webex, Google Meet and KTalk links are detected in the online-meeting field, location and description. If a link points to an unfamiliar site, its actual address appears beside “Join” everywhere: in the window, timeline, search results, notification and tray menu.
- **Keyboard shortcuts.** They work from any program: **Ctrl+Alt+J** joins the meeting that is on or starts within 10 minutes (it opens at once only a meeting you accepted or run with a Teams, Zoom, Webex, Meet or KTalk link; with several calls, an unanswered invitation or a link to an unfamiliar site, the widget opens and shows where the link goes), **Ctrl+Alt+W** shows or hides the widget, **Ctrl+Alt+N** starts a new meeting. Change or turn them off in the settings: use two of Ctrl, Alt and Shift (one of them Ctrl or Alt) and a letter, a digit or F1–F24. If another program already holds a combination, the settings say so. In privacy mode Ctrl+Alt+J opens no call; it shows the widget instead.

If another meeting starts within two minutes while you are busy, a transition reminder opens. The mini widget shows the current meeting, a countdown and a Join button for a single upcoming call within ten minutes. The mini widget includes meetings you organize, accept or tentatively accept and skips events marked Free. For simultaneous calls choose the meeting in the calendar.

Ten minutes before an accepted, tentative or organizer-owned meeting without a call link, the widget checks the full Exchange description. It skips solo appointments and in-person meetings with a location, and defers the check when the request fails. Notification profiles and reminder settings apply. Privacy mode disables the extra checks. With change notifications enabled, the widget reports replaced or removed links and changes of location.

### Outbox

1. Select the envelope in the full calendar. Choose an account and enter the addresses, subject and message.
2. Select an undo window of 10, 20 or 30 seconds. Alternatively, select **Schedule send** and choose a local date and time. The default is tomorrow at 09:00.
3. Check the sender, recipients, timing and text in the native dialog. The countdown starts after confirmation. Use **Undo** before submission. The text returns to the form. If the form already holds another draft, the cancelled email stays under **Not sent** while the window is open. Select **Edit** to swap them.
4. Each account stores up to 50 emails in an encrypted queue on this computer. Delivery requires the widget to be running with Exchange connected. Overdue messages wait until the app resumes, connects and exits privacy mode. If the connection drops and the message certainly was not submitted, the widget retries after a pause of 30 seconds to 5 minutes. Removing an account or changing its owner clears that queue and closes any draft open for that mailbox.
5. If delivery is unconfirmed, check Sent Items before retrying. The widget never automatically resubmits an uncertain message. Emails already sent to Exchange cannot be recalled here.

Scheduling and undo apply to new messages from this form. MCP actions, invitation replies and late notices bypass the queue.

### Invitations and meetings

- **Running late.** Click “Notify organizer · 5 min late” in a Windows notification to send a separate email immediately. In the meeting card or reminder window, choose 5, 10 or 15 minutes and confirm in the system dialog. The action requires an organizer address from Exchange and keeps your RSVP unchanged.

- **Invitation responses.** “Accept”, “Tentative” and “Decline” without Outlook, from the window or directly from a notification. New invitations are grouped at the top.
- **Recurring meetings.** Choose “This occurrence” (the default) or “Entire series” in the meeting card. Clear “Notify organizer” to change your status without sending a message. This hides comments and time proposals. Time proposals apply to a single occurrence.
- **Attachments.** A paperclip marks meetings with files on the timeline. Click a file name to preview text or a PNG, JPEG, GIF or WebP image. Use “Save” for other formats. “Save all” asks for a folder and numbers duplicate names. Each file has a 25 MiB limit.
- **Removing cancelled meetings.** Open a cancelled meeting and select “Remove from calendar” or “Remove all cancelled”. The latter covers meetings already loaded for that account. After confirmation, the widget checks each cancellation with Exchange and moves confirmed items to Deleted Items without sending mail.
- **Agendas and categories.** Descriptions preserve tables, lists and emphasis. When Exchange supplies category colors, the card displays them and the timeline uses the first assigned color. All 25 Outlook colors and custom category names are supported. A local meeting color takes precedence.
- **Reply with a comment and “Propose another time”.** Add a comment of up to 1000 characters to your response or suggest another time: the organizer receives a message with your response and the new time. This is a normal response containing text, not an Outlook counterproposal (Exchange does not accept those through this interface): it does not move the meeting in the organizer's calendar. A native Windows dialog shows the reply text before sending.
- **Overlap warning.** If an invitation overlaps a meeting you accepted or organize, a marker appears in the list and meeting details; you can decline the extra meeting in two clicks.
- **Personal meeting notes.** The “My note” field in meeting details; notes stay on your computer in an encrypted file (DPAPI), are never sent anywhere and are not visible to attendees. They are deleted automatically three months after the meeting, or all at once in Settings.
- **Create meetings** with invitations, including **recurring meetings**, **change and cancel** your own meetings while notifying attendees, and **find free time** using availability: see [Creating a meeting](#creating-a-meeting) and [Finding free time](#finding-free-time).
- **Meeting statistics** for a week or month: how much time meetings take and whom you meet with — see [Meeting statistics](#meeting-statistics).
- **Meeting reminders:** Windows notifications with buttons or the app's own window above the taskbar (choose in Settings). Meetings starting at nearly the same time are shown together.
- **Change notifications:** “Meeting moved”, “Meeting cancelled”, “New invitation”. At most six per hour; if many meetings change at once (for example, a recurring series is edited), one summary notification is shown.

### Sign-in, security and appearance

- **Sign-in.** With no login or password supplied, the app uses your Windows account (Kerberos / NTLM, no password needed). With credentials supplied, it uses NTLM or, for older servers, the OWA login form. The address field needs your OWA server (the address in your browser, for example `mail.company.ru`), not an email address. Settings opens on first launch so you can enter it.
- **Security.** Windows encrypts the password using DPAPI; it is bound to your server and sent only there. Only HTTPS is allowed; redirects to another host or port are stopped. Changing servers requires a native confirmation dialog. Certificates are checked against the Windows certificate store; trusting an internal certificate requires a native dialog showing its fingerprint. The meeting cache is encrypted. Only `http(s)` links can be opened. See [Security](#security) and [SECURITY-MODEL.en.md](SECURITY-MODEL.en.md).
- **First-run introduction:** a short tour of the tray icon, connection settings and app features. Shown once, can be skipped with one click, and can be reopened from Settings.
- Light and dark themes, Russian and English, startup when you sign in to Windows, and three window sizes.

### Language of native connection dialogs

The native dialogs for changing the server and trusting a certificate currently remain in Russian, even when English is selected. Their key buttons are **“Отмена” = Cancel**, **“Подключиться” = Connect**, and **“Довериться этому сертификату” = Trust this certificate**. Check the server address before connecting. For an internal certificate, ask your IT team for the company root certificate or a verified fingerprint, and compare that fingerprint with the one shown in the dialog. If it differs or you cannot verify it, choose **“Отмена” (Cancel)**. The English interface does not yet mean that every native dialog is localized.

More details about the main features follow.

### Creating a meeting

Open it with the “+” button in the tray window, “Create meeting…” in the tray menu, or “Create a meeting at this time” in the free-time window (the time is filled in automatically).

- **Description.** Select “Format agenda” to add emphasis, lists or a table. Tab moves to the next cell and adds a row at the end of the table. “Plain text” clears formatting. Pasted content is inserted as plain text.
- **Attendees.** “Required” and “Optional”. Start typing a name or address to get suggestions from the Exchange address book. Paste a complete address or a list separated by commas, semicolons or newlines. Only ordinary addresses using Latin letters and digits are accepted: addresses with lookalike Cyrillic letters are rejected so an invitation is not sent to an impersonator.
- **Frequent people and places.** Under the attendee field are buttons with the people you meet most, and under the location field the rooms you use most. One click adds the person or fills in the place. The list is built on your computer from the meetings created in the widget and from the organizers and locations of your calendar. It is kept per account in an encrypted file and hidden in privacy mode; “Forget frequent people” is in Settings → Diagnostics.
- **Time.** Start and end dates and times, with quick duration choices of 30 / 45 minutes or 1 hour. Times are sent to the server as exact instants, so daylight-saving transitions do not shift them.
- **Confirmation.** When a meeting has attendees, Windows shows a **native dialog** before sending, containing the subject, time, location, beginning of the description and recipients (the first 15, then “and N more”). It is built from the data that will be sent to the server and defaults to “Cancel”. The meeting-creation window cannot press its buttons: even a compromised interface page cannot send invitations. A personal meeting without attendees also requires native confirmation before it is saved.
- **Limits.** At most 10 meetings and 300 invitees per hour; one send operation at a time; no more than 12 confirmation requests per 10 minutes. This guards against accidental loops and a stuck page.
- **If the server response does not arrive** because the connection drops, the app does not retry sending automatically: a retry could send a second invitation to everyone. It asks you to check your calendar first.
- **Recurring meetings.** “Every day”, “Every weekday”, “Every week” or “Every two weeks”, ending after a number of occurrences (at most 100) or on a date (no more than two years away). The confirmation dialog states the occurrence count: you cannot send fifty invitations without seeing that number.
- **Changing your meeting.** Meeting details for a meeting you organize include “Change”: it opens the same form with the current values filled in. Only changed fields are sent to the server; attendees are notified, and the confirmation dialog shows exactly what changes, including the old and new times and attendees added or removed.
- **Cancelling your meeting.** “Cancel the meeting” in meeting details sends a cancellation notice to all invitees. The confirmation states how many people will be notified and that the meeting cannot be restored. The safe response (“Do not cancel”) is selected by default.
- **Not tested against a real Exchange server.** The `CreateItem`, `UpdateItem`, `CancelCalendarItem` and `ResolveNames` requests follow the EWS documentation and have been checked against a fake server and in unit tests. Try your first meeting without attendees or with only yourself.

### Finding free time

Open it using the calendar button in the tray window or “Find free time…” in the tray menu.

- Specify up to 20 attendees (addresses or names from the address book) and a duration (15–240 minutes). The grid shows availability in 30-minute slots during working hours (hours and weekdays come from Settings). Use the arrows to change weeks; “Weekends” includes Saturday and Sunday.
- Colors: “Free”, “Tentative”, “Busy”, “Out of office”, “No data” (you cannot access the person's calendar or the server did not respond). Other people's meeting titles are shown only where Exchange allows you to see them.
- “Best options” lists up to five non-overlapping intervals of the requested duration without confirmed conflicts for required attendees. They are ranked by availability confidence, optional attendance and preferences. Past times are not suggested. The selected interval is highlighted and passed to the meeting draft.
- Your availability comes from the server using your mailbox address. If the server did not provide that address, the calendar already loaded by the widget is used, with a note beneath the grid.
- The request goes only to the configured Exchange server (`GetUserAvailability`); the window requests at most 20 addresses and 14 days at a time. Responses are parsed with size and time limits.
- **Not tested against a real Exchange server:** the request follows the EWS documentation and has been checked against a fake server and in unit tests.

**Smart scheduling.** Split attendees into required and optional; your own mailbox is always required. Optional attendees do not block a time but their availability affects the score. Choose a duration (15–240 minutes) and, if needed, a buffer before and after, preferred hours and constraints. Preferred hours are a soft preference; excluding lunch (12:00–13:00) and protecting local Focus Time are additional filters. Strict mode excludes unknown required availability rather than assuming it is free. The 0–100 score reflects required-availability confidence, optional attendees, preferences and proximity; it is not a probability of attendance. Option explanations include buffer conflicts.

Buffers are checked at Exchange's 30-minute resolution; even a short buffer can touch an adjacent slot, so the check is conservative. Local Focus Time protects cached entries named Focus Time, even if Exchange reports free time. Turning that setting off never overrides actual Exchange busy status. Search preferences are not sent to the server: the request remains a list of addresses and dates. Applying a saved group treats its attendees as required. Creating a meeting fills the draft with the selected time and both roles; invitations are sent only after the normal confirmation.

### Meeting scheduling (1.12.0)

See [Meeting scheduling](SMART-SCHEDULING.en.md) for details. In short:

- **My team.** In Find free time, the panel shows availability of a saved group or selected addresses in 30-minute steps and refreshes every two minutes. **Shared 30 min** carries the attendees into the search.
- **Watch for a slot.** Up to three background watches for a common slot: every five minutes the widget checks all your calendars and everyone selected, including optional attendees. The result appears in the watch panel and in a native notification with **Create meeting** and **Skip** buttons. Notifications require the Work profile and change notifications. The search window is limited to 14 days; quitting, changing calendars or enabling Privacy mode stops a watch.
- **Share availability.** Choose 1, 2, 5 or 7 days, a minimum interval and a time zone; only dates, times and the time zone are copied. A tray shortcut shares today and tomorrow from 30 minutes.
- **Invitation checks.** The dialog warns about a missing agenda, location or link, a meeting outside working hours or on a weekend (the working-hours check is skipped for all-day events), external addresses or uncertain attendee availability. Configure internal domains and disabled checks in Settings → New meetings → “Invitation checks”; the single **Save** button stores them.
- **Resolve a conflict.** Meeting details offer up to three alternative times within seven days, shortening by 15 minutes, and sending the options to the organizer in a **Tentative** reply comment.
- **Reply check before a meeting.** For your own meeting, enable the last-hour check and mark key attendees.
- **Video conferences.** The meeting editor saves a permanent HTTPS link or creates a Kontur Talk room on a `*.ktalk.ru` subdomain with a personal key. Creating a room requires native confirmation; the key is stored encrypted and never shown in the interface.

When creating a recurring meeting, select **Find a recurring time**. The widget compares up to the first 12 occurrences in 30-minute slots. Weekly and biweekly meetings also compare workdays within seven days of the chosen start date. A score of 9/10 means that you and all required attendees are free for nine out of ten occurrences. Optional attendance breaks ties. Availability is reused for five minutes. Conflicts and unknown dates are listed separately. Select an option to apply it to the draft.

### Meeting statistics

Select **Calculate person-hours** under **Team time in meetings I organize**. Duration inside the period is multiplied by the number of participants, including you and excluding declines. A half-hour meeting with three colleagues totals two person-hours. This is a scheduled estimate. All-day, solo, cancelled and free events are excluded. This action queries up to 100 attendee lists and reports partial results.

Open it using the chart button in the tray window or “Meeting statistics…” in the tray menu.

- **Period:** “This week”, “Last week”, “Last 4 weeks”, “This month”, “Last month” (weeks start on Monday; the dates are shown alongside).
- **Key figures at the top:** total meeting time, share of working hours (from Settings), meeting count, average duration, busiest day, number of back-to-back meetings (starting when another ends), and working time left free. Overlapping meetings count once in busy time, so the share never exceeds 100%.
- **Daily chart:** meeting hours for each day, rendered in ordinary HTML without external libraries. A meeting crossing midnight is split between the two days; a meeting extending beyond the period counts only for its portion within it.
- **“Most often with”:** by hours and meeting count. This metric groups meetings by organizer without requesting attendee lists. Meetings you organize appear on a separate line.
- **Breakdown by platform** (Teams, Zoom, Webex, Google Meet, KTalk, other link, no link) and **your response** (accepted, tentative, organizer, unanswered).
- **Excluded:** cancelled meetings (including those with a “Cancelled:” prefix) and meetings you declined, and timed meetings shown as Free. All-day entries count as days, not hours; otherwise a week on call would look like 168 hours of meetings.
- **Data source.** The widget keeps only the previous 7 days and next 30 days in memory, so meetings for the selected period and the previous period are requested sequentially using `GetCalendarView`, the same request used for normal synchronization. The period is validated before the request: at most 60 days, no more than two years from today; one request at a time, at most 20 per 10 minutes. The separate person-hours calculation requests attendee lists when you click the button. The response is not cached and does not replace the synchronized list: it lives only in this window.
- **Meeting Insights:** compare with the previous full period, average hourly occupancy heatmap, recurring and one-off meetings, uninterrupted gaps of 60 minutes or more, transitions with breaks under ten minutes, and time outside work hours. Days with all-day events are excluded from focus estimates. Figures represent scheduled calendar time, including future meetings, not actual attendance.
- **CSV export:** saves only daily numeric aggregates locally, without names, subjects, addresses or links. Choose a file in the native save dialog. Analytics and export are unavailable in privacy mode.
- All calculations are in `src/shared/stats.ts` and `src/shared/meeting-insights.ts`, independent of Electron and React, and covered by tests.

### Notifications

Reminders and change messages appear as Windows notifications. Their buttons work without opening the app window.

| Notification               | Contents                                                                                                                                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meeting reminder           | “Meeting in N min”, title, time and organizer. Each meeting has “Join” (with the service name or link host) and “Prepare”; below is “Remind me in 5 minutes”, shorter when 5 minutes or less are left. Stays until you respond.                         |
| New invitation             | Who invited you, to what and when. An “Accept” button; clicking the text opens meeting details.                                                                                                                                                         |
| Meeting moved or cancelled | What changed and the new time. Clicking the text opens meeting details.                                                                                                                                                                                 |

How this works and its limits:

- **“How to show the reminder” setting.** “Automatic” uses Windows notifications only for an installed copy (it has a Start menu shortcut, which Windows needs to deliver app notifications). In portable mode, this setting uses the app's own reminder window, which remains visible. “Windows notification” and “App window” explicitly select either option.
- If the system reports a failure to display a notification, the app opens its own reminder window. If Windows silently moves the notification to Notification Center (see below), the app cannot detect that.
- Windows “Do not disturb” and “Focus assist” may keep notifications in Notification Center; this is system behavior. If missing meetings is a concern, select “App window”.
- Buttons work while the app is running. A notification left in Notification Center after you quit simply starts the app when clicked.
- The log records counters only (“toast: handed to Windows”, “changes: 2 new”), without meeting titles.
- **Not tested manually on a real Windows system.** Notifications with buttons and a dropdown follow the Electron 44 documentation and have unit tests for their logic (which button does what), but have not been visually checked on a live system: Windows is unavailable in the development environment. Check an installed copy first; if something looks or works incorrectly, select “App window” and report the problem.

<p align="right"><a href="#contents">↑ Back to contents</a></p>

## F.A.Q.

### General questions

<details>
<summary><b>What is this, and how does it differ from Outlook?</b></summary>

A small app in the Windows notification area: it shows meetings from your Exchange server through OWA, reminds you about them, joins calls with one click, answers invitations, creates meetings and finds free time. The full calendar lets you compose email and choose when to send it. To read and reply to messages, enable the [experimental inbox](MAIL.en.md) in Settings.
</details>

<details>
<summary><b>Which servers are supported?</b></summary>

Designed for corporate, on-premises Exchange with OWA web access: an OWA login form or integrated Windows authentication (Kerberos / NTLM). Exchange Online (Microsoft 365) and sign-in through a separate single sign-on portal (ADFS, Azure AD and similar) are unsupported and untested. In those cases the app stops and explains where it was redirected. Meeting creation, people lookup and free-time search follow the EWS documentation and have not yet been tested against a real Exchange server: create your first meeting without attendees or with only yourself.
</details>

<details>
<summary><b>Can I connect Google Calendar, iCloud or several Exchange accounts?</b></summary>

You can connect several on-premises Exchange accounts. In Settings, enter each account’s server and credentials or use your current Windows sign-in, then choose its color and which account is primary. The popup and full calendar combine meetings, and the shared filter changes the schedule and search. The tray and reminders still use all calendars. Google Calendar and iCloud are unsupported.
</details>

<details>
<summary><b>How much memory does the app use?</b></summary>

About 70–90 MB when idle and 130–150 MB with the widget window open on Windows: it uses Electron, which embeds Chromium. See [Memory](#memory).
</details>

### Sign-in and data

<details>
<summary><b>Which server address should I enter?</b></summary>

The OWA address from your browser's address bar, for example `mail.company.ru`. An email address (`name@company.ru`) is not valid and is rejected immediately. Settings opens on first launch so you can enter it.
</details>

<details>
<summary><b>Do I need a login and password?</b></summary>

Not necessarily. Leave both fields empty to use your Windows account (Kerberos / NTLM). If supplied, credentials are used in the same form as for OWA (for example, `DOMAIN\login`). After an incorrect password, the app makes one attempt and stops synchronization until you change the settings, to avoid locking your domain account.
</details>

<details>
<summary><b>Where does my data go? Is there telemetry?</b></summary>

With MCP disabled, calendar data and credentials go only to the Exchange server in Settings. If you enable [Local MCP](MCP.en.md), the client may forward permitted data to its provider. Credentials remain excluded. Update checks separately ask GitHub for a release version, without calendar data or authentication. The “Notify about new versions” switch in Settings controls scheduled checks. There is no telemetry or automatic installation. Interface pages cannot make network connections. People suggestions, attendee availability, meetings for statistics, newly created meetings and invitation responses also go only to that server. Meeting search is local. See [Security](#security) and [SECURITY-MODEL.en.md](SECURITY-MODEL.en.md).
</details>

<details>
<summary><b>Where is the password stored?</b></summary>

In your Windows profile, encrypted with DPAPI and stored with the server address it belongs to: the app will not send it to another server. If encryption is unavailable, the password is not saved at all. The meeting cache is encrypted in the same way.
</details>

### Installation and updates

<details>
<summary><b>Windows SmartScreen warns about the installer. Is that expected?</b></summary>

Unsigned builds can trigger this warning. Download only from this repository's [Releases](https://github.com/dmitrbrvsk/win-owa-widget/releases), compare the file's checksum with `SHA256SUMS.txt` (commands in [SECURITY.en.md](../SECURITY.en.md)), and only then choose “More info” → “Run anyway”.
</details>

<details>
<summary><b>Installer or portable archive?</b></summary>

The installer (`OWA-Widget-Setup-*.exe`) installs in your user profile without administrator rights, creates a Start menu shortcut (required for Windows app notifications), and can be removed through “Settings → Apps”. The portable archive (`OWA-Widget-*-portable-x64.zip`) is simply extracted and run; Windows notifications are not guaranteed, so “Automatic” mode uses the app's own reminder window.
</details>

<details>
<summary><b>How do I update the app?</b></summary>

Check manually or enable new-version notifications in Settings. On a signed Windows installation, select “Download update”. The “GitHub release” link next to the version opens the release notes and manual downloads. When the download finishes, select “Install and restart” and check the version in the system dialog. After you confirm, the widget checks the latest release and the installer signature again. If both checks pass, the app updates and restarts, keeping your settings and password. For unsigned builds, download and verify the installer from GitHub and run it manually. For portable copies, download and extract the new archive from the release page.
</details>

<details>
<summary><b>How do I uninstall the app and remove my data?</b></summary>

For an installed copy, use “Settings → Apps”: the uninstaller removes settings, encrypted password, cache and log. If you enabled “Start when I sign in to Windows” for the portable copy, disable it before removing that copy. Quit the app from the tray menu and delete its folder. Only delete `%APPDATA%\OWA Widget` if you no longer need the profile, including for any installed copy.
</details>

<details>
<summary><b>How can I reopen the introduction?</b></summary>

Settings → Diagnostics → “Show the introduction again”. It opens automatically only on the first launch, not after updates.
</details>

<details>
<summary><b>I closed the window but the app is still running. How do I quit or disable startup?</b></summary>

Closing a window does not quit the app: it stays in the notification area (on Windows 11, the icon may be under the “^” arrow). Select “Quit” from the icon's right-click menu, or quit from Settings. Startup is controlled in Settings with “Start when I sign in to Windows”.
</details>

### Window, icon and meetings

<details>
<summary><b>What does the tray icon mean?</b></summary>

A calendar without a number: no meetings or more than 15 minutes until the next one. Blue with a number: up to 15 minutes until a meeting. Green with a number: a meeting is in progress, showing minutes remaining. Red: less than two minutes until the start; if you are attending, the icon also flashes. A yellow dot in the corner means unanswered invitations. Hovering shows the meeting title and the number of unanswered invitations. See all states in the [gallery](#interface-gallery).
</details>

<details>
<summary><b>How do I find a meeting?</b></summary>

Press Ctrl+F or `/` in the tray window. Searches titles, organizers, locations and the beginning of descriptions among loaded meetings; all search words must match. Esc closes search.
</details>

<details>
<summary><b>How do I copy a meeting title or link?</b></summary>

Right-click a meeting on the timeline for “Copy title”, “Copy link” (if available) and “Copy title, time and link”. These actions are also in meeting details.
</details>

<details>
<summary><b>A shortcut does nothing, or gets in the way of another program</b></summary>

Windows does not hand over a combination another program already holds: Settings → “Keyboard shortcuts” shows “Taken by another program” next to it. The other way round, other programs no longer receive a combination the widget has registered. For example, in IntelliJ IDEA and WebStorm **Ctrl+Alt+N** is Inline and **Ctrl+Alt+J** is Surround with Live Template. Click the field and press another combination, or turn it off with the cross, then “Save”.
</details>

### Creating meetings and finding free time

<details>
<summary><b>How do I create a meeting, and what happens to invitations?</b></summary>

Click “+” in the tray window or “Create meeting…” in the tray menu. Enter a subject, time and attendees (suggestions come from the Exchange address book). With attendees specified, Windows shows a dialog listing recipients before sending: invitations go out on your behalf only after you click “Send”, with “Cancel” selected by default. A meeting without attendees is saved only in your calendar. See [Creating a meeting](#creating-a-meeting) for details and limits.
</details>

<details>
<summary><b>Can I move or cancel a meeting?</b></summary>

Yes, if you organize it: open its details and use “Change” or “Cancel the meeting”. Both require confirmation in a Windows dialog, showing exactly what will change and how many people will be notified. You cannot change someone else's meeting: the organizer has not granted you that permission.
</details>

<details>
<summary><b>Can I make a meeting recurring?</b></summary>

When creating it, use “Repeat” → every day, every weekday, every week or every two weeks, ending after a number of occurrences or on a date. To edit one occurrence of a meeting you organize, open its card and select **Edit this occurrence**. The app checks its item type and version in Exchange and updates that occurrence only. If the version changed, refresh the calendar and reopen the card.
</details>

<details>
<summary><b>Why does sending invitations require a Windows dialog instead of a button in the app?</b></summary>

It is a safeguard: the system draws the dialog and the interface page cannot press its buttons. Even if the app window were compromised, it could not send invitations without your response. The dialog shows exactly what will be sent.
</details>

<details>
<summary><b>No response arrived after “Send”. Should I click again?</b></summary>

Check your calendar and Sent Items in OWA first. If the connection dropped while the response was on its way, the meeting may already exist. The app deliberately does not retry sending automatically, to avoid sending a second invitation to everyone.
</details>

<details>
<summary><b>Why does a person show “No data” in the grid?</b></summary>

Exchange did not provide their calendar: you lack free/busy permissions, the address was not found, or the server did not respond. That person lowers the reliability of “Best options”. Strict mode excludes an interval if a required attendee has unknown availability. Other people's meeting titles appear only where Exchange allows them.
</details>

### Notes

New notes are stored separately for each server and sign-in identity. Switching accounts does not expose or delete another account's notes. Settings → “Delete account notes” deletes notes only for the current account and requires native confirmation.

After updating, older notes may show a warning in Settings. The old `notes.bin` file did not record its owner, so the app preserves it without opening it or assigning it to the current account. It is not removed by “Delete account notes”. Keep a private backup of `%APPDATA%\OWA Widget\notes.bin`; do not publish it. Automatic import is unavailable because the account cannot be determined reliably. Recover old notes only with a verified account and trusted local assistance.

Unreadable encrypted notes and participant-group files are preserved. Writes to the affected file are blocked until access or encryption is restored and the app is restarted. Do not delete the original to dismiss an error.

### Migrating older account data

The new format distinguishes Windows SSO from a manual `windows` login on the same server. Groups and notes for ordinary manual accounts migrate automatically. The old `windows` owner was ambiguous: these records remain separate until you choose “Recover for the current account” in Settings and confirm the assignment in a native dialog. Check the server and account first. Cancelling imports nothing; the same source cannot be assigned to two accounts.

When note IDs conflict, the current note wins and the original stays in its old encrypted file. Conflicting group names receive a numeric suffix. Limits stay the same: insufficient capacity stops migration without deleting original data. After an interrupted write, edits to groups and notes are blocked until migration succeeds for the reserved account.

Old note files remain in `%APPDATA%\OWA Widget\notes\`; the original group file is backed up under `%APPDATA%\OWA Widget\account-migrations\*.groups.bin`, beside the encrypted ownership decision. Do not delete these files or attach them to bug reports. This recovery does not import the older ownerless `notes.bin`, which remains separate. Calendar cache is fetched from the server again, and MCP access requires fresh consent after updating.

### Notifications and problems

<details>
<summary><b>A reminder did not appear. What should I check?</b></summary>

Windows “Do not disturb” and “Focus assist” can keep notifications in Notification Center. In portable mode, “Automatic” shows the app's own window. If missing meetings is a concern, choose “App window” in Settings. See [Notifications](#notifications).
</details>

<details>
<summary><b>The calendar is empty or looks wrong. What should I do?</b></summary>

Open Settings → Diagnostics → “Reset cache”: the app forgets the saved meeting list and session and loads everything again (password and settings remain). The app shows your primary calendar. If this does not help, check the log (next question).
</details>

<details>
<summary><b>Where is the log, and what does it contain?</b></summary>

Settings → Diagnostics → “Open log folder” (`%APPDATA%\OWA Widget\logs\owa-widget.log`, up to 1 MB). It contains request addresses without parameters, response codes, errors and counters. No passwords, cookies, meeting titles or contents, request bodies or recipient addresses are recorded. Internal server addresses and certificate information remain in the log. For a public report, use Settings → Diagnostics → “Copy support report”. If a log excerpt is needed for diagnosis, review it before sharing and remove internal addresses and other internal information. Do not publish the raw log.
</details>

<details>
<summary><b>How do I report a bug or vulnerability?</b></summary>

Use the [bug report form](https://github.com/dmitrbrvsk/win-owa-widget/issues/new?template=bug_report_en.yml) for bugs: include the app version, conditions, steps, expected result and actual result. If needed, attach the safe support report from Settings; review the text and attachments and remove sensitive information before posting. Do not send passwords, cookies, tokens, calendar data, internal addresses or raw logs. Use the private [Security → Report a vulnerability](https://github.com/dmitrbrvsk/win-owa-widget/security/advisories/new) form for vulnerabilities if it is available. Otherwise, open a public issue only to request a private contact method, without any vulnerability details. See the [reporting policy](../SECURITY.en.md#reporting-a-vulnerability).
</details>

<p align="right"><a href="#contents">↑ Back to contents</a></p>

## Troubleshooting

- **“Server certificate validation failed”.** The app checks certificates against the Windows store, like Edge. The message explains why validation failed (unknown authority, wrong name or expiry) and who issued it. For an internal company certificate, installing your company's root certificate in Windows is preferable. If that is impossible, select “Trust certificate”: the app remembers that fingerprint for the server and shows a native confirmation dialog.
- **“No OWA at … (HTTP 404)”** or **“does not look like Outlook Web App”.** Check the address: it must be the OWA server, not an email address or the company website.
- **“The server redirects sign-in to …”.** Sign-in goes through another portal (single sign-on), which is not currently supported. Try leaving login and password empty to sign in with your Windows account.
- **The calendar is outdated or looks wrong.** Settings → Diagnostics → “Reset cache” forgets and reloads the meeting list and server session. Password and settings are unaffected.
- **The password disappeared after changing the server address.** This is intentional: the password is bound to the server it was entered for and is not transferred to another one. Enter it again.
- **“Cannot connect to the Exchange server (ERR\_…)”.** The value in parentheses is the reason reported by the Windows networking layer: `ERR_HTTP2_PROTOCOL_ERROR` or `ERR_EMPTY_RESPONSE` usually means a gateway or proxy is blocking the request; `ERR_CONNECTION_*` means the server is unreachable (check your VPN). The same text and request address are written to the log.
- **Nothing refreshes after an incorrect password.** This is intentional: the app makes one sign-in attempt and does not retry until you change the settings; otherwise repeated “Refresh” clicks could lock your domain account. Enter the password again in Settings.
- **A reminder did not appear.** Check Windows “Do not disturb” and “Focus assist”, or choose “App window” in Settings.
- **The window is blank or the error has no explanation.** Open Settings → Diagnostics → “Copy support report”, review it and attach it to a [bug report](https://github.com/dmitrbrvsk/win-owa-widget/issues/new?template=bug_report_en.yml). Use “Open log folder” to inspect the log; if you need to share an excerpt, review it first and remove internal addresses and other internal information.

<p align="right"><a href="#contents">↑ Back to contents</a></p>

## Groups, privacy and diagnostics

**Participant groups.** In free-time search, add addresses and select “Save group”. Give it a name, such as “My team”. Next time, choose it from the list to fill in the participants and start checking availability. Choosing a group replaces the current participants. To change a group's members, first edit the participants, then select “Edit” beside the selected group; you can also rename it. Deleting a group does not remove people from the current search. Up to 20 addresses and 30 groups per account; storage is local and encrypted. In demo mode, groups exist only in memory.

**Privacy mode.** Select the lock in the main window, the button in Settings, or the tray menu item. All windows switch to an anonymized calendar showing only times and availability. Select “Show meeting details” to return to meeting details, attendees and Settings. The mode persists across restarts. Enable it before screen sharing: previously copied text, Windows notification history, native dialogs and other apps are outside its scope.

**Connection test.** The button in Settings checks the current form values and shows the stages: “Server reachable”, “Certificate accepted”, “Signed in”, “Calendar received”. After a failure, later stages show “Not checked”; demo mode does not perform network checks. The test neither disables certificate validation nor replaces saving the settings.

**Support report.** Under “Diagnostics”, select “Copy support report”. Expand “Report contents” below to inspect it. The app version, OS, synchronization state and technical codes help locate the problem; server address, credentials and meeting contents are excluded. The report is never sent automatically. It is a separate safe report, not a copy of the full log.

**Update check.** Select “Check for updates” in Settings to compare your version with the latest stable GitHub release. On new profiles, notifications are off until you enable them. When enabled, scheduled checks run at startup if due and at most once a day. “Update” in a Windows notification opens the release page. In the widget card on a signed Windows installation, select “Download update” and then “Install and restart”. While the download is in progress, you can still open the GitHub release page to download the installer manually. Other builds support manual installation only. Before downloading or after a failure, “Later” postpones the reminder for a day. You can close the widget during or after the download. Installation requires your confirmation. Turning off notifications keeps a download you started visible in Settings. After confirmation the widget rechecks the release, signature and file checksum. If the release was replaced, download the update and confirm installation again. There are no background downloads. Exchange credentials and calendar data are never sent to GitHub.

## Local MCP (since 1.5.0)

Download the separate MCP adapter from the same release as the widget. No Node.js installation is required. In **Settings → Local MCP**, select an account and confirm access. Basic access covers your schedule, changes and statistics for loaded meetings. An empty list does not guarantee that a time is free.

To find a shared slot, enable **Other people free/busy**. To find a colleague by name, also enable **Address book people search**. Meeting titles and details have separate permissions. Privacy mode hides titles and blocks meeting detail requests.

Since 1.15.0, an assistant can work with mail: search and read messages, summarize the inbox, download attachments, send mail and change marks and folders. Five separate permissions control this. Privacy mode does not hide mail.

Creating meetings, cancelling meetings you organize, answering invitations and mail access are off by default. Even if you grant permission for an account, you must confirm each action in a native dialog. Check company policy before connecting an AI client. [Setup and MCP tools](MCP.en.md).

## Security

The app is designed to be entrusted with a corporate email password, so it uses strict safeguards. Key points:

- **Exchange requests go only to your server.** Exchange requests use HTTPS to the configured host and port. The widget contacts GitHub for manual checks, optional scheduled checks, requested downloads and a final check after confirmation. It never sends Exchange cookies or credentials to GitHub. There is no telemetry or automatic installation. Interface pages cannot make network connections.
- **The password** is encrypted by Windows using DPAPI, bound to its server and never sent to another one. Personal meeting notes are also stored locally in encrypted form and never sent anywhere. Changing servers, trusting an internal certificate and sending invitations require **native dialogs** that the interface page cannot operate.
- **Untrusted text.** Titles, descriptions, links and server responses are parsed in linear time, size-limited and sanitized. Only `http(s)` links can be opened; unfamiliar sites show their actual host.
- **Verifiable builds.** Every `.exe` has a checksum and build attestation showing it was built from this repository in GitHub Actions.

See the [security model](SECURITY-MODEL.en.md) for the full description and [SECURITY.en.md](../SECURITY.en.md) for downloaded-file verification, known limitations and vulnerability reporting.

<p align="right"><a href="#contents">↑ Back to contents</a></p>

## Memory

The app uses Electron, which embeds Chromium. When idle, two processes run (the main Node.js process and the network service), using about 70–90 MB on Windows. The main process draws the tray icon itself; the tray window is created on click and released three minutes after it is closed (while open, it adds about 60 MB). The GPU process is disabled: the widget has nothing to accelerate, and it would add a process and 30–40 MB. Settings, “Create meeting”, “Find free time”, “Meeting statistics” and reminder windows are created on demand and released when closed (each open window adds about 100 MB). Windows notifications do not create app windows.

<p align="right"><a href="#contents">↑ Back to contents</a></p>

## For developers

Requires Node.js 26.15.1 LTS and Yarn 4.18.1. With nvm, the commands below select the pinned Node.js version; on Windows without nvm, install this Node.js version separately. Install Corepack separately. It selects Yarn using `packageManager`.

Dependencies are locked in `yarn.lock`; CI installs them with `yarn install --immutable`. The project uses ordinary `node_modules`. Automatic third-party package scripts are disabled with `enableScripts: false`; the Electron binary is downloaded separately with `yarn setup:electron`. The finished app uses Electron's embedded Node.js — widget users do not need to install Node.js.

### Running

```bash
nvm install
nvm use
npm install --global --ignore-scripts corepack@0.36.0
corepack enable
yarn install --immutable
yarn setup:electron  # download Electron and verify checksums
yarn dev:demo        # fictional meetings; no Exchange required
yarn dev             # with a real account
yarn lint            # ESLint, Stylelint and formatting
yarn test            # OWA parsing, meeting logic, notifications and safeguards
yarn dist            # installer and portable .zip in release/ (on Windows with PowerShell 7)
```

Manual test cases: [TEST-CASES.en.md](TEST-CASES.en.md) — 147 checks across all screens, with preconditions, steps and expected results.

The `.exe` build runs in GitHub Actions on `windows-latest`. Version preparation and publication, release-note format and corrections to published text are covered in the [single release guide](releases/README.en.md).

### Project structure

| Folder          | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/owa/` | OWA client: sign-in, `GetCalendarView`, `GetCalendarEvent`, invitation responses, meeting creation (`CreateItem`), people lookup (`ResolveNames`), availability (`GetUserAvailability`) through EWS; XML parsing (`xml.ts`). Uses Chromium's networking stack, so Windows SSO, proxies and certificates are picked up automatically.                                                                                                                        |
| `src/main/`     | Tray icon and flashing (`tray-pulse.ts`), windows, synchronization, reminders, notifications (`toasts.ts`), the meeting-creation gate with confirmation and limits (`meeting-gate.ts`), settings and password storage.                                                                                                                                                                                                                                        |
| `src/shared/`   | Logic independent of Electron: link detection, timeline layout, tray status, meeting-list comparison (`changes.ts`), notification text and buttons (`toasts.ts`), binding the password to a server (`secret.ts`), meeting search (`search.ts`), availability grid and “Best options” (`availability.ts`), meeting statistics calculations (`stats.ts`), address validation (`email.ts`), meeting-confirmation text (`meeting-confirm.ts`). Covered by tests. |
| `src/renderer/` | React interface. Runs with demo data in a regular browser (`yarn build:browser-demo`).                                                                                                                                                                                                                                                                                                                                                                      |

For a browser demo, run `yarn build:browser-demo` and serve `dist/browser-demo/index.html` through a local HTTP server. Production `yarn build:renderer` requires the Electron preload and shows a connection error if it is missing, rather than fictional meetings. `yarn dev:demo` still starts the demo in Electron.

Days with more than 100 timed meetings or more than eight overlapping columns use a list of 50 meetings per page. Totals and navigation keep the entire day accessible; calendar search opens the selected meeting's page. All-day meetings are also paginated when there are more than 50.

## Interface gallery

Light and dark themes follow Windows. The window opens beside the tray icon.

### Tray window

<p align="center">
  <img src="screenshots/popup-light.png" width="320" alt="Tray window in the light theme: next meeting with a Join button and the day's timeline">
  <img src="screenshots/popup-dark.png" width="320" alt="Tray window in the dark theme">
</p>

<p align="center">
  <img src="screenshots/detail-light.png" width="320" alt="Meeting details: attendees, invitation response and description with links">
  <img src="screenshots/invites-dark.png" width="320" alt="New invitations at the top, dark theme">
</p>

### Replies with comments, conflicts and notes

<p align="center">
  <img src="screenshots/conflict-light.png" width="320" alt="An invitation overlapping another meeting: yellow warning and Decline button">
  <img src="screenshots/reply-light.png" width="320" alt="Replying to an invitation with a comment">
</p>

<p align="center">
  <img src="screenshots/propose-dark.png" width="320" alt="Proposing another time: new time and a comment for the organizer, dark theme">
  <img src="screenshots/note-dark.png" width="320" alt="Personal note in meeting details, dark theme">
</p>

### Free windows, keyboard shortcuts and frequent people

<p align="center">
  <img src="screenshots/free-time-light.png" width="320" alt="Day timeline: free windows outlined, the next free window above">
  <img src="screenshots/free-time-dark.png" width="320" alt="Warning about three hours of meetings with no break, dark theme">
</p>

<p align="center">
  <img src="screenshots/hotkeys-dark.png" width="400" alt="Settings: shortcuts to join, open the widget and start a new meeting">
  <img src="screenshots/frequent-light.png" width="400" alt="New meeting: frequent people and places in one click">
</p>

### Meeting search

Ctrl+F or `/` in the window.

<p align="center">
  <img src="screenshots/search-light.png" width="320" alt="Meeting search, light theme">
  <img src="screenshots/search-dark.png" width="320" alt="Meeting search, dark theme">
</p>

### Meeting creation and availability grid

The “Create meeting” window and attendees' weekly availability grid with “Best options”.

<p align="center">
  <img src="screenshots/create-light.png" width="380" alt="Create meeting: subject, time, recurrence, required and optional attendees, location and description">
  <img src="screenshots/detail-organizer.png" width="300" alt="Your meeting's details: Change and Cancel the meeting buttons, attendees with responses and description">
</p>

<p align="center">
  <img src="screenshots/availability-light.png" width="760" alt="Finding free time: weekly availability grid for five people and a list of best options on the right">
</p>

<p align="center">
  <img src="screenshots/create-dark.png" width="300" alt="Create meeting window, dark theme">
  <img src="screenshots/availability-dark.png" width="460" alt="Finding free time, dark theme">
</p>

### Meeting statistics

How much time meetings take, which days have the most, and whom you meet with most often.

<p align="center">
  <img src="screenshots/stats-light.png" width="760" alt="Meeting statistics: key figures, daily hours, who you meet with and call-platform breakdown">
</p>

<p align="center">
  <img src="screenshots/stats-dark.png" width="760" alt="Meeting statistics, dark theme">
</p>

### Tray icon

Different states: light taskbar on the left, dark taskbar on the right, with the icon at its actual size alongside.

<p align="center">
  <img src="screenshots/tray-states.png" width="760" alt="Icon states: no meetings, 12 minutes to a meeting, meeting in progress, unanswered-invitation dot, and two flashing frames two minutes before the start">
</p>

### First-run introduction

The tour shows where to find the icon, how to connect and how reminders work. You can skip it and reopen it later in Settings. In builds with a choice screen, the final step lets you enable Windows startup and scheduled update checks. Skipping it leaves both off for a new profile. The [privacy policy](../PRIVACY.en.md) explains the differences between versions.

<p align="center">
  <img src="screenshots/welcome-light.png" width="360" alt="First introduction step: where the app's icon lives">
  <img src="screenshots/welcome-dark.png" width="360" alt="Reminder tour step, dark theme">
</p>

### Reminder and settings

<p align="center">
  <img src="screenshots/reminder-light.png" width="360" alt="The app's reminder window above the taskbar, light theme">
  <img src="screenshots/reminder-dark.png" width="360" alt="The app's reminder window, dark theme">
</p>

<p align="center">
  <img src="screenshots/settings-light.png" width="400" alt="Settings: OWA address, sign-in, reminders and notifications, theme, diagnostics and cache reset">
</p>

<p align="right"><a href="#contents">↑ Back to contents</a></p>
