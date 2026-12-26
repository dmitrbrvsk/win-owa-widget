import { type DirectoryCard } from '../shared/colleague-card';
import { isEmail } from '../shared/email';
import { IPC } from '../shared/types';

import { runtime } from './app-runtime';
import { appWindows } from './app-windows';
import { calendarContext, extrasOwner } from './calendar-context';
import { handle } from './ipc-handlers';
import { RequestGate } from './limits';

function context(sender: Electron.WebContents, owner: string, email: string) {
    const { calendar, check } = calendarContext(sender);
    const guard = () => {
        check();
        if (
            sender !== appWindows.popup?.webContents ||
            runtime.service.settings.privacyMode ||
            extrasOwner(calendar) !== owner ||
            !isEmail(email) ||
            !runtime.extras.preferences(owner).colleagues?.some((person) => person.email === email)
        )
            throw new Error('Favorite unavailable');
    };
    guard();
    return { calendar, guard };
}

export function registerColleagueIpc() {
    const gate = new RequestGate(1, 15, 600_000);
    const writes = new RequestGate(1, 30, 60_000);
    handle(
        IPC.colleagueNote,
        (e, owner: string, email: string, change?: { base: string; note: string }) => {
            const { calendar } = context(e.sender, owner, email);
            if (change === undefined) return runtime.extras.colleagueNote(owner, email);
            calendar.local.assertWritable();
            const release = writes.enter();
            try {
                return runtime.extras.saveColleagueNote(owner, email, change.base, change.note);
            } finally {
                release();
            }
        },
    );
    handle(
        IPC.colleagueProfile,
        async (e, owner: string, email: string): Promise<DirectoryCard> => {
            const { calendar, guard } = context(e.sender, owner, email);
            const release = gate.enter();
            try {
                const profile = await calendar.personProfile(email).catch(() => null);
                guard();
                const org = await calendar.organizationHierarchy(email).catch(() => null);
                guard();
                return {
                    name: profile?.name,
                    title: profile?.title,
                    department: profile?.department,
                    office: profile?.office,
                    manager: profile?.manager?.name ?? org?.manager?.name,
                    reports: org?.directReports.map((p) => p.name) ?? [],
                    chain: org?.managementChain.map((p) => p.name) ?? [],
                    peers: org?.peers.map((p) => p.name) ?? [],
                    partial: !profile?.inDirectory || !org?.inDirectory,
                };
            } finally {
                release();
            }
        },
    );
}
