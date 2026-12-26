import { any, type Box, type Cover, strokePath } from './tray-canvas';

// ---------- Digits ----------
//
// The countdown is a handful of characters: 0–9 and the "ч" of hours. They are drawn as strokes in a
// unit box (width GLYPH_W, height 1, y down), then scaled to the font size the canvas version used.

const GLYPH_W = 0.6;

type Pt = [number, number];

function arc([cx, cy]: Pt, [rx, ry]: Pt, from: number, to: number, steps = 14): Pt[] {
    const pts: Pt[] = [];
    for (let i = 0; i <= steps; i++) {
        const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
        pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    return pts;
}

const flip = (path: Pt[]): Pt[] => path.map(([x, y]) => [GLYPH_W - x, 1 - y]);

const SIX: Pt[][] = [
    [
        [0.5, 0],
        [0.3, 0.04],
        [0.1, 0.22],
        [0.02, 0.5],
        [0.02, 0.72],
    ],
    arc([0.3, 0.7], [0.28, 0.3], 0, 360, 20),
];

const GLYPHS: Record<string, Pt[][]> = {
    '0': [arc([0.3, 0.5], [0.28, 0.5], 0, 360, 24)],
    '1': [
        [
            [0.08, 0.22],
            [0.36, 0],
            [0.36, 1],
        ],
    ],
    '2': [[...arc([0.3, 0.27], [0.27, 0.27], 195, 400, 12), [0.02, 1], [0.58, 1]]],
    '3': [
        arc([0.29, 0.25], [0.25, 0.25], 205, 450, 12),
        arc([0.3, 0.74], [0.28, 0.26], 270, 515, 12),
    ],
    '4': [
        [
            [0.46, 0],
            [0, 0.7],
            [0.6, 0.7],
        ],
        [
            [0.46, 0],
            [0.46, 1],
        ],
    ],
    '5': [
        [
            [0.54, 0],
            [0.08, 0],
            [0.04, 0.44],
        ],
        arc([0.29, 0.72], [0.29, 0.28], 235, 505, 14),
    ],
    '6': SIX,
    '7': [
        [
            [0, 0],
            [0.58, 0],
            [0.2, 1],
        ],
    ],
    '8': [arc([0.3, 0.25], [0.24, 0.25], 0, 360, 18), arc([0.3, 0.74], [0.29, 0.26], 0, 360, 18)],
    '9': SIX.map(flip),
    h: [
        [
            [0.08, 0],
            [0.08, 1],
        ],
        [
            [0.08, 0.6],
            [0.25, 0.4],
            [0.46, 0.4],
            [0.55, 0.53],
            [0.55, 1],
        ],
    ],
    d: [
        [
            [0.53, 0],
            [0.53, 1],
        ],
        arc([0.29, 0.68], [0.25, 0.31], 0, 360, 18),
    ],
    д: [
        [
            [0, 1],
            [0, 0.8],
            [0.6, 0.8],
            [0.6, 1],
        ],
        [
            [0.08, 0.8],
            [0.2, 0.23],
            [0.5, 0.23],
            [0.5, 0.8],
        ],
    ],
    // Cyrillic "ч": a short left stem that bends into the right stem, which runs the full height.
    ч: [
        [
            [0.04, 0.3],
            [0.04, 0.52],
            [0.12, 0.66],
            [0.3, 0.72],
            [0.56, 0.66],
        ],
        [
            [0.56, 0.3],
            [0.56, 1],
        ],
    ],
};

/** The width a glyph advances, in glyph units (a little more than the glyph itself). */
const ADVANCE = GLYPH_W + 0.2;

/** Strokes `text` centred on (cx, cy), `height` canvas units tall, shrunk to fit `maxWidth`. */
export function textCover(
    text: string,
    [cx, cy]: Pt,
    height: number,
    stroke: number,
    maxWidth: number,
): { cover: Cover; box: Box } | undefined {
    const chars = [...text].filter((c) => GLYPHS[c]);
    if (chars.length === 0) return undefined;
    const natural = (chars.length * ADVANCE - (ADVANCE - GLYPH_W)) * height;
    const k = natural > maxWidth ? maxWidth / natural : 1;
    const h = height * k;
    const w = (chars.length * ADVANCE - (ADVANCE - GLYPH_W)) * h;
    const left = cx - w / 2;
    const top = cy - h / 2;
    const covers: Cover[] = [];
    for (const [i, c] of chars.entries()) {
        // "ч" is a lowercase letter: its top is at x-height, which the glyph already encodes (its box starts lower).
        const ox = left + i * ADVANCE * h;
        for (const path of GLYPHS[c])
            covers.push(
                strokePath(
                    path.map(([x, y]) => [ox + x * h, top + y * h] as [number, number]),
                    stroke * k,
                ),
            );
    }
    const pad = stroke * k + 1;
    return { cover: any(...covers), box: [left - pad, top - pad, left + w + pad, top + h + pad] };
}
