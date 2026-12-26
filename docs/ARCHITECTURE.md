# Архитектура OWA Widget

Русский · [English](ARCHITECTURE.en.md) · [Настройка окружения](../CONTRIBUTING.md) · [Модель безопасности](SECURITY-MODEL.md)

Виджет работает в трее Windows. Окна React показывают состояние календаря и запрашивают действия. Главный процесс Electron владеет сессиями Exchange, локальными файлами, уведомлениями и системными диалогами. Опциональный адаптер MCP запускается отдельно и обращается к уже работающему виджету.

## Где искать код

```mermaid
flowchart TD
    UI["Окна React"] -->|"window.owa"| P["Preload"]
    P -->|"IPC"| M["Главный процесс Electron"]
    C["Клиент MCP"] -->|"stdio"| A["Адаптер MCP"]
    A -->|"HTTP на 127.0.0.1"| M
    M -->|"HTTPS"| E["Exchange OWA и EWS"]
    M --> S["Профиль пользователя"]
    M --> W["Трей и диалоги Windows"]
```

Стрелки показывают, кто начинает вызов. Главный процесс также рассылает изменения открытым окнам. Каналы обновлений и видеоконференций описаны в [модели безопасности](SECURITY-MODEL.md).

| Задача | Точка входа | Что проверить |
|---|---|---|
| Изменить окно | [main.tsx](../src/renderer/main.tsx), [api.ts](../src/renderer/api.ts) | В Electron интерфейс получает API из preload. Браузерное демо использует [имитацию API](../src/renderer/browserDemoApi.ts). |
| Добавить метод окна | [ipcTypes.ts](../src/shared/ipcTypes.ts), [preload](../src/preload/index.ts), [registerIpc.ts](../src/main/registerIpc.ts) | Согласуйте тип, имя канала, метод и обработчик. Проверяйте входные данные в главном процессе. |
| Изменить календарную логику | [shared](../src/shared), например [invitationImpact.ts](../src/shared/invitationImpact.ts) | Передавайте время и события явно. Проверяйте пересечения, границы дня и часовой пояс. |
| Найти владельца встречи | [calendarContext.ts](../src/main/calendarContext.ts), [calendarAccounts.ts](../src/main/calendarAccounts.ts) | Перед обращением к серверу определите аккаунт и исходный идентификатор события. |
| Изменить обмен с Exchange | [CalendarService](../src/main/calendarService.ts), [OwaClient](../src/main/owa/client.ts), [OwaTransport](../src/main/owa/owaTransport.ts) | Разделяйте выбор аккаунта, операцию сервиса и формат сетевого запроса. |
| Изменить напоминание | [reminders.ts](../src/main/reminders.ts), [appReminders.ts](../src/main/appReminders.ts), [toasts.ts](../src/main/toasts.ts) | Перед показом проверьте, остался ли повтор актуальным после переноса или отмены. |

## От запуска до обновления окна

1. В [index.ts](../src/main/index.ts) после готовности Electron приложение проверяет единственный экземпляр, настраивает протокол интерфейса и сессию. Затем создаёт календарный контекст, регистрирует IPC и поднимает трей.
2. [connectCalendar](../src/main/lifecycle.ts) подписывается на события до запуска синхронизации. Закрытие последнего окна оставляет приложение в трее.
3. [calendarSync.ts](../src/main/calendarSync.ts) возвращает существующую операцию, если синхронизация уже идёт. После ошибки пароля повторная синхронизация приостановлена до подтверждённого обновления учётных данных. В деморежиме источником служат [тестовые события](../src/main/demo.ts).
4. По событию `changed` [broadcast.ts](../src/main/broadcast.ts) готовит обновление, вызывает [snapshotFor](../src/main/appSnapshot.ts) для каждого окна и обновляет меню трея. Отдельное событие `changes` запускает обработку уведомлений об изменениях.
5. [startupHooks.ts](../src/renderer/startupHooks.ts) получает начальное состояние через `getSnapshot` и подписывается на `onSnapshot`. Если данные верны в трее, но отсутствуют в одном окне, проверьте адресата, приватность и проекцию снимка до изменения сетевого кода.

## Пример записи в Exchange

Настройка автоответа использует отдельный обработчик. Это удобный пример операции с проверкой контекста после асинхронного подтверждения.

```mermaid
sequenceDiagram
    participant UI as Мастер отпуска
    participant IPC as Главный процесс
    participant Win as Системный диалог
    participant EWS as Exchange
    UI->>IPC: scheduleVacationReply
    IPC->>IPC: Проверить окно, аккаунт, приватность и даты
    IPC->>Win: Показать адрес, период и текст
    alt Отмена
        Win-->>IPC: Отменено
        IPC-->>UI: false
    else Подтверждение в рабочем режиме
        Win-->>IPC: Подтверждено
        IPC->>IPC: Повторно проверить контекст
        IPC->>EWS: GetUserOofSettings
        alt Автоответ выключен
            IPC->>EWS: SetUserOofSettings
            EWS-->>IPC: Успех
            IPC-->>UI: true
        else Автоответ активен или запланирован
            IPC-->>UI: Проверить настройки в OWA
        end
    end
```

- [VacationNotify.tsx](../src/renderer/VacationNotify.tsx) передаёт даты и текст через preload. Обёртка [handle](../src/main/ipcHandlers.ts) проверяет отправителя. [vacationIpc.ts](../src/main/vacationIpc.ts) дополнительно проверяет конкретное окно, основной аккаунт, приватность и лимит запросов.
- [vacation.ts](../src/shared/vacation.ts) переводит включительную дату окончания в начало следующего дня. [vacationReply.ts](../src/main/owa/vacationReply.ts) разрешает запись только после однозначного ответа `Disabled`. Внешние ответы отключаются. В деморежиме запрос на запись пропускается.
- Для создания встречи через интерфейс и MCP используется общий [MeetingGate](../src/main/meetingGate.ts). Он проверяет параметры и лимиты, запрашивает подтверждение и только затем вызывает отправку. Для нового действия проверьте, какой механизм согласования подходит именно ему.

## Состояние и хранение

[store.ts](../src/main/store.ts) разделяет настройки JSON и защищённые данные. Для пароля и кеша используется Electron `safeStorage` с DPAPI в Windows. Пароль привязан к серверу. [accountProfiles.ts](../src/main/accountProfiles.ts) и [accountFiles.ts](../src/main/accountFiles.ts) помогают проследить границы профиля. У [заметок](../src/main/noteStorage.ts) и [исходящих писем](../src/main/outboxStorage.ts) есть отдельные хранилища.

При добавлении поля определите владельца, срок хранения и поведение при смене аккаунта, выходе, очистке кеша и включении приватности. Передавайте в окно только нужные для отображения данные. Для диагностики используйте обезличенный отчёт. Ограничения защиты от других процессов того же пользователя описаны в [SECURITY.md](../SECURITY.md).

## Как добавить инструмент MCP

Клиент запускает [адаптер](../src/mcp/index.ts) по stdio. [bridgeClient.ts](../src/mcp/bridgeClient.ts) связывается с [локальным мостом](../src/main/mcp/bridge.ts) на временном порту. Параметры подключения читаются из приватного файла. [Контроллер](../src/main/mcp/controller.ts) управляет доступом и временем жизни моста. Данные, полученные клиентом, могут уйти его провайдеру.

1. Добавьте имя и признак записи в [общий контракт](../src/shared/mcp.ts). Согласуйте параметры с [сервером адаптера](../src/mcp/server.ts) и [схемами почты](../src/mcp/mailToolSchemas.ts), если инструмент почтовый.
2. Проследите маршрут через [appMcp.ts](../src/main/mcp/appMcp.ts) до [календарных](../src/main/mcp/calendarToolsFactory.ts) или [почтовых](../src/main/mcp/mailToolsFactory.ts) обработчиков. Проверяйте разрешение, аккаунт, приватность и входные данные в виджете.
3. Для записи проверьте отмену и отзыв доступа при открытом диалоге. Для чтения проверьте состав ответа с минимальными разрешениями. Ориентиры — [тесты моста](../test/mcpBridge.test.ts), [областей доступа](../test/mcpScopes.test.ts) и [подтверждений](../test/mcpMailApprovals.test.ts).
4. Обновите [описание MCP](MCP.md) и [английскую версию](MCP.en.md). Проверьте адаптер и виджет одной версии.

## Сборка и проверка

[Настройка окружения](../CONTRIBUTING.md) описывает Node.js, Yarn и установку Electron. Для работы без корпоративного аккаунта запустите `yarn dev:demo`. Для проверки примера выше выполните в отдельном терминале из корня проекта следующую команду.

```sh
yarn test test/vacation.test.ts test/vacationIpc.test.ts test/vacationUi.test.ts test/vacationRefreshUi.test.ts
```

Перед PR запустите `yarn lint`, `yarn test:coverage`, `yarn build` и `yarn check:licenses`. Сборка включает проверку типов. [esbuild](../scripts/build-main.mjs) собирает главный процесс, preload и адаптер, [Vite](../vite.config.ts) — интерфейс. [Проверки CI](../.github/workflows/checks.yml) собирают Windows-пакеты и отдельно проверяют адаптер. [Публикация](../.github/workflows/build.yml) идёт из master. См. [подготовку релиза](releases/README.md) и [ручные проверки](TEST-CASES.md) для сценариев на Windows и Exchange.
