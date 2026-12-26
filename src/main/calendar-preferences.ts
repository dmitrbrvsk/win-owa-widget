import { randomUUID } from 'node:crypto';

import { NoteBook } from '../shared/notes';
import { participantGroupAccount, ParticipantGroupBook } from '../shared/participant-groups';
import { type AppSettings, type ParticipantGroupState } from '../shared/types';

import { type CalendarRuntime } from './calendar-runtime';
import {
    hasUnassignedNotes,
    loadParticipantGroups,
    saveNotes,
    saveParticipantGroups,
} from './store';

export class CalendarPreferences {
    constructor(private readonly runtime: CalendarRuntime) {}
    get accountRecovery() {
        return this.runtime.local.recovery;
    }
    recoverAccountData(owner: string, revision: number): void {
        if (
            revision !== this.runtime.accountRevision ||
            owner !== participantGroupAccount(this.runtime.settings.account)
        )
            throw new Error('Аккаунт изменился: повторите восстановление');
        try {
            this.runtime.local.recover();
        } finally {
            this.runtime.emit('changed');
        }
    }

    participantGroupState(): ParticipantGroupState {
        const account = participantGroupAccount(this.runtime.settings.account);
        const groups = this.runtime.profile ? loadParticipantGroups() : this.runtime.local.groups;
        return { account, groups: groups.list(account) };
    }
    private checkGroupAccount(account: unknown): string {
        const expected = participantGroupAccount(this.runtime.settings.account);
        if (account !== expected)
            throw new Error('Аккаунт изменился: откройте поиск времени заново');
        return expected;
    }
    saveParticipantGroup(account: unknown, input: unknown) {
        this.runtime.local.assertWritable();
        const key = this.checkGroupAccount(account);
        const next = this.runtime.profile
            ? loadParticipantGroups()
            : ParticipantGroupBook.parse(this.runtime.local.groups.toJSON());
        const saved = next.save(key, input, randomUUID);
        if (!this.runtime.demo && !saveParticipantGroups(next))
            throw new Error('Группу нельзя сохранить: недоступно шифрование Windows');
        this.runtime.local.groups = next;
        this.runtime.emit('changed');
        return saved;
    }
    deleteParticipantGroup(account: unknown, id: unknown) {
        this.runtime.local.assertWritable();
        const key = this.checkGroupAccount(account);
        const next = this.runtime.profile
            ? loadParticipantGroups()
            : ParticipantGroupBook.parse(this.runtime.local.groups.toJSON());
        next.remove(key, id);
        if (!this.runtime.demo && !saveParticipantGroups(next))
            throw new Error('Группу нельзя удалить: недоступно шифрование Windows');
        this.runtime.local.groups = next;
        this.runtime.emit('changed');
    }
    setPrivacyMode(enabled: unknown) {
        if (typeof enabled !== 'boolean') throw new TypeError('Недопустимый режим приватности');
        this.savePreference({ privacyMode: enabled });
    }
    setLaunchAtLogin(enabled: boolean) {
        if (this.runtime.settings.launchAtLogin !== enabled)
            this.savePreference({ launchAtLogin: enabled });
    }
    private savePreference(
        change: Pick<AppSettings, 'privacyMode'> | Pick<AppSettings, 'launchAtLogin'>,
    ) {
        const prev = this.runtime.settings;
        const next = { ...prev, ...change };
        if (!this.runtime.demo) this.runtime.persistSettings(next);
        this.runtime.settings = next;
        this.runtime.emit('settings', prev, next);
        this.runtime.emit('changed');
    }

    // ---------- Notes ----------

    hasUnassignedNotes(): boolean {
        return !this.runtime.demo && hasUnassignedNotes();
    }

    noteIds(): string[] {
        return this.runtime.local.notes.ids();
    }

    getNote(id: string): string {
        this.runtime.find(id);
        return this.runtime.local.notes.get(id);
    }

    /** Keeps the note on a meeting that is in the calendar; an empty text removes it. Not written when it cannot be encrypted. */
    setNote(id: string, text: string): void {
        this.runtime.local.assertWritable();
        const e = this.runtime.find(id);
        const now = new Date();
        const next = NoteBook.parse(this.runtime.local.notes.toJSON(), now);
        next.set(id, text, e.start, now);
        next.prune(now);
        if (
            !this.runtime.demo &&
            !saveNotes(next, participantGroupAccount(this.runtime.settings.account))
        )
            throw new Error(
                'Заметку нельзя сохранить: на этом компьютере недоступно шифрование Windows',
            );
        this.runtime.local.notes = next;
        this.runtime.emit('changed');
    }

    /** Deletes every note; returns how many there were. */
    clearNotes(): number {
        this.runtime.local.assertWritable();
        const n = this.runtime.local.notes.size;
        const next = new NoteBook();
        if (
            !this.runtime.demo &&
            !saveNotes(next, participantGroupAccount(this.runtime.settings.account))
        )
            throw new Error('Заметки нельзя удалить: недоступно шифрование Windows');
        this.runtime.local.notes = next;
        this.runtime.emit('changed');
        return n;
    }

    /** The short tour has been seen: remembered on its own, without going through the settings form. */
    markWelcomeDone() {
        if (this.runtime.settings.welcomeDone) return;
        this.runtime.settings = { ...this.runtime.settings, welcomeDone: true };
        this.runtime.persistSettings(this.runtime.settings);
        this.runtime.emit('changed');
    }
}
