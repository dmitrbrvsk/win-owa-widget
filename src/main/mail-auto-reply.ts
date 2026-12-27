import { replyPeriod } from '../shared/auto-reply';

import { type MailContext } from './mail-backend';

/** As much of the text as tells one reply from another in a dialog. */
const EXCERPT_CHARS = 500;

/** Turning the reply off changes the mailbox, so the person confirms it outside the page. */
export async function turnOffAutoReply(
    ctx: MailContext,
    en: boolean,
    ask: (page: Electron.MessageBoxOptions) => Promise<number>,
): Promise<boolean> {
    const reply = await ctx.backend.autoReply();
    ctx.check();
    if (reply.state === 'off') return true;
    const answer = await ask({
        type: 'question',
        title: 'OWA Widget',
        message: en ? 'Turn off automatic replies?' : 'Выключить автоответ?',
        detail: [
            ctx.label,
            replyPeriod(reply, en),
            reply.message.slice(0, EXCERPT_CHARS),
            en ? 'The text stays saved in Exchange.' : 'Текст останется сохранённым в Exchange.',
        ]
            .filter(Boolean)
            .join('\n\n'),
        buttons: en ? ['Cancel', 'Turn off'] : ['Отмена', 'Выключить'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
    });
    if (answer !== 1) return false;
    ctx.check();
    await ctx.backend.disableAutoReply(ctx.check);
    return true;
}
