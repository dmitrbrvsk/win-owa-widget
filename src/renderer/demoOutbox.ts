import {
    dueTime,
    type Letter,
    type OutboxApi,
    type OutboxItem,
    parseLetter,
} from '../shared/outbox';

export function demoOutbox(privateMode: () => boolean): OutboxApi {
    const pending = new Map<string, { letter: Letter; item: OutboxItem; account: string }>();
    function check() {
        if (privateMode()) throw new Error('Privacy mode');
        for (const [id, { item }] of pending) if (item.due <= Date.now()) pending.delete(id);
    }
    return {
        listLetters: async (account) => {
            check();
            return [...pending.values()].filter((e) => e.account === account).map((e) => e.item);
        },
        queueLetter: async (account, raw) => {
            check();
            const letter = parseLetter(raw);
            const item: OutboxItem = {
                id: crypto.randomUUID(),
                to: letter.to,
                subject: letter.subject,
                due: dueTime(raw, Date.now()),
                status: 'waiting',
            };
            pending.set(item.id, { account, letter, item });
            return item;
        },
        cancelLetter: async (account, id) => {
            check();
            const row = pending.get(id);
            if (row?.account !== account) throw new Error('Message unavailable');
            pending.delete(id);
            return row.letter;
        },
        warnOrganizer: async () => {
            check();
            return true;
        },
    };
}
