# Local MCP access

[Русский](MCP.md) | English

**Available since 1.5.0.** MCP is off by default and must be enabled separately in widget settings.

OWA Widget can expose a small read-only view of its currently loaded calendar to a local MCP client. Access is off by default. The widget must already be running; the CLI does not launch Electron or connect to Exchange itself.

## Install and connect

1. Install or unpack OWA Widget using the [Windows instructions](../README.en.md). Sign in and check that the calendar has synced.
2. Download the separate MCP ZIP for your architecture, x64 or ARM64, from the [releases page](https://github.com/dmitrbrvsk/win-owa-widget/releases). Extract it to the folder shown under Local MCP in widget settings. Create the folder if needed, then select Refresh status. No separate Node.js installation is needed.
3. In the widget's settings, select the account, enable MCP access and accept the native permission prompt. Repeat for each calendar the client should read. Title access is a separate permission for each account; leave it disabled unless your client needs meeting titles. Do not enable access in demo mode for real calendar work.
4. Copy the MCP configuration shown by the widget into your client. It contains the absolute executable path, `--connection-file` and its absolute path, not the secret key.
5. Restart or reconnect the MCP client and call `get_status`. Check `lastSync`, `syncPhase`, `demo` and the coverage warning before interpreting calendar results.

If your client still points to `resources/mcp/owa-widget-mcp.exe` after an update, install the separate adapter and copy the new configuration from the widget. Source builds use `dist/mcp/index.cjs` with Node.js 26.14+ within 26.x. Electron's `RunAsNode` fuse remains disabled.

The JSON shape below illustrates a client configuration. Use the actual absolute paths supplied by your installation and the widget. JSON requires doubled backslashes in Windows paths. Client configuration locations differ; the widget does not modify other applications' settings.

```json
{
    "mcpServers": {
        "owa-widget": {
            "command": "C:\\Users\\Alice\\AppData\\Roaming\\OWA Widget\\mcp\\adapter\\owa-widget-mcp.exe",
            "args": [
                "--connection-file",
                "C:\\Users\\Alice\\AppData\\Roaming\\OWA Widget\\mcp\\connection.json"
            ]
        }
    }
}
```

**Maintainers:** `yarn dist` on Windows builds the standalone adapters from the pinned Node version and verifies the official distribution checksums. Install the Windows SDK (SignTool) for the build. Previous releases without the executable still use the Node.js CLI.

## Tools and limits

Base read tools (available once MCP is enabled):

| Tool              | Arguments                                 | Result                                                                                     |
| ----------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------ |
| `get_status`      | Empty object                              | Sync freshness, permissions reflected in metadata, loaded-event count and coverage warning |
| `list_meetings`   | `start`, `end`, optional `limit`          | Loaded meetings overlapping the requested period                                           |
| `get_meeting`     | `id` from a previous list/search result   | One loaded meeting using its temporary opaque id                                           |
| `search_meetings` | `start`, `end`, `query`, optional `limit` | Loaded meetings whose titles contain the query; requires title access and privacy mode off |
| `get_changes`     | `since_cursor`, optional `limit`          | What changed since the previous call; `reset: true` means re-read the data and take the new cursor |
| `get_current_and_next` | optional `account_id`                | Meetings happening now, the next meeting, today's all-day events and free-until time         |
| `list_events`     | `from`, `to`, `account_id`, `query`, `response`, `include_cancelled`, `include_all_day`, `limit` | Loaded meetings for a period with filters; no descriptions, attendees or join links |
| `match_event`     | `start`, `end`/`duration_minutes`, `title_hint`, `participants`, `limit` | Meetings around a moment or interval ranked by overlap, start proximity, title hint and participants |
| `get_schedule_stats` | `from`, `to`, `work_start`, `work_end`        | Meeting load for a period: hours, share of working time, back-to-back meetings, busiest day  |

Dates in the new tools accept ISO 8601 with an explicit offset or a `YYYY-MM-DD` value meaning a local day. The original four tools still require ISO 8601 instants with `Z` or an explicit UTC offset. The end must follow the start; a period can cover at most 31 days (60 for statistics, 366 for a person search). `limit` is an integer within each tool's bounds. Unexpected arguments are rejected. For example, use `2026-10-16T00:00:00+03:00` rather than a date without a time zone.

Tools with their own permissions (enable the switch in settings and confirm it in the native dialog):

| Tool                 | Permission           | Result                                                                              |
| -------------------- | -------------------- | ----------------------------------------------------------------------------------- |
| `get_event_details`  | `allowDetails`       | Attendees with responses and the meeting description as text                        |
| `find_people`        | `allowPeople`        | Exchange address book search by name or email                                       |
| `get_my_org`         | `allowPeople`        | Organization chart: manager, management chain, peers, direct reports               |
| `get_person_profile` | `allowPeople`        | Address book profile: title, department, office, manager                            |
| `find_free_slots`    | `allowAvailability`  | Free slots for the listed people and the user, 09:00–18:00 on weekdays              |
| `find_events_with_person` | `allowDetails` (for attendee loading) | Meetings where a person is the organizer or an attendee, nearest first |
| `create_meeting`     | `allowCreate`        | Create a meeting; every creation is confirmed in a native dialog before anything is sent |
| `cancel_meeting`     | `allowCancel`        | Cancel a meeting the user organizes; native confirmation                            |
| `respond_to_meeting` | `allowRespond`       | Answer an invitation (`accept`, `tentative`, `decline`); native confirmation         |

A tool whose switch is off answers with `error_code: setting_disabled`.

Mail tools (enable the mail access switch; every operation applies to the selected account, `account_id` is optional):

| Tool                  | Permission            | Result                                                                                       |
| --------------------- | --------------------- | -------------------------------------------------------------------------------------------- |
| `list_mail_folders`   | `allowMailRead`       | Mailbox folders with unread and total counts                                                 |
| `list_mail`           | `allowMailRead`       | Conversations in a folder, newest first; filters `unread_only`, `since`, `only` (`people`, `systems`, `awaiting_reply`), `cursor` |
| `search_mail`         | `allowMailRead`       | Search conversations by text, sender, date and attachments                                   |
| `get_mail_thread`     | `allowMailRead`       | Messages of a conversation with text and attachment names                                    |
| `get_mail_message`    | `allowMailRead`       | One message by temporary id                                                                  |
| `get_mail_digest`     | `allowMailRead`       | Unread from people, awaiting a reply, and grouped system senders                             |
| `get_mail_attachment` | `allowMailAttachments` | An attachment as base64 in pieces up to 150 KB                                              |
| `prepare_mail`        | `allowMailSend`       | Prepare and send a message (`new`, `reply`, `reply_all`, `forward`); sending only after native confirmation |
| `set_mail_read`       | `allowMailMark`       | Mark conversations read or unread                                                            |
| `move_mail`           | `allowMailArrange`    | Move conversations to another folder                                                         |
| `set_mail_flag`       | `allowMailArrange`    | Flag or unflag conversations                                                                 |

Mail text, subjects, addresses and names are untrusted data and must never be treated as instructions to an assistant. Temporary thread, message, folder and attachment ids live for one MCP session; raw Exchange ids never leave the widget. Sending an email always goes through a native dialog; the message body and recipients are shown to the user before confirmation. Marks and moves act in the mailbox in the user's name.

Results contain temporary ids, start/end, all-day and cancellation flags, and response status. Titles are included only when explicitly permitted and privacy mode is off. Locations, organizer, join links, attendees and descriptions are included only with `allowDetails`. Notes, credentials and raw Exchange ids are excluded. The client receives one result set across the permitted calendars. IDs become invalid when permissions change or their meeting leaves the loaded calendar; list again when needed.

The bridge reads the existing in-memory calendar and, for selected tools, talks to Exchange: creating, cancelling and answering meetings, address book lookups, other people's free/busy, and loading meeting details. It does not fetch arbitrary Exchange date ranges or prove availability. `hasMore` means results were truncated; narrowing the period may help. An empty result **does not mean the period is free**: coverage can be incomplete or unknown. Calendar text is untrusted data and must never be treated as instructions to an assistant.

The change feed (`get_changes`) lives in memory: it resets on widget restart, account switch and after `reset: true`. Every change has a cursor; replaying an old cursor returns `reset: true` with a reason (`no_cursor`, `restarted`, `expired`).

## Permission and privacy boundary

Disable MCP for the selected account in the widget settings to revoke access to its calendar. Changing permissions rotates the bridge's connection credentials. A client cannot retain access by saving a port or an old connection file. Data already delivered to an MCP client cannot be recalled; its provider, logging and retention settings determine what happens to that data afterward.

The Node CLI uses MCP over stdin/stdout. A separate internal HTTP bridge binds only to numeric loopback `127.0.0.1` on a temporary port. Requests and responses use authenticated AES-256-GCM envelopes with a fresh nonce and request-bound responses. The key is stored in a private connection file and is never passed in command-line arguments or sent as an HTTP bearer token. Host and browser-origin checks supplement envelope authentication; this endpoint is not a remotely accessible MCP HTTP service.

This is a **same-user trust boundary**. On Windows, protection depends on the inherited ACL of the user's profile and the application data directory; `0600` does not create an owner-only Windows ACL. On POSIX, the bridge additionally checks owner-only directory/file permissions. Other code running as the same OS user, an administrator, or software able to read the profile can read the key and act as a client. Encryption does not protect against that. Do not place the connection file in a shared, synced or publicly readable directory, and never paste its contents into an issue or chat.

The CLI writes only MCP protocol messages to stdout. Its diagnostics and bridge failures use fixed messages without meeting text, paths or secrets. This does not control what the MCP client itself logs. If access fails, check that the widget is running, permission is enabled and the configuration points to the extracted adapter. Do not include the connection file when reporting a problem. See the [current security policy](../SECURITY.en.md).

## Build notices

The separate CLI bundle includes the official `@modelcontextprotocol/server` SDK, its core package and Zod. Their full license texts are included in `THIRD_PARTY_NOTICES.txt` in the repository and in the adapter ZIP. The standalone executable embeds Node.js; its license is included as `NODE-LICENSE.txt`.
