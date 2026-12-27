import * as React from 'react';

import { addDays } from '../shared/events';
import { dayTitle } from '../shared/format';

import { AccountFilters } from './account-controls';
import { api } from './api';
import { Icon } from './icons';
import { MailButton } from './mail-button';
import { SearchBox } from './meeting-search';
import { type usePopup } from './use-popup';

function ToolbarButton({
    label,
    visible = true,
    icon,
    onClick,
}: {
    label: string;
    visible?: boolean;
    icon: string;
    onClick: () => void;
}) {
    if (!visible) return null;
    return (
        <button
            type='button'
            className='icon-btn'
            title={label}
            aria-label={label}
            onClick={onClick}
        >
            <Icon name={icon} size={16} />
        </button>
    );
}

export function PopupHeader({
    searching,
    query,
    setQuery,
    setActiveHit,
    closeSearch,
    results,
    activeIndex,
    showEvent,
    searchInput,
    t,
    snap,
    setPalette,
    setSearching,
    setDay,
    day,
    today,
    lang,
}: ReturnType<typeof usePopup>['popupHeader']) {
    return (
        <>
            <div className='popup-head'>
                {searching ? (
                    <SearchBox
                        query={query}
                        onQuery={(q) => {
                            setQuery(q);
                            setActiveHit(0);
                        }}
                        onClose={closeSearch}
                        onStep={(d) =>
                            results.length &&
                            setActiveHit((activeIndex + d + results.length) % results.length)
                        }
                        onEnter={() => results[activeIndex] && showEvent(results[activeIndex])}
                        activeIndex={activeIndex}
                        hasResults={results.length > 0}
                        inputRef={searchInput}
                        t={t}
                    />
                ) : (
                    <React.Fragment>
                        <h1>{t.appName}</h1>
                        {snap.demo && <span className='demo-chip'>{t.demo}</span>}
                        <ToolbarButton
                            label={t.hotkeyPalette}
                            icon='command'
                            onClick={() => setPalette(true)}
                        />
                        <ToolbarButton
                            label={t.search}
                            visible={snap.settings.showSearchButton}
                            icon='search'
                            onClick={() => setSearching(true)}
                        />
                    </React.Fragment>
                )}
                <ToolbarButton
                    label={t.createMeeting}
                    visible={snap.settings.showCreateMeetingButton}
                    icon='plus'
                    onClick={() => {
                        void api.openCreateMeeting();
                    }}
                />
                <ToolbarButton
                    label={t.refresh}
                    visible={snap.settings.showRefreshButton}
                    icon='refresh'
                    onClick={() => {
                        void api.syncNow();
                    }}
                />
                <ToolbarButton
                    label={t.findTime}
                    visible={snap.settings.showFindTimeButton}
                    icon='findTime'
                    onClick={() => {
                        void api.openAvailability();
                    }}
                />
                <ToolbarButton
                    label={t.statsTitle}
                    visible={snap.settings.showStatsButton}
                    icon='chart'
                    onClick={() => {
                        void api.openStats();
                    }}
                />
                <MailButton snap={snap} />
                <button
                    type='button'
                    className='icon-btn'
                    title={t.settings}
                    aria-label={t.settings}
                    onClick={() => {
                        void api.openSettings();
                    }}
                >
                    <Icon name='gear' size={16} />
                </button>
                <button
                    type='button'
                    className='icon-btn'
                    title={t.close}
                    aria-label={t.close}
                    onClick={() => {
                        void api.closeWindow();
                    }}
                >
                    <Icon name='x' size={16} />
                </button>
            </div>
            {!searching && (
                <div className='datenav'>
                    <button
                        type='button'
                        className='icon-btn'
                        onClick={() => setDay(addDays(day, -1))}
                        aria-label={t.prevDay}
                        title={t.prevDay}
                    >
                        <Icon name='chevL' size={16} />
                    </button>
                    <button
                        type='button'
                        className='title'
                        onClick={() => setDay(today)}
                        title={t.backToToday}
                    >
                        {dayTitle(day, today, t, lang)}
                    </button>
                    <button
                        type='button'
                        className='icon-btn'
                        onClick={() => setDay(addDays(day, 1))}
                        aria-label={t.nextDay}
                        title={t.nextDay}
                    >
                        <Icon name='chevR' size={16} />
                    </button>
                </div>
            )}
            <AccountFilters snap={snap} />
        </>
    );
}
