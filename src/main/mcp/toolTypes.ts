import { type StartWatch } from './workflowWatch';
import { type MeetingPatch } from './meetingUpdates';
import {
    type AvailabilityRequest,
    type AvailabilityResult,
    type CalendarEvent,
    type CreateMeetingInput,
    type EventDetails,
    type PersonSuggestion,
    type RsvpAction,
} from '../../shared/types';
import { type OrgHierarchy, type PersonProfile } from '../owa/people';

import { type ToolContext } from './toolbox';

export interface McpEventTarget {
    event: CalendarEvent;
    accountId?: string;
    /** Account-local event id used for Exchange calls. */
    localId: string;
}

/** Re-checks that the session that started a call is still the active one; throws when revoked. */
export type ActiveCheck = () => void;

export interface NewToolDeps {
    /** The signed-in user's own address of the selected account when Exchange tells it. */
    startWatch?: StartWatch;
    close?: () => void;
    ownEmail: (accountId?: string) => Promise<string | undefined>;
    now: () => Date;
    /** Resolve an opaque id to a meeting of the allowed calendars. */
    findEvent: (handle: string, ctx: ToolContext) => McpEventTarget | undefined;
    project: (
        event: CalendarEvent,
        id: string,
        ctx: ToolContext,
        withDetails?: boolean,
    ) => Record<string, unknown>;
    details: (target: McpEventTarget) => Promise<EventDetails>;
    resolvePeople: (query: string, accountId?: string) => Promise<PersonSuggestion[]>;
    org: (email: string, accountId?: string) => Promise<OrgHierarchy | undefined>;
    profile: (email: string, accountId?: string) => Promise<PersonProfile | undefined>;
    availability: (
        req: AvailabilityRequest,
        accountId?: string,
    ) => Promise<AvailabilityResult | undefined>;
    createMeeting: (
        input: CreateMeetingInput,
        accountId?: string,
        check?: ActiveCheck,
    ) => Promise<{ created: boolean }>;
    editMeeting?: (
        target: McpEventTarget,
        patch: MeetingPatch,
        check: ActiveCheck,
    ) => Promise<boolean>;
    cancelMeeting: (target: McpEventTarget, check?: ActiveCheck) => Promise<{ removed: boolean }>;
    respond: (
        target: McpEventTarget,
        action: RsvpAction,
        message?: string,
        check?: ActiveCheck,
    ) => Promise<{ responded: boolean }>;
}
