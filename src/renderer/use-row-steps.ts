import { useState } from 'react';

import { type MailSummary } from '../shared/mail';

/** Walks the list with the arrows, also from the place of a row that has left it. */
export function useRowSteps(rows: MailSummary[], selected: string, open: (id: string) => void) {
    const [left, setLeft] = useState<{ id: string; index: number }>();
    const position = () => rows.findIndex((row) => row.id === selected);
    function target(offset: number) {
        const at = position();
        if (at !== -1) return at + offset;
        if (left?.id !== selected) return 0;
        // The next row has moved up into the free place.
        return Math.max(0, Math.min(left.index + Math.min(offset, 0), rows.length - 1));
    }
    return {
        /** To be called while the selected row is still listed. */
        leaving: () => setLeft({ id: selected, index: position() }),
        step: (offset: number) => () => {
            const index = target(offset);
            const row = rows.at(index);
            if (index < 0 || !row) return;
            open(row.id);
            // Focusing the row also scrolls it into view.
            document.querySelectorAll<HTMLElement>('.mail-row')[index]?.focus();
        },
    };
}
