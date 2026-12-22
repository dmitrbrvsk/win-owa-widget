import { OwaError } from './errors';

export class OwaResponseLimitError extends OwaError {
    constructor() {
        super('server', 'Сервер прислал слишком большой ответ');
    }
}
