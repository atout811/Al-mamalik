/**
 * Tactical Ranks formation editor scene (Phaser 4): 400×540 vertical battlefield with painted Arabian Dawn
 * arenas, 4 spatial terrain zone overlays, 1–8 draggable/resizable/rotatable squads (up to 100 soldiers),
 * 6 tactical orders (`auto / hold / attack / left / right / protect`), 4 one-tap quick plans, split/disband/
 * reserve controls, optional revealed ruin guardians on the enemy half, and optional Era-2 defender trap
 * placement `(x, y)` on the midfield strip.
 */
import { buffIconKey, loadBuffIcons, type BuffIcon } from '../ui/buffIcons.ts';
import { TRAP_ICON } from '../ui/kitChoices.ts';
import Phaser from 'phaser';
import {
  BATTLE_SIM_RANKS,
  FORMATION_V6,
  LOADOUT_V12,
  V6_UNITS,
  V6_UNIT_NAMES,
  validateTrapPlacementRanks,
  BATTLE_KIT,
  placeKitTrap,
  type KitTrap,
  type CombatRanksTrapPlacement,
  type CountsV6,
  type FormationKind,
  type RanksFormationSquad,
  type RanksCue,
  type RanksOrder,
  type RanksReshapeMode,
  type RuinGuardianSquad,
  type V6Unit,
  type V6xTerrain,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { drawOnTimers, markDirty } from '../ui/gameLife.ts';
import {
  COLORS,
  kitModal,
  kitText,
  kitToast,
  prepareKit,
  setKitText,
  type ToastKind,
} from '../ui/kit/index.ts';
import { guideHand, tapHand } from '../ui/kit/guideSpot.ts';
import { play } from '../ui/sound.ts';
import { loadTsAssets, registerTsAnimations } from '../ui/tsAssets.ts';
import { loadCharacterArt } from './characterArt.ts';
import { countersLine } from './countersText.ts';
import { CUES, planSentence } from './planText.ts';
import { createFieldCanvas, SoldierLayer } from '../replayV6/soldierArt.ts';
import { drawFighterToken } from './fighterToken.ts';
import {
  drawRanksSquad,
  drawTerrainZones,
  drawTrapMarker,
  preloadRanksAssets,
} from '../replayV6/ranksCanvas.ts';
import {
  adjustSquadCount,
  deployFromReserve,
  deployedTotal,
  disbandDraftSquad,
  handleAtPoint,
  refusalText,
  reserveOf,
  reshapeDraftSquad,
  sameDraftV6,
  setSquadCue,
  setSquadOrder,
  setSquadPincer,
  splitDraftSquad,
  squadAtPoint,
  squadDepthRanks,
  squadHandlesRanks,
  squadWidthRanks,
  totalReserveCount,
  type DraftV6,
} from './draftV6.ts';

export type TerrainV6 = V6xTerrain;

const HEADER_H = 50;
const PLANS_H = 38;
const ACTIONS_H = 88;
const NOTE_H = 40;
const FOOTER_H = 58;
const MAX_CONTENT_W = 480;
const GOLD = 0xf2c14e;

/** Seasons with a battle kit: the buff that goes to battle, and the defender's trap in the own frame. */
export interface BoardKit {
  readonly buff: BuffIcon | null;
  /** The attacker's paid preparation, beside the buff. */
  readonly prep?: BuffIcon | null;
  readonly trap: KitTrap | null;
}

export interface FormationSceneRanksOpts {
  readonly kit?: () => BoardKit;
  /** The main button starts a battle at once instead of saving. */
  readonly startLabel?: string;
  readonly onKitTrapMove?: (trap: KitTrap) => void;
  /** Opens the sheet of the defence buff and trap. */
  readonly onOpenKit?: () => void;
  /** Something beside the squads waits to be saved; the words of the save button for it. */
  readonly extraSave?: () => string | null;
  readonly title: string;
  readonly kind: FormationKind;
  readonly terrain: () => V6xTerrain;
  readonly roster: () => CountsV6 | null;
  readonly levels: () => Partial<Record<V6Unit, number>>;
  readonly fortLevel: () => number;
  readonly templateLabel: () => string;
  readonly draft: () => DraftV6;
  readonly saved: () => DraftV6;
  readonly busy: () => boolean;
  readonly note: () => string;
  /** Optional revealed Ruin enemy squads & trap shown on the top half while planning. */
  readonly enemyPreview?: () => {
    readonly squads: readonly RuinGuardianSquad[];
    readonly trap?: CombatRanksTrapPlacement;
  } | null;
  /** Optional Era-2 region defence trap state + placement trigger. */
  readonly trapState?: () => {
    readonly canPlace: boolean;
    readonly current: CombatRanksTrapPlacement | null;
  };
  /**
   * Training battle: Sanad's line replaces the tools, only moving squads is possible, and `focus` says
   * which squad the hand drags where, or that the start button is next.
   */
  readonly coach?: {
    readonly text: () => string;
    readonly focus: () => { squad: number; to: { x: number; y: number } } | 'start';
    readonly onSkip: () => void;
  };
  /** The ready plans, with the "when" row for each squad and the divide-in-two order. Not in the training battle. */
  readonly planner?: {
    readonly plans: readonly { readonly id: string; readonly nameAr: string; readonly hintAr: string }[];
    readonly onPlan: (id: string) => void;
    readonly active: () => string | null;
  };
  readonly onTrapMove?: (x: number, y: number) => void;
  readonly onOpenTrapMenu?: () => void;
  readonly onChange: (d: DraftV6) => void;
  readonly onSave: () => void;
  readonly onSaveAndClose: () => void;
  readonly onTemplates: () => void;
  readonly onPreview: () => void;
  readonly onClose: () => void;
}

type DragState =
  | {
      kind: 'squad';
      index: number;
      mode: RanksReshapeMode;
      startSquad: RanksFormationSquad;
      startFx: number;
      startFy: number;
    }
  | { kind: 'kitTrap' }
  | {
      kind: 'trap';
      startFx: number;
      startFy: number;
    };

export class FormationSceneRanks extends Phaser.Scene {
  private w = 0;
  private h = 0;
  private cx0 = 0;
  private cw = 0;
  private bx = 0;
  private by = 0;
  private bw = 0;
  private bh = 0;

  private arenaImg?: Phaser.GameObjects.Image | undefined;
  private soldiers?: SoldierLayer | undefined;
  private canvasTex?: Phaser.Textures.CanvasTexture | undefined;
  private canvasImg?: Phaser.GameObjects.Image | undefined;
  private ctx?: CanvasRenderingContext2D | undefined;
  private uiNodes: Phaser.GameObjects.GameObject[] = [];
  private saveBg?: Phaser.GameObjects.Graphics | undefined;
  private saveTxt?: Phaser.GameObjects.Text | undefined;
  private saveRect: { x: number; y: number; w: number; h: number } | null = null;

  private draft: DraftV6 = { squads: [] };
  private selected = 0;
  private pickProtect = false;
  private showReserve = false;
  private get actionsH(): number {
    return ACTIONS_H + (this.opts.planner ? 42 : 0);
  }
  private drag: DragState | null = null;
  private modalOpen = false;
  private waiting = true;
  private still = false;

  constructor(
    private readonly opts: FormationSceneRanksOpts,
    private readonly dpr: number,
  ) {
    super('formation-ranks');
  }

  preload() {
    loadTsAssets(this, { groups: ['ui'], factions: ['blue'] });
    if (this.opts.kit) loadBuffIcons(this);
    if (!this.opts.coach) {
      preloadRanksAssets(this);
      return;
    }
    preloadRanksAssets(this, 'plain');
    loadCharacterArt(this);
    // The first battle of a new player on a slow phone: say something while the art arrives.
    const wait = kitText(this, this.scale.width / 2, this.scale.height / 2, 'سند بيجهّز الساحة…', {
      size: Math.round(18 * this.dpr),
      bold: true,
      color: '#f8ecd0',
    }).setOrigin(0.5);
    this.load.once('complete', () => wait.destroy());
  }

  isRenderBusy(): boolean {
    return !!this.sys?.isActive() && (this.tweens.getTweens().length > 0 || this.load.isLoading());
  }

  create() {
    this.still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0).setBackgroundColor(0x211811);
    drawOnTimers(this);
    prepareKit(this);
    registerTsAnimations(this);
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;

    const texKey = 'formation-ranks-canvas';
    const tex = createFieldCanvas(this, texKey);
    if (tex) {
      this.canvasTex = tex;
      this.ctx = tex.getContext();
    }

    this.input.on('pointerdown', this.onDown, this);
    this.input.on('pointermove', this.onMove, this);
    this.input.on('pointerup', this.onUp, this);
    this.input.on('pointerupoutside', this.onUp, this);
    this.input.on('pointercancel', this.onUp, this);
    this.events.once('shutdown', () => {
      this.input.off('pointerdown', this.onDown, this);
      this.input.off('pointermove', this.onMove, this);
      this.input.off('pointerup', this.onUp, this);
      this.input.off('pointerupoutside', this.onUp, this);
      this.input.off('pointercancel', this.onUp, this);
      this.clearUi();
    });

    // `refresh` skips a scene that is not running yet, and it only runs once `create` has returned.
    this.events.once('create', () => this.refresh());
  }

  relayout() {
    if (!this.sys?.isActive()) return;
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    this.refresh();
  }

  refresh() {
    if (!this.sys?.isActive()) return;
    this.waiting = !this.opts.roster();
    this.draft = this.opts.draft();
    if (this.draft.squads.length === 0) this.selected = -1;
    // After a ready plan nothing is selected, so the strip can explain the plan.
    else if (this.selected < 0 && this.opts.planner?.active()) this.selected = -1;
    else if (this.selected < 0 || this.selected >= this.draft.squads.length) this.selected = 0;
    this.rebuildLayout();
    this.redrawField();
    markDirty(this.game);
  }

  refreshSave() {
    this.draft = this.opts.draft();
    this.updateSaveBtn();
    this.redrawField();
    markDirty(this.game);
  }

  toast(text: string, kind: ToastKind = 'info') {
    if (!this.sys?.isActive()) return;
    kitToast(this, text, kind);
    markDirty(this.game);
  }

  requestClose() {
    if (this.modalOpen) return;
    if (
      this.opts.coach ||
      this.opts.startLabel ||
      this.waiting ||
      (sameDraftV6(this.draft, this.opts.saved()) && !this.opts.extraSave?.())
    ) {
      this.opts.onClose();
      return;
    }
    this.modalOpen = true;
    const closeModal = () => {
      this.modalOpen = false;
      markDirty(this.game);
    };
    kitModal(this, {
      title: 'تعديلات مش محفوظة',
      body: 'تحب تحفظ التشكيلة الجديدة قبل ما تقفل؟',
      buttons: [
        {
          label: 'احفظ واقفل',
          color: 'blue',
          onTap: () => {
            closeModal();
            this.opts.onSaveAndClose();
          },
        },
        {
          label: 'اقفل من غير حفظ',
          color: 'red',
          onTap: () => {
            closeModal();
            this.opts.onClose();
          },
        },
        { label: 'استمر', onTap: closeModal },
      ],
    });
    markDirty(this.game);
  }

  private clearUi() {
    for (const n of this.uiNodes) n.destroy();
    this.uiNodes = [];
    this.arenaImg?.destroy();
    this.arenaImg = undefined;
    this.canvasImg?.destroy();
    this.canvasImg = undefined;
    this.saveBg = undefined;
    this.saveTxt = undefined;
    this.saveRect = null;
  }

  private addUi<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.uiNodes.push(obj);
    return obj;
  }

  private chip(
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    opts: {
      active?: boolean;
      disabled?: boolean;
      tone?: 'gold' | 'teal' | 'red' | 'dark';
      onTap: () => void;
    },
  ) {
    const g = this.addUi(this.add.graphics().setDepth(20));
    const fill = opts.disabled
      ? 0x3a2d24
      : opts.active
        ? 0xf2c14e
        : opts.tone === 'red'
          ? 0x7c251c
          : opts.tone === 'teal'
            ? 0x0b5854
            : opts.tone === 'gold'
              ? 0x6e4f1e
              : 0x39291e;
    const stroke = opts.active ? 0xfff0b2 : opts.disabled ? 0x504034 : 0xa9824e;
    g.fillStyle(fill, 1).lineStyle(1.4, stroke, 1);
    g.fillRoundedRect(x, y, w, h, 8).strokeRoundedRect(x, y, w, h, 8);

    const fg = opts.disabled ? '#8c7a6b' : opts.active ? '#2b1808' : '#f8ecd0';
    const txt = this.addUi(
      kitText(this, x + w / 2, y + h / 2, label, { size: 12, bold: true, color: fg, align: 'center' })
        .setOrigin(0.5)
        .setDepth(21),
    );
    if (txt.width > w - 8) txt.setScale((w - 8) / txt.width);

    const hit = this.addUi(
      this.add
        .zone(x + w / 2, y + h / 2, Math.max(36, w), Math.max(36, h))
        .setInteractive({ useHandCursor: !opts.disabled })
        .setDepth(22),
    );
    if (!opts.disabled) {
      hit.on('pointerup', () => {
        if (!this.modalOpen && !this.opts.busy()) opts.onTap();
      });
    }
  }

  private rebuildLayout() {
    this.clearUi();
    this.cw = Math.min(MAX_CONTENT_W, this.w);
    this.cx0 = Math.round((this.w - this.cw) / 2);

    const terrain = this.opts.terrain();
    const spec = BATTLE_SIM_RANKS.terrains[terrain];
    const roster = this.opts.roster();

    // Header chrome
    const bg = this.addUi(this.add.graphics().setDepth(10));
    bg.fillStyle(0x2b2118, 1).fillRect(0, 0, this.w, HEADER_H + PLANS_H);
    bg.fillStyle(0x2b2118, 1).fillRect(
      0,
      this.h - (this.actionsH + NOTE_H + FOOTER_H),
      this.w,
      this.actionsH + NOTE_H + FOOTER_H,
    );
    bg.lineStyle(1, 0x5c422c, 1)
      .lineBetween(0, HEADER_H + PLANS_H, this.w, HEADER_H + PLANS_H)
      .lineBetween(
        0,
        this.h - (this.actionsH + NOTE_H + FOOTER_H),
        this.w,
        this.h - (this.actionsH + NOTE_H + FOOTER_H),
      );

    // Close button (top-left)
    this.chip(this.cx0 + 8, 7, 36, 36, '✕', { onTap: () => this.requestClose() });

    // Terrain info chip (top-right)
    const terrainChipW = 68;
    this.chip(this.cx0 + this.cw - terrainChipW - 8, 7, terrainChipW, 36, spec.nameAr, {
      tone: 'teal',
      onTap: () => {
        const up = spec.up.map((u) => V6_UNIT_NAMES[u].nameAr).join('، ');
        const dn = spec.down.map((u) => V6_UNIT_NAMES[u].nameAr).join('، ');
        const detail = `${spec.nameAr}: ${spec.shortRuleAr}${up ? ` · ▲ ${up}` : ''}${dn ? ` · ▼ ${dn}` : ''}`;
        this.toast(detail, 'info');
      },
    });

    // Title + live count
    const deployed = deployedTotal(this.draft);
    const sqCount = this.draft.squads.length;
    const titleStr = this.opts.title || 'التشكيلة';
    const titleTxt = this.addUi(
      kitText(this, this.cx0 + this.cw / 2, 16, titleStr, {
        size: 15,
        bold: true,
        color: COLORS.cream,
        align: 'center',
      })
        .setOrigin(0.5)
        .setDepth(15),
    );
    const maxTitleW = this.cw - 130;
    if (titleTxt.width > maxTitleW) titleTxt.setScale(maxTitleW / titleTxt.width);

    const subStr = `${arDigits(deployed)}/${arDigits(FORMATION_V6.maxFighters)} جندي · ${arDigits(sqCount)}/${arDigits(FORMATION_V6.maxSquads)} فرق`;
    this.addUi(
      kitText(this, this.cx0 + this.cw / 2, 36, subStr, { size: 11.5, color: '#e8d09e', align: 'center' })
        .setOrigin(0.5)
        .setDepth(15),
    );

    // Row 2: the ready plans + Templates + Preview
    const planY = HEADER_H + 3;
    const rowItems: {
      label: string;
      active?: boolean;
      tone?: 'gold' | 'teal' | 'dark';
      onTap: () => void;
    }[] = [
      ...(this.opts.planner?.plans ?? []).map((p) => ({
        label: p.nameAr,
        active: this.opts.planner?.active() === p.id,
        onTap: () => {
          this.pickProtect = false;
          this.selected = -1;
          play('tap');
          this.opts.planner?.onPlan(p.id);
        },
      })),
      { label: 'قوالب', tone: 'gold', onTap: () => this.opts.onTemplates() },
      { label: 'جرّب', tone: 'teal', onTap: () => this.opts.onPreview() },
    ];
    const gap = 4;
    const padX = 8;
    const chipW = Math.floor((this.cw - padX * 2 - gap * (rowItems.length - 1)) / rowItems.length);
    if (!this.opts.coach)
      rowItems.forEach((it, idx) => {
        const rx = this.cx0 + this.cw - padX - chipW - idx * (chipW + gap);
        this.chip(rx, planY, chipW, 32, it.label, {
          ...(it.active !== undefined ? { active: it.active } : {}),
          ...(it.tone !== undefined ? { tone: it.tone } : {}),
          onTap: it.onTap,
        });
      });

    // Compute board rect keeping exact 400:540 vertical aspect ratio
    const topY = HEADER_H + PLANS_H + 4;
    const bottomY = this.h - (this.actionsH + NOTE_H + FOOTER_H) - 4;
    const availH = Math.max(160, bottomY - topY);
    const availW = this.cw - 12;
    const scale = Math.min(availW / BATTLE_SIM_RANKS.width, availH / BATTLE_SIM_RANKS.height);
    this.bw = Math.round(BATTLE_SIM_RANKS.width * scale);
    this.bh = Math.round(BATTLE_SIM_RANKS.height * scale);
    this.bx = Math.round(this.cx0 + (this.cw - this.bw) / 2);
    this.by = Math.round(topY + (availH - this.bh) / 2);

    const bgKey = `ranks-arena-${terrain}`;
    if (this.textures.exists(bgKey)) {
      this.arenaImg = this.add
        .image(this.bx + this.bw / 2, this.by + this.bh / 2, bgKey)
        .setDisplaySize(this.bw, this.bh)
        .setDepth(1);
    } else {
      const fb = this.addUi(this.add.graphics().setDepth(1));
      fb.fillStyle(0x526b36, 1).fillRect(this.bx, this.by, this.bw, this.bh);
    }

    this.soldiers = new SoldierLayer(
      this,
      { x: this.bx, y: this.by, scale: this.bw / BATTLE_SIM_RANKS.width },
      this.dpr,
      1.5,
    );
    for (const o of this.soldiers.objects) this.addUi(o);
    if (this.canvasTex) {
      this.canvasImg = this.add
        .image(this.bx + this.bw / 2, this.by + this.bh / 2, this.canvasTex.key)
        .setDisplaySize(this.bw, this.bh)
        .setDepth(2);
    }

    const frameG = this.addUi(this.add.graphics().setDepth(3));
    frameG.lineStyle(2, 0x8f6b3a, 1).strokeRect(this.bx, this.by, this.bw, this.bh);

    if (this.waiting) {
      this.addUi(
        kitText(this, this.bx + this.bw / 2, this.by + this.bh / 2, 'بنجهّز التشكيلة…', {
          size: 16,
          bold: true,
          color: COLORS.cream,
          align: 'center',
        })
          .setOrigin(0.5)
          .setDepth(25),
      );
    }

    if (this.opts.coach) {
      this.buildCoach(this.opts.coach);
      return;
    }

    // Bottom Contextual Actions Panel (2 compact rows)
    const actTop = this.h - (this.actionsH + NOTE_H + FOOTER_H) + 5;
    const activeSq = this.selected >= 0 ? this.draft.squads[this.selected] : undefined;

    if (this.showReserve && roster) {
      // Reserve picker strip (tap unit to deploy a squad or reinforce)
      const res = reserveOf(this.draft, roster);
      const unitsWithRes = V6_UNITS.filter((u) => (res[u] ?? 0) > 0);
      if (unitsWithRes.length === 0) {
        this.addUi(
          kitText(this, this.cx0 + this.cw / 2, actTop + 18, 'كل الجنود نزلوا الميدان بالفعل', {
            size: 12,
            color: '#d8c298',
            align: 'center',
          })
            .setOrigin(0.5)
            .setDepth(20),
        );
      } else {
        const uw = Math.min(
          92,
          Math.floor((this.cw - 16 - 4 * (unitsWithRes.length - 1)) / unitsWithRes.length),
        );
        unitsWithRes.forEach((u, idx) => {
          const rx = this.cx0 + this.cw - 8 - uw - idx * (uw + 4);
          this.chip(rx, actTop, uw, 36, `${V6_UNIT_NAMES[u].nameAr} (${arDigits(res[u] ?? 0)})`, {
            tone: 'teal',
            onTap: () => {
              const r = deployFromReserve(this.draft, u, roster, terrain);
              if (!r.ok) {
                this.toast(refusalText(r.reason), 'bad');
                return;
              }
              play('tap');
              this.selected = r.selected ?? this.draft.squads.length - 1;
              this.commitDraft(r.draft);
            },
          });
        });
      }
    } else {
      // Row 1: 6 Tactical Orders for selected squad
      const orders: { label: string; active: boolean; onTap: () => void }[] = [
        {
          label: 'تلقائي',
          active: !!activeSq && !activeSq.order && !activeSq.pincer && !this.pickProtect,
          onTap: () => this.applyOrder(undefined),
        },
        {
          label: 'اثبت',
          active: activeSq?.order === 'hold' && !this.pickProtect,
          onTap: () => this.applyOrder('hold'),
        },
        {
          label: 'هاجم',
          active: activeSq?.order === 'attack' && !this.pickProtect,
          onTap: () => this.applyOrder('attack'),
        },
        {
          label: 'لف ◀',
          active: activeSq?.order === 'left' && !this.pickProtect,
          onTap: () => this.applyOrder('left'),
        },
        {
          label: 'لف ▶',
          active: activeSq?.order === 'right' && !this.pickProtect,
          onTap: () => this.applyOrder('right'),
        },
        ...(this.opts.planner
          ? [
              {
                label: 'كماشة',
                active: !!activeSq?.pincer && !this.pickProtect,
                onTap: () => {
                  if (activeSq && activeSq.count < FORMATION_V6.minSquadSize * 2) {
                    this.toast(refusalText('min_squad'), 'info');
                    return;
                  }
                  if (this.selected < 0) return;
                  this.pickProtect = false;
                  play('tap');
                  this.commitDraft(setSquadPincer(this.draft, this.selected));
                },
              },
            ]
          : []),
        {
          label: 'احمي',
          active: this.pickProtect || (typeof activeSq?.order === 'object' && !!activeSq.order),
          onTap: () => {
            if (!activeSq || this.draft.squads.length < 2) {
              this.toast('محتاج فرقتين على الأقل عشان تحمي فرقة', 'info');
              return;
            }
            this.pickProtect = !this.pickProtect;
            this.rebuildLayout();
            this.redrawField();
          },
        },
      ];
      const ow = Math.floor((this.cw - 16 - 4 * (orders.length - 1)) / orders.length);
      orders.forEach((it, idx) => {
        const rx = this.cx0 + this.cw - 8 - ow - idx * (ow + 4);
        this.chip(rx, actTop, ow, 36, it.label, {
          active: it.active,
          disabled: !activeSq,
          onTap: it.onTap,
        });
      });
    }

    // Row 2: Squad count -5/+5, Split, Disband, Reserve toggle, and optional Trap picker
    if (this.opts.planner) {
      const cw = Math.floor((this.cw - 16 - 4 * (CUES.length - 1)) / CUES.length);
      CUES.forEach((it, idx) => {
        this.chip(this.cx0 + this.cw - 8 - cw - idx * (cw + 4), actTop + 42, cw, 36, it.label, {
          active: !!activeSq && activeSq.cue === it.cue,
          disabled: !activeSq,
          onTap: () => this.applyCue(it.cue),
        });
      });
    }
    const row2Y = actTop + this.actionsH - ACTIONS_H + 42;
    const resCount = roster ? totalReserveCount(this.draft, roster) : 0;
    const trapSt = this.opts.trapState?.();
    const row2Items: {
      label: string;
      active?: boolean;
      disabled?: boolean;
      tone?: 'gold' | 'teal' | 'red' | 'dark';
      onTap: () => void;
    }[] = [
      {
        label: `+${arDigits(5)}`,
        disabled: !activeSq || !roster || resCount <= 0 || deployed >= FORMATION_V6.maxFighters,
        onTap: () => this.nudgeCount(5),
      },
      {
        label: `-${arDigits(5)}`,
        disabled: !activeSq || this.opts.kind === 'attack' || activeSq.count <= FORMATION_V6.minSquadSize,
        onTap: () => this.nudgeCount(-5),
      },
      {
        label: 'قسّم',
        disabled:
          !activeSq ||
          this.draft.squads.length >= FORMATION_V6.maxSquads ||
          activeSq.count < FORMATION_V6.minSquadSize * 2,
        onTap: () => {
          const r = splitDraftSquad(this.draft, this.selected, terrain);
          if (!r.ok) {
            this.toast(refusalText(r.reason), 'bad');
            return;
          }
          play('tap');
          this.pickProtect = false;
          this.selected = r.selected ?? this.selected;
          this.commitDraft(r.draft);
        },
      },
      {
        label: 'فكّ',
        tone: 'red',
        disabled: !activeSq || this.opts.kind === 'attack',
        onTap: () => {
          const r = disbandDraftSquad(this.draft, this.selected, this.opts.kind);
          if (!r.ok) {
            this.toast(refusalText(r.reason), 'bad');
            return;
          }
          play('tap');
          this.pickProtect = false;
          this.selected = r.selected ?? -1;
          this.commitDraft(r.draft);
        },
      },
      {
        label: this.showReserve ? 'أوامر' : `احتياطي (${arDigits(resCount)})`,
        active: this.showReserve,
        tone: resCount > 0 ? 'teal' : 'dark',
        onTap: () => {
          this.showReserve = !this.showReserve;
          this.pickProtect = false;
          this.rebuildLayout();
          this.redrawField();
        },
      },
    ];
    if (this.opts.kind === 'defence' && trapSt?.canPlace && this.opts.onOpenTrapMenu) {
      row2Items.push({
        label: trapSt.current ? 'فخ ✓' : 'فخ',
        tone: 'gold',
        active: !!trapSt.current,
        onTap: () => this.opts.onOpenTrapMenu?.(),
      });
    }

    if (this.opts.onOpenKit)
      row2Items.push({ label: 'تجهيز', tone: 'gold', active: true, onTap: () => this.opts.onOpenKit?.() });

    const r2w = Math.floor((this.cw - 16 - 4 * (row2Items.length - 1)) / row2Items.length);
    row2Items.forEach((it, idx) => {
      const rx = this.cx0 + this.cw - 8 - r2w - idx * (r2w + 4);
      this.chip(rx, row2Y, r2w, 36, it.label, {
        ...(it.active !== undefined ? { active: it.active } : {}),
        ...(it.disabled !== undefined ? { disabled: it.disabled } : {}),
        ...(it.tone !== undefined ? { tone: it.tone } : {}),
        onTap: it.onTap,
      });
    });

    // Note / Fort / Protect hint strip, with the selected squad's counters above it
    const note = this.opts.note();
    const counterLine = !this.pickProtect && activeSq ? note || countersLine(activeSq.unit) : null;
    const noteY = this.h - FOOTER_H - (counterLine ? 10 : NOTE_H / 2) - 2;
    const fortLv = this.opts.fortLevel();
    const noteText = this.pickProtect
      ? 'دوس على الفرقة اللي عايز تحميها'
      : this.opts.planner && activeSq
        ? planSentence(activeSq)
        : note ||
          this.opts.planner?.plans.find((p) => p.id === this.opts.planner?.active())?.hintAr ||
          (fortLv > 0 && this.opts.kind === 'defence'
            ? `حصن مستوى ${arDigits(fortLv)}: +${arDigits(fortLv * 10)}% تماسك معنويات للدفاع`
            : this.opts.templateLabel() || 'اسحب الفرقة لتحريكها، والمقابض للتدوير والعرض والعمق');
    const strip = (y: number, text: string, color: string, bold = false) => {
      const obj = this.addUi(
        kitText(this, this.cx0 + this.cw / 2, y, text, { size: 12, color, bold, align: 'center' })
          .setOrigin(0.5)
          .setDepth(20),
      );
      if (obj.width > this.cw - 16) obj.setScale((this.cw - 16) / obj.width);
    };
    if (counterLine) strip(this.h - FOOTER_H - NOTE_H + 8, counterLine, '#ffe9b0', true);
    strip(noteY, noteText, this.pickProtect ? '#ffe484' : '#d8c298');

    // Footer: Save + Back buttons (exact 46px height, centered inside FOOTER_H with 6px bottom margin)
    const footBtnH = 44;
    const footBtnY = this.h - footBtnH - 8;
    const saveW = Math.min(230, Math.floor(this.cw * 0.62));
    const backW = Math.min(110, this.cw - saveW - 24);
    const saveX = this.cx0 + this.cw - 8 - saveW;
    const backX = this.cx0 + 8;

    this.saveRect = { x: saveX, y: footBtnY, w: saveW, h: footBtnH };
    this.saveBg = this.addUi(this.add.graphics().setDepth(24));
    this.saveTxt = this.addUi(
      kitText(this, saveX + saveW / 2, footBtnY + footBtnH / 2, 'احفظ التشكيلة', {
        size: 14,
        bold: true,
        color: '#2b1808',
        align: 'center',
      })
        .setOrigin(0.5)
        .setDepth(25),
    );
    const saveHit = this.addUi(
      this.add
        .zone(saveX + saveW / 2, footBtnY + footBtnH / 2, saveW, Math.max(48, footBtnH))
        .setInteractive({ useHandCursor: true })
        .setDepth(26),
    );
    saveHit.on('pointerup', () => {
      if (!this.modalOpen && !this.opts.busy() && !this.waiting && this.draft.squads.length > 0) {
        this.opts.onSave();
      }
    });

    this.chip(backX, footBtnY, backW, footBtnH, 'رجوع', {
      tone: 'dark',
      onTap: () => this.requestClose(),
    });
    this.updateSaveBtn();
  }

  /** Training battle footer: Sanad's line, the start button, and the way out. */
  private buildCoach(coach: NonNullable<FormationSceneRanksOpts['coach']>) {
    const top = this.h - (this.actionsH + NOTE_H + FOOTER_H) + 6;
    const boxH = this.actionsH + NOTE_H - 10;
    const x = this.cx0 + 8;
    const w = this.cw - 16;
    const box = this.addUi(this.add.graphics().setDepth(20));
    box.fillStyle(0xfff3cc, 1).fillRoundedRect(x, top, w, boxH, 14);
    box.lineStyle(2.5, 0xc99a2e, 1).strokeRoundedRect(x, top, w, boxH, 14);
    this.addUi(
      drawFighterToken(this, 'shieldbearer', 1, { r: 24, badge: false })
        .setPosition(x + w - 44, top + boxH / 2)
        .setDepth(21),
    );
    const say = this.addUi(
      kitText(this, x + w - 86, top + boxH / 2, coach.text(), { size: 15, bold: true, width: w - 104 })
        .setOrigin(1, 0.5)
        .setDepth(21),
    );
    if (say.height > boxH - 8) say.setScale((boxH - 8) / say.height);

    const y = this.h - 52;
    const ready = coach.focus() === 'start';
    const skipW = 100;
    this.chip(x, y, skipW, 44, 'تخطّي', { tone: 'dark', onTap: coach.onSkip });
    this.chip(x + skipW + 8, y, w - skipW - 8, 44, 'ابدأ المعركة', {
      active: ready,
      disabled: !ready,
      onTap: () => this.opts.onSave(),
    });
    this.pointCoach(coach.focus(), x + skipW + 8 + (w - skipW) / 2, y);
  }

  /** The drawn hand: drags along the wanted path, or taps the start button. */
  private pointCoach(
    focus: ReturnType<NonNullable<FormationSceneRanksOpts['coach']>['focus']>,
    startX: number,
    startY: number,
  ) {
    const hand = this.addUi(guideHand(this).setDepth(40));
    this.coachHand = hand;
    if (focus === 'start') {
      hand.setPosition(startX - 70, startY + 10);
      tapHand(this, hand, -1);
      return;
    }
    const s = this.draft.squads[focus.squad];
    if (!s) return;
    const at = (p: { x: number; y: number }) => ({
      x: this.bx + (p.x / BATTLE_SIM_RANKS.width) * this.bw,
      y: this.by + (p.y / BATTLE_SIM_RANKS.height) * this.bh,
    });
    const from = at(s);
    const to = at(focus.to);
    hand.setPosition(from.x, from.y);
    if (this.still) return;
    this.tweens.add({
      targets: hand,
      x: to.x,
      y: to.y,
      duration: 1100,
      hold: 350,
      repeatDelay: 300,
      repeat: -1,
    });
  }

  private coachHand: Phaser.GameObjects.Container | null = null;

  private updateSaveBtn() {
    if (!this.saveBg || !this.saveTxt || !this.saveRect) return;
    const { startLabel } = this.opts;
    const extra = this.opts.extraSave?.() ?? null;
    const dirty = !!startLabel || !!extra || !sameDraftV6(this.draft, this.opts.saved());
    const enabled = !this.opts.busy() && !this.waiting && this.draft.squads.length > 0;
    const { x, y, w, h } = this.saveRect;
    this.saveBg.clear();
    const fill = !enabled ? 0x4b3d32 : dirty ? GOLD : 0x0f6a64;
    const stroke = !enabled ? 0x6b5a4d : dirty ? 0xfff0b2 : 0x76e0d4;
    this.saveBg.fillStyle(fill, 1).lineStyle(2, stroke, 1);
    this.saveBg.fillRoundedRect(x, y, w, h, 10).strokeRoundedRect(x, y, w, h, 10);
    setKitText(this.saveTxt, startLabel ?? extra ?? (dirty ? 'احفظ التشكيلة' : 'محفوظة ✓'));
    this.saveTxt.setColor(!enabled ? '#9a8a7c' : dirty ? '#2b1808' : '#f4fffd');
  }

  private commitDraft(next: DraftV6) {
    this.draft = next;
    this.opts.onChange(next);
    this.rebuildLayout();
    this.redrawField();
    markDirty(this.game);
  }

  private applyOrder(order: RanksOrder | undefined) {
    if (this.selected < 0) return;
    this.pickProtect = false;
    play('tap');
    this.commitDraft(setSquadOrder(this.draft, this.selected, order));
  }

  private applyCue(cue: RanksCue | undefined) {
    if (this.selected < 0) return;
    play('tap');
    this.commitDraft(setSquadCue(this.draft, this.selected, cue));
  }

  private nudgeCount(delta: number) {
    const roster = this.opts.roster();
    if (!roster || this.selected < 0) return;
    const r = adjustSquadCount(this.draft, this.selected, delta, roster, this.opts.kind, this.opts.terrain());
    if (!r.ok) {
      this.toast(refusalText(r.reason), 'bad');
      return;
    }
    play('tap');
    this.commitDraft(r.draft);
  }

  /** Dim the field except the squad to move and the place to drop it. */
  private drawCoachPath(c: CanvasRenderingContext2D) {
    const focus = this.opts.coach?.focus();
    if (!focus || focus === 'start') return;
    const s = this.draft.squads[focus.squad];
    if (!s) return;
    const w = squadWidthRanks(s) + 20;
    const h = squadDepthRanks(s) + 20;
    const boxes = [s, focus.to].map((p) => [p.x - w / 2, p.y - h / 2] as const);
    c.save();
    c.fillStyle = 'rgba(27,20,16,0.5)';
    c.beginPath();
    c.rect(0, 0, BATTLE_SIM_RANKS.width, BATTLE_SIM_RANKS.height);
    for (const [x, y] of boxes) c.roundRect(x, y, w, h, 10);
    c.fill('evenodd');
    c.lineWidth = 3;
    c.strokeStyle = '#ffd54a';
    boxes.forEach(([x, y], i) => {
      c.setLineDash(i === 0 ? [] : [7, 5]);
      c.beginPath();
      c.roundRect(x, y, w, h, 10);
      c.stroke();
    });
    c.restore();
  }

  /** Canvas pixels (what Phaser's pointer reports) to field units; the layout is in CSS pixels. */
  private toField(canvasX: number, canvasY: number): { x: number; y: number } | null {
    const px = canvasX / this.dpr;
    const py = canvasY / this.dpr;
    if (
      px < this.bx - 16 ||
      px > this.bx + this.bw + 16 ||
      py < this.by - 16 ||
      py > this.by + this.bh + 16
    ) {
      return null;
    }
    return {
      x: ((px - this.bx) / Math.max(1, this.bw)) * BATTLE_SIM_RANKS.width,
      y: ((py - this.by) / Math.max(1, this.bh)) * BATTLE_SIM_RANKS.height,
    };
  }

  private onDown(pointer: Phaser.Input.Pointer) {
    if (this.modalOpen || this.waiting || this.opts.busy()) return;
    const pt = this.toField(pointer.x, pointer.y);
    if (!pt) return;
    const terrain = this.opts.terrain();

    const kitTrap = this.opts.kit?.().trap;
    if (
      kitTrap &&
      this.opts.onKitTrapMove &&
      Math.abs(pt.x - kitTrap.x) <= BATTLE_KIT.traps[kitTrap.id].width / 2 &&
      Math.abs(pt.y - kitTrap.y) <= 24
    ) {
      this.drag = { kind: 'kitTrap' };
      return;
    }

    // Check trap drag first on defence
    const trap = this.opts.trapState?.().current;
    if (trap && this.opts.onTrapMove && Math.hypot(pt.x - trap.x, pt.y - trap.y) <= 28) {
      this.drag = { kind: 'trap', startFx: pt.x, startFy: pt.y };
      return;
    }

    // Protect target pick mode
    if (this.pickProtect && this.selected >= 0) {
      const hit = squadAtPoint(this.draft.squads, pt.x, pt.y);
      if (hit >= 0 && hit !== this.selected) {
        this.applyOrder({ protect: hit });
        return;
      }
      this.pickProtect = false;
      this.rebuildLayout();
      this.redrawField();
      return;
    }

    // Check active squad's 3 handles first
    const active = this.selected >= 0 ? this.draft.squads[this.selected] : undefined;
    if (active && !this.opts.coach) {
      const mode = handleAtPoint(active, terrain, pt.x, pt.y, 24);
      if (mode) {
        this.drag = {
          kind: 'squad',
          index: this.selected,
          mode,
          startSquad: { ...active },
          startFx: pt.x,
          startFy: pt.y,
        };
        return;
      }
    }

    // Select & start moving a squad
    const hit = squadAtPoint(this.draft.squads, pt.x, pt.y);
    if (hit >= 0) {
      const changed = hit !== this.selected;
      this.selected = hit;
      const sq = this.draft.squads[hit];
      if (!sq) return;
      this.drag = {
        kind: 'squad',
        index: hit,
        mode: 'move',
        startSquad: { ...sq },
        startFx: pt.x,
        startFy: pt.y,
      };
      if (changed) {
        play('tap');
        this.rebuildLayout();
      }
      this.coachHand?.setVisible(false);
      this.redrawField();
      markDirty(this.game);
    }
  }

  private onMove(pointer: Phaser.Input.Pointer) {
    if (!this.drag || !pointer.isDown) return;
    const pt = this.toField(pointer.x, pointer.y);
    if (!pt) return;
    const terrain = this.opts.terrain();

    if (this.drag.kind === 'kitTrap') {
      const kitTrap = this.opts.kit?.().trap;
      if (kitTrap) this.opts.onKitTrapMove?.(placeKitTrap(kitTrap.id, pt.x, pt.y, terrain));
      this.updateSaveBtn();
      this.redrawField();
      markDirty(this.game);
      return;
    }

    if (this.drag.kind === 'trap') {
      const trap = this.opts.trapState?.().current;
      if (!trap) return;
      const z = LOADOUT_V12.trapZoneRanks;
      const nx = Math.round(Math.max(z.xMin, Math.min(z.xMax, pt.x)));
      const ny = Math.round(Math.max(z.yMin, Math.min(z.yMax, pt.y)));
      if (validateTrapPlacementRanks({ id: trap.id, x: nx, y: ny }, terrain)) {
        this.opts.onTrapMove?.(nx, ny);
        this.redrawField();
        markDirty(this.game);
      }
      return;
    }

    const dx = pt.x - this.drag.startFx;
    const dy = pt.y - this.drag.startFy;
    const res = reshapeDraftSquad(
      this.draft,
      this.drag.index,
      this.drag.startSquad,
      this.drag.mode,
      dx,
      dy,
      terrain,
    );
    if (res.ok) {
      this.draft = res.draft;
      this.opts.onChange(res.draft);
      this.updateSaveBtn();
      this.redrawField();
      markDirty(this.game);
    }
  }

  /** The trap to drag, and the chosen buff in the corner of the field. */
  private drawKit(c: CanvasRenderingContext2D) {
    const kit = this.opts.kit?.();
    if (!kit) return;
    const icon = (name: BuffIcon, x: number, y: number, size: number) => {
      const key = buffIconKey(name);
      if (!this.textures.exists(key)) return;
      c.drawImage(this.textures.get(key).getSourceImage() as CanvasImageSource, x, y, size, size);
    };
    if (kit.trap) {
      const { id, x, y } = kit.trap;
      const { width, depth } = BATTLE_KIT.traps[id];
      c.save();
      c.fillStyle = id === 'fire_trench' ? 'rgba(60,24,10,0.72)' : 'rgba(92,62,28,0.72)';
      c.strokeStyle =
        this.drag?.kind === 'kitTrap' ? '#ffe27a' : id === 'fire_trench' ? '#ff9138' : '#e2b566';
      c.lineWidth = 2;
      c.setLineDash([6, 4]);
      c.beginPath();
      c.roundRect(x - width / 2, y - depth / 2, width, depth, 8);
      c.fill();
      c.stroke();
      c.restore();
      icon(TRAP_ICON[id], x - 21, y - 27, 42);
    }
    const badges = [kit.buff, kit.prep].filter((b): b is BuffIcon => !!b);
    badges.forEach((badge, i) => {
      const y = 512 - i * 52;
      c.save();
      c.fillStyle = 'rgba(28,18,12,0.8)';
      c.strokeStyle = '#f2c14e';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(372, y, 23, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.restore();
      icon(badge, 353, y - 19, 38);
    });
  }

  private onUp() {
    if (!this.drag) return;
    this.drag = null;
    if (this.opts.coach) this.rebuildLayout();
    this.redrawField();
    markDirty(this.game);
  }

  private redrawField() {
    const c = this.ctx;
    const soldiers = this.soldiers;
    if (!c || !this.canvasTex || !soldiers) return;
    const terrain = this.opts.terrain();
    const { xMin, xMax } = BATTLE_SIM_RANKS.terrains[terrain];

    c.clearRect(0, 0, BATTLE_SIM_RANKS.width, BATTLE_SIM_RANKS.height);
    // What lies on the ground, under the soldiers.
    const ground = soldiers.ground;
    soldiers.clear();

    // Top enemy half vs bottom player deploy half tint
    ground.fillStyle = 'rgba(133,35,15,0.12)';
    ground.fillRect(xMin, 0, xMax - xMin, 270);
    ground.fillStyle = 'rgba(0,101,97,0.08)';
    ground.fillRect(xMin, 270, xMax - xMin, 270);

    drawTerrainZones(ground, terrain, true);

    // Midfield border line
    ground.fillStyle = '#75422f';
    ground.fillRect(xMin, 269, xMax - xMin, 2);
    ground.fillStyle = '#ffebad';
    for (let x = xMin; x < xMax; x += 14) ground.fillRect(x, 269, Math.min(8, xMax - x), 2);

    // Optional revealed Ruin enemy preview on top half (mirrored 180° from defender own-frame)
    const enemy = this.opts.enemyPreview?.();
    if (enemy) {
      for (const g of enemy.squads) {
        drawRanksSquad({
          soldiers,
          c,
          unit: g.unit,
          count: g.count,
          rows: g.rows,
          x: BATTLE_SIM_RANKS.width - g.x,
          y: BATTLE_SIM_RANKS.height - g.y,
          angle: ((g.angle ?? 0) + 180) % 360,
          level: g.level,
          mine: false,
          focus: false,
          planning: true,
          showOrders: false,
          clip: 'idle',
          timeMs: 0,
          phase: 0,
          still: true,
          terrain,
        });
      }
      if (enemy.trap) {
        drawTrapMarker(
          ground,
          enemy.trap,
          BATTLE_SIM_RANKS.width - enemy.trap.x,
          BATTLE_SIM_RANKS.height - enemy.trap.y,
          false,
          true,
        );
      }
    } else {
      // Subtle enemy side label
      ground.save();
      ground.direction = 'rtl';
      ground.fillStyle = 'rgba(38,20,14,0.68)';
      ground.beginPath();
      ground.roundRect(142, 18, 116, 22, 6);
      ground.fill();
      ground.fillStyle = '#ffc5b8';
      ground.font = 'bold 11px Cairo, sans-serif';
      ground.textAlign = 'center';
      ground.textBaseline = 'middle';
      ground.fillText('جهة العدو', 200, 29.5);
      ground.restore();
    }

    // Own placed defence trap (draggable in midfield strip y: 200..300)
    const trap = this.opts.trapState?.().current;
    if (trap) {
      const z = LOADOUT_V12.trapZoneRanks;
      ground.save();
      ground.strokeStyle = 'rgba(242,193,78,0.40)';
      ground.lineWidth = 1.2;
      ground.setLineDash([4, 4]);
      ground.strokeRect(
        Math.max(xMin, z.xMin),
        z.yMin,
        Math.min(xMax, z.xMax) - Math.max(xMin, z.xMin),
        z.yMax - z.yMin,
      );
      ground.restore();
      drawTrapMarker(ground, trap, trap.x, trap.y, this.drag?.kind === 'trap', false);
    }

    this.drawKit(ground);

    // Protect dashed lines
    ground.save();
    ground.strokeStyle = 'rgba(255,234,154,0.55)';
    ground.lineWidth = 2;
    ground.setLineDash([5, 4]);
    this.draft.squads.forEach((s) => {
      if (typeof s.order !== 'object') return;
      const ward = this.draft.squads[s.order.protect];
      if (!ward) return;
      ground.beginPath();
      ground.moveTo(s.x, s.y);
      ground.lineTo(ward.x, ward.y);
      ground.stroke();
    });
    ground.restore();

    // Player squads
    const levels = this.opts.levels();
    this.draft.squads.forEach((s, idx) => {
      drawRanksSquad({
        soldiers,
        c,
        unit: s.unit,
        count: s.count,
        rows: s.rows,
        x: s.x,
        y: s.y,
        angle: s.angle ?? 0,
        level: levels[s.unit] ?? 1,
        mine: true,
        focus: idx === this.selected,
        planning: true,
        showOrders: this.pickProtect,
        ...(s.order !== undefined ? { order: s.order } : {}),
        ...(s.cue !== undefined ? { cue: s.cue } : {}),
        ...(s.pincer ? { pincer: s.pincer } : {}),
        clip: 'idle',
        timeMs: 0,
        phase: 0,
        still: this.still,
        terrain,
      });
    });

    // Numbered badges in protect-pick mode
    if (this.pickProtect && this.selected >= 0) {
      const active = this.draft.squads[this.selected];
      const ward = typeof active?.order === 'object' ? this.draft.squads[active.order.protect] : undefined;
      c.save();
      if (ward) {
        c.strokeStyle = '#ffea9a';
        c.lineWidth = 2.5;
        c.strokeRect(
          ward.x - squadWidthRanks(ward) / 2 - 4,
          ward.y - squadDepthRanks(ward) / 2 - 4,
          squadWidthRanks(ward) + 8,
          squadDepthRanks(ward) + 8,
        );
      }
      this.draft.squads.forEach((s, i) => {
        c.fillStyle = i === this.selected ? '#ffdf87' : s === ward ? '#85ffce' : '#163d39';
        c.strokeStyle = '#ffe39a';
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(s.x, s.y, 13, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillStyle = i === this.selected || s === ward ? '#25170e' : '#fff4cd';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = 'bold 16px Cairo, sans-serif';
        c.fillText(arDigits(i + 1), s.x, s.y + 0.5);
      });
      c.restore();
    } else if (this.opts.coach) {
      this.drawCoachPath(c);
    } else if (this.selected >= 0) {
      // 3 drag handles around active squad
      const active = this.draft.squads[this.selected];
      if (active) {
        c.save();
        for (const h of squadHandlesRanks(active, terrain)) {
          c.beginPath();
          c.arc(h.x, h.y, 16, 0, Math.PI * 2);
          c.fillStyle = h.mode === 'turn' ? '#8b481e' : '#074b48';
          c.fill();
          c.lineWidth = 2;
          c.strokeStyle = GOLD === 0xf2c14e ? '#ffe39a' : '#ffe39a';
          c.stroke();
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.font = 'bold 21px "Segoe UI Symbol", sans-serif';
          c.fillStyle = '#fff4ce';
          c.fillText(h.label, h.x, h.y);
        }
        c.restore();
      }
    }

    soldiers.flush();
    this.canvasTex.refresh();
  }
}
