// Browser demo: system-wide combinations and frequent people (no Electron, no Exchange).
import { demoRecent } from '../main/demo-recent';
import { type FrequentApi, frequentPeople, frequentPlaces } from '../shared/frequent';
import { type HotkeyApi } from '../shared/hotkeys';
import { type CalendarEvent } from '../shared/types';

import { type DemoText } from './browser-demo-copy';

export function mockShortcutsApi(
    events: () => CalendarEvent[],
    text: DemoText,
): HotkeyApi & FrequentApi {
    let recent = demoRecent();
    return {
        pauseHotkeys: async () => {},
        getFrequent: async () => ({
            people: frequentPeople(
                recent.people.map((person) => ({ ...person, name: text(person.name) })),
                events(),
            ),
            places: frequentPlaces(
                recent.places.map((place) => ({ ...place, text: text(place.text) })),
                events(),
            ),
        }),
        forgetFrequent: async () => {
            const n = recent.people.length + recent.places.length;
            recent = { people: [], places: [] };
            return n;
        },
    };
}
