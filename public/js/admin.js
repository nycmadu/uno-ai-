// The admin page. The server checks every request; this only draws it.
import { DEFAULTS, EFFECTS, NUMBERS, OPTIONS, cleanRules } from './rules.js';

const $ = (id) => document.getElementById(id);
let page = 0;
let latest = 0;

async function api(body) {
  const res = await fetch('/api/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('Couldn’t reach the server. Try again.'); });
  if (res.status === 404) {
    $('portal').hidden = true;
    throw new Error('Sign in to the game with an admin account, then come back here.');
  }
  if (!res.ok) throw new Error('Something went wrong. Try again.');
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data;
}

function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}

const day = (ms) => (ms ? new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'not yet');

function person(u) {
  const box = el('section', undefined, 'person');
  const name = el('h2', u.name);
  if (u.admin) name.append(el('small', 'Admin'));
  if (u.disabled) name.append(el('small', 'Turned off'));
  const rate = u.played ? ` (${Math.round((u.won / u.played) * 100)}%)` : '';
  const tools = el('div', undefined, 'tools');
  const tool = (label, action, question, className) => {
    const b = el('button', label, className);
    b.type = 'button';
    b.onclick = async () => {
      if (question && !confirm(question)) return;
      b.disabled = true;
      try {
        const result = await api({ action, id: u.id });
        if (result.password) {
          $('new-password').textContent = result.password;
          $('reset-note').textContent = `Give this to ${u.name}. It is only shown once. They can change it after signing in.`;
          $('reset').showModal();
        }
        await load(`${label}: done for ${u.name}.`);
      } catch (err) {
        $('message').textContent = err.message;
        b.disabled = false;
      }
    };
    tools.append(b);
  };
  if (!u.admin) {
    tool('Reset password', 'resetPassword', `Reset the password for ${u.name}? Their old one stops working and they are signed out.`);
    if (u.devices) tool('Sign out', 'signOut', `Sign ${u.name} out on every device?`);
    if (u.disabled) tool('Turn on', 'enable');
    else tool('Turn off', 'disable', `Turn off ${u.name}? They can’t sign in until you turn it back on.`);
  }
  tool('Clear record', 'resetStats', `Clear all wins and games for ${u.name}? This can’t be undone.`, 'danger');
  if (!u.admin) tool('Delete', 'delete', `Delete ${u.name} and their record for good? This can’t be undone.`, 'danger');
  box.append(
    name,
    el('p', `${u.won} won of ${u.played}${rate} · best streak ${u.best}`),
    el('p', `Joined ${day(u.created)} · last seen ${day(u.seen)} · signed in on ${u.devices} ${u.devices === 1 ? 'device' : 'devices'}`),
    tools,
  );
  return box;
}

async function load(message = '') {
  const turn = ++latest;
  try {
    const data = await api({ action: 'list', search: $('search').value, page });
    if (turn !== latest) return; // a newer search is already on its way
    if (!data.users.length && page) {
      page--;
      return load(message);
    }
    for (const [key, n] of Object.entries(data.totals)) $(`t-${key}`).textContent = n;
    $('people').replaceChildren(...(data.users.length ? data.users.map(person) : [el('p', 'No accounts match.', 'person')]));
    showSignUps(data.signUps);
    if ($('portal').hidden) showRules(data.rules); // once, so a search never undoes unsaved choices
    $('prev').hidden = !page;
    $('next').hidden = !data.more;
    $('portal').hidden = false;
    $('message').textContent = message;
  } catch (err) {
    $('message').textContent = err.message;
  }
}

function showSignUps(open) {
  $('signups').checked = open;
  $('signups-note').textContent = open ? 'Anyone can make an account' : 'Nobody new can make an account';
}

$('signups').onchange = async () => {
  const open = $('signups').checked;
  $('signups').disabled = true;
  try {
    showSignUps((await api({ action: open ? 'openSignUps' : 'closeSignUps' })).signUps);
    $('message').textContent = '';
  } catch (err) {
    $('signups').checked = !open;
    $('message').textContent = err.message;
  }
  $('signups').disabled = false;
};

// ---------- Game rules ----------

function picker(name, label, choices) {
  const row = el('label', undefined, 'rule-row');
  const select = el('select');
  select.name = name;
  // The position is used as the value, because some choices are not text.
  choices.forEach(([, text], i) => select.append(new Option(text, i)));
  row.append(el('span', label), select);
  return row;
}
const effectChoices = Object.entries(EFFECTS).map(([id, [title]]) => [id, title]);
$('rule-options').append(...Object.entries(OPTIONS).map(([key, o]) => picker(key, o.label, o.choices)));
$('card-options').append(...NUMBERS.map((n) => picker(`card${n}`, `Every ${n}`, effectChoices)));

const form = $('rules-form');
const indexOf = (choices, value) => choices.findIndex(([v]) => v === value);
const isNormal = (r) => JSON.stringify(cleanRules(r)) === JSON.stringify(cleanRules(DEFAULTS));

function fillRules(r) {
  for (const [key, o] of Object.entries(OPTIONS)) form.elements[key].value = indexOf(o.choices, r[key]);
  for (const n of NUMBERS) form.elements[`card${n}`].value = indexOf(effectChoices, r.cards[n]);
}

function showRules(r) {
  fillRules(r);
  $('rules-state').textContent = isNormal(r) ? 'Normal' : 'Custom';
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const rules = { cards: {} };
  for (const [key, o] of Object.entries(OPTIONS)) rules[key] = o.choices[form.elements[key].value][0];
  for (const n of NUMBERS) rules.cards[n] = effectChoices[form.elements[`card${n}`].value][0];
  try {
    showRules((await api({ action: 'setRules', rules })).rules);
    $('rules-message').textContent = 'Saved. New rounds use these rules.';
  } catch (err) {
    $('rules-message').textContent = err.message;
  }
});
form.addEventListener('change', () => ($('rules-message').textContent = 'Not saved yet.'));
$('rules-normal').onclick = () => {
  fillRules(DEFAULTS);
  $('rules-message').textContent = 'Not saved yet.';
};

let typing;
$('search').addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(() => {
    page = 0;
    load();
  }, 250);
});
$('prev').onclick = () => (page--, load());
$('next').onclick = () => (page++, load());
$('reset-close').onclick = () => $('reset').close();
$('reset').addEventListener('close', () => ($('new-password').textContent = ''));
load();
