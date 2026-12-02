import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = {
  signInWithPassword: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  getClaims: vi.fn(),
};
vi.mock('./supabase', () => ({ supabase: { auth, from: vi.fn() } }));

const { authProvider, canAccessAs } = await import('./authProvider');

describe('canAccessAs', () => {
  it("follows Nest's rules: accounts and the audit log for admins, deleting messages too", () => {
    expect(canAccessAs('editor', 'products', 'edit')).toBe(true);
    expect(canAccessAs('editor', 'users', 'list')).toBe(false);
    expect(canAccessAs('editor', 'audit-log', 'list')).toBe(false);
    expect(canAccessAs('editor', 'contact-messages', 'delete')).toBe(false);
    expect(canAccessAs('admin', 'users', 'list')).toBe(true);
    expect(canAccessAs('admin', 'contact-messages', 'delete')).toBe(true);
    expect(canAccessAs('customer', 'products', 'list')).toBe(false);
    expect(canAccessAs(null, 'products', 'list')).toBe(false);
  });
});

describe('authProvider', () => {
  beforeEach(() => vi.clearAllMocks());

  it('signs in with the captcha token', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    auth.getClaims.mockResolvedValue({
      data: { claims: { user_role: 'editor' } },
    });

    await authProvider.login({
      email: 'e@example.com',
      password: 'p',
      captchaToken: 't',
    });

    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'e@example.com',
      password: 'p',
      options: { captchaToken: 't' },
    });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('lets no customer in: signs them out again on this device', async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    auth.getClaims.mockResolvedValue({
      data: { claims: { user_role: 'customer' } },
    });

    await expect(
      authProvider.login({
        email: 'c@example.com',
        password: 'p',
        captchaToken: 't',
      }),
    ).rejects.toThrow('no access to the admin');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it("passes Auth's error on (its code names the reason)", async () => {
    auth.signInWithPassword.mockResolvedValue({
      error: { code: 'invalid_credentials', message: 'x' },
    });
    await expect(
      authProvider.login({ email: 'e', password: 'p' }),
    ).rejects.toMatchObject({ code: 'invalid_credentials' });
  });

  it('signs out of this device only', async () => {
    await authProvider.logout({});
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('stays signed in on a 403 ("not for your role"), not on a 401', async () => {
    await expect(
      authProvider.checkError({ status: 403 }),
    ).resolves.toBeUndefined();
    await expect(authProvider.checkError({ status: 401 })).rejects.toBeTruthy();
    await expect(
      authProvider.checkError({ name: 'AuthSessionMissingError' }),
    ).rejects.toBeTruthy();
  });

  it('decides access from the JWT role', async () => {
    auth.getClaims.mockResolvedValue({
      data: { claims: { user_role: 'editor' } },
    });
    await expect(
      authProvider.canAccess?.({ resource: 'users', action: 'list' }),
    ).resolves.toBe(false);
  });
});
