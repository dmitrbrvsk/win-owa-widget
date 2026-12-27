# Experimental Exchange mail

The mail window is off by default. The setting is global. Select the mailbox in the mail window.

[MCP mail access](MCP.en.md#mail) is configured separately. Disabling the mail window or turning on privacy mode does not revoke MCP permissions.

## Try it

1. Open Settings, enable **Enable mail (experimental)** and press **Save** at the bottom.
2. Open **Mail…** from the tray menu, or use the **Mail** inbox icon in the widget or calendar. The envelope in the calendar opens the separate [outbox](GUIDE.en.md#outbox).
3. Choose an account and folder. Enter a search term and press Enter or the search button. Select **All folders** for mailbox-wide search. Clear the query to return to the list.
4. Open a conversation. Select an attachment name to preview it or **Save** to choose a destination. **Reply** applies to the individual message. **New email** opens a plain-text composer. Separate addresses with commas.
5. Verify the recipients and subject in the native confirmation, then press **Send**. Exchange saves a copy in Sent Items.

To disable mail, turn off the setting and save. Its window closes and its in-memory draft is discarded. Privacy mode also closes the window and blocks requests. An already started read may finish at the server, but its result is discarded.

## First-version scope

- Exchange folders with unread counts. Lists and search results load in pages of 25 conversations. Queries allow up to 200 characters. Refresh if the mailbox changes while browsing.
- Up to 20 recent messages per thread. If Exchange returns only a snippet or omits attachment details, select **Load message and attachments**. Use OWA for partial conversations and attached messages.
- Preview text files (first 256 KiB) and PNG, JPEG, GIF or WebP images. Other files can be saved. **Save all** saves the files of one message to a selected folder. The limit is 25 MiB per file.
- The previous list remains available as **Inbox · individual messages (EWS)** in the folder menu. Choose a regular folder for search and attachments.
- Plain-text reading up to 20,000 characters, with no HTML rendering or external images. Opening a message does not mark it as read.
- Use the controls below the sender to mark an individual message read or unread, flag it or remove its flag. **Move to…** opens the destination folder list. Confirm the action in the native dialog or cancel to leave the message unchanged.
- The list and unread counts refresh after changes. If Exchange does not confirm the change, check the message before retrying. The app does not retry automatically.
- Reply to sender, linked to the original message. The main process re-reads the message and derives recipients from ReplyTo or From.
- New plain-text mail: up to 20 recipients, a 200-character subject and a 20,000-character body.

Reply-all, forwarding, editing server drafts, background mail notifications and offline mail are not included. Use OWA for those workflows.

## Data and delivery

This module fetches mail only in its open window, on user action. Message contents and drafts are not written to disk, broadcast in calendar snapshots or passed from this window to MCP. Switching accounts clears the view. Reading is restricted to IDs recently listed for the selected mailbox.

The main process validates fields and recipients, limits requests and requires native send consent. The dialog shows the account, recipients, subject and the entire message. Long messages span several pages, with Send available only on the last page. Initial limits are 20 send requests and 100 recipients per hour.

If the server response is lost, Exchange may have accepted the email. There is no automatic retry and the composer blocks a second send. Check Sent Items in OWA before trying again.

## Workplace verification

This module uses OWA and EWS and has been tested with synthetic responses and fictional data. Actual Exchange connectivity and workplace policies have not been tested here. A working calendar alone does not prove that mail operations are allowed.

Start with a test mailbox: select a folder, search for a thread, preview and save an attachment, toggle read status and the flag, move a message to a test folder and back, read a message and reply to yourself. Check that delivery happens once, the reply is threaded and a copy appears in Sent Items. Disable mail and verify that the calendar keeps working while mail entry points disappear.

For local development with the project's pinned Node.js: `yarn install --immutable`, then `yarn dev:demo`. Enable mail in the demo's Settings first. Its messages are fictional and sending does not deliver email.
