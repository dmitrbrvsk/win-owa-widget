import { expect, it } from 'vitest';

import { connect, reply } from './owaFixture';

it.each([false, true])(
    'rechecks file access before each download including session retry (%s)',
    async (retry) => {
        const { client, requests } = connect(
            retry
                ? [reply(), reply('', 440), reply(), reply('secret')]
                : [reply(), reply('secret')],
        );
        const getFiles = () => requests().filter((req) => req.url.includes('GetFileAttachment'));
        const mail = client.mail(() => {
            if (!retry || getFiles().length > 0) throw new Error('revoked');
        });
        await expect(mail.attachment('file')).rejects.toThrow('revoked');
        expect(getFiles()).toHaveLength(retry ? 1 : 0);
    },
);
