import { useEffect, useState } from 'react';

import { type MeetingTemplate, type MeetingTemplateInput } from '../shared/meeting-templates';
import { type Snapshot } from '../shared/types';

import { api, isBrowserDemo } from './api';
import { ipcMessage, useI18n } from './hooks';

export function MeetingTemplates({
    snap,
    getDraft,
    onApply,
}: {
    snap: Snapshot;
    getDraft: (name: string) => MeetingTemplateInput | null;
    onApply: (template: MeetingTemplate) => void;
}) {
    const { lang } = useI18n(snap);
    const ru = lang === 'ru';
    const { account } = snap.participantGroups;
    const [templates, setTemplates] = useState<MeetingTemplate[]>([]);
    const [selected, setSelected] = useState('');
    const [name, setName] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const demoLocale = isBrowserDemo ? lang : undefined;
    useEffect(() => {
        let alive = true;
        void api
            .getMeetingTemplates(account)
            .then((list) => {
                if (alive) setTemplates(list);
            })
            .catch((e) => {
                if (alive) setError(ipcMessage(e));
            });
        return () => {
            alive = false;
        };
    }, [account, demoLocale]);
    const current = templates.find((t) => t.id === selected);
    const save = async () => {
        const draft = getDraft(name.trim());
        if (!draft) return;
        setBusy(true);
        setError('');
        try {
            const list = await api.saveMeetingTemplate(account, draft);
            setTemplates(list);
            setSelected(list.at(-1)?.id ?? '');
            setName('');
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    };
    const remove = async () => {
        if (!current) return;
        setBusy(true);
        setError('');
        try {
            setTemplates(await api.deleteMeetingTemplate(account, current.id));
            setSelected('');
        } catch (e) {
            setError(ipcMessage(e));
        } finally {
            setBusy(false);
        }
    };
    return (
        <details className='productivity-card template-card'>
            <summary>
                {ru ? 'Шаблоны встреч' : 'Meeting templates'} ({templates.length})
            </summary>
            <div className='action-row'>
                <select
                    className='field grow'
                    value={selected}
                    onChange={(e) => setSelected(e.target.value)}
                    aria-label={ru ? 'Выбор шаблона' : 'Select template'}
                    disabled={busy}
                >
                    <option value=''>{ru ? 'Выберите шаблон' : 'Choose template'}</option>
                    {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                            {t.name} · {t.duration} min
                        </option>
                    ))}
                </select>
                <button
                    type='button'
                    className='btn compact'
                    disabled={!current || busy}
                    onClick={() => current && onApply(current)}
                >
                    {ru ? 'Применить' : 'Apply'}
                </button>
                <button
                    type='button'
                    className='btn compact'
                    disabled={!current || busy}
                    onClick={() => {
                        void remove();
                    }}
                >
                    {ru ? 'Удалить' : 'Delete'}
                </button>
            </div>
            <div className='action-row'>
                <input
                    className='field grow'
                    value={name}
                    maxLength={80}
                    placeholder={ru ? 'Название нового шаблона' : 'New template name'}
                    aria-label={ru ? 'Название шаблона' : 'Template name'}
                    onChange={(e) => setName(e.target.value)}
                />
                <button
                    type='button'
                    className='btn compact'
                    disabled={!name.trim() || busy}
                    onClick={() => {
                        void save();
                    }}
                >
                    {ru ? 'Сохранить форму' : 'Save form'}
                </button>
            </div>
            <span className='hint'>
                {ru
                    ? 'Сохраняются тема, длительность, участники, место и описание. Дата и повторения не сохраняются.'
                    : 'Saves subject, duration, attendees, location and description. Date and recurrence are not saved.'}
            </span>
            {error && (
                <div className='msg bad' role='alert'>
                    {error}
                </div>
            )}
        </details>
    );
}
