// On-screen display: FPV OSD (Betaflight/INAV style) and a small LOS HUD.

import { stallBand, STALL_COLOURS } from '../view/stallView.js';
import { VIDEO_SYSTEMS } from '../sim/videoLink.js';
import { EFFECTS } from '../view/fpvVideo.js';

function signed(v) {
  return Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '') + v.toFixed(1);
}

/** How much fuel is left (0..1) in a petrol model's tank, or null: electric. */
function fuelLeft(ac) {
  return ac.def.engine ? Math.max(0, 1 - ac.battery.used / ac.def.battery.capacity) : null;
}

function batteryWarning(ac) {
  const used = ac.battery.used / ac.def.battery.capacity;
  if (ac.def.engine) {
    if (used >= 1) return 'OUT OF FUEL';
    if (ac.engine?.state === 'stopped') return 'ENGINE OFF';
    if (ac.engine?.state === 'cranking') return 'STARTING';
    return used >= 0.8 ? 'LAND SOON' : '';
  }
  if (used >= 1) return 'MOTOR OFF';
  if (used >= 0.95) return 'POWER LIMITED';
  return used >= 0.8 ? 'LAND SOON' : '';
}

const NOTICE = 5; // s each piece of damage is shown for
/** The damage to tell of now, newest last (three at most). */
export function damageLines(ac) {
  return ac.notices.filter((n) => ac.time - n.at < NOTICE).slice(-3).map((n) => n.text);
}

export function controlFlowText(ac) {
  const labels = [];
  const pair = ['–', '–'];
  let wing;
  for (const { panels, link } of ac.links) {
    let area = 0, sum = 0;
    for (const s of panels) {
      if (ac.broken.has(s.part)) continue;
      area += s.area;
      sum += s.pressure * s.area;
    }
    const speed = area ? Math.round(Math.sqrt(2 * sum / (1.225 * area))) : '–';
    if (link.axes.includes('roll')) {
      wing = link.axes.includes('pitch') ? 'EVN' : 'AIL';
      pair[panels[0].pos.z > 0 ? 1 : 0] = speed;
    } else if (link.axes[0] !== 'flap' || panels[0].pos.z > 0) labels.push(({ pitch: 'EL ', flap: 'FL ' }[link.axes[0]] ?? 'RU ') + speed);
  }
  if (wing) labels.unshift(wing + ' ' + pair.join('/'));
  const load = Math.max(ac.servoLoad.roll, ac.servoLoad.pitch, ac.servoLoad.yaw);
  return labels.join('  ') + ` m/s  LOAD ${Math.round(100 * load)}%`;
}

/**
 * Letter height (px) of the readings in an analog picture: about 14 rows down
 * it, like a real flight controller's, so its few lines can carry them.
 */
export function analogLetters(w, h) {
  return Math.max(18, Math.min(h / 14, w / 17, 64));
}

export class OSD {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.reset();
    this.showHud = true;
  }

  resize(w, h, dpr) {
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.dpr = dpr;
    this.w = w;
    this.h = h;
  }

  update(dt, aircraft, air = null) {
    const k = 1 - Math.exp(-dt / 0.45);
    this.air = air == null ? null : (this.air ?? air) * (1 - k) + k * air;
    this.climb += (aircraft.velocity.y - this.climb) * k;
    if (aircraft.throttleActual > 0.05) this.armed = true;
    if (this.armed && !aircraft.crashed) this.flightTime += dt;
  }

  reset() {
    this.air = null;
    this.climb = 0;
    this.flightTime = 0;
    this.armed = false;
  }

  /** Blank the overlay (scenery editor). */
  clear() {
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  draw(mode, aircraft, info) {
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    this.#damage(aircraft, mode === 'fpv' && info.video?.system === VIDEO_SYSTEMS.analog);
    if (!this.showHud) {
      // The HUD is off, but a crash (and the like) still needs saying.
      this.#alerts(aircraft, info, mode === 'fpv');
      return;
    }
    const analog = mode === 'fpv' && info.video?.system === VIDEO_SYSTEMS.analog;
    if (mode === 'fpv') this.#fpv(aircraft, info);
    else this.#los(aircraft, info);
    if (info.wind && mode === 'fpv' && !analog) {
      this.#text(`WIND ${info.wind.speed.toFixed(1)}`, 12, this.h / 2 + 24, 'left', 13);
      this.#text(`GUST ${info.wind.disturbance.toFixed(1)} m/s`, 12, this.h / 2 + 41, 'left', 13);
    }
  }

  /** What's just been damaged: each for a few seconds, the newest last. */
  #damage(ac, analog) {
    const lines = damageLines(ac);
    const fs = analog ? analogLetters(this.w, this.h) * 0.8 : 16;
    lines.forEach((l, i) => this.#message(l, this.h * 0.72 - (lines.length - 1 - i) * fs * 1.4, fs));
  }

  /** What's gone wrong (or is paused), centred, wrapped to fit a phone. */
  #alerts(ac, info, fpv) {
    const reset = info.touch ? 'tap RESET' : 'press R to reset';
    if (fpv) {
      const s = Math.min(1.4, Math.max(0.8, this.h / 720));
      const fs = info.video?.system === VIDEO_SYSTEMS.analog ? analogLetters(this.w, this.h) * 1.1 : 18 * s * 1.3;
      const y = this.h / 2 - 60 * s;
      // (Digital goggles say when the picture is stuck or gone.)
      if (info.video?.noPicture) this.#message('NO VIDEO SIGNAL', y - fs * 1.6, fs);
      else if (info.video?.frozen) this.#message('VIDEO FROZEN', y - fs * 1.6, fs);
      if (ac.crashed && !ac.flyingOn) this.#message(`CRASH: ${ac.crashReason.toUpperCase()}`, y, fs);
      else if (ac.propBroken && ac.onGround) this.#message('PROP BROKEN', y, fs);
      else if (ac.inFoliage) this.#message('IN THE TREES', y, fs);
      else if (ac.held) this.#message('STICKS TO AIM, THROTTLE UP TO LAUNCH', y, fs);
      else if (info.paused) this.#message('PAUSED', y, fs);
      return;
    }
    // (Below the challenge box when there is one: src/game/challenges.js.)
    const y = (info.touch ? 150 : 80) + (info.challenge ? 80 : 0);
    const fs = info.touch ? 18 : 22;
    if (ac.crashed && !ac.flyingOn) this.#message(`Crashed: ${ac.crashReason} - ${reset}`, y, fs);
    else if (ac.propBroken && ac.onGround) this.#message(`Prop broken - ${reset}`, y, fs);
    else if (ac.inFoliage) this.#message(`Caught in a tree - ${reset}`, y, fs);
    else if (ac.held) this.#message('Hand launch: sticks turn and walk you, throttle up to throw it', y, fs);
    else if (info.paused) this.#message('PAUSED', y, 22);
  }

  /** Centred text that fits the screen: a little smaller, then over more lines. */
  #message(str, y, size) {
    const ctx = this.ctx;
    const maxW = this.w - 24;
    const fits = (t, fs) => {
      ctx.font = `bold ${fs}px "Consolas", "Courier New", monospace`;
      return ctx.measureText(t).width <= maxW;
    };
    let fs = size;
    while (!fits(str, fs) && fs > size * 0.8) fs -= 1;
    const lines = [];
    let line = '';
    for (const word of str.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (line && !fits(t, fs)) {
        lines.push(line);
        line = word === '-' ? '' : word; // don't start a line with the dash
      } else line = t;
    }
    if (line) lines.push(line);
    lines.forEach((l, i) => this.#text(l.replace(/ -$/, ''), this.w / 2, y + i * fs * 1.25, 'center', fs));
  }

  #text(str, x, y, align = 'left', size = 18, colour = '#f4f4f4') {
    const ctx = this.ctx;
    ctx.font = `bold ${size}px "Consolas", "Courier New", monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    // (Bold: a heavy black outline, to show on any picture however coarse.)
    ctx.lineWidth = this.bold ? size * 0.26 : 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = this.bold ? '#000' : 'rgba(0,0,0,0.9)';
    ctx.strokeText(str, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(str, x, y);
  }

  #loads({ g, peakG, left, right }, x, y, size) {
    const width = size * 0.61;
    const colour = ratio => ratio >= 1 ? '#ff6258' : ratio >= 0.8 ? '#ffbf3f' : '#f4f4f4';
    this.#text(`${signed(g)}G PK ${signed(peakG)}`, x, y, 'left', size);
    this.#text(`L ${Math.round(left * 100)}%`, x + width * 18, y, 'left', size, colour(left));
    this.#text(`R ${Math.round(right * 100)}%`, x + width * 25, y, 'left', size, colour(right));
  }

  #fpv(ac, info) {
    const ctx = this.ctx;
    const { w, h } = this;
    // Analog: big letters, as the real ones are, to survive its few lines.
    const analog = info.video?.system === VIDEO_SYSTEMS.analog;
    const s = Math.min(1.4, Math.max(0.8, h / 720)) * (analog ? 1.6 : 1);
    const fs = analog ? analogLetters(w, h) : 18 * s;
    const pad = analog ? fs * 0.8 : 28 * s;
    // Touch screens: keep clear of the button bar on top and the sticks below.
    const top = pad + (info.touch ? 40 : 0);
    const att = ac.attitude();
    // Analog: the flight controller draws this into the picture it sends, so
    // the static eats it too. Digital goggles draw it themselves.
    const video = info.video;
    if (analog) {
      const e = EFFECTS.analog(video.snr);
      ctx.globalAlpha = Math.max(0, 1 - 0.2 * e.sparkle * Math.random() - e.gone);
      this.bold = true;
      ctx.translate(e.tear * 40 * (Math.random() - 0.5), 0);
    }

    // (Analog: outlined in black, or they'd vanish against a bright sky.)
    const line = () => {
      if (analog) {
        const [colour, width] = [ctx.strokeStyle, ctx.lineWidth];
        ctx.strokeStyle = '#000';
        ctx.lineWidth = width * 2.2;
        ctx.stroke();
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
      }
      ctx.stroke();
    };

    // Artificial horizon, scaled to match the real horizon for this FOV.
    const ppr = h / 2 / Math.tan(((info.vfov || 60) * Math.PI) / 360); // px per radian (small-angle)
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-att.roll);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = analog ? Math.min(w, h) / 180 : 2;
    ctx.shadowColor = 'black';
    ctx.shadowBlur = 3;
    for (const deg of [-20, -10, 0, 10, 20]) {
      const y = Math.tan(att.pitch + (info.tilt || 0) - (deg * Math.PI) / 180) * ppr;
      const len = deg === 0 ? 120 * s : 26 * s;
      const gap = deg === 0 ? 40 * s : 12 * s;
      ctx.beginPath();
      ctx.moveTo(-len, y);
      ctx.lineTo(-gap, y);
      ctx.moveTo(gap, y);
      ctx.lineTo(len, y);
      line();
    }
    ctx.restore();

    // Crosshair
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = analog ? Math.min(w, h) / 180 : 2;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 22 * s, h / 2);
    ctx.lineTo(w / 2 - 8 * s, h / 2);
    ctx.moveTo(w / 2 + 8 * s, h / 2);
    ctx.lineTo(w / 2 + 22 * s, h / 2);
    ctx.moveTo(w / 2, h / 2 - 8 * s);
    ctx.lineTo(w / 2, h / 2 - 2 * s);
    line();

    if (analog) {
      this.#analogReadings(ac, info, { fs, pad, top, att });
      this.bold = false;
      ctx.globalAlpha = 1;
      this.#coarsen();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.#alerts(ac, info, true);
      return;
    }

    const v = ac.battery.voltage;
    const cells = ac.def.battery.cells;
    const warning = batteryWarning(ac);
    const fuel = fuelLeft(ac);
    const low = fuel == null && v / cells < 3.5;
    this.#text(fuel != null ? `FUEL ${Math.round(fuel * 100)}% ${warning}` : `${v.toFixed(1)}V ${warning || (low && Math.floor(performance.now() / 400) % 2 ? 'LOW' : '')}`, pad, top, 'left', fs);
    this.#text(fuel != null ? `${Math.round(ac.rpm / 50) * 50} RPM` : `${Math.round(ac.battery.used)}mAh  ${ac.battery.current.toFixed(1)}A`, pad, top + fs * 1.3, 'left', fs * 0.85);
    const t = this.flightTime;
    this.#text(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`, w - pad, top, 'right', fs);
    if (video) {
      const weak = video.rssi < 25;
      const reading = video.system.codec ? `${video.frozen ? 0 : video.bitrate} Mbps` : `RSSI ${video.rssi}`;
      this.#text(reading, w - pad, top + fs * 1.3, 'right', fs * 0.85, weak ? '#ffba55' : undefined);
    }

    if (info.stall) this.#stall(info.stall, pad, top + fs * (info.showLoads ? 5.2 : 3.9), Math.min(15, fs * .85));
    if (info.showLoads) this.#loads(ac.loads, pad, top + fs * 3.9, Math.min(15, fs * 0.85));

    if (info.showPower) {
      const row = 3 + Number(!!info.showLoads) + Number(!!info.stall);
      this.#power(ac, pad, top + fs * 1.3 * row, Math.min(14, fs * .8));
    }

    if (info.showControlFlow) {
      const row = 3 + Number(!!info.showLoads) + Number(!!info.stall) + Number(!!info.showPower);
      this.#controlFlow(ac, pad, top + fs * 1.3 * row, Math.min(14, fs * .8));
    }

    // Speed / altitude
    this.#text(`${Math.round(ac.airspeed * 3.6)} km/h`, pad, h / 2, 'left', fs);
    this.#text(`${Math.round(ac.position.y)} m`, w - pad, h / 2, 'right', fs);
    const vs = ac.velocity.y;
    this.#text(`${vs >= 0 ? '+' : ''}${vs.toFixed(1)} m/s`, w - pad, h / 2 + fs * 1.3, 'right', fs * 0.8);

    if (this.air != null) this.#text(`AIR ${signed(this.air)} m/s`, w - pad, h / 2 + fs * 2.5, 'right', fs * 0.8);

    const dist = this.#home(ac, info, att, w / 2, h - pad * 2.2, s);
    this.#text(`H ${Math.round(dist)}m`, w / 2, h - pad, 'center', fs * 0.9);

    const thrY = info.touch ? h / 2 - fs * 1.4 : h - pad; // above the speed, clear of the left stick
    this.#text(`THR ${Math.round(ac.controls.throttle * 100)}%`, pad, thrY, 'left', info.touch ? fs * 0.85 : fs);
    const hdg = ((90 + (att.heading * 180) / Math.PI) % 360 + 360) % 360; // compass, north = -z
    this.#text(`${String(Math.round(hdg) % 360).padStart(3, '0')}°`, w / 2, top, 'center', fs);
    this.#text(info.flaps ? `${info.assist}  ${info.flaps}` : info.assist, pad, top + fs * 2.5, 'left', fs * 0.85);
    if (info.assistFlash) this.#text(`ASSIST: ${info.assist}`, w / 2, h / 2 + 70 * s, 'center', fs * 1.2);
    this.#alerts(ac, info, true);
  }

  /** The analog picture's readings: fewer, big, one to a row. */
  #analogReadings(ac, info, { fs, pad, top, att }) {
    const { w, h } = this;
    const step = fs * 1.2;
    const small = fs * 0.72;
    const { battery, def } = ac;
    const { rssi } = info.video;
    const amber = '#ffba55';

    // Down the left: battery, mode, then whatever extras are switched on.
    let y = top;
    const fuel = fuelLeft(ac);
    const low = fuel != null ? fuel < 0.2 : battery.voltage / def.battery.cells < 3.5;
    if (fuel != null) {
      this.#text(`FUEL ${Math.round(fuel * 100)}%`, pad, y, 'left', fs, low ? amber : undefined);
      this.#text(`${Math.round(ac.rpm / 50) * 50}RPM`, pad, (y += step), 'left', fs);
    } else {
      this.#text(`${battery.voltage.toFixed(1)}V`, pad, y, 'left', fs, low ? amber : undefined);
      this.#text(`${Math.round(battery.used)}mAh`, pad, (y += step), 'left', fs);
      this.#text(`${battery.current.toFixed(1)}A`, pad, (y += step), 'left', fs);
    }
    this.#text(info.flaps ? `${info.assist} ${info.flaps}` : info.assist, pad, (y += step), 'left', small);
    const next = () => (y += small * 1.3);
    if (info.stall) this.#stall(info.stall, pad, next(), small);
    if (info.showLoads) this.#loads(ac.loads, pad, next(), Math.min(small, (w - 2 * pad) / (0.61 * 31)));
    if (info.showPower) this.#power(ac, pad, next(), small);
    if (info.showControlFlow) this.#controlFlow(ac, pad, next(), small);
    if (info.wind) this.#text(`WIND ${info.wind.speed.toFixed(1)} GUST ${info.wind.disturbance.toFixed(1)}`, pad, next(), 'left', small);
    // (Speed at the middle of the picture, or below those if they reach it.)
    this.#text(`${Math.round(ac.airspeed * 3.6)}km/h`, pad, Math.max(h / 2, y + step), 'left', fs);

    // Down the right: time, signal, (throttle,) then height and climb.
    const t = this.flightTime;
    y = top;
    this.#text(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`, w - pad, y, 'right', fs);
    this.#text(`RSSI ${rssi}`, w - pad, (y += step), 'right', fs, rssi < 25 ? amber : undefined);
    const throttle = `THR ${Math.round(ac.controls.throttle * 100)}%`;
    if (info.touch) this.#text(throttle, w - pad, (y += step), 'right', fs); // (clear of the sticks)
    else this.#text(throttle, pad, h - pad, 'left', fs);
    y = Math.max(h / 2, y + step);
    this.#text(`${Math.round(ac.position.y)}m`, w - pad, y, 'right', fs);
    this.#text(`${signed(ac.velocity.y)}m/s`, w - pad, (y += step), 'right', small);
    if (this.air != null) this.#text(`AIR ${signed(this.air)}`, w - pad, (y += small * 1.3), 'right', small);

    // Up the middle: heading, warnings, the way home.
    const hdg = ((90 + (att.heading * 180) / Math.PI) % 360 + 360) % 360; // compass, north = -z
    this.#text(`${String(Math.round(hdg) % 360).padStart(3, '0')}°`, w / 2, top, 'center', fs);
    const warning = batteryWarning(ac) || (low && fuel == null && Math.floor(performance.now() / 400) % 2 ? 'LOW BATTERY' : '');
    if (warning) this.#text(warning, w / 2, h * 0.64, 'center', fs);
    const dist = this.#home(ac, info, att, w / 2, h - pad - fs * 1.15, fs / 18);
    this.#text(`H ${Math.round(dist)}m`, w / 2, h - pad, 'center', fs);
    if (info.assistFlash) this.#text(info.assist, w / 2, h / 2 + fs * 1.5, 'center', fs);
  }

  /** The arrow home at x, y (up: straight ahead). @returns how far it is (m) */
  #home(ac, info, att, x, y, s) {
    const { ctx } = this;
    const dx = info.home.x - ac.position.x;
    const dz = info.home.z - ac.position.z;
    const dist = Math.hypot(dx, dz);
    const bearing = Math.atan2(dz, dx); // world angle to home
    // Arrow up = home straight ahead; heading/bearing share the x→z angle convention.
    const rel = bearing - att.heading - Math.PI / 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rel);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(14 * s, 0);
    ctx.lineTo(-8 * s, -8 * s);
    ctx.lineTo(-4 * s, 0);
    ctx.lineTo(-8 * s, 8 * s);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
    return dist;
  }

  /** Redraw what's on the overlay as coarsely as an analog picture shows it. */
  #coarsen() {
    const { ctx, canvas } = this;
    const low = (this.low ??= document.createElement('canvas'));
    // (Across the picture's short side: upright phones too.)
    const k = 400 / Math.min(canvas.width, canvas.height);
    const lines = Math.round(canvas.height * k);
    const across = Math.max(1, Math.round(canvas.width * k * 0.85));
    if (low.width !== across || low.height !== lines) {
      low.width = across;
      low.height = lines;
    }
    const c = low.getContext('2d');
    c.clearRect(0, 0, across, lines);
    c.imageSmoothingQuality = 'medium';
    c.drawImage(canvas, 0, 0, across, lines);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(low, 0, 0, canvas.width, canvas.height);
  }

  #controlFlow(ac, x, y, size) {
    const line = controlFlowText(ac);
    this.#text(line, x, y, 'left', Math.min(size, (this.w - 2 * x) / (.62 * line.length)));
  }

  #power(ac, x, y, size) {
    const amps = ac.battery.current;
    const over = amps > (ac.def.motor.escAmps ?? Infinity);
    const line = ac.def.engine ? `${Math.round(ac.rpm)} RPM  ${(ac.thrust / 9.81).toFixed(1)} KG PULL  ${Math.round(ac.def.battery.capacity - ac.battery.used)} ML  HEAD ${Math.round(ac.motorTemp)}°` : `${Math.round(ac.rpm)} RPM  ${amps.toFixed(1)}A  MOT ${Math.round(ac.motorTemp)}°  ESC ${Math.round(ac.escTemp)}°`;
    this.#text(line, x, y, 'left', Math.min(size, (this.w - 2 * x) / (.62 * line.length)), over ? '#ffba55' : '#f4f4f4');
  }

  #stall({ left, right }, x, y, size) {
    this.#text('STALL', x, y, 'left', size);
    const label = value => value == null ? '–' : Math.round(value * 100) + '%';
    this.#text('L ' + label(left), x + size * 4, y, 'left', size, left == null ? undefined : STALL_COLOURS[stallBand(left)]);
    this.#text('R ' + label(right), x + size * 8.5, y, 'left', size, right == null ? undefined : STALL_COLOURS[stallBand(right)]);
  }

  #los(ac, info) {
    const { h } = this;
    const fs = 14;
    const x = 16;
    // Bottom-left normally; top-left when the touch sticks occupy the bottom.
    let y = info.touch ? 64 : h - 16 - fs * 4.2;
    const lines = [
      `SPD ${Math.round(ac.airspeed * 3.6)} km/h` + (this.air == null ? '' : `   AIR ${signed(this.air)} m/s`),
      `ALT ${ac.position.y.toFixed(1)} m` + (this.air == null ? '' : `   V/S ${signed(this.climb)} m/s`),
      `THR ${Math.round(ac.controls.throttle * 100)}%   ${ac.def.engine ? `FUEL ${Math.round(fuelLeft(ac) * 100)}%` : `BAT ${ac.battery.voltage.toFixed(1)}V`} ${batteryWarning(ac)}`,
      `${{ transmitter: 'TX', touch: 'TOUCH', keyboard: 'KEYS' }[info.inputSource]}   ${info.assist}${info.flaps ? `   ${info.flaps}` : ''}   ${info.cameraLabel}`,
    ];
    if (info.wind) {
      lines.unshift(`WIND ${info.wind.speed.toFixed(1)}   GUST ${info.wind.disturbance.toFixed(1)} m/s`);
    }
    const step = fs * 1.35;
    if (!info.touch) y -= step * ([info.wind, info.stall, info.showLoads, info.showPower, info.showControlFlow].filter(Boolean).length);
    if (info.showControlFlow) {
      this.#controlFlow(ac, x, y, fs);
      y += step;
    }
    if (info.showPower) {
      this.#power(ac, x, y, fs);
      y += step;
    }
    if (info.stall) {
      this.#stall(info.stall, x, y, fs);
      y += step;
    }
    if (info.showLoads) {
      this.#loads(ac.loads, x, y, fs);
      y += step;
    }
    for (const l of lines) {
      this.#text(l, x, y, 'left', fs);
      y += fs * 1.35;
    }
    if (info.assistFlash) this.#text(`Flight assist: ${info.assist}`, this.w / 2, 120, 'center', 20);
    this.#alerts(ac, info, false);
  }
}
