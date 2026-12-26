import { expect, it } from 'vitest';

import { demoEvents } from '../src/main/demo';
import { createDemoFixtures, demoMeetingChange } from '../src/renderer/browser-demo-fixtures';
import { type Lang } from '../src/shared/i18n';

it('translates only fixture labels while keeping demo IDs and user edits across a language change', () => {
    let language: Lang = 'ru';
    const events = demoEvents();
    const fixtures = createDemoFixtures(events, 'account', () => language);
    const review = events.find((event) => event.id === fixtures.reviewEventId)!;
    const editable = events.find((event) => event.isOrganizer)!;
    const customTitle = 'Бюджет';
    const customBody = 'Моя повестка';
    const edited = fixtures.storeMeetingChanges(editable, {
        id: editable.id,
        title: customTitle,
        body: customBody,
        location: 'Моя переговорная',
        start: editable.start,
        end: editable.end,
        requiredAttendees: [],
        optionalAttendees: [],
        recurrence: { kind: 'none' },
    });
    const current = demoMeetingChange(events, edited).events;
    const key = `account${review.id}`;
    const originalExtras = fixtures.extras.get(key)!;

    language = 'en';

    const translated = current.map(fixtures.displayEvent);
    expect(translated.map((event) => event.id)).toEqual(events.map((event) => event.id));
    expect(translated.find((event) => event.id === review.id)).toMatchObject({
        title: 'Design review: new onboarding',
        organizer: 'Ivan Ivanov',
        location: 'Baikal meeting room / Teams',
    });
    expect(translated.find((event) => event.id === editable.id)).toMatchObject({
        title: customTitle,
        location: 'Моя переговорная',
    });
    expect(fixtures.detailsFor(editable).bodyText).toBe(customBody);
    expect(fixtures.detailsFor(review).bodyText).toContain('Release risks');
    const checklist = fixtures.displayExtras(key, originalExtras);
    expect(checklist.category).toBe('Design');
    expect(checklist.tasks[0]?.text).toBe('Review the onboarding mockups');
    const savedChecklist = fixtures.storeExtras(key, { ...checklist, favorite: false });

    language = 'ru';

    expect(fixtures.displayEvent(review).title).toBe(review.title);
    expect(fixtures.displayExtras(key, savedChecklist)).toMatchObject({
        category: 'Дизайн',
        favorite: false,
        tasks: originalExtras.tasks,
    });
    expect(fixtures.detailsFor(editable).bodyText).toBe(customBody);
});
