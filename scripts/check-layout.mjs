// Run the browser demo in real Chromium. jsdom has no layout engine.
import electron from 'electron';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

async function screen(hash, width, height, ready, search = 'lang=en') {
    const win = new electron.BrowserWindow({ width, height, useContentSize: true, show: false });
    await win.loadFile(path.resolve('dist/browser-demo/index.html'), { hash, search });
    const read = (expression) => win.webContents.executeJavaScript(expression);
    const deadline = Date.now() + 8000;
    // eslint-disable-next-line no-await-in-loop -- Poll until the lazy route mounts.
    while (!(await read(`!!document.querySelector('${ready}')`))) {
        assert(Date.now() < deadline, `Missing ${ready}`);
        // eslint-disable-next-line no-await-in-loop -- Wait for the lazy route to mount.
        await sleep(40);
    }
    return read;
}

async function availability(width, height, count) {
    const read = await screen('/availability', width, height, '.av-smart-controls');
    await read(`{
        const data = new DataTransfer();
        data.setData('text/plain', Array.from({length: ${count}}, (_,i) => 'engineer'+i+'@example.com').join(', '));
        document.querySelector('.av-smart-bar input').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
        document.querySelector('.av-smart-controls summary').click();
    }`);
    assert.equal(await read("document.querySelectorAll('.av-smart-bar .chip').length"), count);
    const grid = await read(`{
        const grid = document.querySelector('.av-scroll');
        grid.scrollIntoView({block:'end'});
        const bounds = grid.getBoundingClientRect();
        Math.min(innerHeight,bounds.bottom) - Math.max(0,bounds.top);
    }`);
    assert(grid >= 100, `Only ${grid}px of availability grid visible for ${count} people`);
    const reachable = await read(`{
        const button = document.querySelector('.av-create button');
        button.scrollIntoView({block:'center'});
        const rect = button.getBoundingClientRect();
        button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }`);
    assert(reachable, 'The create button must remain reachable below the suggestions');
}

async function description(width) {
    const read = await screen('/create', width, 588, '#cm-body');
    const check = async () => {
        const [title, body] =
            await read(`['#cm-title','.agenda-box,textarea#cm-body'].map(selector => {
            const {left,width} = document.querySelector(selector).getBoundingClientRect();
            return [left,width];
        })`);
        assert.deepEqual(body, title, 'Description and subject should use the same column');
    };
    await check();
    await read("document.querySelector('.agenda-toggle').click()");
    assert(await read("!!document.querySelector('.agenda-view')"));
    await check();
    await read("document.querySelector('.agenda-toolbar button:last-child').click()");
    assert(await read("!!document.querySelector('textarea#cm-body')"));
    await check();
}

// The smallest calendar window still gives the day most of its height.
async function calendarDay() {
    const read = await screen('/calendar', 900, 600, '.calendar-schedule .timeline');
    const height = await read(
        "Math.round(document.querySelector('.calendar-schedule .timeline').getBoundingClientRect().height)",
    );
    assert(height >= 250, `Only ${height}px of the day in a 900x600 calendar`);
    const lines = await read(`{
        const title = document.querySelector('.calendar-day-panel .focus-card strong');
        Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight));
    }`);
    assert(lines === 1, `The Focus Time title wraps into ${lines} lines in a 900x600 calendar`);
}

// Text must stay readable where it is dimmed on purpose: past meetings and the quiet footer (WCAG 1.4.3).
async function popupContrast(theme) {
    const read = await screen('/popup', 400, 660, '.popup-scroll .blk .m');
    const worst = await read(`{
        document.documentElement.dataset.theme = '${theme}';
        document.querySelector('.popup-scroll .blk').classList.add('past');
        const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const rgba = (color) => {
            pen.clearRect(0, 0, 1, 1);
            pen.fillStyle = color;
            pen.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
            return [r, g, b, a / 255];
        };
        const over = (top, under) =>
            [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
        const luminance = (rgb) =>
            rgb.reduce((sum, value, i) => {
                const c = value / 255;
                const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
                return sum + [0.2126, 0.7152, 0.0722][i] * linear;
            }, 0);
        const contrast = (element) => {
            const layers = [];
            for (let e = element; e; e = e.parentElement) layers.unshift(getComputedStyle(e));
            const page = rgba(getComputedStyle(document.documentElement).getPropertyValue('--bg'));
            let back = page;
            let opacity = 1;
            for (const style of layers) {
                opacity *= Number(style.opacity);
                const fill = rgba(style.backgroundColor);
                back = over([...fill.slice(0, 3), fill[3] * opacity], back);
            }
            const ink = rgba(getComputedStyle(element).color);
            const text = over([...ink.slice(0, 3), ink[3] * opacity], back);
            const [high, low] = [luminance(text), luminance(back)].sort((a, b) => b - a);
            return (high + 0.05) / (low + 0.05);
        };
        const texts = '.popup-scroll .blk.past .t, .popup-scroll .blk.past .m, .foot .ter';
        Math.min(...[...document.querySelectorAll(texts)].map(contrast));
    }`);
    assert(worst >= 4.5, `Contrast ${worst.toFixed(2)}:1 in the ${theme} theme`);
}

// The day is what the popup is for: the cards above it must leave it a usable height.
async function popupDay(width, height, minimum) {
    const read = await screen('/popup', width, height, '.popup-scroll .timeline');
    // The daily briefing opens by itself in the morning; measure the same page at any hour.
    await read("document.querySelector('.briefing-card[open] summary')?.click()");
    const visible = await read(`{
        const view = document.querySelector('.popup-scroll').getBoundingClientRect();
        const day = document.querySelector('.popup-scroll .timeline').getBoundingClientRect();
        Math.round(Math.min(view.bottom, day.bottom) - day.top);
    }`);
    assert(
        visible >= minimum,
        `Only ${visible}px of the day visible in a ${width}x${height} popup`,
    );
}

async function popup() {
    const read = await screen('/popup', 400, 660, '.popup-scroll .invites-head');
    const [left, right] = await read(`{
        const card = document.querySelector('.popup-scroll > .popup-tools').getBoundingClientRect();
        [Math.round(card.left), Math.round(innerWidth - card.right)];
    }`);
    assert.equal(right, left, 'Popup cards should have equal side margins');
    // A clipped title must not share the line of a narrow card with the time.
    const squeezed = await read(`[...document.querySelectorAll('.timeline-meeting-inline')]
        .filter((card) => {
            const title = card.querySelector('.t');
            return card.offsetWidth <= 180 && title.scrollWidth > title.clientWidth
                && card.querySelector('.m').offsetWidth > 0;
        })
        .map((card) => card.querySelector('.t').textContent)`);
    assert.deepEqual(squeezed, [], 'Narrow meetings should give their line to the title');
    await read("document.querySelector('.invites-head[aria-expanded=false]').click()");
    const clipped = await read(`[...document.querySelectorAll('.invite-item .when')]
        .filter((when) => when.scrollWidth > when.clientWidth).length`);
    assert.equal(clipped, 0, 'Invitation dates should not be cut off');
}

async function welcome() {
    const read = await screen('/welcome', 604, 521, '.wc-foot', 'lang=ru&firstRun=1');
    for (let step = 1; step <= 5; step += 1) {
        // eslint-disable-next-line no-await-in-loop -- Walk the steps one by one.
        const offset = await read(`{
            const dots = document.querySelector('.wc-dots').getBoundingClientRect();
            Math.round((dots.left + dots.right) / 2 - innerWidth / 2);
        }`);
        assert(Math.abs(offset) <= 1, `Welcome dots are ${offset}px off centre on step ${step}`);
        // eslint-disable-next-line no-await-in-loop -- Walk the steps one by one.
        await read(`document.querySelector('.wc-foot .btn.primary').click()`);
    }
}

if (process.versions.electron) {
    void electron.app
        .whenReady()
        .then(async () => {
            await availability(1180, 708, 20);
            await availability(760, 488, 2);
            await description(600);
            await description(500);
            await popup();
            await popupContrast('light');
            await popupContrast('dark');
            await popupDay(360, 540, 120);
            await popupDay(400, 660, 240);
            await calendarDay();
            await welcome();
            electron.app.exit(0);
        })
        .catch((error) => {
            process.stderr.write(`${String(error)}\n`);
            electron.app.exit(1);
        });
} else {
    const profile = mkdtempSync(path.join(tmpdir(), 'owa-layout-'));
    try {
        execFileSync(electron, [`--user-data-dir=${profile}`, fileURLToPath(import.meta.url)], {
            stdio: 'inherit',
            timeout: 30_000,
        });
    } finally {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    }
}
