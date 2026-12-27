import { expect, it, vi } from 'vitest';

import { turnOffAutoReply } from '../src/main/mail-auto-reply';
import { MailService } from '../src/main/mail-service';
import { MailSession } from '../src/main/mail-session';
import { type OwaClient } from '../src/main/owa/client';
import { findTimeRequest } from '../src/shared/find-time';
import { type MailFilter } from '../src/shared/mail';
import { shareTime } from '../src/shared/share-time';

import { fakeExchange, ME } from './fakeExchange';

/** The mail window's session over the real client, against the fake server. */
function mailWindow() {
    const exchange = fakeExchange();
    const service = new MailService({
        requestMail: <T>(call: (client: OwaClient) => Promise<T>) => call(exchange.client),
        demo: false,
        settings: { mailEnabled: true, privacyMode: false },
    } as unknown as ConstructorParameters<typeof MailService>[0]);
    const confirm = vi.fn(async () => true);
    const session = new MailSession(
        () => ({ key: 'a', label: 'a', backend: service.desktop, check: () => {} }),
        confirm,
    );
    const listed = async (filter?: MailFilter) => {
        const page = await session.list('a', 'inbox', '', undefined, filter);
        return page.messages;
    };
    return { ...exchange, session, confirm, listed };
}

it.each([
    ['all', ['Бюджет', 'Отчёт', 'Позвонить']],
    ['unread', ['Бюджет']],
    ['attachments', ['Отчёт']],
    ['flagged', ['Позвонить']],
] as const)('lists the folder narrowed to %s', async (filter, subjects) => {
    const mail = mailWindow();

    const rows = await mail.listed(filter);

    expect(rows.map((row) => row.subject)).toEqual(subjects);
});

it('shows importance, keeps the address of a link and offers its people for a meeting', async () => {
    const mail = mailWindow();
    const [row] = await mail.listed();

    const { messages } = await mail.session.thread('a', row.id);

    expect(row.isImportant).toBe(true);
    expect(messages[0].body).toContain('https://docs.example.org/a_(1)');
    expect(findTimeRequest(mail.session.envelope('a', messages[0].id), ME)).toMatchObject({
        required: ['anna@example.org', 'ivan@example.org'],
        optional: ['olga@example.org'],
        title: 'Бюджет',
    });
});

it('reads an unread letter under the filter and still lets it be opened', async () => {
    const mail = mailWindow();
    const [row] = await mail.listed('unread');
    const { messages } = await mail.session.thread('a', row.id);

    await mail.session.seen('a', [messages[0].id]);

    await expect(mail.listed('unread')).resolves.toEqual([]);
    await expect(mail.session.thread('a', row.id)).resolves.toBeDefined();
});

it('suggests a recipient and sends the letter with a hidden copy', async () => {
    const mail = mailWindow();
    const [suggested] = await mail.client.resolveNames('Сидор');

    const result = await mail.session.send('a', {
        kind: 'new',
        to: [suggested.email],
        bcc: ['boss@example.org'],
        subject: 'Смета',
        body: 'Привет',
    });

    expect(result).toEqual({ status: 'sent' });
    expect(mail.written.at(-1)).toMatch(
        /<t:ToRecipients>.*petr@example\.org.*<t:BccRecipients>.*boss@example\.org/s,
    );
});

it('writes the free time of the day as text', async () => {
    const mail = mailWindow();
    const start = new Date(2027, 0, 4);

    const result = await mail.client.getAvailability([], start, new Date(2027, 0, 5));
    const text = shareTime(
        result,
        {
            workdayStartHour: 10,
            workdayEndHour: 19,
            showWeekends: false,
            minutes: 30,
            zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
            ru: true,
        },
        start,
    );

    expect(text).toContain('12:00–19:00');
    expect(text).not.toContain('10:00');
});

it('shows the automatic reply and turns it off, keeping its text', async () => {
    const mail = mailWindow();
    const run = <T>(job: Parameters<typeof mail.session.mailbox<T>>[2]) =>
        mail.session.mailbox('a', 'changes', job);

    const before = await run((ctx) => ctx.backend.autoReply());
    const turned = await run((ctx) => turnOffAutoReply(ctx, false, async () => 1));
    const after = await run((ctx) => ctx.backend.autoReply());

    expect(before).toMatchObject({ state: 'on', message: 'Я в отпуске' });
    expect(turned).toBe(true);
    expect(after).toMatchObject({ state: 'off', message: 'Я в отпуске' });
});
