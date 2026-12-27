import { useLayoutEffect } from 'react';

let holds = 0;

/** Keeps the window from closing on its own: the main process asks the person first. */
export function holdUnload() {
    const hold = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', hold);
    holds += 1;
    return () => {
        holds -= 1;
        window.removeEventListener('beforeunload', hold);
    };
}

/** Whether something typed in this window would be lost with what holds it. */
export const hasUnsavedInput = () => holds > 0;

export function useUnsavedInput(unsaved: boolean) {
    useLayoutEffect(() => (unsaved ? holdUnload() : undefined), [unsaved]);
}
