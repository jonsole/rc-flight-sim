// The drawing order (renderOrder) of see-through things lying flat on the
// ground. They're drawn before every other see-through thing (the sky is -2,
// clouds -1.5 to -0.5, smoke 0...), as they're behind them all: drawn after,
// a road would cover the smoke and clouds in front of it. Among themselves,
// from the bottom up.
export const LAYER = {
  road: -20,
  water: -19, // over its bed and the roads' edges
  snowMarks: -18,
  paint: -17, // a challenge's lines and rings on the grass
  shadow: -16, // the planes' and balloons' (over the paint too)
};
