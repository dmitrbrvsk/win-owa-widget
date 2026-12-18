// OWA mail JSON parsing core: small value readers, message and attachment shapes. Pure.
import { jsonObject as obj } from './boundedJson';
import {
    type MailAddress,
    type MailAttachmentInfo,
    type MailItemRef,
    type MailMessage,
} from './mailTypes';

/** Exchange JSON marks its schema type under this key. */
export const EXCHANGE_TYPE = '__type';

export function exchangeType(dict: Record<string, unknown>): string | undefined {
    const value = dict[EXCHANGE_TYPE];
    return typeof value === 'string' ? value : undefined;
}

export function asObj(v: unknown) {
    return obj(v);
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

function idOf(v: unknown): string | undefined {
    const value = obj(v);
    if (!value) return typeof v === 'string' ? v : undefined;
    return str(value.Id) ?? str(value.id);
}

export function itemRefOf(v: unknown): MailItemRef | undefined {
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
    const out: MailAddress[] = [];
    for (const entry of asArray(v)) {
        const dict = obj(entry);
        if (!dict) continue;
        const box = obj(dict.Mailbox) ?? dict;
        const email = str(box.EmailAddress);
        const name = str(box.Name) ?? email ?? '';
        if (!email && !name) continue;
        out.push(email ? { name, email } : { name });
    }
    return out;
}

export function singleAddress(v: unknown): MailAddress | undefined {
    const dict = obj(v);
    if (!dict) return undefined;
    const name = str(dict.Name) ?? '';
    const email = str(dict.EmailAddress);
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

function bodyHtml(dict: Record<string, unknown>): string | undefined {
    for (const key of ['UniqueBody', 'NormalizedBody', 'Body']) {
        const body = obj(dict[key]);
        const value = body ? str(body.Value) : undefined;
        if (!value) continue;
        if (body && str(body.BodyType) === 'Text')
            return value
                .replaceAll('&', '&amp;')
                .replaceAll('<', '&lt;')
                .replaceAll('>', '&gt;')
                .replaceAll('\n', '<br>');
        return value;
    }
    return undefined;
}

function recipientCounts(dict: Record<string, unknown>): number {
    const counts = obj(dict.RecipientCounts);
    if (!counts) return 0;
    let total = 0;
    for (const value of Object.values(counts)) total += num(value) ?? 0;
    return total;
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
    const declared = recipientCounts(dict);
    const hidden = Math.max(0, declared - to.length - cc.length - bcc.length);
    const body = bodyHtml(dict);
    const hasIrm = bool(dict.HasIrm);
    return {
        ref,
        conversationId: idOf(dict.ConversationId),
        parentFolderId: idOf(dict.ParentFolderId),
        itemClass,
        subject: str(dict.Subject) ?? '',
        from: singleAddress(dict.From) ?? singleAddress(dict.Sender),
        to,
        cc,
        bcc,
        hiddenRecipientCount: hidden,
        received: dateStr(dict.DateTimeReceived),
        sent: dateStr(dict.DateTimeSent),
        isRead: bool(dict.IsRead),
        isDraft: bool(dict.IsDraft),
        importance: str(dict.Importance) ?? 'Normal',
        bodyHtml: body,
        preview: str(dict.Preview) ?? '',
        attachments: asArray(dict.Attachments)
            .map(attachmentOf)
            .filter((a): a is MailAttachmentInfo => !!a),
        categories: asArray(dict.Categories).filter((c): c is string => typeof c === 'string'),
        isFlagged: flagStatus(dict.Flag) === 'Flagged' || str(dict.FlagStatus) === 'Flagged',
        isProtected: hasIrm && !body && MEETING_CLASSES.test(itemClass) === false,
    };
}

export function flagStatus(v: unknown): string | undefined {
    const dict = obj(v);
    if (!dict) return str(v);
    return str(dict.FlagStatus);
}
