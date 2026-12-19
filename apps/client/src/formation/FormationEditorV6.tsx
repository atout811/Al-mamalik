/**
 * Combat V6 formation editor host: React mounts the Phaser scene (`FormationSceneV6`), keeps the draft, talks to the
 * server through `v6api`, and shows the template sheet and the name box as in-game panels over the canvas (same
 * pattern as `FormationEditorV5`). Opened by `FormationEditor` when the season is Combat V6: from the region card
 * (defence formation) and from the march / army flow (attack formation).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import {
  FORMATION,
  countsOfV6,
  totalV6,
  type CountsV6,
  type FormationFighterV6,
  type FormationTemplateViewV6,
  type RegionFormationViewV6,
  type V6Unit,
} from '@mamalik/shared';
import { ApiRequestError } from '../api.ts';
import { arDigits } from '../digits.ts';
import { errorMessage } from '../format.ts';
import { destroyGame, renderOnDemand } from '../ui/gameLife.ts';
import { playerColor } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import { autoDraftV6, draftFromTemplateV6, sameDraftV6, type DraftV6 } from './draftV6.ts';
import { FormationSceneV6, type TerrainV6 } from './FormationSceneV6.ts';
import { levelsState, refreshLevels, subscribeLevels } from './levelsV6.ts';
import { v6api } from './v6api.ts';

/** An army's attack formation in a V6 season (a march being planned, or a standing army). */
export type AttackSourceV6 = {
  combat: 'v6';
  title: string;
  terrain: TerrainV6;
  /** A standing army can be previewed on the server; a march still being planned cannot yet. */
  armyId: string | null;
  /** Target region when its garrison was scouted: the preview uses the report. */
  scoutedRegionId?: string | null;
  templates: readonly FormationTemplateViewV6[];
  load: () => Promise<{ units: CountsV6; fighters: readonly FormationFighterV6[] }>;
  save: (fighters: readonly FormationFighterV6[]) => Promise<readonly FormationFighterV6[]>;
};

interface EditView {
  title: string;
  terrain: TerrainV6;
  roster: CountsV6;
  templates: readonly FormationTemplateViewV6[];
  templateId: string | null;
  autoSource: boolean;
}

type Menu = { kind: 'templates' } | { kind: 'one'; id: string; confirmDelete?: boolean } | { kind: 'name' };

export function FormationEditorV6({
  roomId,
  regionId,
  color,
  onClose,
  onBarracks,
  attack,
  navBack,
}: {
  roomId: string;
  regionId: string;
  color: number;
  onClose: () => void;
  onBarracks: () => void;
  attack?: AttackSourceV6;
  navBack: (onBack: (() => boolean) | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<FormationSceneV6 | null>(null);
  const [view, setView] = useState<EditView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const viewRef = useRef<EditView | null>(null);
  const draft = useRef<DraftV6>({ fighters: [] });
  const saved = useRef<DraftV6>({ fighters: [] });
  const levels = useRef<Partial<Record<V6Unit, number>>>({});
  const noteRef = useRef('');
  const busy = useRef(false);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [name, setName] = useState('');
  const closing = useRef(false);
  const actions = useRef({ onClose, onBarracks });
  actions.current = { onClose, onBarracks };
  const attackRef = useRef(attack);
  attackRef.current = attack;

  const say = (text: string, kind: 'info' | 'good' | 'bad' = 'info') => scene.current?.toast(text, kind);
  const kind = attack ? 'attack' : 'defence';

  const adopt = useCallback((v: EditView, d: DraftV6, keepDraft = false) => {
    viewRef.current = v;
    setView(v);
    saved.current = d;
    if (!keepDraft) draft.current = { fighters: [...d.fighters] };
    scene.current?.refresh();
  }, []);

  const fromRegion = (f: RegionFormationViewV6): [EditView, DraftV6] => [
    {
      title: `تشكيلة ${f.regionName}`,
      terrain: f.terrain,
      roster: f.garrison,
      templates: f.templates,
      templateId: f.templateId,
      autoSource: f.source === 'auto',
    },
    { fighters: f.fighters },
  ];

  useEffect(() => {
    // Same levels source as the training and upgrade sheets: a finished upgrade redraws the badges here too.
    const a = attackRef.current;
    if (a) {
      a.load()
        .then((r) => {
          const fighters = r.fighters.length ? r.fighters : autoDraftV6(r.units).fighters;
          adopt(
            {
              title: a.title,
              terrain: a.terrain,
              roster: r.units,
              templates: a.templates.filter((t) => t.kind === 'attack'),
              templateId: null,
              autoSource: !r.fighters.length,
            },
            { fighters },
          );
          // A fresh march: the auto layout is only a suggestion until saved, so the draft differs from "saved".
          if (!r.fighters.length) saved.current = { fighters: [] };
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

  // Same levels source as the training and upgrade sheets: a finished upgrade redraws the badges here too.
  useEffect(() => {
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
      if (sameDraftV6(draft.current, saved.current)) {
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

  const save = useCallback(
    async (after?: () => void) => {
      const v = viewRef.current;
      if (!v) return false;
      const a = attackRef.current;
      const done = await run(
        async () => {
          if (a) {
            const fighters = await a.save(draft.current.fighters);
            return [v, { fighters }] as [EditView, DraftV6];
          }
          return fromRegion((await v6api.saveFormation(roomId, regionId, draft.current.fighters)).formation);
        },
        a ? 'اتحفظت تشكيلة الهجوم' : 'اتحفظت التشكيلة',
      );
      if (done) after?.();
      return done;
    },
    [roomId, regionId, run],
  );

  /** "جرّب": saves first (the server tests the saved formation), then shows the win rate. */
  const preview = useCallback(async () => {
    const a = attackRef.current;
    if (busy.current) return;
    if (!draft.current.fighters.length) {
      say('حط جنود الأول', 'bad');
      return;
    }
    // A march still being planned has no army to save: its draft goes to the preview as it is.
    const inline = !!a && !a.armyId;
    if (!inline && !sameDraftV6(draft.current, saved.current) && !(await save())) return;
    busy.current = true;
    noteRef.current = 'بنجرّب…';
    scene.current?.refresh();
    try {
      const mine = inline ? { fighters: draft.current.fighters } : a ? { armyId: a.armyId as string } : { regionId };
      const terrain = viewRef.current?.terrain;
      const mirror = { comp: countsOfV6(draft.current.fighters) as Record<string, number> };
      let against: { scoutedRegionId?: string; comp?: Record<string, number> } = mirror;
      if (a?.scoutedRegionId) against = { scoutedRegionId: a.scoutedRegionId };
      let mirrored = !a?.scoutedRegionId;
      let res;
      try {
        res = await v6api.preview(roomId, { mine, against, ...(terrain ? { terrain } : {}) });
      } catch (err) {
        if (!(err instanceof ApiRequestError) || !a?.scoutedRegionId || err.status === 429) throw err;
        mirrored = true;
        res = await v6api.preview(roomId, { mine, against: mirror, ...(terrain ? { terrain } : {}) });
      }
      const p = res.preview;
      noteRef.current = `فوزك ${arDigits(p.winPct)}% من ${arDigits(p.games)} تجربة ${
        mirrored ? '(ضد نسخة منك)' : p.enemyEstimated ? '(العدو تقدير)' : ''
      }`;
    } catch (err) {
      noteRef.current = '';
      say(errorMessage(err), 'bad');
    } finally {
      busy.current = false;
      scene.current?.refresh();
    }
  }, [roomId, regionId, save]);

  // Boot the Phaser game while the formation is still on its way from the server; the scene waits for it.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (game || stopped) return;
      const s = new FormationSceneV6(
        {
          get title() {
            return viewRef.current?.title ?? attackRef.current?.title ?? '';
          },
          kind: attackRef.current ? 'attack' : 'defence',
          terrain: () => viewRef.current?.terrain ?? attackRef.current?.terrain ?? 'plain',
          tint: playerColor(color),
          color,
          roster: () => viewRef.current?.roster ?? null,
          levels: () => levels.current,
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
          note: () => noteRef.current,
          onChange: (d) => {
            draft.current = d;
            noteRef.current = '';
            scene.current?.refreshSave();
          },
          onSave: () => void save(),
          onSaveAndClose: () => void save(() => finish()),
          onAuto: () => {
            const v = viewRef.current;
            if (!v) return;
            draft.current = autoDraftV6(v.roster);
            noteRef.current = '';
            scene.current?.refresh();
            say(draft.current.fighters.length ? 'التشكيلة جاهزة ✓' : 'مفيش جنود', 'good');
          },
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
      // Dev/test handle (never read by the game): lets a browser test read the scene's screen positions.
      if (import.meta.env.DEV) (window as unknown as { __v6scene?: FormationSceneV6 }).__v6scene = s;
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
  }, [color, save, finish, preview, regionId]);

  // ---------------------------------------------------------------- template sheet

  const v = view;
  const mine = (v?.templates ?? []).filter((t) => t.kind === kind);
  const total = v?.templates.length ?? 0;

  const reloadTemplates = async (): Promise<[EditView, DraftV6] | null> => {
    const cur = viewRef.current;
    if (!cur) return null;
    const { templates } = await v6api.templates(roomId);
    return [{ ...cur, templates }, saved.current];
  };

  const apply = (t: FormationTemplateViewV6) => {
    setMenu(null);
    const cur = viewRef.current;
    if (!cur) return;
    draft.current = draftFromTemplateV6(t.fighters, cur.roster);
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
        subtitle: `${arDigits(t.fighters.length)} جندي`,
        value: 'استخدمه',
        h: 64,
        onTap: () => setMenu({ kind: 'one', id: t.id }),
      });
    if (total < FORMATION.templatesMax)
      blocks.push({
        k: 'button',
        label: `احفظ التشكيلة كقالب ${attack ? 'هجوم' : 'دفاع'} جديد`,
        disabled: !draft.current.fighters.length,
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
      { k: 'text', text: `${arDigits(t.fighters.length)} جندي`, size: 14, tone: 'muted' },
      { k: 'button', label: 'استخدمه دلوقتي', onTap: () => apply(t) },
      {
        k: 'button',
        label: 'حدّثه بالتشكيلة الحالية',
        color: 'grey',
        disabled: !draft.current.fighters.length,
        onTap: () => {
          setMenu(null);
          void run(
            async () => {
              await v6api.updateTemplate(roomId, t.id, { fighters: draft.current.fighters });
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

  const submitName = () => {
    const n = name.trim();
    if (!n) return;
    setMenu(null);
    void run(
      async () => {
        await v6api.createTemplate(roomId, {
          name: n,
          kind,
          fighters: draft.current.fighters,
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
            { k: 'text', text: 'اسم قصير زي "حدود" أو "هجوم سريع".', size: 14, tone: 'muted' },
            { k: 'button', label: 'احفظ', disabled: !name.trim(), onTap: submitName },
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
