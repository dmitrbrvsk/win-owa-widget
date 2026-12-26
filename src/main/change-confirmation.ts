import { type BrowserWindow, type MessageBoxOptions } from 'electron';

import { meetingChangeText } from '../shared/meeting-confirm';
import { type EditMeetingInput, type MeetingBefore } from '../shared/types';

import { log } from './log';

interface ChangeConfirmation {
    before: MeetingBefore;
    after: EditMeetingInput;
    fields: readonly string[];
    warning?: string;
    lang: 'ru' | 'en';
    auto: boolean;
    parent?: BrowserWindow;
    ask: (options: MessageBoxOptions, parent?: BrowserWindow) => Promise<number>;
}
export async function confirmMeetingChange({
    before,
    after,
    fields,
    warning = '',
    lang,
    auto,
    parent,
    ask,
}: ChangeConfirmation): Promise<boolean> {
    if (auto) {
        log.warn(
            'editMeeting: confirmation answered automatically (OWA_E2E_AUTOCONFIRM, development build)',
        );
        return true;
    }
    const text = meetingChangeText(before, after, fields, lang);
    if (warning) text.detail = `${warning}\n\n${text.detail}`;
    return (
        (await ask(
            {
                type: 'question',
                title: 'OWA Widget',
                message: text.message,
                detail: before.occurrence
                    ? (lang === 'ru'
                          ? 'Изменится только этот повтор.\n\n'
                          : 'Only this occurrence will change.\n\n') + text.detail
                    : text.detail,
                buttons: text.buttons,
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            },
            parent,
        )) === 1
    );
}
