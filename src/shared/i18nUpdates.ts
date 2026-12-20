// Strings of the updates section (kept apart from i18n.ts).

export const ruUpdates = {
    updatesTitle: 'Обновления',
    updatesHint:
        'Проверка обращается к GitHub за номером последнего релиза. Календарь и учетные данные не передаются. В подписанной установленной копии можно скачать и установить обновление прямо из виджета.',
    updatesCheck: 'Проверить обновления',
    updatesRecheck: 'Повторить проверку',
    updatesRecheckHint: 'Не удалось проверить релиз. Перед установкой повторите проверку.',
    updatesChecking: 'Проверяем GitHub…',
    updatesCurrent: (v: string) => `У вас актуальная версия ${v}`,
    updatesAvailable: (v: string) => `Доступна версия ${v}`,
    updatesDownload: 'Открыть релиз на GitHub',
    updatesDownloadNow: 'Скачать обновление',
    updatesDownloading: (p: number) => `Загрузка обновления… ${p}%`,
    updatesDownloaded: 'Обновление загружено',
    updatesChanged: 'Релиз изменился. Проверьте обновления в настройках еще раз',
    updatesSignatureFailed: 'Не удалось подтвердить подпись обновления',
    updatesReplaced:
        'Файл не совпадает с текущим релизом или его не удалось проверить. Скачайте обновление заново',
    updatesDownloadFailed: 'Загрузка не удалась. Попробуйте еще раз',
    updatesInstallNow: 'Установить и перезапустить',
    updatesInstallConfirm: (v: string) => `Установить версию ${v} и перезапустить OWA Widget?`,
    updatesInstallConfirmDetail:
        'Виджет закроется, установщик обновит его и снова запустит. Настройки и пароль сохранятся.',
    updatesVersion: (v: string) => `Установлена версия ${v}`,
    updatesAuto: 'Уведомлять о новых версиях',
    updatesAutoHint:
        'Проверка стабильных релизов на GitHub при запуске и не чаще раза в 24 часа. Данные календаря и учетные данные не передаются. Можно отключить в любой момент.',
    updatesEnable: 'Разрешить',
    updatesNoticeBody: 'Откройте страницу GitHub, чтобы скачать и установить новую версию.',
    updatesNoticeBodyInstall: 'Скачайте обновление в виджете или откройте страницу GitHub.',
    updatesInstall: 'Обновить',
    updatesLater: 'Позже',
};

export const enUpdates = {
    updatesTitle: 'Updates',
    updatesHint:
        'The check asks GitHub for the latest release version. Calendar data and credentials are never sent. A signed, installed copy can download and install the update right from the widget.',
    updatesCheck: 'Check for updates',
    updatesRecheck: 'Retry check',
    updatesRecheckHint: 'Could not verify the release. Check again before installing.',
    updatesChecking: 'Checking GitHub…',
    updatesCurrent: (v: string) => `Your version ${v} is up to date`,
    updatesAvailable: (v: string) => `Version ${v} is available`,
    updatesDownload: 'Open release on GitHub',
    updatesDownloadNow: 'Download update',
    updatesDownloading: (p: number) => `Downloading update… ${p}%`,
    updatesDownloaded: 'Update downloaded',
    updatesChanged: 'The release changed. Check for updates again in Settings',
    updatesSignatureFailed: 'Could not verify the update signature',
    updatesReplaced:
        'The file no longer matches the release or could not be verified. Download the update again',
    updatesDownloadFailed: 'Download failed. Try again',
    updatesInstallNow: 'Install and restart',
    updatesInstallConfirm: (v: string) => `Install version ${v} and restart OWA Widget?`,
    updatesInstallConfirmDetail:
        'The widget closes, the installer updates it and starts it again. Settings and password are kept.',
    updatesVersion: (v: string) => `Installed version: ${v}`,
    updatesAuto: 'Notify about new versions',
    updatesAutoHint:
        'Checks for stable releases on GitHub at startup and no more than once every 24 hours. No calendar data or credentials are sent. You can disable checks at any time.',
    updatesEnable: 'Allow',
    updatesNoticeBody: 'Open the GitHub release to download and install the new version.',
    updatesNoticeBodyInstall: 'Download the update in the widget or open the GitHub release.',
    updatesInstall: 'Update',
    updatesLater: 'Later',
};
