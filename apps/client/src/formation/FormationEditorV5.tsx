/**
 * Combat V5 formation editor host (the V5 twin of `FormationEditor.tsx`): React mounts the Phaser scene
 * (`FormationSceneV5`), keeps the draft, talks to the server through `v5api`, and shows the template menu and
 * the name box as in-game panels over the canvas. Opened by `FormationEditor` when the season is Combat V5.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import {
  FORMATION,
  templateFromFormationV5,
  type FormationCellV5,
  type FormationTemplateViewV5,
  type SimCounts,
  type SimV5Arena,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { errorMessage } from '../format.ts';
import { destroyGame, renderOnDemand } from '../ui/gameLife.ts';
import { playerColor } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { factionForKingdom, PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import {
  autoDraft,
  defenceBody,
  draftFromTemplate,
  finalizeDraft,
  sameDraftV5,
  toDraftV5,
  type DraftV5,
} from './draftV5.ts';
import { applyPresetV5, forecastLine, forecastMatchup, type ForecastEnemy } from './forecast.ts';
import { FormationSceneV5 } from './FormationSceneV5.ts';
import { v5api } from './v5api.ts';

/** An army's attack plan in a V5 season: the arena of the region it marches on, up to the arena's squad cap. */
export type AttackSourceV5 = {
  combat: 'v5';
  title: string;
  targetRegionId?: string | null;
  templates: readonly FormationTemplateViewV5[];
  load: () => Promise<{ units: SimCounts; cells: readonly FormationCellV5[]; arena: SimV5Arena }>;
  save: (cells: readonly FormationCellV5[]) => Promise<readonly FormationCellV5[]>;
  enemy?: ForecastEnemy | null;
};

/** What the editor needs of a region or an army. */
interface EditView {
  regionName: string;
  arena: SimV5Arena;
  garrison: SimCounts;
  fortLevel: number;
  homeGuard: number;
  templates: readonly FormationTemplateViewV5[];
  templateId: string | null;
  autoSource: boolean;
}

type Menu = { kind: 'templates'; confirmDelete?: boolean } | { kind: 'name'; templateId: string | null };

const sameSquads = (a: DraftV5, b: DraftV5) =>
  sameDraftV5({ ...a, fortPieces: [] }, { ...b, fortPieces: [] });

export function FormationEditorV5({
  roomId,
  regionId,
  color,
  onClose,
  onBarracks,
  attack,
  incoming = null,
  navBack,
}: {
  roomId: string;
  regionId: string;
  color: number;
  onClose: () => void;
  onBarracks: () => void;
  attack?: AttackSourceV5;
  incoming?: ForecastEnemy | null;
  navBack: (onBack: (() => boolean) | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<FormationSceneV5 | null>(null);
  const [view, setView] = useState<EditView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const viewRef = useRef<EditView | null>(null);
  const draft = useRef<DraftV5>({ cells: [], fortPieces: [] });
  const saved = useRef<DraftV5>({ cells: [], fortPieces: [] });
  const busy = useRef(false);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [name, setName] = useState('');
  const closing = useRef(false);
  const actions = useRef({ onClose, onBarracks });
  actions.current = { onClose, onBarracks };
  const attackRef = useRef(attack);
  attackRef.current = attack;
  const incomingRef = useRef(incoming);
  incomingRef.current = incoming;

  const say = (text: string, kind: 'info' | 'good' | 'bad' = 'info') => scene.current?.toast(text, kind);

  const adopt = useCallback((v: EditView, d: DraftV5, keepDraft = false) => {
    viewRef.current = v;
    setView(v);
    saved.current = d;
    if (!keepDraft) draft.current = { cells: [...d.cells], fortPieces: [...d.fortPieces] };
    scene.current?.refresh();
  }, []);

  const fromRegion = (
    f: Awaited<ReturnType<typeof v5api.regionFormation>>['formation'],
  ): [EditView, DraftV5] => [
    {
      regionName: f.regionName,
      arena: f.arena,
      garrison: f.garrison,
      fortLevel: f.fortLevel,
      homeGuard: f.homeGuard,
      templates: f.templates,
      templateId: f.templateId,
      autoSource: f.source === 'auto',
    },
    toDraftV5(f),
  ];

  const fromAttack = (
    a: AttackSourceV5,
    r: { units: SimCounts; cells: readonly FormationCellV5[]; arena: SimV5Arena },
    templates: readonly FormationTemplateViewV5[],
  ): [EditView, DraftV5] => {
    const d = finalizeDraft(
      r.arena,
      'attack',
      r.cells.length
        ? toDraftV5({ cells: r.cells })
        : autoDraft(r.arena, 'attack', { cells: [], fortPieces: [] }, r.units),
      r.units,
    );
    return [
      {
        regionName: a.title,
        arena: r.arena,
        garrison: r.units,
        fortLevel: 0,
        homeGuard: 0,
        templates: templates.filter((t) => t.kind === 'attack'),
        templateId: null,
        autoSource: !r.cells.length,
      },
      d,
    ];
  };

  useEffect(() => {
    const a = attackRef.current;
    if (a) {
      a.load()
        .then((r) => adopt(...fromAttack(a, r, a.templates)))
        .catch((err) => setFailed(errorMessage(err)));
      return;
    }
    v5api
      .regionFormation(roomId, regionId)
      .then(({ formation }) => adopt(...fromRegion(formation)))
      .catch((err) => setFailed(errorMessage(err)));
  }, [roomId, regionId, adopt]);

  const finish = useCallback((then?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    (then ?? actions.current.onClose)();
  }, []);

  useEffect(() => {
    navBack(() => {
      if (closing.current) return true;
      if (sameDraftV5(draft.current, saved.current)) {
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
    async (call: () => Promise<[EditView, DraftV5] | null>, ok?: string, keepDraft = false) => {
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

  const reloadRegion = async (): Promise<[EditView, DraftV5]> =>
    fromRegion((await v5api.regionFormation(roomId, regionId)).formation);

  const save = useCallback(
    async (after?: () => void) => {
      const v = viewRef.current;
      if (!v) return;
      const a = attackRef.current;
      const d = finalizeDraft(v.arena, a ? 'attack' : 'defence', draft.current, v.garrison);
      if (a) {
        const done = await run(async () => {
          const cells = await a.save(d.cells);
          return [v, toDraftV5({ cells })] as [EditView, DraftV5];
        }, 'اتحفظت تشكيلة الهجوم');
        if (done) after?.();
        return;
      }
      const linked = v.templates.find((t) => t.id === v.templateId);
      const keepLink = linked && sameSquads(d, saved.current);
      const done = await run(
        async () =>
          fromRegion(
            (keepLink
              ? await v5api.linkFormation(roomId, regionId, {
                  templateId: linked.id,
                  fortPieces: d.fortPieces,
                })
              : await v5api.saveFormation(roomId, regionId, defenceBody(d))
            ).formation,
          ),
        linked && !keepLink ? `اتحفظت، واتفكت من قالب «${linked.name}»` : 'اتحفظت التشكيلة',
      );
      if (done) after?.();
    },
    [roomId, regionId, run],
  );

  // Boot the Phaser game while the formation is still on its way from the server; the scene waits for it.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (game || stopped) return;
      const s = new FormationSceneV5(
        {
          get regionName() {
            return viewRef.current?.regionName ?? '';
          },
          kind: attackRef.current ? 'attack' : 'defence',
          faction: factionForKingdom(color),
          color,
          tint: playerColor(color),
          arena: () => viewRef.current?.arena ?? null,
          garrison: () => viewRef.current?.garrison ?? {},
          homeGuard: () => viewRef.current?.homeGuard ?? 0,
          templateLabel: () => {
            const v = viewRef.current;
            const t = v?.templates.find((x) => x.id === v.templateId);
            if (t) return attackRef.current ? t.name : `القالب: ${t.name}`;
            return !attackRef.current && v?.autoSource && sameDraftV5(draft.current, saved.current)
              ? 'القالب: تلقائي'
              : '';
          },
          draft: () => draft.current,
          saved: () => saved.current,
          busy: () => busy.current,
          onChange: (d) => (draft.current = d),
          onSave: () => void save(),
          onSaveAndClose: () => void save(() => finish()),
          onTemplates: () => setMenu({ kind: 'templates' }),
          onClose: () => finish(),
          onBarracks: () => finish(() => actions.current.onBarracks()),
          forecast: () => {
            const a = attackRef.current;
            const enemy = a ? (a.enemy ?? null) : incomingRef.current;
            if (!a && !enemy) return 'التوقع: مفيش جيش جاي عليك دلوقتي';
            const f = forecastMatchup(viewRef.current?.garrison ?? {}, enemy, {
              mineDefends: !a,
              myFortLevel: viewRef.current?.fortLevel ?? 0,
            });
            return forecastLine(f, enemy);
          },
          ...(attackRef.current
            ? {
                onPreset: (id) => {
                  const v = viewRef.current;
                  if (!v) return;
                  const cells = applyPresetV5(id, v.garrison, v.arena);
                  if (!cells.length) {
                    say('مفيش جنود كفاية للتشكيلة دي', 'bad');
                    return;
                  }
                  draft.current = { cells, fortPieces: [] };
                  scene.current?.refresh();
                  say('التشكيلة جاهزة ✓', 'good');
                },
              }
            : {}),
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
      renderOnDemand(game, { heartbeatMs: Infinity, isBusy: () => s.isRenderBusy() });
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
  const asTemplate = () => templateFromFormationV5(draft.current.cells, viewRef.current?.garrison ?? {});

  const link = (t: FormationTemplateViewV5 | null) => {
    setMenu(null);
    void run(
      async () =>
        fromRegion(
          (t
            ? await v5api.linkFormation(roomId, regionId, {
                templateId: t.id,
                fortPieces: draft.current.fortPieces,
              })
            : await v5api.saveFormation(roomId, regionId, defenceBody(draft.current))
          ).formation,
        ),
      t ? `الإقليم اتربط بقالب «${t.name}»` : 'الإقليم اتفك من القالب',
    );
  };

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
          const cur = viewRef.current;
          if (!cur) return;
          draft.current = draftFromTemplate(cur.arena, 'attack', t.cells, cur.garrison, []);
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
                await v5api.updateTemplate(roomId, current.id, { cells: asTemplate() });
                return fromRegion(
                  (
                    await v5api.linkFormation(roomId, regionId, {
                      templateId: current.id,
                      fortPieces: draft.current.fortPieces,
                    })
                  ).formation,
                );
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
                        await v5api.updateTemplate(roomId, current.id, { isDefault: true });
                        return reloadRegion();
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
                  await v5api.deleteTemplate(roomId, current.id);
                  return reloadRegion();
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
          await v5api.updateTemplate(roomId, templateId, { name: n });
          return reloadRegion();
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
          const { templates } = await v5api.createTemplate(roomId, {
            name: n,
            kind: 'attack',
            cells: asTemplate(),
          });
          const cur = viewRef.current;
          return cur
            ? ([{ ...cur, templates: templates.filter((t) => t.kind === 'attack') }, saved.current] as [
                EditView,
                DraftV5,
              ])
            : null;
        },
        `اتعمل قالب الهجوم «${n}»`,
        true,
      );
      return;
    }
    void run(async () => {
      const { id } = await v5api.createTemplate(roomId, {
        name: n,
        cells: asTemplate(),
        isDefault: !(viewRef.current?.templates.some((t) => t.isDefault) ?? false),
      });
      return fromRegion(
        (
          await v5api.linkFormation(roomId, regionId, {
            templateId: id,
            fortPieces: draft.current.fortPieces,
          })
        ).formation,
      );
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
            { k: 'text', text: 'اسم قصير زي "حدود" أو "داخلي".', size: 14, tone: 'muted' },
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
    </div>,
    document.body,
  );
}
