import { type Dict, type Lang } from '../shared/i18n';
import { type PopupToolbarSettings } from '../shared/popup-toolbar';

export function Switch({
    checked,
    onChange,
    label,
    disabled,
}: {
    checked: boolean;
    onChange: (v: boolean) => void;
    label: string;
    disabled?: boolean;
}) {
    return (
        <button
            type='button'
            role='switch'
            aria-checked={checked}
            aria-label={label}
            className='switch'
            disabled={disabled}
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
        <div role='group' aria-labelledby='toolbar-settings-title'>
            <h3 id='toolbar-settings-title' className='setting-group-title'>
                {lang === 'ru' ? 'Кнопки панели' : 'Toolbar buttons'}
            </h3>
            {toolbarButtons.map(([key, label]) => (
                <div className='setting-row' key={key} data-setting={label}>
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
    );
}
