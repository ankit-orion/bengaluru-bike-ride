# Bengaluru ride

A ride through central Bengaluru in the browser: MG Road, Church Street, Brigade Road, Cubbon Park and about five kilometres around them. You can ride a cycle, a motorbike or a supercar, from the rider's eyes or from behind.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes the site to `dist/`. `npm run data` rebuilds the city from the OpenStreetMap extract in `data/`.

## Controls

W throttle, S brake (hold to reverse), A and D steer, Space horn, V changes the view, T opens the map (click a place to go there), M sound, 1 2 3 change the ride, drag to look around.

## Where things come from

The streets, buildings and shop names are from OpenStreetMap (© OpenStreetMap contributors, ODbL). The signboard designs are not the real ones. Sky, trees and shop interiors are from Poly Haven, ground and wall materials from ambientCG, and sounds from Freesound, all CC0. People are made from the Microsoft Rocketbox avatars (MIT). The vehicles are modelled in code. The `audio`, `people`, `trees` and `rooms` folders in `public/` each have a `CREDITS.md` with the exact sources.
