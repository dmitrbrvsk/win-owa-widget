/** Runs tasks one after another; a few may wait, more than that is a page in a loop. */
export class SerialQueue {
    private tail: Promise<unknown> = Promise.resolve();
    private waiting = 0;

    constructor(private readonly maxWaiting = 5) {}

    run<T>(task: () => Promise<T>): Promise<T> {
        if (this.waiting > this.maxWaiting)
            return Promise.reject(new Error('Слишком много запросов к серверу — подождите'));
        this.waiting += 1;
        const result = this.tail.then(task).finally(() => {
            this.waiting -= 1;
        });
        this.tail = result.catch(() => {});
        return result;
    }
}
