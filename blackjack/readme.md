# The Gotham Room

Live multiplayer blackjack at `blackjack.chrisnyc.net`. Play chips only: they have no cash value and cannot be bought or cashed out.

- **Tables:** Main Floor ($10 to $500, Marco), Jade Room ($50 to $2,500, Mei), High Limit Salon ($250 to $10,000, Andre), and private tables with an invite link.
- **Rules:** six decks, dealer stands on all 17s, blackjack pays 3 to 2, insurance, late surrender, double after split, split to four hands. Side bets: Perfect Pairs and 21+3.
- **Chips:** everyone starts with 5,000. Below 10, the house stakes you another 1,000.
- **House players:** public tables have computer players. They are always labelled "house".

## How it works

A Cloudflare Worker (`src/worker.js`) serves the site and passes WebSockets to one Durable Object per table. A second Durable Object (`src/bank.js`) holds every player's chips. The rules are in `src/game.js`. The shoe and the hole card stay on the server until they are dealt or turned.

The page is plain JavaScript with three.js. There is no build step. After upgrading three.js, run `npm run vendor`.

## Run it

```
npm install
npm test
npm run dev
```

## Deploy

`npx wrangler login`, then `npm run deploy`. The domain is set in `wrangler.jsonc`, and `chrisnyc.net` must be on the same Cloudflare account.

To deploy from GitHub instead, create a Worker named `gotham-blackjack` from this repository, with root directory `blackjack` and deploy command `npx wrangler deploy`.

## Assets

`art/` holds the scripts that made the room, dealers, cards and sound. They are kept for reference: they contain paths from the machine they ran on, and need Blender's `bpy`, the source data and Kokoro.

- Dealers: MakeHuman base mesh, clothes and skins (CC0)
- Card faces: Adrian Kennard's playing cards (CC0)
- Voices: Kokoro-82M (Apache-2.0). The dealers are synthetic voices.
- Room, music and other sounds: made for this project
- three.js (MIT); DM Serif Display and Figtree (OFL)
