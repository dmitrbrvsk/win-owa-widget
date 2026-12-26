export const SOUND_OPTIONS = [
    'default',
    'silent',
    'bell',
    'drop',
    'glass',
    'pulse',
    'soft',
    'spark',
] as const;
export type ReminderSound = (typeof SOUND_OPTIONS)[number];
