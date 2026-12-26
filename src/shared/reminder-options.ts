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

export const POSITIONS = [
    'top-left',
    'top-center',
    'top-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
] as const;
export type ReminderPosition = (typeof POSITIONS)[number];
