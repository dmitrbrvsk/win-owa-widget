import { type OwaApi } from '../shared/types';

export function workdayMock(
    templateAccount: (a: string) => string,
): Pick<OwaApi, 'colleagueProfile' | 'colleagueNote' | 'scheduleVacationReply'> {
    const colleagueNotes = new Map<string, string>();
    return {
        colleagueProfile: async (account, email) => {
            templateAccount(account);
            return {
                name: email,
                title: 'Product Manager',
                department: 'Product',
                office: 'B',
                manager: 'Alex',
                chain: ['Alex', 'Morgan'],
                peers: ['Taylor'],
                reports: [],
                partial: false,
            };
        },
        colleagueNote: async (account, email, change) => {
            const key = JSON.stringify([templateAccount(account), email]);
            if (change) colleagueNotes.set(key, change.note);
            return colleagueNotes.get(key) ?? '';
        },
        scheduleVacationReply: async () => true,
    };
}
