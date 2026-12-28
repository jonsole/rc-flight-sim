// Fewer pixels when the graphics card can't keep up, more again when it can
// (Menu → View → Graphics → Lower the sharpness to keep it smooth).
//
// Only the 3D picture: the readings and buttons are drawn separately and stay
// sharp. A step at a time, each judged by what it gained: where fewer pixels
// don't help (the processor is what's slow, say), it goes back and lets be.

export const STEPS = [1, 0.85, 0.72, 0.61, 0.52];
const LEAST = 0.75; // pixels per CSS pixel it never goes below
const GOAL = 50; // frames a second to try for (less with a lower limit)
const WINDOW = 1200; // ms a judgement is made on
const SETTLE = 400; // ms after a change, before judging (the new buffers are being made)
const REST = 30000; // ms of leaving it be after fewer pixels didn't help; doubled each time
const PATIENCE = 12000; // ms of running well before trying a sharper picture; doubled each time that fails

export class Sharpness {
  constructor() {
    this.on = true;
    this.limit = 0; // the frame rate limit, or 0
    this.step = 0;
    this.#fresh();
    this.reset();
  }

  /** Back to full sharpness, and nothing learnt. */
  reset() {
    this.step = 0;
    this.patience = PATIENCE;
    this.good = 0;
    this.rest = 0;
    this.restNext = REST;
    this.mark = null; // { step, mean }: where the last gain was, while stepping down
    this.risen = false; // has it just tried a sharper picture?
    this.#fresh(SETTLE);
  }

  #fresh(wait = 0) {
    this.time = this.frames = 0;
    this.wait = wait;
  }

  /** The steps there are for a picture of `ratio` pixels per CSS pixel. */
  static steps(ratio) {
    return STEPS.filter((s, i) => !i || s * ratio >= LEAST);
  }

  #to(step) {
    this.step = step;
    this.good = 0;
    this.#fresh(SETTLE);
  }

  /**
   * After each frame flown.
   * @param {number} ms  since the last one
   * @param {number} ratio  pixels per CSS pixel at full sharpness
   * @returns {number} how sharp to draw the next (1: fully)
   */
  frame(ms, ratio) {
    const steps = Sharpness.steps(ratio);
    if (!this.on) return 1;
    // (Not flying, or the page was hidden: no judging by that.)
    if (ms > 400) this.#fresh(SETTLE);
    else if (this.wait > 0) this.wait -= ms;
    else {
      this.time += ms;
      this.frames++;
      if (this.time >= WINDOW && this.frames > 4) this.#judge(steps.length - 1);
    }
    return steps[Math.min(this.step, steps.length - 1)];
  }

  #judge(last) {
    const mean = this.time / this.frames;
    const window = this.time;
    this.#fresh();
    this.rest = Math.max(0, this.rest - window);
    const goal = 1000 / (this.limit ? Math.min(GOAL, this.limit) : GOAL);
    const slow = mean > goal * 1.12;
    // The last steps down: worth it? (With vsync the frame rate can go in
    // jumps, so one step may show nothing by itself: two are tried.)
    if (this.mark && slow && mean > this.mark.mean * 0.95) {
      if (this.step >= Math.min(last, this.mark.step + 2)) {
        this.rest = this.restNext;
        this.restNext = Math.min(this.restNext * 2, 480000);
        this.#to(this.mark.step);
        this.mark = null;
        return;
      }
    } else this.mark = null;
    if (slow) {
      if (this.risen) this.patience = Math.min(this.patience * 2, 200000); // (too sharp after all)
      this.risen = false;
      this.good = 0;
      if (this.step < last && !this.rest) {
        this.mark ??= { step: this.step, mean };
        this.#to(this.step + 1);
      }
      return;
    }
    this.good += window;
    if (this.good > 3 * WINDOW) this.risen = false; // (it keeps up)
    if (this.step && this.good > this.patience) {
      this.#to(this.step - 1);
      this.risen = true;
    }
  }
}
