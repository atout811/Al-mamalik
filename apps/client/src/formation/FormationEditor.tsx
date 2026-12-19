/**
 * Full-screen formation editor for one of my regions (step 8). React mounts the Phaser scene, keeps the draft
 * (so it survives a resize restart and a trip to the training arena), talks to the server, and shows the
 * template menu and the name box as in-game panels over the canvas.
 *
 * The editor is one history step above the region card: the phone's back gesture closes it, asking first when
 * something is not saved.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import { destroyGame, renderOnDemand } from '../ui/gameLife.ts';
import {
  autoFormation,
  expandTemplate,
  FORMATION,
  formationCounts,
  deployFormation,
  templateFromFormation,
  type FormationCell,
  type SimCounts,
  type FormationTemplateView,
  type RegionFormationView,
} from '@mamalik/shared';
import { api } from '../api.ts';
import { arDigits } from '../digits.ts';
import { errorMessage } from '../format.ts';
import { playerColor } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { factionForKingdom, PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import { TrainingArena } from '../arena/TrainingArena.tsx';
import { isCombatV4 } from '../rules.ts';
import { editorFor } from './editorFor.ts';
import { sameDraft, sameSquads, type Draft } from './draft.ts';
import { forecastLine, forecastMatchup, type ForecastEnemy } from './forecast.ts';
import { FormationScene } from './FormationScene.ts';
import { FormationEditorV5, type AttackSourceV5 } from './FormationEditorV5.tsx';
import { FormationEditorV6, type AttackSourceV6 } from './FormationEditorV6.tsx';

const toDraft = (v: RegionFormationView): Draft => ({ cells: [...v.cells], fortPieces: [...v.fortPieces] });

/**
 * Step 9: the editor in attack mode, for a march being planned or an army on its road. No fort pieces, up to 8
 * squads, attack templates only; loading and saving go through the caller.
 */
export type AttackSource = {
  title: string;
  terrain: RegionFormationView['terrain'];
  /** The region being attacked: picks the river's ford lane (the sim uses the same key). */
  targetRegionId?: string | null;
  templates: readonly FormationTemplateView[];
  load: () => Promise<{ units: SimCounts; cells: readonly FormationCell[] }>;
  save: (cells: readonly FormationCell[]) => Promise<readonly FormationCell[]>;
  /** What is known of the defenders (plan preview); null = not known. */
  enemy?: ForecastEnemy | null;
};

const attackView = (
  a: AttackSource,
  units: SimCounts,
  cells: readonly FormationCell[],
  templates: readonly FormationTemplateView[],
): RegionFormationView => ({
  regionId: 'attack',
  regionName: a.title,
  terrain: a.terrain,
  fortLevel: 0,
  barracksLevel: 0,
  garrison: units,
  homeGuard: 0,
  cells: [...cells],
  fortPieces: [],
  source: cells.length ? 'saved' : 'auto',
  templateId: null,
  templates: templates.filter((t) => t.kind === 'attack'),
});

type Menu = { kind: 'templates'; confirmDelete?: boolean } | { kind: 'name'; templateId: string | null };

/** The editor for the season's ruleset: Combat V5 gets the free-form arena editor, the others the cell board. */
export function FormationEditor(props: EditorProps) {
  const { attack, demoView, ...rest } = props;
  const which = editorFor(attack);
  if (which === 'v6')
    return <FormationEditorV6 {...rest} {...(attack ? { attack: attack as AttackSourceV6 } : {})} />;
  if (which === 'v5')
    return <FormationEditorV5 {...rest} {...(attack ? { attack: attack as AttackSourceV5 } : {})} />;
  if (which === null) return null;
  return (
    <FormationEditorV4
      {...rest}
      {...(attack ? { attack: attack as AttackSource } : {})}
      {...(demoView ? { demoView } : {})}
    />
  );
}

type EditorProps = Omit<Parameters<typeof FormationEditorV4>[0], 'attack'> & {
  attack?: AttackSource | AttackSourceV5 | AttackSourceV6;
};

function FormationEditorV4({
  roomId,
  regionId,
  color,
  onClose,
  onBarracks,
  attack,
  demoView,
  incoming = null,
  navBack,
}: {
  roomId: string;
  regionId: string;
  /** My kingdom's colour index. */
  color: number;
  onClose: () => void;
  /** Empty garrison: back to the region card, where the barracks trains. */
  onBarracks: () => void;
  attack?: AttackSource;
  /** DEV-only preloaded defence view (`FormationDemo`). */
  demoView?: RegionFormationView;
  /** Defence: the army coming at this region, as far as the warning tells (plan preview). */
  incoming?: ForecastEnemy | null;
  /**
   * The season's navigation stack owns the history entry (seasonNav.ts). The editor hands it its answer to the
   * back gesture: true = closed, false = unsaved changes (it asks first and stays).
   */
  navBack: (onBack: (() => boolean) | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<FormationScene | null>(null);
  const [view, setView] = useState<RegionFormationView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const viewRef = useRef<RegionFormationView | null>(null);
  const draft = useRef<Draft>({ cells: [], fortPieces: [] });
  const saved = useRef<Draft>({ cells: [], fortPieces: [] });
  const busy = useRef(false);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [name, setName] = useState('');
  const [trial, setTrial] = useState(false);
  const closing = useRef(false);
  const actions = useRef({ onClose, onBarracks });
  actions.current = { onClose, onBarracks };

  const say = (text: string, kind: 'info' | 'good' | 'bad' = 'info') => scene.current?.toast(text, kind);

  const adopt = useCallback((v: RegionFormationView, keepDraft = false) => {
    viewRef.current = v;
    setView(v);
    saved.current = toDraft(v);
    if (!keepDraft) draft.current = toDraft(v);
    scene.current?.refresh();
  }, []);

  const attackRef = useRef(attack);
  attackRef.current = attack;
  const demoViewRef = useRef(demoView);
  demoViewRef.current = demoView;
  const incomingRef = useRef(incoming);
  incomingRef.current = incoming;
  useEffect(() => {
    const dv = demoViewRef.current;
    if (dv) {
      adopt(dv);
      return;
    }
    const a = attackRef.current;
    if (a) {
      a.load()
        .then(({ units, cells }) => {
          const fullDeployment = isCombatV4();
          const initial = cells.length
            ? fullDeployment
              ? deployFormation(cells, units)
              : cells
            : autoFormation(units, 0, 'attack', { fullDeployment });
          adopt(attackView(a, units, initial, a.templates));
        })
        .catch((err) => setFailed(errorMessage(err)));
      return;
    }
    api
      .regionFormation(roomId, regionId)
      .then(({ formation }) => adopt(formation))
      .catch((err) => setFailed(errorMessage(err)));
  }, [roomId, regionId, adopt]);

  const finish = useCallback((then?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    (then ?? actions.current.onClose)();
  }, []);

  // The back gesture (through the season's nav): closes, or asks first when something is not saved.
  useEffect(() => {
    navBack(() => {
      if (closing.current) return true;
      if (sameDraft(draft.current, saved.current)) {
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

  /** Runs one server call; the answer becomes the truth on screen. */
  const run = useCallback(
    async (call: () => Promise<RegionFormationView | null>, ok?: string, keepDraft = false) => {
      if (busy.current) return false;
      busy.current = true;
      scene.current?.refresh();
      try {
        const v = await call();
        if (v) adopt(v, keepDraft);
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

  const save = useCallback(
    async (after?: () => void) => {
      const v = viewRef.current;
      if (!v) return;
      const current = draft.current;
      const d = isCombatV4()
        ? { ...current, cells: deployFormation(current.cells, v.garrison, current.fortPieces) }
        : current;
      const a = attackRef.current;
      if (a) {
        const done = await run(
          async () => attackView(a, v.garrison, await a.save(d.cells), v.templates),
          'اتحفظت تشكيلة الهجوم',
        );
        if (done) after?.();
        return;
      }
      const linked = v.templates.find((t) => t.id === v.templateId);
      const keepLink = linked && sameSquads(d, saved.current);
      const done = await run(
        async () =>
          (keepLink
            ? await api.linkFormation(roomId, regionId, { templateId: linked.id, fortPieces: d.fortPieces })
            : await api.saveFormation(roomId, regionId, d)
          ).formation,
        linked && !keepLink ? `اتحفظت، واتفكت من قالب «${linked.name}»` : 'اتحفظت التشكيلة',
      );
      if (done) after?.();
    },
    [roomId, regionId, run],
  );

  // Boot the Phaser game (textures, sprites) while the formation is still on its way from the server; the
  // scene waits for the first view, then draws.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    // Same 2× ceiling as the map: a 3× phone fills 2.25 times the pixels for no visible gain in pixel art.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (game || stopped) return;
      const s = new FormationScene(
        {
          get regionName() {
            return viewRef.current?.regionName ?? '';
          },
          kind: attackRef.current ? 'attack' : 'defence',
          fordKey: attackRef.current ? (attackRef.current.targetRegionId ?? undefined) : regionId,
          faction: factionForKingdom(color),
          color,
          tint: playerColor(color),
          draft: () => draft.current,
          saved: () => saved.current,
          view: () => viewRef.current as RegionFormationView,
          busy: () => busy.current,
          onChange: (d) => (draft.current = d),
          onSave: () => void save(),
          onSaveAndClose: () => void save(() => finish()),
          onTrial: () => setTrial(true),
          onTemplates: () => setMenu({ kind: 'templates' }),
          onClose: () => finish(),
          onBarracks: () => finish(() => actions.current.onBarracks()),
          presets: !!attackRef.current,
          forecast: (cells) => {
            const a = attackRef.current;
            const enemy = a ? (a.enemy ?? null) : incomingRef.current;
            if (!a && !enemy) return 'التوقع: مفيش جيش جاي عليك دلوقتي';
            const f = forecastMatchup(
              isCombatV4() ? (viewRef.current?.garrison ?? {}) : formationCounts(cells),
              enemy,
              {
                mineDefends: !a,
                myFortLevel: viewRef.current?.fortLevel ?? 0,
              },
            );
            return forecastLine(f, enemy);
          },
        },
        dpr,
      );
      scene.current = s;
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: s,
        banner: false,
        ...PIXEL_ART_CONFIG,
        audio: { noAudio: true },
        input: { keyboard: false, mouse: true, touch: true, gamepad: false },
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.max(1, Math.round(el.clientWidth * dpr)),
          height: Math.max(1, Math.round(el.clientHeight * dpr)),
        },
      });
      renderOnDemand(game, {
        heartbeatMs: Infinity,
        isBusy: () => s.isRenderBusy(),
      });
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
  }, [color, save, finish, regionId]);

  // ---------------------------------------------------------------- template menu

  const v = view;
  const current = v?.templates.find((t) => t.id === v.templateId);
  const defence = v?.templates.filter((t) => t.kind === 'defence') ?? [];
  const asTemplate = () =>
    templateFromFormation(draft.current.cells, viewRef.current?.garrison ?? {}, isCombatV4());

  const link = (t: FormationTemplateView | null) => {
    setMenu(null);
    void run(
      async () =>
        t
          ? (
              await api.linkFormation(roomId, regionId, {
                templateId: t.id,
                fortPieces: draft.current.fortPieces,
              })
            ).formation
          : (await api.saveFormation(roomId, regionId, draft.current)).formation,
      t ? `الإقليم اتربط بقالب «${t.name}»` : 'الإقليم اتفك من القالب',
    );
  };

  /** Attack mode: fill the board from an attack template, or keep this board as a new one. */
  const attackBlocks = (): Block[] => {
    const blocks: Block[] = [];
    const list = v?.templates ?? [];
    if (!list.length)
      blocks.push({
        k: 'text',
        text: 'مفيش قوالب هجوم لسه. احفظ التشكيلة دي كقالب، وتختاره في أي هجوم جاي.',
        size: 15,
      });
    for (const t of list)
      blocks.push({
        k: 'row',
        title: t.name,
        subtitle: `${arDigits(t.cells.length)} فرق`,
        value: 'استخدمه',
        h: 64,
        onTap: () => {
          setMenu(null);
          draft.current = {
            cells: expandTemplate(t.cells, viewRef.current?.garrison ?? {}, {
              kind: 'attack',
              fullDeployment: isCombatV4(),
            }),
            fortPieces: [],
          };
          scene.current?.refresh();
          say(`اترتبت على قالب «${t.name}»، احفظ لو عجبتك`, 'good');
        },
      });
    if (list.length < FORMATION.templatesMax)
      blocks.push({
        k: 'button',
        label: 'احفظ التشكيلة كقالب هجوم',
        onTap: () => {
          setName(`هجوم ${arDigits(list.length + 1)}`);
          setMenu({ kind: 'name', templateId: null });
        },
      });
    return blocks;
  };

  const templateBlocks = (confirmDelete: boolean): Block[] => {
    if (attackRef.current) return attackBlocks();
    const blocks: Block[] = [];
    if (!defence.length)
      blocks.push({
        k: 'text',
        text: 'مفيش قوالب لسه. احفظ التشكيلة دي كقالب، واربط بيه أقاليم تانية: لما تعدّله، كلهم بيتعدلوا.',
        size: 15,
      });
    for (const t of defence)
      blocks.push({
        k: 'row',
        title: t.id === v?.templateId ? `${t.name} ✓` : t.name,
        subtitle: `${arDigits(t.cells.length)} فرق · ${arDigits(t.linked)} إقليم مربوط${t.isDefault ? ' · الافتراضي' : ''}`,
        value: t.id === v?.templateId ? 'مربوط' : 'اربط',
        h: 64,
        onTap: () => (t.id === v?.templateId ? undefined : link(t)),
      });
    if (current) {
      blocks.push({ k: 'heading', text: `قالب «${current.name}»` });
      if (!sameSquads(draft.current, saved.current))
        blocks.push({
          k: 'button',
          label: `حدّث «${current.name}» بالتشكيلة دي`,
          onTap: () => {
            setMenu(null);
            void run(
              async () => {
                await api.updateTemplate(roomId, current.id, { cells: asTemplate() });
                return (
                  await api.linkFormation(roomId, regionId, {
                    templateId: current.id,
                    fortPieces: draft.current.fortPieces,
                  })
                ).formation;
              },
              `اتحدّث القالب، و${arDigits(current.linked)} إقليم اتعدلوا معاه`,
            );
          },
        });
      blocks.push({
        k: 'buttons',
        items: [
          { label: 'فكّ الإقليم', color: 'grey', onTap: () => link(null) },
          {
            label: 'غيّر الاسم',
            color: 'grey',
            onTap: () => {
              setName(current.name);
              setMenu({ kind: 'name', templateId: current.id });
            },
          },
        ],
      });
      blocks.push({
        k: 'buttons',
        items: [
          ...(current.isDefault
            ? []
            : [
                {
                  label: 'خليه الافتراضي',
                  color: 'grey' as const,
                  onTap: () => {
                    setMenu(null);
                    void run(
                      async () => {
                        await api.updateTemplate(roomId, current.id, { isDefault: true });
                        return (await api.regionFormation(roomId, regionId)).formation;
                      },
                      'أي إقليم جديد هياخد القالب ده',
                      true,
                    );
                  },
                },
              ]),
          {
            label: confirmDelete ? 'أكيد؟ امسحه' : 'امسح القالب',
            color: 'red' as const,
            onTap: () => {
              if (!confirmDelete) {
                setMenu({ kind: 'templates', confirmDelete: true });
                return;
              }
              setMenu(null);
              void run(
                async () => {
                  await api.deleteTemplate(roomId, current.id);
                  return (await api.regionFormation(roomId, regionId)).formation;
                },
                'القالب اتمسح، والأقاليم فضلت على فرقها',
                true,
              );
            },
          },
        ],
      });
    }
    if ((v?.templates.length ?? 0) < FORMATION.templatesMax)
      blocks.push({
        k: 'button',
        label: 'احفظ التشكيلة كقالب جديد',
        onTap: () => {
          setName(`قالب ${arDigits((v?.templates.length ?? 0) + 1)}`);
          setMenu({ kind: 'name', templateId: null });
        },
      });
    else
      blocks.push({
        k: 'text',
        text: `عندك ${arDigits(FORMATION.templatesMax)} قوالب، وده الحد.`,
        size: 14,
        tone: 'muted',
      });
    return blocks;
  };

  const submitName = (templateId: string | null) => {
    const n = name.trim();
    if (!n) return;
    setMenu(null);
    if (templateId) {
      void run(
        async () => {
          await api.updateTemplate(roomId, templateId, { name: n });
          return (await api.regionFormation(roomId, regionId)).formation;
        },
        'اتغير الاسم',
        true,
      );
      return;
    }
    const a = attackRef.current;
    if (a) {
      void run(
        async () => {
          const { templates } = await api.createTemplate(roomId, {
            name: n,
            kind: 'attack',
            cells: templateFromFormation(draft.current.cells, viewRef.current?.garrison ?? {}, isCombatV4()),
          });
          const cur = viewRef.current;
          return cur ? attackView(a, cur.garrison, saved.current.cells, templates) : null;
        },
        `اتعمل قالب الهجوم «${n}»`,
        true,
      );
      return;
    }
    void run(async () => {
      const { id } = await api.createTemplate(roomId, {
        name: n,
        cells: asTemplate(),
        isDefault: !(viewRef.current?.templates.some((t) => t.isDefault) ?? false),
      });
      return (
        await api.linkFormation(roomId, regionId, { templateId: id, fortPieces: draft.current.fortPieces })
      ).formation;
    }, `اتعمل قالب «${n}» والإقليم اتربط بيه`);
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
        model={{
          title: 'القوالب',
          maxHeight: 0.85,
          blocks: templateBlocks(!!menu.confirmDelete),
          onClose: () => setMenu(null),
        }}
      />
    );
  else if (menu?.kind === 'name')
    panel = (
      <PanelCanvas
        mode="modal"
        label="اسم القالب"
        model={{
          title: menu.templateId ? 'اسم جديد للقالب' : 'قالب جديد',
          blocks: [
            {
              k: 'input',
              id: 'template-name',
              label: 'اسم القالب',
              value: name,
              maxLength: FORMATION.templateNameMax,
              onChange: setName,
              onEnter: () => submitName(menu.templateId),
            },
            {
              k: 'text',
              text: 'اسم قصير زي "حدود" أو "داخلي".',
              size: 14,
              tone: 'muted',
            },
            { k: 'button', label: 'احفظ', disabled: !name.trim(), onTap: () => submitName(menu.templateId) },
          ],
          onClose: () => setMenu(null),
        }}
      />
    );

  return createPortal(
    <div className="replay-overlay" role="dialog" aria-label="التشكيلة" dir="rtl">
      <div ref={host} className="world-map" dir="ltr" role="application" aria-label="لوح التشكيلة" />
      {panel}
      {trial && v && (
        <TrainingArena
          roomId={roomId}
          squads={
            isCombatV4()
              ? deployFormation(draft.current.cells, v.garrison, draft.current.fortPieces)
              : draft.current.cells.map((c) => ({ ...c }))
          }
          originalSquads={saved.current.cells.map((c) => ({ ...c }))}
          armyName={`تشكيلة ${v.regionName}`}
          initialTerrain={v.terrain}
          onClose={() => setTrial(false)}
        />
      )}
    </div>,
    document.body,
  );
}
