import { useEffect, useEffectEvent } from 'react';

export type MailKeys = Partial<
    Record<
        'next' | 'previous' | 'reply' | 'replyAll' | 'forward' | 'compose' | 'delete',
        () => void
    >
>;

const CODES: Record<string, keyof MailKeys> = {
    ArrowDown: 'next',
    ArrowUp: 'previous',
    KeyR: 'reply',
    'Shift+KeyR': 'replyAll',
    KeyF: 'forward',
    KeyN: 'compose',
    Delete: 'delete',
};

/** Physical keys, so shortcuts work in any keyboard layout. Fields keep their own keys. */
export function useMailKeys(handlers: MailKeys) {
    const handle = useEffectEvent((event: KeyboardEvent) => {
        const { target, code, ctrlKey, metaKey, altKey, shiftKey, repeat } = event;
        if (ctrlKey || metaKey || altKey) return;
        if (target instanceof Element && target.closest('input, textarea, select')) return;
        // Holding a key may walk the list, but never repeats an action.
        if (repeat && !code.startsWith('Arrow')) return;
        const name = shiftKey ? `Shift+${code}` : code;
        const run = Object.hasOwn(CODES, name) ? handlers[CODES[name]] : undefined;
        if (!run) return;
        event.preventDefault();
        run();
    });
    useEffect(() => {
        const listen = (event: KeyboardEvent) => handle(event);
        window.addEventListener('keydown', listen);
        return () => window.removeEventListener('keydown', listen);
    }, []);
}
