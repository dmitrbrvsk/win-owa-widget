// OWA mail JSON parsing core: small value readers, message and attachment shapes. Pure.
import { jsonObject as obj } from './bounded-json';
import {
    type MailAddress,
    type MailAttachmentInfo,
    type MailItemRef,
    type MailMessage,
} from './mail-types';

/** Exchange JSON marks its schema type under this key. */
export const EXCHANGE_TYPE = '__type';

export function exchangeType(dict: Record<string, unknown>): string | undefined {
    const value = dict[EXCHANGE_TYPE];
    return typeof value === 'string' ? value : undefined;
}

export function asArray(v: unknown): unknown[] {
    return Array.isArray(v) ? v : [];
}

export function str(v: unknown): string | undefined {
    return typeof v === 'string' && v.length > 0 ? v : undefined;
}

export function num(v: unknown): number | undefined {
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export function bool(v: unknown): boolean {
    return v === true;
}

/** Date values arrive as ISO strings: normalize to an ISO instant when parseable. */
export function dateStr(v: unknown): string | undefined {
    if (typeof v !== 'string' || !v) return undefined;
    const time = Date.parse(v);
    return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

export function idOf(v: unknown): string | undefined {
    const value = obj(v);
    if (!value) return typeof v === 'string' ? v : undefined;
    return str(value.Id) ?? str(value.id);
}

export function itemRefOf(v: unknown): MailItemRef | undefined {
    if (typeof v === 'string' && v) return { id: v };
    if (!v || typeof v !== 'object') return undefined;
    const dict = obj(v);
    const id = dict ? idOf(dict.ItemId ?? dict) : undefined;
    if (!id) return undefined;
    const changeKey = dict
        ? (str(dict.ChangeKey) ?? (obj(dict.ItemId) ? str(obj(dict.ItemId)?.ChangeKey) : undefined))
        : undefined;
    return changeKey ? { id, changeKey } : { id };
}

export function addressList(v: unknown): MailAddress[] {
    return asArray(v)
        .map(singleAddress)
        .filter((a): a is MailAddress => !!a);
}

export function singleAddress(v: unknown): MailAddress | undefined {
    const dict = obj(v);
    if (!dict) return undefined;
    const box = obj(dict.Mailbox) ?? dict;
    const name = str(box.Name) ?? '';
    const email = str(box.EmailAddress);
    if (!name && !email) return undefined;
    return email ? { name: name || email, email } : { name };
}

export function attachmentOf(v: unknown): MailAttachmentInfo | undefined {
    const dict = obj(v);
    if (!dict) return undefined;
    const id = idOf(dict.AttachmentId);
    if (!id) return undefined;
    const type = exchangeType(dict) ?? str(dict['@odata.type']) ?? '';
    const name = str(dict.Name) ?? 'attachment';
    return {
        id,
        name,
        contentType: str(dict.ContentType) ?? 'application/octet-stream',
        size: num(dict.Size) ?? 0,
        isInline: bool(dict.IsInline),
        contentId: str(dict.ContentId),
        isItemAttachment: type.startsWith('ItemAttachment'),
    };
}

const MEETING_CLASSES = /^IPM\.Schedule\.Meeting\./;

function bodyOf(dict: Record<string, unknown>) {
    let truncated = false;
    let fallback: string | undefined;
    for (const key of ['UniqueBody', 'NormalizedBody', 'Body']) {
        const body = obj(dict[key]);
        const value = body ? str(body.Value) : undefined;
        if (!value) {
            truncated ||= bool(body?.IsTruncated);
            continue;
        }
        const html =
            body?.BodyType === 'Text'
                ? value
                      .replaceAll('&', '&amp;')
                      .replaceAll('<', '&lt;')
                      .replaceAll('>', '&gt;')
                      .replaceAll('\n', '<br>')
                : value;
        if (!bool(body?.IsTruncated)) return { html, truncated: false };
        truncated = true;
        fallback ??= html;
    }
    return { html: fallback, truncated };
}

function recipientCounts(dict: Record<string, unknown>): number {
    const counts = obj(dict.RecipientCounts);
    if (!counts) return 0;
    let total = 0;
    for (const value of Object.values(counts)) total += num(value) ?? 0;
    return total;
}

function replyToOf(value: unknown): MailAddress[] | undefined {
    if (value == null) return;
    if (!Array.isArray(value)) return [];
    if (!value.length) return;
    const addresses = addressList(value);
    return addresses.length === value.length ? addresses : [];
}

function missingRecipients(raw: unknown, resolved: MailAddress[]): boolean {
    return raw != null && (!Array.isArray(raw) || raw.length !== resolved.length);
}

function hiddenRecipientCount(
    dict: Record<string, unknown>,
    to: MailAddress[],
    cc: MailAddress[],
    bcc: MailAddress[],
): number {
    const declared = recipientCounts(dict);
    const counts = obj(dict.RecipientCounts);
    const incomplete =
        missingRecipients(dict.ToRecipients, to) ||
        missingRecipients(dict.CcRecipients, cc) ||
        (num(counts?.ToRecipients) ?? 0) > to.length ||
        (num(counts?.CcRecipients) ?? 0) > cc.length;
    return Math.max(incomplete ? 1 : 0, declared - to.length - cc.length - bcc.length);
}

export function messageOf(v: unknown): MailMessage | undefined {
    const dict = obj(v);
    if (!dict) return undefined;
    const ref = itemRefOf(dict.ItemId ?? dict);
    if (!ref) return undefined;
    const itemClass = str(dict.ItemClass) ?? 'IPM.Note';
    const to = addressList(dict.ToRecipients);
    const cc = addressList(dict.CcRecipients);
    const bcc = addressList(dict.BccRecipients);
    const body = bodyOf(dict);
    const rawFiles = asArray(dict.Attachments);
    const attachments = rawFiles.map(attachmentOf).filter((a): a is MailAttachmentInfo => !!a);
    const hasIrm = bool(dict.HasIrm);
    return {
        ref,
        conversationId: idOf(dict.ConversationId),
        parentFolderId: idOf(dict.ParentFolderId),
        itemClass,
        subject: str(dict.Subject) ?? '',
        from: singleAddress(dict.From) ?? singleAddress(dict.Sender),
        replyTo: replyToOf(dict.ReplyTo),
        to,
        cc,
        bcc,
        hiddenRecipientCount: hiddenRecipientCount(dict, to, cc, bcc),
        received: dateStr(dict.DateTimeReceived),
        sent: dateStr(dict.DateTimeSent),
        isRead: bool(dict.IsRead),
        isDraft: bool(dict.IsDraft),
        importance: str(dict.Importance) ?? 'Normal',
        bodyHtml: body.html,
        bodyTruncated: body.truncated || (!body.html && !!str(dict.Preview)),
        preview: str(dict.Preview) ?? '',
        attachments,
        attachmentsIncomplete:
            (bool(dict.HasAttachments) && !attachments.length) ||
            rawFiles.length !== attachments.length ||
            (dict.Attachments != null && !Array.isArray(dict.Attachments)),
        categories: asArray(dict.Categories).filter((c): c is string => typeof c === 'string'),
        isFlagged: flagStatus(dict.Flag) === 'Flagged' || str(dict.FlagStatus) === 'Flagged',
        isProtected: hasIrm && !body.html && MEETING_CLASSES.test(itemClass) === false,
    };
}

export function flagStatus(v: unknown): string | undefined {
    const dict = obj(v);
    if (!dict) return str(v);
    return str(dict.FlagStatus);
}
