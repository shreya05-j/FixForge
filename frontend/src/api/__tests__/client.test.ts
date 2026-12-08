import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../client';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('FixForge API client', () => {
  it('routes dashboard, session, memory, and chat calls through the backend API', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify([]),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.getHealth();
    await api.listSessions();
    await api.getSession('session-id');
    await api.startSession('https://github.com/example/repo');
    await api.sessionAction('session-id', 'request_retry', 'Keep the public API stable.');
    await api.getMemoryStats();
    await api.getMemoryFixes('cookie parsing');
    await api.indexMemoryFix({
      repo: 'example/repo',
      description: 'Handle empty input',
      diff: '--- a/file.py',
      file: 'file.py',
      severity: 'Medium',
    });
    await api.chat({
      message: 'Explain the fix',
      session_id: 'session-id',
      history: [],
      demo_context: null,
    });

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls).toEqual(expect.arrayContaining([
      expect.stringContaining('/api/health'),
      expect.stringContaining('/api/sessions'),
      expect.stringContaining('/api/sessions/session-id'),
      expect.stringContaining('/api/sessions/start'),
      expect.stringContaining('/api/sessions/session-id/action'),
      expect.stringContaining('/api/memory/stats'),
      expect.stringContaining('/api/memory/fixes?'),
      expect.stringContaining('/api/memory/index'),
      expect.stringContaining('/api/chat'),
    ]));
    const retryRequest = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/api/sessions/session-id/action'));
    expect(JSON.parse(String(retryRequest?.[1]?.body))).toEqual({
      action: 'request_retry',
      guidance: 'Keep the public API stable.',
    });
  });

  it('preserves backend validation details in typed API errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      text: async () => JSON.stringify({
        detail: [{ msg: 'Enter a valid GitHub URL.' }, { msg: 'Repository is required.' }],
      }),
    }));

    await expect(api.startSession('invalid')).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Enter a valid GitHub URL.; Repository is required.',
      status: 422,
    } satisfies Partial<ApiError>);
  });
});
