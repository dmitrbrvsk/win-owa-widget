import { type ReminderSound } from '../shared/reminder-options';

// Short local notification cues. No audio files, network access or microphone.
const cues = {
    bell: [760, 760, 0.65, 'sine'],
    drop: [960, 375, 0.32, 'sine'],
    glass: [1340, 1300, 0.5, 'triangle'],
    pulse: [530, 560, 0.2, 'triangle'],
    soft: [380, 330, 0.75, 'sine'],
    spark: [540, 1150, 0.29, 'sine'],
} as const;

let playing: AudioContext | undefined;
async function stop(context: AudioContext) {
    if (playing === context) playing = undefined;
    if (context.state !== 'closed') await context.close().catch(() => {});
}

export async function playReminderSound(sound: ReminderSound) {
    if (sound === 'default' || sound === 'silent') return;
    if (playing) void stop(playing);
    const context = new AudioContext();
    playing = context;
    try {
        await context.resume();
        if (playing !== context) return;
        const [from, to, length, type] = cues[sound];
        const start = context.currentTime;
        const source = context.createOscillator();
        const volume = context.createGain();
        source.type = type;
        source.frequency.setValueAtTime(from, start);
        source.frequency.exponentialRampToValueAtTime(to, start + length);
        volume.gain.setValueAtTime(0, start);
        volume.gain.linearRampToValueAtTime(0.13, start + 0.012);
        volume.gain.exponentialRampToValueAtTime(0.0001, start + length);
        source.connect(volume);
        volume.connect(context.destination);
        source.addEventListener(
            'ended',
            () => {
                void stop(context);
            },
            { once: true },
        );
        source.start(start);
        source.stop(start + length);
    } catch (error) {
        await stop(context);
        throw error;
    }
}
