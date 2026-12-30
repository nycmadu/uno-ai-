// Signing in, and the win record shown on the home screen.
const $ = (id) => document.getElementById(id);
const MODES = { easy: 'Easy AI', medium: 'Medium AI', hard: 'Hard AI', friends: 'With friends' };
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
  $('account-name').textContent = me.name;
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

export function setupAccount(signedIn) {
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
  $('sign-out').onclick = async () => {
    try {
      show(await api('signout', {}));
    } catch (err) {
      $('home-error').textContent = err.message;
    }
  };
}
