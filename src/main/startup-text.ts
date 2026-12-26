type Lang = 'ru' | 'en';

/** Another copy holds the single-instance lock and did not answer the request to quit. */
export function alreadyRunningText(lang: Lang) {
    return lang === 'ru'
        ? {
              message: 'OWA Widget уже запущен',
              detail:
                  'Работающая копия не ответила на просьбу завершиться (так бывает с версиями до 0.1.6). ' +
                  'Закройте её: иконка в области уведомлений (возможно, под стрелкой «^») → правая кнопка → «Выход», ' +
                  'или завершите «OWA Widget.exe» в диспетчере задач. Затем запустите приложение снова.',
              buttons: ['Понятно'],
          }
        : {
              message: 'OWA Widget is already running',
              detail:
                  'The running copy did not respond to a request to quit (this happens with versions before 0.1.6). ' +
                  'Close it: right-click its icon in the notification area (it may be under the “^” arrow) and select “Quit”, ' +
                  'or end “OWA Widget.exe” in Task Manager. Then start the app again.',
              buttons: ['OK'],
          };
}

/** The balloon shown once, on the very first launch. */
export function trayWelcomeText(lang: Lang) {
    return lang === 'ru'
        ? {
              title: 'OWA Widget работает',
              content:
                  'Приложение живёт в области уведомлений (иконка может быть под стрелкой «^»). Закрытие окна его не завершает: «Выход» — в меню иконки или в настройках.',
          }
        : {
              title: 'OWA Widget is running',
              content:
                  'The app lives in the notification area (its icon may be under the “^” arrow). Closing the window does not quit it: use “Quit” in the icon menu or in Settings.',
          };
}
