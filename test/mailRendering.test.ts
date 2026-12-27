import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('hides mail until opted in and renders hostile email as inert text', async () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const result = await build({
        stdin: {
            loader: 'tsx',
            resolveDir: root,
            contents: `
        import { createElement } from 'react';
        import { renderToStaticMarkup as render } from 'react-dom/server';
        import { MailButton } from './src/renderer/mail-button';
        import { Mail } from './src/renderer/mail';
        import { MailReader } from './src/renderer/mail-reader';
        const snap = { settings: { language: 'en', mailEnabled: false, privacyMode: false } };
        const disabled = render(createElement(MailButton, { snap }));
        const disabledRoute = render(createElement(Mail, { snap }));
        const enabled = render(createElement(MailButton, { snap: { ...snap, settings: { ...snap.settings, mailEnabled: true } } }));
        const hidden = render(createElement(MailButton, { snap: { ...snap, settings: { ...snap.settings, mailEnabled: true, privacyMode: true } } }));
        const body = render(createElement(MailReader, { en: true, account: 'work', controls: { folders: [], pending: false, change() {} }, onReply() {}, message: {
            subject: '<script>alert(1)</script>', from: { name: 'Test', address: 'test@example.com' },
            body: '<img src="https://evil.example/track" onerror="alert(1)">', received: '', to: [], cc: [],
        } }));
        console.log(JSON.stringify({ disabled, disabledRoute, enabled, hidden, body }));
    `,
        },
        bundle: true,
        write: false,
        platform: 'node',
        format: 'esm',
        packages: 'external',
        loader: { '.css': 'empty' },
        plugins: [
            {
                name: 'no-preload',
                setup(builder) {
                    builder.onLoad({ filter: /src[\\/]renderer[\\/]api\.ts$/ }, () => ({
                        loader: 'ts',
                        contents:
                            'export const isBrowserDemo = false; export const api = new Proxy({}, {get() { throw new Error("Unexpected mail API access"); }});',
                    }));
                },
            },
        ],
    });
    const output = execFileSync(process.execPath, ['--input-type=module'], {
        cwd: root,
        input: result.outputFiles[0].text,
        encoding: 'utf8',
    });
    const html = JSON.parse(output) as Record<string, string>;
    expect(html.disabled).toBe('');
    expect(html.hidden).toBe('');
    expect(html.enabled).toContain('aria-label="Mail"');
    expect(html.disabledRoute).toContain('Mail is disabled');
    expect(html.body).toContain('&lt;img');
    expect(html.body).toContain('&lt;script&gt;');
    expect(html.body).not.toContain('<img');
    expect(html.body).not.toContain('<script');
});
