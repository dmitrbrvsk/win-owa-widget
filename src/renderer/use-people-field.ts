import { type ClipboardEvent, type KeyboardEvent, useId, useRef, useState } from 'react';

import { emailKey, isEmail, parseAddressList, unclaimedWords } from '../shared/email';
import { type Dict } from '../shared/i18n';
import { type PersonSuggestion } from '../shared/types';

import { isBrowserDemo } from './api';
import { MIN_QUERY, useSuggestions } from './use-suggestions';

export interface Props {
    source?: string;
    label: string;
    t: Dict;
    values: string[];
    /** Text typed but not yet turned into a chip. Lives in the form, so "Send" can take it along. */
    draft: string;
    onDraft: (text: string) => void;
    /** Adds addresses; returns a message when it cannot (too many recipients). */
    onAdd: (emails: string[], names?: Record<string, string>) => string | null;
    onRemove: (email: string) => void;
    /** Names the person picked from suggestions, shown as the tooltip of a chip. */
    names: Record<string, string>;
    local: readonly PersonSuggestion[];
    /** Every address already in the form (either list): not suggested again. */
    taken: ReadonlySet<string>;
    disabled?: boolean;
    /** An error the form found with this field (an unfinished address when sending). */
    problem?: string | null;
}

export function usePeopleField({
    source,
    label,
    t,
    values,
    draft,
    onDraft,
    onAdd,
    onRemove,
    names,
    local,
    taken,
    disabled,
    problem,
}: Props) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [focused, setFocused] = useState(false);
    const [active, setActive] = useState(-1);
    const [error, setError] = useState<string | null>(null);
    /** The query whose suggestions Escape closed: they come back when the text changes. */
    const [dismissed, setDismissed] = useState('');
    const listId = useId();
    const { items, searching } = useSuggestions(
        draft,
        local,
        taken,
        isBrowserDemo ? t : undefined,
        source,
    );
    const query = draft.trim();
    // A complete address with nothing to suggest needs no "no matches" note.
    const open =
        focused &&
        !disabled &&
        query.length >= MIN_QUERY &&
        dismissed !== query &&
        (items.length > 0 || !isEmail(query));

    const activeKey = `${query}:${items.map((item) => item.email).join(',')}`;
    const [previousActiveKey, setPreviousActiveKey] = useState(activeKey);
    if (previousActiveKey !== activeKey) {
        setPreviousActiveKey(activeKey);
        setActive(-1);
    }

    /**
     * Turns text into chips and returns what stays in the field: the pieces sending would lose, or
     * the text unchanged when nothing in it can be read as an address.
     */
    function commit(text: string, how: 'enter' | 'quiet'): string {
        const parsed = parseAddressList(text);
        if (parsed.addresses.length) {
            const blocked = onAdd(parsed.addresses);
            if (blocked) {
                setError(blocked);
                return text.trim();
            }
        }
        // Without an address the words may be a name still being typed: they are judged below.
        const lost = parsed.addresses.length
            ? [...parsed.invalid, ...unclaimedWords(text)]
            : parsed.invalid;
        if (lost.length) {
            setError(t.peopleBadAddress(lost[0]));
            return lost.join(', ');
        }
        if (!parsed.addresses.length) {
            // Words that are not an address are left alone while typing, and reported on Enter.
            if (how === 'enter' && parsed.hadText)
                setError(t.peopleBadAddress(text.trim().slice(0, 60)));
            return text.trim();
        }
        setError(null);
        return '';
    }

    function pick(p: PersonSuggestion) {
        const blocked = onAdd([p.email], { [emailKey(p.email)]: p.name });
        setError(blocked);
        if (!blocked) onDraft('');
        setActive(-1);
        inputRef.current?.focus();
    }

    function onChange(value: string) {
        setError(null);
        // A comma, a semicolon or a line break ends an address: everything before the last one becomes chips.
        const cut = Math.max(
            value.lastIndexOf(','),
            value.lastIndexOf(';'),
            value.lastIndexOf('\n'),
            value.lastIndexOf('\r'),
        );
        if (cut >= 0) {
            const left = commit(value.slice(0, cut), 'quiet');
            const rest = value.slice(cut + 1).replace(/^[,;\s]+/, '');
            onDraft([left, rest].filter(Boolean).join(' '));
            return;
        }
        onDraft(value);
    }

    function commitOnTab(e: KeyboardEvent<HTMLInputElement>) {
        if (open && active >= 0 && items[active]) {
            e.preventDefault();
            pick(items[active]);
        } else if (draft.trim()) onDraft(commit(draft, 'quiet'));
    }
    function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
        if (e.nativeEvent.isComposing) return;
        switch (e.key) {
            case 'ArrowDown':
            case 'ArrowUp': {
                if (!open || !items.length) return;
                e.preventDefault();
                const step = e.key === 'ArrowDown' ? 1 : -1;
                setActive((a) => (a + step + items.length) % items.length);

                break;
            }
            case 'Enter': {
                if (e.ctrlKey || e.metaKey) return; // the form sends on Ctrl+Enter
                e.preventDefault();
                if (open && items[active]) pick(items[active]);
                else if (draft.trim()) onDraft(commit(draft, 'enter'));

                break;
            }
            case 'Tab': {
                commitOnTab(e);
                break;
            }
            case 'Escape': {
                // The first Escape closes the suggestions; with none open it reaches the window, which closes.
                if (open) {
                    e.preventDefault();
                    setDismissed(query);
                }

                break;
            }
            default:
                if (e.key === 'Backspace' && !draft && values.length) {
                    onRemove(values.at(-1)!);
                }
        }
    }

    function onPaste(e: ClipboardEvent<HTMLInputElement>) {
        const text = e.clipboardData.getData('text');
        if (!text.includes('@') && !/[,;\r\n]/.test(text.trim())) return; // a name: typed as usual, to be looked up
        e.preventDefault();
        onDraft(commit(`${draft} ${text}`, 'enter'));
    }

    const shownError = error ?? problem ?? null;

    return {
        shownError,
        inputRef,
        values,
        names,
        disabled,
        t,
        onRemove,
        draft,
        label,
        open,
        listId,
        active,
        onChange,
        onKeyDown,
        onPaste,
        setFocused,
        onDraft,
        commit,
        items,
        pick,
        setActive,
        searching,
    };
}
