import { useState } from 'react';

import { type FileAction, type FileResult, type MeetingFile } from '../shared/calendar-types';
import { type Lang } from '../shared/i18n';

import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';

export function MeetingFiles({
    id,
    files,
    lang,
}: {
    id: string;
    files: MeetingFile[];
    lang: Lang;
}) {
    return (
        <AttachmentList
            files={files}
            lang={lang}
            load={(action, file) => api.meetingFiles(id, action, file)}
        />
    );
}

export function AttachmentList({
    files,
    lang,
    load,
}: {
    files: MeetingFile[];
    lang: Lang;
    load: (action: FileAction, file?: string) => Promise<FileResult>;
}) {
    const ru = lang === 'ru';
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState('');
    const [preview, setPreview] = useState<FileResult & { id: string }>();
    async function run(action: FileAction, file?: MeetingFile) {
        if (action === 'preview' && preview?.id === file?.id) {
            setStatus('');
            setPreview(undefined);
            return;
        }
        setStatus('');
        setBusy(true);
        try {
            const result = await load(action, file?.id);
            if (action === 'preview' && file) {
                setPreview({ ...result, id: file.id });
                if (result.text === undefined && !result.image)
                    setStatus(ru ? 'Для просмотра сохраните файл' : 'Save the file to view it');
            }
            if (result.saved !== undefined)
                setStatus(
                    (ru ? 'Сохранено файлов — ' : 'Files saved — ') +
                        result.saved +
                        (result.failed
                            ? (ru ? ' · Не удалось — ' : ' · Failed — ') + result.failed
                            : ''),
                );
        } catch (error) {
            setStatus(ipcMessage(error));
        } finally {
            setBusy(false);
        }
    }
    return (
        <section className='meeting-files'>
            <div className='row'>
                <strong className='grow'>
                    {ru ? 'Вложения' : 'Attachments'} · {files.length}
                </strong>
                {files.length > 1 && (
                    <button
                        type='button'
                        className='btn compact'
                        disabled={busy}
                        onClick={() => {
                            void run('all');
                        }}
                    >
                        {ru ? 'Сохранить все' : 'Save all'}
                    </button>
                )}
            </div>
            {files.map((file) => (
                <div key={file.id}>
                    <div className='row'>
                        <button
                            type='button'
                            disabled={busy}
                            className='file-open'
                            title={file.name}
                            aria-label={(ru ? 'Просмотр ' : 'Preview ') + file.name}
                            aria-expanded={preview?.id === file.id}
                            onClick={() => {
                                void run('preview', file);
                            }}
                        >
                            <Icon name='paperclip' size={14} />
                            <span className='nowrap'>{file.name}</span>
                        </button>
                        <span className='hint'>
                            {Math.ceil(file.size / 1024)} {ru ? 'КБ' : 'KB'}
                        </span>
                        <button
                            type='button'
                            disabled={busy}
                            className='btn compact'
                            aria-label={(ru ? 'Сохранить ' : 'Save ') + file.name}
                            onClick={() => {
                                void run('save', file);
                            }}
                        >
                            {ru ? 'Сохранить' : 'Save'}
                        </button>
                    </div>
                    {preview?.id === file.id &&
                        (preview.image ? (
                            <img src={preview.image} alt={file.name} />
                        ) : preview.text === undefined ? null : (
                            <pre>{preview.text}</pre>
                        ))}
                </div>
            ))}
            <div role='status' className='hint'>
                {busy ? (ru ? 'Загрузка…' : 'Loading…') : status}
            </div>
        </section>
    );
}
