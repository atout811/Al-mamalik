/**
 * Tactical Ranks formation editor host: React mounts `FormationSceneRanks`, keeps the draft, talks to
 * the server through `v6api`, and shows the saved-template sheet, template name dialog, and Era-2
 * defender trap modal as in-game `PanelCanvas` panels over the Phaser canvas.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import {
  ALL_TRAP_IDS,
  BATTLE_KIT,
  BATTLE_PLANS,
  FORMATION,
  FORMATION_V6,
  LOADOUT_V12,
  countsOfRanks,
  lineWithout,
  totalV6,
  type BattlePlanId,
  type CombatRanksTrapPlacement,
  type CountsV6,
  type FormationTemplateViewRanks,
  type RanksFormationSquad,
  type RegionFormationViewRanks,
  type RuinGuardianSquad,
  type TrapId,
  type V6Unit,
  placeKitTrap,
  trapPrice,
  type DefenceBuffId,
  type KitTrap,
  type KitTrapId,
  type MarchAmbush,
  type MarchKit,
  type RanksTarget,
  type RegionKit,
} from '@mamalik/shared';
import { BUFF_ICON, PREP_ICON, defenceBuffChoices, purseText, trapChoices } from '../ui/kitChoices.ts';
import { kitPicker } from '../ui/kitPicker.ts';
import { ApiRequestError } from '../api.ts';
import { arDigits } from '../digits.ts';
import { errorMessage } from '../format.ts';
import { destroyGame, renderOnDemand } from '../ui/gameLife.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { PAINTED_ART_CONFIG } from '../ui/gameArt.ts';
import {
  autoDraftV6,
  deployedTotal,
  draftFromTemplateV6,
  planDraftV6,
  planNeeds,
  sameDraftV6,
  type DraftV6,
} from './draftV6.ts';
import { FormationSceneRanks, type TerrainV6 } from './FormationSceneRanks.ts';
import { levelsState, refreshLevels, subscribeLevels } from './levelsV6.ts';
import { v6api } from './v6api.ts';

/** An army's attack formation (a march being planned, a standing army, or an instant PvE ruin practice). */
export type AttackSourceV6 = {
  combat: 'v6';
  practiceLevels?: Partial<Record<V6Unit, number>>;
  title: string;
  terrain: TerrainV6;
  armyId: string | null;
  scoutedRegionId?: string | null;
  templates: readonly FormationTemplateViewRanks[];
  enemyPreview?: {
    readonly squads: readonly RuinGuardianSquad[];
    readonly trap?: CombatRanksTrapPlacement;
  };
  load: () => Promise<{ units: CountsV6; squads: readonly RanksFormationSquad[] }>;
  save: (
    squads: readonly RanksFormationSquad[],
    ambush: MarchAmbush | null,
  ) => Promise<readonly RanksFormationSquad[]>;
  /** Seasons with a battle kit: what this army carries, shown on the board and used in the trial. */
  kit?: MarchKit;
  /** Seasons with a battle plan: the scout's words, and the side ambush when it holds the preparation slot. */
  report?: readonly string[];
  saw?: (t: RanksTarget) => boolean;
  ambush?: { readonly squad: MarchAmbush | null };
  /** Under the plans: what cannot be changed any more, such as the squad already hiding on the road. */
  fixedNote?: string;
};

/** Seasons with a battle kit: what the player owns, and how the region's buff and trap are saved. */
export type DefenceKitHost = {
  readonly gold: () => number;
  readonly free: number;
  /** Throws when the server refuses. */
  readonly onSave: (regionId: string, kit: RegionKit) => Promise<void>;
};

/** Optional Era-2 trap inventory + persistence hook passed from SeasonMapScreen for region defence. */
export type DefenceTrapHost = {
  readonly open: boolean;
  readonly charges: Partial<Record<TrapId, number>>;
  readonly onPlace: (regionId: string, trap: CombatRanksTrapPlacement | null) => Promise<void>;
};

interface EditView {
  title: string;
  terrain: TerrainV6;
  fortLevel: number;
  roster: CountsV6;
  templates: readonly FormationTemplateViewRanks[];
  templateId: string | null;
  autoSource: boolean;
  trap: CombatRanksTrapPlacement | null;
  kit: RegionKit | null;
}

type Menu =
  | { kind: 'templates' }
  | { kind: 'one'; id: string; confirmDelete?: boolean }
  | { kind: 'name' }
  | { kind: 'trap' }
  | { kind: 'kit' };

export function FormationEditorV6({
  roomId,
  regionId,
  color,
  onClose,
  onBarracks,
  attack,
  defenceTrap,
  defenceKit,
  battlePlan = false,
  onGuided,
  navBack,
}: {
  roomId: string;
  regionId: string;
  color: number;
  onClose: () => void;
  onBarracks: () => void;
  attack?: AttackSourceV6;
  defenceTrap?: DefenceTrapHost;
  defenceKit?: DefenceKitHost;
  /** Seasons with a battle plan: the board of plans, targets and orders in three words. */
  battlePlan?: boolean;
  /** The guide teaches this board: called once the defence is saved. */
  onGuided?: () => void;
  navBack: (onBack: (() => boolean) | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<FormationSceneRanks | null>(null);
  const [view, setView] = useState<EditView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const viewRef = useRef<EditView | null>(null);
  const draft = useRef<DraftV6>({ squads: [] });
  const saved = useRef<DraftV6>({ squads: [] });
  const trapRef = useRef<CombatRanksTrapPlacement | null>(null);
  const savedTrapRef = useRef<CombatRanksTrapPlacement | null>(null);
  const levels = useRef<Partial<Record<V6Unit, number>>>({});
  const noteRef = useRef('');
  /** The ready plan on the board, until the player changes something in it. */
  const planRef = useRef<BattlePlanId | null>(null);
  const guided = useRef(onGuided);
  guided.current = onGuided;
  /** The guide's board: nothing picked yet, something picked, saved. */
  const guideAt = useRef<'plan' | 'save' | 'done'>('plan');
  const busy = useRef(false);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [name, setName] = useState('');
  const closing = useRef(false);
  const actions = useRef({ onClose, onBarracks });
  actions.current = { onClose, onBarracks };
  const attackRef = useRef(attack);
  attackRef.current = attack;
  const trapHostRef = useRef(defenceTrap);
  trapHostRef.current = defenceTrap;
  const kitHostRef = useRef(defenceKit);
  kitHostRef.current = defenceKit;
  const kitRef = useRef<RegionKit | null>(null);
  const savedKitRef = useRef<RegionKit | null>(null);
  /** Redraws the kit sheet after a tap in it. */
  const [kitSeen, setKitSeen] = useState<{ buff: DefenceBuffId; trap: KitTrapId; note?: string } | null>(
    null,
  );
  const ambushRef = useRef<MarchAmbush | null>(attack?.ambush?.squad ?? null);
  const savedAmbushRef = useRef<MarchAmbush | null>(ambushRef.current);
  const ambushChanged = () => JSON.stringify(ambushRef.current) !== JSON.stringify(savedAmbushRef.current);
  /** The soldiers who can stand in line: whoever hides is not among them. */
  const lineRoster = (v: EditView): CountsV6 => lineWithout(v.roster, ambushRef.current);
  /** Puts a ready arrangement on the board. The hidden squad is one of the 8, so it may have to come back. */
  const arrange = useCallback((v: EditView, make: (units: CountsV6) => DraftV6): DraftV6 => {
    const next = make(lineWithout(v.roster, ambushRef.current));
    if (!ambushRef.current || next.squads.length < FORMATION_V6.maxSquads) return next;
    ambushRef.current = null;
    scene.current?.toast('الترتيب ده محتاج كل الفرق، فالكمين رجع للصف', 'info');
    return make(v.roster);
  }, []);
  const kitChanged = () => JSON.stringify(kitRef.current) !== JSON.stringify(savedKitRef.current);

  const say = (text: string, kind: 'info' | 'good' | 'bad' = 'info') => scene.current?.toast(text, kind);
  const kind = attack ? 'attack' : 'defence';

  const adopt = useCallback((v: EditView, d: DraftV6, keepDraft = false) => {
    viewRef.current = v;
    setView(v);
    saved.current = d;
    if (!keepDraft) {
      draft.current = { squads: [...d.squads] };
      trapRef.current = v.trap ? { ...v.trap } : null;
      savedTrapRef.current = v.trap ? { ...v.trap } : null;
      kitRef.current = savedKitRef.current = v.kit;
    }
    scene.current?.refresh();
  }, []);

  const fromRegion = (f: RegionFormationViewRanks): [EditView, DraftV6] => [
    {
      title: `تشكيلة ${f.regionName}`,
      terrain: f.terrain,
      fortLevel: f.fortLevel ?? 0,
      roster: f.garrison,
      templates: f.templates,
      templateId: f.templateId,
      autoSource: f.source === 'auto',
      trap: f.trap ?? null,
      kit: f.kit ?? null,
    },
    { squads: f.squads },
  ];

  useEffect(() => {
    const a = attackRef.current;
    if (a) {
      a.load()
        .then((r) => {
          const squads = r.squads.length ? r.squads : autoDraftV6(r.units, a.terrain).squads;
          adopt(
            {
              title: a.title,
              terrain: a.terrain,
              fortLevel: 0,
              roster: r.units,
              templates: a.templates.filter((t) => t.kind === 'attack'),
              templateId: null,
              autoSource: !r.squads.length,
              trap: null,
              kit: null,
            },
            { squads },
          );
          if (!r.squads.length) saved.current = { squads: [] };
        })
        .catch((err) => setFailed(errorMessage(err)));
      return;
    }
    v6api
      .regionFormation(roomId, regionId)
      .then(({ formation }) => {
        adopt(...fromRegion(formation));
        if (totalV6(formation.garrison) === 0) say('مفيش جنود هنا. درّب من الثكنة', 'info');
      })
      .catch((err) => setFailed(errorMessage(err)));
  }, [roomId, regionId, adopt]);

  useEffect(() => {
    if (attackRef.current?.practiceLevels) {
      levels.current = attackRef.current.practiceLevels;
      return;
    }
    levels.current = levelsState().levels;
    const unsub = subscribeLevels(() => {
      levels.current = levelsState().levels;
      scene.current?.refresh();
    });
    void refreshLevels(roomId).catch(() => undefined);
    return unsub;
  }, [roomId]);

  const finish = useCallback((then?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    (then ?? actions.current.onClose)();
  }, []);

  useEffect(() => {
    navBack(() => {
      if (closing.current) return true;
      if (sameDraftV6(draft.current, saved.current) && !kitChanged() && !ambushChanged()) {
        closing.current = true;
        return true;
      }
      scene.current?.requestClose();
      return false;
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') scene.current?.requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      navBack(null);
      window.removeEventListener('keydown', onKey);
    };
  }, [navBack]);

  const run = useCallback(
    async (call: () => Promise<[EditView, DraftV6] | null>, ok?: string, keepDraft = false) => {
      if (busy.current) return false;
      busy.current = true;
      scene.current?.refresh();
      try {
        const next = await call();
        if (next) adopt(next[0], next[1], keepDraft);
        if (ok) say(ok, 'good');
        return true;
      } catch (err) {
        say(errorMessage(err), 'bad');
        return false;
      } finally {
        busy.current = false;
        scene.current?.refresh();
      }
    },
    [adopt],
  );

  const reloadRegion = async (): Promise<[EditView, DraftV6]> =>
    fromRegion((await v6api.regionFormation(roomId, regionId)).formation);

  const trapChanged = () => {
    const a = trapRef.current;
    const b = savedTrapRef.current;
    if (!a && !b) return false;
    if (!a || !b) return true;
    return a.id !== b.id || a.x !== b.x || a.y !== b.y;
  };

  const save = useCallback(
    async (after?: () => void) => {
      const v = viewRef.current;
      if (!v) return false;
      const a = attackRef.current;
      const done = await run(
        async () => {
          if (a) {
            const squads = await a.save(draft.current.squads, ambushRef.current);
            savedAmbushRef.current = ambushRef.current;
            return [v, { squads }] as [EditView, DraftV6];
          }
          const savedRes = await v6api.saveFormation(roomId, regionId, draft.current.squads);
          if (trapChanged() && trapHostRef.current) {
            await trapHostRef.current.onPlace(regionId, trapRef.current);
            savedTrapRef.current = trapRef.current ? { ...trapRef.current } : null;
          }
          const kit = kitRef.current;
          if (kit && kitChanged() && kitHostRef.current) {
            await kitHostRef.current.onSave(regionId, kit);
            savedKitRef.current = kit;
          }
          const [nv, nd] = fromRegion(savedRes.formation);
          return [{ ...nv, trap: trapRef.current ? { ...trapRef.current } : null, kit }, nd] as [
            EditView,
            DraftV6,
          ];
        },
        a ? 'اتحفظت تشكيلة الهجوم' : kitRef.current ? 'اتحفظ دفاعك' : 'اتحفظت التشكيلة',
      );
      if (done) {
        guideAt.current = 'done';
        scene.current?.refresh();
        guided.current?.();
        after?.();
      }
      return done;
    },
    [roomId, regionId, run],
  );

  const preview = useCallback(async () => {
    const a = attackRef.current;
    if (busy.current) return;
    if (a?.practiceLevels) {
      say('احفظ ترتيبك وارجع للأطلال عشان تواجه الحراس', 'info');
      return;
    }
    if (!draft.current.squads.length) {
      say('حط جنود الأول', 'bad');
      return;
    }
    const inline = !!a && !a.armyId;
    const kit = a?.kit
      ? { kit: { ...a.kit, ...(ambushRef.current ? { ambush: ambushRef.current } : {}) } }
      : {};
    if (!inline && !sameDraftV6(draft.current, saved.current) && !(await save())) return;
    busy.current = true;
    noteRef.current = 'بنجرّب…';
    scene.current?.refresh();
    try {
      const mine = inline
        ? { squads: draft.current.squads }
        : a
          ? { armyId: a.armyId as string }
          : { regionId };
      const terrain = viewRef.current?.terrain;
      const mirror = { comp: countsOfRanks(draft.current.squads) as Record<string, number> };
      let against: { scoutedRegionId?: string; comp?: Record<string, number> } = mirror;
      if (a?.scoutedRegionId) against = { scoutedRegionId: a.scoutedRegionId };
      let mirrored = !a?.scoutedRegionId;
      let res;
      try {
        res = await v6api.preview(roomId, { mine, against, ...kit, ...(terrain ? { terrain } : {}) });
      } catch (err) {
        if (!(err instanceof ApiRequestError) || !a?.scoutedRegionId || err.status === 429) throw err;
        mirrored = true;
        res = await v6api.preview(roomId, { mine, against: mirror, ...kit, ...(terrain ? { terrain } : {}) });
      }
      const p = res.preview;
      noteRef.current = `فوزك ${arDigits(p.winPct)}% من ${arDigits(p.games)} تجربة ${
        mirrored ? '(ضد نفس العدد تلقائي)' : p.enemyEstimated ? '(العدو تقدير)' : ''
      }`;
    } catch (err) {
      noteRef.current = '';
      say(errorMessage(err), 'bad');
    } finally {
      busy.current = false;
      scene.current?.refresh();
    }
  }, [roomId, regionId, save]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (game || stopped) return;
      const s = new FormationSceneRanks(
        {
          get title() {
            return viewRef.current?.title ?? attackRef.current?.title ?? '';
          },
          kind: attackRef.current ? 'attack' : 'defence',
          terrain: () => viewRef.current?.terrain ?? attackRef.current?.terrain ?? 'plain',
          roster: () => (viewRef.current ? lineRoster(viewRef.current) : null),
          ...(battlePlan
            ? {
                lab: {
                  ...(attackRef.current?.report ? { report: attackRef.current.report } : {}),
                  ...(attackRef.current?.saw ? { saw: attackRef.current.saw } : {}),
                  ...(attackRef.current?.ambush
                    ? {
                        ambush: {
                          get: () => ambushRef.current,
                          set: (next: MarchAmbush | null) => {
                            ambushRef.current = next;
                            noteRef.current = '';
                          },
                        },
                      }
                    : {}),
                },
              }
            : {}),
          levels: () => levels.current,
          fortLevel: () => viewRef.current?.fortLevel ?? 0,
          templateLabel: () => {
            const v = viewRef.current;
            const t = v?.templates.find((x) => x.id === v.templateId);
            if (t) return `القالب: ${t.name}`;
            return !attackRef.current && v?.autoSource && sameDraftV6(draft.current, saved.current)
              ? 'القالب: تلقائي'
              : '';
          },
          draft: () => draft.current,
          saved: () => saved.current,
          busy: () => busy.current,
          note: () => noteRef.current || (attackRef.current?.fixedNote ?? ''),
          enemyPreview: () => attackRef.current?.enemyPreview ?? null,
          trapState: () => {
            const th = trapHostRef.current;
            const hasCharge = ALL_TRAP_IDS.some((id) => (th?.charges[id] ?? 0) > 0);
            return {
              canPlace: !attackRef.current && !!th?.open && (hasCharge || !!trapRef.current),
              current: trapRef.current,
            };
          },
          onTrapMove: (x, y) => {
            if (!trapRef.current) return;
            trapRef.current = { ...trapRef.current, x, y };
          },
          onOpenTrapMenu: () => setMenu({ kind: 'trap' }),
          ...(attackRef.current?.kit || kitHostRef.current
            ? {
                kit: () => {
                  const army = attackRef.current?.kit;
                  if (army)
                    return {
                      buff: BUFF_ICON[army.buff],
                      prep:
                        attackRef.current?.ambush || army.ambush
                          ? 'ambush'
                          : army.prep && PREP_ICON[army.prep],
                      trap: null,
                    };
                  const kit = kitRef.current;
                  return { buff: kit && BUFF_ICON[kit.buff], trap: kit?.trap ?? null };
                },
              }
            : {}),
          ...(kitHostRef.current && !attackRef.current
            ? {
                onOpenKit: () => {
                  const kit = kitRef.current;
                  if (!kit) return;
                  setKitSeen({ buff: kit.buff, trap: kit.trap?.id ?? 'fire_trench' });
                  setMenu({ kind: 'kit' });
                },
                onKitTrapMove: (trap: KitTrap) => {
                  if (kitRef.current) kitRef.current = { ...kitRef.current, trap };
                },
                extraSave: () => {
                  if (!kitRef.current || !kitChanged()) return null;
                  const price = trapPrice(savedKitRef.current?.trap ?? null, kitRef.current.trap);
                  if (!price) return 'احفظ الدفاع';
                  return (kitHostRef.current?.free ?? 0) > 0
                    ? 'احفظ وحط الفخ ببلاش'
                    : arDigits(`احفظ وادفع ${price} دهب`);
                },
              }
            : {}),
          ...(attackRef.current?.ambush
            ? { extraSave: () => (ambushChanged() ? 'احفظ التشكيلة' : null) }
            : {}),
          onChange: (d) => {
            draft.current = d;
            if (guideAt.current === 'plan') guideAt.current = 'save';
            planRef.current = null;
            noteRef.current = '';
            scene.current?.refreshSave();
          },
          planner: {
            plans: BATTLE_PLANS,
            active: () => planRef.current,
            onPlan: (id) => {
              const v = viewRef.current;
              if (!v) return;
              const plan = id as BattlePlanId;
              const next = arrange(v, (units) => planDraftV6(units, v.terrain, plan));
              const needs = planNeeds(plan, next);
              if (!next.squads.length || needs) {
                say(needs ?? 'مفيش جنود', 'bad');
                scene.current?.refresh();
                return;
              }
              draft.current = next;
              if (guideAt.current === 'plan') guideAt.current = 'save';
              planRef.current = plan;
              noteRef.current = '';
              scene.current?.refresh();
            },
          },
          onSave: () => void save(),
          onSaveAndClose: () => void save(() => finish()),
          // Only the board of plans has the row it points at.
          ...(guided.current && battlePlan
            ? {
                guide: () =>
                  guideAt.current === 'plan'
                    ? {
                        text: 'دول حراس بيتك. دوس «تلقائي»: خطة جاهزة، وكل فرقة تعرف دورها.',
                        focus: 'plan' as const,
                      }
                    : guideAt.current === 'save'
                      ? {
                          text: 'حلو. حراسك هيحاربوا كده لوحدهم. احفظ الترتيب.',
                          focus: 'save' as const,
                        }
                      : null,
              }
            : {}),
          onTemplates: () => setMenu({ kind: 'templates' }),
          onPreview: () => void preview(),
          onClose: () => finish(),
        },
        dpr,
      );
      scene.current = s;
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: s,
        banner: false,
        ...PAINTED_ART_CONFIG,
        audio: { noAudio: true },
        input: { keyboard: false, mouse: true, touch: true, gamepad: false },
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.max(1, Math.round(el.clientWidth * dpr)),
          height: Math.max(1, Math.round(el.clientHeight * dpr)),
        },
      });
      renderOnDemand(game, { heartbeatMs: Infinity, isBusy: () => s.isRenderBusy() });
      if (import.meta.env.DEV) (window as unknown as { __v6scene?: FormationSceneRanks }).__v6scene = s;
    };
    const timeout = window.setTimeout(start, 600);
    void Promise.all([
      document.fonts.load('bold 18px Cairo', 'تشكيلة'),
      document.fonts.load('22px Lalezar', 'تشكيلة'),
    ]).then(start, start);
    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!game) return;
        game.scale.resize(
          Math.max(1, Math.round(el.clientWidth * dpr)),
          Math.max(1, Math.round(el.clientHeight * dpr)),
        );
        scene.current?.relayout();
      }, 250);
    };
    window.addEventListener('resize', onResize);
    return () => {
      stopped = true;
      window.clearTimeout(timeout);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      scene.current = null;
      destroyGame(game);
    };
  }, [color, save, finish, preview, regionId, battlePlan, arrange]);

  const v = view;
  const mine = (v?.templates ?? []).filter((t) => t.kind === kind);
  const total = v?.templates.length ?? 0;

  const reloadTemplates = async (): Promise<[EditView, DraftV6] | null> => {
    const cur = viewRef.current;
    if (!cur) return null;
    const { templates } = await v6api.templates(roomId);
    return [{ ...cur, templates }, saved.current];
  };

  const apply = (t: FormationTemplateViewRanks) => {
    setMenu(null);
    const cur = viewRef.current;
    if (!cur) return;
    draft.current = arrange(cur, (units) => draftFromTemplateV6(t.squads, units, cur.terrain));
    planRef.current = null;
    noteRef.current = '';
    scene.current?.refresh();
    say(`اترتبت على قالب «${t.name}»، احفظ لو عجبتك`, 'good');
  };

  const sheetBlocks = (): Block[] => {
    const blocks: Block[] = [];
    if (!mine.length)
      blocks.push({
        k: 'text',
        text: `مفيش قوالب ${attack ? 'هجوم' : 'دفاع'} لسه. احفظ التشكيلة دي كقالب، وارجعلها في أي وقت.`,
        size: 15,
      });
    for (const t of mine)
      blocks.push({
        k: 'row',
        title: t.name,
        subtitle: `${arDigits(t.squads.length)} فرق`,
        value: 'استخدمه',
        h: 64,
        onTap: () => setMenu({ kind: 'one', id: t.id }),
      });
    if (total < FORMATION.templatesMax)
      blocks.push({
        k: 'button',
        label: `احفظ التشكيلة كقالب ${attack ? 'هجوم' : 'دفاع'} جديد`,
        disabled: !draft.current.squads.length,
        onTap: () => {
          setName(`${attack ? 'هجوم' : 'دفاع'} ${arDigits(total + 1)}`);
          setMenu({ kind: 'name' });
        },
      });
    else
      blocks.push({
        k: 'text',
        text: `عندك ${arDigits(FORMATION.templatesMax)} قوالب، وده الحد. امسح واحد عشان تعمل جديد.`,
        size: 14,
        tone: 'muted',
      });
    return blocks;
  };

  const oneBlocks = (id: string, confirmDelete: boolean): Block[] => {
    const t = mine.find((x) => x.id === id);
    if (!t) return [{ k: 'button', label: 'رجوع', onTap: () => setMenu({ kind: 'templates' }) }];
    return [
      { k: 'text', text: `${arDigits(t.squads.length)} فرق`, size: 14, tone: 'muted' },
      { k: 'button', label: 'استخدمه دلوقتي', onTap: () => apply(t) },
      {
        k: 'button',
        label: 'حدّثه بالتشكيلة الحالية',
        color: 'grey',
        disabled: !draft.current.squads.length,
        onTap: () => {
          setMenu(null);
          void run(
            async () => {
              await v6api.updateTemplate(roomId, t.id, { squads: draft.current.squads });
              return reloadTemplates();
            },
            'اتحدّث القالب',
            true,
          );
        },
      },
      {
        k: 'button',
        label: confirmDelete ? 'أكيد؟ امسحه' : 'امسح القالب',
        color: 'red',
        onTap: () => {
          if (!confirmDelete) {
            setMenu({ kind: 'one', id, confirmDelete: true });
            return;
          }
          setMenu(null);
          void run(
            async () => {
              await v6api.deleteTemplate(roomId, t.id);
              return attackRef.current
                ? reloadTemplates()
                : reloadRegion().then((r) => [r[0], saved.current] as [EditView, DraftV6]);
            },
            'القالب اتمسح',
            true,
          );
        },
      },
    ];
  };

  const trapBlocks = (): Block[] => {
    const th = trapHostRef.current;
    const cur = trapRef.current;
    const blocks: Block[] = [
      {
        k: 'text',
        text: 'اختار فخ للدفاع عن الإقليم ده، وبعدين اسحب علامته في وسط الميدان واضغط حفظ. الفخ بيشتغل مرة واحدة بس.',
        size: 13,
        tone: 'muted',
      },
    ];
    for (const id of ALL_TRAP_IDS) {
      const def = LOADOUT_V12.traps[id];
      const count = th?.charges[id] ?? 0;
      const isCurrent = cur?.id === id;
      blocks.push({
        k: 'row',
        title: `${def.nameAr}${isCurrent ? ' · موضوع ✓' : ''}`,
        subtitle: def.summaryAr,
        value: isCurrent ? 'حالي' : `عندك ${arDigits(count)}`,
        h: 72,
        ...(isCurrent || count > 0
          ? {
              onTap: () => {
                trapRef.current = { id, x: cur?.x ?? 200, y: cur?.y ?? 250 };
                setMenu(null);
                scene.current?.refresh();
                say(`اتحط ${def.nameAr} — اسحبه للمكان اللي تحبه واضغط حفظ`, 'info');
              },
            }
          : {}),
      });
    }
    if (cur) {
      blocks.push({
        k: 'button',
        label: 'شيل الفخ (بترجع الشحنة)',
        color: 'red',
        onTap: () => {
          trapRef.current = null;
          setMenu(null);
          scene.current?.refresh();
          say('اتشال الفخ — اضغط حفظ للتأكيد', 'info');
        },
      });
    }
    return blocks;
  };

  const kitBlocks = (): Block[] => {
    const host = kitHostRef.current;
    const kit = kitRef.current;
    const terrain = viewRef.current?.terrain ?? 'plain';
    if (!host || !kit || !kitSeen) return [];
    const set = (next: RegionKit, seen: Partial<NonNullable<typeof kitSeen>>) => {
      kitRef.current = next;
      setKitSeen({ buff: kitSeen.buff, trap: kitSeen.trap, ...seen });
      scene.current?.refresh();
    };
    const paid = savedKitRef.current?.trap ?? null;
    const trapNote =
      kitSeen.note ??
      (paid && kit.trap?.id === paid.id
        ? 'الفخ ده مدفوع، وهيفضل في الأرض لحد ما حد يدوسه.'
        : paid && kit.trap
          ? `هيتشال ${BATTLE_KIT.traps[paid.id].nameAr} اللي دفعت فيه، وتدفع في الجديد.`
          : 'الفخ بيفضل في الأرض لحد ما حد يدوسه، وبعدها تدفع في واحد جديد.');
    return [
      { k: 'heading', text: 'ميزة الدفاع' },
      ...kitPicker('defence', defenceBuffChoices(), kitSeen.buff, kit.buff, (c) =>
        set({ ...kit, buff: c.id }, { buff: c.id }),
      ),
      { k: 'heading', text: `الفخ · ${purseText(host.gold(), host.free)}` },
      ...kitPicker(
        'trap',
        trapChoices(host.free, paid?.id ?? null),
        kitSeen.trap,
        kit.trap?.id ?? null,
        (c) => {
          // A second tap takes an unpaid trap back; the paid one stays in the ground.
          if (kit.trap?.id === c.id) return set({ ...kit, trap: paid }, { trap: paid?.id ?? c.id });
          if (trapPrice(paid, { id: c.id, x: 0, y: 0 }) > host.gold() && !host.free)
            return set(kit, { trap: c.id, note: 'دهبك مش مكفّي الفخ ده.' });
          set(
            {
              ...kit,
              trap:
                paid?.id === c.id
                  ? paid
                  : placeKitTrap(c.id, kit.trap?.x ?? 200, kit.trap?.y ?? 250, terrain),
            },
            { trap: c.id },
          );
        },
      ),
      { k: 'text', text: trapNote, size: 14, tone: kitSeen.note ? 'bad' : 'gold', center: true },
      {
        k: 'button',
        label: kit.trap ? 'حدد مكانه على الأرض' : 'تمام',
        onTap: () => {
          setMenu(null);
          if (kitChanged())
            say(kit.trap ? 'اسحب الفخ لمكانه وبعدين احفظ' : 'دوس احفظ عشان الميزة تشتغل', 'info');
        },
      },
    ];
  };

  const submitName = () => {
    const n = name.trim();
    if (!n) return;
    setMenu(null);
    void run(
      async () => {
        await v6api.createTemplate(roomId, {
          name: n,
          kind,
          squads: draft.current.squads,
        });
        return reloadTemplates();
      },
      `اتعمل قالب «${n}»`,
      true,
    );
  };

  let panel = null;
  if (failed)
    panel = (
      <PanelCanvas
        mode="modal"
        label="التشكيلة"
        model={{
          title: 'التشكيلة',
          blocks: [
            { k: 'text', text: failed },
            { k: 'button', label: 'رجوع', onTap: () => finish() },
          ],
          onClose: () => finish(),
        }}
      />
    );
  else if (menu?.kind === 'templates')
    panel = (
      <PanelCanvas
        mode="modal"
        label="القوالب"
        model={{ title: 'القوالب', maxHeight: 0.85, blocks: sheetBlocks(), onClose: () => setMenu(null) }}
      />
    );
  else if (menu?.kind === 'one')
    panel = (
      <PanelCanvas
        mode="modal"
        label="قالب"
        model={{
          title: mine.find((x) => x.id === menu.id)?.name ?? 'قالب',
          blocks: oneBlocks(menu.id, !!menu.confirmDelete),
          onClose: () => setMenu({ kind: 'templates' }),
        }}
      />
    );
  else if (menu?.kind === 'name')
    panel = (
      <PanelCanvas
        mode="modal"
        label="اسم القالب"
        model={{
          title: 'قالب جديد',
          blocks: [
            {
              k: 'input',
              id: 'template-name',
              label: 'اسم القالب',
              value: name,
              maxLength: FORMATION.templateNameMax,
              onChange: setName,
              onEnter: submitName,
            },
            { k: 'text', text: 'اسم قصير زي "حدود" أو "التفاف يمين".', size: 14, tone: 'muted' },
            { k: 'button', label: 'احفظ', disabled: !name.trim(), onTap: submitName },
          ],
          onClose: () => setMenu(null),
        }}
      />
    );
  else if (menu?.kind === 'trap')
    panel = (
      <PanelCanvas
        mode="modal"
        label="فخ الدفاع"
        model={{ title: 'فخ الدفاع', maxHeight: 0.8, blocks: trapBlocks(), onClose: () => setMenu(null) }}
      />
    );
  else if (menu?.kind === 'kit')
    panel = (
      <PanelCanvas
        mode="modal"
        label="جهّز دفاعك"
        model={{
          title: 'جهّز دفاعك',
          maxHeight: 0.94,
          buffArt: true,
          blocks: kitBlocks(),
          onClose: () => setMenu(null),
        }}
      />
    );

  void deployedTotal;

  return createPortal(
    <div className="replay-overlay" role="dialog" aria-label="التشكيلة" dir="rtl">
      <div ref={host} className="world-map" dir="ltr" role="application" aria-label="لوح التشكيلة" />
      {panel}
    </div>,
    document.body,
  );
}
