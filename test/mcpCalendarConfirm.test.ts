// What the native dialog shows must be what leaves the computer, whoever wrote it.
import { describe, expect, it, vi } from 'vitest';

import { createCalendarToolbox } from '../src/main/mcp/calendar-tools-factory';
import { calendarAccountList } from '../src/main/mcp/mail-accounts';
import {
    MAX_MEETINGS_PER_HOUR,
    MAX_PROMPTS_PER_10_MIN,
    MeetingGate,
} from '../src/main/meeting-gate';
import { type McpAccess } from '../src/shared/mcp';

import { allAccess, setup } from './mcpCalendarEnv';
import { event } from './mcpCatalogFixtures';

const START = '2027-06-01T09:00:00Z';
const END = '2027-06-01T10:00:00Z';
const CREATE = { title: 'Sync', start: START, end: END };

type Options = Parameters<typeof createCalendarToolbox>[0];
type Dialog = Electron.MessageBoxOptions;

function calendar(username = 'me') {
    const invite = event({
        id: 'inv',
        changeKey: 'v1',
        isOrganizer: false,
        responseType: 'notResponded',
        organizer: 'Mallory',
        organizerEmail: 'mallory@evil.test',
        start: START,
        end: END,
    });
    return {
        accountRevision: 1,
        settings: {
            privacyMode: false,
            account: { username, serverUrl: 'mail.corp.test', useWindowsAuth: false },
        },
        ownAddress: vi.fn(async (): Promise<string | undefined> => 'me@corp.test'),
        createMeeting: vi.fn(async () => {}),
        replyTarget: vi.fn(() => invite),
        respond: vi.fn(async () => {}),
    };
}

function tools(
    service = calendar(),
    accounts?: unknown,
    gate = new MeetingGate(),
    approve: (dialog: Dialog) => Promise<boolean> = async () => true,
) {
    const confirm = vi.fn(approve);
    const box = createCalendarToolbox({
        service: service as unknown as Options['service'],
        accounts: accounts as Options['accounts'],
        confirm,
        english: () => true,
        gate,
    });
    const shown = () => confirm.mock.calls.map(([dialog]) => dialog.detail).join('');
    return { box, confirm, shown, service };
}

const invitation = () =>
    setup({
        events: [event({ id: 'inv', isOrganizer: false, responseType: 'notResponded' })].map(
            (e) => ({ ...e, start: START, end: END }),
        ),
    });

function answer(env: ReturnType<typeof setup>, comment?: string) {
    return { event_id: env.ids.idFor('inv'), action: 'accept', ...(comment ? { comment } : {}) };
}

describe('answer with a comment', () => {
    it('shows the whole comment and its recipient before sending exactly that text', async () => {
        const { box, confirm, shown, service } = tools();
        const env = invitation();
        const comment = `Thanks\n${'x'.repeat(900)} mailbox secret`;
        const result = await box.handle('respond_to_meeting', answer(env, comment), env.ctx);
        expect(result).toMatchObject({ responded: true, comment_sent: true });
        expect(shown()).toContain(comment);
        expect(shown()).toContain('Mallory <mallory@evil.test>');
        expect(confirm.mock.calls[0][0].message).toContain('send the organizer this comment');
        expect(service.respond).toHaveBeenCalledWith('inv', 'accept', comment);
    });

    it('offers Send only on the last page and stops when any page is cancelled', async () => {
        const pages: string[] = [];
        const { box, service } = tools(calendar(), undefined, undefined, async (dialog) => {
            pages.push(dialog.buttons![1]);
            return pages.length < 2;
        });
        const env = invitation();
        const comment = Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n');
        const result = await box.handle('respond_to_meeting', answer(env, comment), env.ctx);
        expect(result).toMatchObject({ responded: false, cancelled: true });
        expect(pages).toEqual(['Next', 'Next']);
        expect(service.respond).not.toHaveBeenCalled();
    });

    it.each([
        ['longer than in the widget', 'x'.repeat(1001)],
        ['with invisible characters', 'fine\u200B not fine'],
    ])('refuses a comment %s without asking', async (_name, comment) => {
        const { box, confirm, service } = tools();
        const env = invitation();
        await expect(
            box.handle('respond_to_meeting', answer(env, comment), env.ctx),
        ).rejects.toMatchObject({ code: 'invalid_argument' });
        expect(confirm).not.toHaveBeenCalled();
        expect(service.respond).not.toHaveBeenCalled();
    });

    it.each([undefined, 'Thanks'])('stops a stale reply with comment %s', async (comment) => {
        const service = calendar();
        const { box } = tools(service, undefined, undefined, async () => {
            service.replyTarget.mockReturnValue({ ...service.replyTarget(), changeKey: 'v2' });
            return true;
        });
        const env = invitation();
        await expect(
            box.handle('respond_to_meeting', answer(env, comment), env.ctx),
        ).rejects.toMatchObject({ code: 'unavailable' });
        expect(service.respond).not.toHaveBeenCalled();
    });

    it('warns when Exchange cannot supply the organizer address', async () => {
        const { box, service, shown } = tools();
        service.replyTarget.mockReturnValue({
            ...service.replyTarget(),
            organizerEmail: undefined,
        });
        const env = invitation();
        await box.handle('respond_to_meeting', answer(env, 'Thanks'), env.ctx);
        expect(shown()).toContain('Mallory');
        expect(shown()).toContain('Exchange did not provide');
    });

    it('caps the dialogs of answers without words', async () => {
        const { box, confirm } = tools(calendar(), undefined, undefined, async () => false);
        const env = invitation();
        for (let i = 0; i < 30; i++)
            // eslint-disable-next-line no-await-in-loop -- One dialog after another, as a client would ask.
            await box.handle('respond_to_meeting', answer(env), env.ctx);
        await expect(box.handle('respond_to_meeting', answer(env), env.ctx)).rejects.toMatchObject({
            code: 'unavailable',
        });
        expect(confirm).toHaveBeenCalledTimes(30);
    });
});

describe('new meeting', () => {
    it('shows every recipient, other domains first, and the whole description', async () => {
        const { box, shown, service } = tools();
        const required = Array.from({ length: 40 }, (_, i) => `colleague${i}@corp.test`);
        const agenda = `Agenda\n${'a'.repeat(4000)} the end`;
        await box.handle(
            'create_meeting',
            { ...CREATE, required: [...required, 'attacker@evil.test'], agenda },
            setup().ctx,
        );
        for (const email of required) expect(shown()).toContain(`• ${email}\n`);
        expect(shown()).toContain('• attacker@evil.test (another domain)');
        expect(shown().indexOf('attacker@')).toBeLessThan(shown().indexOf('colleague0@'));
        expect(shown()).toContain(agenda);
        expect(service.createMeeting).toHaveBeenCalledWith(
            expect.objectContaining({ body: agenda }),
        );
    });

    it('shows the chosen availability and flags unknown domains', async () => {
        const { box, shown, service } = tools();
        service.ownAddress.mockResolvedValue(undefined);
        await box.handle(
            'create_meeting',
            { ...CREATE, show_as: 'oof', required: ['guest@elsewhere.test'] },
            setup().ctx,
        );
        expect(shown()).toContain('Show as: Out of office');
        expect(shown()).toContain('guest@elsewhere.test (domain not verified)');
        expect(service.createMeeting).toHaveBeenCalledWith(
            expect.objectContaining({ showAs: 'oof' }),
        );
    });

    it('refuses a review exceeding the dialog budget before opening any page', async () => {
        const { box, confirm, service } = tools();
        await expect(
            box.handle('create_meeting', { ...CREATE, agenda: 'x'.repeat(20_000) }, setup().ctx),
        ).rejects.toMatchObject({ code: 'unavailable' });
        expect(confirm).not.toHaveBeenCalled();
        expect(service.createMeeting).not.toHaveBeenCalled();
    });

    it('shares the hourly limit with the windows', async () => {
        const gate = new MeetingGate();
        const { box, service } = tools(calendar(), undefined, gate);
        for (let i = 0; i < MAX_MEETINGS_PER_HOUR; i++)
            // eslint-disable-next-line no-await-in-loop -- The gate allows one operation at a time.
            await box.handle('create_meeting', CREATE, setup().ctx);
        await expect(box.handle('create_meeting', CREATE, setup().ctx)).rejects.toMatchObject({
            code: 'unavailable',
        });
        expect(service.createMeeting).toHaveBeenCalledTimes(MAX_MEETINGS_PER_HOUR);
        const window = { confirm: vi.fn(async () => true), deliver: vi.fn(async () => {}) };
        await expect(gate.submit({ ...CREATE, requiredAttendees: [] }, window)).rejects.toThrow(
            'Слишком много встреч',
        );
        expect(window.confirm).not.toHaveBeenCalled();
    });

    it('stops asking after too many declined dialogs', async () => {
        const { box, confirm } = tools(calendar(), undefined, undefined, async () => false);
        for (let i = 0; i < MAX_PROMPTS_PER_10_MIN; i++)
            // eslint-disable-next-line no-await-in-loop -- The gate allows one operation at a time.
            await box.handle('create_meeting', CREATE, setup().ctx);
        await expect(box.handle('create_meeting', CREATE, setup().ctx)).rejects.toMatchObject({
            code: 'unavailable',
        });
        expect(confirm).toHaveBeenCalledTimes(MAX_PROMPTS_PER_10_MIN);
    });
});

describe('several accounts', () => {
    function pair() {
        const calendars = new Map([
            ['home', calendar('home-login')],
            ['work', calendar('work-login')],
        ]);
        const accounts = {
            primaryId: 'work',
            has: (id: string) => calendars.has(id),
            calendar: (id: string) => calendars.get(id),
            summaries: () => [
                { id: 'home', label: 'Home' },
                { id: 'work', label: 'Work' },
            ],
        };
        const grant: McpAccess = allAccess();
        const env = setup(
            { events: [], allowedAccounts: new Set(['home', 'work']), primaryAccountId: 'work' },
            grant,
            { scopes: { home: grant, work: grant } },
        );
        const ctx = { ...env.ctx, mailAccounts: new Map<string, string>() };
        return { calendars, accounts, ctx };
    }

    it('asks which account creates the meeting instead of taking the first one', async () => {
        const { accounts, ctx } = pair();
        const { box, confirm } = tools(calendar(), accounts);
        await expect(box.handle('create_meeting', CREATE, ctx)).rejects.toMatchObject({
            code: 'invalid_argument',
        });
        expect(confirm).not.toHaveBeenCalled();
    });

    it('accepts the id from get_status and names the account in the dialog', async () => {
        const { accounts, calendars, ctx } = pair();
        const { box, confirm } = tools(calendar(), accounts);
        const listed = calendarAccountList(ctx);
        expect(JSON.stringify(listed)).not.toMatch(/home|"work/);
        const home = listed.find((entry) => !entry.primary)!;
        await box.handle('create_meeting', { ...CREATE, account_id: home.account_id }, ctx);
        expect(confirm.mock.calls[0][0].message).toContain('Home · home-login · mail.corp.test');
        expect(calendars.get('home')!.createMeeting).toHaveBeenCalledTimes(1);
        expect(calendars.get('work')!.createMeeting).not.toHaveBeenCalled();
    });

    it('sends nothing when the account goes away while the dialog is open', async () => {
        const { accounts, calendars, ctx } = pair();
        const work = calendars.get('work')!;
        const home = calendars.get('home')!;
        const { box } = tools(calendar(), accounts, undefined, async () => {
            calendars.delete('home');
            return true;
        });
        await expect(
            box.handle('create_meeting', { ...CREATE, account_id: 'home' }, ctx),
        ).rejects.toMatchObject({ code: 'unavailable' });
        expect(home.createMeeting).not.toHaveBeenCalled();
        expect(work.createMeeting).not.toHaveBeenCalled();
    });
});
