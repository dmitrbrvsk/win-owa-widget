// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { expect, it, vi } from 'vitest';

import { Availability } from '../src/renderer/availability';
import { type FindTimeRequest } from '../src/shared/find-time';

import { demo, element, press, tick } from './demoScreen';
import { key, render, typeText } from './uiWidget';

vi.mock('../src/renderer/api', () => ({ api: {}, isBrowserDemo: true, preloadError: null }));

const LETTER: FindTimeRequest = {
    title: 'Бюджет',
    required: ['alex@example.org'],
    optional: ['sam@example.org'],
    left: 0,
    hidden: false,
};

const field = (optional: number) =>
    element<HTMLInputElement>('.av-smart-person-field input', optional);
const chips = () =>
    Array.from(document.querySelectorAll('.av-smart-person-field'), (box) =>
        Array.from(box.querySelectorAll('.chip'), (chip) => chip.textContent),
    );
const note = () => document.querySelector('.av-letter')?.textContent;

async function start(opened: FindTimeRequest | null) {
    const data = await demo();
    let push: (request: FindTimeRequest) => void = () => {};
    vi.spyOn(data.api, 'getFindTime').mockResolvedValue(opened);
    vi.spyOn(data.api, 'onFindTime').mockImplementation((callback) => {
        push = callback;
        return () => {};
    });
    await render(h(Availability, { snap: data.snap }));
    await tick();
    return { ...data, push: (request: FindTimeRequest) => act(async () => push(request)) };
}

it('takes the participants and the subject it was opened with', async () => {
    await start(LETTER);

    expect(chips()).toEqual([['alex@example.org'], ['sam@example.org']]);
    expect(note()).toBe('Subject: Бюджет');
});

it('says who was left out', async () => {
    await start({ ...LETTER, left: 7, hidden: true });

    expect(note()).toContain('7 more people were not added');
    expect(note()).toContain('The letter does not list all its recipients');
});

it('replaces the participants and drafts of an open window', async () => {
    const { push } = await start(null);
    await typeText(field(0), 'old@example.org');
    await key(field(0), 'Enter');
    await typeText(field(1), 'half typ');

    await push(LETTER);

    expect(chips()).toEqual([['alex@example.org'], ['sam@example.org']]);
    expect(field(1).value).toBe('');
});

it('passes the subject on to the meeting form', async () => {
    const { api } = await start(LETTER);
    await tick();
    await press('.av-opt');
    await press('.av-create button');

    expect((await api.getCreatePrefill())?.title).toBe('Бюджет');
});
