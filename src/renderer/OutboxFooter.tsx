export function DeliveryFooter({
    ru,
    demo,
    scheduled,
    disabled,
}: {
    ru: boolean;
    demo: boolean;
    scheduled: boolean;
    disabled: boolean;
}) {
    const sample = ru ? 'Демо. Письма не отправляются.' : 'Demo. No emails will be sent.';
    const help = ru
        ? 'Отправка с этого компьютера. Если виджет закрыт, нет связи или включена приватность, письмо подождет.'
        : 'Sent from this computer. Delivery waits while the app is closed, offline or in privacy mode.';
    return (
        <>
            <p className='hint'>{demo ? sample : help}</p>
            <button className='btn primary' type='submit' disabled={disabled}>
                {scheduled ? (ru ? 'Запланировать' : 'Schedule') : ru ? 'Отправить' : 'Send'}
            </button>
        </>
    );
}

export function deliveryMessage(ru: boolean) {
    return {
        queued: ru ? 'Добавлено в очередь' : 'Queued',
        cancelled: ru ? 'Отправка отменена' : 'Sending cancelled',
        removed: ru ? 'Удалено из очереди' : 'Removed from outbox',
    };
}
