// @vitest-environment jsdom
import { createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { ChangePanel } from '../src/renderer/ChangePanel';

import { demo } from './demoScreen';
import { click, meeting, render } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

it.each(['en', 'ru'])('shows only live changes and opens the right card in %s', async (lang) => {
    const { api, snap } = await demo(`lang=${lang}`);
    const ru = lang === 'ru';
    const dismiss = vi.spyOn(api, 'dismissChanges');
    const open = vi.spyOn(api, 'openCalendar').mockResolvedValue();
    snap.events = [{ ...meeting, end: new Date(Date.now() + 3_600_000).toISOString() }];
    snap.calendarChanges = [
        { id: meeting.id, kind: 'venue', token: 3 },
        { id: 'missing', kind: 'cancelled', token: 1 },
    ];
    await render(h(ChangePanel, { snap }));
    await click(ru ? 'Открыть встречу' : 'Open meeting');
    await click(ru ? 'Скрыть' : 'Dismiss');
    await click(ru ? 'Скрыть все' : 'Dismiss all');
    expect(open).toHaveBeenCalledWith({ eventId: meeting.id });
    expect(dismiss).toHaveBeenCalledTimes(2);
    expect(dismiss).toHaveBeenLastCalledWith([3]);
    await render(h(ChangePanel, { snap: { ...snap, hiddenCalendarChanges: 12 } }));
    expect(document.body.textContent).toContain(ru ? 'Ещё 12' : '12 more');
    expect(document.body.textContent).toContain(ru ? 'Скрыть показанные' : 'Dismiss displayed');
    await render(h(ChangePanel, { snap: { ...snap, calendarChanges: [] } }));
    expect(document.body.textContent).toContain(ru ? 'Нет новых изменений' : 'No new changes');
});
