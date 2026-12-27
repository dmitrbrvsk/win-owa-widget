import { type AccountRecoveryApi } from './account-owner';
import { ACCOUNT_IPC, type AccountsApi } from './accounts';
import { type AvailabilityRequest, type AvailabilityResult } from './availability-types';
import { type CalendarPlanningApi, type CreateMeetingResult } from './calendar-planning';
import {
    type CalendarEvent,
    type CalendarSelection,
    type EventAttendee,
    type EventDetails,
    type FileAction,
    type FileResult,
    type MeetingReplyInput,
    type ReminderPayload,
    type ReplyOptions,
    type ReplyProposal,
    type RsvpAction,
    type StatsRequest,
} from './calendar-types';
import { type DirectoryCard } from './colleague-card';
import { type FindTimeRequest } from './find-time';
import { type FrequentApi } from './frequent';
import { type HotkeyApi } from './hotkeys';
import { MAIL_IPC, type MailApi } from './mail';
import { type McpApi } from './mcp';
import { type ExtrasApi } from './meeting-extras';
import { type TemplateApi } from './meeting-templates';
import {
    type CreateMeetingInput,
    type CreateMeetingPrefill,
    type EditMeetingInput,
    type ParticipantGroup,
    type ParticipantGroupInput,
    type PersonSuggestion,
} from './meeting-types';
import { type OutboxApi } from './outbox';
import {
    type ConnectionDiagnostics,
    type ConnectionTestResult,
    type SaveResult,
    type SettingsUpdate,
    type SupportReport,
    type UpdateCheckResult,
} from './settings-types';
import { type ScheduleApi } from './slot-watch';
import { type Snapshot, type SnapshotMessage } from './snapshot-types';
import { type StatsExportApi } from './stats-csv';
import { type TeamStats } from './team-stats';
import { type UpdateNoticeApi } from './update-notice';
import { type VacationReply } from './vacation';
import { type WelcomeApi } from './welcome';

export interface OwaApi
    extends
        OutboxApi,
        ScheduleApi,
        CalendarPlanningApi,
        ExtrasApi,
        MailApi,
        McpApi,
        AccountRecoveryApi,
        HotkeyApi,
        FrequentApi,
        TemplateApi,
        UpdateNoticeApi,
        WelcomeApi,
        StatsExportApi,
        AccountsApi {
    colleagueProfile(owner: string, email: string): Promise<DirectoryCard>;
    colleagueNote(
        owner: string,
        email: string,
        change?: { base: string; note: string },
    ): Promise<string>;
    scheduleVacationReply(source: string, input: VacationReply): Promise<boolean>;
    setPrivacyMode(enabled: boolean): Promise<void>;
    saveParticipantGroup(account: string, input: ParticipantGroupInput): Promise<ParticipantGroup>;
    deleteParticipantGroup(account: string, id: string): Promise<void>;
    onConnectionProgress(cb: (progress: ConnectionDiagnostics) => void): () => void;
    getSupportReport(): Promise<SupportReport>;
    checkForUpdates(): Promise<UpdateCheckResult>;
    openUpdatePage(version?: string): Promise<void>;

    getSnapshot(): Promise<Snapshot>;
    onSnapshot(cb: (s: Snapshot | SnapshotMessage) => void): () => void;
    syncNow(): Promise<void>;
    meetingFiles(eventId: string, action: FileAction, fileId?: string): Promise<FileResult>;
    getDetails(eventId: string): Promise<EventDetails>;
    getAttendeesForSearch(eventId: string): Promise<EventAttendee[]>;
    respond(eventId: string, action: RsvpAction, options?: ReplyOptions): Promise<void>;
    /**
     * Answers an invitation with a comment and/or another time. The organizer is mailed, so the main
     * process asks the person in a native dialog first, from the validated text.
     */
    replyToMeeting(input: MeetingReplyInput): Promise<CreateMeetingResult>;
    openUrl(url: string): Promise<void>;
    copyText(text: string): Promise<void>;
    /**
     * Right-click on a meeting: the main process pops up a native "Copy…" menu for it. Only the id
     * travels; the main process finds the meeting itself and writes the clipboard itself.
     */
    meetingMenu(eventId: string): Promise<void>;
    saveSettings(update: SettingsUpdate, source?: string): Promise<SaveResult>;
    testConnection(update: SettingsUpdate, source?: string): Promise<ConnectionTestResult>;
    trustCertificate(fingerprint: string, accountId?: string): Promise<void>;
    forgetCertificate(accountId?: string): Promise<void>;
    /** Forgets the cached meetings and the server session, then loads everything again. Password and settings stay. */
    clearCache(): Promise<void>;
    /** The person's own note on a meeting ('' when there is none). It never leaves this computer. */
    getNote(eventId: string): Promise<string>;
    /** Saves the note (an empty text removes it). */
    setNote(eventId: string, text: string): Promise<void>;
    /** Deletes every note after a native confirmation; resolves to how many were deleted. */
    clearNotes(): Promise<number>;
    openLog(): Promise<void>;
    openSettings(): Promise<void>;
    /** Opens the free time search window. */
    openAvailability(): Promise<void>;
    openCalendar(selection?: CalendarSelection): Promise<void>;
    getCalendarSelection(): Promise<CalendarSelection | null>;
    /** What a letter asked the free time search for, on the account it was asked on. */
    getFindTime(): Promise<FindTimeRequest | null>;
    onFindTime(cb: (request: FindTimeRequest) => void): () => void;
    onCalendarSelection(cb: (selection: CalendarSelection) => void): () => void;
    /** Free/busy of the given people for one window (at most 14 days), plus the user's own mailbox when the server tells. */
    getAvailability(request: AvailabilityRequest, source?: string): Promise<AvailabilityResult>;
    /** Opens the meeting statistics window. */
    openChanges(): Promise<void>;
    dismissChanges(tokens: number[]): Promise<void>;
    openStats(): Promise<void>;
    /** The person's own meetings for one period (at most 60 days), in one calendar view request. */
    getTeamStats(request: StatsRequest, source?: string): Promise<TeamStats>;
    getStatsEvents(request: StatsRequest, source?: string): Promise<CalendarEvent[]>;
    closeWindow(): Promise<void>;
    quit(): Promise<void>;
    onReminder(cb: (p: ReminderPayload) => void): () => void;
    getReminder(): Promise<ReminderPayload | null>;
    snoozeReminder(minutes: number): Promise<void>;
    onPaletteRequested(cb: () => void): () => void;
    onPopupShown(cb: () => void): () => void;
    /** The main process asks the popup to show a meeting (a notification was clicked). */
    onOpenEvent(cb: (eventId: string) => void): () => void;
    resizePopup(height: number): void;
    /** Directory lookup for the recipients field (at least 2 characters; at most 8 results). Goes only to the configured server. */
    resolvePeople(query: string, source?: string): Promise<PersonSuggestion[]>;
    /** Creates the meeting and sends invitations, after the person confirms in a native dialog the page cannot click. */
    createMeeting(input: CreateMeetingInput, source?: string): Promise<CreateMeetingResult>;
    /** Opens (or focuses) the "Create meeting" window. With a prefill, an already open form is refilled. */
    openCreateMeeting(prefill?: CreateMeetingPrefill): Promise<void>;
    /** The prefill the "Create meeting" window was opened with. */
    getCreatePrefill(): Promise<CreateMeetingPrefill | null>;
    /** The window is already open and is asked to start over with a new prefill. */
    onCreatePrefill(cb: (p: CreateMeetingPrefill) => void): () => void;
    /** Opens the "Create meeting" window filled with an existing meeting, to change it. */
    openEditMeeting(eventId: string, slot?: ReplyProposal): Promise<void>;
    /** Saves a change to a meeting that exists; the main process asks the person first. */
    editMeeting(input: EditMeetingInput, expectedChangeKey?: string): Promise<CreateMeetingResult>;
    /** Calls a meeting off and tells everyone invited; the main process asks the person first. */
    deleteCancelled(
        eventId: string,
        all: boolean,
    ): Promise<{ removed: number; failed: number } | null>;
    cancelMeeting(eventId: string): Promise<CreateMeetingResult>;
}

export const IPC = {
    ...MAIL_IPC,
    conference: 'owa:conference',
    alternativeTimes: 'owa:alternativeTimes',
    watchSlots: 'owa:watchSlots',
    reserveFocusPlan: 'owa:reserveFocusPlan',
    rescheduleMeeting: 'owa:rescheduleMeeting',
    getPreparation: 'owa:getPreparation',
    openColleagueRoom: 'owa:openColleagueRoom',
    openPreparationLink: 'owa:openPreparationLink',
    getMeetingExtras: 'owa:getMeetingExtras',
    saveMeetingExtras: 'owa:saveMeetingExtras',
    saveExtraPreferences: 'owa:saveExtraPreferences',
    getExtraHistory: 'owa:getExtraHistory',
    hideMini: 'owa:hideMini',
    getMcpState: 'owa:getMcpState',
    setMcpAccess: 'owa:setMcpAccess',
    colleagueProfile: 'owa:colleagueProfile',
    colleagueNote: 'owa:colleagueNote',
    scheduleVacationReply: 'owa:scheduleVacationReply',
    setPrivacyMode: 'owa:setPrivacyMode',
    saveParticipantGroup: 'owa:saveParticipantGroup',
    deleteParticipantGroup: 'owa:deleteParticipantGroup',
    connectionProgress: 'owa:connectionProgress',
    getSupportReport: 'owa:getSupportReport',
    checkForUpdates: 'owa:checkForUpdates',
    openUpdatePage: 'owa:openUpdatePage',
    setUpdateNotifications: 'owa:setUpdateNotifications',
    deferUpdate: 'owa:deferUpdate',
    downloadUpdate: 'owa:downloadUpdate',
    installUpdate: 'owa:installUpdate',

    ...ACCOUNT_IPC,
    recoverAccountData: 'owa:recoverAccountData',
    getSnapshot: 'owa:getSnapshot',
    snapshot: 'owa:snapshot',
    syncNow: 'owa:syncNow',
    meetingFiles: 'owa:meetingFiles',
    getDetails: 'owa:getDetails',
    getAttendeesForSearch: 'owa:getAttendeesForSearch',
    respond: 'owa:respond',
    replyToMeeting: 'owa:replyToMeeting',
    openUrl: 'owa:openUrl',
    copyText: 'owa:copyText',
    meetingMenu: 'owa:meetingMenu',
    saveSettings: 'owa:saveSettings',
    testConnection: 'owa:testConnection',
    trustCertificate: 'owa:trustCertificate',
    forgetCertificate: 'owa:forgetCertificate',
    clearCache: 'owa:clearCache',
    getNote: 'owa:getNote',
    setNote: 'owa:setNote',
    clearNotes: 'owa:clearNotes',
    openLog: 'owa:openLog',
    openSettings: 'owa:openSettings',
    openAvailability: 'owa:openAvailability',
    openCalendar: 'owa:openCalendar',
    getFindTime: 'owa:getFindTime',
    findTime: 'owa:findTime',
    getCalendarSelection: 'owa:getCalendarSelection',
    calendarSelection: 'owa:calendarSelection',
    getAvailability: 'owa:getAvailability',
    openChanges: 'owa:openChanges',
    dismissChanges: 'owa:dismissChanges',
    openStats: 'owa:openStats',
    getTeamStats: 'owa:getTeamStats',
    queueLetter: 'owa:queueLetter',
    cancelLetter: 'owa:cancelLetter',
    listLetters: 'owa:listLetters',
    warnOrganizer: 'owa:warnOrganizer',
    getStatsEvents: 'owa:getStatsEvents',
    exportMeetingStats: 'owa:exportMeetingStats',
    closeWindow: 'owa:closeWindow',
    quit: 'owa:quit',
    reminder: 'owa:reminder',
    getReminder: 'owa:getReminder',
    snoozeReminder: 'owa:snoozeReminder',
    popupShown: 'owa:popupShown',
    paletteRequested: 'owa:paletteRequested',
    getMeetingTemplates: 'owa:getMeetingTemplates',
    saveMeetingTemplate: 'owa:saveMeetingTemplate',
    deleteMeetingTemplate: 'owa:deleteMeetingTemplate',
    openEvent: 'owa:openEvent',
    resizePopup: 'owa:resizePopup',
    openCreateMeeting: 'owa:openCreateMeeting',
    createMeeting: 'owa:createMeeting',
    resolvePeople: 'owa:resolvePeople',
    getCreatePrefill: 'owa:getCreatePrefill',
    createPrefill: 'owa:createPrefill',
    openWelcome: 'owa:openWelcome',
    openPrivacyPolicy: 'owa:openPrivacyPolicy',
    openEditMeeting: 'owa:openEditMeeting',
    editMeeting: 'owa:editMeeting',
    deleteCancelled: 'owa:deleteCancelled',
    cancelMeeting: 'owa:cancelMeeting',
    finishWelcome: 'owa:finishWelcome',
    pauseHotkeys: 'owa:pauseHotkeys',
    getFrequent: 'owa:getFrequent',
    forgetFrequent: 'owa:forgetFrequent',
} as const;
