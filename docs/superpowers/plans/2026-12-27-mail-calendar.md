# Mail and Calendar Together: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Подсказки адресатов, свободное время в письме, встреча из письма и ответ на приглашение прямо из окна почты.

**Architecture:** Всё строится на готовых частях: `PeopleField`, `shareTime`, окно «Найти время», ответы на приглашения карточки встречи. Окно почты передаёт только намерение; участников и связь письма со встречей определяет главный процесс.

**Tech Stack:** Electron, React, TypeScript, Vitest + jsdom (`test/uiWidget.ts`), Yarn.

**Spec:** `docs/superpowers/specs/2026-12-27-mail-calendar-design.md`

**Start:** после слияния этапа 2 почты, ветка `feat/mail-calendar` от `master`. План составлен по незаконченной ветке `feat/mail-stage-2`: перед каждой задачей сверить имена с кодом.

## Global Constraints

- Письмо или ответ на приглашение не уходит без нажатия человека.
- Нет уверенного соответствия письма и встречи: нет кнопок ответа.
- В письмо не попадают названия встреч, имена участников чужих встреч и названия аккаунтов.
- Занятость, которую не удалось получить, не выдаётся за свободное время.
- Все проверки (окно, аккаунт, приватность, лимиты) в главном процессе; ничего нового не пишется на диск и в общий снимок окон.
- Темы, адреса и тексты писем не попадают в лог. Сбой почты не ломает календарь.
- Новых функций нет в списке «Входящие · по письмам (EWS)».
- Тексты на русском и английском; файлы `src` в kebab-case, до 300 строк; новые UI-тесты добавляются в `exclude` обоих tsconfig.
- После каждой задачи зелёные `yarn typecheck`, `yarn lint`, `yarn test` (два теста `mcpCli` падают на Node 26.14.0).
- Новые каналы IPC добавляются в `test/preload.test.ts`. Лимиты `test/productionBundles.test.ts` (main 990 000, preload 11 000) поднимаются в задаче, что их превысит, с комментарием о причине.
- Обновляются `docs/MAIL.md`, `docs/MAIL.en.md`, `docs/SECURITY-MODEL.md`, `docs/SECURITY-MODEL.en.md`.
- Коммиты без `Co-Authored-By`.

## Review Focus

1. Пока грузилась занятость, пользователь продолжил печатать: набранное остаётся (задача 3).
2. «Встреча» из своего письма в «Отправленных»: себя среди участников нет (задача 4).
3. Окно «Найти время» уже открыто с набранными участниками: они заменяются полностью (задача 4).
4. Приглашение на перенесённое повторение серии, которого нет в загруженном календаре: кнопок нет, соседнее повторение не берётся (задача 5).
5. Встречу отменили или удалили после открытия письма: кнопки исчезают (задача 6).

---

### Task 1: Что отдаёт настоящий Exchange (делает пользователь)

Кода нет. Задачи 2–4 от результата не зависят, задачи 5–6 без него не начинаются.

- [ ] **Step 1:** Открыть OWA в браузере, DevTools → Network, открыть приглашение на разовую встречу, на серию и на перенесённое повторение.
- [ ] **Step 2:** В ответе `GetConversationItems` отметить наличие и значения `ItemClass`, `Start`, `End`, `Location`, `AssociatedCalendarItemId`, `UID`, `CalendarItemType`.
- [ ] **Step 3:** В ответе `GetCalendarView` той же встречи сравнить `ItemId.Id` с `AssociatedCalendarItemId`, а `SeriesId` / `UID` с `UID` письма.
- [ ] **Step 4:** В окне почты виджета поставить флаг на приглашение. Записать, получилось ли.
- [ ] **Step 5:** Вписать результаты под эту задачу (без тем и адресов). Нет `AssociatedCalendarItemId` и `UID`: сообщить пользователю до задачи 5.

---

### Task 2: Подсказки адресатов

**Files:**
- Create: `src/renderer/mail-recipients.tsx`, `test/mailRecipientsUi.test.ts`
- Modify: `src/renderer/mail-composer.tsx`, `src/renderer/mail.tsx`, `tsconfig*.json`, тесты, набирающие адреса (`test/mailWindowUi.test.ts`, `test/mailPolishUi.test.ts`)

**Interfaces:**
- Consumes: `PeopleField` (`Props` из `use-people-field.ts`), `parseAddressList`, `localPeople`, `mergePeople`, `useFrequent`.
- Produces:
  - `interface Recipients { to: string[]; cc: string[]; toDraft: string; ccDraft: string }`
  - `finishRecipients(value: Recipients): { to: string[]; cc: string[] } | { invalid: string } | { empty: true } | { tooMany: true }`
  - `MailRecipients({ snap, en, value, disabled, onChange }: { snap: Snapshot; en: boolean; value: Recipients; disabled: boolean; onChange(value: Recipients): void })`
  - `MailComposer` получает проп `snap: Snapshot`.

- [ ] **Step 1: Написать падающие тесты**

```ts
const none = { to: [], cc: [], toDraft: '', ccDraft: '' };
it('turns typed text into an address', () =>
    expect(finishRecipients({ ...none, toDraft: 'a@example.com' })).toEqual({ to: ['a@example.com'], cc: [] }));
it('reports text that is not an address', () =>
    expect(finishRecipients({ ...none, toDraft: 'ivan' })).toEqual({ invalid: 'ivan' }));
it('needs a recipient', () => expect(finishRecipients(none)).toEqual({ empty: true }));
it('allows 20 addresses in both fields together', () =>
    expect(finishRecipients({ ...none, to: addresses(15), cc: addresses(6, 'c') })).toEqual({ tooMany: true }));
```

UI (`resolvePeople` отвечает `[{ name: 'Пётр', email: 'p@example.com' }]`):
- `'sends the picked person'`: набрать `pet`, выбрать подсказку, отправить; `mailSend` получил `to: ['p@example.com']`.
- `'asks the directory of the selected account'`: `resolvePeople` вызван с `('pet', 'work')`. Источник — `snap.selectedAccountId`, а не проп `account`.
- `'does not offer for Cc an address already in To'`.
- `'keeps the letter when a draft is not an address'`: `mailSend` не вызван, ошибка видна.

- [ ] **Step 2:** `yarn vitest run test/mailRecipientsUi.test.ts` → FAIL: модуля нет.
- [ ] **Step 3: Реализовать** `mail-recipients.tsx`, заменить в редакторе `AddressField` и поля `to` / `cc`. Чипы и недописанный текст считаются набранным для `useUnsavedInput`. Обновить прежние тесты и `docs/MAIL*.md`.
- [ ] **Step 4:** `yarn typecheck && yarn lint && yarn test` → PASS.
- [ ] **Step 5: Commit** `feat(mail): suggest recipients while typing`

---

### Task 3: Свободное время в письме

**Files:**
- Create: `src/shared/mail-free-time.ts`, `src/renderer/mail-free-time.tsx`, `test/mailFreeTime.test.ts`, `test/mailFreeTimeUi.test.ts`
- Modify: `src/renderer/mail-composer.tsx`, `tsconfig*.json`

**Interfaces:**
- Consumes: `shareRequest(now, days)`, `shareTime(result, settings, now)` из `shared/share-time.ts`; `api.getAvailability(request, source)`.
- Produces:
  - `freeTimeDays(now: Date, workdayEndHour: number): number` — календарных дней от сегодня, чтобы в них вошли 5 рабочих (пн–пт); сегодня после конца рабочего дня не считается.
  - `insertOwnLines(body: string, text: string, at: number): string | undefined` — текст на своих строках; `undefined`, если длиннее `MAIL_BODY_LIMIT`.
  - `FreeTimeButton({ snap, en, disabled, onText, onError }: { snap: Snapshot; en: boolean; disabled: boolean; onText(text: string): void; onError(message: string): void })`

Настройки `shareTime`: `minutes: 30`, `showWeekends: false`, `zone` из `Intl.DateTimeFormat().resolvedOptions().timeZone`, `ru: !en`, часы из `snap.settings`.

- [ ] **Step 1: Написать падающие тесты**

```ts
it.each([
    ['2026-12-28T10:00', 5], // Monday
    ['2027-01-01T10:00', 7], // Friday morning
    ['2027-01-01T19:00', 8], // Friday evening
    ['2027-01-02T12:00', 7], // Saturday
])('covers five working days from %s', (now, days) =>
    expect(freeTimeDays(new Date(now), 18)).toBe(days));
it('puts the text on its own lines', () => {
    expect(insertOwnLines('ab', 'X', 1)).toBe('a\nX\nb');
    expect(insertOwnLines('', 'X', 0)).toBe('X');
    expect(insertOwnLines('a'.repeat(MAIL_BODY_LIMIT), 'X', 0)).toBeUndefined();
});
```

UI:
- `'inserts the free intervals at the cursor'`: текст содержит `I am available (`.
- `'keeps what was typed while the answer was coming'` (Review Focus 1).
- `'leaves the letter alone when busy time cannot be read'`: `self.failed` → `Could not read your calendar`.
- `'says there is no free time'`: всё занято → `No free time found`.

Русские тексты ошибок: «Не удалось получить вашу занятость», «Свободных окон не найдено».

- [ ] **Step 2:** `yarn vitest run test/mailFreeTime.test.ts test/mailFreeTimeUi.test.ts` → FAIL.
- [ ] **Step 3: Реализовать.** Кнопка «Вставить свободное время» / `Insert free time` под полем текста; вставка через функциональное обновление состояния. Дописать `docs/MAIL*.md`.
- [ ] **Step 4:** `yarn typecheck && yarn lint && yarn test` → PASS.
- [ ] **Step 5: Commit** `feat(mail): insert free time into a letter`

---

### Task 4: Встреча из письма

**Files:**
- Create: `src/shared/find-time.ts`, `test/findTime.test.ts`, `test/findTimeUi.test.ts`
- Modify: `src/shared/mail.ts`, `src/shared/ipc-types.ts`, `src/shared/smart-availability.ts`, `src/preload/index.ts`, `src/main/mail-loaded.ts`, `src/main/mail-session.ts`, `src/main/mail-ipc.ts`, `src/main/register-ipc.ts`, `src/main/widget-windows.ts`, `src/main/app-windows.ts`, `src/renderer/mail-reader.tsx`, `src/renderer/use-availability.ts`, `src/renderer/use-smart-attendees.ts`, `src/renderer/availability.tsx`, demo и mock API, `test/mailIpc.test.ts`

**Interfaces:**
- Produces:
  - `type MailEnvelope = Pick<MailMessage, 'subject' | 'from' | 'to' | 'cc' | 'recipientsIncomplete'>`
  - `interface FindTimeRequest { title: string; required: string[]; optional: string[]; left: number; hidden: boolean }`
  - `findTimeRequest(mail: MailEnvelope, own?: string): FindTimeRequest`
  - `MailApi.mailFindTime(account: string, message: string): Promise<void>` (`owa:mailFindTime`)
  - `getFindTime(): Promise<FindTimeRequest | null>` (`owa:getFindTime`), `onFindTime(cb): () => void` (`owa:findTime`)
  - `MailSession.envelope(account: unknown, id: unknown): MailEnvelope` — только из загруженного письма
  - зависимость `registerMail`: `findTime(sender: WebContents, mail: MailEnvelope): Promise<void>` — берёт `calendar.ownAddress()`, проверяет контекст, зовёт `openAvailability`
  - `openAvailability(request?: FindTimeRequest, accountId?: string)`
  - `useSmartAttendees(...).load(lists: AttendeeLists)` — заменяет участников и чистит черновики
  - `smartMeetingPrefill(option, required, optional, title?: string)`

- [ ] **Step 1: Написать падающие тесты**

```ts
const at = (address: string) => ({ name: '', address });
const mail = {
    subject: 'Re: FW: Бюджет',
    from: at('a@x.com'),
    to: [at('me@x.com'), at('b@x.com')],
    cc: [at('c@x.com'), at('a@x.com')],
};
it('splits the people of a letter into required and optional', () =>
    expect(findTimeRequest(mail, 'Me@x.com')).toEqual({
        title: 'Бюджет', required: ['a@x.com', 'b@x.com'], optional: ['c@x.com'], left: 0, hidden: false,
    }));
it('leaves the user out of their own letter', () => // Review Focus 2
    expect(findTimeRequest({ ...mail, from: at('me@x.com') }, 'me@x.com').required).not.toContain('me@x.com'));
it('keeps 20 people, the required ones first', () => {
    const request = findTimeRequest({ ...mail, to: people(25) }, 'me@x.com');
    expect([request.required.length, request.optional.length, request.left]).toEqual([20, 0, 7]);
});
```

`test/mailIpc.test.ts`:
- `'builds the meeting from the letter the main process loaded'`: `findTime` получил тему и адреса загруженного письма.
- `'refuses a letter that was never loaded'` → `MAIL_STALE`; чужое окно → отказ.

`test/findTimeUi.test.ts`:
- `'replaces the participants and drafts of an open window'` (Review Focus 3).
- `'shows the subject and who was left out'`: `Subject: Бюджет`, `7 more people were not added`.
- `'passes the subject on to the meeting form'`: `openCreateMeeting` получил `title: 'Бюджет'`.

Приватность: после `forgetDrafts()` ожидающий запрос пуст (тест рядом с существующими тестами окон).

- [ ] **Step 2:** `yarn vitest run test/findTime.test.ts test/findTimeUi.test.ts test/mailIpc.test.ts` → FAIL.
- [ ] **Step 3: Реализовать.** `openAvailability` сейчас передаётся как обработчик клика (`tray-menu.ts`, `schedule-ipc.ts`, `index.ts`): после появления параметров везде обернуть в `() => openAvailability()`, иначе в `request` попадёт пункт меню. `MAX_PEOPLE` — предел участников; тема без всех ведущих `Re:` / `Fw:` / `Fwd:`, не длиннее `MAX_MEETING_TITLE`. Открытое окно другого аккаунта закрывается и открывается заново. Кнопка «Встреча» / `Meeting` рядом с ответами, не для черновиков и не в классическом списке. Тексты: «Тема: …», «Ещё N участников не добавлены», «В письме показаны не все получатели». Дописать `docs/MAIL*.md`.
- [ ] **Step 4:** `yarn typecheck && yarn lint && yarn test` → PASS.
- [ ] **Step 5: Commit** `feat(mail): find time for a meeting from a letter`

---

### Task 5: Связь приглашения со встречей

Начинать после задачи 1; поля ниже поправить по её результату.

**Files:**
- Create: `src/shared/mail-invitation.ts`, `src/main/mail-invitation.ts`, `test/mailInvitation.test.ts`
- Modify: `src/shared/mail.ts`, `src/main/owa/mail-types.ts`, `src/main/owa/mail-parsers-core.ts`, `src/main/mail-browse.ts`, `src/main/calendar-event-index.ts`, `src/main/calendar-accounts.ts`, `src/main/mail-ipc.ts`, `src/main/register-ipc.ts`, `test/mailIpc.test.ts`

**Interfaces:**
- Produces:
  - `interface InvitationLink { calendarItemId?: string; uid?: string; recurringMaster?: boolean }`
  - `interface MailInvitation { start?: string; end?: string; location?: string; eventId?: string; series?: boolean; link?: InvitationLink }`; `MailMessage.invitation?: MailInvitation`
  - `matchInvitation(subject: string, invitation: MailInvitation, events: readonly CalendarEvent[], now: Date): { event: CalendarEvent; series: boolean } | undefined`
  - `resolveInvitations(messages: MailMessage[], events: readonly CalendarEvent[], localId: (rawId: string) => string | undefined, now: Date): MailMessage[]` — ставит `eventId` / `series` и всегда удаляет `link`
  - `CalendarAccounts.localId(accountId: string, rawId: string): string | undefined` (без аккаунтов локальный id равен исходному)

`invitation` заполняется только при `ItemClass`, начинающемся с `IPM.Schedule.Meeting.Request`.

- [ ] **Step 1: Написать падающие тесты** (`event(id, start, extra)` строит `CalendarEvent` часовой длины с темой `Бюджет`)

```ts
it('finds the meeting by its calendar id', () =>
    expect(match({ link: { calendarItemId: 'b' } }, [event('a'), event('b')])?.event.id).toBe('b'));
it('answers a whole series at its next occurrence', () =>
    expect(match({ start: past, link: { uid: 's', recurringMaster: true } }, series('s')))
        .toMatchObject({ series: true, event: { start: nextStart } }));
it('does not take a neighbouring occurrence for a moved one', () => // Review Focus 4
    expect(match({ start: moved, end: movedEnd, link: { uid: 's' } }, series('s'))).toBeUndefined());
it('falls back to the same time and subject when exactly one fits', () => {
    expect(match({ start, end }, [event('a', start)])?.event.id).toBe('a');
    expect(match({ start, end }, [event('a', start), event('b', start)])).toBeUndefined();
});
it('never lets the server link reach the window', () =>
    expect(resolve([letter], events, () => undefined)[0].invitation).toEqual({ start, end }));
```

- [ ] **Step 2:** `yarn vitest run test/mailInvitation.test.ts` → FAIL.
- [ ] **Step 3: Реализовать.** Порядок: `calendarItemId === id`; при `uid` — повторение с `seriesId === uid` и тем же началом, а для `recurringMaster` иначе ближайшее с `end > now`; затем начало, конец и тема. `mail-ipc` пропускает ответы `mailThread` и `mailMessage` через `resolveInvitations` по событиям аккаунта окна (сырые id сервиса, затем `localId`).
- [ ] **Step 4 (только если в задаче 1 флаг не поставился):** тест `'flags a meeting letter as a plain item'` на `updateItemsPayload` (`Item.__type === 'Item:#Exchange'` для `Flag` на письме-встрече, `Message:#Exchange` для остальных и для `IsRead`); добавить `MailItemRef.meeting?: boolean` из загруженного письма.
- [ ] **Step 5:** `yarn typecheck && yarn lint && yarn test` → PASS.
- [ ] **Step 6: Commit** `feat(mail): link an invitation to the calendar meeting`

---

### Task 6: Карточка приглашения в письме

**Files:**
- Create: `src/renderer/use-reply.ts`, `src/renderer/reply-controls.tsx`, `src/renderer/mail-invitation-card.tsx`, `test/mailInvitationUi.test.ts`
- Modify: `src/renderer/use-event-detail.ts`, `src/renderer/meeting-actions.tsx` (блок `canRespond` переезжает без изменения поведения), `src/renderer/mail-reader.tsx`, `src/renderer/mail-thread.tsx`, `src/renderer/mail.tsx`, `src/shared/mail-demo.ts`, `src/renderer/mail-mock.ts`, `tsconfig*.json`

**Interfaces:**
- Consumes: `MailMessage.invitation` (задача 5), `conflictsOf(target, events)`, `useToast`, `Toast`.
- Produces:
  - `useReply(event: CalendarEvent, options: { t: Dict; lang: Lang; toast: ShowToast; series?: boolean })` → `{ busy, setBusy, series, setSeries, notify, setNotify, respond, reply, setReply }`
  - `ReplyControls(props: ReturnType<typeof useReply> & { event: CalendarEvent; events: CalendarEvent[]; t: Dict; lang: Lang; toast: ShowToast })`
  - `MailInvitationCard({ message, snap }: { message: MailMessage; snap: Snapshot })`

- [ ] **Step 1: Перенести ответы в `use-reply.ts` и `reply-controls.tsx`.** `yarn test` → PASS без правок прежних тестов. **Commit** `refactor: share the invitation reply controls`
- [ ] **Step 2: Написать падающие тесты**
  - `'shows the time, the place and what it overlaps'`.
  - `'answers the calendar meeting'`: `Accept` → `respond('ev', 'accept')`.
  - `'answers the whole series for a series invitation'`: `respond('ev', 'accept', { series: true, notify: true })`.
  - `'sends to OWA when the meeting was not found'`: есть `Reply in OWA` / «Ответить можно в OWA», кнопок нет.
  - `'offers nothing for the own or a cancelled meeting'`.
  - `'drops the buttons when the meeting leaves the calendar'` (Review Focus 5): новый снимок без события.
- [ ] **Step 3:** `yarn vitest run test/mailInvitationUi.test.ts` → FAIL.
- [ ] **Step 4: Реализовать карточку** над текстом письма; событие берётся из `snap.events` по `eventId`. В демо добавить приглашение, совпадающее с демонстрационной встречей без ответа. Дописать `docs/MAIL*.md` и `docs/SECURITY-MODEL*.md`.
- [ ] **Step 5:** `yarn typecheck && yarn lint && yarn test` → PASS.
- [ ] **Step 6: Commit** `feat(mail): answer an invitation from the letter`
