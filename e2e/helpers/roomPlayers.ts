import type { Page } from '@playwright/test';
import WebSocket from 'ws';

/** Real accounts and real room connections, driven without a browser. */
export interface Player {
  name: string;
  id: string;
  cookie: string;
  ws: WebSocket | null;
  room: any;
  match: any;
  inbox: any[];
}

const TARGETED = new Set(['seer_inspect', 'guard_protect', 'werewolf_kill', 'white_wolf_kill', 'pied_piper_charm']);

export async function register(base: string, name: string): Promise<Player> {
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    // One address per account, as for people at home, so the sign-up limit is not hit
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify({ displayName: name, email: `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`, password: 'matkhau-e2e' }),
  });
  const body = (await res.json()) as any;
  if (!res.ok) throw new Error(`register: ${res.status} ${body.error}`);
  const cookie = res.headers.get('set-cookie')!.split(';')[0];
  return { name, id: body.user.publicId, cookie, ws: null, room: null, match: null, inbox: [] };
}

export async function api(base: string, p: Player, path: string, body: unknown): Promise<any> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: p.cookie }, body: JSON.stringify(body),
  });
  const data = (await res.json()) as any;
  if (!res.ok) throw new Error(`${path}: ${res.status} ${data.error}`);
  return data;
}

export async function connect(base: string, p: Player, code: string): Promise<void> {
  p.ws = new WebSocket(`${base.replace('http', 'ws')}/ws/room?code=${code}`, { headers: { Cookie: p.cookie, Origin: base } });
  await new Promise<void>((resolve, reject) => {
    p.ws!.on('error', reject);
    p.ws!.on('close', () => reject(new Error('refused')));
    p.ws!.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      p.inbox.push(m);
      if (m.t === 'welcome') resolve();
      if (m.t === 'room') p.room = m.room;
      if (m.t === 'match') p.match = m.m;
    });
  });
}

export const say = (p: Player, msg: unknown) => p.ws?.send(JSON.stringify(msg));
export const cmd = (p: Player, c: unknown) => say(p, { t: 'cmd', rid: String(Math.random()), match: p.match?.view.matchId, c });

/** Does whatever this player may do now, with the first legal target; `voteFor` steers the vote. */
export function act(p: Player, voteFor?: string): void {
  const v = p.match?.view;
  if (!v) return;
  if (v.phase === 'ROLE_REVEAL') {
    if (!v.selfRoleConfirmed) cmd(p, { cmd: 'confirmRole' });
    return;
  }
  const others = v.players.filter((x: any) => x.isAlive && x.playerId !== p.id).map((x: any) => x.playerId);
  for (const action of v.availableActions) {
    if (v.nightUsedActions.includes(action)) continue;
    if (action === 'vote') {
      if (!v.voteSnapshot?.ownVoteTargetId) cmd(p, { cmd: 'vote', target: voteFor && voteFor !== p.id && others.includes(voteFor) ? voteFor : others[0] });
    } else if (action === 'hunter_shoot') cmd(p, { cmd: 'hunter', target: others[0] });
    else if (action === 'chief_appoint') cmd(p, { cmd: 'chief', target: others[0] });
    else if (action === 'cupid_link') cmd(p, { cmd: 'act', action, targets: others.slice(0, 2) });
    else if (TARGETED.has(action)) cmd(p, { cmd: 'act', action, targets: [others[Math.floor(Math.random() * others.length)]] });
    else cmd(p, { cmd: 'skip', action });
  }
}

/** Opens the game in a browser as this player, back in their room. */
export async function openInRoom(page: Page, base: string, p: Player, code: string): Promise<void> {
  const [name, value] = p.cookie.split('=');
  await page.context().addCookies([{ name, value, url: base }]);
  await page.addInitScript((c) => sessionStorage.setItem('dtl-room', c), code);
  await page.goto('/');
}
