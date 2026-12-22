/**
 * Remembered decisions for the preview's NIP-07 signer proxy.
 *
 * Decisions are scoped to (projectId, userPubkey). `signEvent` is remembered
 * per event kind, and per `d` tag for kind 30078 app data, so a grant to write
 * one app's record can't be used to overwrite another's. Encryption and
 * decryption are remembered per operation, with decrypting data encrypted to
 * the user's own key kept separate from decrypting messages with others.
 *
 * Some scopes are never remembered (see `canRememberPreviewPermission`), and
 * grants stored for them before that rule are dropped when read.
 */
import { isSensitiveRecord, NEVER_REMEMBER_SIGN_KINDS } from '@/lib/previewSignerGuards';


export type PreviewPermissionType =
  | 'signEvent'
  | 'nip04.encrypt'
  | 'nip04.decrypt'
  | 'nip44.encrypt'
  | 'nip44.decrypt';

export interface PreviewPermissionScope {
  type: PreviewPermissionType;
  kind: number | null;
  dTag: string | null;
  /** For decrypt: whether the data is encrypted to the user's own key. */
  self?: boolean;
}

interface PreviewPermission extends PreviewPermissionScope {
  allowed: boolean;
}

interface PreviewAllowance {
  projectId: string;
  userPubkey: string;
  permissions: PreviewPermission[];
}

const STORAGE_KEY = 'shakespeare:preview-permissions';

/**
 * Whether a decision for `scope` may be remembered. Signing deletions, relay,
 * Blossom and HTTP auth, NIP-46 and wallet requests, the Cashu wallet's
 * events, or a wallet backup's kind 30078 record is asked about every time.
 */
export function canRememberPreviewPermission(scope: PreviewPermissionScope): boolean {
  if (scope.type !== 'signEvent' || scope.kind === null) return true;
  if (NEVER_REMEMBER_SIGN_KINDS.has(scope.kind)) return false;
  return !isSensitiveRecord(scope.kind, scope.dTag);
}

function readAllowances(): PreviewAllowance[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return (parsed as PreviewAllowance[]).map((a) => ({
      ...a,
      // Grants stored before a scope stopped being remembered are dropped.
      permissions: Array.isArray(a.permissions)
        ? a.permissions.filter((p) => p && typeof p === 'object' && canRememberPreviewPermission(p))
        : [],
    }));
  } catch {
    return [];
  }
}

function matchesScope(p: PreviewPermissionScope, scope: PreviewPermissionScope): boolean {
  return p.type === scope.type
    && p.kind === scope.kind
    && p.dTag === scope.dTag
    && (p.self ?? false) === (scope.self ?? false);
}

/** Look up a remembered decision. */
export function getPreviewPermission(
  projectId: string,
  userPubkey: string,
  scope: PreviewPermissionScope,
): 'allow' | 'deny' | 'ask' {
  if (!canRememberPreviewPermission(scope)) return 'ask';
  const allowance = readAllowances().find((a) => a.projectId === projectId && a.userPubkey === userPubkey);
  const match = allowance?.permissions.find((p) => matchesScope(p, scope));
  if (!match) return 'ask';
  return match.allowed ? 'allow' : 'deny';
}

/** Remember a decision, replacing any earlier one for the same scope. */
export function setPreviewPermission(
  projectId: string,
  userPubkey: string,
  scope: PreviewPermissionScope,
  allowed: boolean,
): void {
  if (!canRememberPreviewPermission(scope)) return;
  const allowances = readAllowances();
  let allowance = allowances.find((a) => a.projectId === projectId && a.userPubkey === userPubkey);
  if (!allowance) {
    allowance = { projectId, userPubkey, permissions: [] };
    allowances.push(allowance);
  }
  allowance.permissions = allowance.permissions.filter((p) => !matchesScope(p, scope));
  allowance.permissions.push({ ...scope, allowed });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(allowances));
}
