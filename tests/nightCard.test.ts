import { describe, expect, it } from 'vitest';
import { latestNews, newResult, witchQuestion } from '@/ui/NightCardModel';
import type { RoleId } from '@/werewolf/RoleDefinitions';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';

const NONE = { visions: 0, lover: null };
function night(roles: RoleId[] = ['werewolf', 'witch', 'seer', 'cupid', 'villager', 'villager']) {
  const engine = new WerewolfServerEngine('m', { strictNightTurnOrder: false });
  engine.startMatch(roles.map((roleId, i) => ({ playerId: `p${i}`, displayName: `Người <${i}>`, roleId })));
  engine.beginNight();
  return engine;
}

describe('Night card', () => {
  it('tells the seer, and nobody else, what the vision was', () => {
    const engine = night();
    engine.submitNightAction('p2', 'seer_inspect', ['p0']);
    const card = newResult(engine.getClientView('p2'), NONE)!;
    expect(card.tone).toBe('wolf');
    expect(card.html).toContain('LÀ PHE MA SÓI');
    expect(card.html).toContain('Người &#60;0&#62;');
    expect(newResult(engine.getClientView('p2'), { visions: 1, lover: null })).toBeNull();
    expect(newResult(engine.getClientView('p4'), NONE)).toBeNull();

    const clean = night();
    clean.submitNightAction('p2', 'seer_inspect', ['p4']);
    expect(newResult(clean.getClientView('p2'), NONE)!.html).toContain('KHÔNG PHẢI MA SÓI');
  });

  it('asks only the witch, first about the victim and then about the poison', () => {
    const engine = night();
    engine.submitNightAction('p0', 'werewolf_kill', ['p4']);
    const first = witchQuestion(engine.getClientView('p1'))!.html;
    expect(first).toContain('Người &#60;4&#62;');
    expect(first).toContain('data-night="heal"');
    expect(first).toContain('data-night="poison"');
    for (const id of ['p0', 'p2', 'p4']) expect(witchQuestion(engine.getClientView(id))).toBeNull();

    engine.submitNightAction('p1', 'witch_heal', ['p4']);
    const second = witchQuestion(engine.getClientView('p1'))!.html;
    expect(second).toContain('Đã dùng bình cứu');
    expect(second).not.toContain('data-night="heal"');
    engine.skipNightAction('p1', 'witch_poison');
    expect(witchQuestion(engine.getClientView('p1'))).toBeNull();
  });

  it('gives a box only to news that nothing else on the screen tells', () => {
    const engine = night();
    const log = () => engine.getClientView('p0').publicLog;
    expect(latestNews(log())).toBe(-1);
    engine.submitNightAction('p0', 'werewolf_kill', ['p5']);
    engine.resolveNight();
    expect(log().at(-1)).toContain('Ngày thứ');
    expect(log()[latestNews(log())]).toContain('Người rời làng: Người <5>');
  });

  it('tells a lover who the partner is', () => {
    const engine = night();
    engine.submitNightAction('p3', 'cupid_link', ['p4', 'p5']);
    expect(newResult(engine.getClientView('p4'), NONE)!.html).toContain('Người &#60;5&#62;');
    expect(newResult(engine.getClientView('p0'), NONE)).toBeNull();
  });
});
