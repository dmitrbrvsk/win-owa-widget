# Experimental Exchange mail

The mail window is off by default. The setting is global. Select the mailbox in the mail window.

[MCP mail access](MCP.en.md#mail) is configured separately. Disabling the mail window or turning on privacy mode does not revoke MCP permissions.

## Try it

1. Open Settings, enable **Enable mail (experimental)** and press **Save** at the bottom.
2. Open **Mail…** from the tray menu, or use the **Mail** inbox icon in the widget or calendar. The envelope in the calendar opens the separate [outbox](GUIDE.en.md#outbox).
3. Choose an account and folder. Enter a search term and press Enter or the search button. Select **All folders** for mailbox-wide search. Clear the query to return to the list. A folder list can be narrowed to unread messages, messages with attachments or flagged ones; search results are not filtered.
4. Open a conversation. The newest message is expanded; select an earlier one to open it. Select an attachment name to preview it or **Save** to choose a destination. **Reply**, **Reply all** and **Forward** apply to the individual message. **Meeting** opens the free time search with the people of the message: the sender and To as required, Cc as optional, 20 people at most, and the subject without "Re:" and "Fw:" goes into the new meeting. The **Auto-reply** button shows whether automatic replies are on (now or on a schedule) and turns them off after a native confirmation; the text and the period stay in Exchange. They are turned on in the vacation planner. New letters and forwards can have hidden copies: the Add Bcc button opens the field. Letters of high importance are marked with "!" in the list. A signature for new letters, replies and forwards is set in Settings under Mail. **Insert free time** in the editor adds your free slots of 30 minutes or more for the next five working days: times only, no meeting titles. **New email** opens a plain-text composer. From the calendar, **Write to participants** in a meeting card (the organizer and required guests in To, optional ones in Cc, the meeting title as the subject, 20 addresses at most) and **Write** in a colleague card open the same composer. The To and Cc fields suggest people from your meetings and from the Exchange directory of the selected account; you can also type addresses or paste a whole list.
5. Verify the recipients and subject in the native confirmation, then press **Send**. Exchange saves a copy in Sent Items.

To disable mail, turn off the setting and save. Its window closes and its in-memory draft is discarded without asking. Privacy mode also closes the window and blocks requests. An already started read may finish at the server, but its result is discarded.

## First-version scope

- Exchange folders with unread counts. Lists and search results load in pages of 25 conversations. Queries allow up to 200 characters. Refresh if the mailbox changes while browsing.
- Up to 20 recent messages per thread. If Exchange returns only a snippet or omits attachment details, select **Load message and attachments**. Use OWA for partial conversations and attached messages.
- Preview text files (first 256 KiB) and PNG, JPEG, GIF or WebP images. Other files can be saved. **Save all** saves the files of one message to a selected folder. The limit is 25 MiB per file.
- The previous list remains available as **Inbox · individual messages (EWS)** in the folder menu. Choose a regular folder for search and attachments.
- Plain-text reading up to 20,000 characters, with no HTML rendering or external images. Links in the text can be opened: the app first shows the whole address in a native dialog. An address hidden behind words is written next to them in angle brackets.
- A conversation left open for more than a second is marked as read. Turn this off with **Mark as read when opened** in the Mail settings.
- Reply to the sender and **Reply all**, linked to the original message. The main process re-reads the message and derives the reply address from ReplyTo or From. A reply to your own message from Sent Items goes to its recipients. Exchange adds the other recipients of a reply to everyone. If the app cannot verify all of them, Reply all is refused.
- Forward a message to the addresses you enter, with a copy if needed, with or without your own text. Exchange adds the original message and its attachments.
- New plain-text mail: up to 20 recipients across To and Cc, a 200-character subject and a 20,000-character body.
- Unsent drafts are not saved. Closing a draft or a window with typed text asks first.

## New mail

The app checks the Inbox after each calendar sync. Mail has no schedule and no Exchange connection of its own.

- **Notification.** **Notify about new mail** shows a Windows notification with the sender and the subject. When one check brings several messages, it gives their number and senders. The first check after startup notifies about nothing.
- **Tray popup.** **Show mail in the tray window** adds a **Mail** block with the unread count and the five latest unread conversations of all visible accounts.
- Clicking a message in the block, or a notification about one message, opens that conversation in the mail window; a notification about several opens the Inbox of the account. A typed draft is kept: the message opens once you close it.
- An open mail window reads its list again when a check finds changes.

Both settings are on by default and apply while mail is on. Privacy mode stops the check and removes the block and the notifications already shown.

## Acting on messages

- Read marks, flags, **Move to…** and **Delete** apply at once, without a native confirmation. The buttons above a conversation act on its messages in the open folder; the buttons below a sender act on that one message.
- **Delete** moves messages to Deleted Items. The app has no permanent deletion.
- After a move or a deletion, **Undo** appears. It takes back the last move only, once.
- If Exchange does not confirm a change, there is no undo: check the messages before trying again. The app does not retry an unconfirmed change.
- If the list has been open for a long time, the app reads it again and repeats the action.

### Keys

They work in any keyboard layout while the cursor is not in a text field or a list box.

| Key         | Action                         |
| ----------- | ------------------------------ |
| `↓` `↑`     | Next and previous conversation |
| `R`         | Reply to the newest message    |
| `Shift`+`R` | Reply to everyone              |
| `F`         | Forward                        |
| `N`         | New email                      |
| `Delete`    | Delete the conversation        |

Editing server drafts and offline mail are not included. Use OWA for those workflows.

## Data and delivery

This module fetches message text and attachments only in its open window, on user action. The background check reads the unread count of the Inbox and, for the messages listed, the sender, subject and time. These stay in memory and appear in the tray block, notifications and the mail window. Senders and subjects are not written to disk or the log; only the unread count goes into calendar snapshots. Message contents and drafts are not written to disk, broadcast in calendar snapshots or passed from this window to MCP. Switching accounts clears the view. Reading is restricted to IDs recently listed for the selected mailbox.

The main process validates fields and recipients, limits requests and requires native send consent. Sending is the only action of the mail window that needs it. The dialog shows the account, recipients, subject and the entire message. Long messages span several pages, with Send available only on the last page. Initial limits are 20 confirmed letters and 100 recipients per hour; a cancelled send does not count.

If the server response is lost, Exchange may have accepted the email. There is no automatic retry and the composer blocks a second send. Check Sent Items in OWA before trying again.

## Workplace verification

This module uses OWA and EWS and has been tested with synthetic responses and fictional data. Actual Exchange connectivity and workplace policies have not been tested here. A working calendar alone does not prove that mail operations are allowed.

Start with a test mailbox: select a folder, search for a thread, preview and save an attachment, toggle read status and the flag, move a message to a test folder and undo the move, delete a message and restore it, read a message, reply to yourself and forward it to yourself. Check that delivery happens once, the reply is threaded and a copy appears in Sent Items. Disable mail and verify that the calendar keeps working while mail entry points disappear.

For local development with the project's pinned Node.js: `yarn install --immutable`, then `yarn dev:demo`. Enable mail in the demo's Settings first. Its messages are fictional and sending does not deliver email.
