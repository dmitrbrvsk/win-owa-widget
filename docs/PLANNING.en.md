# Meeting preparation and time planning

[Русский](PLANNING.md) · [Guide](GUIDE.en.md)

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
