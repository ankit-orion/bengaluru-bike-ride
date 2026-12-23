# Bengaluru ride

A ride through Bengaluru in the browser. The map is the real city: 50 km across, centred on HSR Layout, with every street, building outline and named place that OpenStreetMap has for it. You can ride a cycle, a motorbike or a supercar, from the rider's eyes or from behind. Ride past a shop, a bank or a mall and its real name comes up with a link to its website; open the map to search for any street, area or place and be put down there.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes the site to `dist/`.

The city is kept as tiles: `public/data/tiles/` has one small binary file for every square of about two kilometres, `public/data/index.json` says what the whole city is, `public/data/overview.tile` is the light copy the big map draws, and `public/data/search.json` lists every named place and street for the map's search box. The game fetches only the tiles round the rider and lets go of the ones left behind, so the load time stays the same however big the map is.

To build the map from scratch:

```bash
node --max-old-space-size=8192 pipeline/pbf.mjs
```

cuts the 50 km square out of a bulk OpenStreetMap file (`data/osm_extract/southern-zone.osm.pbf`, from Geofabrik) into `data/raw_25km`.

```bash
node pipeline/brands.mjs
```

works out the website of each brand (a Domino's branch with no website of its own gets the one most Domino's branches give).

```bash
RAW=raw_25km node --max-old-space-size=12000 pipeline/build.mjs
```

builds the tiles and reads every one back to check that nothing was lost. It needs about 9 GB of memory and 15 minutes.

```bash
node pipeline/placeindex.mjs
```

makes the search list. The raw map files are not in the repository; the built tiles are.

Flyovers are raised. The map marks which stretches of road are bridges and which level they are on; `pipeline/flyovers.mjs` raises the ones that cross another road or a railway line, gives each a slope up from the ground at both ends, and writes the heights, side walls and pillars to `public/data/flyovers.json`. The game draws the decks from that file, and the rider and the traffic go over them or under them. A bridge that crosses nothing the map shows as a road or a railway, a river bridge for one, stays flat. To make only that file again, without building the tiles:

```bash
RAW=raw_25km ONLY=flyovers node --max-old-space-size=12000 pipeline/build.mjs
```

Each named place in a tile carries what the map records for it: what it is, its website, brand, phone, opening hours and address. Places the map does not have are added by hand in `data/extra_places.json`, and what some buildings look like in `data/building_looks.json`.

## Controls

W throttle, S brake (hold to reverse), A and D steer, Space horn, V changes the view, T opens the map (click a place to go there, or search by name), O opens the website of the place shown, M sound, 1 2 3 change the ride, drag to look around.

## Where things come from

The streets, buildings and shop names are from OpenStreetMap (© OpenStreetMap contributors, ODbL). The signboard designs are not the real ones. Sky, trees and shop interiors are from Poly Haven, ground and wall materials from ambientCG, and sounds from Freesound, all CC0. People are made from the Microsoft Rocketbox avatars (MIT). The vehicles are modelled in code. The `audio`, `people`, `trees` and `rooms` folders in `public/` each have a `CREDITS.md` with the exact sources.
