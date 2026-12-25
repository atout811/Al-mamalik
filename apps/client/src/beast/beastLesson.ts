/** Sanad's card, the hand and the ring over the lesson's fight; the steps themselves are in `lessonCourse.ts`. */
import type Phaser from 'phaser';
import type { BeastFight } from '@mamalik/shared';
import { hasCharacterArt, loadCharacterArt } from '../formation/characterArt.ts';
import { drawFighterToken } from '../formation/fighterToken.ts';
import type { Point } from '../replayV6/ranksLayout.ts';
import type { ReplayLive } from '../replayV6/ReplaySceneRanks.ts';
import { guideHand } from '../ui/kit/guideSpot.ts';
import { COLORS, kitText, setKitText, WORLD } from '../ui/kit/index.ts';
import { BAND, BeastControls } from './beastControls.ts';
import { LessonCourse } from './lessonCourse.ts';

const HEIGHT = 86;
/** What the band gives to Sanad; the rest of his card lies over the empty foot of the field. */
const EXTRA = 54;

export class BeastLesson extends BeastControls {
  override readonly controls: number = BAND + EXTRA;
  private readonly course: LessonCourse;
  private onScreen: (p: Point) => Point = (p) => p;
  private ring!: Phaser.GameObjects.Graphics;
  private hand!: Phaser.GameObjects.Container;
  private say!: Phaser.GameObjects.Text;
  private side!: Phaser.GameObjects.Text;
  private room = 0;

  constructor(
    fight: BeastFight,
    card: ConstructorParameters<typeof BeastControls>[1],
    private readonly onDone: () => void,
  ) {
    super(fight, card);
    this.course = new LessonCourse(fight);
  }

  override advance(tick: number): boolean {
    while (this.fight.tick < tick) {
      this.fight.step();
      this.course.follow();
    }
    return false;
  }

  override title() {
    return 'تدريب';
  }

  override create(at: Parameters<ReplayLive['create']>[0]) {
    const { scene } = at;
    const band = { y: at.band.y + EXTRA, w: at.band.w, h: BAND };
    super.create({ ...at, band });
    this.onScreen = at.onScreen;
    this.ring = scene.add.graphics().setDepth(40);
    const x = 8;
    const w = band.w - 16;
    const y = band.y - HEIGHT - 4;
    const paper = scene.add.graphics();
    paper.fillStyle(0xfff3cc, 0.98).fillRoundedRect(0, 0, w, HEIGHT, 14);
    paper.lineStyle(2.5, 0xc99a2e, 1).strokeRoundedRect(0, 0, w, HEIGHT, 14);
    const sideW = 70;
    paper.fillStyle(0x39291e, 1).fillRoundedRect(8, 20, sideW, 46, 8);
    paper.lineStyle(1.4, 0xa9824e, 1).strokeRoundedRect(8, 20, sideW, 46, 8);
    let face = this.face(scene, w);
    this.room = w - 70 - sideW - 18;
    this.say = kitText(scene, w - 70, HEIGHT / 2, '', { size: 15, bold: true, width: this.room }).setOrigin(
      1,
      0.5,
    );
    this.side = kitText(scene, 8 + sideW / 2, 43, 'تخطّي', {
      size: 15,
      bold: true,
      color: COLORS.cream,
      align: 'center',
    }).setOrigin(0.5);
    const press = scene.add
      .zone(0, 0, sideW + 16, HEIGHT)
      .setOrigin(0, 0)
      .setInteractive({ useHandCursor: true })
      .on('pointerup', () => this.onDone());
    const card = scene.add.container(x, y, [paper, face, this.say, this.side, press]).setDepth(42);
    if (!hasCharacterArt(scene, 'shieldbearer')) {
      // The battle does not carry the portraits: Sanad's comes in after the card.
      loadCharacterArt(scene);
      scene.load.once('complete', () => {
        if (!hasCharacterArt(scene, 'shieldbearer')) return;
        face.destroy();
        face = this.face(scene, w);
        card.add(face);
      });
      scene.load.start();
    }
    this.hand = guideHand(scene, 1.1).setDepth(45).setVisible(false);
  }

  private face(scene: Phaser.Scene, w: number) {
    return drawFighterToken(scene, 'shieldbearer', 1, { r: 19, badge: false }).setPosition(w - 34, 48);
  }

  override draw(m: Parameters<ReplayLive['draw']>[0]) {
    super.draw(m);
    const { course } = this;
    if (this.say.getData('t') !== course.text) {
      this.say.setData('t', course.text).setScale(1);
      setKitText(this.say, course.text);
      if (this.say.height > HEIGHT - 12) this.say.setScale((HEIGHT - 12) / this.say.height);
      setKitText(this.side, course.step === 'end' ? 'جاهز' : 'تخطّي');
    }
    const g = this.ring.clear();
    const now = performance.now();
    const beat = m.still ? 0 : Math.sin(now / 160) * 3;
    if (course.mark) {
      const { x, y } = this.onScreen(course.mark);
      g.lineStyle(7, WORLD.ink, 0.6).strokeCircle(x, y, 30 + beat);
      g.lineStyle(4, 0xffd54a, 1).strokeCircle(x, y, 30 + beat);
    }
    const way = course.hand();
    this.hand.setVisible(!!way);
    if (!way) return;
    const { squad, button } = way.from;
    const from = button ? this.buttons[squad]?.root : this.fight.view()[squad];
    if (!from) return;
    const start = button ? { x: from.x, y: from.y } : this.onScreen(from);
    const end = way.to ? this.onScreen(way.to) : { x: start.x + 4, y: start.y + 9 };
    // Press, slide, lift, and again; standing still it rests half way.
    const t = m.still ? 0.5 : (now % 1900) / 1900;
    const slide = way.to ? Math.min(1, Math.max(0, (t - 0.18) / 0.5)) : Math.abs(Math.sin(t * Math.PI * 2));
    const ease = slide * slide * (3 - 2 * slide);
    this.hand
      .setPosition(start.x + (end.x - start.x) * ease, start.y + (end.y - start.y) * ease)
      .setAlpha(way.to && !m.still ? Math.min(1, (1 - t) * 6) : 1);
  }
}
