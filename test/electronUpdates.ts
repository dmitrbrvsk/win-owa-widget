import { app, BrowserWindow, dialog, type WebContents } from 'electron';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { configureUpdateDemo } from '../src/main';
import { SoftwareUpdater } from '../src/main/software-update';
import { dict } from '../src/shared/i18n';

const interactive = process.argv.includes('--interactive');
const [major, minor, patch] = app.getVersion().split('.', 3);
const version = `${major}.${minor}.${Number(patch) + 1}`;
const gate = Promise.withResolvers<void>();
let downloads = 0;
let prompts = 0;
let installs = 0;
let progress: ((percent: number) => void) | undefined;

configureUpdateDemo({
    version,
    installer: (changed) =>
        new SoftwareUpdater(
            {
                onProgress(listener) {
                    progress = listener;
                    return () => {
                        progress = undefined;
                    };
                },
                onError: () => () => {},
                async download(requested) {
                    assert.equal(requested, version);
                    downloads += 1;
                    if (interactive) {
                        for (let percent = 5; percent <= 100; percent += 5) {
                            // eslint-disable-next-line no-await-in-loop -- Animate a local download in visible steps.
                            await sleep(350);
                            progress?.(percent);
                        }
                    } else if (downloads === 1) {
                        progress?.(45);
                        await gate.promise;
                        throw new Error('Simulated network interruption');
                    }
                },
                verify: () => Promise.resolve(),
                install() {
                    installs += 1;
                    if (interactive)
                        void dialog.showMessageBox({
                            message: `Демо обновления до ${version}`,
                            detail: 'Установка и перезапуск имитируются. Файлы приложения не изменены.',
                        });
                },
            },
            changed,
        ),
    confirm: interactive
        ? undefined
        : (options) => {
              assert(options.message.includes(version));
              prompts += 1;
              return Promise.resolve(prompts === 1 ? 0 : 1);
          },
});

async function until<T>(label: string, read: () => T | Promise<T>) {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
        // eslint-disable-next-line no-await-in-loop -- Poll the live renderer until the expected state is painted.
        const value = await read();
        if (value) return value;
        // eslint-disable-next-line no-await-in-loop -- Yield to Electron between polls.
        await sleep(60);
    }
    throw new Error(`Timed out waiting for ${label}`);
}

function windowFor(route: string) {
    return until(
        route,
        () =>
            BrowserWindow.getAllWindows().find(
                (win) => win.isVisible() && win.webContents.getURL().endsWith(`#/${route}`),
            )?.webContents,
    );
}
const banner = '.update-banner';
const primary = `${banner} .btn.primary:enabled`;
const bar = `${banner} [role="progressbar"][aria-valuenow="45"]`;
async function click(page: WebContents, selector: string) {
    await until(selector, () =>
        page.executeJavaScript(`!!document.querySelector(${JSON.stringify(selector)})`),
    );
    await page.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}).click()`);
}

async function capture(page: WebContents, name: string, selector: string) {
    await until(name, () =>
        page.executeJavaScript(`!!document.querySelector(${JSON.stringify(selector)})`),
    );
    await page.executeJavaScript(
        `document.querySelector('.update-banner').scrollIntoView({block:'center',behavior:'instant'})`,
    );
    await sleep(300);
    const info = (await page.executeJavaScript(`(() => {
        const card=document.querySelector('.update-banner');
        const rect=card.getBoundingClientRect();
        const actions=[...card.querySelectorAll('button, [role=link], [role=progressbar]')];
        const bounds = card.closest('.card')?.getBoundingClientRect() ?? rect;
        const crop = r => ({
            x: Math.floor(r.x), y: Math.floor(r.y),
            width: Math.ceil(r.right)-Math.floor(r.x), height: Math.ceil(r.bottom)-Math.floor(r.y)
        });
        return {text:card.innerText, crop:crop(bounds), banner:crop(rect), visible: rect.top>=0 && rect.bottom<=innerHeight &&
            rect.left>=0 && rect.right<=innerWidth && card.scrollWidth<=card.clientWidth+1 &&
            actions.every(el=>{
                const r=el.getBoundingClientRect();
                return r.width>0 && r.height>0 && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            })};
    })()`)) as {
        text: string;
        visible: boolean;
        crop: Electron.Rectangle;
        banner: Electron.Rectangle;
    };
    // Omit unrelated diagnostics and their machine-specific paths from Settings.
    const shot = await page.capturePage(
        page.getURL().endsWith('#/settings') ? info.crop : undefined,
    );
    writeFileSync(`smoke/update-${name}.png`, shot.toPNG());
    assert(!shot.isEmpty());
    if (name !== 'cancelled') {
        const card = await page.capturePage(info.banner);
        writeFileSync(`smoke/update-card-${name}.png`, card.toPNG());
    }
    assert(info.visible, `${name}: clipped or obscured update controls`);
    assert(info.text.includes(version), info.text);
    return { text: info.text, pixels: shot.toBitmap() };
}

async function checkProgress(page: WebContents) {
    const rect = (await page.executeJavaScript(`(() => {
        const {x,y,width,height}=document.querySelector('.update-progress').getBoundingClientRect();
        return {x:Math.round(x),y:Math.round(y),width:Math.round(width),height:Math.round(height)};
    })()`)) as Electron.Rectangle;
    const image = await page.capturePage(rect);
    const { width, height } = image.getSize();
    const row = image.toBitmap().subarray(Math.floor(height / 2) * width * 4);
    const pixel = (x: number) => row.readUInt32LE(x * 4);
    const fill = pixel(5);
    assert.notEqual(fill, pixel(width - 6), 'Empty or fully filled progress bar');
    const boundary = Array.from({ length: width }, (_, x) => x).find(
        (x) => x > 5 && pixel(x) !== fill,
    );
    assert(boundary && Math.abs(boundary / width - 0.45) < 0.03, 'Expected 45% painted progress');
}

async function run() {
    mkdirSync('smoke', { recursive: true });
    const popup = await windowFor('popup');
    const offer = await capture(popup, 'popup', primary);
    const t = dict(offer.text.includes(dict('ru').updatesDownloadNow) ? 'ru' : 'en');
    assert(offer.text.includes(t.updatesDownloadNow));
    assert(offer.text.includes(t.updatesLater));
    BrowserWindow.fromWebContents(popup)?.setContentSize(360, 540);
    await capture(popup, 'compact', primary);
    await click(popup, primary);
    const downloading = await capture(popup, 'downloading', bar);
    assert(downloading.text.includes(t.updatesDownload));
    assert(!downloading.text.includes(t.updatesLater));
    await checkProgress(popup);
    await click(popup, `button[aria-label="${t.settings}"]`);
    const settings = await windowFor('settings');
    const inSettings = await capture(settings, 'settings', bar);
    assert(inSettings.text.includes(t.updatesDownload));
    assert(!inSettings.text.includes(t.updatesLater));
    await checkProgress(settings);
    gate.resolve();
    const failure = await capture(settings, 'retry', `${banner} [role=alert]`);
    assert(failure.text.includes(t.updatesDownloadFailed));
    assert(failure.text.includes(t.updatesLater));
    await click(settings, primary);
    const ready = await capture(settings, 'ready', `${banner} .hint[role=status]`);
    assert(ready.text.includes(t.updatesInstallNow) && ready.text.includes(t.updatesDownloaded));
    assert(!ready.text.includes(t.updatesDownloadFailed));
    assert(!ready.text.includes(t.updatesLater));
    assert.equal(downloads, 2);
    await click(settings, primary);
    await until('cancel', () => prompts === 1);
    const cancelled = await capture(settings, 'cancelled', primary);
    assert(ready.pixels.equals(cancelled.pixels), 'Cancelling should restore the ready banner');
    assert.equal(installs, 0);
    await click(settings, primary);
    await until('install', () => installs === 1);
    assert.equal(prompts, 2);
    writeFileSync(nodePath.join(app.getAppPath(), 'passed'), version);
}
if (!interactive) {
    void app
        .whenReady()
        .then(run)
        .then(() => app.exit(0))
        .catch((error: unknown) => {
            process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
            app.exit(1);
        });
}
