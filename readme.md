# Pile On!

An online card game for 2 to 8 players on a 3D table, with AI players when nobody else is around. It runs entirely on Cloudflare.

## Rules

- Everyone gets 7 cards, whatever the AI level. Match the top card by color, number or symbol, or play a wild. First to empty their hand wins.
- **Stacking:** any +2 or +4 can go on any other +2 or +4. The total carries to the next player, and whoever can't (or won't) add to it takes the lot and misses their turn.
- If you draw a card you can use, you may play it straight away or keep it.
- Down to one card? Press **Last card!** You get a 2 second head start, then anyone can catch you for 2 cards until the next player moves.
- Turns last 20 seconds, then the game draws for you.
- Rounds last 5 minutes at most. When time runs out, the fewest cards wins.

These are the normal rules. An admin can change them for everyone on the `/admin` page: starting cards, stacking, drawing, jumping in, the penalty for being caught, both clocks, and an extra effect for any number card. **How to play** always shows the rules in force, and a change starts with the next round. The options live in `public/js/rules.js`.

AI players follow custom rules, but never jump in out of turn.

## AI players

| Level | How it plays |
| --- | --- |
| Easy | Plays any card that fits, sometimes draws for no reason, often forgets to call its last card |
| Medium | Sensible, saves its wilds, makes the odd mistake |
| Hard | Plays the round out in its head hundreds of times before every move |

None of them can see other hands.

## Accounts

Signing in is optional. An account is a username and password, and keeps wins, rounds played, win rate and best streak, split by AI level and games with friends. Leaving a round early counts as a loss.

The top 10 accounts by wins are shown to signed-in players under **Top players**.

Passwords are stored salted and hashed. No email is collected, so a forgotten password can only be reset by an admin.

Accounts named in `ADMIN_USERS` in `wrangler.jsonc` can open `/admin` to see every account, set a temporary password, sign someone out everywhere, turn an account off, clear a record or delete an account, and to switch new sign-ups on or off. Make sure a name is already registered before adding it there, since whoever holds that name becomes an admin.

### Forgot the admin password

In the Cloudflare dashboard, open the `pile-on` Worker, then **Settings → Variables and Secrets**. Add a **Secret** named `ADMIN_RESET_PASSWORD` holding a new password of at least 12 characters, and deploy. Sign in to the game with it: it becomes the account's password and every other device is signed out. Each value works once. Delete the secret afterwards.

## Put it online

```sh
npm install
npx.cmd wrangler login
npm.cmd run deploy
```

On Mac or Linux, drop the `.cmd`. The game goes live at the domain set in `wrangler.jsonc`. The free Cloudflare plan is enough to start with.

To deploy on every push instead, open **Workers & Pages** in the Cloudflare dashboard, create a Worker from this GitHub repository, name it `pile-on`, and use `npx wrangler deploy` as the deploy command.

## Work on it

```sh
npm run dev     # play locally at http://localhost:8787
npm test
npm run vendor  # refresh public/vendor after upgrading three or the fonts
```

- `src/game.js`: the rules
- `src/bot.js`: the AI players
- `src/accounts.js`: accounts, sign-ins and win records, in one Durable Object
- `src/score.js`: which results count for whom
- `src/worker.js`: rooms and connections, one Durable Object per room
- `public/js/table.js`: the 3D table
- `public/js/extras.js`: the menu extras, reactions and confetti
- `public/js/cards.js`: the card artwork
