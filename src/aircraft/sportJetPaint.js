import { CanvasTexture, SRGBColorSpace } from 'three';

// Normalised to the profile and overhead photo coordinates in edfModel.
// Draw the artwork once at model creation, never during flight.
const ink = '#1b1c23', white = '#fafafd';

export function artwork(w, h, draw, scale = 2) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  const c = canvas.getContext('2d');
  c.scale(scale, scale);
  function path(color, d) {
    c.fillStyle = color;
    c.fill(new Path2D(d));
  }
  function rect(color, ...args) {
    c.fillStyle = color;
    c.fillRect(...args);
  }
  function label(text, x, y, width, size, color, mirror = false, angle = 0) {
    c.save();
    c.translate(x,y);
    c.rotate(angle);
    c.font = '900 ' + size + 'px sans-serif';
    c.scale((mirror ? -1 : 1) * width / c.measureText(text).width, 1);
    c.textAlign = 'center';
    c.fillStyle = color;
    c.fillText(text,0,size*.35);
    c.restore();
  }
  draw({ c, path, rect, label });
  const result = new CanvasTexture(canvas);
  result.colorSpace = SRGBColorSpace;
  result.anisotropy = 4;
  return result;
}

// Small stylised snake marking, used on the Habu fuselage and right wing.
function badge({ c, path, label }, x, y, scale, mirror, orange) {
  c.save();
  c.translate(x,y);
  c.scale(mirror ? -scale : scale,scale);
  path(white,'M-26 -9Q0 -27 26 -9L23 3L13 11H-13L-23 3Z');
  path(ink,'M-24 -8Q0 -24 24 -8L21 2L9 9H-9L-21 2Z');
  path(orange,'M-16 -10L-5 -3L-12 -4ZM16 -10L5 -3L12 -4ZM-10 2L10 2L0 20Z');
  c.transform(1,0,-.22,1,0,0);
  label('HABU',-2,10,51,15,white);
  label('HABU',-2,10,48,13,ink);
  label('SS',29,10,12,8,ink);
  c.restore();
}

export function habuSide([base,orange,grey], mirror) {
  return artwork(800,240, a => {
    const { path, rect, label } = a;
    rect(base,0,0,800,240);
    path(orange,'M30 178Q219 152 310 186L309 144Z');
    path(grey,'M29 176Q210 157 310 167L310 146L219 135Z');
    path(grey,'M273 132Q427 105 657 106L796 121L796 158Q515 125 291 144Z');
    path(orange,'M428 138L784 151V178Q688 156 428 138Z');
    path(ink,'M401 136L786 150V165Q620 148 401 136Z');
    path(grey,'M610 114L719 -5H800V45Q750 93 658 107Z');
    path(orange,'M614 103Q687 60 725 -2L668 -5Z');
    path(ink,'M645 97L746 10L742 24L673 76L700 62Z');
    path(orange,'M658 91L716 40L710 50L736 28L692 71L704 55Z');
    path('#c1c8d0','M659 85L721 32L690 61L737 30Z');
    path(ink,'M30 153L41 197H0V149Z');
    label('E-flite',744,85,22,8,ink,mirror,-.13);
    badge(a,572,140,.96,mirror,orange);
  });
}

export function futuraSide([grey,yellow,base],mirror) {
  return artwork(671,240, ({path, rect, label}) => {
    rect(base,0,0,780,240);
    path(grey,'M0 0H780V163L239 163Q150 159 0 190Z');
    path(ink,'M0 190Q105 153 216 162L245 172L0 201Z');
    path(yellow,'M0 186Q133 168 215 172L260 223H0Z');
    for (const [x,w] of [[243,106],[359,66],[434,43],[486,33],[527,23],[556,16],[581,67]]) {
      path(yellow,`M${x} 164h${w}l7 ${24-x*.025}h${-w}Z`);
    }
    path(yellow,'M243 84L420 116L252 105Z');
    for (const y of [9,21,83,94,105]) rect('#e6e7eb',563,y,93,5);
    path(yellow,'M577 43L628 46L621 81L580 78Q572 62 577 43Z');
    path('#3d414c','M583 62L623 45L604 81L611 64ZM592 60L614 62L609 70L619 49Z');
    label('FUTURA',608,36,41,9,yellow,mirror);
    label('FUTURA',402,137,168,27,white,mirror);
    label('TOMAHAWK',141,194,136,14,'#27313e',mirror);
    path('#27273166','M80 141L88 222L86 222L78 141Z');
  });
}

export function habuPlan([base, orange, grey]) {
  return artwork(512,1060, a => {
    const {c,rect,path,label} = a;
    rect(base,0,0,512,1060);
    for (const sign of [-1,1]) {
      c.save();
      c.translate(256,0);
      c.scale(sign,1);
      for (const tail of [false,true]) {
        c.save();
        if (tail) c.transform(.52,0,0,.65,11,293);
        path(grey,'M37 192L269 238V342H102Q145 302 37 192Z');
        path(orange,'M37 192L266 237V341L237 330Q222 281 37 192Z');
        path(ink,'M44 201L245 340H227L156 285L174 303Z');
        path(orange,'M48 205L222 321L153 280L176 300L106 246L127 269Z');
        path(ink,'M82 235L178 326L158 299L165 301Z');
        path('#c8ced6','M65 215L226 337L211 323L165 283Z');
        c.restore();
      }
      path(ink,'M87 728L128 746L138 846H260V870H117ZM185 761L199 769L212 867H205ZM218 770L233 772L244 868H237Z');
      path(ink,'M38 952L62 958L75 1046H53ZM78 968L88 973L94 1045H89ZM99 977L109 981L115 1045H110Z');
      c.restore();
    }
    label('E-flite',156,269,47,15,ink);
    badge(a,351,260,1.08,false,orange);
    label('HORIZON',176,319,46,8,ink);
    label('SMART',331,319,39,8,ink);
    label('SAFE',293,495,20,6,ink);
  });
}

export function futuraPlan([grey,yellow,base]) {
  return artwork(478,1100, ({c,path,rect,label}) => {
    rect(base,0,0,478,1100);
    for (const sign of [-1,1]) {
      c.save();
      c.translate(239,0);
      c.scale(sign,1);
      for (const tail of [false,true]) {
        c.save();
        if (tail) c.transform(.52,0,0,.57,0,331);
        rect(grey,0,196,250,175);
        path(yellow,'M58 204L84 214L85 307L245 347V370H66Z');
        path(yellow,'M59 301L116 316V362H57Z');
        path('#a6abb5','M34 190L58 200L67 354H42Z');
        rect('#bdc2c8',85,206,10,93);
        for (const [x,w] of [[100,37],[145,24],[176,17],[202,11],[220,9]]) {
          path(base,`M${x} ${199+.44*x}l${w} ${.44*w}v20l${-w} ${-.44*w}Z`);
          rect(base,x+19,311+x*.17,5,42);
        }
        c.restore();
      }
      for (let k=0;k<4;k++) rect(grey,82+42*k,750,16,164);
      rect(yellow,192,774,46,136);
      rect(grey,32,990,99,88);
      rect(yellow,92,990,35,88);
      c.restore();
    }
    label('TOMAHAWK',56,316,76,8,base,false,-.34);
    label('FUTURA',419,314,81,12,base,false,.34);
  });
}
