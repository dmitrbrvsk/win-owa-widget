# Meeting scheduling

[Русский](SMART-SCHEDULING.md) · [Guide](GUIDE.en.md)

The browser demo uses sample data. Check invitation sending, native notifications and Talk room creation in the Windows app with a connected calendar.

## In the tray window

Open **Favorite colleagues**. Search the Exchange directory by name or enter an email address. Optionally add a display name and an HTTPS link to a personal room. Save up to 20 colleagues. Use the pencil to edit or remove a colleague. The camera button opens the room after native confirmation.

While the list is expanded and the window is visible, the widget checks calendar availability every two minutes. It shows the current status in 30-minute slots and the next free interval during working hours over the next seven days. Use the refresh button for an immediate check.

The **day wrap-up** appears after today's last meeting. Click the next meeting's title and time to go to its day. The widget uses loaded events from visible calendars and skips all-day, cancelled and declined events.

## How to agree on a time

1. Open **Find free time → My team**. Choose a saved group or add addresses in the search field. The panel shows calendar availability in 30-minute steps and refreshes every two minutes while open. Select the people you need and click **Shared 30 min**.
2. If no suitable time exists yet, choose **Watch for a slot**. Pick a week and duration in the search, and refine hours in the watch panel. From My team a watch runs for seven days. Every five minutes the widget checks all your calendars and everyone selected, including optional attendees. Periods with unknown availability are excluded.
3. When an option appears, click **Create meeting** to recheck and open the draft, or **Skip** to look for the next option. Native notifications require the **Work** profile and change notifications. The result is also shown in the watch panel.
4. Up to three watches can run at once. Closing the search window leaves them in the tray. Quitting, changing the calendar configuration or enabling Privacy mode stops a watch. The search window is limited to 14 days.
5. To share time in a chat, click **Share availability**. Choose 1, 2, 5 or 7 days, a minimum interval and a time zone. Review the text and copy it. The tray shortcut shares today and tomorrow from 30 minutes. Only dates, times and the time zone are copied.

## How to check a meeting

- In your own meeting details, expand **Favorites, replies, category and checklist**. Enable the last-hour check, mark key attendees and click **Save locally**. During the final hour the widget checks replies of required attendees and warns about declines, tentative replies and missing confirmations. Reminder settings and the notification profile apply.
- Open **Resolve conflict** or **Find another time**. The search suggests up to three options within seven days based on your calendars and known addresses of required attendees. An organizer can open the meeting editor with the new time or shorten the meeting by 15 minutes when that fixes the conflict. For someone else's invitation, send the options in the comment of a **Tentative** reply. That reply changes your status after confirmation.
- In the editor click **Add video conference**. Save a permanent HTTPS room link or specify a domain such as `team.ktalk.ru` and a personal Kontur Talk API key. Creating a new room requires a separate confirmation. The room remains in Talk even if you close the draft. Check that it exists before retrying after a connection error.
- In **Settings → New meetings → Invitation checks** you can set internal mail domains as a comma-separated list and disable individual warnings. Click **Save**. By default the widget checks the agenda, location or link, working hours, external addresses and attendee availability. If the login is an email address, its domain is used by default.
- The pre-send check covers the first occurrence of a series. To compare up to 12 occurrences in advance, choose “Find a recurring time” in the new meeting editor. When editing, the original meeting may count as busy. In the warning window you can return to the draft or proceed to the normal confirmation. A slot remains available to other people until it is actually booked.
