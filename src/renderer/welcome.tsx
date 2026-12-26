// The tour can be replayed. Only the first run offers to save optional preferences.
import { useCallback, useEffect, useState } from 'react';

import { type Dict } from '../shared/i18n';
import { type Snapshot } from '../shared/types';

import { api } from './api';
import { ipcMessage, useI18n } from './hooks';
import { Icon } from './icons';
import { PrivacyChoices } from './privacy-choices';

interface Step {
    icon: string;
    title: string;
    body: string;
    points: string[];
}

function steps(t: Dict): Step[] {
    return [
        {
            icon: 'calendar',
            title: t.welcome1Title,
            body: t.welcome1Body,
            points: [t.welcome1A, t.welcome1B, t.welcome1C],
        },
        {
            icon: 'person',
            title: t.welcome2Title,
            body: t.welcome2Body,
            points: [t.welcome2A, t.welcome2B, t.welcome2C],
        },
        {
            icon: 'clock',
            title: t.welcome3Title,
            body: t.welcome3Body,
            points: [t.welcome3A, t.welcome3B, t.welcome3C],
        },
        {
            icon: 'bell',
            title: t.welcome4Title,
            body: t.welcome4Body,
            points: [t.welcome4A, t.welcome4B, t.welcome4C],
        },
    ];
}

export function Welcome({ snap }: { snap: Snapshot }) {
    const { t, lang } = useI18n(snap);
    const [first] = useState(!snap.settings.welcomeDone);
    const [choices, setChoices] = useState({
        launchAtLogin: snap.settings.launchAtLogin,
        checkUpdates: snap.updateNotice?.enabled ?? false,
    });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const all = steps(t);
    if (first)
        all.push({
            icon: 'lock',
            title: lang === 'ru' ? 'Автозапуск и обновления' : 'Startup and updates',
            body:
                lang === 'ru'
                    ? 'Выберите, что включить. Позже это можно изменить в настройках.'
                    : 'Choose what to enable. You can change either option in Settings.',
            points: [],
        });
    const [at, setAt] = useState(0);
    const last = at === all.length - 1;
    const step = all[at];
    // The settings are what comes next only while there is nothing to connect to yet.
    const needsSetup = !snap.settings.account.serverUrl || !snap.settings.welcomeDone;

    const finish = useCallback(
        (save: boolean) => {
            setBusy(true);
            setError('');
            void api
                .finishWelcome(save && needsSetup, save && first ? choices : undefined)
                .catch((e) => setError(ipcMessage(e)))
                .finally(() => setBusy(false));
        },
        [choices, first, needsSetup],
    );

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'ArrowRight' && !last) setAt((n) => n + 1);
            else if (e.key === 'ArrowLeft' && at > 0) setAt((n) => n - 1);
            else if (e.key === 'Escape') finish(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [at, last, finish]);

    return (
        <div className='welcome'>
            <div className='wc-top'>
                <button
                    type='button'
                    className='icon-btn'
                    aria-label={t.close}
                    title={t.close}
                    onClick={() => finish(false)}
                >
                    <Icon name='x' size={16} />
                </button>
            </div>

            <div className='wc-body'>
                <div className='wc-icon' aria-hidden='true'>
                    <Icon name={step.icon} size={30} />
                </div>
                <h1>{step.title}</h1>
                <p className='wc-lead'>{step.body}</p>
                {first && last ? (
                    <PrivacyChoices lang={lang} t={t} choices={choices} onChange={setChoices} />
                ) : (
                    <ul className='wc-points'>
                        {step.points.map((p) => (
                            <li key={p}>
                                <span className='wc-tick' aria-hidden='true'>
                                    <Icon name='check' size={14} />
                                </span>
                                <span>{p}</span>
                            </li>
                        ))}
                    </ul>
                )}
                {error && <div role='alert'>{error}</div>}
            </div>

            <div className='wc-foot'>
                <button type='button' className='btn compact' onClick={() => finish(false)}>
                    {t.welcomeSkip}
                </button>
                <div
                    className='wc-dots'
                    role='group'
                    aria-label={t.welcomeStep(at + 1, all.length)}
                >
                    {all.map((s, i) => (
                        <button
                            type='button'
                            key={s.title}
                            className={`wc-dot${i === at ? ' on' : ''}`}
                            aria-label={t.welcomeStep(i + 1, all.length)}
                            aria-current={i === at}
                            onClick={() => setAt(i)}
                        />
                    ))}
                </div>
                <div className='row' style={{ gap: 8 }}>
                    {at > 0 && (
                        <button type='button' className='btn compact' onClick={() => setAt(at - 1)}>
                            {t.welcomeBack}
                        </button>
                    )}
                    {last ? (
                        <button
                            type='button'
                            className='btn primary'
                            disabled={busy}
                            onClick={() => finish(true)}
                        >
                            {first
                                ? lang === 'ru'
                                    ? 'Сохранить и продолжить'
                                    : 'Save and continue'
                                : needsSetup
                                  ? t.welcomeToSettings
                                  : t.welcomeDone}
                        </button>
                    ) : (
                        <button type='button' className='btn primary' onClick={() => setAt(at + 1)}>
                            {t.welcomeNext}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
