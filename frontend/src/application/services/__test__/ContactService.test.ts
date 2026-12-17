import { describe, expect, it, vi } from 'vitest';
import { ContactService } from '../ContactService';

describe('contact submission limits', () => {
  it.each([
    [429, 'Too many messages have been submitted. Please try again later.'],
    [413, 'The contact form is too large. Please shorten your message.'],
    [
      503,
      'The contact form is temporarily unavailable. Please try again later.',
    ],
  ])(
    'shows a useful message and retains the draft on %s',
    async (status, content) => {
      const draft = {
        name: 'Visitor',
        email: 'visitor@example.invalid',
        message: 'Hello',
      };
      const request = vi.fn().mockResolvedValue({ status, data: null });
      const show = vi.fn();
      const service = new ContactService({ request }, { show });
      service.change('name', draft.name);
      service.change('email', draft.email);
      service.change('message', draft.message);

      await service.submit();

      expect(show).toHaveBeenCalledWith({
        title: 'Could not send message',
        content,
        flavor: 'error',
      });
      expect(service.getSnapshot()).toMatchObject({ draft, submitting: false });
    },
  );
});
