import { type BrowserWindow } from 'electron';

export function connectionPrompts(
    askNative: (options: Electron.MessageBoxOptions, parent?: BrowserWindow) => Promise<number>,
    uiLang: () => 'ru' | 'en',
) {
    /**
     * Pointing the app at another server sends it the password and the Windows identity, so a change of
     * server is confirmed in a native dialog the page cannot click. Returns false when the person declines.
     */
    async function confirmServerChange(host: string, parent?: BrowserWindow): Promise<boolean> {
        const answer = await askNative(
            {
                type: 'warning',
                title: 'OWA Widget',
                message: `Подключиться к серверу ${host}?`,
                detail:
                    'Приложение будет отправлять на этот сервер ваш логин и пароль (а если логин не указан — данные вашей учётной записи Windows) и читать с него календарь.\n\n' +
                    'Пароль, сохранённый для прежнего сервера, на новый не передаётся: его придётся ввести заново.\n\n' +
                    'Если вы не меняли адрес сервера сами, нажмите «Отмена».',
                buttons: ['Отмена', 'Подключиться'],
                defaultId: 0,
                cancelId: 0,
                noLink: true,
            },
            parent,
        );
        return answer === 1;
    }

    /** Recovery can spend another domain login attempt; only a native answer authorizes it. */
    async function confirmAuthenticationRetry(parent?: BrowserWindow): Promise<boolean> {
        const ru = uiLang() !== 'en';
        return (
            (await askNative(
                {
                    type: 'warning',
                    title: 'OWA Widget',
                    message: ru ? 'Повторить вход в Exchange?' : 'Retry signing in to Exchange?',
                    detail: ru
                        ? 'Предыдущий вход завершился ошибкой. Проверьте логин и пароль: повторные ошибки могут заблокировать учетную запись компании. Если вы не запрашивали повторный вход, нажмите «Отмена».'
                        : 'The previous sign-in failed. Check your credentials: repeated failures can lock your company account. If you did not request another sign-in, press Cancel.',
                    buttons: ru ? ['Отмена', 'Повторить вход'] : ['Cancel', 'Retry sign-in'],
                    defaultId: 0,
                    cancelId: 0,
                    noLink: true,
                },
                parent,
            )) === 1
        );
    }

    return { confirmServerChange, confirmAuthenticationRetry };
}
