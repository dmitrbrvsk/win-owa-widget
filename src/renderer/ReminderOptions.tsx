import { useState } from 'react';

import { type ReminderSound, SOUND_OPTIONS } from '../shared/reminderOptions';
import { type AppSettings } from '../shared/types';

import { playReminderSound } from './reminderSound';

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
            <div className='setting-row'>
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
        </>
    );
}
