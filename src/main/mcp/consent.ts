import { MCP_CAPABILITIES, type McpAccess, type McpCapability } from '../../shared/mcp';
import { type ConfirmLang } from '../../shared/meetingConfirm';

const CAPABILITY_LABELS: Record<McpCapability, { ru: string; en: string }> = {
    allowEdit: {
        ru: 'Изменение и перенос своих встреч (с подтверждением)',
        en: 'Edit and reschedule own meetings (with confirmation)',
    },
    allowMailDraft: { ru: 'Сохранение черновиков в Exchange', en: 'Save drafts in Exchange' },
    allowMailOutbox: {
        ru: 'Просмотр и управление исходящими виджета',
        en: 'View and manage the widget outbox',
    },
    allowTitles: { ru: 'названия встреч', en: 'meeting titles' },
    allowHistory: {
        ru: 'загрузка истории встреч из Exchange для сводок',
        en: 'loading meeting history from Exchange for reports',
    },
    allowDetails: { ru: 'участники и описания встреч', en: 'attendees and meeting descriptions' },
    allowPeople: { ru: 'поиск людей в адресной книге', en: 'address book people search' },
    allowAvailability: { ru: 'занятость других людей', en: 'other people free/busy' },
    allowCreate: { ru: 'создание встреч', en: 'creating meetings' },
    allowCancel: { ru: 'отмена своих встреч', en: 'cancelling own meetings' },
    allowRespond: { ru: 'ответы на приглашения', en: 'answering invitations' },
    allowMailRead: { ru: 'чтение почты', en: 'reading mail' },
    allowMailSend: { ru: 'подготовка писем', en: 'preparing emails' },
    allowMailMark: { ru: 'отметки прочитано/не прочитано', en: 'read/unread marks' },
    allowMailArrange: { ru: 'перемещение и флажки писем', en: 'moving and flagging mail' },
    allowMailAttachments: { ru: 'скачивание вложений', en: 'downloading attachments' },
};

interface ConsentText {
    message: string;
    base: string;
    mailWarning: string;
    mailWriteWarning: string;
    calendarWarning: string;
    privacy: string;
    tail: string;
    buttons: [string, string];
}

const TEXT: Record<ConfirmLang, ConsentText> = {
    en: {
        message: 'Allow local MCP clients to access this calendar and mail?',
        base: 'Meeting times and status.',
        mailWarning:
            'A client with mail access can read your messages and send them to its provider.',
        mailWriteWarning:
            'Mail actions change the mailbox in your name; each action requires a separate native confirmation.',
        calendarWarning:
            'Widening access lets a client create, cancel or answer meetings in your name: every such action is still confirmed in a native dialog first.',
        privacy: 'Privacy mode hides titles even when allowed.',
        tail: 'A connected AI client may send its data to its provider. Check your company policy and connect only trusted clients. Turn MCP off in Settings to revoke access.',
        buttons: ['Cancel', 'Allow'],
    },
    ru: {
        message: 'Разрешить локальным MCP-клиентам доступ к календарю и почте?',
        base: 'Время и статус встреч.',
        mailWarning:
            'Клиент с доступом к почте может читать ваши письма и передать их своему провайдеру.',
        mailWriteWarning:
            'Почтовые действия меняют ящик от вашего имени; каждое действие нужно подтвердить в системном окне.',
        calendarWarning:
            'Расширение доступа позволяет клиенту создавать, отменять встречи и отвечать на приглашения от вашего имени: каждое такое действие всё равно сначала подтверждается в системном окне.',
        privacy: 'Режим приватности скрывает названия, даже если доступ к ним разрешен.',
        tail: 'Подключенный ИИ-клиент может передать ваши данные своему провайдеру. Проверьте правила компании и подключайте только доверенные клиенты. Чтобы отозвать доступ, выключите MCP в настройках.',
        buttons: ['Отмена', 'Разрешить'],
    },
};

function isWritingMail(access: McpAccess): boolean {
    return !!(
        access.allowMailDraft ||
        access.allowMailOutbox ||
        access.allowMailSend ||
        access.allowMailMark ||
        access.allowMailArrange
    );
}

function isWritingCalendar(access: McpAccess): boolean {
    return !!(access.allowEdit || access.allowCreate || access.allowCancel || access.allowRespond);
}

/** Native-only consent; no meeting text or renderer-supplied prose enters this dialog. */
export function mcpConsent(
    access: McpAccess,
    english: boolean,
    label?: string,
): Electron.MessageBoxOptions {
    const lang: ConfirmLang = english ? 'en' : 'ru';
    const text = TEXT[lang];
    const granted = MCP_CAPABILITIES.filter((name) => access[name]).map(
        (name) => CAPABILITY_LABELS[name][lang],
    );
    const scope = granted.length ? `${text.base} ${granted.join(', ')}.` : text.base;
    const warnings = [
        isWritingCalendar(access) ? text.calendarWarning : '',
        isWritingMail(access) ? text.mailWriteWarning : '',
        access.allowMailRead || isWritingMail(access) || access.allowMailAttachments
            ? text.mailWarning
            : '',
    ];
    const paragraphs = [label, scope, ...warnings, text.privacy, text.tail];
    return {
        type: 'warning',
        title: 'OWA Widget — MCP',
        message: text.message,
        detail: paragraphs.filter((part): part is string => !!part).join('\n\n'),
        buttons: text.buttons,
        defaultId: 0,
        cancelId: 0,
        noLink: true,
    };
}
