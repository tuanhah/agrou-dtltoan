import { test, expect } from '@playwright/test';
test('comparison controls, stepping, seeking, switching direction, transitions, looping and VFX', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/docs/animation-review/?frame=46');
  await page.waitForFunction(() => (window as any).study);
  await expect(page.locator('#frame')).toContainText('046');
  await page.click('#step');
  await expect(page.locator('#frame')).toContainText('047');
  await page.click('#prev');
  await expect(page.locator('#frame')).toContainText('046');
  await page.screenshot({ path: 'docs/animation-review/review-page.png' });
  const draw = () => page.evaluate(() => (window as any).study.actor.getRenderedBody().drawing);
  const sample = await draw();
  await page.evaluate(() => {
    const s = (window as any).study;
    s.go(77);
    s.go(46);
  });
  expect(await draw()).toEqual(sample);
  await page.selectOption('#bg', 'alpha');
  await expect(page.locator('#stage')).toHaveClass('alpha');
  await page.selectOption('#dir', 'west');
  await page.selectOption('#action', 'walking');
  await page.selectOption('#next', 'running');
  await page.evaluate(() => (window as any).study.go(124));
  expect((await draw()).animation).toBe('running');
  expect((await draw()).direction).toBe('west');
  await page.selectOption('#bg', 'room');
  await page.selectOption('#speed', '2');
  await page.check('#rig');
  await page.check('#vfx');
  expect(await page.evaluate(() => (window as any).study.effects.particles.enabled)).toBe(true);
  await page.uncheck('#vfx');
  await page.uncheck('#rig');
  await page.uncheck('#loop');
  await page.evaluate(() => (window as any).study.go(208));
  await page.click('#play');
  await expect(page.locator('#play')).toHaveText('Play');
  await page.check('#loop');
  await page.click('#play');
  await expect.poll(async () => Number(await page.locator('#seek').inputValue())).toBeLessThan(200);
  expect(errors).toEqual([]);
});

test('every ability plays through the game event timeline, with physical equipment and VFX disabled', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(
    () => (window as any).__CHARACTER_GAME__?.scene.getScene('CharacterPlayground')?.player,
  );
  const proof = await page.evaluate(async () => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
    s.scene.pause();
    // @ts-ignore runtime Vite module
    const { ROLE_ABILITY_CATALOG } = await import('/src/werewolf/RoleAbilitySync.ts');
    const failures: string[] = [];
    let frames = 0;
    s.setWerewolfPreviewPhase('discussion');
    s.vfx.setVFXEnabled(false);
    s.vfx.sfx.setMuted(true);
    const actors = s.getRolePreviewActors();
    for (const name of Object.keys(ROLE_ABILITY_CATALOG)) {
      const meta = ROLE_ABILITY_CATALOG[name];
      s.roleVfx.clearAll();
      for (const p of actors) {
        p.stateMachine.reset();
        p.setSpeaking(false);
        p.lookAtPlayer(null);
        p.playDirectAnimation('campfire_sitting');
      }
      s.previewRoleAbility(name, ['campfire_2', 'campfire_4'], 'success', 'day');
      let high = -Infinity,
        low = Infinity,
        projectile = false,
        equipment = false;
      for (let k = 0; k < Math.ceil((meta.totalDurationMs / 1000) * 60) + 5; k++) {
        for (const p of actors) p.updateCharacter(1000 / 60);
        s.roleVfx.update(1000 / 60);
        const d = s.player.getRenderedBody().drawing;
        if (d.role?.equip) equipment = true;
        high = Math.max(high, d.rightArm.end.y);
        low = Math.min(low, d.rightArm.end.y);
        if (s.roleVfx.projectiles.some((v: any) => v.physical)) projectile = true;
        if (s.vfx.particles.getActiveCount() || s.roleVfx.projectiles.some((v: any) => !v.physical))
          failures.push(name + ' effects');
        for (const limb of [d.leftArm, d.rightArm, d.leftLeg, d.rightLeg]) {
          if (!Number.isFinite(limb.end.x + limb.end.y + limb.joint.x + limb.joint.y))
            failures.push(name + ' invalid');
        }
        frames++;
      }
      if (high - low < 3) failures.push(name + ' static');
      if (/witch|cupid|hunter/.test(name) && !projectile) failures.push(name + ' missing release');
      if (/witch|cupid|hunter|elder|piper|guard|seer|chief/.test(name) && !equipment)
        failures.push(name + ' no equipment');
    }
    return { frames, failures: failures.slice(0, 10), abilities: Object.keys(ROLE_ABILITY_CATALOG).length };
  });
  expect(proof.abilities).toBe(19);
  expect(proof.failures).toEqual([]);
});
