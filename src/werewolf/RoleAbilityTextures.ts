import Phaser from 'phaser';

function makeTex(
  scene: Phaser.Scene,
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): void {
  if (scene.textures.exists(key)) return;
  const ct = scene.textures.createCanvas(key, w, h);
  if (!ct) return;
  const ctx = ct.getContext();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  draw(ctx);
  ct.refresh();
}

/**
 * Generates crisp 2D cartoon props, weapons, shields, potions, flutes, staffs,
 * wolf transformation crests, and stylized VFX textures matching our medieval forest style.
 */
export function registerRoleAbilityTextures(scene: Phaser.Scene): void {
  const INK = '#1e1410';

  // 1. Seer Crystal Ball
  makeTex(scene, 'ww_prop_crystal_ball', 44, 44, (ctx) => {
    const g = ctx.createRadialGradient(18, 16, 3, 22, 22, 17);
    g.addColorStop(0, '#e0f2fe');
    g.addColorStop(0.45, '#38bdf8');
    g.addColorStop(1, '#1d4ed8');
    ctx.fillStyle = g;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(22, 22, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Crescent moon & star inside crystal
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.arc(23, 22, 6, 0.4, Math.PI * 1.65);
    ctx.arc(26, 20, 4.8, Math.PI * 1.5, 0.5, true);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.ellipse(15, 14, 4, 2.5, -0.5, 0, Math.PI * 2);
    ctx.fill();
  });

  // 2. Guard Medieval Shield (matches guard.png golden pine emblem)
  makeTex(scene, 'ww_prop_shield', 48, 56, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(24, 4);
    ctx.lineTo(43, 12);
    ctx.lineTo(40, 34);
    ctx.quadraticCurveTo(36, 46, 24, 52);
    ctx.quadraticCurveTo(12, 46, 8, 34);
    ctx.lineTo(5, 12);
    ctx.closePath();
    ctx.fillStyle = '#eab308';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner dark teal/blue shield body
    ctx.beginPath();
    ctx.moveTo(24, 10);
    ctx.lineTo(37, 16);
    ctx.lineTo(35, 33);
    ctx.quadraticCurveTo(31, 42, 24, 46);
    ctx.quadraticCurveTo(17, 42, 13, 33);
    ctx.lineTo(11, 16);
    ctx.closePath();
    ctx.fillStyle = '#1e3a5f';
    ctx.fill();
    ctx.stroke();

    // Golden pine tree crest
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(24, 16);
    ctx.lineTo(31, 27);
    ctx.lineTo(27, 27);
    ctx.lineTo(32, 36);
    ctx.lineTo(16, 36);
    ctx.lineTo(21, 27);
    ctx.lineTo(17, 27);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(22.5, 36, 3, 5);
  });

  // 3. Witch Healing Potion (Green) & Poison Potion (Purple)
  const drawPotion = (key: string, liquidLight: string, liquidDark: string) => {
    makeTex(scene, key, 36, 44, (ctx) => {
      // Cork
      ctx.fillStyle = '#b45309';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.fillRect(14, 4, 8, 6);
      ctx.strokeRect(14, 4, 8, 6);
      // Bottle neck
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(13, 9, 10, 7);
      ctx.strokeRect(13, 9, 10, 7);
      // Bulb
      const g = ctx.createRadialGradient(14, 25, 2, 18, 28, 13);
      g.addColorStop(0, liquidLight);
      g.addColorStop(1, liquidDark);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(18, 28, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Glass highlight
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.ellipse(13, 24, 3, 4.5, -0.4, 0, Math.PI * 2);
      ctx.fill();
    });
  };
  drawPotion('ww_prop_potion_heal', '#86efac', '#16a34a');
  drawPotion('ww_prop_potion_poison', '#e879f9', '#7e22ce');

  // 4. Hunter Wooden Bow & Arrow
  makeTex(scene, 'ww_prop_bow', 36, 68, (ctx) => {
    // Bowstring
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(10, 8);
    ctx.lineTo(10, 60);
    ctx.stroke();
    // Wooden stave
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(10, 8);
    ctx.quadraticCurveTo(32, 34, 10, 60);
    ctx.stroke();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(10, 8);
    ctx.quadraticCurveTo(32, 34, 10, 60);
    ctx.stroke();
  });

  makeTex(scene, 'ww_prop_arrow', 48, 16, (ctx) => {
    // Shaft
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(6, 8);
    ctx.lineTo(38, 8);
    ctx.stroke();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(6, 8);
    ctx.lineTo(38, 8);
    ctx.stroke();
    // Steel tip
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(45, 8);
    ctx.lineTo(35, 3);
    ctx.lineTo(37, 8);
    ctx.lineTo(35, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Fletching feathers
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.moveTo(4, 8);
    ctx.lineTo(12, 3);
    ctx.lineTo(15, 8);
    ctx.lineTo(12, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // 5. Cupid Golden Bow & Heart Arrow
  makeTex(scene, 'ww_prop_cupid_bow', 38, 68, (ctx) => {
    ctx.strokeStyle = '#fbcfe8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(11, 8);
    ctx.lineTo(11, 60);
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(11, 8);
    ctx.quadraticCurveTo(34, 34, 11, 60);
    ctx.stroke();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(11, 8);
    ctx.quadraticCurveTo(34, 34, 11, 60);
    ctx.stroke();
  });

  makeTex(scene, 'ww_prop_heart_arrow', 50, 22, (ctx) => {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(6, 11);
    ctx.lineTo(35, 11);
    ctx.stroke();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(6, 11);
    ctx.lineTo(35, 11);
    ctx.stroke();
    // Pink heart arrowhead
    ctx.fillStyle = '#f43f5e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(46, 11);
    ctx.bezierCurveTo(40, 2, 32, 4, 34, 11);
    ctx.bezierCurveTo(32, 18, 40, 20, 46, 11);
    ctx.fill();
    ctx.stroke();
  });

  // 6. Elder Wooden Staff
  makeTex(scene, 'ww_prop_elder_staff', 28, 86, (ctx) => {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(14, 80);
    ctx.lineTo(14, 24);
    ctx.quadraticCurveTo(14, 8, 22, 12);
    ctx.quadraticCurveTo(25, 18, 19, 22);
    ctx.stroke();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(14, 80);
    ctx.lineTo(14, 24);
    ctx.quadraticCurveTo(14, 8, 22, 12);
    ctx.quadraticCurveTo(25, 18, 19, 22);
    ctx.stroke();
  });

  // 7. Village Chief Ceremonial Staff & Golden Crown
  makeTex(scene, 'ww_prop_chief_staff', 34, 88, (ctx) => {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(17, 82);
    ctx.lineTo(17, 26);
    ctx.stroke();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(17, 82);
    ctx.lineTo(17, 26);
    ctx.stroke();
    // Golden medallion top
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(17, 17, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.moveTo(17, 9);
    ctx.lineTo(23, 21);
    ctx.lineTo(11, 21);
    ctx.closePath();
    ctx.fill();
  });

  // 8. Pied Piper Flute
  makeTex(scene, 'ww_prop_flute', 56, 14, (ctx) => {
    ctx.fillStyle = '#eab308';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(3, 4, 50, 6.5, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    for (const hx of [16, 23, 30, 37, 44]) {
      ctx.beginPath();
      ctx.arc(hx, 7.2, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // 9. Stylized Non-Graphic Claw Slashes (Werewolf red / White Wolf silver)
  const drawClaw = (key: string, main: string, core: string) => {
    makeTex(scene, key, 72, 72, (ctx) => {
      for (let i = -1; i <= 1; i++) {
        const off = i * 14;
        ctx.strokeStyle = main;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(10 + off * 0.5, 14 - off * 0.4);
        ctx.quadraticCurveTo(36 + off * 0.6, 30 - off * 0.2, 60 + off * 0.4, 56 - off * 0.3);
        ctx.stroke();
        ctx.strokeStyle = core;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(14 + off * 0.5, 16 - off * 0.4);
        ctx.quadraticCurveTo(36 + off * 0.6, 30 - off * 0.2, 56 + off * 0.4, 54 - off * 0.3);
        ctx.stroke();
      }
    });
  };
  drawClaw('ww_vfx_claw', '#dc2626', '#fef08a');
  drawClaw('ww_vfx_white_claw', '#bae6fd', '#ffffff');

  // 10. Translucent Magical Barrier Dome (Guard)
  makeTex(scene, 'ww_vfx_barrier', 120, 148, (ctx) => {
    const g = ctx.createRadialGradient(60, 72, 12, 60, 72, 60);
    g.addColorStop(0, 'rgba(56, 189, 248, 0.06)');
    g.addColorStop(0.72, 'rgba(56, 189, 248, 0.22)');
    g.addColorStop(1, 'rgba(250, 204, 21, 0.62)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(60, 74, 52, 66, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Subtle pine rune arc at top
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(60, 74, 44, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.stroke();
  });

  // 11. Symbolic Broken Heart (Lovers elimination)
  makeTex(scene, 'ww_vfx_broken_heart', 44, 40, (ctx) => {
    ctx.fillStyle = '#f43f5e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    // Left half
    ctx.beginPath();
    ctx.moveTo(20, 34);
    ctx.bezierCurveTo(4, 23, 3, 8, 12, 7);
    ctx.bezierCurveTo(16, 7, 19, 10, 20, 13);
    ctx.lineTo(17, 19);
    ctx.lineTo(21, 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Right half shifted slightly
    ctx.beginPath();
    ctx.moveTo(24, 34);
    ctx.lineTo(25, 25);
    ctx.lineTo(21, 19);
    ctx.lineTo(24, 13);
    ctx.bezierCurveTo(25, 10, 28, 7, 32, 7);
    ctx.bezierCurveTo(41, 8, 40, 23, 24, 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // 12. Curved Purple Musical Note (Pied Piper)
  makeTex(scene, 'ww_vfx_music_note', 28, 30, (ctx) => {
    ctx.fillStyle = '#c084fc';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(10, 22, 5.5, 4, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(14.5, 21);
    ctx.lineTo(14.5, 6);
    ctx.quadraticCurveTo(24, 7, 23, 15);
    ctx.quadraticCurveTo(20, 12, 14.5, 12);
    ctx.fill();
    ctx.stroke();
  });

  // 13. Werewolf & White Wolf Cartoon Transformation Crests (ears + cape/mane aura)
  const drawWolfCrest = (key: string, fur: string, innerEar: string, eye: string) => {
    makeTex(scene, key, 108, 66, (ctx) => {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.2;
      // Left pointed wolf ear
      ctx.fillStyle = fur;
      ctx.beginPath();
      ctx.moveTo(22, 42);
      ctx.lineTo(12, 8);
      ctx.lineTo(40, 24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = innerEar;
      ctx.beginPath();
      ctx.moveTo(23, 34);
      ctx.lineTo(18, 16);
      ctx.lineTo(34, 25);
      ctx.closePath();
      ctx.fill();

      // Right pointed wolf ear
      ctx.fillStyle = fur;
      ctx.beginPath();
      ctx.moveTo(86, 42);
      ctx.lineTo(96, 8);
      ctx.lineTo(68, 24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = innerEar;
      ctx.beginPath();
      ctx.moveTo(85, 34);
      ctx.lineTo(90, 16);
      ctx.lineTo(74, 25);
      ctx.closePath();
      ctx.fill();

      // Glowing wolf eyes accent
      ctx.fillStyle = eye;
      ctx.beginPath();
      ctx.ellipse(38, 48, 6, 3.2, 0.25, 0, Math.PI * 2);
      ctx.ellipse(70, 48, 6, 3.2, -0.25, 0, Math.PI * 2);
      ctx.fill();
    });
  };
  drawWolfCrest('ww_vfx_wolf_crest', '#4b5563', '#991b1b', '#facc15');
  drawWolfCrest('ww_vfx_white_wolf_crest', '#f1f5f9', '#94a3b8', '#38bdf8');

  // 14. Circular Aura Ring
  makeTex(scene, 'ww_vfx_aura_ring', 128, 64, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(64, 32, 54, 22, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(64, 32, 42, 16, 0, 0, Math.PI * 2);
    ctx.stroke();
  });
}
