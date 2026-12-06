/* eslint-disable @typescript-eslint/no-non-null-assertion -- cell tables have fixed length 3 */
import Phaser from 'phaser';
import { PATCHES, patchFrame, type PatchName, type PatchSpec } from './theme.ts';

/** A resizable nine-patch built from nine images (corners fixed, edges and centre stretched). */
export class Patch extends Phaser.GameObjects.Container {
  private readonly spec: PatchSpec;
  private readonly kind: PatchName;
  private readonly parts: Phaser.GameObjects.Image[] = [];
  private sized = false;
  /** Minimum size that still shows the corners without overlap. */
  readonly minW: number;
  readonly minH: number;

  /** `x`,`y` is the top-left corner. */
  constructor(
    scene: Phaser.Scene,
    name: PatchName,
    x: number,
    y: number,
    w: number,
    h: number,
    /** Art scale. Use 1 or 0.5 only, so pixels stay square. Sizes below are in final px. */
    private readonly art: 1 | 0.5 = 1,
  ) {
    super(scene, x, y);
    this.setScale(art);
    this.kind = name;
    this.spec = PATCHES[name];
    const rows = this.spec.rows;
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < 3; c++) {
        const img = scene.add.image(0, 0, this.spec.key, patchFrame(name, c, r)).setOrigin(0, 0);
        this.parts.push(img);
        this.add(img);
      }
    }
    this.minW = this.spec.cols[0][1] + this.spec.cols[2][1];
    this.minH = rows.length === 1 ? rows[0][1] : rows[0][1] + rows[2]![1];
    this.resize(w, h);
  }

  get patchName(): PatchName {
    return this.kind;
  }

  resize(w: number, h: number): this {
    const { cols, rows } = this.spec;
    const W = Math.max(w / this.art, this.minW);
    const H = rows.length === 1 ? rows[0][1] : Math.max(h / this.art, this.minH);
    if (this.sized && W === this.width && H === this.height) return this;
    this.sized = true;
    const cw = [cols[0][1], W - cols[0][1] - cols[2][1], cols[2][1]];
    const rh = rows.length === 1 ? [rows[0][1]] : [rows[0][1], H - rows[0][1] - rows[2]![1], rows[2]![1]];
    let y = 0;
    for (let r = 0; r < rh.length; r++) {
      let x = 0;
      for (let c = 0; c < 3; c++) {
        const img = this.parts[r * 3 + c]!;
        img.setPosition(x, y).setDisplaySize(cw[c]!, rh[r]!);
        x += cw[c]!;
      }
      y += rh[r]!;
    }
    this.setSize(W, H);
    return this;
  }

  /** Final on-screen size. */
  get outW(): number {
    return this.width * this.art;
  }
  get outH(): number {
    return this.height * this.art;
  }
}
