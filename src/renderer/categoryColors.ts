// Outlook categoryColor order, preset0 through preset24. Shade varies by client.
// https://learn.microsoft.com/graph/api/resources/outlookcategory
const palette = [
    '#e74856',
    '#ff8c00',
    '#a0522d',
    '#ffcb00',
    '#47a447',
    '#00aba9',
    '#99b433',
    '#0078d4',
    '#8764b8',
    '#e3008c',
    '#94a3b8',
    '#536581',
    '#929292',
    '#595959',
    '#000000',
    '#a4262c',
    '#ca5010',
    '#74412b',
    '#b68a00',
    '#107c10',
    '#006666',
    '#657600',
    '#004578',
    '#5c2d91',
    '#8f1353',
];
export function presetColor(preset?: number) {
    return preset === undefined ? undefined : palette[preset];
}
export function contrast(color: string) {
    if (!/^#[\da-f]{6}$/i.test(color)) return '#fff';
    const linear = (start: number) => {
        const value = Number.parseInt(color.slice(start, start + 2), 16) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return linear(1) * 0.2126 + linear(3) * 0.7152 + linear(5) * 0.0722 > 0.179 ? '#111' : '#fff';
}
