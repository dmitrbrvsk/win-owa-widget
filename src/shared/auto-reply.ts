/** The automatic reply of the mailbox as the mail window shows it. */
export interface AutoReply {
    state: 'off' | 'on' | 'scheduled';
    /** The period, for a scheduled reply. */
    start?: string;
    end?: string;
    /** What colleagues get, as plain text. */
    message: string;
    /** People outside the organisation are answered too. */
    external: boolean;
}

/** "From – to" of a scheduled reply, or nothing when it has no period. */
export function replyPeriod({ start, end }: AutoReply, en: boolean) {
    const text = (value: string) =>
        new Date(value).toLocaleString(en ? 'en-GB' : 'ru-RU', {
            dateStyle: 'medium',
            timeStyle: 'short',
        });
    return start && end ? `${text(start)} – ${text(end)}` : '';
}
