import { type MessageBoxOptions } from 'electron';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import nodePath from 'node:path';

import {
    type ConferenceCommand,
    type ConferenceConfig,
    conferenceView,
    parseConference,
} from '../shared/conference';

import { accountFolder } from './account-profiles';
import { newRoom } from './ktalk';
import { SlidingWindow } from './meeting-gate';
import { decrypt, encrypt, readBounded, writeAtomic } from './profile-storage';

interface Context {
    id?: string;
    demo: boolean;
    owner: string;
    ru: boolean;
    check: () => void;
    ask: (options: MessageBoxOptions) => Promise<number>;
}
let demoConfig: ConferenceConfig | undefined;
const prompts = new SlidingWindow(8, 600_000);
function readRoom(ctx: Context) {
    if (ctx.demo) return demoConfig;
    if (!ctx.id) return;
    const path = nodePath.join(accountFolder(ctx.id), 'conference.bin');
    if (!existsSync(path)) return;
    const text = decrypt(readBounded(path, 32_768));
    if (!text) throw new Error('Не удалось расшифровать / Cannot decrypt');
    const record: unknown = JSON.parse(text);
    if (
        !record ||
        typeof record !== 'object' ||
        !('owner' in record) ||
        record.owner !== ctx.owner ||
        !('config' in record)
    )
        return;
    return parseConference(record.config);
}
function store(ctx: Context, config?: ConferenceConfig) {
    if (ctx.demo) {
        demoConfig = config;
        return;
    }
    if (!ctx.id) throw new Error('Выберите аккаунт / Select account');
    const folder = accountFolder(ctx.id);
    const path = nodePath.join(folder, 'conference.bin');
    if (!config) {
        rmSync(path, { force: true });
        rmSync(`${path}.tmp`, { force: true });
        return;
    }
    const bytes = encrypt(JSON.stringify({ config, owner: ctx.owner }));
    if (!bytes) throw new Error('Шифрование недоступно / Encryption unavailable');
    mkdirSync(folder, { recursive: true });
    writeAtomic(path, bytes);
}

async function approve(ctx: Context, target: string, create: boolean) {
    if (!prompts.allows(Date.now())) throw new Error('Повторите позже / Try later');
    prompts.take(Date.now());
    const { ru } = ctx;
    const translate = (r: string, en: string) => (ru ? r : en);
    const message = create
        ? translate('Создать комнату в Толке?', 'Create a Talk room?')
        : translate('Сохранить настройки конференции?', 'Save conference settings?');
    const detail = create
        ? translate(
              'Персональный ключ уйдет на указанный домен. Комната останется в Толке, даже если закрыть черновик.',
              'Your personal key will be sent to this domain. The room remains if you discard the draft.',
          )
        : translate(
              'Настройки сохранятся зашифрованными на этом компьютере.',
              'Saved encrypted on this computer.',
          );
    const answer = await ctx.ask({
        type: 'question',
        title: 'OWA Widget',
        message,
        detail: `${target}\n\n${detail}`,
        buttons: ru ? ['Отмена', 'Продолжить'] : ['Cancel', 'Continue'],
        cancelId: 0,
        defaultId: 0,
        noLink: true,
    });
    ctx.check();
    return answer === 1;
}

export async function conferenceCommand(ctx: Context, action: ConferenceCommand) {
    ctx.check();
    if (action.kind === 'forget') {
        store(ctx);
        return null;
    }
    if (action.kind === 'save') {
        const c = parseConference(action.config);
        const view = conferenceView(c);
        if (!(await approve(ctx, view.target, false))) return null;
        store(ctx, c);
        return view;
    }
    const c = readRoom(ctx);
    if (!c) return null;
    const view = conferenceView(c);
    if (action.kind !== 'use') return view;
    if (c.mode === 'link') return { ...view, url: c.url };
    if (!(await approve(ctx, c.space, true))) return null;
    const url = ctx.demo ? 'https://demo.ktalk.ru/example' : await newRoom(c);
    ctx.check();
    return { ...view, url };
}
