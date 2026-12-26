import { type McpCapability } from '../shared/mcp';

export const MCP_PANEL_TEXT = {
    ru: {
        enable: 'Разрешить доступ через Local MCP',
        titles: 'Разрешить названия встреч (необязательно)',
        scope: 'Доступ к времени и занятости уже загруженных встреч. Данные неполные: пустой список не означает, что время свободно. Участники, описания, адресная книга, занятость людей и изменения календаря включаются отдельными переключателями ниже и подтверждаются в системном окне.',
        consent:
            'По умолчанию выключено. Изменения применяются сразу, без кнопки «Сохранить». Включение доступа и любое расширение прав требуют системного подтверждения Windows. Выключение сразу прекращает доступ.',
        privacy: 'Режим приватности скрывает названия, даже если доступ к ним разрешен.',
        capabilities: {
            allowDetails: 'Участники и описания встреч',
            allowPeople: 'Поиск людей в адресной книге',
            allowAvailability: 'Занятость других людей',
            allowEdit: 'Изменение и перенос своих встреч (с подтверждением)',
            allowMailDraft: 'Сохранение черновиков в Exchange',
            allowMailOutbox: 'Просмотр и управление исходящими виджета',
            allowHistory: 'История встреч из Exchange для сводок',
            allowCreate: 'Создание встреч (с подтверждением)',
            allowCancel: 'Отмена своих встреч (с подтверждением)',
            allowRespond: 'Ответы на приглашения (с подтверждением)',
            allowMailRead: 'Чтение почты: папки, переписки, письма, поиск',
            allowMailSend: 'Подготовка писем (отправка с подтверждением)',
            allowMailMark: 'Отметки прочитано / не прочитано',
            allowMailArrange: 'Перемещение писем по папкам и флажки',
            allowMailAttachments: 'Скачивание вложений писем',
        } as Record<McpCapability, string>,
        capabilityHint:
            'OWA Widget запросит подтверждение перед отправкой письма, изменением календаря, перемещением писем или изменением их отметок.',
        provider:
            'AI-клиент может передать прочитанные данные своему провайдеру. Используйте подключение только в соответствии с политикой вашей компании.',
        prerequisite:
            'Для запуска локального MCP-помощника AI-клиенту нужен Node.js 26.15.1 или новее в ветке 26.x. Добавьте эту конфигурацию в клиент с поддержкой MCP; OWA Widget должен оставаться запущенным.',
        standalone:
            'Добавьте конфигурацию в MCP-клиент. OWA Widget должен оставаться запущенным. Node.js устанавливать отдельно не требуется.',
        adapterMissing: 'MCP-адаптер еще не установлен',
        adapterFolder: 'Папка MCP-адаптера',
        adapterInstall:
            'Скачайте MCP ZIP для вашей архитектуры из релиза OWA Widget. Распакуйте архив в указанную папку (создайте ее, если нужно) и нажмите «Обновить состояние».',
        loading: 'Проверяем состояние Local MCP…',
        applying: 'Применяем разрешения…',
        running: 'Local MCP работает',
        disabled: 'Доступ выключен',
        unavailable: 'Local MCP недоступен. Обновите состояние или выключите доступ.',
        demo: 'Демо: передаются только вымышленные данные.',
        browserDemo: 'Local MCP недоступен в браузерном демо.',
        refresh: 'Обновить состояние',
        configuration: 'Конфигурация подключения',
        copy: 'Скопировать конфигурацию',
        copied: 'Конфигурация скопирована',
        loadError: 'Не удалось проверить состояние Local MCP. Повторите попытку.',
        retry: 'Слишком много запросов на изменение прав. Повторите через {s} с. Отключить доступ можно сразу.',
        updateError:
            'Не удалось изменить разрешения Local MCP. Обновите состояние и повторите попытку.',
        copyError: 'Не удалось скопировать конфигурацию. Повторите попытку.',
    },
    en: {
        enable: 'Allow access through Local MCP',
        titles: 'Allow meeting titles (optional)',
        scope: 'Access to time and availability of already loaded meetings. Results are incomplete: an empty list does not mean a time is free. Attendees, descriptions, the address book, other people free/busy and calendar changes require separate switches below and a native confirmation.',
        consent:
            'Off by default. Changes apply immediately, without the Save button. Enabling access or widening any permission requires a native Windows confirmation. Turning access off stops it immediately.',
        privacy: 'Privacy mode hides titles even when access to them is allowed.',
        capabilities: {
            allowDetails: 'Attendees and meeting descriptions',
            allowPeople: 'Address book people search',
            allowAvailability: 'Other people free/busy',
            allowEdit: 'Edit and reschedule own meetings (with confirmation)',
            allowMailDraft: 'Save drafts in Exchange',
            allowMailOutbox: 'View and manage the widget outbox',
            allowHistory: 'Exchange calendar history for reports',
            allowCreate: 'Create meetings (with confirmation)',
            allowCancel: 'Cancel own meetings (with confirmation)',
            allowRespond: 'Answer invitations (with confirmation)',
            allowMailRead: 'Read mail: folders, conversations, messages, search',
            allowMailSend: 'Prepare emails (sending with confirmation)',
            allowMailMark: 'Mark read / unread',
            allowMailArrange: 'Move mail between folders and flag it',
            allowMailAttachments: 'Download email attachments',
        } as Record<McpCapability, string>,
        capabilityHint:
            'OWA Widget asks you to confirm each calendar change and every request to send, move, mark or flag mail.',
        provider:
            'The AI client may send the data it reads to its provider. Use this connection only in accordance with your company policy.',
        prerequisite:
            'The AI client needs Node.js 26.15.1 or later within 26.x to start the local MCP helper. Add this configuration to an MCP-compatible client; OWA Widget must remain running.',
        standalone:
            'Add this configuration to your MCP client. OWA Widget must remain running. A separate Node.js installation is not required.',
        adapterMissing: 'The MCP adapter is not installed yet',
        adapterFolder: 'MCP adapter folder',
        adapterInstall:
            'Download the MCP ZIP for your architecture from the OWA Widget release. Extract it to this folder (create it if needed) and select Refresh status.',
        loading: 'Checking Local MCP…',
        applying: 'Applying access settings…',
        running: 'The Local MCP is running',
        disabled: 'Access is off',
        unavailable: 'Local MCP is unavailable. Refresh its status or turn access off.',
        demo: 'Demo: only fictional data is shared.',
        browserDemo: 'Local MCP is unavailable in the browser demo.',
        refresh: 'Refresh status',
        configuration: 'Connection configuration',
        copy: 'Copy configuration',
        copied: 'Configuration copied',
        loadError: 'Could not check Local MCP status. Try again.',
        retry: 'Too many permission requests. Try again in {s} seconds. You can turn access off now.',
        updateError: 'Could not change Local MCP access. Refresh its status and try again.',
        copyError: 'Could not copy the configuration. Try again.',
    },
} as const;

export type McpPanelError = 'loadError' | 'updateError' | 'copyError';
export type McpPanelText = (typeof MCP_PANEL_TEXT)[keyof typeof MCP_PANEL_TEXT];
