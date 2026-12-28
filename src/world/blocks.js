// One big mesh (all the buildings, all the roads) cut into blocks, so that
// those out of view aren't drawn. The points stay as they are, shared by all
// the blocks: each has a list of its own triangles.
import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3 } from 'three';

/**
 * @param {Mesh} mesh  not moved or turned; its geometry and material are kept
 * @param {number} size  of a block (m)
 * @returns {Group} with the mesh's userData; each triangle in the block its middle is in
 */
export function inBlocks(mesh, size = 250) {
  const g = mesh.geometry;
  const p = g.attributes.position;
  const ix = g.index?.array;
  const n = ix ? ix.length : p.count;
  const at = (k) => (ix ? ix[k] : k);
  const lists = new Map();
  for (let k = 0; k < n; k += 3) {
    const [a, b, c] = [at(k), at(k + 1), at(k + 2)];
    const key = `${Math.floor((p.getX(a) + p.getX(b) + p.getX(c)) / 3 / size)},${Math.floor((p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3 / size)}`;
    let list = lists.get(key);
    if (!list) lists.set(key, list = []);
    list.push(a, b, c);
  }
  const group = new Group();
  Object.assign(group.userData, mesh.userData);
  const v = new Vector3();
  for (const list of lists.values()) {
    const block = new BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) block.setAttribute(name, a);
    block.setIndex(new BufferAttribute(p.count > 65535 ? new Uint32Array(list) : new Uint16Array(list), 1));
    const box = block.boundingBox = new Box3();
    for (const i of list) box.expandByPoint(v.fromBufferAttribute(p, i));
    block.boundingSphere = box.getBoundingSphere(new Sphere());
    const m = new Mesh(block, mesh.material);
    m.castShadow = mesh.castShadow;
    m.receiveShadow = mesh.receiveShadow;
    m.renderOrder = mesh.renderOrder;
    if (mesh.userData.kind) m.userData.kind = mesh.userData.kind;
    group.add(m);
  }
  return group;
}
