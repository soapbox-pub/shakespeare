import { beforeEach, describe, expect, it } from 'vitest';

import { canRememberPreviewPermission, getPreviewPermission, setPreviewPermission } from './previewPermissions';

const PK = 'a'.repeat(64);
const KEY = 'shakespeare:preview-permissions';

describe('previewPermissions', () => {
  beforeEach(() => localStorage.clear());

  it('remembers ordinary grants', () => {
    setPreviewPermission('p', PK, { type: 'signEvent', kind: 1, dTag: null }, true);
    expect(getPreviewPermission('p', PK, { type: 'signEvent', kind: 1, dTag: null })).toBe('allow');
  });

  it('never remembers HTTP auth, deletions, wallet kinds or a wallet backup', () => {
    for (const kind of [27235, 22242, 24242, 5, 23194, 17375, 7375, 7376, 24133]) {
      const scope = { type: 'signEvent' as const, kind, dTag: null };
      expect(canRememberPreviewPermission(scope)).toBe(false);
      setPreviewPermission('p', PK, scope, true);
      expect(getPreviewPermission('p', PK, scope)).toBe('ask');
    }
    const backup = { type: 'signEvent' as const, kind: 30078, dTag: 'ditto.pub/monero-wallet' };
    setPreviewPermission('p', PK, backup, true);
    expect(getPreviewPermission('p', PK, backup)).toBe('ask');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('ignores and drops such grants stored before', () => {
    localStorage.setItem(KEY, JSON.stringify([{
      projectId: 'p',
      userPubkey: PK,
      permissions: [
        { type: 'signEvent', kind: 27235, dTag: null, allowed: true },
        { type: 'signEvent', kind: 5, dTag: null, allowed: true },
        { type: 'signEvent', kind: 1, dTag: null, allowed: true },
      ],
    }]));
    expect(getPreviewPermission('p', PK, { type: 'signEvent', kind: 27235, dTag: null })).toBe('ask');
    expect(getPreviewPermission('p', PK, { type: 'signEvent', kind: 5, dTag: null })).toBe('ask');

    setPreviewPermission('p', PK, { type: 'signEvent', kind: 7, dTag: null }, true);
    const stored = JSON.parse(localStorage.getItem(KEY)!);
    expect(stored[0].permissions.map((p: { kind: number }) => p.kind)).toEqual([1, 7]);
  });
});
