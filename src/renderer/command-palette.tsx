import { useEffect, useRef, useState } from 'react';

import { calendarDateValue } from '../shared/calendar';
import { addDays, displayTitle, startOfDay } from '../shared/events';
import { joinChoice } from '../shared/hotkeys';
import { hasSchedule, type ParsedMeeting, parseMeetingText } from '../shared/meeting-text';
import { canSuggestFocus, focusPrefill, focusSlot } from '../shared/productivity';
import { searchEvents } from '../shared/search';
import { type CalendarEvent, type Snapshot } from '../shared/types';

import { useCalendarEvents } from './account-controls';
import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { Icon } from './icons';
import { TextMeeting } from './text-meeting';

const workdayOf = (snap: Snapshot) => ({
    startHour: snap.settings.workdayStartHour,
    endHour: snap.settings.workdayEndHour,
});

interface Command {
    id: string;
    label: string;
    run: () => Promise<void> | void;
}

interface PaletteProps {
    snap: Snapshot;
    now: Date;
    onClose: () => void;
    onError: (error: string) => void;
    onEvent: (event: CalendarEvent) => void;
}

export function CommandPalette(props: PaletteProps) {
    const { primaryAccountId, participantGroups, accounts } = props.snap;
    const revision = accounts?.find((a) => a.id === primaryAccountId)?.ownerRevision;
    // Reset the query as well as its results. Remounting only the guest lookup would
    // submit names from the previous mailbox to the new account's directory.
    const owner = JSON.stringify([primaryAccountId, participantGroups.account, revision]);
    return <Palette key={owner} {...props} />;
}

function Palette({ snap, now, onClose, onError, onEvent }: PaletteProps) {
    const { t, lang } = useI18n(snap);
    const shownEvents = useCalendarEvents(snap);
    const ru = lang === 'ru';
    const [query, setQuery] = useState('');
    const [parsed, setParsed] = useState<ParsedMeeting>();
    const [problem, setProblem] = useState('');
    const [active, setActive] = useState(0);
    const dialog = useRef<HTMLDialogElement>(null);
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        dialog.current?.showModal();
        input.current?.focus();
    }, []);
    const join = joinChoice(snap.events, now);
    const focus = canSuggestFocus(
        startOfDay(now),
        now,
        snap.sync,
        snap.demo,
        snap.settings.syncIntervalMinutes,
    )
        ? focusSlot(snap.events, startOfDay(now), workdayOf(snap), now, 90)
        : undefined;
    const commands: Command[] = [
        { id: 'create', label: t.createMeeting, run: () => api.openCreateMeeting() },
        { id: 'calendar', label: t.calendarTitle, run: () => api.openCalendar() },
        {
            id: 'tomorrow',
            label: ru ? 'Расписание на завтра' : 'Tomorrow’s schedule',
            run: () => api.openCalendar({ day: calendarDateValue(addDays(now, 1)) }),
        },
        { id: 'availability', label: t.findTime, run: () => api.openAvailability() },
        { id: 'stats', label: t.statsTitle, run: () => api.openStats() },
        { id: 'refresh', label: t.refresh, run: () => api.syncNow() },
        { id: 'privacy', label: t.privacyOn, run: () => api.setPrivacyMode(true) },
        { id: 'settings', label: t.settings, run: () => api.openSettings() },
    ];
    if (focus)
        commands.unshift({
            id: 'focus',
            label: ru ? 'Забронировать Focus Time' : 'Reserve Focus Time',
            run: () => api.openCreateMeeting(focusPrefill(focus, 'Focus Time')),
        });
    if (join.kind === 'join')
        commands.unshift({ id: 'join', label: t.hotkeyJoin, run: () => api.openUrl(join.url) });
    if (join.kind === 'choose')
        commands.unshift(
            ...join.events.map((e) => ({
                id: `join-${e.id}`,
                label: `${t.join}: ${displayTitle(e)}`,
                run: () => onEvent(e),
            })),
        );
    const q = query.trim().toLocaleLowerCase();
    const options = [
        ...commands.filter((c) => c.label.toLocaleLowerCase().includes(q)),
        ...(q
            ? searchEvents(shownEvents, q, now)
                  .slice(0, 12)
                  .map((e) => ({
                      id: `event-${e.id}`,
                      label: displayTitle(e),
                      run: () => onEvent(e),
                  }))
            : []),
    ];
    if (
        hasSchedule(q) &&
        !snap.settings.privacyMode &&
        commands.every((c) => c.label.toLowerCase() !== q)
    ) {
        options.unshift({
            id: 'text',
            label: ru ? 'Создать из текста…' : 'Create from text…',
            run: () => {},
        });
    }
    const index = Math.min(active, Math.max(0, options.length - 1));
    const execute = (command: Command) => {
        if (command.id === 'text') {
            try {
                const result = parseMeetingText(query, new Date(), ru);
                if (!result)
                    throw new Error(ru ? 'Укажите дату и время' : 'Specify a date and time');
                setParsed(result);
            } catch (e) {
                setProblem(ipcMessage(e));
            }
            return;
        }
        onClose();
        void Promise.resolve()
            .then(command.run)
            .catch((e) => onError(ipcMessage(e)));
    };
    return (
        <dialog
            ref={dialog}
            className='command-palette'
            aria-label={t.hotkeyPalette}
            onCancel={onClose}
        >
            <div className='row'>
                <input
                    ref={input}
                    onKeyDown={(e) => {
                        if (parsed) return;
                        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                            e.preventDefault();
                            if (options.length)
                                setActive(
                                    (index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) %
                                        options.length,
                                );
                        } else if (
                            e.key === 'Enter' &&
                            options[index] &&
                            e.target === input.current
                        ) {
                            e.preventDefault();
                            execute(options[index]);
                        }
                    }}
                    value={query}
                    onChange={(e) => {
                        setParsed(undefined);
                        setProblem('');
                        setQuery(e.target.value);
                        setActive(0);
                    }}
                    className='field grow'
                    placeholder={ru ? 'Найти встречу или команду…' : 'Find a meeting or command…'}
                    aria-label={t.hotkeyPalette}
                />
                <button type='button' className='icon-btn' aria-label={t.close} onClick={onClose}>
                    <Icon name='x' />
                </button>
            </div>
            {problem && <div role='alert'>{problem}</div>}
            {parsed && !snap.settings.privacyMode ? (
                <TextMeeting parsed={parsed} snap={snap} ru={ru} close={onClose} />
            ) : (
                <div className='palette-results'>
                    {options.map((command, i) => (
                        <button
                            type='button'
                            className={`palette-option${i === index ? ' active' : ''}`}
                            key={command.id}
                            onMouseEnter={() => setActive(i)}
                            onClick={() => execute(command)}
                        >
                            {command.label}
                        </button>
                    ))}
                    {!options.length && (
                        <span className='hint'>{ru ? 'Ничего не найдено' : 'No results'}</span>
                    )}
                </div>
            )}
            <span className='hint'>{paletteHint(ru, !!parsed, query)}</span>
        </dialog>
    );
}

function paletteHint(ru: boolean, parsed: boolean, query: string) {
    if (parsed) return ru ? 'Исправьте текст для нового поиска' : 'Edit text to try again';
    if (query) return '↑ ↓ · Enter · Esc';
    return ru
        ? 'Например, завтра в 15:00 встреча с Ивановым на 45 минут'
        : 'Try tomorrow at 15:00 review with Alex for 45 min';
}
