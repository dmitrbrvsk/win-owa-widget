const NS =
    'xmlns="http://schemas.microsoft.com/exchange/services/2006/messages" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types"';

export const response = (
    merged: string | null,
    o: { cls?: string; code?: string; events?: string } = {},
) =>
    `<FreeBusyResponse><ResponseMessage ResponseClass="${o.cls ?? 'Success'}"><ResponseCode>${o.code ?? 'NoError'}</ResponseCode></ResponseMessage>${
        merged === null
            ? ''
            : `<FreeBusyView><t:FreeBusyViewType>DetailedMerged</t:FreeBusyViewType><t:MergedFreeBusy>${merged}</t:MergedFreeBusy>${o.events ? `<t:CalendarEventArray>${o.events}</t:CalendarEventArray>` : ''}</FreeBusyView>`
    }</FreeBusyResponse>`;

export const envelope = (inner: string) =>
    `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><GetUserAvailabilityResponse ${NS}><FreeBusyResponseArray>${inner}</FreeBusyResponseArray></GetUserAvailabilityResponse></s:Body></s:Envelope>`;

export const calEvent = (start: string, end: string, busy: string, subject?: string, extra = '') =>
    `<t:CalendarEvent><t:StartTime>${start}</t:StartTime><t:EndTime>${end}</t:EndTime><t:BusyType>${busy}</t:BusyType>${subject === undefined ? '' : `<t:CalendarEventDetails><t:ID>X</t:ID><t:Subject>${subject}</t:Subject><t:Location /><t:IsMeeting>true</t:IsMeeting>${extra}</t:CalendarEventDetails>`}</t:CalendarEvent>`;
