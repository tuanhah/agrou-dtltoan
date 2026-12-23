import { it, vi } from 'vitest';
import { playOnlineMatches } from './helpers/roomWorld';

vi.setConfig({ testTimeout: 30_000 });

it('plays whole online matches with 9 people without leaking secrets', () => playOnlineMatches(9));
