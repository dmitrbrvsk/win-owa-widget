import * as React from 'react';

import { emailKey } from '../shared/email';

import { Icon } from './icons';
import { type Props, usePeopleField } from './use-people-field';

const initials = (name: string) =>
    name
        .split(/[\s@.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase())
        .join('');

/** Recipients as chips: type an address or a name, pick a suggestion, or paste a whole list. */
export function PeopleField(props: Props) {
    const {
        shownError,
        inputRef,
        values,
        names,
        disabled,
        t,
        onRemove,
        draft,
        label,
        open,
        listId,
        active,
        onChange,
        onKeyDown,
        onPaste,
        setFocused,
        onDraft,
        commit,
        items,
        pick,
        setActive,
        searching,
    } = usePeopleField(props);
    return (
        <div className='people'>
            <div
                className={`chips-field${shownError ? ' bad' : ''}`}
                role='presentation'
                onMouseDown={(e) => {
                    if (e.target === e.currentTarget) {
                        e.preventDefault();
                        inputRef.current?.focus();
                    }
                }}
            >
                {values.map((email) => (
                    <span
                        key={email}
                        className='chip'
                        title={
                            names[emailKey(email)] ? `${names[emailKey(email)]} <${email}>` : email
                        }
                    >
                        <span className='nowrap'>{email}</span>
                        {!disabled && (
                            <button
                                type='button'
                                aria-label={t.peopleRemove(email)}
                                title={t.peopleRemove(email)}
                                onClick={() => onRemove(email)}
                                tabIndex={-1}
                            >
                                <Icon name='x' size={12} />
                            </button>
                        )}
                    </span>
                ))}
                <input
                    ref={inputRef}
                    value={draft}
                    disabled={disabled}
                    maxLength={320}
                    placeholder={values.length ? '' : t.peoplePlaceholder}
                    aria-label={label}
                    role='combobox'
                    aria-expanded={open}
                    aria-controls={listId}
                    aria-autocomplete='list'
                    aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
                    autoComplete='off'
                    spellCheck={false}
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={onKeyDown}
                    onPaste={onPaste}
                    onFocus={() => setFocused(true)}
                    onBlur={() => {
                        setFocused(false);
                        if (draft.trim()) onDraft(commit(draft, 'quiet'));
                    }}
                />
                {open && (
                    <div className='suggest' id={listId} role='listbox' aria-label={label}>
                        {items.map((p, i) => (
                            <button
                                type='button'
                                key={p.email}
                                id={`${listId}-${i}`}
                                role='option'
                                aria-selected={i === active}
                                className={`suggest-item${i === active ? ' active' : ''}`}
                                tabIndex={-1}
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    pick(p);
                                }}
                                onMouseEnter={() => setActive(i)}
                            >
                                <span className='avatar'>{initials(p.name)}</span>
                                <span className='grow col'>
                                    <span className='nowrap suggest-name'>{p.name}</span>
                                    {p.name !== p.email && (
                                        <span className='nowrap ter suggest-mail'>{p.email}</span>
                                    )}
                                </span>
                            </button>
                        ))}
                        {!items.length && (
                            <div className='suggest-note ter' role='status'>
                                {searching ? (
                                    <React.Fragment>
                                        <span className='spin' /> {t.peopleSearching}
                                    </React.Fragment>
                                ) : (
                                    t.peopleNoMatch
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>
            {shownError && (
                <div className='msg bad people-msg' role='alert'>
                    {shownError}
                </div>
            )}
        </div>
    );
}
