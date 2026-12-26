import { EventEmitter } from 'node:events';

import {
    type AppSettings,
    type AvailabilityRequest,
    type AvailabilityResult,
    type CalendarEvent,
    type CertInfo,
    type ConnectionDiagnostics,
    type ConnectionTestResult,
    type CreateMeetingInput,
    type EditMeetingInput,
    type EventAttendee,
    type EventDetails,
    type MeetingBefore,
    type ParticipantGroupState,
    type PersonSuggestion,
    type ReplyOptions,
    type RsvpAction,
    type SaveResult,
    type SettingsUpdate,
    type StatsRequest,
} from '../shared/types';

import { type MeetingField } from './owa/ews-meeting';
import { type MailClient } from './owa/mail-client';
import { type OrgHierarchy, type PersonProfile } from './owa/people';
import { CalendarDiagnostics } from './calendar-diagnostics';
import { CalendarMeetings } from './calendar-meetings';
import { CalendarPreferences } from './calendar-preferences';
import { CalendarQueries } from './calendar-queries';
import { type CalendarProfileStorage, CalendarRuntime } from './calendar-runtime';
import { CalendarSettings } from './calendar-settings';
import { type CertificateApproval } from './certificate-consent';

export { STALE_MEETING_MESSAGE } from './cancelled-meetings';

export { type CalendarProfileStorage } from './calendar-runtime';

// eslint-disable-next-line unicorn/prefer-event-target -- Electron integrations and existing listeners use named EventEmitter events with multiple payload arguments.
export class CalendarService extends EventEmitter {
    private readonly runtime: CalendarRuntime;
    private readonly meetings: CalendarMeetings;
    private readonly preferences: CalendarPreferences;
    private readonly directory: CalendarQueries;
    private readonly account: CalendarSettings;
    private readonly diagnostics: CalendarDiagnostics;

    constructor(demo: boolean, isOnline = () => true, profile?: CalendarProfileStorage) {
        super();
        this.runtime = new CalendarRuntime(demo, isOnline, profile, (event, ...args) =>
            this.emit(event, ...args),
        );
        this.meetings = new CalendarMeetings(this.runtime);
        this.preferences = new CalendarPreferences(this.runtime);
        this.directory = new CalendarQueries(this.runtime);
        this.account = new CalendarSettings(this.runtime);
        this.diagnostics = new CalendarDiagnostics(this.runtime);
    }
    get settings() {
        return this.runtime.settings;
    }
    set settings(value: CalendarRuntime['settings']) {
        this.runtime.settings = value;
    }
    get events() {
        return this.runtime.events;
    }
    set events(value: CalendarRuntime['events']) {
        this.runtime.events = value;
    }
    get sync() {
        return this.runtime.sync;
    }
    set sync(value: CalendarRuntime['sync']) {
        this.runtime.sync = value;
    }
    get demo() {
        return this.runtime.demo;
    }

    get local() {
        return this.runtime.local;
    }

    get lastDiagnostics() {
        return this.runtime.lastDiagnostics;
    }
    set lastDiagnostics(value: CalendarRuntime['lastDiagnostics']) {
        this.runtime.lastDiagnostics = value;
    }
    get accountRevision() {
        return this.runtime.accountRevision;
    }
    start() {
        return this.runtime.start();
    }
    stop() {
        return this.runtime.stop();
    }
    setSharedSettings(settings: AppSettings) {
        return this.runtime.setSharedSettings(settings);
    }
    syncNow(reason: 'auto' | 'manual' | 'popup' = 'manual'): Promise<void> {
        return this.runtime.syncNow(reason);
    }
    details(id: string): Promise<EventDetails> {
        return this.meetings.details(id);
    }
    attendeesForSearch(id: string): Promise<EventAttendee[]> {
        return this.meetings.attendeesForSearch(id);
    }
    deleteCancelled(events: CalendarEvent[], check: () => void) {
        return this.meetings.deleteCancelled(events, check);
    }
    replyTarget(id: string): CalendarEvent {
        return this.meetings.replyTarget(id);
    }
    respond(
        id: string,
        action: RsvpAction,
        message?: string,
        options?: ReplyOptions,
    ): Promise<void> {
        return this.meetings.respond(id, action, message, options);
    }
    createMeeting(m: CreateMeetingInput): Promise<void> {
        return this.meetings.createMeeting(m);
    }
    get accountRecovery() {
        return this.preferences.accountRecovery;
    }
    recoverAccountData(owner: string, revision: number): void {
        return this.preferences.recoverAccountData(owner, revision);
    }
    participantGroupState(): ParticipantGroupState {
        return this.preferences.participantGroupState();
    }
    saveParticipantGroup(account: unknown, input: unknown) {
        return this.preferences.saveParticipantGroup(account, input);
    }
    deleteParticipantGroup(account: unknown, id: unknown) {
        return this.preferences.deleteParticipantGroup(account, id);
    }
    setPrivacyMode(enabled: unknown) {
        return this.preferences.setPrivacyMode(enabled);
    }
    setLaunchAtLogin(enabled: boolean) {
        return this.preferences.setLaunchAtLogin(enabled);
    }
    hasUnassignedNotes(): boolean {
        return this.preferences.hasUnassignedNotes();
    }
    noteIds(): string[] {
        return this.preferences.noteIds();
    }
    getNote(id: string): string {
        return this.preferences.getNote(id);
    }
    setNote(id: string, text: string): void {
        return this.preferences.setNote(id, text);
    }
    clearNotes(): number {
        return this.preferences.clearNotes();
    }
    markWelcomeDone() {
        return this.preferences.markWelcomeDone();
    }
    meetingBefore(id: string, verifyEdit = false, strictVersion = false): Promise<MeetingBefore> {
        return this.meetings.meetingBefore(id, verifyEdit, strictVersion);
    }
    updateMeeting(
        before: MeetingBefore,
        after: EditMeetingInput,
        fields: readonly MeetingField[],
    ): Promise<void> {
        return this.meetings.updateMeeting(before, after, fields);
    }
    cancelMeeting(before: MeetingBefore): Promise<void> {
        return this.meetings.cancelMeeting(before);
    }
    resolvePeople(query: string): Promise<PersonSuggestion[]> {
        return this.directory.resolvePeople(query);
    }
    availability(req: AvailabilityRequest, check?: () => void): Promise<AvailabilityResult> {
        return this.directory.availability(req, check);
    }
    organizationHierarchy(email: string): Promise<OrgHierarchy | undefined> {
        return this.directory.organizationHierarchy(email);
    }
    personProfile(email: string): Promise<PersonProfile | undefined> {
        return this.directory.personProfile(email);
    }
    /** `check` accompanies only a change the person has confirmed; it runs right before the request. */
    withMail<T>(call: (mail: MailClient) => Promise<T>, check?: () => void): Promise<T> {
        return this.runtime.requestMail((client) => call(client.mail(check)), check !== undefined);
    }
    scheduleVacationReply(
        address: string,
        reply: { start: string; end: string; message: string },
        check: () => void,
    ) {
        return this.runtime.request((client) =>
            client.scheduleVacationReply(address, reply, check),
        );
    }
    ownAddress(): Promise<string | undefined> {
        return this.directory.ownAddress();
    }
    teamHours(req: StatsRequest, check: () => void) {
        return this.directory.teamHours(req, check);
    }
    statsEvents(req: StatsRequest): Promise<CalendarEvent[]> {
        return this.directory.statsEvents(req);
    }
    clearCache() {
        return this.runtime.clearCache();
    }
    serverChangeOf(update: unknown): string | null {
        return this.account.serverChangeOf(update);
    }
    applySettings(
        update: SettingsUpdate,
        confirmRetry?: () => Promise<boolean>,
    ): Promise<SaveResult> {
        return this.account.applySettings(update, confirmRetry);
    }
    testConnection(
        update: SettingsUpdate,
        progress?: (d: ConnectionDiagnostics) => void,
        confirmRetry?: () => Promise<boolean>,
    ): Promise<ConnectionTestResult> {
        return this.diagnostics.testConnection(update, progress, confirmRetry);
    }
    pendingCertificate(): CertInfo | undefined {
        return this.account.pendingCertificate();
    }
    trustCertificate(approval: CertificateApproval) {
        return this.account.trustCertificate(approval);
    }
    forgetCertificate() {
        return this.account.forgetCertificate();
    }
}
