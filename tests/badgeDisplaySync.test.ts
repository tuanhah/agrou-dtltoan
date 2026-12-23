import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DTL_BADGE_LIST, getDtlBadgeInfo, renderInlineBadgeHtml } from '@/auth/dtlBadges';
import { RoomHub, RoomStore } from '@/online/RoomHub';
import type { RoomSnapshot, ServerMessage } from '@/online/protocol';
import { DTL_SHOP_CATALOG, DtlAuthStore } from '../server/dtlAuthCore.mjs';

describe('Equipped Cosmetic Badges Beside Player Names', () => {
  it('maps every shop badge item to a valid existing PNG asset and renders inline HTML', () => {
    const shopBadges = DTL_SHOP_CATALOG.filter((it) => it.type === 'badge');
    expect(DTL_BADGE_LIST.length).toBe(shopBadges.length);

    for (const item of shopBadges) {
      const info = getDtlBadgeInfo(item.id);
      expect(info).not.toBeNull();
      expect(info!.name).toBe(item.name);
      expect(info!.img).toBe(`/assets/dtl-title-v3/${item.img}`);

      const diskPath = path.resolve(process.cwd(), 'public', info!.img.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing badge asset ${diskPath}`).toBe(true);

      const html = renderInlineBadgeHtml(item.id, 'sm');
      expect(html).toContain(info!.img);
      expect(html).toContain(`data-badge-id="${item.id}"`);
    }

    expect(renderInlineBadgeHtml(null)).toBe('');
    expect(renderInlineBadgeHtml('unknown_badge')).toBe('');
  });

  it('syncs equipped/unequipped badges live across RoomHub members and public player cards', () => {
    const store = new DtlAuthStore({ rateLimitEnabled: false });
    const hub = new RoomHub(store as unknown as RoomStore);

    const host = store.register({ displayName: 'Chủ Làng', email: 'bhost@dtl.test', password: 'Password123!' }).user!;
    const guest = store.register({ displayName: 'Khách Làng', email: 'bguest@dtl.test', password: 'Password123!' }).user!;

    // Default accounts start with 'tree' equipped
    expect(host.equip.badge).toBe('tree');
    expect(store.searchPublicPlayers(host.publicId)[0].badge).toBe('tree');

    const code = store.createRoom(host.userId, { name: 'Phòng Huy Hiệu', maxPlayers: 6 }).room.code;
    store.joinRoom(guest.userId, code);

    let guestRoom: RoomSnapshot | null = null;
    hub.connect({ userId: host.userId, publicId: host.publicId }, code, { send: () => {}, close: () => {} });
    hub.connect({ userId: guest.userId, publicId: guest.publicId }, code, {
      send: (text) => {
        const msg = JSON.parse(text) as ServerMessage;
        if (msg.t === 'room') guestRoom = msg.room;
      },
      close: () => {},
    });

    expect(guestRoom?.members.find((m) => m.id === host.publicId)?.badge).toBe('tree');

    // Host buys & equips Silver Wolf badge ('moon') -> guest immediately receives updated room snapshot!
    expect(store.buyShopItem(host.userId, 'moon', 'buy_moon_1').status).toBe(200);
    expect(store.equipCosmetic(host.userId, { type: 'badge', itemId: 'moon' }).status).toBe(200);
    expect(guestRoom?.members.find((m) => m.id === host.publicId)?.badge).toBe('moon');
    expect(store.searchPublicPlayers(host.publicId)[0].badge).toBe('moon');

    // Host unequips badge -> live room member badge becomes null
    expect(store.equipCosmetic(host.userId, { type: 'badge', itemId: null }).status).toBe(200);
    expect(guestRoom?.members.find((m) => m.id === host.publicId)?.badge).toBeNull();
  });
});
