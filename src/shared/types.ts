export {
    type MeetingPlatform,
    type ResponseType,
    type RsvpAction,
    type ReplyOptions,
    type CalendarEvent,
    type ReplyProposal,
    type MeetingReplyInput,
    type AttendeeKind,
    type EventAttendee,
    type EventDetails,
    type ReminderPayload,
    type StatsRequest,
    type CalendarSelection,
} from './calendar-types';
export {
    type SyncPhase,
    type CertInfo,
    type SyncState,
    type ThemePref,
    type LanguagePref,
    type PopupSize,
    type AccountSettings,
    type ReminderStyle,
    type AppSettings,
    type SettingsUpdate,
    type SaveResult,
    type DiagnosticStage,
    type DiagnosticStatus,
    type ConnectionDiagnostics,
    type SupportReport,
    type UpdateCheckResult,
    type ConnectionTestResult,
} from './settings-types';
export {
    type ParticipantGroup,
    type ParticipantGroupInput,
    type ParticipantGroupState,
    type PersonSuggestion,
    type RecurrenceKind,
    type RecurrenceEnd,
    type Recurrence,
    type CreateMeetingInput,
    type EditMeetingInput,
    type MeetingBefore,
    type CreateMeetingPrefill,
} from './meeting-types';
export {
    type AvailabilityStatus,
    type AvailabilityEvent,
    type PersonAvailability,
    type AvailabilityRequest,
    type AvailabilityResult,
} from './availability-types';
export { type OwaApi, IPC } from './ipc-types';

export { type Snapshot } from './snapshot-types';

export const RENDERER_READY_MESSAGE = 'OWA_WIDGET_RENDERER_READY';

export { type CreateMeetingResult } from './calendar-planning';
