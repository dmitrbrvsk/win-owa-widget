import { RequestGate } from './limits';
import { SlidingWindow } from './meeting-gate';

export function createMailLimits() {
    return {
        reads: new RequestGate(3, 60, 60_000),
        changes: new RequestGate(1, 30, 60_000),
        marks: new RequestGate(1, 60, 60_000),
        files: new RequestGate(1, 20, 60_000),
        // An attempt costs a read and a native dialog; a letter counts once it is confirmed.
        sends: new RequestGate(1, 30, 600_000),
        sent: new SlidingWindow(20, 3_600_000),
        recipients: new SlidingWindow(100, 3_600_000),
    };
}
