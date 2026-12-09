/** The server may have accepted the send. Retrying automatically could duplicate mail. */
export class MailDeliveryUncertainError extends Error {}
