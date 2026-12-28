// Additional north-facing strips. Origin is the pilot, distances in metres.
// Both are part of the same terrain for everyone, even in multiplayer.
export const skiStrips = {
  forest: { name: 'Forest clearing', x: 80, z: -24, level: -34, length: 32, halfWidth: 8,
    hint: 'Short strip in the spruce woods. Climb straight out or turn through the gaps on either side.' },
  meadow: { name: 'Chalet meadow', x: -192, z: 80, level: 26, length: 56, halfWidth: 12,
    hint: 'Longer, open approach beside the chalet. Watch the roof on your right.' },
};
export const strips = Object.values(skiStrips);
export const launchNames = { gondola: 'Silver Jet gondola', forest: skiStrips.forest.name, meadow: skiStrips.meadow.name };

export function onStrip(x, z, margin = 0) {
  for (const s of strips) {
    if (Math.abs(x - s.x) <= s.halfWidth + margin && z <= s.z + 4 + margin && z >= s.z - s.length - margin) return true;
  }
  return false;
}

// Leave a staggered opening on each side for low passes around the trees.
// Keep the central climb-out clear beyond the graded ground.
export function clearForFlight(x, z) {
  const { forest, meadow } = skiStrips;
  const side = x - forest.x, along = forest.z - z;
  if (Math.abs(side) < 16 && along > -10 && along < 90) return true;
  // Each opening leads all the way around an island of existing spruce.
  if (Math.abs(side) < 58 && along > 0 && along < 86) {
    const radius = side < 0 ? Math.hypot(side + 24, along - 36) : Math.hypot(side - 24, along - 50);
    if (radius > 7 && radius < 33) return true;
  }
  return Math.abs(x - meadow.x) < 15 && z <= meadow.z + 8 && z > meadow.z - 105;
}
