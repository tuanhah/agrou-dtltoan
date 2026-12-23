import { it, vi } from 'vitest';
import { playOnlineMatches } from './helpers/roomWorld';

vi.setConfig({ testTimeout: 30_000 });

it('plays whole online matches with 12 people without leaking secrets', () => playOnlineMatches(12));
