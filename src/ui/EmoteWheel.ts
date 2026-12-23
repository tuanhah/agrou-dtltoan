import { ANIMATION_CATALOG, AnimationCatalogEntry } from '@/characters/AnimationCatalog';
import { CharacterPlayground } from '@/scenes/CharacterPlayground';

type WheelTab =
  | 'Gestures'
  | 'Emotions'
  | 'Sitting & Resting'
  | 'Acrobatic'
  | 'Dancing'
  | 'Social'
  | 'Board Game'
  | 'Signature';

const WHEEL_TABS: Array<{ id: WheelTab; label: string; icon: string }> = [
  { id: 'Gestures', label: 'Gestures', icon: '👋' },
  { id: 'Emotions', label: 'Emotions', icon: '😂' },
  { id: 'Sitting & Resting', label: 'Sit & Rest', icon: '🧘' },
  { id: 'Acrobatic', label: 'Acrobatic', icon: '🤸' },
  { id: 'Dancing', label: 'Dancing', icon: '💃' },
  { id: 'Social', label: 'Social', icon: '🤝' },
  { id: 'Board Game', label: 'Board Game', icon: '🎲' },
  { id: 'Signature', label: 'Signature', icon: '✨' },
];

function getEntriesForTab(tab: WheelTab): AnimationCatalogEntry[] {
  if (tab === 'Dancing') {
    return ANIMATION_CATALOG.filter(
      (e) =>
        e.id === 'dancing' ||
        e.id === 'dance_together' ||
        e.id === 'flower_dance' ||
        e.id === 'idol_performance' ||
        e.id === 'samba_showtime' ||
        e.id === 'celebrating'
    );
  }
  return ANIMATION_CATALOG.filter((e) => e.category === tab);
}

/**
 * Polished 7+ Category Emote Wheel opened via B key (or HUD button).
 * Supports animated previews, 1-click triggering, paired Social invites, and X cancel.
 */
export function mountEmoteWheel(
  container: HTMLElement,
  scene: CharacterPlayground
): { toggle: () => void; open: () => void; close: () => void } {
  const modal = document.createElement('div');
  modal.className = 'wheel-modal hidden';
  modal.id = 'emote-wheel';

  let activeTab: WheelTab = 'Gestures';

  const render = () => {
    const items = getEntriesForTab(activeTab);
    modal.innerHTML = `
      <div class="roster-backdrop" id="wheel-backdrop"></div>
      <div class="wheel-dialog">
        <div class="wheel-header">
          <div>
            <h3>🎭 Emote & Action Wheel</h3>
            <small><code>B</code> Toggle Wheel · <code>X</code> Cancel Interruptible Emote · <code>Q</code> Signature</small>
          </div>
          <div class="btn-row" style="flex:0 0 auto;">
            <button id="wheel-cancel-anim" class="btn">Cancel Emote (X)</button>
            <button id="wheel-close" class="btn danger">✕</button>
          </div>
        </div>
        <div class="wheel-tabs">
          ${WHEEL_TABS.map(
            (t) =>
              `<button class="wheel-tab ${t.id === activeTab ? 'active' : ''}" data-wtab="${t.id}">${t.icon} ${t.label}</button>`
          ).join('')}
        </div>
        <div class="wheel-grid">
          ${items
            .map(
              (item) => `
              <button class="wheel-item" data-wanim="${item.id}" data-wcat="${item.category}">
                <span class="wheel-icon">${item.icon}</span>
                <span class="wheel-label">${item.label}</span>
              </button>
            `
            )
            .join('')}
        </div>
      </div>
    `;

    modal.querySelector('#wheel-backdrop')?.addEventListener('click', close);
    modal.querySelector('#wheel-close')?.addEventListener('click', close);
    modal.querySelector('#wheel-cancel-anim')?.addEventListener('click', () => {
      scene.cancelPlayerEmote();
      close();
    });

    modal.querySelectorAll('[data-wtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-wtab') as WheelTab;
        render();
      });
    });

    modal.querySelectorAll('[data-wanim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const animId = btn.getAttribute('data-wanim') as AnimationCatalogEntry['id'];
        const cat = btn.getAttribute('data-wcat');
        if (cat === 'Social') {
          scene.triggerPlayerSocialInteraction(animId);
        } else {
          scene.triggerPlayerAnimation(animId);
        }
        close();
      });
    });
  };

  const open = () => {
    render();
    modal.classList.remove('hidden');
  };
  const close = () => modal.classList.add('hidden');
  const toggle = () => {
    if (modal.classList.contains('hidden')) open();
    else close();
  };

  container.appendChild(modal);
  return { toggle, open, close };
}
