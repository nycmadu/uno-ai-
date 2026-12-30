// Which signed-in players a round counts for, and how.
const LEVELS = ['easy', 'medium', 'hard'];

// Called once a round has started. A table with only AI opponents counts under
// its easiest AI, so adding an easy one cannot dress a win up as a hard one.
export function openScore(st) {
  const playing = st.players.filter((p) => st.order.includes(p.id));
  const people = playing.filter((p) => !p.bot);
  const mode = people.length > 1 ? 'friends' : LEVELS.find((level) => playing.some((p) => p.bot === level));
  const users = people.map((p) => p.user).filter(Boolean);
  st.score = {
    mode,
    // One account in two seats would win against itself, so it does not count.
    seats: people.filter((p) => p.user && users.indexOf(p.user) === users.lastIndexOf(p.user)).map((p) => ({ id: p.id, user: p.user })),
  };
}

// Leaving mid-round is a loss. Returns the results to save.
export function leaveScore(st, id) {
  const seat = st.phase === 'play' && st.score?.seats.find((s) => s.id === id);
  if (!seat) return [];
  st.score.seats = st.score.seats.filter((s) => s !== seat);
  return [{ user: seat.user, mode: st.score.mode, won: false }];
}

// Once the round is over, returns the results to save, a single time.
export function closeScore(st) {
  if (st.phase !== 'over' || !st.score) return [];
  const { mode, seats } = st.score;
  st.score = null;
  return seats.map((s) => ({ user: s.user, mode, won: s.id === st.winner }));
}
