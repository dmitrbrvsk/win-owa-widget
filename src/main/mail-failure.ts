import { isUnsent, OwaError } from './owa/errors';
import { deliveryUncertain } from './owa/ews-responses';
import { MailSendRejected } from './owa/mail-send-soap';

/** A lost response is not evidence that the server rejected the write. */
export function notSubmitted(error: unknown): boolean {
    if (isUnsent(error)) return true;
    if (!(error instanceof OwaError)) return false;
    return (
        error.kind === 'auth' ||
        error.kind === 'certificate' ||
        (error.kind === 'network' && !deliveryUncertain(error))
    );
}

export function mailFailure(error: unknown) {
    if (error instanceof MailSendRejected) return 'rejected';
    if (!notSubmitted(error)) return 'uncertain';
    if (
        error instanceof OwaError &&
        (error.kind === 'network' ||
            error.status === 429 ||
            error.status === 503 ||
            error.retryAt !== undefined)
    )
        return 'offline';
    return 'unsent';
}
