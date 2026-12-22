// Which Rocketbox avatars and motion-capture clips the game uses.
export const AVATARS = [
  { name: 'Male_Adult_15', headwear: true, sex: 'm', dir: 'Adults', look: 'white kurta and pyjama, cap, beard, sandals' },
  { name: 'Male_Adult_17', sex: 'm', dir: 'Adults', look: 'blue and white track jacket, jeans' },
  { name: 'Business_Male_06', sex: 'm', dir: 'Professions', look: 'white shirt, black trousers' },
  { name: 'Male_Adult_08', sex: 'm', dir: 'Adults', look: 'light blue shirt, dark jeans' },
  { name: 'Male_Adult_14', sex: 'm', dir: 'Adults', look: 'grey shirt tucked into khaki trousers' },
  { name: 'Male_Adult_04', sex: 'm', dir: 'Adults', look: 'black jacket, curly hair', suit: true }, // suit: also gets the riding gear of pipeline/people/suit.mjs (the player's motorcycle rider)
  { name: 'Business_Male_05', sex: 'm', dir: 'Professions', look: 'dark suit, purple shirt' },
  { name: 'Female_Adult_06', headwear: true, sex: 'f', dir: 'Adults', look: 'olive tunic and trousers, white head scarf' },
  { name: 'Business_Female_01', sex: 'f', dir: 'Professions', look: 'navy trouser suit, white shirt' },
  { name: 'Female_Adult_05', sex: 'f', dir: 'Adults', look: 'pink jacket, jeans' },
  { name: 'Female_Adult_08', sex: 'f', dir: 'Adults', look: 'grey T-shirt, jeans, long dark hair' },
  { name: 'Female_Adult_09', sex: 'f', dir: 'Adults', look: 'long brown cardigan, black trousers' },
  { name: 'Female_Adult_03', sex: 'f', dir: 'Adults', look: 'purple top, black trousers, short black hair' },
  { name: 'Business_Female_04', sex: 'f', dir: 'Professions', look: 'pinstripe trouser suit' },
];

// fps is the rate the clip is stored at (the shader blends between stored frames).
// t0/len cut a window out of a long clip; its end is eased into its start so it loops.
export const CLIPS = {
  m: [
    { id: 'walk_a', kind: 'walk', file: 'm_walk_neutral', fps: 30 },
    { id: 'walk_b', kind: 'walk', file: 'm_walk_neutral_02', fps: 30 },
    { id: 'walk_c', kind: 'walk', file: 'm_walk_neutral_01', fps: 30 },
    { id: 'walk_d', kind: 'walk', file: 'm_walk_slow_01', fps: 30 },
    { id: 'idle', kind: 'idle', file: 'm_idle_neutral_01', fps: 10 },
    { id: 'look', kind: 'idle', file: 'm_idle_look_around_01', fps: 15 },
    { id: 'phone', kind: 'idle', file: 'm_cell_phone_textmessage', fps: 10, t0: 7, len: 10, fade: 0.8 },
  ],
  f: [
    { id: 'walk_a', kind: 'walk', file: 'f_walk_neutral', fps: 30 },
    { id: 'walk_b', kind: 'walk', file: 'f_walk_neutral_02', fps: 30 },
    { id: 'walk_c', kind: 'walk', file: 'f_walk_neutral_03', fps: 30 },
    { id: 'walk_d', kind: 'walk', file: 'f_walk_slow_01', fps: 30 },
    { id: 'idle', kind: 'idle', file: 'f_idle_neutral_01', fps: 10 },
    { id: 'look', kind: 'idle', file: 'f_idle_look_around_01', fps: 15 },
    { id: 'phone', kind: 'idle', file: 'f_cell_phone_textmessage', fps: 10, t0: 3, len: 10, fade: 0.8 },
  ],
};
