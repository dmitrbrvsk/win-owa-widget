# Experimental Exchange mail

The mail window is off by default. The setting is global. Select the mailbox in the mail window.

[MCP mail access](MCP.en.md#mail) is configured separately. Disabling the mail window or turning on privacy mode does not revoke MCP permissions.

## Try it

1. Open Settings, enable **Enable mail (experimental)** and press **Save** at the bottom.
2. Open **Mail…** from the tray menu, or the envelope button in the widget/calendar.
3. Select an account if several are connected. The inbox uses that account's existing Exchange/EWS connection.
4. Select an email. **Reply** answers its sender. **New email** opens a plain-text composer. Separate new-message addresses with commas.
5. Verify the recipients and subject in the native confirmation, then press **Send**. Exchange saves a copy in Sent Items.

To disable mail, turn off the setting and save. Its window closes and its in-memory draft is discarded. Privacy mode also closes the window and blocks requests. An already started read may finish at the server, but its result is discarded.

## First-version scope

- Inbox in pages of 25, sorted by received time, with previous/next and manual refresh. A changing mailbox can shift offset-based pages; refresh to restart.
- Subject, sender, received time, server read status and attachment indicator. Meeting invitations remain in the calendar; the mail list includes ordinary messages.
- Plain-text reading up to 20,000 characters, with no HTML rendering or external images. Opening a message does not mark it as read.
- Reply to sender, linked to the original message. The main process re-reads the message and derives recipients from ReplyTo or From.
- New plain-text mail: up to 20 recipients, a 200-character subject and a 20,000-character body.

Attachments, reply-all, forwarding, other folders, server drafts, mailbox-wide search, background mail notifications and offline mail are not included. Use OWA for those workflows.

## Data and delivery

This module fetches mail only in its open window, on user action. Message contents and drafts are not written to disk, broadcast in calendar snapshots or passed from this window to MCP. Switching accounts clears the view. Reading is restricted to IDs recently listed for the selected mailbox.

The main process validates fields and recipients, limits requests and requires native send consent. The dialog shows the account, recipients, subject and first 2,000 body characters. Initial limits are 20 send requests and 100 recipients per hour.

If the server response is lost, Exchange may have accepted the email. There is no automatic retry and the composer blocks a second send. Check Sent Items in OWA before trying again.

## Workplace verification

This module follows EWS documentation and has been tested with synthetic responses and fictional data. Actual Exchange connectivity and workplace policies have not been tested here. A working calendar alone does not prove that mail operations are allowed.

Start with a test mailbox: list messages, read a plain-text email and reply to yourself. Check that delivery happens once, the reply is threaded and a copy appears in Sent Items. Disable mail and verify that the calendar keeps working while mail entry points disappear.

For local development with the project's pinned Node.js: `yarn install --immutable`, then `yarn dev:demo`. Enable mail in the demo's Settings first. Its messages are fictional and sending does not deliver email.
