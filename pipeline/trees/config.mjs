// Which Poly Haven assets the tree and grass pipeline uses, and how each tree is cut down for the game.
export const ASSETS = ['island_tree_02', 'island_tree_01', 'jacaranda_tree', 'tree_small_02', 'grass_medium_01'];

// height: metres at size 1 in the game (the scans are small trees; they are scaled up to street-tree size)
// sink: how far (in scan units) the scan is pushed into the ground to hide its patch of scanned soil
// prune: leaves and twigs hanging below this height (metres, at size 1) are removed, as street trees are lopped
// k: leaf clusters at each level of detail; trunk/branch: triangle budgets at each level
export const SPECIES = [
  { id: 'jacaranda', asset: 'jacaranda_tree', label: 'Jacaranda (broad dome, stands in for rain tree and gulmohar)', height: 14.5, sink: 0.14, prune: 3.4, k: [5200, 1250, 260], trunk: [11000, 1500, 260], branch: [11000, 900, 0] },
  { id: 'island1', asset: 'island_tree_01', label: 'Island Tree 01 (thick twisted trunk, round crown: old ficus / peepal)', height: 11.5, sink: 0.07, prune: 3.1, k: [4600, 1150, 240], trunk: [8000, 1400, 240], branch: [5000, 500, 0] },
  { id: 'island2', asset: 'island_tree_02', label: 'Island Tree 02 (low and spreading: copper pod / young rain tree)', height: 8.6, sink: 0.05, prune: 2.7, k: [4200, 1050, 230], trunk: [7000, 1300, 220], branch: [4500, 450, 0] },
  { id: 'small2', asset: 'tree_small_02', label: 'Tree Small 02 (slender upright street tree: mahogany / pongamia)', height: 9.8, sink: 0.02, prune: 2.7, k: [4200, 1050, 230], trunk: [6000, 1100, 200], branch: [3500, 400, 0] },
];
export const ATLAS = { size: 2048, cols: 6, rows: 6, gutter: 5, ss: 3 };
export const IMPOSTOR = { tile: 256, cols: 4, rows: 4, ss: 3 };
