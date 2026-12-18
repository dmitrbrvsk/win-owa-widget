import { oneLine } from './text';
import { parseCreateMeeting } from './validate';

export const MAX_TEMPLATES = 30;
export interface MeetingTemplateInput {
    name: string;
    title: string;
    duration: number;
    requiredAttendees: string[];
    optionalAttendees: string[];
    location: string;
    body: string;
}
export interface MeetingTemplate extends MeetingTemplateInput {
    id: string;
}
export interface TemplateApi {
    getMeetingTemplates(account: string): Promise<MeetingTemplate[]>;
    saveMeetingTemplate(account: string, input: MeetingTemplateInput): Promise<MeetingTemplate[]>;
    deleteMeetingTemplate(account: string, id: string): Promise<MeetingTemplate[]>;
}

export function parseTemplate(raw: unknown): MeetingTemplateInput {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new Error('Invalid meeting template');
    const input = raw as Record<string, unknown>;
    if (typeof input.name !== 'string' || input.name.length > 80 || !input.name.trim())
        throw new Error('Invalid template name (1–80)');
    const name = oneLine(input.name, 80);
    if (!name) throw new Error('Invalid template name');
    if (
        typeof input.duration !== 'number' ||
        !Number.isInteger(input.duration) ||
        input.duration < 1 ||
        input.duration >= 1440
    )
        throw new Error('Invalid template duration');
    // Reuse the calendar's field validation without storing absolute dates or recurrence rules.
    const now = new Date('2026-01-01T00:00:00Z');
    const { title, location, body, requiredAttendees, optionalAttendees } = parseCreateMeeting(
        {
            ...input,
            start: now.toISOString(),
            end: new Date(now.getTime() + input.duration * 60_000).toISOString(),
            recurrence: { kind: 'none' },
        },
        now,
    );
    return {
        name,
        title,
        duration: input.duration,
        location,
        body,
        requiredAttendees,
        optionalAttendees,
    };
}

export function parseTemplateId(id: unknown): string {
    if (
        typeof id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    )
        throw new Error('Invalid template ID');
    return id;
}

export function parseTemplates(raw: unknown): MeetingTemplate[] {
    if (!Array.isArray(raw) || raw.length > MAX_TEMPLATES) throw new Error('Invalid template list');
    const result = raw.map((entry: unknown) => {
        const parsed = parseTemplate(entry);
        return { ...parsed, id: parseTemplateId((entry as { id?: unknown }).id) };
    });
    if (new Set(result.map((t) => t.id)).size !== result.length)
        throw new Error('Duplicate template ID');
    return result;
}

export function saveTemplate(
    templates: MeetingTemplate[],
    raw: unknown,
    newId: () => string,
): MeetingTemplate[] {
    const parsed = parseTemplate(raw);
    if (templates.some((t) => t.name.toLowerCase() === parsed.name.toLowerCase()))
        throw new Error('A template with this name already exists');
    if (templates.length >= MAX_TEMPLATES) throw new Error('Template limit reached (30)');
    return [...templates, { ...parsed, id: parseTemplateId(newId()) }];
}

export function deleteTemplate(templates: MeetingTemplate[], rawId: unknown): MeetingTemplate[] {
    const id = parseTemplateId(rawId);
    if (!templates.some((t) => t.id === id)) throw new Error('Template not found');
    return templates.filter((t) => t.id !== id);
}
