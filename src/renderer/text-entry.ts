const NOT_TYPED = new Set([
    'button',
    'checkbox',
    'color',
    'file',
    'radio',
    'range',
    'reset',
    'submit',
]);

/** Whether a key press goes into something the person types in. */
export function isTextEntry(target: EventTarget | null): target is HTMLElement {
    if (!(target instanceof HTMLElement)) return false;
    if (target instanceof HTMLInputElement) return !NOT_TYPED.has(target.type);
    return target.tagName === 'TEXTAREA' || !!target.isContentEditable;
}
