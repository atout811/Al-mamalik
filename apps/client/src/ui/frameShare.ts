/**
 * How long a frame may spend on work that is spread over frames. A fixed few milliseconds is a small part of a fast
 * phone's time but almost nothing on a slow one, where each frame takes long for other reasons: there the work
 * would drag on for many seconds. So the share follows the time that passed since the last turn.
 */
export class FrameShare {
  private ended = 0;

  constructor(
    /** Least and most ms in one frame. */
    private readonly min: number,
    private readonly max: number,
    /** Work per ms spent elsewhere: 2 gives the work two thirds of the time. */
    private readonly share: number,
  ) {}

  /** Runs `step` (false: nothing is left) until this frame's time is over; at least once. False: all is done. */
  run(step: () => boolean): boolean {
    const start = performance.now();
    const until = start + Math.min(this.max, Math.max(this.min, (start - this.ended) * this.share));
    let more: boolean;
    do more = step();
    while (more && performance.now() < until);
    this.ended = performance.now();
    return more;
  }
}
