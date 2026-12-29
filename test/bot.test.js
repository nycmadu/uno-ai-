import test from 'node:test';
import { expectBetter, playRound } from './helpers/rounds.js';

expectBetter('medium', 'easy', 1000, 0.6);

test('tables of up to 8 bots finish', () => {
  for (let n = 2; n <= 8; n++) for (let i = 0; i < 5; i++) playRound(Array.from({ length: n }, (_, k) => ['easy', 'medium', 'hard'][k % 3]));
});
