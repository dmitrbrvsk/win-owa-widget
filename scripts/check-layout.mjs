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

async function popup() {
    const read = await screen('/popup', 400, 660, '.popup-scroll .invites-head');
    const [left, right] = await read(`{
        const card = document.querySelector('.popup-scroll > .invites').getBoundingClientRect();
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
