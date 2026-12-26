import { expect, it, vi } from 'vitest';

import { mailDialogs } from '../src/main/mcp/mailConfirm';
import { MailTools } from '../src/main/mcp/toolsMail';
import { createMessageSoap } from '../src/main/owa/mailSendSoap';

import { context, deps, mailAccess } from './mcpMailEnv';

const letter = { to: ['a@example.test'], cc: [], subject: 'Review', body: '<Draft>' };
it('persists in Exchange Drafts only, with distinct consent and no send permission', async () => {
    const api = deps();
    api.saveDraft = vi.fn(async () => {});
    const ctx = context(mailAccess({ allowMailSend: false, allowMailDraft: true }));
    const tools = new MailTools(api);
    const result = await tools.handle('save_mail_draft', letter, ctx);
    expect(result).toMatchObject({ saved: true, sent: false });
    expect(api.send).not.toHaveBeenCalled();
    const question = vi.mocked(api.approve).mock.calls[0][0];
    expect(mailDialogs(question, true, 'Work')[0].buttons).toEqual(['Cancel', 'Save']);
    const xml = createMessageSoap(vi.mocked(api.saveDraft).mock.calls[0][0], 'draft');
    expect(xml).toContain('MessageDisposition="SaveOnly"');
    expect(xml).toContain('Id="drafts"');
    expect(xml).not.toContain('SendAndSaveCopy');
    expect(xml).toContain('&lt;Draft&gt;');
});
it('does not save or send when approval is revoked', async () => {
    const api = deps();
    api.saveDraft = vi.fn(async () => {});
    const access = mailAccess({ allowMailDraft: true });
    vi.mocked(api.approve).mockImplementation(async () => {
        access.allowMailDraft = false;
    });
    await expect(
        new MailTools(api).handle('save_mail_draft', letter, context(access)),
    ).rejects.toMatchObject({ code: 'setting_disabled' });
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(api.send).not.toHaveBeenCalled();
});
