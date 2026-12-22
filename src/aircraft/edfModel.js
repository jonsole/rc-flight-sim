import { arrowsShapes } from './arrowsShapes.js';
import { arrowsSide, arrowsPlan } from './arrowsPaint.js';
import { albatrosModel } from './albatrosModel.js';
import { Group, Mesh, MeshStandardMaterial, Vector3, CylinderGeometry, Float32BufferAttribute, DoubleSide } from 'three';
import { loft } from './geom.js';
import { habuSide, habuPlan, futuraSide, futuraPlan } from './sportJetPaint.js';

// Estimated from Horizon Hobby EFL02350 and FMS Futura 64 mm product
// views. Profile stations run aft from the nose, heights down from the
// fin tip. Plan stations use the overhead photo scale. All geometry is
// converted to metres before the simulator attaches the moving parts.
const HABU = {
  length: 800, axis: 160, half: 256, planLength: 530,
  hull: [[0,177,178,1],[12,173,181,4],[38,165,184,10],[90,151,187,17],
    [165,131,190,23],[235,119,192,29],[305,115,193,32],[390,116,195,37],
    [472,117,196,39],[545,118,194,36],[650,122,191,32],[776,130,187,28]],
  canopy: [[186,126,130,2],[203,114,133,12],[229,101,133,17],[257,94,130,20],
    [282,93,127,21],[315,96,123,19],[346,102,120,15],[383,111,119,8],[406,115,118,1]],
  intake: [[289,140,188,11,36,-8],[309,132,189,14,36,-6],[360,127,194,15,36],
    [440,124,196,14,35],[510,124,192,9,32],[564,129,188,3,26]],
  nozzle: [776,800,158,28],
  // height, leading edge, hinge, trailing edge
  fin: [[135,481,708,758],[111,600,712,759],[101,621,714,760],
    [17,690,729,763],[5,705,731,763],[0,723,732,762]],
  // span, leading edge, hinge, trailing edge, half-thickness, tip rise
  wing: [[33,196,304,335,10],[157,237,305,334,7],[227,259,306,333,5],
    [237,268,306,333,4],[246,283,307,333,3],[256,326,330,332,1]],
  stab: [[10,424,490,511,5],[81,448,490,510,4],[112,460,490,510,3],[119,468,490,510,2],[123,503,507,509,1]],
};
const FUTURA = {
  length: 671, axis: 176, half: 239, planLength: 550,
  hull: [[0,191,192,1],[16,181,197,9],[46,166,205,19],[82,151,212,27],
    [132,135,217,34],[184,124,219,38],[234,111,219,40],[299,104,218,48],
    [435,112,215,51],[505,119,212,45],[568,126,207,38],[640,138,200,32]],
  canopy: [[40,170,171,1],[77,149,165,15],[105,129,160,26],[147,105,155,32],
    [181,92,149,34],[217,89,144,33],[243,94,131,27],[266,108,122,19],[273,112,119,9]],
  intake: [[234,158,218,17,52,17],[273,157,218,19,53,12],[341,155,214,17,55,8],
    [414,157,211,15,47],[495,153,208,10,36],[590,151,202,5,34],[613,150,201,3,28]],
  nozzle: [640,671,169,31],
  fin: [[146,466,577,611],[116,498,588,618],[105,518,592,620],
    [14,592,625,644],[4,602,629,645],[0,612,630,644]],
  wing: [[33,207,304,331,10],[122,249,322,341,7],[215,292,340,353,4],
    [228,299,342,354,3,1],[235,306,343,354,3,3],[239,318,345,353,2,6]],
  stab: [[12,442,497,516,6],[39,450,501,520,5],[110,486,514,533,4],
    [120,493,516,535,3],[125,505,517,535,2]],
};

export function edfModel(g) {
  if (g.id === 'arrows-l39-50') return albatrosModel(g);
  const futura = g.id === 'fms-futura-64';
  const arrows = arrowsShapes[g.id];
  const shape = arrows ? { length: 800, half: 300, planLength: 600, ...arrows } : futura ? FUTURA : HABU;
  const { length: l, span, y, colors } = g;
  const unit = l / shape.length;
  const vertical = unit * (futura ? .87 : 1);
  const plane = new Group();
  const paint = (color, map = null, roughness = .46) => new MeshStandardMaterial({ color, map, roughness });
  const sideMap = arrows ? arrowsSide.bind(null,g.id) : futura ? futuraSide : habuSide;
  const profile = [paint('white',sideMap(colors,false)),paint('white',sideMap(colors,true))];
  const plan = paint('white',arrows ? arrowsPlan(g.id,colors) : (futura ? futuraPlan : habuPlan)(colors));
  const dark = paint('#16171c'), metal = paint('#b5bbc2'), accent = paint(colors[1]);
  const glass = paint(futura ? '#d1d4dc' : '#1f2028',null,.21);
  const duct = paint(futura ? '#624016' : '#585862');
  duct.side = DoubleSide;
  const point = (d,h,z=0) => new Vector3(g.nose-d*unit,(shape.axis-h)*vertical,z*unit);
  function group(parent,name) {
    const node = new Group();
    node.name = name;
    parent.add(node);
    return node;
  }
  function hinge(parent,name,a,b) {
    const node = group(parent,name);
    node.position.copy(a);
    node.quaternion.setFromUnitVectors(new Vector3(1,0,0),b.clone().sub(a).normalize());
    return node;
  }
  function skin(parent, rings, material, caps = true) {
    const geometry = loft(rings,{ caps });
    const pos = geometry.attributes.position;
    if (material === profile || material === plan) {
      const coords = [];
      for (let i=0; i<pos.count; i++) {
        const d = (g.nose-pos.getX(i))/l;
        const h = shape.axis-pos.getY(i)/vertical;
        if (material === profile) coords.push(d,1-h/240);
        else coords.push(.5+pos.getZ(i)/span,1-(d+(i%12<6 ? 0 : 1))/2);
      }
      geometry.setAttribute('uv',new Float32BufferAttribute(coords,2));
    }
    if (material === profile) {
      // Each side has a separate version of the lettering.
      const sides = [[],[]];
      const idx = geometry.index.array;
      for (let i=0; i<idx.length; i+=3) {
        const [a,b,c] = idx.subarray(i,i+3);
        sides[Number(pos.getZ(a)+pos.getZ(b)+pos.getZ(c)>0)].push(a,b,c);
      }
      geometry.setIndex(sides.flat());
      geometry.addGroup(0,sides[0].length,0);
      geometry.addGroup(sides[0].length,sides[1].length,1);
    }
    geometry.translate(-parent.position.x,-parent.position.y,-parent.position.z);
    geometry.applyQuaternion(parent.quaternion.clone().invert());
    parent.add(new Mesh(geometry,material));
  }
  function tube(parent, material, stations, power = 1, caps = true) {
    const curve = n => Math.sign(n)*Math.abs(n)**power;
    skin(parent, stations.map(([d,t,b,w,z=0,rake=0, bevel=0]) => Array.from({length:40},(_,i) => {
      const a = i*Math.PI/20;
      const v = curve(Math.cos(a));
      return point(d-rake*v+bevel*curve(Math.sin(a)),t+(b-t)*(1-v)/2,z+w*curve(Math.sin(a)));
    })),material,caps);
  }
  const canopy = group(plane,'canopy');
  const tail = group(plane,'tail');
  tube(plane,profile,shape.hull,.86);
  tube(canopy,glass,shape.canopy);
  if (arrows) {
    for (const i of shape.frames) {
      const [d,t,b,w] = shape.canopy[i];
      tube(canopy,paint(shape.frameColor),[[d-3,t-1,b,w+1],[d+3,t-1,b,w+1]]);
    }
  } else if (futura) {
    tube(canopy,metal,[[215,88,144,34,0,-10],[218,88,144,34,0,-10]]);
    tube(plane,accent,[[250,95,122,22],[294,101,124,18]]);
    tube(plane,accent,[[299,102,124,17],[336,104,124,15]]);
    tube(plane,accent,[[341,105,124,14],[370,107,124,12]]);
    tube(plane,accent,[[375,108,124,11],[398,110,124,9]]);
    tube(plane,accent,[[403,111,124,8],[423,113,124,4]]);
    tube(canopy,dark,[[241,86,97,2],[245,86,97,2]]);
  } else {
    tube(canopy,paint(colors[0]),[[313,95,124,20,0,-6],[318,95,124,20,0,-6]]);
  }
  const [start,end,centre,radius] = shape.nozzle;
  const nozzle = (d,r) => [d,centre-r,centre+r,r];
  tube(plane,paint('#50525c'),[nozzle(start-1,radius+.6),nozzle(end,radius-1),nozzle(end,radius-4)],1,false);
  tube(plane,duct,[nozzle(end,radius-4),nozzle(start+.1,radius-5)],1,false);
  tube(plane,dark,[nozzle(start+.2,radius-5),nozzle(start+.4,radius-5)]);
  const finAxis = ([h,,pivot]) => point(pivot,h);
  const rudder = g.rudder === false ? null : hinge(tail,'rudder',finAxis(shape.fin[0]),finAxis(shape.fin.at(-1)));
  for (const moving of rudder ? [false,true] : [false]) {
    skin(moving ? rudder : tail,shape.fin.map(([h,front,pivot,back]) => {
      const a = moving ? pivot+.6 : front;
      const b = rudder ? (moving ? back : pivot-.6) : pivot;
      const w = (moving ? 2.7 : 5)*(1+h/160);
      return [[0,0],[.09,.67],[.35,1],[1,.37],[1,-.37],[.35,-1],[.09,-.67]]
        .map(([t,k]) => point(a+t*(b-a),h,k*w));
    }),profile);
  }
  for (const side of [-1,1]) {
    const tag = side>0 ? 'R' : 'L';
    const wing = group(plane,'wing_'+tag);
    if (shape.tanks) {
      const z = side*(span/(2*unit)-19);
      const tank = (d,r) => [d,154-r,154+r,r,z];
      tube(wing,paint('#e21e16'),[tank(260,1),tank(274,12),tank(283,15)]);
      tube(wing,paint(colors[0]),[tank(283,15),tank(310,19),tank(477,19),tank(524,15),tank(580,2)]);
    }
    const stations = shape.intake.map(([d,t,b,w,z,r]) => [d,t,b,w,side*z,r]);
    const [d,t,b,w,z,r] = stations[0];
    // Cut back the outer intake edge so the lip reveals the duct.
    stations[0][6] = side*(futura ? 17 : 10);
    const lip = [d-1,t+3,b-3,w-2,z,r,stations[0][6]];
    const throat = [d+38,t+5,b-5,w-4,z,0];
    const power = futura ? .27 : .68;
    tube(plane,profile,stations,power,false);
    tube(plane,futura ? accent : paint(colors[0]),[stations[0],lip],power,false);
    tube(plane,duct,[lip,throat],power,false);
    tube(plane,dark,[throat,[d+39,...throat.slice(1)]],power);

    // Independent upper/lower paint islands meet at the leading edge.
    for (const stab of [false,true]) {
      const rows = stab ? shape.stab : shape.wing;
      const parent = stab ? tail : wing;
      const pos = ([s,,,,,rise=0],depth,h) => {
        const z = s*span/(2*shape.half);
        const height = arrows
          ? (stab ? g.tailY + z*(g.tailSlope ?? 0) : y + z*Math.tan(g.dihedral))
          : stab ? (futura ? .042 : .019)*l : (futura ? -.047 : -.014)*l + z*.018;
        return new Vector3(g.nose-l*depth/shape.planLength,height+(h+rise)*unit,side*z);
      };
      const axis = row => pos(row,row[2],0);
      const first = stab ? 0 : 1;
      const control = hinge(parent,stab ? 'elevator' : 'aileron_'+tag,axis(rows[first]),axis(rows.at(-2)));
      function panel(node,stations,rear) {
        skin(node,stations.map(row => {
          const [,front,pivot,back,thickness] = row;
          const a = rear ? pivot+.28 : front;
          const b = rear ? back : pivot-.28;
          const w = rear ? thickness*.39 : thickness;
          return [[0,.03],[.04,.65],[.24,1],[.58,.81],[.85,.54],[1,.32],
            [1,-.32],[.85,-.54],[.58,-.81],[.24,-1],[.04,-.65],[0,-.03]]
            .map(([t,k]) => pos(row,a+t*(b-a),w*k));
        }),plan);
      }
      panel(parent,rows,false);
      if (first) panel(parent,rows.slice(0,first+1),true);
      if (arrows && !stab) {
        panel(control,rows.slice(first,-1),true);
        panel(parent,rows.slice(-2),true);
      } else panel(control,rows.slice(first),true);
    }
  }
  const hubBolt = new CylinderGeometry(.003*l,.003*l,.0156*l,8);
  for (const { pos: [x, bottom, z] } of g.wheels) {
    const tag = z > 0 ? 'R' : 'L';
    const gear = z ? group(plane, 'gear_' + tag) : plane;
    const r = (futura ? (z ? .026 : .021) : (z ? .035 : .028)) * l;
    const axle = new Vector3(x, bottom + r, z);
    const wheel = hinge(gear, z ? 'wheel_' + tag : 'tailwheel', axle, axle.clone().add(z ? new Vector3(0,0,1) : new Vector3(0,1,0)));
    const mountY = z ? (futura ? -.045 : -.012) * l : y;
    const leg = new Mesh(new CylinderGeometry(.003 * l, .004 * l, -axle.y + mountY, 8), metal);
    leg.position.set(x, (axle.y + mountY) / 2, z);
    gear.add(leg);
    if (futura) {
      const sleeve = new Mesh(new CylinderGeometry(.005*l,.005*l,.041*l,10),metal);
      sleeve.position.set(x,axle.y+.043*l,z);
      gear.add(sleeve);
    }
    // The main wheel local X is the axle. The nose assembly turns
    // about local X for steering and carries a transverse axle.
    for (let i=0; i<5; i++) {
      const bolt = new Mesh(hubBolt,dark);
      const angle = i*2*Math.PI/5;
      const u = .375*r*Math.cos(angle), v = .375*r*Math.sin(angle);
      if (z) {
        bolt.rotation.z = Math.PI/2;
        bolt.position.set(0,u,v);
      } else {
        bolt.rotation.x = Math.PI/2;
        bolt.position.set(u,v,0);
      }
      wheel.add(bolt);
    }
    for (const [radius, width, color] of [[r, .014, dark], [.53 * r, .015, metal], [.2 * r, .016, dark]]) {
      const disc = new Mesh(new CylinderGeometry(radius, radius, width * l, 20), color);
      if (z) disc.rotation.z = Math.PI / 2;
      else disc.rotation.x = Math.PI / 2;
      wheel.add(disc);
    }
  }
  return plane;
}
