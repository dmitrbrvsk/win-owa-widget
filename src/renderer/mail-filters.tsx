import { Fragment, useState } from 'react';

import { type MailFolderView } from '../shared/mail';

import { Icon } from './icons';

export function MailFilters({
    folder,
    choices,
    all,
    locked,
    en,
    onFolder,
    onQuery,
}: {
    folder: string;
    choices: MailFolderView[];
    all: boolean;
    locked: boolean;
    en: boolean;
    onFolder: (id: string) => void;
    onQuery: (query: string, all: boolean) => void;
}) {
    const [input, setInput] = useState('');
    const classic = folder === ':ews';
    return (
        <Fragment>
            <select
                className='field'
                disabled={locked}
                aria-label={en ? 'Folder' : 'Папка'}
                value={folder}
                onChange={(e) => {
                    onFolder(e.target.value);
                    setInput('');
                }}
            >
                {choices.map((f) => (
                    <option key={f.id} value={f.id}>
                        {f.name || (en ? 'Unnamed folder' : 'Папка без названия')}
                        {f.unread ? ` (${f.unread})` : ''}
                    </option>
                ))}
                <option value=':ews'>
                    {en ? 'Inbox · individual messages (EWS)' : 'Входящие · по письмам (EWS)'}
                </option>
            </select>
            {!classic && (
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
                        placeholder={
                            all
                                ? en
                                    ? 'Search all folders'
                                    : 'Поиск во всех папках'
                                : en
                                  ? 'Search this folder'
                                  : 'Поиск в папке'
                        }
                        aria-label={en ? 'Search mail' : 'Поиск почты'}
                        value={input}
                        onChange={(e) => {
                            setInput(e.target.value);
                            if (!e.target.value) {
                                onQuery('', all);
                            }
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
                            onChange={(e) => {
                                onQuery(input.trim(), e.target.checked);
                            }}
                        />
                        {en ? 'All folders' : 'Все папки'}
                    </label>
                </form>
            )}
        </Fragment>
    );
}
