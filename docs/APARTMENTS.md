# Plan: Harbour Heights, a shared apartment building

Status: plan, not built. Replaces the single private house (the `home` lot and `iso/house.ts`).

## 1. The idea

Today every player gets their own house on the same lot, and nobody else can see it. Instead, the island has **one shared apartment building, Harbour Heights**, that lives on the server. Everyone who joins rents a unit in it. Your neighbours are real players, and the hallways, lift and lobby are places where you meet them.

Why it is better for the game:
- It makes the city feel alive and multiplayer from the first minute: name plates on doors, lights on in other flats.
- Your flat becomes a status symbol: a studio on floor 2 versus a penthouse with a sea view.
- It gives rent (already in the economy, section 8 of `GAME-DESIGN.md`) a real reason to exist.

## 2. Player flow

1. **Lobby.** The `home` door in the city now leads to the Harbour Heights lobby, with a concierge NPC (fits the shopkeeper cast in `WALK-IN-PLACES.md`).
2. **Pick your flat (first visit only).** The concierge opens a building map: floors as rows, units as tiles.
   - Free units are lit, taken ones show the owner's name.
   - Each tile shows its tier, view (sea, city, courtyard) and rent.
   - Pick one and you get a **key card** in your bag.
3. **Go home.** Lobby, then lift, then your floor's hallway. Your door glows; other doors show their owner's name plate.
4. **Inside.** The same flat you have today (PC, bed, wardrobe, kitchen), one layout per tier.
5. **Leave** through your front door back to the hallway, or take the lift down to the city.

## 3. Units and tiers

| Tier | Floors | How many | Rent per week | Notes |
|---|---|---|---|---|
| Studio | 1 to 4 | most units | free | Everyone always has one |
| One-bed | 5 to 9 | some | 500 BPOL | Bigger room, balcony |
| Penthouse | 10 | 4 to 6 | 2,500 BPOL | Sea view, roof terrace, name on the lobby board |

- Start with one building of about 100 units. When it is nearly full, open a second tower (same model, new name) instead of making one huge building.
- **Moving:** you can move once a week. Upgrading needs a free unit of that tier.
- **Rent not paid:** after a one-week grace period you move down to a free studio and keep everything you own. Nobody is ever homeless.

## 4. Room access

Each flat has one **access mode**, set by the owner from a panel by the front door:

| Mode | Who can enter |
|---|---|
| Locked (default) | Only you |
| Friends | You and the players on your key list |
| Open house | Anyone, for example for a watch party |

- **Knock:** a player at a locked door can knock. You get a toast ("Ser Pump is knocking. Let in?") and can let them in once.
- **Key list:** give or take back keys from your flat panel. Taking a key back removes that person from your flat at once.
- **Guests can look, walk and chat, but they can't use your PC, bed, fridge or wardrobe.** Those stay owner-only.
- **Kick:** the owner can send any guest back to the hallway.
- Up to 8 people in a flat at once.

## 5. Without a wallet (practice mode)

Practice players keep a local flat (today's behaviour), shown as "Guest floor, practice". They can walk the lobby and hallways and see other players' doors, but they can't claim a unit. Connecting a wallet lets them claim one. This keeps the game playable with no sign-in.

## 6. Server design

This is the first feature that needs a shared server, so it sets the pattern for multiplayer.

**Recommended: Supabase** (Postgres, Realtime and row-level security). It is cheap, quick to set up and already used by the team on another project.

- **Sign-in:** the player signs a message with their Solana wallet. The server checks the signature and issues a session. No passwords.
- **Tables:**
  - `units`: id, building, floor, number, tier, view, owner_wallet, access_mode, rent_paid_until.
  - `unit_keys`: unit_id, wallet.
  - `knocks`: unit_id, from_wallet, at, answered.
- **Claiming is atomic:** a unique owner per unit, plus one unit per wallet, enforced by the database. Two people clicking the same flat can't both get it.
- **Row-level security:** only the owner changes access mode or keys; anyone signed in can read the building map.
- **Presence:** a Realtime channel per flat and per hallway shows who is there, plus simple position updates (a few per second) so you can see each other walk.
- **Rent needs BPOL on the server.** Today BPOL lives in the browser's localStorage, so anyone can edit it. Paid tiers must wait until BPOL balances move to the server. Studios work without this.
- **Optional, later (good for the Solana judges):** an on-chain lease, a small program account per claimed unit, so ownership of a penthouse is verifiable on devnet.

## 7. Build order (one PR each)

1. **Lobby and hallway scenes, offline.** Lobby with concierge, lift, one hallway with doors; your flat behind your door. Units are faked locally. No server yet.
2. **Building map and claim, offline.** The concierge map UI, tiers and views, key card in the bag. Taken units are NPC rivals.
3. **Server: sign-in and units.** Supabase project, wallet sign-in, `units` table, real claim and move. Practice mode stays local.
4. **Access modes and keys.** Locked, Friends, Open house, key list, guest limits on furniture.
5. **Presence and knocking.** See other players in hallways and flats, knock and let in, kick.
6. **Rent and paid tiers.** Only after BPOL balances are on the server.
7. **Optional on-chain lease.**

Each PR includes screenshots and states what was tested in the browser.

## 8. Decisions for the founder

- The building name (working name Harbour Heights) and number of units.
- Whether penthouses go to the highest bidder in BPOL or to the leaderboard top 5 each season.
- Supabase (recommended) or another server.
