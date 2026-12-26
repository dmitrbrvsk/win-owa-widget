import { type MeetingFile } from '../../shared/calendar-types';
import { clean } from '../../shared/text';

import { jsonObject as obj } from './bounded-json';
import { attachmentOf } from './mail-parsers-core';

export function meetingAttachments(
    o: Record<string, unknown>,
    itemId?: string,
    changeKey?: string,
): MeetingFile[] {
    const attachments: MeetingFile[] = [];
    if (!Array.isArray(o.Attachments)) return attachments;
    const item = obj(o.ItemId);
    if (itemId && item?.Id !== itemId) return attachments;
    if (changeKey && item?.ChangeKey && item.ChangeKey !== changeKey) return attachments;
    const seen = new Set<string>();
    for (const raw of o.Attachments.slice(0, 500)) {
        const file = attachmentOf(raw);
        if (
            file &&
            !file.isInline &&
            !file.isItemAttachment &&
            file.id.length <= 4096 &&
            !seen.has(file.id)
        ) {
            seen.add(file.id);
            attachments.push({
                id: file.id,
                name: clean(file.name, 255).trim() || 'attachment',
                size: file.size,
                contentType: clean(file.contentType, 100),
            });
        }
    }
    return attachments;
}
