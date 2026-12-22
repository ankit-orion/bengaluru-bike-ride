# People: credits and licence

The pedestrians in this folder, and the riders, drivers and passengers of the traffic, are made from the Microsoft Rocketbox avatar library.

- Source: https://github.com/microsoft/Microsoft-Rocketbox (branch `master`)
- Licence: MIT, Copyright (c) 2020 Microsoft. The full notice is at the end of this file, as the repository's `LICENSE.md` states it.

The files here (`<Avatar>.bin`, `<Avatar>.jpg`, `<Avatar>_n.jpg`, `index.json`) are converted copies, not the original files. They are produced by `pipeline/people/fetch.sh` (download) and `pipeline/people/convert.mjs` (conversion); the exact list of source files, with their paths in the repository, is `pipeline/people/sources.tsv`.

## Avatars used

From `Assets/Avatars/Adults/`:

| Avatar | What it looks like |
| --- | --- |
| Male_Adult_15 | man, white kurta and pyjama, cap, beard, sandals |
| Male_Adult_17 | man, blue and white track jacket, jeans |
| Male_Adult_08 | man, light blue shirt, dark jeans |
| Male_Adult_14 | man, grey shirt tucked into khaki trousers |
| Male_Adult_04 | man, black jacket, curly hair |
| Female_Adult_06 | woman, olive tunic and trousers, white head scarf |
| Female_Adult_05 | woman, pink jacket, jeans |
| Female_Adult_08 | woman, grey T-shirt, jeans, long dark hair |
| Female_Adult_09 | woman, long brown cardigan, black trousers |
| Female_Adult_03 | woman, purple top, black trousers, short black hair |

From `Assets/Avatars/Professions/`:

| Avatar | What it looks like |
| --- | --- |
| Business_Male_06 | man, white shirt, black trousers |
| Business_Male_05 | man, dark suit, purple shirt |
| Business_Female_01 | woman, navy trouser suit, white shirt |
| Business_Female_04 | woman, pinstripe trouser suit |

For each avatar the `Export/<Avatar>.fbx` mesh was used, with these textures from its `Textures` folder: `*_body_color.tga`, `*_head_color.tga`, `*_opacity_color.tga` (where the avatar has one), and the body and head `*_normal.tga` and `*_specular.tga`.

## Motion-capture clips used

Walks, from `Assets/Animations/all_animations_max_motextr_xy/`:

| Clip | Used as | Speed measured from the clip's root travel |
| --- | --- | --- |
| m_walk_neutral | men, walk_a | 1.402 m/s |
| m_walk_neutral_02 | men, walk_b | 1.348 m/s |
| m_walk_neutral_01 | men, walk_c | 1.012 m/s |
| m_walk_slow_01 | men, walk_d | 0.821 m/s |
| f_walk_neutral | women, walk_a | 1.295 m/s |
| f_walk_neutral_02 | women, walk_b | 1.322 m/s |
| f_walk_neutral_03 | women, walk_c | 0.935 m/s |
| f_walk_slow_01 | women, walk_d | 0.887 m/s |

Standing clips, from `Assets/Animations/all_animations_max_motextr_static/`:

| Clip | Used as |
| --- | --- |
| m_idle_neutral_01, f_idle_neutral_01 | standing |
| m_idle_look_around_01, f_idle_look_around_01 | standing, looking around |
| m_cell_phone_textmessage, f_cell_phone_textmessage | standing, typing on a phone |
| m_sit_chair_breathe_01, f_sit_chair_breathe_01 | the starting point of every seated pose (see below) |

## What was changed

- The meshes were converted from centimetres to metres, welded, and stored in a compact binary form with 8-bit skin weights.
- The facial bones (everything below the head bone) were merged into the head bone, which leaves 52 of the 80 skinning bones. Faces therefore do not move.
- Two lower levels of detail were made from each mesh by automatic simplification (meshoptimizer); the library ships only the full mesh. The lowest level drops the hair cards.
- The body, head and hair textures were scaled down (body to 1024 px, head and hair to 512 px) and packed into one 2048 x 1024 JPEG per avatar; the hair's alpha channel is stored as a grey image in the same file.
- The body and head normal maps were scaled down (body to 512 px, head to 256 px), renormalised and packed into a second 1024 x 512 JPEG per avatar (`<Avatar>_n.jpg`) in the same layout as the colour atlas. Only the normal's x and y are kept, in the red and green channels; the game rebuilds z.
- The blue channel of that file is a roughness value made for this game: it is worked out from Rocketbox's specular map (brighter there means smoother here) and from what the surface is. Skin is kept between 0.42 and 0.60, cloth between 0.30 and 0.97, painted hair between 0.25 and 0.66, hair cards are 0.5 and the phone 0.3. The specular maps themselves are not shipped.
- Vertices of the head were marked as skin or not skin (hair, brows, eyes, lips, beard, cap, scarf) by comparing the head texture's colour with the colour of the front of the face, so that the game can light skin a little more softly than the rest.
- Each clip was retargeted to each avatar's own skeleton and baked to per-frame bone matrices at 10 to 30 frames a second. The walking clips' forward travel was removed and measured (the table above); the game moves a walker at exactly that speed times the playback rate and the person's scale.
- The texting clips were cut to a ten-second window in which the phone hand is raised (from 7 s in the men's clip, from 3 s in the women's), and the end of the window is blended back to its start so that it loops.
- A small phone (a box with a drawn screen, not from Rocketbox) was added to the raised hand; it is shown only during the texting clip.
- Clothing vertices were marked by comparing the body texture's colour with the skin colour of the fingers, so that the game can tint clothes slightly per person without touching skin, hair or faces.
- In the game each person is scaled to between about 1.45 m and 1.77 m tall.
- Eleven seated poses were made for the traffic (scooter rider, motorbike rider, auto driver, car, SUV, tempo and bus drivers, a seated passenger, an auto passenger and two pillion passengers). None of them is a Rocketbox clip as shipped: each starts from five seconds of the sitting clip above, for its breathing and small head movement, and is then re-posed frame by frame in `pipeline/people/seated.mjs`. The hips are squared to the vehicle, the back is leant to the angle the seat needs, and the legs and arms are placed by two-bone inverse kinematics so that the feet rest on the floorboard, pegs or pedals and the hands on the grips, the steering wheel or the thighs of the vehicle models in `src/vehicles.js`. The fingers are curled around the grip. The poses are fitted for a seated person 1.68 m (men) or 1.57 m (women) tall, and the game draws seated people at that size.
- An open-face helmet (a shell with a rim, a peak and a chin strap, not from Rocketbox) was added to every avatar's head. It is shown only on riders that wear one, in one of seven colours; hair, caps and scarves that would poke through it are pulled inside the shell in the game.

## Licence notice (from `LICENSE.md` in the source repository)

```
MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
