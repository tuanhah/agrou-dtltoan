import type { RoleDeck } from '../../shared/roleDeck.mjs';
import type { RoomRules } from '../../shared/roomRules.mjs';
import type { PhaseTimings } from '../../shared/phaseTimings.mjs';
import { CharacterId } from '@/multiplayer/PlayerState';

export type ProfileAvatarData =
  | { type: 'game'; id: 'male' | 'female' }
  | { type: 'upload'; url: string; fileKey?: string | null };

export interface DtlPlayerStats {
  matchesPlayed: number;
  wins: number;
  mvpCount: number;
  totalScore: number;
}

export interface DtlUserProfile {
  userId: string;
  publicId: string;
  displayName: string;
  email: string;
  avatar: 'male' | 'female';
  character: 'male' | 'female';
  profileAvatar: ProfileAvatarData;
  ownedAvatars: Array<'male' | 'female'>;
  coins: number;
  owned: string[];
  equip: {
    badge: string | null;
    frame: string | null;
  };
  settings: {
    sound: boolean;
    reducedMotion: boolean;
  };
  stats?: DtlPlayerStats;
  createdAt: number;
}

export interface DtlTopupPackage {
  id: 'small' | 'medium' | 'large';
  coins: number;
  priceVnd: number;
  currency: 'VND';
  available: boolean;
}

export interface DtlTopupOrder {
  orderId: string;
  packageId: string;
  coins: number;
  amountVnd: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed' | 'expired' | 'cancelled' | 'manual_review';
  createdAt: number;
  expiresAt: number;
  paidAt: number | null;
}

export interface DtlWalletTransaction {
  txId: string;
  orderId: string;
  type: 'topup' | 'shop_purchase' | 'admin_adjust' | 'match_reward' | 'voucher';
  itemId?: string | null;
  itemName?: string;
  rewardKind?: 'win' | 'mvp';
  coins: number;
  amountVnd: number;
  currency: string;
  status: string;
  createdAt: number;
}

export interface DtlWalletSummary {
  balance: number;
  currency: 'xu';
  providerConfigured: boolean;
  providerName: string | null;
  packages: DtlTopupPackage[];
  orders: DtlTopupOrder[];
  transactions: DtlWalletTransaction[];
}

export interface DtlShopItem {
  id: string;
  name: string;
  desc: string;
  img: string;
  price: number;
  rarity: string;
  type: 'badge' | 'frame';
}

export interface DtlRoomSummary {
  code: string;
  name: string;
  hostName: string;
  hostPublicId?: string;
  maxPlayers: number;
  playerCount: number;
  mode: string;
  isPrivate: boolean;
  micEnabled: boolean;
  /** Seconds per turn chosen by the host. */
  timings?: PhaseTimings;
  /** Line-up picked by the host; null means the suggested one. */
  deck?: RoleDeck | null;
  /** Optional rules the host switched on. */
  rules?: RoomRules;
  /** The host is running a match: settings are locked. */
  matchActive?: boolean;
  /** Goes up every time the settings change. */
  revision?: number;
  isHost?: boolean;
  createdAt?: number;
}

export interface DtlPublicPlayerCard {
  publicId: string;
  displayName: string;
  profileAvatar: ProfileAvatarData;
  badge?: string | null;
  frame?: string | null;
}

export interface DtlAuthResult {
  ok: boolean;
  authenticated: boolean;
  user?: DtlUserProfile;
  error?: string;
  status: number;
}

export type DonateQrLoadStatus = 'loading' | 'present' | 'missing' | 'broken';

export interface DonateQrDisplayState {
  panelVisible: boolean;
  imageVisible: boolean;
  placeholderVisible: boolean;
}

export const DTL_ICON_BASE = '/assets/dtl-title-v3/icons';

export type DtlNavIconId =
  | 'back'
  | 'forward'
  | 'close'
  | 'plus'
  | 'minus'
  | 'check'
  | 'settings'
  | 'copy'
  | 'eye'
  | 'eye_off'
  | 'home'
  | 'refresh'
  | 'search'
  | 'logout'
  | 'info'
  | 'menu';

export function getDtlIconPath(id: DtlNavIconId): string {
  return `${DTL_ICON_BASE}/${id}.png`;
}

export function validateDisplayNameClient(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = String(raw ?? '').trim().normalize('NFC');
  const len = Array.from(value).length;
  if (len < 2 || len > 24 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value)) {
    return { ok: false, error: 'Tên hiển thị phải từ 2–24 ký tự và không chứa ký tự điều khiển.' };
  }
  return { ok: true, value };
}

export function validateAvatarFileClient(file: File | null | undefined): { ok: true } | { ok: false; error: string } {
  if (!file) return { ok: false, error: 'Chưa chọn tệp ảnh.' };
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    return { ok: false, error: 'Chỉ chấp nhận tệp ảnh PNG, JPG hoặc WEBP.' };
  }
  if (file.size < 1 || file.size > 5 * 1024 * 1024) {
    return { ok: false, error: 'Ảnh tối đa 5 MB.' };
  }
  return { ok: true };
}

export function resolveDonateQrDisplayState(params: {
  isDev: boolean;
  status: DonateQrLoadStatus;
}): DonateQrDisplayState {
  if (params.status === 'present') {
    return { panelVisible: true, imageVisible: true, placeholderVisible: false };
  }
  if (params.isDev) {
    return { panelVisible: true, imageVisible: false, placeholderVisible: true };
  }
  return { panelVisible: false, imageVisible: false, placeholderVisible: false };
}

async function callJsonApi<T = Record<string, unknown>>(
  url: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T; error?: string }> {
  try {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
      ...init,
    });
    const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    return {
      ok: res.ok && Boolean(data.ok),
      status: res.status,
      data,
      error: data.error ?? (res.ok ? undefined : 'Không thể kết nối máy chủ DTL.'),
    };
  } catch {
    return {
      ok: false,
      status: 0,
      data: {} as T,
      error: 'Không thể kết nối máy chủ DTL. Vui lòng kiểm tra kết nối và thử lại.',
    };
  }
}

export async function fetchCurrentSession(): Promise<DtlAuthResult> {
  const r = await callJsonApi<{ authenticated?: boolean; user?: DtlUserProfile }>('/api/auth/me');
  return { ok: r.ok, authenticated: Boolean(r.data.authenticated), user: r.data.user, error: r.error, status: r.status };
}

export function recoverAccount(email: string, code: string, password: string) {
  return callJsonApi('/api/auth/recover', { method: 'POST', body: JSON.stringify({ email, code, password }) });
}

export function redeemVoucher(code: string) {
  return callJsonApi<{user: DtlUserProfile; reward: string}>('/api/vouchers/redeem', {
    method: 'POST', body: JSON.stringify({code}),
  });
}

export async function loginAccount(email: string, password: string): Promise<DtlAuthResult> {
  const r = await callJsonApi<{ authenticated?: boolean; user?: DtlUserProfile }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return { ok: r.ok, authenticated: Boolean(r.data.authenticated), user: r.data.user, error: r.error, status: r.status };
}

export async function registerAccount(
  displayName: string,
  email: string,
  password: string
): Promise<DtlAuthResult> {
  const r = await callJsonApi<{ authenticated?: boolean; user?: DtlUserProfile }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ displayName, email, password }),
  });
  return { ok: r.ok, authenticated: Boolean(r.data.authenticated), user: r.data.user, error: r.error, status: r.status };
}

export async function logoutAccount(): Promise<DtlAuthResult> {
  const r = await callJsonApi<{ authenticated?: boolean }>('/api/auth/logout', { method: 'POST' });
  return { ok: r.ok, authenticated: false, error: r.error, status: r.status };
}

export async function updateAccountProfile(patch: {
  avatar?: CharacterId;
  character?: CharacterId;
  displayName?: string;
  profileAvatar?: ProfileAvatarData;
  settings?: { sound?: boolean; reducedMotion?: boolean };
}): Promise<DtlAuthResult> {
  const payload: Record<string, unknown> = {};
  const ch = patch.character ?? patch.avatar;
  if (ch === 'male' || ch === 'female') {
    payload.character = ch;
  }
  if (patch.displayName !== undefined) payload.displayName = patch.displayName;
  if (patch.profileAvatar !== undefined) payload.profileAvatar = patch.profileAvatar;
  if (patch.settings) payload.settings = patch.settings;

  const r = await callJsonApi<{ user?: DtlUserProfile }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return { ok: r.ok, authenticated: r.ok, user: r.data.user, error: r.error, status: r.status };
}

export async function uploadProfileAvatar(file: File): Promise<{
  ok: boolean;
  avatar?: ProfileAvatarData;
  error?: string;
  status: number;
}> {
  try {
    const bytes = await file.arrayBuffer();
    const res = await fetch('/api/profile/avatar-upload', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes,
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      avatar?: ProfileAvatarData;
      error?: string;
    };
    return {
      ok: res.ok && Boolean(data.ok),
      avatar: data.avatar,
      error: data.error ?? (res.ok ? undefined : 'Tải ảnh đại diện thất bại.'),
      status: res.status,
    };
  } catch {
    return { ok: false, error: 'Lỗi mạng khi tải ảnh lên máy chủ.', status: 0 };
  }
}

export async function fetchWalletSummary(): Promise<{
  ok: boolean;
  wallet?: DtlWalletSummary;
  error?: string;
  status: number;
}> {
  const r = await callJsonApi<{ wallet?: DtlWalletSummary }>('/api/wallet');
  return { ok: r.ok, wallet: r.data.wallet, error: r.error, status: r.status };
}

export async function createTopupOrder(
  packageId: 'small' | 'medium' | 'large',
  idempotencyKey: string
): Promise<{ ok: boolean; order?: DtlTopupOrder; code?: string; error?: string; status: number }> {
  const r = await callJsonApi<{ order?: DtlTopupOrder; code?: string }>('/api/wallet/orders', {
    method: 'POST',
    body: JSON.stringify({ packageId, idempotencyKey }),
  });
  return { ok: r.ok, order: r.data.order, code: r.data.code, error: r.error, status: r.status };
}

export async function fetchShopCatalog(): Promise<{
  ok: boolean;
  catalog: DtlShopItem[];
  balance?: number;
  error?: string;
}> {
  const r = await callJsonApi<{ catalog?: DtlShopItem[]; balance?: number }>('/api/shop/catalog');
  return { ok: r.ok, catalog: r.data.catalog ?? [], balance: r.data.balance, error: r.error };
}

export async function buyShopItem(itemId: string, idempotencyKey: string): Promise<DtlAuthResult> {
  const r = await callJsonApi<{ user?: DtlUserProfile }>('/api/shop/buy', {
    method: 'POST',
    body: JSON.stringify({ itemId, idempotencyKey }),
  });
  return { ok: r.ok, authenticated: r.ok, user: r.data.user, error: r.error, status: r.status };
}

export async function equipInventoryItem(
  type: 'badge' | 'frame',
  itemId: string | null
): Promise<DtlAuthResult> {
  const r = await callJsonApi<{ user?: DtlUserProfile }>('/api/inventory/equip', {
    method: 'POST',
    body: JSON.stringify({ type, itemId }),
  });
  return { ok: r.ok, authenticated: r.ok, user: r.data.user, error: r.error, status: r.status };
}

export async function fetchRoomsList(): Promise<{
  ok: boolean;
  rooms: DtlRoomSummary[];
  error?: string;
}> {
  const r = await callJsonApi<{ rooms?: DtlRoomSummary[] }>('/api/rooms');
  return { ok: r.ok, rooms: r.data.rooms ?? [], error: r.error };
}

export interface RoomSettingsInput {
  name: string;
  maxPlayers: number;
  deck: RoleDeck | null;
  rules: RoomRules;
  isPrivate: boolean;
  password?: string;
  timings: PhaseTimings;
}

type RoomResult = { ok: boolean; room?: DtlRoomSummary; error?: string; status?: number };

/** Current state of a room the player is in. */
export async function fetchServerRoom(code: string): Promise<RoomResult> {
  const r = await callJsonApi<{ room?: DtlRoomSummary }>(`/api/rooms/${encodeURIComponent(code)}`);
  return { ok: r.ok, room: r.data.room, error: r.error, status: r.status };
}

/** Host only; refused by the server while a match is running. */
export async function updateServerRoom(code: string, input: RoomSettingsInput): Promise<RoomResult> {
  const r = await callJsonApi<{ room?: DtlRoomSummary }>(`/api/rooms/${encodeURIComponent(code)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return { ok: r.ok, room: r.data.room, error: r.error, status: r.status };
}

export async function createServerRoom(
  input: RoomSettingsInput & { micEnabled: boolean }
): Promise<RoomResult> {
  const r = await callJsonApi<{ room?: DtlRoomSummary }>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return { ok: r.ok, room: r.data.room, error: r.error };
}

export async function joinServerRoom(
  code: string,
  password?: string
): Promise<{ ok: boolean; room?: DtlRoomSummary; error?: string }> {
  const r = await callJsonApi<{ room?: DtlRoomSummary }>(`/api/rooms/${encodeURIComponent(code)}/join`, {
    method: 'POST',
    body: JSON.stringify({ password: password ?? '' }),
  });
  return { ok: r.ok, room: r.data.room, error: r.error };
}

export async function leaveServerRoom(code: string): Promise<void> {
  await callJsonApi(`/api/rooms/${encodeURIComponent(code)}/leave`, { method: 'POST' });
}

