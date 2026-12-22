import { Group, Mesh, MeshStandardMaterial, Vector3, Float32BufferAttribute, DoubleSide } from 'three';
import { loft } from './geom.js';
import { sidePaint, planPaint } from './albatrosPaint.js';

// Arrows 50 mm L-39. Outlines estimated from Arrows' side and overhead
// product photos (see README). Scale to 808 x 659 mm and register the
// leading edge at the flight model's CG datum.
export function albatrosModel(g) {
  const plane = new Group();
  const unit = g.length / 1070;
  const spanUnit = g.span / 564;
  const nose = g.le + 320 / 680 * g.length;
  const point = (x, h, z = 0) => new Vector3(nose + (x - 1100) * unit, (250 - h) * unit, z * unit);
  const paint = (color, map = null, props = {}) => new MeshStandardMaterial({ color, map, roughness: .48, ...props });
  const body = paint('white', sidePaint());
  const wingPaint = paint('white', planPaint());
  const silver = paint('#d6dae4'), blue = paint('#154c99'), black = paint('#21232b');
  const glass = paint('#555967', null, { roughness: .29 });
  const inlet = paint('#171b22', null, { side: DoubleSide });
  const reverse = paint('white', sidePaint(true));
  function group(parent, name, a, b) {
    const node = new Group();
    node.name = name;
    if (a) {
      node.position.copy(a);
      node.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), b.clone().sub(a).normalize());
    }
    parent.add(node);
    return node;
  }
  function surface(parent, mat, rings, caps = true, uv) {
    const geo = loft(rings, { caps });
    const pos = geo.attributes.position;
    // Reorder triangles by side to keep small labels legible on both
    // cheeks without placing transparent decals over the curved surface.
    if (mat === body) {
      const halves = [[], []];
      const idx = geo.index.array;
      for (let i = 0; i < idx.length; i += 3) {
        const [a,b,c] = idx.subarray(i, i+3);
        const left = pos.getZ(a) + pos.getZ(b) + pos.getZ(c) < 0;
        halves[Number(left)].push(a,b,c);
      }
      geo.setIndex(halves.flat());
      geo.addGroup(0, halves[0].length, 0);
      geo.addGroup(halves[0].length, halves[1].length, 1);
    }
    if (mat === body || mat === wingPaint) {
      const coords = [];
      for (let i = 0; i < pos.count; i++) {
        const x = 1100 + (pos.getX(i) - nose) / unit;
        const y = 250 - pos.getY(i) / unit;
        const z = pos.getZ(i) / spanUnit;
        const [u, v] = uv ? uv(x, y, z, i) : [x / 1120, y / 360];
        coords.push(u, 1 - v);
      }
      geo.setAttribute('uv', new Float32BufferAttribute(coords, 2));
    }
    geo.translate(-parent.position.x, -parent.position.y, -parent.position.z);
    geo.applyQuaternion(parent.quaternion.clone().invert());
    parent.add(new Mesh(geo, mat === body ? [body, reverse] : mat));
  }
  const circle = Array.from({ length: 40 }, (_, i) => i * Math.PI / 20);
  // Station = longitudinal position, upper and lower contours, half-width,
  // lateral offset and optional lip rake.
  function tube(parent, mat, stations, caps = true, uv) {
    surface(parent, mat, stations.map(([x, top, bottom, w, z = 0, rake = 0]) =>
      circle.map(a => point(x + rake * Math.cos(a), top + (bottom - top) * (1 - Math.cos(a)) / 2,
        z + w * Math.sin(a)))), caps, uv);
  }
  const tail = group(plane, 'tail');
  tube(plane, body, [
    [1100,264,266,1], [1095,260,270,6], [1080,254,272,11], [1054,246,274,18],
    [1000,234,278,27], [956,226,281,32], [907,218,284,36], [854,211,287,39],
    [770,205,291,44], [677,199,295,48], [609,190,298,44], [558,185,302,45],
    [484,185,308,61], [412,190,310,65], [336,194,307,63], [255,199,304,58],
    [180,203,300,52], [106,211,292,43], [62,217,284,35],
  ], true, (x,y,z,i) => {
    const belly = Math.max(0, -Math.cos(circle[i % 40]) - .64);
    return [x/1120, Math.min(348,y + 265*belly)/360];
  });
  // Recessed exhaust with an annular rim.
  tube(plane, black, [[64,216,285,36],[58,216,285,36],[56,220,281,31]], false);
  tube(plane, inlet, [[56,220,281,31],[62.5,222,279,29]], false);
  tube(plane, inlet, [[61,221,280,30],[62,221,280,30]]);
  const canopy = group(plane, 'canopy');
  tube(canopy, glass, [[907,215,219,5],[894,207,225,17],[867,193,233,28],
    [835,180,239,33],[799,169,240,36],[754,162,240,38],[700,159,239,40],
    [644,161,235,40],[609,164,228,37],[601,165,224,34]]);
  for (const [x, h, w] of [[835,179,34],[721,158,41],[610,163,39]]) {
    tube(canopy, paint('#626776'), [[x+2,h,236,w,0,-4],[x-2,h,236,w,0,-4]]);
  }
  tube(plane, silver, [[603,164,227,36],[565,168,229,34],[500,174,225,26],[404,187,215,9]]);
  // Swept fixed fin with a curved fillet and rounded cap.
  surface(tail, body, [[220,75,385,11],[193,96,371,10],[181,99,303,9],[167,93,276,8],
    [130,77,228,7],[80,55,166,6],[48,40,126,5],[32,32,103,4],[26,30,79,2]].map(([h,x,end,w]) =>
    [[0,0],[.18,.6],[.65,1],[.93,.6],[1,0],[.93,-.6],[.65,-1],[.18,-.6]]
      .map(([t,k]) => point(x+t*(end-x),h,k*w))));

  for (const side of [-1, 1]) {
    const tag = side > 0 ? 'R' : 'L';
    const wing = group(plane, 'wing_' + tag);
    // Flush-edged D-shaped intake shoulders and a dark inner duct.
    const intake = (mat, stations, caps) => tube(plane, mat,
      stations.map(([x,t,b,w,z,r]) => [x,t,b,w,side*z,r]), caps);
    intake(body, [[608,184,265,18,60,-5],[598,181,267,23,59,-5],[552,180,272,25,55],
      [493,183,280,26,49],[415,189,284,23,48],[315,198,285,14,47],[240,214,286,5,42]], false);
    intake(silver, [[607,184,265,18,60,-5],[610,186,263,17,60,-5],[611,190,258,14,60,-5]], false);
    intake(inlet, [[611,190,258,14,60,-5],[578,193,256,14,58]], false);
    intake(inlet, [[579,193,256,14,58],[577,193,256,14,58]], true);
    // Overhead station coordinates. A panel has independent upper and
    // lower texture islands so the markings do not bleed around the edges.
    const at = (z, d, h = 0, stab = false) => new Vector3(nose - (d-20)/680*g.length,
      (stab ? .013 : -.029 + z*spanUnit*Math.tan(g.dihedral)) + h*unit, side*z*spanUnit);
    function panel(parent, stations, stab = false) {
      const section = [[0,.02],[.04,.59],[.22,1],[.55,.86],[.9,.44],[1,.2],
        [1,-.2],[.9,-.44],[.55,-.86],[.22,-1],[.04,-.59],[0,-.02]];
      surface(parent, wingPaint, stations.map(([z,f,b,w]) =>
        section.map(([t,k]) => at(z,f+t*(b-f),k*w,stab))), true,
      (x,y,z,i) => [(312+z)/624,(20+(1100-x)*680/1070+(i%12<6 ? 0 : 720))/1440]);
    }
    panel(wing, [[27,340,488,11],[70,345,478,10],[147,352,461,8]]);
    panel(wing, [[147,352,425,8],[235,360,420,6],[265,362,418,5]]);
    const ail = group(wing,'aileron_'+tag,at(147,426),at(265,419));
    panel(ail, [[147,426,461,3],[235,421,443,2],[265,419,440,2]]);
    const elevator = group(tail,'elevator',at(5,665,0,true),at(132,665,0,true));
    panel(tail, [[4,605,664,6],[40,615,664,5],[126,636,664,3],[132,641,664,2]], true);
    panel(elevator, [[5,666,696,2],[130,666,682,1]], true);

    // The silver forebody on the right tank is shorter than on the left.
    const z = side*(g.span/2/unit-16);
    const tank = (mat, rings) => tube(wing, mat, rings.map(([x,r]) => [x,257-r,257+r,r,z]));
    const cut = side > 0 ? 570 : 462;
    tank(silver, [[655,1],[648,6],[625,11],[593,15],[cut,16]]);
    tank(black, [[cut,16],[445,15],[419,12]]);
    tank(blue, [[419,12],[398,7],[385,1]]);
  }
  return plane;
}
