import Phaser from 'phaser';
import { loadTsAssets } from '../ui/tsAssets.ts';
import { COLORS, Patch, kitText, prepareKit, setKitText, UI_GAME_CONFIG } from '../ui/kit/index.ts';
import { arDigits } from '../digits.ts';
import { simulate, forestCover } from '../../../../packages/shared/src/duel/sim.ts';
import { dt, type Duel, type Squad, type Terrain } from './model.ts';
import {
  formation,
  enemyFlanks,
  positionOpponent,
  type Flank,
} from '../../../../packages/shared/src/duel/plan.ts';
import { Figures, preloadFigures } from './figures.ts';
import { placement } from './placement.ts';
import { drawField, preloadField } from './field.ts';

const names = {
  levy: 'الحشد',
  spearman: 'الرماحة',
  swordsman: 'السيوف',
  archer: 'الرماة',
  healer: 'المسعفين',
  cavalry: 'الفرسان',
  catapult: 'المنجنيق',
};
const seed = 42;
const lands: Terrain[] = ['plain', 'river', 'forest', 'mountain'];
const titles = { plain: 'السهل', river: 'النهر', forest: 'الغابة', mountain: 'الجبل' };
const tips = {
  plain: 'أرض مفتوحة · مفيش حماية طبيعية',
  river: `${arDigits(3)} كباري · الزحمة ممكن تغيّر طريق الفرسان`,
  forest: 'الشجر بينصّف ضرر السهام وبيزوّد مدى الرماة',
  mountain: `${arDigits(3)} ممرات · غيّر الخصم لتجربة رماة المرتفع`,
};
const watch = {
  plain: 'مين وصل للصف الخلفي؟',
  river: 'مين سيطر على المعابر؟',
  forest: 'راقب الرماة عند الشجر',
  mountain: 'راقب الزحمة في الممر الأوسط',
};
const query = new URLSearchParams(location.search);
const top = 86;
const scale = 0.6;
class Practice extends Phaser.Scene {
  private terrain: Terrain = lands.find((t) => query.has(t) || query.get('terrain') === t) ?? 'river';
  private flank: Flank = 'left';
  private tabs!: Phaser.GameObjects.Container;
  private heading!: Phaser.GameObjects.Text;
  private plan = formation();
  private field!: Phaser.GameObjects.Container;
  private marker!: Phaser.GameObjects.Graphics;
  private figures!: Figures;
  private hint!: Phaser.GameObjects.Text;
  private status!: Phaser.GameObjects.Text;
  private labels: Phaser.GameObjects.Text[] = [];
  private drag: Squad | undefined;
  private grab = { x: 0, y: 0 };
  private log: Duel | undefined;
  private ms = 0;
  private speed = 1;
  private paused = false;
  private done = false;
  private lastSecond = -1;
  private watched = 5;
  private firstHit: { ms: number; text: string; target: string } | undefined;
  private previousContact:
    { terrain: Terrain; flank: Flank; id: number; target: string; ms: number } | undefined;
  preload() {
    loadTsAssets(this, { groups: ['ui'] });
    this.load.setPath('');
    preloadField(this);
    this.load.setPath('');
    preloadFigures(this);
  }
  create() {
    this.cameras.main.setZoom(2).centerOn(180, 340);
    prepareKit(this);
    const layer = () => this.add.container(0, top).setScale(scale);
    this.field = layer();
    this.marker = this.add.graphics().setPosition(0, top).setScale(scale);
    this.figures = new Figures(this, layer());
    const panel = (y: number, h: number) => this.add.existing(new Patch(this, 'paper', 0, y, 360, h, 0.5));
    panel(0, top);
    panel(566, 114);
    const label = (x: number, y: number, t: string, size: number, color: string = COLORS.ink) =>
      kitText(this, x, y, t, { size, color, bold: true, align: 'center' });
    this.heading = label(180, 23, '', 20);
    this.tabs = this.add.container();
    for (const [i, land] of lands.entries()) {
      const x = 306 - i * 84;
      const tab = label(x, 26, titles[land], 16);
      const zone = this.add.zone(x, 25, 82, 46).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => {
        if (this.drag || this.log) return;
        this.terrain = land;
        this.prepare();
      });
      this.tabs.add([tab, zone]);
    }
    this.status = label(180, 58, '', 14);
    this.hint = label(180, 593, '', 15);
    for (const [i, x] of [63, 174, 291].entries()) {
      const w = i === 2 ? 122 : 104;
      this.add.existing(new Patch(this, i === 2 ? 'btnRed' : 'btnBlue', x - w / 2, 610, w, 55, 0.5));
      this.labels.push(label(x, 634, '', 15, COLORS.cream).setStroke('#251a14', 3));
      this.add
        .zone(x, 637, w, 54)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => this.button(i));
    }
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.log || this.drag) return;
      const { x, y } = this.point(p);
      if (y < 445 || y > 800) return;
      this.drag = this.plan
        .filter((s) => !s.side)
        .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
      if (!this.drag || Math.hypot(this.drag.x - x, this.drag.y - y) > 46) {
        this.drag = undefined;
        return;
      }
      this.grab = { x, y };
      this.move(p);
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.drag) this.move(p);
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!this.drag) return;
      const { x, y, kind } = this.destination(this.drag, p);
      if (kind !== 'home' && kind !== 'blocked') {
        this.watched = this.drag.id;
        Object.assign(this.drag, { x, y });
      }
      this.cancel();
    });
    this.input.on('pointerupoutside', () => this.cancel());
    this.game.events.on('blur', () => this.cancel());
    this.prepare();
  }
  private point(p: Phaser.Input.Pointer) {
    const v = this.cameras.main.getWorldPoint(p.x, p.y);
    return { x: Math.round(v.x / scale), y: Math.round((v.y - top) / scale) };
  }
  private destination(s: Squad, p: Phaser.Input.Pointer) {
    const pixelsPerUnit = (this.scale.displaySize.width / 360) * scale;
    return placement(this.plan, s, this.terrain, this.grab, this.point(p), pixelsPerUnit);
  }
  private move(p: Phaser.Input.Pointer) {
    const s = this.drag;
    if (!s) return;
    const goal = this.destination(s, p);
    const { x, y } = goal;
    const ok = goal.kind !== 'blocked';
    this.marker
      .clear()
      .fillStyle(0x227aca, 0.16)
      .fillRect(0, 475, 600, 325)
      .lineStyle(4, ok ? 0xffed82 : 0xa62e24)
      .strokeCircle(Phaser.Math.Clamp(x, 30, 570), Phaser.Math.Clamp(y, 30, 770), 32);
    let detail = names[s.unit] + ' · ' + s.size;
    if (goal.kind === 'move') {
      this.marker.lineStyle(3, 0xffed82, 0.85);
      if (goal.column !== undefined) this.marker.lineBetween(x, goal.gate === undefined ? 490 : 400, x, 770);
      if (goal.row !== undefined) this.marker.lineBetween(30, y, 570, y);
      if (goal.gate !== undefined)
        detail = names[s.unit] + ' · قدّام الممر ' + ['الشمال', 'الأوسط', 'اليمين'][goal.gate];
      else if (goal.row !== undefined) detail = names[s.unit] + ' · على نفس الصف';
    }
    if (this.terrain === 'forest') {
      const cover = forestCover({ ...s, x, y });
      detail =
        names[s.unit] +
        ' · ' +
        (!cover ? 'خارج الغطاء' : s.unit === 'archer' ? 'حماية ومدى أطول' : 'نص ضرر السهام');
    }
    if (goal.kind === 'home') detail = names[s.unit] + ' · مكانها ثابت';
    setKitText(this.hint, ok ? detail : 'اختار مكان فاضي في نصّك');
    this.showPlan(ok ? { ...s, x, y } : undefined);
  }
  private showPlan(ghost?: Squad) {
    this.figures.draw(this.plan.map((s) => ({ ...(ghost?.id === s.id ? ghost : s), action: 'idle' })));
  }
  private cancel() {
    if (!this.drag) return;
    this.drag = undefined;
    this.marker.clear();
    this.showPlan();
    this.prompt();
  }
  private prompt() {
    setKitText(this.hint, 'اسحب الأزرق · الخطوط بتوضّح المحاذاة');
  }
  private controls(...texts: string[]) {
    this.labels.forEach((l, i) => setKitText(l, texts[i] ?? ''));
  }
  private prepare() {
    this.log = undefined;
    this.done = false;
    this.figures.reset();
    this.field.removeAll(true);
    drawField(this, this.field, this.terrain);
    this.showPlan();
    this.prompt();
    this.heading.setVisible(false);
    this.tabs.setVisible(true);
    lands.forEach((land, i) => {
      const tab = this.tabs.getAt(i * 2) as Phaser.GameObjects.Text;
      tab.setColor(land === this.terrain ? COLORS.bad : COLORS.ink);
      setKitText(tab, land === this.terrain ? '◆ ' + titles[land] : titles[land]);
    });
    setKitText(
      this.status,
      this.terrain === 'mountain' && this.flank === 'rear'
        ? `رماة الأحمر بدأوا فوق · ضررهم أعلى ${arDigits(20)}\u066a`
        : tips[this.terrain],
    );
    this.controls('رجّع فرقك', 'غيّر الخصم', 'ابدأ المعركة');
  }
  private play() {
    this.tabs.setVisible(false);
    this.heading.setVisible(true);
    setKitText(this.heading, 'مناورات الممالك · ' + titles[this.terrain]);
    const replay = !!this.log;
    this.log ??= simulate(this.plan, this.terrain, seed);
    if (!replay) this.firstHit = undefined;
    if (!replay)
      for (const frame of this.log.frames) {
        const actor = frame.units.find((s) => s.id === this.watched);
        const target = frame.units.find((s) => s.id === actor?.target);
        if (actor?.action !== 'strike' || !target) continue;
        const prev = this.previousContact;
        const hit = names[target.unit];
        let text = names[actor.unit] + (actor.unit === 'healer' ? ' ساعدوا ' : ' هاجموا ') + hit;
        if (prev && prev.terrain === this.terrain && prev.flank === this.flank && prev.id === actor.id) {
          if (prev.target !== hit) text = 'أول هدف ' + hit + ' · سابقًا ' + prev.target;
          else if (Math.abs(frame.ms - prev.ms) >= 1000)
            text =
              'نفس الهدف · ' +
              (frame.ms < prev.ms ? 'أسرع' : 'أبطأ') +
              ' بـ ' +
              (Math.abs(frame.ms - prev.ms) / 1000).toFixed(1) +
              ' ث';
        }
        this.firstHit = { ms: frame.ms, text, target: hit };
        break;
      }
    this.figures.reset();
    this.ms = 0;
    this.lastSecond = -1;
    this.speed = 1;
    this.paused = false;
    this.done = false;
    this.controls('تعديل', `سرعة ×${arDigits(1)}`, 'وقّف مؤقتًا');
    setKitText(this.hint, 'راقب أول اشتباك بين الجيشين');
  }
  private button(i: number) {
    if (this.drag) return;
    if (!this.log) {
      if (i === 2) return this.play();
      if (i === 0) {
        this.plan = formation();
        this.watched = 5;
      } else {
        this.flank = enemyFlanks[(enemyFlanks.indexOf(this.flank) + 1) % enemyFlanks.length] ?? 'left';
      }
      positionOpponent(this.plan, this.flank);
      return this.prepare();
    }
    if (i === 0) return this.prepare();
    if (this.done) {
      if (i === 1) return this.play();
      if (i === 2) this.terrain = lands[(lands.indexOf(this.terrain) + 1) % lands.length] ?? 'river';
      return this.prepare();
    }
    if (i === 1) this.speed = this.speed === 4 ? 1 : this.speed * 2;
    else this.paused = !this.paused;
    this.controls('تعديل', 'سرعة ×' + this.speed, this.paused ? 'كمّل' : 'وقّف مؤقتًا');
  }
  override update(_time: number, delta: number) {
    if (!this.log || this.paused || this.done) return;
    const { frames, winner } = this.log;
    const end = frames[frames.length - 1];
    if (!end) return;
    this.ms = Math.min(end.ms + 900, this.ms + delta * this.speed);
    const i = Math.floor(this.ms / dt);
    const f = frames[i] ?? end,
      next = frames[i + 1];
    const t = (this.ms - f.ms) / dt;
    this.figures.draw(
      f.units.map((s, j) => {
        const b = next?.units[j];
        return b && b.id === s.id ? { ...s, x: s.x + (b.x - s.x) * t, y: s.y + (b.y - s.y) * t } : s;
      }),
      this.ms,
      frames,
    );
    const second = Math.floor(Math.min(this.ms, end.ms) / 1000);
    this.done = this.ms >= end.ms + 900;
    if (second !== this.lastSecond || this.done) {
      this.lastSecond = second;
      const sum = (side: number) => f.units.reduce((n, s) => n + (s.side === side ? s.size : 0), 0);
      setKitText(this.status, 'الأزرق ' + sum(0) + '    ·    ' + second + ' ث    ·    الأحمر ' + sum(1));
      if (this.firstHit && this.ms >= this.firstHit.ms && this.ms < this.firstHit.ms + 6000) {
        setKitText(this.hint, this.firstHit.text);
        this.previousContact = {
          terrain: this.terrain,
          flank: this.flank,
          id: this.watched,
          target: this.firstHit.target,
          ms: this.firstHit.ms,
        };
      } else if (second > 2) setKitText(this.hint, watch[this.terrain]);
    }
    if (this.done) {
      const won = winner === 0 ? 'الأزرق فاز' : 'الأحمر فاز';
      const medics = end.units.some((s) => s.side !== winner && s.size > 0 && s.unit === 'healer');
      setKitText(this.hint, winner === null ? 'تعادل' : won + (medics ? ' · باقي الخصم مسعفين بس' : ''));
      this.controls('تعديل', 'شوف تاني', 'الأرض التالية');
    }
  }
}
if (import.meta.env.DEV) {
  await document.fonts.ready;
  new Phaser.Game({
    ...UI_GAME_CONFIG,
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#261c14',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: 720, height: 1360 },
    scene: Practice,
  });
}
