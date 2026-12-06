import * as React from 'react';

import { type Dict, type Lang } from '../shared/i18n';
import { type PopupToolbarSettings } from '../shared/popupToolbar';

export function Switch({
    checked,
    onChange,
    label,
}: {
    checked: boolean;
    onChange: (v: boolean) => void;
    label: string;
}) {
    return (
        <button
            type='button'
            role='switch'
            aria-checked={checked}
            aria-label={label}
            className='switch'
            onClick={() => onChange(!checked)}
        />
    );
}

export function ToolbarSettings({
    settings,
    onChange,
    t,
    lang,
}: {
    settings: PopupToolbarSettings;
    onChange: (key: keyof PopupToolbarSettings, value: boolean) => void;
    t: Dict;
    lang: Lang;
}) {
    const toolbarButtons = [
        ['showSearchButton', t.search],
        ['showCreateMeetingButton', t.createMeeting],
        ['showRefreshButton', t.refresh],
        ['showFindTimeButton', t.findTime],
        ['showStatsButton', t.statsTitle],
    ] as const;
    return (
        <React.Fragment>
            <h2>{lang === 'ru' ? 'Кнопки панели' : 'Toolbar buttons'}</h2>
            <div className='card'>
                {toolbarButtons.map(([key, label]) => (
                    <div className='setting-row' key={key}>
                        <div className='label'>{label}</div>
                        <Switch
                            checked={settings[key]}
                            onChange={(value) => onChange(key, value)}
                            label={
                                lang === 'ru'
                                    ? `Показывать кнопку «${label}»`
                                    : `Show the ${label} button`
                            }
                        />
                    </div>
                ))}
            </div>
        </React.Fragment>
    );
}
