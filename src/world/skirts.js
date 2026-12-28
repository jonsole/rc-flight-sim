// Skirts: strips of ground hanging down behind the joins between the terrain
// and the finer meshes of the lake's and the river's banks. Each is trimmed to
// a line by its shader, and on steep ground the two aren't quite as high as
// each other there: without a skirt there'd be slits with the sky showing
// through (seen from afar, a sparkling line along the shore).

/**
 * Add skirts to a mesh being built, along the line where `value(x, z)` is `at`.
 * @param {number[]} pos  its vertices, and `index` its triangles
 * @param {(x: number, y: number, z: number) => void} add  adds a vertex to it
 * @param {(y: number, x: number, z: number) => [number, number]} span
 *   a skirt's top and bottom, where the mesh is at height y
 * @param {(x: number, z: number) => number} [pieces]  how finely to follow the ground there
 * @returns {number[]} the new vertices (light them as level ground)
 */
export function hangSkirts(pos, index, add, value, at, span, pieces = () => 1) {
  const made = [];
  const to = index.length;
  const values = new Map();
  const of = (v) => {
    if (!values.has(v)) values.set(v, value(pos[3 * v], pos[3 * v + 2]));
    return values.get(v);
  };
  for (let t = 0; t < to; t += 3) {
    const cut = [];
    for (let k = 0; k < 3; k++) {
      const [p, q] = [index[t + k], index[t + ((k + 1) % 3)]];
      const [a, b] = [of(p), of(q)];
      if (a < at === b < at) continue;
      const f = (at - a) / (b - a);
      cut.push([0, 1, 2].map((i) => pos[3 * p + i] + (pos[3 * q + i] - pos[3 * p + i]) * f));
    }
    if (cut.length < 2) continue;
    const n = pieces(cut[0][0], cut[0][2]);
    const upright = (k) => {
      const [x, y, z] = [0, 1, 2].map((i) => cut[0][i] + ((cut[1][i] - cut[0][i]) * k) / n);
      return [x, ...span(y, x, z), z];
    };
    for (let k = 0; k < n; k++) hang(pos, index, add, [upright(k), upright(k + 1)], made);
  }
  return made;
}

/** One strip between two uprights, [x, top, bottom, z]. */
export function hang(pos, index, add, uprights, made) {
  const [a, b, c, d] = uprights.flatMap(([x, top, bottom, z]) => [top, bottom].map((y) => {
    made.push(pos.length / 3);
    add(x, y, z);
    return made.at(-1);
  }));
  index.push(a, b, c, c, b, d, a, c, b, c, d, b); // (both sides)
}
