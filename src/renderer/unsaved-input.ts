import { useLayoutEffect } from 'react';

/** Keeps the window from closing on its own: the main process asks the person first. */
export function holdUnload() {
    const hold = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', hold);
    return () => window.removeEventListener('beforeunload', hold);
}

export function useUnsavedInput(unsaved: boolean) {
    useLayoutEffect(() => (unsaved ? holdUnload() : undefined), [unsaved]);
}
