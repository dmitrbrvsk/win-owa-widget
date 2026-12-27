export const ruWelcome = {
    welcomeSkip: 'Пропустить',
    welcomeBack: 'Назад',
    welcomeNext: 'Далее',
    welcomeDone: 'Готово',
    welcomeToSettings: 'Перейти к настройкам',
    welcomeShow: 'Показать знакомство с приложением',
    welcomeShowHint: 'Повторить знакомство с приложением без изменения настроек.',
    welcomeStep: (n: number, of: number) => `Шаг ${n} из ${of}`,
    welcome1Title: 'Календарь живёт в области уведомлений',
    welcome1Body:
        'Приложение не занимает место на панели задач: оно работает рядом с часами, а иконка показывает, сколько осталось до ближайшей встречи.',
    welcome1A:
        'На Windows 11 новая иконка прячется под стрелкой «^» — перетащите её на панель, чтобы была на виду',
    welcome1B: 'Щелчок по иконке открывает окно с расписанием дня, повторный — закрывает',
    welcome1C: 'Закрытие окна не завершает приложение: «Выход» — в меню иконки по правой кнопке',
    welcome2Title: 'Подключение к рабочему календарю',
    welcome2Body:
        'Нужен адрес вашего OWA — тот, что в адресной строке браузера, когда вы открываете почту (например, mail.company.ru). Адрес почты не подойдёт.',
    welcome2A:
        'Если логин и пароль оставить пустыми, вход пойдёт под вашей учётной записью Windows',
    welcome2B:
        'Пароль шифруется средствами Windows, привязывается к этому серверу и уходит только на него',
    welcome2C:
        'Приложение читает только календарь и ничего не отправляет никуда, кроме вашего сервера',
    welcome3Title: 'День перед глазами',
    welcome3Body:
        'В окне у иконки — ближайшая встреча с кнопкой «Подключиться», полоса дня и таймлайн с красной линией «сейчас».',
    welcome3A: 'Ctrl+F или «/» — поиск по встречам, Esc закрывает',
    welcome3B: 'Правая кнопка на встрече копирует название, ссылку или всё сразу',
    welcome3C:
        'На приглашения можно ответить «Принять», «Под вопросом» или «Отклонить», не открывая Outlook',
    welcome4Title: 'Напоминания и новые встречи',
    welcome4Body:
        'За несколько минут до начала приложение напомнит о встрече — уведомлением Windows с кнопками или собственным окном, если уведомления выключены.',
    welcome4A:
        'Кнопка «+» создаёт встречу с приглашениями; перед отправкой Windows покажет, кому они уйдут',
    welcome4B: 'Кнопка с календарём ищет время, когда свободны все участники',
    welcome4C: 'Как часто обновлять календарь, за сколько минут напоминать и чем — настраивается',
    diagnostics: 'Диагностика',
    logHint:
        'Журнал работы: адреса запросов, коды ответов и ошибки. Паролей, cookie и содержимого встреч в нём нет.',
    openLog: 'Открыть папку с журналом',
    clearCache: 'Сбросить кэш',
    clearCacheHint:
        'Удаляет сохраненный список встреч и сеанс на сервере. Пароль и настройки остаются. После ошибки входа нажмите «Проверить подключение» и подтвердите повторную попытку: сброс кеша ее не разрешает.',
    cacheCleared: 'Кэш сброшен, календарь загружается заново',
    // search
    search: 'Поиск',
    searchPlaceholder: 'Поиск по встречам',
    searchClose: 'Закрыть поиск',
    searchHint:
        'Ищу по названию, организатору, месту, категории и описанию загруженных встреч (7 дней назад и 30 вперёд). Участников здесь нет — искать по ним можно в расширенном поиске.',
    searchNothing: 'Ничего не найдено',
    searchFound: (n: number) => `Найдено: ${n}`,
    searchLimited: (n: number) => `Показаны первые ${n}. Уточните запрос, чтобы увидеть остальные`,
    searchResults: 'Результаты поиска',
    // create a meeting
};

export const enWelcome: typeof ruWelcome = {
    welcomeSkip: 'Skip',
    welcomeBack: 'Back',
    welcomeNext: 'Next',
    welcomeDone: 'Done',
    welcomeToSettings: 'Go to settings',
    welcomeShow: 'Show the introduction again',
    welcomeShowHint: 'Replay the introduction without changing your settings.',
    welcomeStep: (n, of) => `Step ${n} of ${of}`,
    welcome1Title: 'The calendar lives in the notification area',
    welcome1Body:
        'The app takes no room on the taskbar: it sits next to the clock, and its icon counts down to the next meeting.',
    welcome1A:
        'Windows 11 hides a new icon behind the "^" arrow — drag it onto the taskbar to keep it in sight',
    welcome1B: 'Clicking the icon opens the day; clicking it again closes it',
    welcome1C:
        'Closing the window does not quit the app: "Quit" is in the icon\u2019s right-click menu',
    welcome2Title: 'Connecting to your work calendar',
    welcome2Body:
        'You need your OWA address — the one in the browser\u2019s address bar when you open your mail (mail.company.com, say). An e-mail address will not do.',
    welcome2A: 'Leave the user name and password empty to sign in with your Windows account',
    welcome2B: 'The password is encrypted by Windows, bound to this server and sent to it alone',
    welcome2C: 'The app reads the calendar only, and sends nothing anywhere but your own server',
    welcome3Title: 'Your day at a glance',
    welcome3Body:
        'The window at the icon shows the next meeting with a Join button, the whole day as a strip, and a timeline with a red "now" line.',
    welcome3A: 'Ctrl+F or "/" searches the meetings; Esc closes the search',
    welcome3B: 'Right-click a meeting to copy its title, its link, or both with the time',
    welcome3C: 'Invitations can be accepted, marked tentative or declined without opening Outlook',
    welcome4Title: 'Reminders and new meetings',
    welcome4Body:
        'A few minutes before a meeting the app reminds you — with a Windows notification with buttons, or its own window when notifications are off.',
    welcome4A:
        'The "+" button creates a meeting; before the invitations go out, Windows shows who will get them',
    welcome4B: 'The calendar button finds a time when everyone is free',
    welcome4C: 'How often to refresh, how early to remind and in which way are all settings',
    diagnostics: 'Diagnostics',
    logHint:
        'Activity log: request addresses, response codes and errors. No passwords, cookies or meeting contents.',
    openLog: 'Open log folder',
    clearCache: 'Reset cache',
    clearCacheHint:
        'Forgets the saved meeting list and server session. Your password and settings stay. After a sign-in failure, use Test connection and confirm the retry; resetting the cache does not allow another login.',
    cacheCleared: 'Cache reset, reloading the calendar',
    search: 'Search',
    searchPlaceholder: 'Search meetings',
    searchClose: 'Close search',
    searchHint:
        'Searches the title, organizer, location, category and description of the loaded meetings (7 days back and 30 ahead). Attendees are not listed here; use the advanced search to find meetings by them.',
    searchNothing: 'Nothing found',
    searchFound: (n) => `Found: ${n}`,
    searchLimited: (n) => `Showing the first ${n}. Refine the search to see the rest`,
    searchResults: 'Search results',
};
