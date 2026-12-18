import { MCP_CAPABILITIES, type McpAccess, type McpCapability } from '../../shared/mcp';
import { type ConfirmLang } from '../../shared/meetingConfirm';

const CAPABILITY_LABELS: Record<McpCapability, { ru: string; en: string }> = {
    allowTitles: { ru: 'названия встреч', en: 'meeting titles' },
    allowDetails: { ru: 'участники и описания встреч', en: 'attendees and meeting descriptions' },
    allowPeople: { ru: 'поиск людей в адресной книге', en: 'address book people search' },
    allowAvailability: { ru: 'занятость других людей', en: 'other people free/busy' },
    allowCreate: { ru: 'создание встреч', en: 'creating meetings' },
    allowCancel: { ru: 'отмена своих встреч', en: 'cancelling own meetings' },
    allowRespond: { ru: 'ответы на приглашения', en: 'answering invitations' },
};

/** Native-only consent; no meeting text or renderer-supplied prose enters this dialog. */
export function mcpConsent(
    access: McpAccess,
    english: boolean,
    label?: string,
): Electron.MessageBoxOptions {
    const lang: ConfirmLang = english ? 'en' : 'ru';
    const granted = MCP_CAPABILITIES.filter((name) => access[name]).map(
        (name) => CAPABILITY_LABELS[name][lang],
    );
    const writing =
        access.allowCreate || access.allowCancel || access.allowRespond;
    const base = english
        ? 'Meeting times and status.'
        : 'Время и статус встреч.';
    const scope = granted.length ? `${base} ${granted.join(english ? ', ' : ', ')}.` : base;
    return {
        type: 'warning',
        title: 'OWA Widget — MCP',
        message: english
            ? 'Allow local MCP clients to access this calendar?'
            : 'Разрешить локальным MCP-клиентам доступ к этому календарю?',
        detail: `${[label, scope].filter(Boolean).join('\n\n')}\n\n${
            english
                ? `${writing ? 'Widening access lets a client create, cancel or answer meetings in your name: every such action is still confirmed in a native dialog first. ' : ''}Privacy mode hides titles even when allowed.\n\nA connected AI client may send this data to its provider. Check your company policy and connect only trusted clients. Turn MCP off in Settings to revoke access.`
                : `${writing ? 'Расширение доступа позволяет клиенту создавать, отменять встречи и отвечать на приглашения от вашего имени: каждое такое действие всё равно сначала подтверждается в системном окне. ' : ''}Режим приватности скрывает названия, даже если доступ к ним разрешен.\n\nПодключенный ИИ-клиент может передать эти данные своему провайдеру. Проверьте правила компании и подключайте только доверенные клиенты. Чтобы отозвать доступ, выключите MCP в настройках.`
        }`,
        buttons: english ? ['Cancel', 'Allow'] : ['Отмена', 'Разрешить'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
    };
}
