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
| Изменить окно | [main.tsx](../src/renderer/main.tsx), [api.ts](../src/renderer/api.ts) | В Electron интерфейс получает API из preload. Браузерное демо использует [имитацию API](../src/renderer/browser-demo-api.ts). |
| Добавить метод окна | [ipc-types.ts](../src/shared/ipc-types.ts), [preload](../src/preload/index.ts), [register-ipc.ts](../src/main/register-ipc.ts) | Согласуйте тип, имя канала, метод и обработчик. Проверяйте входные данные в главном процессе. |
| Изменить календарную логику | [shared](../src/shared), например [invitation-impact.ts](../src/shared/invitation-impact.ts) | Передавайте время и события явно. Проверяйте пересечения, границы дня и часовой пояс. |
| Найти владельца встречи | [calendar-context.ts](../src/main/calendar-context.ts), [calendar-accounts.ts](../src/main/calendar-accounts.ts) | Перед обращением к серверу определите аккаунт и исходный идентификатор события. |
| Изменить обмен с Exchange | [CalendarService](../src/main/calendar-service.ts), [OwaClient](../src/main/owa/client.ts), [OwaTransport](../src/main/owa/owa-transport.ts) | Разделяйте выбор аккаунта, операцию сервиса и формат сетевого запроса. |
| Изменить напоминание | [reminders.ts](../src/main/reminders.ts), [app-reminders.ts](../src/main/app-reminders.ts), [toasts.ts](../src/main/toasts.ts) | Перед показом проверьте, остался ли повтор актуальным после переноса или отмены. |

## От запуска до обновления окна

1. В [index.ts](../src/main/index.ts) после готовности Electron приложение проверяет единственный экземпляр, настраивает протокол интерфейса и сессию. Затем создаёт календарный контекст, регистрирует IPC и поднимает трей.
2. [connectCalendar](../src/main/lifecycle.ts) подписывается на события до запуска синхронизации. Закрытие последнего окна оставляет приложение в трее.
3. [calendar-sync.ts](../src/main/calendar-sync.ts) возвращает существующую операцию, если синхронизация уже идёт. После ошибки пароля повторная синхронизация приостановлена до подтверждённого обновления учётных данных. В деморежиме источником служат [тестовые события](../src/main/demo.ts).
4. По событию `changed` [broadcast.ts](../src/main/broadcast.ts) готовит обновление, вызывает [snapshotFor](../src/main/app-snapshot.ts) для каждого окна и обновляет меню трея. Отдельное событие `changes` запускает обработку уведомлений об изменениях.
5. [startup-hooks.ts](../src/renderer/startup-hooks.ts) получает начальное состояние через `getSnapshot` и подписывается на `onSnapshot`. Если данные верны в трее, но отсутствуют в одном окне, проверьте адресата, приватность и проекцию снимка до изменения сетевого кода.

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

- [vacation-notify.tsx](../src/renderer/vacation-notify.tsx) передаёт даты и текст через preload. Обёртка [handle](../src/main/ipc-handlers.ts) проверяет отправителя. [vacation-ipc.ts](../src/main/vacation-ipc.ts) дополнительно проверяет конкретное окно, основной аккаунт, приватность и лимит запросов.
- [vacation.ts](../src/shared/vacation.ts) переводит включительную дату окончания в начало следующего дня. [vacation-reply.ts](../src/main/owa/vacation-reply.ts) разрешает запись только после однозначного ответа `Disabled`. Внешние ответы отключаются. В деморежиме запрос на запись пропускается.
- Для создания встречи через интерфейс и MCP используется общий [MeetingGate](../src/main/meeting-gate.ts). Он проверяет параметры и лимиты, запрашивает подтверждение и только затем вызывает отправку. Для нового действия проверьте, какой механизм согласования подходит именно ему.

## Состояние и хранение

[store.ts](../src/main/store.ts) разделяет настройки JSON и защищённые данные. Для пароля и кеша используется Electron `safeStorage` с DPAPI в Windows. Пароль привязан к серверу. [account-profiles.ts](../src/main/account-profiles.ts) и [account-files.ts](../src/main/account-files.ts) помогают проследить границы профиля. У [заметок](../src/main/note-storage.ts) и [исходящих писем](../src/main/outbox-storage.ts) есть отдельные хранилища.

При добавлении поля определите владельца, срок хранения и поведение при смене аккаунта, выходе, очистке кеша и включении приватности. Передавайте в окно только нужные для отображения данные. Для диагностики используйте обезличенный отчёт. Ограничения защиты от других процессов того же пользователя описаны в [SECURITY.md](../SECURITY.md).

## Как добавить инструмент MCP

Клиент запускает [адаптер](../src/mcp/index.ts) по stdio. [bridge-client.ts](../src/mcp/bridge-client.ts) связывается с [локальным мостом](../src/main/mcp/bridge.ts) на временном порту. Параметры подключения читаются из приватного файла. [Контроллер](../src/main/mcp/controller.ts) управляет доступом и временем жизни моста. Данные, полученные клиентом, могут уйти его провайдеру.

1. Добавьте имя и признак записи в [общий контракт](../src/shared/mcp.ts). Согласуйте параметры с [сервером адаптера](../src/mcp/server.ts) и [схемами почты](../src/mcp/mail-tool-schemas.ts), если инструмент почтовый.
2. Проследите маршрут через [app-mcp.ts](../src/main/mcp/app-mcp.ts) до [календарных](../src/main/mcp/calendar-tools-factory.ts) или [почтовых](../src/main/mcp/mail-tools-factory.ts) обработчиков. Проверяйте разрешение, аккаунт, приватность и входные данные в виджете.
3. Для записи проверьте отмену и отзыв доступа при открытом диалоге. Для чтения проверьте состав ответа с минимальными разрешениями. Ориентиры — [тесты моста](../test/mcpBridge.test.ts), [областей доступа](../test/mcpScopes.test.ts) и [подтверждений](../test/mcpMailApprovals.test.ts).
4. Обновите [описание MCP](MCP.md) и [английскую версию](MCP.en.md). Проверьте адаптер и виджет одной версии.

## Сборка и проверка

[Настройка окружения](../CONTRIBUTING.md) описывает Node.js, Yarn и установку Electron. Для работы без корпоративного аккаунта запустите `yarn dev:demo`. Для проверки примера выше выполните в отдельном терминале из корня проекта следующую команду.

```sh
yarn test test/vacation.test.ts test/vacationIpc.test.ts test/vacationUi.test.ts test/vacationRefreshUi.test.ts
```

Перед PR запустите `yarn lint`, `yarn test:coverage`, `yarn build` и `yarn check:licenses`. Сборка включает проверку типов. [esbuild](../scripts/build-main.mjs) собирает главный процесс, preload и адаптер, [Vite](../vite.config.ts) — интерфейс. [Проверки CI](../.github/workflows/checks.yml) собирают Windows-пакеты и отдельно проверяют адаптер. [Публикация](../.github/workflows/build.yml) идёт из master. См. [подготовку релиза](releases/README.md) и [ручные проверки](TEST-CASES.md) для сценариев на Windows и Exchange.
