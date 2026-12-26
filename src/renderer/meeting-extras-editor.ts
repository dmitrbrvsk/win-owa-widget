import { type MeetingExtras } from '../shared/meeting-extras';

export interface ExtrasEditor {
    account: string;
    eventId: string;
    base: MeetingExtras;
    draft: MeetingExtras;
}

export function refreshEditor(
    editor: ExtrasEditor | null,
    account: string,
    eventId: string,
    base: MeetingExtras,
): ExtrasEditor {
    if (editor?.account !== account || editor.eventId !== eventId || editor.base === editor.draft)
        return { account, eventId, base, draft: base };
    const { base: original, draft } = editor;
    // The browser demo can reload translated fixture labels while the user edits this panel.
    return {
        ...editor,
        base,
        draft: {
            favorite: draft.favorite === original.favorite ? base.favorite : draft.favorite,
            important: draft.important === original.important ? base.important : draft.important,
            category: draft.category === original.category ? base.category : draft.category,
            color: draft.color === original.color ? base.color : draft.color,
            tasks:
                draft.tasks === original.tasks
                    ? base.tasks
                    : draft.tasks.map((task) => {
                          const previous = original.tasks.find((item) => item.id === task.id);
                          const current = base.tasks.find((item) => item.id === task.id);
                          return current && task.text === previous?.text
                              ? { ...task, text: current.text }
                              : task;
                      }),
        },
    };
}
