import { oneLine } from '../../shared/text';

export interface PagedDialog {
    type: 'question' | 'warning';
    message: string;
    /** Goes under the question on every page: the account that acts. */
    account?: string;
    detail: string;
    /** [cancel, approve]: approve is offered only on the last page. */
    buttons: [string, string];
    en: boolean;
}

// Keep native dialogs readable even for long drafts. Never split a surrogate pair
// or offer Send before the user has seen the final page.
function pages(text: string): string[] {
    const out: string[] = [];
    let page = '';
    let lines = 1;
    for (const char of text) {
        if (page.length + char.length > 1500 || lines > 20) {
            out.push(page);
            page = '';
            lines = 1;
        }
        page += char;
        if (char === '\n') lines += 1;
    }
    if (page) out.push(page);
    return out;
}

/** Everything that will be sent, split over as many native dialogs as it takes. */
export function pagedDialogs(dialog: PagedDialog): Electron.MessageBoxOptions[] {
    const { type, message, account, detail, buttons, en } = dialog;
    const parts = pages(detail);
    return parts.map((part, index) => {
        const final = index === parts.length - 1;
        const step = parts.length > 1 ? ` (${index + 1}/${parts.length})` : '';
        const next = en ? 'Next' : 'Далее';
        return {
            type,
            title: 'OWA Widget',
            message: `${message}${step}${account ? `\n${oneLine(account, 1024)}` : ''}`,
            detail: part,
            buttons: [buttons[0], final ? buttons[1] : next],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
        };
    });
}
