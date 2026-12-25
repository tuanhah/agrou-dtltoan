import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';

/** Sent on `window` with the sentence that says what the player's skill just did. */
export const SKILL_DONE_EVENT = 'dtl-skill-done';

const esc = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Tone = 'wolf' | 'safe' | 'love' | 'witch';
export interface NightCard { key: string; tone: Tone; icon?: 'wolf' | 'trust'; html: string; }

const button = (act: string, label: string, tone = '') => `<button type="button" class="k-btn ${tone}" data-night="${act}">${label}</button>`;
const nameIn = (view: ClientMatchStateView, id: string | null) => esc(view.players.find((p) => p.playerId === id)?.displayName ?? '');

/** The seer's newest vision, or the partner Cupid just gave; null when nothing is new since `seen`. */
export function newResult(view: ClientMatchStateView, seen: { visions: number; lover: string | null }): NightCard | null {
  const vision = view.seerResults.length > seen.visions ? view.seerResults.at(-1)! : null;
  if (vision) {
    const wolf = vision.isWerewolfFaction;
    return {
      key: `vision-${vision.night}`, tone: wolf ? 'wolf' : 'safe', icon: wolf ? 'wolf' : 'trust',
      html: `<p>Bạn vừa soi</p><h2>${nameIn(view, vision.targetId)}</h2>
        <strong>${wolf ? 'LÀ PHE MA SÓI' : 'KHÔNG PHẢI MA SÓI'}</strong><small>Chỉ bạn thấy. Xem lại trong Nhật ký riêng.</small>${button('close', 'Đã hiểu', 'gold')}`,
    };
  }
  if (view.selfLoverPartnerId && view.selfLoverPartnerId !== seen.lover) {
    return {
      key: `lover-${view.selfLoverPartnerId}`, tone: 'love',
      html: `<p>Thần Tình Yêu đã ghép đôi bạn với</p><h2>${nameIn(view, view.selfLoverPartnerId)}</h2>
        <strong>SỐNG CHẾT CÓ NHAU</strong><small>Một người chết thì người kia chết theo.</small>${button('close', 'Đã hiểu', 'gold')}`,
    };
  }
  return null;
}

/** What the witch may still decide tonight; null when nothing is left. */
export function witchQuestion(view: ClientMatchStateView): NightCard | null {
  if (view.selfRole !== 'witch' || view.phase !== 'NIGHT' || !view.selfIsAlive) return null;
  const open = (action: 'witch_heal' | 'witch_poison') =>
    view.availableActions.includes(action) && !view.nightUsedActions.includes(action) && !view.nightSkippedActions.includes(action);
  const victim = open('witch_heal') ? view.witchWolfVictimId : null;
  const poison = open('witch_poison');
  if (!victim && !poison) return null;
  const healed = view.nightUsedActions.includes('witch_heal');
  const name = victim === view.viewerId ? 'chính bạn' : nameIn(view, victim);
  const news = victim
    ? `<p>Đêm nay Ma Sói cắn</p><h2>${name}</h2><strong>${poison ? 'CỨU HAY NÉM BÌNH ĐỘC?' : 'BẠN CÓ MUỐN CỨU?'}</strong>`
    : `<p>${healed ? 'Đã dùng bình cứu.' : view.nightSkippedActions.includes('witch_heal') ? 'Bạn không cứu ai.' : view.witchHealAvailable ? 'Đêm nay không ai cần cứu.' : 'Bình cứu đã hết.'}</p><strong>MUỐN NÉM BÌNH ĐỘC KHÔNG?</strong>`;
  return {
    key: `witch-${view.nightNumber}-${victim}-${poison}-${healed}`, tone: 'witch',
    html: `${news}<div class="nc-acts">${victim ? button('heal', `Cứu ${name}`, 'green') : ''}${poison ? button('poison', 'Ném bình độc', 'red') : ''}${button('skip', 'Không làm gì')}</div>`,
  };
}

/** What the narrator, the clock and the titles tell already; a second box with it only covered the players. */
const ROUTINE = /^(Ván chơi Ma Sói bắt đầu|Đêm thứ|Ngày thứ|Bắt đầu bỏ phiếu|Cả làng bầu Trưởng Làng|Đã hết giờ bỏ phiếu)/;

/** Place of the latest news worth a box of its own; -1 when there is none. */
export const latestNews = (log: readonly string[]): number => log.map((line) => !ROUTINE.test(line)).lastIndexOf(true);
