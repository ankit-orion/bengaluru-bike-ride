// For the test pages (trees_test.html and the like): one tile of the city, in the shape the builders take a whole city in.
// The game itself never uses this: it streams tiles through src/tiles.js.
import { decodeTile, keyCells, gunzip } from './tilecodec.js';

// x, z: a spot in the tile wanted (the default is the tile the ride starts in, round MG Road)
export async function loadTestCity(x = 0, z = 0) {
  const index = await (await fetch('/data/index.json')).json(), m = index.meta, TS = m.cell * m.tile, tx = Math.floor((x - m.x0) / TS), tz = Math.floor((z - m.z0) / TS);
  const res = await fetch('/data/tiles/' + tx + '_' + tz + '.tile'); if (!res.ok) throw new Error('no tile at ' + tx + ',' + tz);
  const t = keyCells(decodeTile(await gunzip(await res.arrayBuffer())), tx * m.tile, tz * m.tile);
  // tile: 0 tells the builders this is a city given whole, not one that comes in tiles
  return { meta: Object.assign({}, m, { tile: 0 }), cells: t.cells, roads: t.roads, buildings: t.buildings, trees: t.trees, walls: t.walls, places: t.places.filter((p) => p[2]) /* the shop fronts; a tile also lists schools, parks and the like */, landmarks: t.landmarks, things: t.things, metro: index.metro || { lines: [], stations: [] }, named: index.named || [], suburbs: index.suburbs || [] };
}
