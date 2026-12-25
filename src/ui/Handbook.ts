import './handbook.css';
import { exposeForDev } from '@/dev/devMode';
import { getRoleIntroCardUrl, getRoleIntroSkillIconUrl } from '@/werewolf/RoleIntroModel';
import { GameModal, gameButton, icon, openGameModal, voiceIndicator } from './kit/kit';

const M = '/assets/characters/male_v3/frames';
const F = '/assets/characters/female_v1/frames';
const T = '/assets/dtl-title-v3';
const VOICE = '/assets/chat-voice-v1';

interface Page {
  title: string;
  text: string;
  /** The thing to try. */
  stage: string;
  /** Told once the player has tried it. */
  done: string;
  setup?: (stage: HTMLElement, done: () => void) => void;
}

const who = (src: string, name: string, x: number, attrs = '') =>
  `<button type="button" class="hb-who" style="--x:${x}%" ${attrs}><img src="${src}" alt="" draggable="false" /><span>${name}</span></button>`;

const PAGES: Page[] = [
  {
    title: 'Đi quanh làng',
    text: '<b>WASD</b> hoặc phím mũi tên để đi, <b>Shift</b> để chạy, <b>Space</b> để nhảy. Trên điện thoại: kéo cần tròn ở góc bản đồ, hoặc chạm vào chỗ muốn đến.',
    stage: `<img class="hb-walker" src="${M}/idle_south.png" alt="Nhân vật của bạn" /><p class="hb-tip">Thử đi: bấm phím hoặc chạm vào bãi cỏ</p>`,
    done: 'Đi vững rồi! Khi ván bắt đầu, mọi người còn sống đều ngồi quanh bếp lửa.',
    setup: (stage, done) => {
      const walker = stage.querySelector<HTMLImageElement>('.hb-walker')!;
      let x = 50;
      let steps = 0;
      let timer = 0;
      const step = (dx: number) => {
        x = Math.max(12, Math.min(88, x + dx));
        steps += 1;
        walker.style.left = `${x}%`;
        walker.src = `${M}/walk_${dx < 0 ? 'west' : 'east'}_0${(steps % 4) + 1}.png`;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { walker.src = `${M}/idle_south.png`; }, 260);
        if (steps === 4) done();
      };
      stage.addEventListener('dtl-key', (e) => {
        const key = (e as CustomEvent<string>).detail;
        if (key === 'KeyA' || key === 'ArrowLeft') step(-5);
        else if (key === 'KeyD' || key === 'ArrowRight' || key === 'KeyW' || key === 'KeyS' || key === 'ArrowUp' || key === 'ArrowDown') step(5);
      });
      stage.addEventListener('click', (e) => {
        const box = stage.getBoundingClientRect();
        const to = ((e.clientX - box.left) / box.width) * 100;
        const go = () => {
          if (!stage.isConnected || Math.abs(to - x) < 4 || to < 10 || to > 90) return;
          step(Math.sign(to - x) * 4);
          window.setTimeout(go, 110);
        };
        go();
      });
    },
  },
  {
    title: 'Ngồi, đứng và bày tỏ',
    text: 'Đến gần một ghế rồi bấm <b>E</b> để ngồi hoặc đứng; trên điện thoại, chạm vào ghế để đến ngồi và chạm vào nhân vật của mình để chọn cảm xúc. Phím <b>1–9, 0</b> hay nút cảm xúc cho nhân vật vẫy, thích, thả tim… Trong ván, bạn vẫn bày tỏ được khi ngồi.',
    stage: `<img class="hb-actor" src="${F}/idle_south.png" alt="Nhân vật nữ" /><div class="hb-bar">${gameButton({ label: 'Ngồi (E)', small: true, attrs: 'data-pose="chair_east"' })}${gameButton({ label: 'Thích', small: true, attrs: 'data-pose="like_east_hold"' })}${gameButton({ label: 'Thả tim', small: true, attrs: 'data-pose="heart_east_release"' })}${gameButton({ label: 'Suy nghĩ', small: true, attrs: 'data-pose="think_east_hold"' })}</div>`,
    done: 'Đẹp lắm! Một cái gật đầu đúng lúc đôi khi hơn cả lời nói.',
    setup: (stage, done) => {
      const actor = stage.querySelector<HTMLImageElement>('.hb-actor')!;
      let pose = '';
      const set = (next: string) => {
        pose = pose === next ? '' : next;
        actor.src = `${F}/${pose || 'idle_south'}.png`;
        done();
      };
      stage.addEventListener('click', (e) => {
        const next = (e.target as Element).closest<HTMLElement>('[data-pose]')?.dataset.pose;
        if (next) set(next);
      });
      stage.addEventListener('dtl-key', (e) => { if ((e as CustomEvent<string>).detail === 'KeyE') set('chair_east'); });
    },
  },
  {
    title: 'Nói chuyện bằng mic',
    text: 'Bật mic rồi giữ <b>V</b> để nói, hoặc chọn “Mic mở”. Vòng <b class="green">xanh lá</b> dưới ghế cho biết ai đang nói. Ban đêm mic bị khóa; Ma Sói có kênh riêng, linh hồn chỉ nói với linh hồn.',
    stage: `<div class="hb-ring"></div><img class="hb-actor" src="${M}/chair_east.png" alt="Nhân vật nam đang ngồi" />
      <div class="hb-bar"><button type="button" class="hb-mic" data-mic aria-label="Bật mic"><img src="${VOICE}/mic_off.png" alt="" /></button><span class="hb-voice">${voiceIndicator('off')}</span></div>
      <ul class="hb-legend"><li>${voiceIndicator('talking')} Đang nói</li><li>${voiceIndicator('locked')} Mic bị khóa</li><li>${voiceIndicator('lost')} Mất kết nối</li><li>${voiceIndicator('muted')} Bạn đã tắt tiếng người này</li></ul>`,
    done: 'Bấm vào một người để chỉnh âm lượng hoặc tắt tiếng riêng người đó.',
    setup: (stage, done) => stage.querySelector('[data-mic]')!.addEventListener('click', () => {
      const on = stage.classList.toggle('talking');
      stage.querySelector<HTMLImageElement>('.hb-mic img')!.src = `${VOICE}/mic_${on ? 'on' : 'off'}.png`;
      stage.querySelector('.hb-voice')!.innerHTML = voiceIndicator(on ? 'talking' : 'off');
      done();
    }),
  },
  {
    title: 'Lá bài của bạn',
    text: 'Đầu ván, mỗi người nhận một vai bí mật. Bấm lá bài nhỏ của bạn ở góc màn hình để xem lại; úp bài khi có người đứng cạnh. Đừng để ai nhìn thấy!',
    stage: `<button type="button" class="hb-card" aria-label="Lật bài"><span class="back"><img src="${T}/moon-crest.png" alt="" /></span><img class="front" src="${getRoleIntroCardUrl('seer')}" alt="Lá bài Tiên Tri" /></button><p class="hb-tip">Bấm để lật bài</p>`,
    done: 'Bạn là Tiên Tri! Mỗi đêm bạn soi được phe của một người.',
    setup: (stage, done) => stage.querySelector('.hb-card')!.addEventListener('click', (e) => {
      (e.currentTarget as Element).classList.toggle('open');
      done();
    }),
  },
  {
    title: 'Chọn mục tiêu ban đêm',
    text: 'Khi đến lượt, vòng <b>xanh</b> hiện dưới những người chọn được. Bấm vào người hoặc tên của họ, vòng chuyển <b class="gold">vàng</b>, rồi bấm nút có tên người đó. Chưa xác nhận thì vẫn đổi được.',
    stage: `<div class="hb-row targets">${who(`${M}/chair_east.png`, 'An', 22, 'data-who')}${who(`${F}/chair_east.png`, 'Bình', 50, 'data-who')}${who(`${M}/chair_west.png`, 'Chi', 78, 'data-who')}</div>
      <div class="hb-bar"><img class="hb-skill" src="${getRoleIntroSkillIconUrl('seer')}" alt="" />${gameButton({ label: 'Soi', tone: 'gold', small: true, disabled: true, attrs: 'data-ok' })}</div>`,
    done: 'Kỹ năng đã dùng. Chỉ mình bạn thấy kết quả soi.',
    setup: (stage, done) => pickOne(stage, done),
  },
  {
    title: 'Bỏ phiếu ban ngày',
    text: 'Cả làng bàn bạc rồi bỏ phiếu. Bảng chỉ hiện <b>tổng số phiếu</b>, không bao giờ hiện ai bỏ cho ai. Phiếu của Trưởng Làng tính gấp đôi. Hòa phiếu thì theo lựa chọn của Trưởng Làng; không có thì không ai bị treo cổ, hoặc bầu lại nếu phòng bật luật đó.',
    stage: `<div class="hb-row votes">${who(`${F}/chair_east.png`, 'Dung', 22, 'data-who data-n="2"')}${who(`${M}/chair_east.png`, 'Giang', 50, 'data-who data-n="1"')}${who(`${F}/chair_west.png`, 'Hà', 78, 'data-who data-n="1"')}</div>
      <div class="hb-bar">${gameButton({ label: 'Xác nhận phiếu', tone: 'gold', small: true, disabled: true, attrs: 'data-ok' })}</div>`,
    done: 'Phiếu đã vào hòm. Dùng Sổ suy luận (phím N) để ghi lại ai đáng ngờ.',
    setup: (stage, done) => pickOne(stage, () => {
      const chosen = stage.querySelector<HTMLElement>('.hb-who.picked')!;
      if (!stage.classList.contains('sent')) chosen.dataset.n = String(Number(chosen.dataset.n) + 1);
      stage.classList.add('sent');
      done();
    }),
  },
  {
    title: 'Thế nào là thắng?',
    text: 'Bấm từng phe để xem điều kiện thắng.',
    stage: `<div class="hb-sides">${[
      ['village', 'Phe Dân Làng', 'Loại hết Ma Sói khỏi làng.'],
      ['wolf', 'Phe Ma Sói', 'Số sói bằng hoặc hơn số người còn lại.'],
      ['cupid_charm', 'Cặp đôi khác phe', 'Chỉ còn hai người yêu nhau sống sót.'],
      ['neutral', 'Vai đơn độc', 'Sói Trắng, Kẻ Thổi Sáo, Thằng Ngố: mỗi vai một cách thắng riêng, ghi trên lá bài.'],
    ].map(([art, name, text]) => `<button type="button" aria-expanded="false"><img src="${T}/${art}.png" alt="" /><b>${name}</b><span>${text}</span></button>`).join('')}</div>`,
    done: 'Bạn thắng cùng phe của mình, kể cả khi đã rời làng.',
    setup: (stage, done) => stage.addEventListener('click', (e) => {
      const b = (e.target as Element).closest('.hb-sides button');
      if (!b) return;
      b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true'));
      done();
    }),
  },
  {
    title: 'Khi bạn rời làng',
    text: 'Ghế của bạn thành bia tưởng niệm, còn bạn thành linh hồn: bay quanh làng bằng <b>WASD</b> hoặc chạm vào chỗ muốn tới, nghe cả làng, trò chuyện với linh hồn khác. Người sống không thấy và không nghe được bạn.',
    stage: '<img class="hb-grave" src="/assets/seat-ghost-v1/props/memorial_grave.png" alt="Bia tưởng niệm" /><button type="button" class="hb-ghost" aria-label="Linh hồn"><img src="/assets/seat-ghost-v1/characters/female_ghost.png" alt="" /></button><p class="hb-tip">Chạm vào linh hồn</p>',
    done: 'Bay đi nào! Ở lại xem hết ván, phe bạn vẫn có thể thắng.',
    setup: (stage, done) => stage.querySelector('.hb-ghost')!.addEventListener('click', (e) => {
      (e.currentTarget as Element).classList.toggle('fly');
      done();
    }),
  },
  {
    title: 'Vào làng thôi!',
    text: 'Bạn đã sẵn sàng. Chơi thử một ván ngắn với bot để quen tay, hoặc vào phòng cùng bạn bè (cần từ 6 người).',
    stage: `<div class="hb-row">${who(`${M}/like_east_hold.png`, '', 28, 'tabindex="-1"')}${who(`${F}/heart_east_release.png`, '', 50, 'tabindex="-1"')}${who(`${M}/like_west_hold.png`, '', 72, 'tabindex="-1"')}</div><div class="hb-bar">${gameButton({ label: 'Chơi thử với bot', tone: 'gold', attrs: 'data-bots' })}</div>`,
    done: '',
  },
];

/** Pick somebody, then confirm: the same two steps as in a match. */
function pickOne(stage: HTMLElement, done: () => void): void {
  const ok = stage.querySelector<HTMLButtonElement>('[data-ok]')!;
  stage.addEventListener('click', (e) => {
    const el = e.target as Element;
    const hit = el.closest('[data-who]');
    if (hit && !ok.classList.contains('used')) {
      for (const x of stage.querySelectorAll('[data-who]')) x.classList.toggle('picked', x === hit && !hit.classList.contains('picked'));
      ok.disabled = !stage.querySelector('.picked');
    } else if (el.closest('[data-ok]')) {
      ok.disabled = true;
      ok.classList.add('used');
      ok.textContent = 'Đã xác nhận';
      done();
    }
  });
}

const SEEN_KEY = 'dtl-handbook-seen';
export const handbookSeen = (): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    return true;
  }
};
export const markHandbookSeen = (): void => {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Private windows: offered again next time
  }
};

let modal: GameModal | null = null;

/** The village handbook: nine short pages, each with something to try. */
export function openHandbook(deps: { playWithBots?: () => void }): void {
  markHandbookSeen();
  let at = 0;
  let abort: AbortController | null = null;
  modal = openGameModal({ id: 'dtl-handbook', title: 'CẨM NANG LÀNG', width: 860, height: 660, onClose: () => { abort?.abort(); modal = null; } });
  const m = modal;
  m.foot.hidden = false;
  const show = (next: number) => {
    at = Math.max(0, Math.min(PAGES.length - 1, next));
    const p = PAGES[at];
    m.body.innerHTML = `<article class="hb"><div class="hb-stage" tabindex="0" aria-label="Phần thử">${p.stage}</div>
      <div class="hb-text"><small>Trang ${at + 1}/${PAGES.length}</small><h2>${p.title}</h2><p>${p.text}</p><p class="hb-done" role="status"></p></div></article>`;
    m.foot.innerHTML = `${gameButton({ label: 'Trước', disabled: at === 0, attrs: 'data-go="-1"' })}
      <span class="hb-dots" aria-hidden="true">${PAGES.map((_, i) => `<i class="${i === at ? 'now' : i < at ? 'done' : ''}"></i>`).join('')}</span>
      ${at === PAGES.length - 1 ? gameButton({ label: 'Đóng cẩm nang', tone: 'green', attrs: 'data-close' }) : gameButton({ label: 'Tiếp', tone: 'gold', attrs: 'data-go="1"' }) + gameButton({ label: 'Bỏ qua', icon: 'skip', attrs: 'data-close' })}`;
    const stage = m.body.querySelector<HTMLElement>('.hb-stage')!;
    const bots = stage.querySelector<HTMLButtonElement>('[data-bots]');
    if (bots) {
      bots.hidden = !deps.playWithBots;
      bots.addEventListener('click', () => {
        m.close();
        deps.playWithBots?.();
      });
    }
    p.setup?.(stage, () => {
      const say = m.body.querySelector('.hb-done')!;
      if (!say.textContent) say.innerHTML = `${icon('victory')} ${p.done}`;
    });
    m.body.scrollTop = 0;
  };
  abort = new AbortController();
  m.el.addEventListener('click', (e) => {
    const go = (e.target as Element).closest<HTMLElement>('[data-go]')?.dataset.go;
    if (!go) return;
    show(at + Number(go));
    m.foot.querySelector<HTMLElement>('[data-go="1"], [data-close]')?.focus();
  }, { signal: abort.signal });
  m.el.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
    m.body.querySelector('.hb-stage')?.dispatchEvent(new CustomEvent('dtl-key', { detail: e.code }));
  }, { signal: abort.signal });
  show(0);
}
exposeForDev('__HANDBOOK__', { open: openHandbook });
