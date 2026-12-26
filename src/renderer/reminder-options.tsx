import { useState } from 'react';

import {
    POSITIONS,
    type ReminderPosition,
    type ReminderSound,
    SOUND_OPTIONS,
} from '../shared/reminder-options';
import { type AppSettings } from '../shared/types';

import { playReminderSound } from './reminder-sound';

const names = {
    ru: [
        'По умолчанию',
        'Без звука',
        'Колокольчик',
        'Капля',
        'Стекло',
        'Импульс',
        'Мягкий',
        'Искра',
    ],
    en: ['Default', 'Silent', 'Bell', 'Drop', 'Glass', 'Pulse', 'Soft', 'Spark'],
};

const positions = {
    ru: [
        'Сверху слева',
        'Сверху по центру',
        'Сверху справа',
        'Снизу слева',
        'Снизу по центру',
        'Снизу справа',
    ],
    en: ['Top left', 'Top center', 'Top right', 'Bottom left', 'Bottom center', 'Bottom right'],
};

export function ReminderOptions({
    settings,
    save,
    lang,
}: {
    settings: AppSettings;
    save: (settings: AppSettings) => void;
    lang: 'ru' | 'en';
}) {
    const [failed, setFailed] = useState(false);
    const sound = settings.reminderSound ?? 'default';
    const ru = lang === 'ru';
    const label = ru ? 'Звук напоминания' : 'Reminder sound';
    const custom = sound !== 'default' && sound !== 'silent';
    const preview = () => {
        setFailed(false);
        void playReminderSound(sound).catch(() => setFailed(true));
    };
    return (
        <>
            <div
                data-setting={label}
                data-keywords={[
                    'звук напоминания уведомления сигнал мелодия без звука прослушать reminder sound mute silent tone preview bell',
                    ...names.ru,
                    ...names.en,
                ].join(' ')}
                className='setting-row'
            >
                <div className='label'>
                    <div>{label}</div>
                    <div className='hint'>
                        {ru
                            ? 'Выбранный сигнал звучит в окне приложения. Уведомления Windows используют системный звук. «Без звука» отключает оба.'
                            : 'Tones play in the app window. Windows notifications use the system sound. Silent mutes both.'}
                    </div>
                    {failed && (
                        <div role='alert'>
                            {ru ? 'Не удалось воспроизвести звук' : 'Cannot play sound'}
                        </div>
                    )}
                </div>
                <div>
                    <select
                        className='field'
                        aria-label={label}
                        value={sound}
                        onChange={(e) => {
                            setFailed(false);
                            save({ ...settings, reminderSound: e.target.value as ReminderSound });
                        }}
                    >
                        {SOUND_OPTIONS.map((key, i) => (
                            <option key={key} value={key}>
                                {names[lang][i]}
                            </option>
                        ))}
                    </select>
                    {custom && (
                        <button
                            className='btn compact'
                            style={{ display: 'block', marginTop: 4 }}
                            type='button'
                            onClick={preview}
                        >
                            {ru ? 'Прослушать' : 'Preview'}
                        </button>
                    )}
                </div>
            </div>
            <label
                data-setting={ru ? 'Положение окна напоминания' : 'Reminder window position'}
                data-keywords={[
                    'уведомления позиция расположение место окно экран reminder position notification location screen',
                    ...positions.ru,
                    ...positions.en,
                ].join(' ')}
                className='setting-row'
            >
                <span className='label'>
                    {ru ? 'Положение окна напоминания' : 'Reminder window position'}
                    <span className='hint' style={{ display: 'block' }}>
                        {ru
                            ? 'Для окна приложения на экране с курсором'
                            : 'For the app window on the screen with the pointer'}
                    </span>
                </span>
                <select
                    className='field'
                    aria-label={ru ? 'Положение окна напоминания' : 'Reminder window position'}
                    value={settings.reminderPosition ?? 'bottom-right'}
                    onChange={(e) =>
                        save({ ...settings, reminderPosition: e.target.value as ReminderPosition })
                    }
                >
                    {POSITIONS.map((key, i) => (
                        <option key={key} value={key}>
                            {positions[lang][i]}
                        </option>
                    ))}
                </select>
            </label>
        </>
    );
}
