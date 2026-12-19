// Original vector artwork in the side and plan view coordinates used by
// albatrosModel. One texture per projection, shared by all instances.
import { CanvasTexture, SRGBColorSpace } from 'three';

const blue = '#154c99', black = '#21232b', silver = '#e0e3ea', red = '#d61530';

function texture(w, h, draw) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w * 2;
  canvas.height = h * 2;
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  c.fillStyle = silver;
  c.fillRect(0, 0, w, h);
  draw(c, (color, path) => {
    c.fillStyle = color;
    c.fill(new Path2D(path));
  });
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function star(c, x, y, r) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI * i / 5;
    const k = i % 2 ? r * .39 : r;
    c.lineTo(x + k * Math.sin(a), y - k * Math.cos(a));
  }
  c.closePath();
  c.strokeStyle = '#a2232d';
  c.lineWidth = 4;
  c.stroke();
  c.strokeStyle = 'white';
  c.lineWidth = 2.6;
  c.stroke();
  c.fillStyle = red;
  c.fill();
}

function label(c, mirrored, x, y, draw) {
  c.save();
  c.translate(x, y);
  if (mirrored) c.scale(-1, 1);
  draw();
  c.restore();
}

export function sidePaint(mirrored) {
  return texture(1120, 360, (c, fill) => {
    fill(blue, 'M0 0H470L465 330H330Q328 278 280 210C220 191 166 119 128 91Q114 78 89 80H0Z');
    fill(black, 'M0 127C153 108 146 169 208 205L295 325H0Z');
    fill(blue, 'M0 287Q125 194 233 305H0Z');
    fill(silver, 'M0 304Q104 246 185 310Z');
    fill(black, 'M386 175L506 160C451 221 467 270 461 325L398 330Q405 240 386 175Z');
    fill(blue, 'M667 175L820 197L748 307H620Z');
    fill(black, 'M802 185H898C885 235 843 264 855 305H729Q781 250 802 185Z');
    fill(blue, 'M958 209L1120 246V273L946 285Q990 246 958 209Z');
    fill(black, 'M850 152H1120V269Q1040 229 842 222Z');
    for (let i = 0; i < 9; i++) {
      for (let j = 0; j < 2; j++) {
        c.fillStyle = (i + j) % 2 ? '#ffcf0b' : black;
        c.fillRect(27 + i * 15, 23 + j * 16, 15.2, 16.2);
      }
    }
    star(c, 164, 130, 26);
    c.strokeStyle = red;
    c.lineWidth = 2.5;
    c.stroke(new Path2D('M607 214L650 233L609 259M608 222L637 234L609 250'));
    for (const x of [707, 820]) {
      fill('white', 'M'+x+' 229l13 0 -7 10Z');
      fill(red, 'M'+(x+3)+' 231l7 0 -4 5Z');
    }
    c.fillStyle = '#27282c';
    c.font = 'italic bold 13px serif';
    c.textAlign = 'center';
    label(c, mirrored, 231, 200, () => c.fillText('Albatros', 0, 0));
    c.fillStyle = red;
    c.font = 'bold 7px sans-serif';
    label(c, mirrored, 287, 287, () => c.fillText('DANGER', 0, 0));
    c.strokeStyle = '#11142655';
    c.lineWidth = 1.2;
    c.stroke(new Path2D('M82 52L161 207M95 188L215 188M90 215L226 215M311 177L367 330M394 180L402 320M460 182L465 320M681 172L653 324M952 210L956 294M1054 231L1059 278'));
    label(c, mirrored, 898, 256, () => {
      c.scale(.72, .79);
      c.translate(-30, -20);
      fill(red, 'M3 4H28V8H7V17H28V36H3V32H24V21H3Z');
      c.strokeStyle = red;
      c.lineWidth = 4;
      c.strokeRect(34, 6, 21, 28);
      c.stroke(new Path2D('M34 19H55'));
    });
    c.fillStyle = silver;
    c.fillRect(0, 322, 1120, 38);
  });
}

export function planPaint() {
  return texture(624, 1440, (c, fill) => {
    fill(black, 'M0 280H624V720H0Z');
    fill(blue, 'M0 321L156 324C225 333 208 420 296 427L294 505H0Z');
    fill(silver, 'M0 333L71 352Q109 422 152 442L183 486H0Z');
    fill(blue, 'M325 292L477 305Q516 408 624 396V492H464Z');
    fill(silver, 'M328 315L490 463L446 493Q403 428 328 410Z');
    fill(blue, 'M126 611L215 594Q238 651 292 696H130Z');
    fill(silver, 'M140 625Q184 669 214 666Q236 667 230 711H130Z');
    fill(blue, 'M362 584Q354 654 408 694H475V580Z');
    fill(silver, 'M379 594Q404 665 478 658V596Z');
    fill(black, 'M146 1300L465 1300V1430H146Z');
    fill(blue, 'M152 1320L212 1320L251 1400H152ZM369 1310L471 1310V1415H416Z');
    fill(silver, 'M399 1315H480V1370Q420 1380 399 1315ZM145 1380Q220 1360 227 1420H145Z');
    for (const x of [122, 502]) {
      star(c, x, 391, 26);
      star(c, x, 1111, 24);
    }
    c.strokeStyle = '#1b233544';
    c.lineWidth = 1;
    for (const x of [89, 185, 233, 391, 439, 535]) c.strokeRect(x, 338, 1, 140);
  });
}
