import { contextBridge, ipcRenderer } from 'electron';

import { IPC, type OwaApi } from '../shared/types';

function subscribe<T>(channel: string, cb: (payload: T) => void) {
    const handler = (_e: unknown, payload: T) => cb(payload);
    ipcRenderer.on(channel, handler);
    return () => {
        ipcRenderer.removeListener(channel, handler);
    };
}

const api: OwaApi = {
    conference: (action, source) => ipcRenderer.invoke(IPC.conference, action, source),
    watchSlots: (action, source) => ipcRenderer.invoke(IPC.watchSlots, action, source),
    reserveFocusPlan: (input, source) => ipcRenderer.invoke(IPC.reserveFocusPlan, input, source),
    rescheduleMeeting: (input) => ipcRenderer.invoke(IPC.rescheduleMeeting, input),
    getPreparation: (account, id) => ipcRenderer.invoke(IPC.getPreparation, account, id),
    openColleagueRoom: (account, email, url) =>
        ipcRenderer.invoke(IPC.openColleagueRoom, account, email, url),
    openPreparationLink: (account, id, url) =>
        ipcRenderer.invoke(IPC.openPreparationLink, account, id, url),
    openMail: (target) => ipcRenderer.invoke(IPC.openMail, target),
    mailTarget: (account) => ipcRenderer.invoke(IPC.mailTarget, account),
    onMailTarget: (cb) => subscribe(IPC.mailTargeted, () => cb()),
    mailUnread: () => ipcRenderer.invoke(IPC.mailUnread),
    mailFindTime: (account, message) => ipcRenderer.invoke(IPC.mailFindTime, account, message),
    mailOpenLink: (url) => ipcRenderer.invoke(IPC.mailOpenLink, url),
    mailAutoReply: (account) => ipcRenderer.invoke(IPC.mailAutoReply, account),
    mailAutoReplyOff: (account) => ipcRenderer.invoke(IPC.mailAutoReplyOff, account),
    onMailChanged: (cb) => subscribe<string | undefined>(IPC.mailChanged, (id) => cb(id)),
    mailChange: (account, messages, action, folder) =>
        ipcRenderer.invoke(IPC.mailChange, account, messages, action, folder),
    mailUndo: (account, token) => ipcRenderer.invoke(IPC.mailUndo, account, token),
    mailSeen: (account, messages) => ipcRenderer.invoke(IPC.mailSeen, account, messages),
    mailFolders: (account) => ipcRenderer.invoke(IPC.mailFolders, account),
    mailList: (account, folder, query, cursor, filter) =>
        ipcRenderer.invoke(IPC.mailList, account, folder, query, cursor, filter),
    mailThread: (account, id) => ipcRenderer.invoke(IPC.mailThread, account, id),
    mailFiles: (account, message, action, file) =>
        ipcRenderer.invoke(IPC.mailFiles, account, message, action, file),
    mailInbox: (account, offset) => ipcRenderer.invoke(IPC.mailInbox, account, offset),
    mailMessage: (account, id) => ipcRenderer.invoke(IPC.mailMessage, account, id),
    mailSend: (account, draft) => ipcRenderer.invoke(IPC.mailSend, account, draft),
    getMeetingTemplates: (account) => ipcRenderer.invoke(IPC.getMeetingTemplates, account),
    saveMeetingTemplate: (account, input) =>
        ipcRenderer.invoke(IPC.saveMeetingTemplate, account, input),
    deleteMeetingTemplate: (account, id) =>
        ipcRenderer.invoke(IPC.deleteMeetingTemplate, account, id),
    onPaletteRequested: (cb) => subscribe(IPC.paletteRequested, () => cb()),
    addAccount: (draft) => ipcRenderer.invoke(IPC.addAccount, draft),
    renameAccount: (id, label, color) => ipcRenderer.invoke(IPC.renameAccount, id, label, color),
    removeAccount: (id) => ipcRenderer.invoke(IPC.removeAccount, id),
    setPrimaryAccount: (id) => ipcRenderer.invoke(IPC.setPrimaryAccount, id),
    setAccountVisible: (id, visible) => ipcRenderer.invoke(IPC.setAccountVisible, id, visible),
    showAllAccounts: () => ipcRenderer.invoke(IPC.showAllAccounts),
    selectAccount: (id) => ipcRenderer.invoke(IPC.selectAccount, id),
    recoverAccountData: (account) => ipcRenderer.invoke(IPC.recoverAccountData, account),
    getMcpState: () => ipcRenderer.invoke(IPC.getMcpState),
    setMcpAccess: (access) => ipcRenderer.invoke(IPC.setMcpAccess, access),
    setPrivacyMode: (enabled) => ipcRenderer.invoke(IPC.setPrivacyMode, enabled),
    saveParticipantGroup: (account, input) =>
        ipcRenderer.invoke(IPC.saveParticipantGroup, account, input),
    deleteParticipantGroup: (account, id) =>
        ipcRenderer.invoke(IPC.deleteParticipantGroup, account, id),
    onConnectionProgress: (cb) => subscribe(IPC.connectionProgress, cb),
    getSupportReport: () => ipcRenderer.invoke(IPC.getSupportReport),
    checkForUpdates: () => ipcRenderer.invoke(IPC.checkForUpdates),
    openUpdatePage: (version) => ipcRenderer.invoke(IPC.openUpdatePage, version),
    setUpdateNotifications: (enabled) => ipcRenderer.invoke(IPC.setUpdateNotifications, enabled),
    deferUpdate: (version, skip) => ipcRenderer.invoke(IPC.deferUpdate, version, skip),
    downloadUpdate: (version) => ipcRenderer.invoke(IPC.downloadUpdate, version),
    installUpdate: (version) => ipcRenderer.invoke(IPC.installUpdate, version),
    getSnapshot: () => ipcRenderer.invoke(IPC.getSnapshot),
    onSnapshot: (cb) => subscribe(IPC.snapshot, cb),
    syncNow: () => ipcRenderer.invoke(IPC.syncNow),
    meetingFiles: (id, action, fileId) => ipcRenderer.invoke(IPC.meetingFiles, id, action, fileId),
    getDetails: (id) => ipcRenderer.invoke(IPC.getDetails, id),
    getAttendeesForSearch: (id) => ipcRenderer.invoke(IPC.getAttendeesForSearch, id),
    respond: (id, action, options) => ipcRenderer.invoke(IPC.respond, id, action, options),
    replyToMeeting: (input) => ipcRenderer.invoke(IPC.replyToMeeting, input),
    openUrl: (url) => ipcRenderer.invoke(IPC.openUrl, url),
    copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
    meetingMenu: (id) => ipcRenderer.invoke(IPC.meetingMenu, id),
    saveSettings: (u, source) => ipcRenderer.invoke(IPC.saveSettings, u, source),
    testConnection: (u, source) => ipcRenderer.invoke(IPC.testConnection, u, source),
    trustCertificate: (fp, accountId) => ipcRenderer.invoke(IPC.trustCertificate, fp, accountId),
    forgetCertificate: (accountId) => ipcRenderer.invoke(IPC.forgetCertificate, accountId),
    clearCache: () => ipcRenderer.invoke(IPC.clearCache),
    getNote: (id) => ipcRenderer.invoke(IPC.getNote, id),
    setNote: (id, text) => ipcRenderer.invoke(IPC.setNote, id, text),
    clearNotes: () => ipcRenderer.invoke(IPC.clearNotes),
    openLog: () => ipcRenderer.invoke(IPC.openLog),
    openSettings: () => ipcRenderer.invoke(IPC.openSettings),
    openAvailability: () => ipcRenderer.invoke(IPC.openAvailability),
    openCalendar: (selection) => ipcRenderer.invoke(IPC.openCalendar, selection),
    getFindTime: () => ipcRenderer.invoke(IPC.getFindTime),
    onFindTime: (cb) => subscribe(IPC.findTime, cb),
    getCalendarSelection: () => ipcRenderer.invoke(IPC.getCalendarSelection),
    onCalendarSelection: (cb) => subscribe(IPC.calendarSelection, cb),
    getAvailability: (r, source) => ipcRenderer.invoke(IPC.getAvailability, r, source),
    openChanges: () => ipcRenderer.invoke(IPC.openChanges),
    dismissChanges: (tokens) => ipcRenderer.invoke(IPC.dismissChanges, tokens),
    openStats: () => ipcRenderer.invoke(IPC.openStats),
    getTeamStats: (r, source) => ipcRenderer.invoke(IPC.getTeamStats, r, source),
    colleagueProfile: (owner, email) => ipcRenderer.invoke(IPC.colleagueProfile, owner, email),
    colleagueNote: (owner, email, change) =>
        ipcRenderer.invoke(IPC.colleagueNote, owner, email, change),
    scheduleVacationReply: (source, input) =>
        ipcRenderer.invoke(IPC.scheduleVacationReply, source, input),
    queueLetter: (id, input) => ipcRenderer.invoke(IPC.queueLetter, id, input),
    cancelLetter: (id, key) => ipcRenderer.invoke(IPC.cancelLetter, id, key),
    listLetters: (id) => ipcRenderer.invoke(IPC.listLetters, id),
    warnOrganizer: (id, minutes) => ipcRenderer.invoke(IPC.warnOrganizer, id, minutes),
    getStatsEvents: (r, source) => ipcRenderer.invoke(IPC.getStatsEvents, r, source),
    exportMeetingStats: (days) => ipcRenderer.invoke(IPC.exportMeetingStats, days),
    closeWindow: () => ipcRenderer.invoke(IPC.closeWindow),
    quit: () => ipcRenderer.invoke(IPC.quit),
    onReminder: (cb) => subscribe(IPC.reminder, cb),
    getReminder: () => ipcRenderer.invoke(IPC.getReminder),
    snoozeReminder: (m) => ipcRenderer.invoke(IPC.snoozeReminder, m),
    onPopupShown: (cb) => subscribe(IPC.popupShown, () => cb()),
    onOpenEvent: (cb) => subscribe<string>(IPC.openEvent, (id) => cb(id)),
    resizePopup: (h) => ipcRenderer.send(IPC.resizePopup, h),
    resolvePeople: (q, source) => ipcRenderer.invoke(IPC.resolvePeople, q, source),
    createMeeting: (input, source) => ipcRenderer.invoke(IPC.createMeeting, input, source),
    openCreateMeeting: (prefill) => ipcRenderer.invoke(IPC.openCreateMeeting, prefill),
    getCreatePrefill: () => ipcRenderer.invoke(IPC.getCreatePrefill),
    onCreatePrefill: (cb) => subscribe(IPC.createPrefill, cb),
    getMeetingExtras: (a, id) => ipcRenderer.invoke(IPC.getMeetingExtras, a, id),
    saveMeetingExtras: (a, id, m, base) =>
        ipcRenderer.invoke(IPC.saveMeetingExtras, a, id, m, base),
    saveExtraPreferences: (a, p) => ipcRenderer.invoke(IPC.saveExtraPreferences, a, p),
    getExtraHistory: (a) => ipcRenderer.invoke(IPC.getExtraHistory, a),
    hideMini: () => ipcRenderer.invoke(IPC.hideMini),
    openEditMeeting: (id, slot) => ipcRenderer.invoke(IPC.openEditMeeting, id, slot),
    alternativeTimes: (id) => ipcRenderer.invoke(IPC.alternativeTimes, id),
    editMeeting: (input, expectedChangeKey) =>
        ipcRenderer.invoke(IPC.editMeeting, input, expectedChangeKey),
    deleteCancelled: (id, all) => ipcRenderer.invoke(IPC.deleteCancelled, id, all),
    cancelMeeting: (id) => ipcRenderer.invoke(IPC.cancelMeeting, id),
    openWelcome: () => ipcRenderer.invoke(IPC.openWelcome),
    finishWelcome: (openSettings, choices) =>
        ipcRenderer.invoke(IPC.finishWelcome, openSettings, choices),
    openPrivacyPolicy: () => ipcRenderer.invoke(IPC.openPrivacyPolicy),
    pauseHotkeys: (paused) => ipcRenderer.invoke(IPC.pauseHotkeys, paused),
    getFrequent: () => ipcRenderer.invoke(IPC.getFrequent),
    forgetFrequent: () => ipcRenderer.invoke(IPC.forgetFrequent),
};

contextBridge.exposeInMainWorld('owa', api);
