# Trees and grass: sources

Everything in this folder is made from photo-scanned models published by Poly Haven (https://polyhaven.com) under CC0 1.0 (public domain, no attribution required). The credits below are given anyway.

| Files here | Poly Haven asset | Authors | Licence |
| --- | --- | --- | --- |
| `jacaranda.bin`, `jacaranda_*.jpg/png` | Jacaranda Tree (`jacaranda_tree`) | Rico Cilliers; guidance by Rob Tuytel | CC0 |
| `island1.bin`, `island1_*.jpg/png` | Island Tree 01 (`island_tree_01`) | Rob Tuytel (scanning, processing), Rico Cilliers (cleanup, processing) | CC0 |
| `island2.bin`, `island2_*.jpg/png` | Island Tree 02 (`island_tree_02`) | Rob Tuytel (scanning, processing), Rico Cilliers (cleanup, processing) | CC0 |
| `small2.bin`, `small2_*.jpg/png` | Tree Small 02 (`tree_small_02`) | Rico Cilliers | CC0 |
| `grass.jpg`, `grass_a.png`, `grass.json` | Grass Medium 01 (`grass_medium_01`) | Rob Tuytel (photography), Rico Cilliers (modelling) | CC0 |
| `impostors.jpg`, `impostors_a.png`, `impostors_n.jpg` | pictures of the four trees above | as above | CC0 |

The files are not the original downloads. `pipeline/trees/fetch.mjs` downloads the 2k glTF packages, and `pipeline/trees/convert.mjs` and `pipeline/trees/grass.mjs` cut them down for the game: the scanned trunk and main branches are simplified, the leaves become cards that each carry a picture of one cluster of the scan's own leaves, far-away trees are pictures of the whole scan, and the grass clumps are side-view pictures of the scanned clumps.

To rebuild:

```
node pipeline/trees/fetch.mjs <downloadDir> 2k
node --max-old-space-size=8000 pipeline/trees/convert.mjs <downloadDir> public/trees
node pipeline/trees/grass.mjs <downloadDir> public/trees
```
