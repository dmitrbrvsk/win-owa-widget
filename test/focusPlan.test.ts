import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type FocusPlanDeps, reserveFocusPlan } from '../src/main/focus-plan';
import { MeetingGate } from '../src/main/meeting-gate';
import { focusPlanMessage } from '../src/shared/calendar-planning';
import { parseFocusPlan } from '../src/shared/focus-plan';

const now = new Date(2026, 11, 14, 8);
const slot = (day: number, hour = 10) => ({
    start: new Date(2026, 11, day, hour).toISOString(),
    end: new Date(2026, 11, day, hour + 1).toISOString(),
});
const input = () => ({ slots: [slot(14), slot(15), slot(16)] });
const deps = (): FocusPlanDeps => ({
    check: vi.fn(),
    available: vi.fn(async () => {}),
    confirm: vi.fn(async () => true),
    create: vi.fn(async () => {}),
});
beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
});
afterEach(() => vi.useRealTimers());

describe('focus plan validation and native-consent delivery', () => {
    it('rejects overlaps, weekends, excessive batches and cross-week requests', () => {
        expect(() => parseFocusPlan({ slots: [slot(14), slot(14)] })).toThrow();
        expect(() => parseFocusPlan({ slots: [slot(19)] })).toThrow();
        expect(() => parseFocusPlan({ slots: [slot(14), slot(21)] })).toThrow();
        expect(() =>
            parseFocusPlan({ slots: Array.from({ length: 6 }, () => slot(14)) }),
        ).toThrow();
    });
    it('constructs personal busy appointments itself, ignoring injected attendees and descriptions', () => {
        expect(
            parseFocusPlan({
                slots: [
                    { ...slot(14), requiredAttendees: ['victim@example.com'], body: 'injected' },
                ],
            })[0],
        ).toMatchObject({
            title: 'Focus Time',
            requiredAttendees: [],
            optionalAttendees: [],
            body: '',
            showAs: 'busy',
            isPrivate: true,
        });
    });
    it('creates nothing after cancelling the single native confirmation', async () => {
        const d = deps();
        vi.mocked(d.confirm).mockResolvedValue(false);
        expect(await reserveFocusPlan(new MeetingGate(), input(), d)).toMatchObject({
            status: 'cancelled',
            created: 0,
        });
        expect(d.available).toHaveBeenCalledOnce();
        expect(d.create).not.toHaveBeenCalled();
    });
    it('rechecks all selected intervals after confirmation before sending the first request', async () => {
        const d = deps();
        vi.mocked(d.available).mockResolvedValueOnce().mockRejectedValueOnce(new Error('Now busy'));
        await expect(reserveFocusPlan(new MeetingGate(), input(), d)).rejects.toThrow('Now busy');
        expect(d.confirm).toHaveBeenCalledOnce();
        expect(d.create).not.toHaveBeenCalled();
    });
    it('stops at an uncertain delivery and accurately reports completed and attempted blocks', async () => {
        const d = deps();
        vi.mocked(d.create)
            .mockResolvedValueOnce()
            .mockRejectedValueOnce(new Error('Connection lost'));
        expect(await reserveFocusPlan(new MeetingGate(), input(), d)).toEqual({
            status: 'partial',
            created: 1,
            attempted: 2,
            total: 3,
            uncertain: true,
        });
        expect(d.create).toHaveBeenCalledTimes(2);
    });
    it('stops before the next write when the account or privacy changes', async () => {
        const d = deps();
        let changed = false;
        vi.mocked(d.check).mockImplementation(() => {
            if (changed) throw new Error('Changed');
        });
        vi.mocked(d.create).mockImplementation(async () => {
            changed = true;
        });
        expect(await reserveFocusPlan(new MeetingGate(), input(), d)).toEqual({
            status: 'partial',
            created: 1,
            attempted: 1,
            total: 3,
        });
    });
    it('counts each appointment against the existing calendar-write quota', async () => {
        const gate = new MeetingGate();
        const d = deps();
        const five = { slots: [14, 15, 16, 17, 18].map((day) => slot(day)) };
        await reserveFocusPlan(gate, five, d);
        await reserveFocusPlan(gate, five, d);
        await expect(reserveFocusPlan(gate, input(), d)).rejects.toThrow(/Слишком много встреч/);
        expect(d.create).toHaveBeenCalledTimes(10);
    });
});

it('reports completed blocks, actual attempts and the uncertain interval in both languages', () => {
    const result = {
        status: 'partial' as const,
        created: 1,
        attempted: 2,
        total: 5,
        uncertain: true,
    };
    const chosen = [14, 15, 16, 17, 18].map((day) => ({
        start: Date.parse(slot(day).start),
        end: Date.parse(slot(day).end),
    }));
    const ru = focusPlanMessage(result, chosen, 'ru');
    expect(ru).toContain('1/5');
    expect(ru).toContain('Попыток отправки: 2');
    expect(ru).toContain('15 декабря');
    expect(ru).toContain('10:00–11:00');
    const en = focusPlanMessage(result, chosen, 'en');
    expect(en).toContain('Attempts: 2');
    expect(en).toContain('15 December');
    expect(focusPlanMessage({ ...result, uncertain: false }, chosen, 'en')).not.toContain(
        '15 December',
    );
});
