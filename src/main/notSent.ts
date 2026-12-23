/** Only a pause or a lost connection, both certainly before submission, allow another attempt. */
export class NotSent extends Error {
    constructor(
        message?: string,
        readonly reason?: 'paused' | 'offline',
    ) {
        super(message);
    }
}
