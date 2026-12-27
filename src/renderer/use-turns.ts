import { useCallback, useRef } from 'react';

/** Runs requests of one kind one after another, so that a quick hand cannot pile them up. */
export function useTurns() {
    const queue = useRef(Promise.resolve());
    return useCallback(<T>(run: () => Promise<T>) => {
        const turn = queue.current.then(run);
        // A failure belongs to the caller; the next turn comes all the same.
        queue.current = turn.then(
            () => {},
            () => {},
        );
        return turn;
    }, []);
}
