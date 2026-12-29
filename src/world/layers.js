// The drawing order (renderOrder) of see-through things lying flat on the
// ground. They're drawn before every other see-through thing (clouds are -1.5
// to -0.5, smoke 0...), as they're behind them all: drawn after, a road would
// cover the smoke and clouds in front of it. Only the night sky and its stars
// come first: water with no bed drawn under it doesn't hide what comes later.
// Among themselves, from the bottom up.
export const LAYER = {
  nightSky: -24,
  stars: -23,
  road: -20,
  water: -19, // over its bed and the roads' edges
  ice: -18.4, // on the water
  snowMarks: -18,
  wake: -18, // (on the water)
  paint: -17, // a challenge's lines and rings on the grass
  shadow: -16, // the planes' and balloons' (over the paint too)
};

// ... and of the solid things: nearest first, as far as possible, so the
// graphics card needn't work out the colour of what's hidden behind them (it
// checks the depth first, and skips it). Leafy trees, nearest first; then all
// else (0); then the ground, its nearest tiles first; the sky last of all,
// only where it shows.
export const SOLID = {
  hills: -3, // (only their depth: world.js hillDepth)
  trees: -2, // (to -1, by distance)
  ground: 20, // (to 21, by distance)
  sky: 30,
};

/** Where in its band (0 to 1) something `d` metres off goes. */
export const byDistance = (d) => d / (d + 200);
