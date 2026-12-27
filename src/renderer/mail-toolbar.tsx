import { Fragment, useState } from 'react';

import { MAIL_FILTERS, type MailFilter } from '../shared/mail';
import { type Snapshot } from '../shared/types';

import { AccountPicker } from './account-controls';
import { api } from './api';
import { ipcMessage } from './hooks';
import { Icon } from './icons';
import { AutoReplyButton } from './mail-auto-reply';
import { CLASSIC_FOLDER } from './use-mail-list';

const filterNames: Record<MailFilter, [string, string]> = {
    all: ['Все письма', 'All mail'],
    unread: ['Непрочитанные', 'Unread'],
    attachments: ['С вложениями', 'With attachments'],
    flagged: ['С флагом', 'Flagged'],
};

interface SearchProps {
    all: boolean;
    filter: MailFilter;
    locked: boolean;
    searching: boolean;
    en: boolean;
    onQuery: (query: string, all: boolean) => void;
    onFilter: (filter: MailFilter) => void;
}

/** Keyed by the visit of a folder, so that choosing one clears what was typed before. */
function MailSearch({ all, filter, locked, searching, en, onQuery, onFilter }: SearchProps) {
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
            <select
                className='field mail-filter'
                aria-label={en ? 'Show' : 'Показывать'}
                value={filter}
                disabled={locked || searching}
                onChange={(e) => onFilter(e.target.value as MailFilter)}
            >
                {MAIL_FILTERS.map((value) => (
                    <option key={value} value={value}>
                        {filterNames[value][en ? 1 : 0]}
                    </option>
                ))}
            </select>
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
    filter,
    searching,
    onQuery,
    onFilter,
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
    filter: MailFilter;
    searching: boolean;
    onQuery: (query: string, all: boolean) => void;
    onFilter: (filter: MailFilter) => void;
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
                        filter={filter}
                        locked={composing}
                        searching={searching}
                        en={en}
                        onQuery={onQuery}
                        onFilter={onFilter}
                    />
                )}
                <div className='mail-actions'>
                    <AutoReplyButton
                        key={snap.participantGroups.account}
                        account={snap.participantGroups.account}
                        en={en}
                    />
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
