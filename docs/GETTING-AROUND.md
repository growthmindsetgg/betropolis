# Plan: cars you own, taxis, and a proper map

Status: plan, not built.

## 1. Cars: you only drive what you own

Today, parked cars around the city (`world.parked` in `iso/cityWorld.ts`) can be driven by anyone for free. That makes buying a car at Island Motors pointless.

- **Remove free cars.** Parked cars stay as scenery (they make the streets feel real), but you can't get into them. Walking up to one shows "Not your car".
- **Your car comes from Island Motors.** You buy it there, and from then on it's yours:
  - it waits in your parking spot at home
  - press F next to it to drive
  - it shows in the bag (Rides tab), and you can sell it at half price
- **Call your car:** if you own a car and you're far from home, a "Bring my car" button in the HUD delivers it to the nearest road after 10 seconds, for 25 BPOL. Owning a car saves you taxi fares, which gives it real value.
- **No car yet?** You walk or take a taxi.

## 2. Taxis

Call a taxi from anywhere to go anywhere on the island, for a fare in BPOL.

**How it works:**
1. Press **T**, or the taxi button in the HUD. The map opens in "pick a destination" mode.
2. Pick a place from the list (Home, Threads, Motors, The Dive, Wagie Burger, Corner Mart, The Arena, City Centre, the beach, the marina, and the football stadium once it exists), or click any spot on the map.
3. The fare shows before you confirm: **10 BPOL to start, plus 1 BPOL per 10 m**, so a cross-island ride costs about 30 to 40 BPOL. Confirm to call the taxi.
4. A yellow taxi pulls up at the nearest road within a few seconds. Walk to it and press E.
5. **The ride:**
   - the taxi drives the real roads to the destination
   - the camera follows it
   - the driver chats, with lines that use live market data ("SOL is up 6 percent today!")
   - **Skip ride** pays the same fare and fades straight to the destination
6. You get out at the nearest road to where you're going.

**Rules:**
- The fare is taken when you confirm, through a typed action in `game/state.ts` (like every other payment).
- Not enough BPOL: the taxi button explains why and suggests walking or a shift at Wagie Burger.
- Ballers get 15 percent off fares.
- A "Taxi Maxxing" trophy for 10 rides.
- Taxis also drive around as traffic, so the island feels alive.

## 3. A better map

The current minimap is a rotating corner map of the island's land and roads. It needs to become something you can actually find your way with.

### 3.1 Minimap (corner)
- Clear icons for every place (a shopping bag for Threads, a burger, a car for Motors, a horse for the Arena, a house for Home) instead of plain squares.
- Roads drawn as roads (dark with light edges), blocks in their district colours, water blue, beaches sand, parks green.
- Your arrow, your car when it's parked away from you, and the taxi when you've called one.
- A choice between north always up and turning with the camera, saved on the device.

### 3.2 Full map (press M)
- A full-screen island map that you can drag and zoom.
- The district names on the land (Downtown, Neon Strip, Marina, Shopping Street, Home Street, Beach).
- Every place with its icon and name. Click one to see a small card: what's inside, the shopkeeper, and how far it is.
- On the card:
  - **Set waypoint:** a line on the minimap and a glowing route on the road guide you there.
  - **Take a taxi:** shows the fare.
- Press M or Esc to close. The game pauses behind it, like the bag.
- Places that are still locked (City Centre before you rank) show a lock.

### 3.3 The map in the world
- Street name signs at junctions.
- Simple signposts with arrows to the big places (Arena, Beach, Downtown).
- The waypoint route glows on the road at night (see `docs/DAY-NIGHT.md`).

## 4. Build order (one PR each)

1. **Cars you own:** remove free cars, "Not your car", "Bring my car".
2. **Map icons and better minimap.**
3. **Full map (M), waypoints, district names.**
4. **Taxis:** call, fare, ride on real roads, skip ride, trophy.
5. **Signposts and street names.**

Each PR includes screenshots and states what was tested in the browser.

## 5. Decisions for the founder

- Taxi fare level (10 BPOL plus 1 per 10 m proposed).
- Whether "Bring my car" should cost BPOL (25 proposed) or be free.
