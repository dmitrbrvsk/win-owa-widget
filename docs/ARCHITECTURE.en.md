# OWA Widget architecture

[Русский](ARCHITECTURE.md) · English · [Local setup](../CONTRIBUTING.en.md) · [Security model](SECURITY-MODEL.en.md)

The widget runs in the Windows system tray. React windows display calendar state and request actions. The Electron main process owns Exchange sessions, local files, notifications and native dialogs. The optional MCP adapter runs separately and connects to an already running widget.

## Where to start

```mermaid
flowchart TD
    UI["React windows"] -->|"window.owa"| P["Preload"]
    P -->|"IPC"| M["Electron main process"]
    C["MCP client"] -->|"stdio"| A["MCP adapter"]
    A -->|"HTTP on 127.0.0.1"| M
    M -->|"HTTPS"| E["Exchange OWA and EWS"]
    M --> S["User profile"]
    M --> W["Windows tray and dialogs"]
```

Arrows show who initiates each call. The main process also broadcasts changes to open windows. See the [security model](SECURITY-MODEL.en.md) for update checks and conferencing requests.

| Task | Entry point | What to check |
|---|---|---|
| Change a window | [main.tsx](../src/renderer/main.tsx), [api.ts](../src/renderer/api.ts) | The Electron UI gets its API from preload. The browser demo uses a [mock API](../src/renderer/browser-demo-api.ts). |
| Add a window method | [ipc-types.ts](../src/shared/ipc-types.ts), [preload](../src/preload/index.ts), [register-ipc.ts](../src/main/register-ipc.ts) | Keep the type, channel name, method and handler in sync. Validate inputs in the main process. |
| Change calendar calculations | [shared](../src/shared), for example [invitation-impact.ts](../src/shared/invitation-impact.ts) | Pass time and events explicitly. Test overlaps, day boundaries and time zones. |
| Identify a meeting owner | [calendar-context.ts](../src/main/calendar-context.ts), [calendar-accounts.ts](../src/main/calendar-accounts.ts) | Resolve the account and original event ID before calling the server. |
| Change Exchange requests | [CalendarService](../src/main/calendar-service.ts), [OwaClient](../src/main/owa/client.ts), [OwaTransport](../src/main/owa/owa-transport.ts) | Keep account selection, service operations and network payloads separate. |
| Change a reminder | [reminders.ts](../src/main/reminders.ts), [app-reminders.ts](../src/main/app-reminders.ts), [toasts.ts](../src/main/toasts.ts) | Check whether the occurrence is still current after a move or cancellation before showing it. |

## From startup to a refreshed window

1. Once Electron is ready, [index.ts](../src/main/index.ts) checks for another instance, sets up the renderer protocol and configures the session. It then initializes the calendar context, registers IPC and creates the tray.
2. [connectCalendar](../src/main/lifecycle.ts) subscribes to events before synchronization starts. Closing the last window leaves the widget in the tray.
3. [calendar-sync.ts](../src/main/calendar-sync.ts) returns the existing operation if a sync is in progress. A wrong password suspends retries until the user confirms an account update. Demo mode uses [sample events](../src/main/demo.ts).
4. On `changed`, [broadcast.ts](../src/main/broadcast.ts) prepares an update, calls [snapshotFor](../src/main/app-snapshot.ts) for each window and updates the tray menu. A separate `changes` event triggers meeting change notifications.
5. [startup-hooks.ts](../src/renderer/startup-hooks.ts) loads the initial state through `getSnapshot` and subscribes via `onSnapshot`. If the tray is correct but one window lacks data, check the recipient, privacy settings and per-window snapshot before modifying the network code.

## An Exchange write from end to end

Scheduling an automatic reply has a dedicated handler. It illustrates how to check the context again after an asynchronous confirmation.

```mermaid
sequenceDiagram
    participant UI as Vacation planner
    participant IPC as Main process
    participant Win as Native dialog
    participant EWS as Exchange
    UI->>IPC: scheduleVacationReply
    IPC->>IPC: Check window, account, privacy and dates
    IPC->>Win: Show mailbox, dates and text
    alt Cancel
        Win-->>IPC: Cancelled
        IPC-->>UI: false
    else Confirm outside demo mode
        Win-->>IPC: Confirmed
        IPC->>IPC: Recheck context
        IPC->>EWS: GetUserOofSettings
        alt Automatic replies disabled
            IPC->>EWS: SetUserOofSettings
            EWS-->>IPC: Success
            IPC-->>UI: true
        else Already active or scheduled
            IPC-->>UI: Check settings in OWA
        end
    end
```

- [vacation-notify.tsx](../src/renderer/vacation-notify.tsx) passes the dates and text through preload. The [handle wrapper](../src/main/ipc-handlers.ts) checks the sender. [vacation-ipc.ts](../src/main/vacation-ipc.ts) also checks the specific window, primary account, privacy setting and request limit.
- [vacation.ts](../src/shared/vacation.ts) converts the inclusive end date to the start of the next day. [vacation-reply.ts](../src/main/owa/vacation-reply.ts) writes only after an unambiguous `Disabled` response. External replies are turned off. Demo mode skips the write.
- Meeting creation from the UI and MCP shares a [MeetingGate](../src/main/meeting-gate.ts). It validates the input, checks limits, asks for confirmation and only then calls the delivery function. Check which approval path applies before adding an action.

## State and storage

[store.ts](../src/main/store.ts) separates JSON settings from protected data. Passwords and the event cache use Electron `safeStorage` with Windows DPAPI. A saved password is bound to the server. Follow [account-profiles.ts](../src/main/account-profiles.ts) and [account-files.ts](../src/main/account-files.ts) to trace profile boundaries. [Notes](../src/main/note-storage.ts) and [outgoing mail](../src/main/outbox-storage.ts) have separate stores.

For every new field, define who owns it, how long to keep it and what happens on account switch, sign-out, cache reset and entry into privacy mode. Only send the data a window needs. Use the sanitized support report for diagnostics. See [SECURITY.en.md](../SECURITY.en.md) for limitations involving other processes running as the same user.

## Adding an MCP tool

The client launches the [adapter](../src/mcp/index.ts) over stdio. [bridge-client.ts](../src/mcp/bridge-client.ts) contacts the [loopback bridge](../src/main/mcp/bridge.ts) on a temporary port. Connection details come from a private file. The [controller](../src/main/mcp/controller.ts) manages access and the bridge lifetime. A client may forward the data it receives to its provider.

1. Add the tool name and write classification to the [shared contract](../src/shared/mcp.ts). Align arguments with the [adapter server](../src/mcp/server.ts) and the [mail schemas](../src/mcp/mail-tool-schemas.ts) for mail tools.
2. Follow [app-mcp.ts](../src/main/mcp/app-mcp.ts) to the [calendar](../src/main/mcp/calendar-tools-factory.ts) or [mail](../src/main/mcp/mail-tools-factory.ts) handlers. Check permissions, account scope, privacy and input in the widget.
3. For writes, test cancellation and permission revocation while a dialog is open. For reads, verify the response with minimal permissions. See the [bridge](../test/mcpBridge.test.ts), [scope](../test/mcpScopes.test.ts) and [approval](../test/mcpMailApprovals.test.ts) tests.
4. Update the [MCP guide](MCP.en.md) and its [Russian version](MCP.md). Test the adapter and widget from the same release.

## Build and verification

Follow [local setup](../CONTRIBUTING.en.md) for Node.js, Yarn and Electron. Use `yarn dev:demo` without a corporate account. To test the example above, run the following command from the project root in another terminal.

```sh
yarn test test/vacation.test.ts test/vacationIpc.test.ts test/vacationUi.test.ts test/vacationRefreshUi.test.ts
```

Before a PR, run `yarn lint`, `yarn test:coverage`, `yarn build` and `yarn check:licenses`. The build includes type checking. [esbuild](../scripts/build-main.mjs) bundles the main process, preload and adapter. [Vite](../vite.config.ts) builds the UI. [CI checks](../.github/workflows/checks.yml) package the Windows app and verify the adapter separately. [Publication](../.github/workflows/build.yml) runs from master. See [release preparation](releases/README.en.md) and [manual checks](TEST-CASES.en.md) for Windows and Exchange scenarios.
