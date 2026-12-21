export const TRAY_ICON_SIZE = 32;

/** Sub-pixels per pixel along one axis; 4×4 = 16 levels of edge smoothing, like a canvas. */
const SS = 4;

export type Rgb = readonly [number, number, number] | readonly number[];

// ---------- A tiny canvas ----------

/** Premultiplied RGBA at SS× resolution. Every operation takes a coverage test over canvas coordinates. */
export class Canvas {
    private readonly n = TRAY_ICON_SIZE * SS;
    private readonly px = new Float32Array(this.n * this.n * 4);

    /** The sub-pixel range a box (in canvas units) touches, clamped to the picture. */
    private range(box: Box): [number, number, number, number] {
        const clamp = (v: number) => Math.max(0, Math.min(this.n, v));
        return [
            clamp(Math.floor(box[0] * SS)),
            clamp(Math.floor(box[1] * SS)),
            clamp(Math.ceil(box[2] * SS)),
            clamp(Math.ceil(box[3] * SS)),
        ];
    }

    /** Source-over: paints `rgb` wherever `covers(x, y)` holds inside `box` (x, y in 32×32 canvas units). */
    paint(covers: (x: number, y: number) => boolean, rgb: Rgb, box: Box) {
        const r = rgb[0] / 255;
        const g = rgb[1] / 255;
        const b = rgb[2] / 255;
        const [i0, j0, i1, j1] = this.range(box);
        for (let j = j0; j < j1; j++) {
            const y = (j + 0.5) / SS;
            for (let i = i0; i < i1; i++) {
                if (!covers((i + 0.5) / SS, y)) continue;
                const k = (j * this.n + i) * 4;
                // alpha is 1 for the source, so the result is just the source colour.
                this.px[k] = r;
                this.px[k + 1] = g;
                this.px[k + 2] = b;
                this.px[k + 3] = 1;
            }
        }
    }

    /** destination-out: whatever the shape covers becomes transparent. */
    erase(covers: (x: number, y: number) => boolean, box: Box) {
        const [i0, j0, i1, j1] = this.range(box);
        for (let j = j0; j < j1; j++) {
            const y = (j + 0.5) / SS;
            for (let i = i0; i < i1; i++) {
                if (covers((i + 0.5) / SS, y))
                    this.px.fill(0, (j * this.n + i) * 4, (j * this.n + i) * 4 + 4);
            }
        }
    }

    /** The picture as 32×32 premultiplied BGRA bytes: what `nativeImage.createFromBitmap` takes. */
    bgra(): Buffer {
        const size = TRAY_ICON_SIZE;
        const out = Buffer.alloc(size * size * 4);
        const area = SS * SS;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                let r = 0;
                let g = 0;
                let b = 0;
                let a = 0;
                for (let sy = 0; sy < SS; sy++) {
                    for (let sx = 0; sx < SS; sx++) {
                        const k = ((y * SS + sy) * this.n + x * SS + sx) * 4;
                        r += this.px[k];
                        g += this.px[k + 1];
                        b += this.px[k + 2];
                        a += this.px[k + 3];
                    }
                }
                const o = (y * size + x) * 4;
                // Colours were stored un-premultiplied (alpha is 0 or 1 per sub-pixel), so the sum over the
                // covered sub-pixels is already the premultiplied value.
                out[o] = Math.round((b / area) * 255);
                out[o + 1] = Math.round((g / area) * 255);
                out[o + 2] = Math.round((r / area) * 255);
                out[o + 3] = Math.round((a / area) * 255);
            }
        }
        return out;
    }
}

// ---------- Shapes: each is a coverage test ----------

export type Cover = (x: number, y: number) => boolean;

/** [left, top, right, bottom] in canvas units: where a shape can possibly be, so nothing else is tested. */
export type Box = readonly [number, number, number, number];

export const around = (cx: number, cy: number, r: number): Box => [
    cx - r - 1,
    cy - r - 1,
    cx + r + 1,
    cy + r + 1,
];

interface RoundedRect {
    x: number;
    y: number;
    w: number;
    h: number;
    r: number;
}
/** Signed distance to a rounded rectangle (negative inside). */
function sdRoundRect(px: number, py: number, { x, y, w, h, r }: RoundedRect): number {
    const qx = Math.abs(px - (x + w / 2)) - (w / 2 - r);
    const qy = Math.abs(py - (y + h / 2)) - (h / 2 - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

export const roundRectFill =
    (rect: RoundedRect): Cover =>
    (px, py) =>
        sdRoundRect(px, py, rect) <= 0;

export const roundRectStroke =
    (rect: RoundedRect, lw: number): Cover =>
    (px, py) =>
        Math.abs(sdRoundRect(px, py, rect)) <= lw / 2;

export const circle =
    (cx: number, cy: number, r: number): Cover =>
    (px, py) =>
        (px - cx) ** 2 + (py - cy) ** 2 <= r * r;

function distToSegment(
    px: number,
    py: number,
    [ax, ay]: readonly [number, number],
    [bx, by]: readonly [number, number],
): number {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** A polyline with round caps and joins, `lw` wide. */
export function strokePath(points: ReadonlyArray<readonly [number, number]>, lw: number): Cover {
    const half = lw / 2;
    return (px, py) => {
        for (let i = 0; i + 1 < points.length; i++) {
            if (distToSegment(px, py, points[i], points[i + 1]) <= half) return true;
        }
        return false;
    };
}

export const any =
    (...covers: Cover[]): Cover =>
    (x, y) =>
        covers.some((c) => c(x, y));
