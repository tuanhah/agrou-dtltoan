import { getActiveCharacterDefinitions } from '@/characters/CharacterRegistry';
import { CharacterId } from '@/multiplayer/PlayerState';
import { CharacterPlayground } from '@/scenes/CharacterPlayground';

const EFFECT_SUMMARIES: Record<CharacterId, string> = {
  male: 'Friendly wave + popping star sparkles',
  female: 'Charming heart gesture + floating pink hearts',
  blaze: 'Flame tongues, crackling lightning, ground dust & floor shockwave',
  streamer: 'Headphone waves, elastic GG/LET’S GO/HAHA bubbles, live counter & emojis',
  nerdy: 'Orbiting ?, glasses glint, flashing lightbulb & math symbols (π, ∑, ∞)',
  frost: 'Counter-rotating magic rings, Arcane Orb & 4 tilted 3D orbiting spheres',
  yuna: 'Sweeping curved wind ribbons, drifting sakura petals & golden sparkles',
  wony: '2 sweeping stage spotlights, rhythmic stars, pink hearts & finale confetti',
  nova: '3 holographic UI panels, horizontal scan beam, panel glitch & pixel collapse',
  cr7: 'Prep steps, jump + mid-air spin, landing shockwave, golden spotlight & #7',
  m10: 'Football receive, 4 touches, skyward spotlight, blue/white ribbons & #10',
  neymar: 'Stepovers, rainbow flick over head, Samba dance, floor lights & green/yellow ribbons',
};

export function mountSignatureGallery(
  container: HTMLElement,
  scene: CharacterPlayground,
  onCharacterSelected: (id: CharacterId) => void
): { open: () => void; close: () => void } {
  const allChars = getActiveCharacterDefinitions();

  const modal = document.createElement('div');
  modal.className = 'gallery-modal hidden';
  modal.id = 'signature-gallery';
  modal.innerHTML = `
    <div class="roster-backdrop" id="gal-backdrop"></div>
    <div class="roster-dialog gallery-dialog">
      <div class="roster-header">
        <div>
          <h2>✨ Signature Effect Gallery & Side-by-Side Comparison</h2>
          <p>Preview each character's unique choreography, procedural geometry, spawn, trail & original Web Audio SFX.</p>
        </div>
        <div class="btn-row" style="flex:0 0 auto;">
          <button id="gal-compare-fb" class="btn select-btn">⚽ Compare: CR7 · M10 · Neymar</button>
          <button id="gal-compare-a" class="btn sig-btn">⚔ Blaze · Frost · Wony · Nova</button>
          <button id="gal-compare-b" class="btn accent">⚔ Streamer · Nerdy · Yuna</button>
          <button id="gal-clear-cmp" class="btn">Clear</button>
          <button id="gal-close" class="btn danger">✕</button>
        </div>
      </div>

      <div class="gallery-grid">
        ${allChars
          .map(
            (c) => `
            <div class="gal-card">
              <div class="gal-top">
                <img src="${c.portraitPath}?v=4" alt="${c.displayName}" />
                <div class="gal-meta">
                  <strong>${c.displayName}</strong>
                  <span class="gal-sig">✨ ${c.signatureEmoteLabel} (${(c.signatureEmoteDurationMs / 1000).toFixed(1)}s)</span>
                  <small>${EFFECT_SUMMARIES[c.id]}</small>
                </div>
              </div>
              <div class="gal-actions">
                <button class="btn select-btn" data-gal-play="${c.id}">▶ Signature</button>
                <button class="btn" data-gal-spawn="${c.id}">Spawn</button>
                <button class="btn" data-gal-trail="${c.id}">Trail</button>
                <button class="btn" data-gal-sfx="${c.id}">🔊</button>
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    </div>
  `;

  container.appendChild(modal);

  const open = () => modal.classList.remove('hidden');
  const close = () => modal.classList.add('hidden');

  modal.querySelector('#gal-close')?.addEventListener('click', close);
  modal.querySelector('#gal-backdrop')?.addEventListener('click', close);

  modal.querySelector('#gal-compare-fb')?.addEventListener('click', () => {
    scene.runSideBySideComparison(['cr7', 'm10', 'neymar']);
    close();
  });

  modal.querySelector('#gal-compare-a')?.addEventListener('click', () => {
    scene.runSideBySideComparison(['blaze', 'frost', 'wony', 'nova']);
    close();
  });

  modal.querySelector('#gal-compare-b')?.addEventListener('click', () => {
    scene.runSideBySideComparison(['streamer', 'nerdy', 'yuna']);
    close();
  });

  modal.querySelector('#gal-clear-cmp')?.addEventListener('click', () => {
    scene.clearSideBySideComparison();
  });

  modal.querySelectorAll('[data-gal-play]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-gal-play') as CharacterId;
      scene.previewCharacterSignatureEmote(id);
      onCharacterSelected(id);
      close();
    });
  });

  modal.querySelectorAll('[data-gal-spawn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-gal-spawn') as CharacterId;
      scene.previewCharacterSpawn(id);
      onCharacterSelected(id);
      close();
    });
  });

  modal.querySelectorAll('[data-gal-trail]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-gal-trail') as CharacterId;
      scene.previewCharacterMovementTrail(id);
      onCharacterSelected(id);
      close();
    });
  });

  modal.querySelectorAll('[data-gal-sfx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-gal-sfx') as CharacterId;
      scene.playCharacterSound(id);
    });
  });

  return { open, close };
}
