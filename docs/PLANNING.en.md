# Meeting preparation and time planning

[Русский](PLANNING.md) · [Guide](GUIDE.en.md)

## Review changes and invitations

Enable **Notify about meeting changes** in Settings. When changes arrive, open **Calendar changes** in the widget. To open the panel automatically, enable **Show changes in a separate window instead of Windows notifications**.

Expand a series to choose a date. Invitations from different accounts stay separate. The conflict count covers loaded occurrences only. Several conflicts on the same occurrence count once. **Dismiss displayed** clears only the cards on the currently open pages. It sends no reply to the organizer.

When you create a meeting without a start time, the widget suggests the next half-hour slot within working hours, Monday through Friday. Duplicating a meeting preserves its duration. An explicit start time takes precedence, even on weekends.

## Customize reminders and the tray icon

In Settings, press **Ctrl+F**, type the name of a setting and press **Enter** to jump to it. **Esc** clears the search. Search excludes values entered in fields.

- **Reminder sound** lets you preview six tones for the app window. Windows notifications use the system sound. **Silent** mutes both.
- **Reminder window position** offers six positions on the screen with the mouse pointer.
- Under **Tray icon**, choose **Smart** to see minutes during the last 15 minutes before a meeting, **Countdown** to keep the timer visible, or **Status** to see your availability.

## Meeting preparation

Open a meeting card and expand **Meeting preparation**. Important meetings expand it by default. **Prepare** in the reminder window opens the card in the full calendar. Click the meeting in a native Windows notification to open its card.

The section collects the agenda, personal note, open checklist items and materials. Pin up to ten named HTTPS links. Pinned links are encrypted locally, separately for each account, and opening them requires native confirmation showing the address. Removing a link revokes access even from an already displayed card. Notes and pinned links are not sent to the organizer.

When Exchange supplies a series identifier and a previous occurrence is loaded, its personal note and unfinished checklist are included. Meetings are never connected by a matching subject. Missing history is explicitly indicated. Use **Refresh preparation** to reread saved local notes and checklist changes.

## Time off and private appointments

The create/edit form offers an **All day** option with an inclusive last date, availability (**Free**, **Tentative**, **Busy**, **Out of office**) and **Private in Exchange**. Quick presets prepare time off, lunch and private appointments. Check the subject, dates and attendees before saving. An all-day appointment can span up to 366 calendar days.

The native confirmation displays the actual options saved to Exchange. Free entries do not block availability; all-day absences do. Unknown all-day availability is treated conservatively for Focus Time. Private in Exchange is an appointment property; the widget's screen privacy mode is a separate setting.

Meeting templates are available for timed events.

Dates use the computer's time zone. All-day appointments require a supported Windows time zone; creation does not fall back to UTC after a time-zone failure.

## Moving and resizing

In the full calendar's **Day** or **Week** view, drag a meeting you organize to a new time. Week view also supports moving between dates. Drag its bottom edge to resize in 15-minute steps, or focus the edge and press Up/Down.

A preview shows the old/new time, account and conflicts. A native confirmation follows. Nothing changes before confirmation; Exchange sends normal updates to attendees. Only the selected occurrence of a recurring meeting changes.

Only organizer-owned, timed events with a known version support gestures. A stale server version is rejected. Use ordinary edit actions for all-day events and the paginated list used on very dense days.

## Weekly Focus Time

Open **Weekly Focus Time plan**, select an account, choose one to five blocks and a duration of 30, 60, 90 or 120 minutes, then select **Find gaps**. The account remembers the goal and duration. Review the suggestions, uncheck unwanted intervals and select **Create selected blocks**.

Suggestions spread across weekdays within configured work hours and include every connected calendar, even hidden ones. Each account needs recent synchronized data. Existing appointments you organize with the exact subject `Focus Time` count towards the selected week's goal.

Before and after the single native confirmation, the app reads fresh calendar views from Exchange. An unavailable account or unknown availability blocks creation. The resulting appointments are private and busy, with no attendees. The existing limit of ten calendar writes per hour still applies.

Writes are sequential and stop on the first failure. The app reports confirmed creations and attempted writes; completed appointments remain. A lost response means the last appointment may exist. It is never automatically resent, and attempted intervals are excluded from new suggestions in the current window. Refresh and check Exchange before planning again.

When an existing Focus Time block conflicts with another meeting, **Find replacement** proposes a new interval and opens a rescheduling preview. Meetings are never moved automatically.

## Review an invitation before replying

Open a pending invitation in the widget or calendar. **If accepted** compares your daily and Monday–Friday workload across connected calendars. Overlapping time counts once. The estimate needs up-to-date calendars.

When a meeting splits a free block, the widget may suggest moving it to one end of the block. The suggestion uses your schedule. Check guests’ availability before proposing a different time.

## Plan a vacation

Choose **Vacation planner** in the calendar and enter the first and last days away, inclusive. The planner uses the primary account. If only part of the period is loaded, check the remaining days in OWA.

1. Check your roles and unfinished checklist items. Open meetings you host to reschedule them. For other invitations, select the ones to decline, edit the message and optionally name a covering colleague. Confirm each decline separately. Cancelling stops the remaining declines.
2. Create an out-of-office event. You can separately notify specific colleagues and schedule internal Exchange replies. Check the mailbox, dates and text in the system dialog. The saved text of a disabled reply will be replaced. Use OWA to edit a reply that is already active or scheduled.
3. Review the suggested free hour on the first weekday back. The button opens a draft.

## Create a meeting from text

Press **Ctrl+K** in the calendar, enter a phrase and select **Create from text…**.

- “Review with Alex tomorrow at 15:00 for 45 minutes”
- “Find 30 minutes with my team on Friday” for a saved group called “My team”
- “Lunch every weekday at 13:00”

The widget parses the phrase locally and uses Exchange for directory and availability lookups. Choose an address when multiple people match. Check the draft before sending it. Weekday recurrence defaults to 10 meetings. Availability is checked for the first one.

## Open a colleague’s card

Expand **Favorite colleagues** in the widget and click a name to see directory details, find 30 minutes together, schedule a meeting or write a message. The call button appears when the colleague has a personal room link.

**Shared meetings and tasks** searches loaded events in the primary account. Attendee checks and personal checklist lookups are limited to 30 meetings. The card shows the number checked. Your personal note is encrypted on this device and deleted when you remove the favorite.
