import { isEmail } from '../shared/email';
import { allDayWhen } from '../shared/meeting-options';
import { IPC } from '../shared/types';
import { type VacationReply, validateReply } from '../shared/vacation';

import { uiLang } from './app-actions';
import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { calendarContext } from './calendar-context';
import { handle } from './ipc-handlers';
import { RequestGate } from './limits';
import { askNative } from './meeting-dialogs';

export function registerVacationIpc() {
    const gate = new RequestGate(1, 5, 600_000);
    handle(IPC.scheduleVacationReply, async (e, source: string, input: VacationReply) => {
        const { calendar, check, id } = calendarContext(e.sender, source);
        const guard = () => {
            check();
            if (
                e.sender !== appWindows.calendarWin?.webContents ||
                runtime.service.settings.privacyMode ||
                (!calendar.demo && (!id || source !== id))
            )
                throw new Error('Calendar unavailable');
        };
        guard();
        const reply = validateReply(input, new Date());
        const release = gate.enter();
        try {
            const address = await calendar.ownAddress();
            guard();
            if (!isEmail(address)) throw new Error('Неизвестный адрес / Unknown mailbox');
            const lang = uiLang();
            const ru = lang === 'ru';
            const accepted = await askNative(
                {
                    type: 'question',
                    title: 'OWA Widget',
                    message: ru
                        ? 'Настроить автоответ только внутри организации?'
                        : 'Schedule internal replies only?',
                    detail: [
                        address,
                        allDayWhen(reply.start, reply.end, lang),
                        ru
                            ? 'Сохранённый текст автоответа будет заменён. Внешние ответы отключены.'
                            : 'Saved reply text will be replaced. External replies will be off.',
                        reply.message,
                    ].join('\n\n'),
                    buttons: ru ? ['Отмена', 'Настроить'] : ['Cancel', 'Schedule'],
                    defaultId: 0,
                    cancelId: 0,
                },
                appWindows.calendarWin,
            );
            if (accepted !== 1) return false;
            guard();
            if (!calendar.demo) await calendar.scheduleVacationReply(address, reply, guard);
            return true;
        } finally {
            release();
        }
    });
}
