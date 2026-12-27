import { Fragment, useState } from 'react';

import { type Snapshot } from '../shared/types';

import { AccountPicker } from './account-controls';
import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';
import { CLASSIC_FOLDER } from './use-mail-list';

/** Keyed by the visit of a folder, so that choosing one clears what was typed before. */
function MailSearch({
    all,
    locked,
    en,
    onQuery,
}: {
    all: boolean;
    locked: boolean;
    en: boolean;
    onQuery: (query: string, all: boolean) => void;
}) {
    const [input, setInput] = useState('');
    const placeholder = all
        ? en
            ? 'Search all folders'
            : 'Поиск во всех папках'
        : en
          ? 'Search this folder'
          : 'Поиск в папке';
    return (
        <form
            className='mail-search'
            onSubmit={(e) => {
                e.preventDefault();
                onQuery(input.trim(), all);
            }}
        >
            <input
                className='field'
                type='search'
                maxLength={200}
                disabled={locked}
                placeholder={placeholder}
                aria-label={en ? 'Search mail' : 'Поиск почты'}
                value={input}
                onChange={(e) => {
                    setInput(e.target.value);
                    if (!e.target.value) onQuery('', all);
                }}
            />
            <button
                className='icon-btn'
                type='submit'
                disabled={locked}
                aria-label={en ? 'Search' : 'Найти'}
            >
                <Icon name='search' />
            </button>
            <label className='mail-scope'>
                <input
                    type='checkbox'
                    checked={all}
                    disabled={locked}
                    onChange={(e) => onQuery(input.trim(), e.target.checked)}
                />
                {en ? 'All folders' : 'Все папки'}
            </label>
        </form>
    );
}

export function MailToolbar({
    snap,
    en,
    composing,
    loading,
    folder,
    visit,
    all,
    onQuery,
    onRefresh,
    onNew,
}: {
    snap: Snapshot;
    en: boolean;
    composing: boolean;
    loading: boolean;
    folder: string;
    visit: number;
    all: boolean;
    onQuery: (query: string, all: boolean) => void;
    onRefresh: () => void;
    onNew: () => void;
}) {
    const [error, setError] = useState('');
    return (
        <Fragment>
            <header className='mail-toolbar'>
                <h1>
                    <Icon name='mail' /> {en ? 'Mail' : 'Почта'}
                </h1>
                <AccountPicker snap={snap} fixed={composing} />
                {folder !== CLASSIC_FOLDER && (
                    <MailSearch
                        key={visit}
                        all={all}
                        locked={composing}
                        en={en}
                        onQuery={onQuery}
                    />
                )}
                <div className='mail-actions'>
                    <button
                        type='button'
                        className='btn'
                        onClick={() => {
                            void api.openCalendar().catch((e) => setError(ipcMessage(e)));
                        }}
                    >
                        {en ? 'Calendar' : 'Календарь'}
                    </button>
                    <button
                        type='button'
                        className='btn'
                        onClick={onRefresh}
                        disabled={composing || loading}
                    >
                        {en ? 'Refresh' : 'Обновить'}
                    </button>
                    <button
                        type='button'
                        className='btn primary'
                        disabled={composing}
                        onClick={onNew}
                    >
                        {en ? 'New email' : 'Написать'}
                    </button>
                </div>
            </header>
            {error && (
                <p className='msg bad' role='alert'>
                    {error}
                </p>
            )}
        </Fragment>
    );
}
