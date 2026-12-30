// Signing in, and the win record shown on the home screen.
const $ = (id) => document.getElementById(id);
const MODES = { easy: 'Easy AI', medium: 'Medium AI', hard: 'Hard AI', friends: 'With friends' };
// Worked out from the saved record, so there is nothing extra to store.
const BADGES = [
  ['🏆', 'First win', (t) => t.won >= 1],
  ['🔥', '3 in a row', (t, me) => me.best >= 3],
  ['🧠', 'Beat Hard AI', (t, me) => me.modes.hard.won >= 1],
  ['🎉', 'Beat a friend', (t, me) => me.modes.friends.won >= 1],
  ['🃏', '25 games', (t) => t.played >= 25],
  ['⭐', '10 wins', (t) => t.won >= 10],
  ['🤖', '10 Hard wins', (t, me) => me.modes.hard.won >= 10],
  ['👑', '50 wins', (t) => t.won >= 50],
];
const percent = (r) => (r.played ? `${Math.round((r.won / r.played) * 100)}%` : '–');

let creating = false;
let onSignIn = () => {};

async function api(path, body) {
  const res = await fetch(`/api/${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!data) throw new Error('Couldn’t reach the server. Try again.');
  if (data.error) throw new Error(data.error);
  return data.me;
}

function show(me) {
  $('signed-out').hidden = !!me;
  $('signed-in').hidden = !me;
  if (!me) return;
  const rows = Object.entries(MODES).map(([id, label]) => [label, me.modes[id]]);
  const total = rows.reduce((t, [, r]) => ({ played: t.played + r.played, won: t.won + r.won }), { played: 0, won: 0 });
  $('account-name').textContent = $('profile-title').textContent = me.name;
  $('account-sum').textContent = `${total.won} ${total.won === 1 ? 'win' : 'wins'} · ${BADGES.filter(([, , has]) => has(total, me)).length} badges`;
  $('badges').replaceChildren(...BADGES.map(([icon, label, has]) => {
    const li = document.createElement('li');
    const got = has(total, me);
    li.className = got ? 'got' : '';
    li.append(Object.assign(document.createElement('span'), { textContent: icon, ariaHidden: 'true' }), label);
    if (!got) li.append(Object.assign(document.createElement('span'), { textContent: ' (not yet)', className: 'sr-only' }));
    return li;
  }));
  $('admin-link').hidden = !me.admin;
  $('stat-won').textContent = total.won;
  $('stat-played').textContent = total.played;
  $('stat-rate').textContent = percent(total);
  $('stat-best').textContent = me.best;
  $('stat-modes').replaceChildren(...rows.map(([label, r]) => {
    const tr = document.createElement('tr');
    [label, r.won, r.played, percent(r)].forEach((text, i) => {
      const cell = document.createElement(i ? 'td' : 'th');
      cell.textContent = text;
      if (!i) cell.scope = 'row';
      tr.append(cell);
    });
    return tr;
  }));
}

export async function refreshAccount() {
  try {
    const me = await api('me');
    show(me);
    return me;
  } catch {
    return null; // offline: leave the panel as it was
  }
}

function setMode(create) {
  creating = create;
  $('auth-title').textContent = $('auth-go').textContent = create ? 'Create account' : 'Sign in';
  $('auth-switch').textContent = create ? 'I already have an account' : 'Create a new account';
  $('auth-note').hidden = !create;
  $('auth-password').autocomplete = create ? 'new-password' : 'current-password';
  $('auth-error').textContent = '';
}

export function setupAccount(signedIn, toast) {
  onSignIn = signedIn;
  $('account-open').onclick = () => {
    setMode(false);
    $('auth').showModal();
  };
  $('auth-switch').onclick = () => setMode(!creating);
  $('auth-cancel').onclick = () => $('auth').close();
  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('auth-go').disabled = true;
    $('auth-error').textContent = '';
    try {
      const me = await api(creating ? 'signup' : 'signin', { name: $('auth-name').value.trim(), password: $('auth-password').value });
      $('auth-password').value = '';
      $('auth').close();
      show(me);
      onSignIn(me);
    } catch (err) {
      $('auth-error').textContent = err.message;
    }
    $('auth-go').disabled = false;
  });
  $('signed-in').onclick = () => $('profile').showModal();
  $('change-open').onclick = () => {
    $('change-form').reset();
    $('change-error').textContent = '';
    $('change').showModal();
  };
  $('change-cancel').onclick = () => $('change').close();
  $('change-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('change-go').disabled = true;
    $('change-error').textContent = '';
    try {
      show(await api('password', { current: $('change-current').value, password: $('change-new').value }));
      $('change-form').reset();
      $('change').close();
      toast('Password changed');
    } catch (err) {
      $('change-error').textContent = err.message;
    }
    $('change-go').disabled = false;
  });
  $('sign-out').onclick = async () => {
    try {
      show(await api('signout', {}));
      $('profile').close();
    } catch (err) {
      toast(err.message);
    }
  };
}
