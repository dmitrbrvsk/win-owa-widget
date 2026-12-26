import { app, nativeImage, systemPreferences } from 'electron';

import { dict, type Lang } from '../shared/i18n-common';
import { trayPresentation } from '../shared/status';
import { tooltipFor } from '../shared/tray-tooltip';

import { runtime } from './app-runtime';
import { visibleEvents } from './app-snapshot';
import { calendarEvents } from './calendar-context';
import { TrayPulse } from './tray-pulse';
import { drawTrayBitmap, TRAY_ICON_SIZE } from './tray-raster';

/** 16×16 calendar outline, used until the renderer draws the live icon. */
export function placeholderIcon() {
    const size = 32;
    const buf = Buffer.alloc(size * size * 4);
    const px = (x: number, y: number) => {
        const i = (y * size + x) * 4;
        buf[i] = 0xff;
        buf[i + 1] = 0xff;
        buf[i + 2] = 0xff;
        buf[i + 3] = 0xff;
    };
    for (let x = 4; x < 28; x++) {
        for (let t = 0; t < 2; t++) {
            px(x, 6 + t);
            px(x, 26 + t);
            px(x, 11 + t);
        }
    }
    for (let y = 6; y < 28; y++) {
        for (let t = 0; t < 2; t++) {
            px(4 + t, y);
            px(26 + t, y);
        }
    }
    for (let y = 3; y < 8; y++) {
        px(10, y);
        px(11, y);
        px(20, y);
        px(21, y);
    }
    return nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 2 });
}

let lastTooltip = '';
export function currentTooltip() {
    return lastTooltip;
}

let lastTrayKey = '';

let baseFrame: Electron.NativeImage | undefined;

let pulseFrame: Electron.NativeImage | undefined;

/** Windows' "show animations" switched off (or a remote session): the tray icon stays still. */
function animationsAllowed(): boolean {
    try {
        const a = systemPreferences.getAnimationSettings();
        return !a.prefersReducedMotion && a.shouldRenderRichAnimation;
    } catch {
        return true;
    }
}

// Swaps the two frames while a meeting is about to start; no timer exists the rest of the time.
export const trayPulse = new TrayPulse({
    show: (frame) => {
        const img = frame === 1 ? pulseFrame : baseFrame;
        if (img && runtime.tray && !runtime.tray.isDestroyed()) runtime.tray.setImage(img);
    },
    allowed: animationsAllowed,
});

/** The language the widget is shown in: the setting, or the system's when it is left on "auto" (as the windows decide it). */
function trayLang(): Lang {
    const pref = runtime.service.settings.language;
    if (pref === 'ru' || pref === 'en') return pref;
    return app.getLocale().toLowerCase().startsWith('en') ? 'en' : 'ru';
}

const bitmapImage = (bgra: Buffer) =>
    nativeImage.createFromBitmap(bgra, { width: TRAY_ICON_SIZE, height: TRAY_ICON_SIZE });

/**
 * Draws the tray icon and writes the tooltip for the clock as it is now. It runs when the calendar, the
 * taskbar theme or the language change, and on a timer; an unchanged picture neither redraws the icon
 * nor restarts the pulse.
 */
export function refreshTray(now = new Date()) {
    if (!runtime.tray || runtime.tray.isDestroyed() || !runtime.service) return;
    const lang = trayLang();
    const p = trayPresentation(
        visibleEvents(calendarEvents()),
        now,
        runtime.service.settings.trayMode,
        lang,
    );
    const tooltip = tooltipFor(p, dict(lang), lang).slice(0, 127);
    lastTooltip = tooltip;
    const key = [
        p.kind,
        p.mark ?? '',
        p.badge ?? '',
        p.invites,
        p.pulseUntil ?? '',
        runtime.taskbarLight,
        tooltip,
    ].join('\n');
    if (key === lastTrayKey) return;
    lastTrayKey = key;
    trayPulse.stop();
    const img = bitmapImage(drawTrayBitmap(p, runtime.taskbarLight, 'base'));
    baseFrame = img.isEmpty() ? undefined : img;
    pulseFrame = undefined;
    if (baseFrame) runtime.tray.setImage(baseFrame);
    runtime.tray.setToolTip(tooltip);
    if (baseFrame && p.pulseUntil !== undefined) {
        const alt = bitmapImage(drawTrayBitmap(p, runtime.taskbarLight, 'pulse'));
        if (!alt.isEmpty()) {
            pulseFrame = alt;
            trayPulse.start(p.pulseUntil);
        }
    }
}
