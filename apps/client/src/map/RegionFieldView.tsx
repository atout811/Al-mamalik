import { useEffect, useRef } from 'react';
import type Phaser from 'phaser';
import {
  DEFAULT_REGION_FIELD_ORDERS,
  FIELD_POSITIONS,
  FIELD_POSTS,
  FIELD_STANCES,
  fieldDeployment,
  fieldFort,
  REGION_FIELD,
  TERRAINS,
  UNIT_IDS,
  UNITS,
  unitTotal,
  type FieldPosition,
  type FieldStance,
  type RegionFieldOrders,
  type UnitCounts,
  type UnitId,
} from '@mamalik/shared';
import { api, type MapRegion } from '../api.ts';
import { errorMessage } from '../format.ts';
import type { KingdomState } from '../useKingdom.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { AtlasScene } from '../ui/AtlasScene.ts';
import { pigment as p, textOnMap } from '../ui/sceneArt.ts';

const WIDTH = 360;
const HEIGHT = 496;
const NO_UNITS: UnitCounts = {};
const number = new Intl.NumberFormat('ar-EG');
const stances: Record<FieldStance, string> = { hold: 'صمود', delay: 'أخّر وانسحب', ambush: 'كمين' };
const stanceHint: Record<FieldStance, string> = {
  hold: 'الحامية بتحارب لآخر جندي',
  delay: 'الناجين بيرجعوا للعاصمة',
  ambush: 'الحامية مستخبية وبتضرب الأول',
};
const ground = {
  road: 0x9e7950,
  hill: 0x967549,
  bridge: 0x73605b,
  ford: 0x54796e,
  forest_edge: 0x486044,
  mountain_pass: 0x776c65,
  camp: 0x775039,
};
const point = (col: number, row: number) => ({ x: 65 + (col - 4) * 21, y: 103 + (row - 4) * 14 });
type PostId = FieldPosition['id'];

interface Model {
  region: MapRegion;
  editable: boolean;
  stationed: UnitCounts;
  saved: RegionFieldOrders;
  fortLevel: number;
  close: () => void;
  save: (orders: RegionFieldOrders) => Promise<string>;
}

type Hit = {
  x: number;
  y: number;
  w: number;
  h: number;
  act: () => void;
  unit?: UnitId;
  post?: PostId;
};

class FieldScene extends AtlasScene {
  protected override fixedViewport = true;
  private art!: Phaser.GameObjects.Graphics;
  private labels: Phaser.GameObjects.Text[] = [];
  private hits: Hit[] = [];
  private draft: RegionFieldOrders;
  private source: PostId = 'camp';
  private selected: UnitId | null = null;
  private dragToken: Phaser.GameObjects.Container | null = null;
  private moveAll = false;
  private busy = false;
  private status = '';
  private threshold: number = REGION_FIELD.fallbackLossPct.default;

  constructor(
    host: HTMLDivElement,
    dpr: number,
    private model: Model,
  ) {
    super(host, dpr, WIDTH, HEIGHT, WIDTH, HEIGHT);
    this.draft = model.saved;
    this.threshold = model.saved.fallbackLossPct ?? this.threshold;
  }

  refresh(model: Model) {
    const changed =
      model.region !== this.model.region ||
      model.editable !== this.model.editable ||
      model.stationed !== this.model.stationed ||
      model.fortLevel !== this.model.fortLevel;
    this.model = model;
    if (changed && this.ready) this.draw();
  }

  protected paint() {
    this.art = this.add.graphics();
    this.draw();
  }

  private text(x: number, y: number, label: string, size = 13, color = p.cream) {
    this.labels.push(textOnMap(this, x, y, label, size, color));
  }

  private tile(x: number, y: number, w: number, h: number, color: number, marked = false) {
    this.art.fillStyle(color).fillRoundedRect(x - w / 2, y - h / 2, w, h, 7);
    this.art
      .lineStyle(marked ? 2 : 1, marked ? p.sun : p.gold, 0.88)
      .strokeRoundedRect(x - w / 2, y - h / 2, w, h, 7);
  }

  private control(x: number, y: number, w: number, label: string, act: () => void, marked = false) {
    this.tile(x, y, w, 44, marked ? p.tile : p.ink, marked);
    this.text(x, y, label);
    this.hits.push({ x, y, w, h: 44, act });
  }

  private get deployment() {
    return fieldDeployment(this.model.region.terrain, this.model.stationed, this.draft);
  }

  private draw() {
    const g = this.art;
    this.labels.forEach((label) => label.destroy());
    this.labels = [];
    this.hits = [];
    g.clear();
    g.fillStyle(p.night).fillRect(0, 0, WIDTH, HEIGHT);
    const { region, editable, fortLevel } = this.model;
    const deployment = this.deployment;
    const source = deployment.find((post) => post.id === this.source);
    this.control(33, 29, 50, 'رجوع', this.model.close);
    this.text(200, 20, region.name, 18);
    const terrainName = TERRAINS[region.terrain].nameAr;
    this.text(200, 43, fortLevel ? `${terrainName} · حصن ${number.format(fortLevel)}` : terrainName);

    this.tile(180, 170, 344, 222, 0x53462e);
    this.paintGround(region.terrain);
    this.text(180, 70, 'شمال', 11);
    this.text(72, 267, 'جنوب', 11);
    const camp = point(FIELD_POSTS.camp.col, FIELD_POSTS.camp.row);
    for (const post of deployment) {
      const { x, y } = point(post.col, post.row);
      g.lineStyle(6, 0xa2794e, 0.5).lineBetween(x, y, camp.x, camp.y);
    }
    for (const piece of fieldFort(region.terrain, fortLevel)) {
      const { x, y } = point(piece.col, piece.row);
      g.fillStyle(piece.kind === 'moat' ? 0x527a78 : p.gold, 0.72).fillRect(x - 5, y - 3, 10, 6);
    }
    for (const post of deployment) {
      const { x, y } = point(post.col, post.row);
      const active = post.id === this.source;
      this.tile(x, y, 101, 44, ground[post.kind], active);
      const suffix =
        post.kind === 'road'
          ? post.id === 'west'
            ? ' الغربي'
            : post.id === 'east'
              ? ' الشرقي'
              : ' الجنوبي'
          : '';
      this.text(x, y - (editable ? 8 : 0), FIELD_POSITIONS[post.kind].nameAr + suffix, 12);
      if (editable) this.text(x, y + 10, number.format(unitTotal(post.units)), 12);
      this.hits.push({ x, y, w: 101, h: 44, post: post.id, act: () => this.choosePost(post.id) });
    }
    this.text(
      180,
      296,
      this.status || (source ? FIELD_POSITIONS[source.kind].effectAr || 'طريق مفتوح' : ''),
      13,
    );

    if (!editable) {
      this.text(180, 351, 'اضغط على موقع عشان تشوف ميزته');
      if (fortLevel) this.text(180, 381, 'الحصن بيوقف الجيوش المعادية على الطريق');
      return;
    }
    const units = UNIT_IDS.filter((unit) => (source?.units[unit] ?? 0) > 0);
    for (const [i, unit] of units.entries()) {
      const x = 308 - (i % 4) * 85;
      const y = 327 + Math.floor(i / 4) * 44;
      this.tile(x, y, 82, 44, p.ink, this.selected === unit);
      this.text(x, y - 8, UNITS[unit].nameAr, 12);
      this.text(x, y + 10, number.format(source?.units[unit] ?? 0), 12);
      this.hits.push({
        x,
        y,
        w: 82,
        h: 44,
        unit,
        act: () => {
          this.selected = unit;
          this.draw();
        },
      });
    }
    if (units.length === 0) this.text(180, 332, 'مفيش جنود في الموقع ده');
    const available = FIELD_STANCES.filter(
      (stance) => stance !== 'ambush' || region.terrain === REGION_FIELD.ambushTerrain,
    );
    this.control(300, 423, 96, stances.hold, () => this.setStance('hold'), this.draft.stance === 'hold');
    this.control(192, 423, 112, stances.delay, () => this.setStance('delay'), this.draft.stance === 'delay');
    if (available.includes('ambush'))
      this.control(
        77,
        423,
        102,
        stances.ambush,
        () => this.setStance('ambush'),
        this.draft.stance === 'ambush',
      );
    if (this.draft.stance === 'delay') {
      this.control(136, 467, 44, '−', () => this.adjustLoss(-1));
      this.text(187, 467, `${number.format(this.threshold)}٪`, 15);
      this.control(237, 467, 44, '+', () => this.adjustLoss(1));
    } else {
      this.text(181, 467, stanceHint[this.draft.stance], 11);
    }
    this.control(56, 467, 82, this.busy ? 'بيحفظ…' : 'احفظ', () => void this.save(), true);
    this.control(308, 467, 78, this.moveAll ? 'الكل' : `${number.format(REGION_FIELD.moveSize)} جنود`, () => {
      this.moveAll = !this.moveAll;
      this.draw();
    });
    const hint = this.selected
      ? 'اختار موقع للفرقة'
      : this.draft.stance === 'delay'
        ? stanceHint.delay
        : 'اضغط مطوّل واسحب الفرقة لموقع';
    this.text(180, 395, hint, 11);
  }

  private paintGround(terrain: MapRegion['terrain']) {
    const g = this.art;
    for (let i = 0; i < 22; i++) {
      const x = 23 + ((i * 67) % 310);
      const y = 80 + ((i * 43) % 184);
      g.fillStyle(0x8a7751, 0.52).fillEllipse(x, y, 20 + (i % 4) * 5, 4);
    }
    if (terrain === 'river') {
      g.lineStyle(19, 0x517b7a, 0.65).lineBetween(20, 253, 325, 129);
      g.lineStyle(3, 0x9fb4a2, 0.4).lineBetween(24, 253, 326, 131);
    } else if (terrain === 'forest' || terrain === 'mountain') {
      const color = terrain === 'forest' ? 0x364733 : 0x817365;
      for (let i = 0; i < 18; i++) {
        const x = 28 + ((i * 59) % 295);
        const y = 116 + ((i * 37) % 154);
        g.fillStyle(color, 0.75).fillTriangle(x - 8, y, x + 10, y, x + 1, y - 18);
      }
    }
  }

  private hit(x: number, y: number) {
    return this.hits.find((hit) => Math.abs(x - hit.x) <= hit.w / 2 && Math.abs(y - hit.y) <= hit.h / 2);
  }

  protected tap(x: number, y: number) {
    if (!this.busy) this.hit(x, y)?.act();
  }

  protected override holdBegin(x: number, y: number) {
    const unit = this.hit(x, y)?.unit;
    if (this.busy || !unit) return false;
    this.selected = unit;
    this.draw();
    const disc = this.add.rectangle(0, 0, 84, 39, p.tile).setStrokeStyle(2, p.sun);
    this.dragToken = this.add
      .container(x, y, [disc, textOnMap(this, 0, 0, UNITS[unit].nameAr, 12)])
      .setDepth(9);
    return true;
  }

  protected override holdMove(x: number, y: number) {
    this.dragToken?.setPosition(x, y);
  }

  protected override holdEnd(x: number, y: number, cancelled: boolean) {
    const target = cancelled ? undefined : this.hit(x, y)?.post;
    this.dragToken?.destroy();
    this.dragToken = null;
    if (target) this.choosePost(target);
    else {
      this.selected = null;
      this.draw();
    }
  }

  private choosePost(target: PostId) {
    if (target !== this.source && this.selected) {
      const unit = this.selected;
      const deployment = this.deployment;
      const placements: Record<string, UnitCounts> = Object.fromEntries(
        deployment.filter((post) => post.id !== 'camp').map((post) => [post.id, post.units]),
      );
      const available = deployment.find((post) => post.id === this.source)?.units[unit] ?? 0;
      const take = this.moveAll ? available : Math.min(REGION_FIELD.moveSize, available);
      if (this.source !== 'camp')
        placements[this.source] = { ...placements[this.source], [unit]: available - take };
      if (target !== 'camp')
        placements[target] = { ...placements[target], [unit]: (placements[target]?.[unit] ?? 0) + take };
      this.draft = { ...this.draft, placements };
      this.status = '';
    } else this.source = target;
    this.selected = null;
    this.draw();
  }

  private setStance(stance: FieldStance) {
    this.draft = {
      stance,
      placements: this.draft.placements,
      ...(stance === 'delay' ? { fallbackLossPct: this.threshold } : {}),
    };
    this.status = '';
    this.draw();
  }

  private adjustLoss(direction: number) {
    const { min, max, step } = REGION_FIELD.fallbackLossPct;
    this.threshold = Math.min(max, Math.max(min, this.threshold + direction * step));
    this.setStance('delay');
  }

  private async save() {
    this.busy = true;
    this.status = '';
    this.draw();
    const placements = Object.fromEntries(
      this.deployment
        .filter((post) => post.id !== 'camp' && unitTotal(post.units) > 0)
        .map((post) => [
          post.id,
          Object.fromEntries(Object.entries(post.units).filter(([, count]) => count > 0)),
        ]),
    );
    this.draft = { ...this.draft, placements };
    this.status = await this.model.save(this.draft);
    this.busy = false;
    if (this.ready) this.draw();
  }
}

export function RegionFieldView({
  region,
  state,
  onClose,
}: {
  region: MapRegion;
  state: KingdomState;
  onClose: () => void;
}) {
  const scene = useRef<FieldScene>(null);
  const { kingdom, run } = state;
  const own = kingdom?.regions.find((r) => r.id === region.id);
  const army = kingdom?.armies.find((a) => a.regionId === region.id && a.status === 'stationed');
  const ownFort = kingdom?.buildings.find((b) => b.regionId === region.id && b.type === 'fort');
  const model: Model = {
    region,
    editable: !!own,
    stationed: own ? (army?.units ?? NO_UNITS) : NO_UNITS,
    saved: own?.fieldOrders ?? DEFAULT_REGION_FIELD_ORDERS,
    fortLevel: own ? (ownFort?.level ?? 0) : (region.fortLevel ?? 0),
    close: onClose,
    save: async (orders) => {
      if (!kingdom) return '';
      let message = 'أوامر الميدان اتحفظت';
      await run(async () => {
        try {
          return await api.setRegionField(kingdom.id, region.id, orders);
        } catch (err) {
          message = errorMessage(err);
          throw err;
        }
      });
      return message;
    },
  };
  useEffect(() => {
    scene.current?.refresh(model);
  });
  return (
    <div className="region-field-view">
      <AtlasCanvas
        sceneRef={scene}
        label={`ميدان ${region.name}`}
        makeScene={(host, dpr) => new FieldScene(host, dpr, model)}
      />
    </div>
  );
}
