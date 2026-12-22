import { artwork } from './sportJetPaint.js';

const white = '#fcfcff', navy = '#102769', black = '#161722';
function roundel(c,x,y,r) {
  for (const [scale,color] of [[1,navy],[.68,white],[.34,'#dc1426']]) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x,y,r*scale,0,Math.PI*2);
    c.fill();
  }
}

function star({c,rect,path},x,y,scale) {
  c.save();
  c.translate(x,y);
  c.scale(scale,scale);
  rect(navy,-40,-10,80,20);
  rect(white,-38,-8,76,16);
  rect('#d61522',-38,-2,76,4);
  c.fillStyle = navy;
  c.beginPath();
  c.arc(0,0,19,0,Math.PI*2);
  c.fill();
  path(white,'M0 -18 L4 -6 17 -6 7 2 11 15 0 7 -11 15 -7 2 -17 -6 -4 -6Z');
  c.restore();
}

export function arrowsSide(id, [base,accent], mirror) {
  return artwork(800,240, art => {
    const {c,rect,path,label} = art;
    rect(base,0,0,800,240);
    if (id === 'arrows-hawk-50') {
      path(white,'M0 213 L293 199 293 211 0 221Z M522 189 Q608 192 620 166 L656 115 680 115 Q653 209 595 205 L522 205Z');
      path(navy,'M487 0 H800 V139 L576 137 Q529 132 487 101Z');
      c.save();
      c.beginPath();
      c.rect(480,0,320,137);
      c.clip();
      for (const a of [-.56,.56,0,Math.PI/2]) {
        c.save();
        c.translate(674,70);
        c.rotate(a);
        const w = a===0 || a>1 ? 12 : 8;
        rect(white,-108,-w,216,w*2);
        rect(base,-108,-w*.46,216,w*.92);
        c.restore();
      }
      c.restore();
      label('50',576,113,29,22,white,mirror);
      label('ROYAL AIR FORCE',398,175,177,18,white,mirror,-.055);
      label('XX244',694,164,40,10,black,mirror);
      roundel(c,529,187,18);
    } else if (id === 'arrows-t33-50') {
      rect(black,0,0,19,240);
      rect(black,85,112,100,14);
      path(black,'M407 102 H499 L579 220 H486Z');
      path(accent,'M412 102 H495 L574 220 H490Z');
      for (let i=0;i<6;i++) for (let j=0;j<10;j++) {
        if ((i+j)%2) rect(black,674+j*10,26+i*10,10,10);
      }
      rect(accent,702,18,80,6);
      label('TR-452',347,158,117,32,black,mirror);
      label('21452',726,106,63,18,black,mirror);
      label('MAKER II',91,171,58,12,'#b51122',mirror);
      star(art,649,161,1);
    } else if (id === 'arrows-avanti-50') {
      path(accent,'M0 226 Q353 232 800 180 V240 H0Z M150 183 L553 104 Q605 99 705 0 H800 V99 L610 105Z');
      path(black,'M150 183 L778 75 747 93Z');
      path(white,'M612 100 L721 39 703 61 790 9 764 40 661 88 681 70Z');
      path('#9aa0aa','M298 188 L745 136 430 181Z');
      label('AVANTI',534,159,68,14,black,mirror,-.13);
    } else {
      path(black,'M0 219 L390 154 523 153 308 193Z M66 213 Q494 184 769 196 V213Z');
      path(accent,'M30 206 L148 192 101 207Z M48 213 Q375 204 499 171 L434 190 208 212Z M280 208 L763 203 V219Z');
      path(black,'M630 148 L702 108 672 107 797 3 699 101 723 104Z');
      path(accent,'M600 148 L675 108 640 116 780 18 677 99 707 93Z');
      label('Viper',589,205,88,28,white,mirror);
      label('Arrows',695,135,67,14,navy,mirror);
    }
  },1.5);
}

// Plan UVs use separate upper and lower halves of the same atlas.
export function arrowsPlan(id,[base,accent]) {
  return artwork(600,1200, art => {
    const {c,rect,path,label} = art;
    rect(base,0,0,600,1200);
    for (const under of [false,true]) for (const side of [-1,1]) {
      c.save();
      c.translate(300,under ? 600 : 0);
      c.scale(side,1);
      if (id === 'arrows-hawk-50') {
        roundel(c,222,323,34);
        path('#b01019','M150 347 L300 349 300 351 150 349Z');
      } else if (id === 'arrows-t33-50') {
        rect(black,241,270,32,127);
        rect(accent,244,270,26,127);
        rect('#a62925',142,275,2,91);
        if ((side===-1) !== under) star(art,191,330,1.13);
        else label('USAF',185,330,104,37,black,false,under ? Math.PI : 0);
        rect('#85888d',0,552,121,2);
      } else if (id === 'arrows-avanti-50') {
        path(accent,'M44 206 L185 309 163 275 300 261 V366 L235 358 61 256Z M12 435 L156 511 146 589 112 574Z');
        path('#81848e','M44 208 L189 305 170 278 275 346 191 311 212 329Z M29 462 L119 538 108 540Z');
        path(white,'M116 240 L247 312 199 294 288 354 168 288 191 291Z');
        if (under) rect(accent,82,325,128,54);
      } else if (under) {
        path(black,'M40 237 Q227 314 284 286 Q271 334 40 237Z');
        path(accent,'M40 246 Q244 354 300 282 Q266 380 40 246Z');
        label('Viper',144,331,88,23,accent,side>0);
      } else {
        path(accent,'M38 219 L144 262 96 263 174 302 130 265 300 313 289 342 155 281 194 319 83 268 127 303 42 268Z M0 465 L62 511 47 487 133 531 121 556 53 502 68 521Z');
        path('#767984','M167 276 L297 327 299 313Z M192 316 L115 267 173 308Z');
        label('Arrows',182,332,70,14,navy,side<0);
      }
      c.restore();
    }
  },1);
}
