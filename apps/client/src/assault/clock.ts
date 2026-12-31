/** The battle's own time: it can run slow or stand still for a moment, and everything waits on it. */
export type Ease = (t: number) => number;
export const linear: Ease = (t) => t;
export const inOut: Ease = (t) => t * t * (3 - 2 * t);
export const outCubic: Ease = (t) => 1 - (1 - t) ** 3;
export const inCubic: Ease = (t) => t ** 3;
export const outBack: Ease = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

export class Clock {
  now = 0;
  scale = 1;
  /** Nothing moves at all, for as long as a lesson waits for the player. */
  paused = false;
  private still = 0;
  private stamp = 0;
  private jobs: ((now: number) => boolean)[] = [];

  /** Moves on by one frame of real time; gives the fight time that passed. */
  step(realMs: number): number {
    this.stamp = performance.now();
    if (this.paused) return 0;
    let real = Math.min(realMs, 50);
    const held = Math.min(this.still, real);
    this.still -= held;
    real -= held;
    const dt = real * this.scale;
    this.now += dt;
    const jobs = this.jobs;
    this.jobs = [];
    for (const job of jobs) if (!job(this.now)) this.jobs.push(job);
    return dt;
  }

  /** The time right now, between two frames: a tap is judged by this. */
  exact(): number {
    if (this.paused || this.still > 0) return this.now;
    return this.now + Math.min(50, Math.max(0, performance.now() - this.stamp)) * this.scale;
  }

  /** Everything stands still for this long: the weight of a blow. */
  freeze(ms: number): void {
    this.still = Math.max(this.still, ms);
  }

  until(time: number): Promise<void> {
    return this.when(() => this.now >= time);
  }

  wait(ms: number): Promise<void> {
    return this.until(this.now + ms);
  }

  when(test: () => boolean): Promise<void> {
    return new Promise((done) => {
      if (test()) return done();
      this.jobs.push(() => {
        if (!test()) return false;
        done();
        return true;
      });
    });
  }

  /** Calls `draw` with 0..1 over `ms`. */
  tween(ms: number, draw: (t: number) => void, ease: Ease = inOut): Promise<void> {
    const from = this.now;
    return new Promise((done) => {
      this.jobs.push((now) => {
        const t = Math.min(1, (now - from) / Math.max(1, ms));
        draw(ease(t));
        if (t < 1) return false;
        done();
        return true;
      });
    });
  }
}
