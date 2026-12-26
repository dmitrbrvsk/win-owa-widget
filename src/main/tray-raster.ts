// Draws the tray icon in the main process, with no browser behind it.
//
// The icon used to be painted on a canvas inside the popup window, which therefore had to stay alive,
// hidden, only for that: a whole browser process, about 60 MB, to draw a 32×32 picture. This is the
// same picture made from a few shapes: a calendar page, two rings, a countdown and a corner dot. It
// is pure arithmetic over a pixel buffer (no Electron, no DOM), so it runs in a unit test as well.
import { type TrayPresentation } from '../shared/status';

import {
    around,
    type Box,
    Canvas,
    circle,
    type Rgb,
    roundRectFill,
    roundRectStroke,
    strokePath,
} from './tray-canvas';
import { textCover } from './tray-glyphs';

export { TRAY_ICON_SIZE } from './tray-canvas';

const COLORS = {
    imminent: [0xe5, 0x48, 0x4d],
    inMeeting: [0x2f, 0x9e, 0x44],
    soon: [0x0f, 0x6c, 0xbd],
    overlap: [0xd9, 0x48, 0x0f],
} as const;

/** Unanswered invitations: a dot in the top right corner, a colour none of the states above uses. */
const INVITE_DOT = [0xff, 0xb4, 0x00] as const;

const WHITE = [0xff, 0xff, 0xff] as const;

function trayAccent(kind: TrayPresentation['kind']): Rgb | undefined {
    switch (kind) {
        case 'imminent':
        case 'inMeeting':
        case 'overlap':
        case 'soon':
            return COLORS[kind];
        default:
            return undefined;
    }
}

function iconColor(p: TrayPresentation) {
    if (p.mark === 'free') return COLORS.inMeeting;
    if (p.mark === 'busy') return COLORS.imminent;
    if (p.mark === 'next' || (p.badge && !trayAccent(p.kind))) return COLORS.soon;
    return trayAccent(p.kind);
}

function drawMark(c: Canvas, mark: NonNullable<TrayPresentation['mark']>) {
    const bounds: Box = [6, 10, 26, 28];
    if (mark === 'free')
        c.paint(
            strokePath(
                [
                    [9, 18],
                    [14, 23],
                    [23, 13],
                ],
                3.4,
            ),
            WHITE,
            bounds,
        );
    else if (mark === 'busy')
        c.paint(
            strokePath(
                [
                    [10, 18],
                    [22, 18],
                ],
                3.6,
            ),
            WHITE,
            bounds,
        );
    else
        c.paint(
            strokePath(
                [
                    [13, 12],
                    [20, 18],
                    [13, 24],
                ],
                3.4,
            ),
            WHITE,
            bounds,
        );
}

const pageRect = { x: 3, y: 5, w: 26, h: 24, r: 4 };

function drawPage(c: Canvas, ink: Rgb, accent: Rgb | undefined, filled: boolean) {
    const { x, y, w, h } = pageRect;
    const page: Box = [x - 2, y - 2, x + w + 2, y + h + 2];
    if (filled && accent) c.paint(roundRectFill(pageRect), accent, page);
    c.paint(roundRectStroke(pageRect, 2.4), accent ?? ink, page);
    if (!accent)
        c.paint(
            strokePath(
                [
                    [x, y + 7],
                    [x + w, y + 7],
                ],
                2.4,
            ),
            ink,
            [x - 2, y + 5, x + w + 2, y + 9],
        );
}

function drawBadge(
    c: Canvas,
    p: TrayPresentation,
    { ink, accent, filled }: { ink: Rgb; accent: Rgb | undefined; filled: boolean },
) {
    const { x, y, w, h } = pageRect;
    const { kind } = p;
    const text = p.badge ?? '';
    if (accent && text) {
        // 16 px type for one or two characters, 12 px for three: the same sizes the canvas version used.
        const big = text.length <= 2;
        const t = textCover(
            text,
            [x + w / 2, y + h / 2 + (big ? 2.1 : 1.8)],
            big ? 11.6 : 8.8,
            big ? 2.5 : 2,
            w - 4,
        );
        if (t) c.paint(t.cover, filled ? WHITE : accent, t.box);
    } else if (kind === 'idle' || kind === 'tomorrow' || kind === 'later') {
        // A dot for "something is coming", no number to read.
        c.paint(circle(x + w / 2, y + 16, 3.2), ink, around(x + w / 2, y + 16, 3.2));
    }
}

// ---------- The icon ----------

/**
 * One 32×32 frame as premultiplied BGRA. `frame: 'pulse'` is the second picture of the "starts any
 * moment" pulse: the same icon hollowed out (outline and digits in the accent colour, no fill), so the
 * shape and the number stay readable in both frames and only the weight changes.
 */
export function drawTrayBitmap(
    p: TrayPresentation,
    taskbarLight: boolean,
    frame: 'base' | 'pulse' = 'base',
): Buffer {
    const c = new Canvas();
    const ink: Rgb = taskbarLight ? [0x1b, 0x1b, 0x1b] : WHITE;
    const accent = iconColor(p);
    const filled = !!accent && frame === 'base';

    drawPage(c, ink, accent, filled);

    // Rings. The right one lies under the invitation dot, which clears that corner: skipped, not left peeking out.
    const ringColor: Rgb = filled ? WHITE : (accent ?? ink);
    for (const rx of p.invites > 0 ? [10] : [10, 22])
        c.paint(
            strokePath(
                [
                    [rx, 2],
                    [rx, 8],
                ],
                2.6,
            ),
            ringColor,
            [rx - 2.5, 0, rx + 2.5, 10],
        );

    if (p.mark) drawMark(c, p.mark);
    else drawBadge(c, p, { ink, accent, filled });

    if (p.invites > 0) {
        // The ring around the dot is erased first (not painted), so it stands apart from the page edge on a
        // light and on a dark taskbar alike.
        c.erase(circle(25.5, 6.5, 7.2), around(25.5, 6.5, 7.2));
        c.paint(circle(25.5, 6.5, 5.5), INVITE_DOT, around(25.5, 6.5, 5.5));
    }
    return c.bgra();
}
