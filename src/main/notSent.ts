/** Only an explicit pause before submission allows automatic resumption. */
export class NotSent extends Error {
    constructor(
        message?: string,
        readonly reason?: 'paused',
    ) {
        super(message);
    }
}
