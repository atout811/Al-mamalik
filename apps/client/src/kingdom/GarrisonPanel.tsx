import { useMemo, useState } from 'react';
import Phaser from 'phaser';
import {
  autoGarrisonOrders,
  boardFromOrders,
  checkBoard,
  DEFENCE_RULE_IDS,
  DEFENCE_RULES,
  GARRISON_GROUP_NAMES,
  isUnitId,
  moveSquad,
  ordersFromDrag,
  UNITS,
  unitsTotal,
  type DefenceRuleId,
  type DefenceZone,
  type DragBoard,
  type SimPiece,
  type UnitCounts,
  type UnitId,
} from '@mamalik/shared';
import { PlanBoard } from '../replay/PlanBoard.tsx';
import { defendBoardFromOrders, defendOrders } from '../replay/planBoard.ts';
import { ERROR_MESSAGES } from '../format.ts';
import { COLORS, kitText } from '../ui/kit/index.ts';
import type { Block, CustomCtx } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';

const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : id);
const ZONES: readonly DefenceZone[] = ['wall', 'gate', 'reserve'];
const ZONE_ICON: Record<DefenceZone, string> = { wall: '🧱', gate: '🚪', reserve: '🛡️' };
/** Long-press time before a finger lifts a squad, so ordinary swipes still scroll. */
export const LONG_PRESS_MS = 380;
const CHUNKS = [5, 10, Infinity] as const;
const TOKEN_H = 40;
const HEAD_H = 34;
/** Width the board is laid out for when its height is worked out (the narrowest sheet). */
const PLAN_W = 300;

type Squad = { unit: UnitId; label: string; width: number };
const tokenWidth = (label: string) => Math.max(76, label.length * 10 + 26);

/** Greedy wrap of squad tokens into rows of the given width. */
function rowsOf(squads: Squad[], width: number): Squad[][] {
  const rows: Squad[][] = [];
  let cur: Squad[] = [];
  let used = 0;
  for (const s of squads) {
    if (cur.length > 0 && used + s.width + 8 > width) {
      rows.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(s);
    used += s.width + 8;
  }
  if (cur.length > 0) rows.push(cur);
  return rows;
}
const zoneHeight = (squads: Squad[]) =>
  HEAD_H + 12 + Math.max(1, rowsOf(squads, PLAN_W - 16).length) * (TOKEN_H + 6) + 4;

/**
 * Drag to defend (M3 step 3), drawn in the scene: squads are tokens that are long-pressed and dragged onto the
 * wall, the gate or the reserve of the capital. Capacity shows while dragging; tapping a token then a zone also
 * works. Saves through the existing garrison command (`ordersFromDrag` → `validateGarrison` on the server).
 */
export function useGarrisonBlocks(props: {
  stationed: UnitCounts;
  pieces: readonly { kind: string }[];
  saved: SavedGarrison;
  busy: boolean;
  onSave: (orders: SavedGarrison) => void;
  onClose: () => void;
  /** Opens the plan board: the same garrison placed on the castle's own ground. */
  onOpenBoard?: () => void;
}): Block[] {
  const { stationed, saved } = props;
  const [board, setBoard] = useState<DragBoard>(() => boardFromOrders(stationed, saved));
  const [rule, setRule] = useState<DefenceRuleId>(saved.rule);
  const [chunk, setChunk] = useState<number>(Infinity);
  const [picked, setPicked] = useState<{ unit: UnitId; from: DefenceZone } | null>(null);
  const pieces = props.pieces as { kind: never }[];
  const { cap, error } = useMemo(
    () => checkBoard(board, rule, stationed, pieces),
    [board, rule, stationed, pieces],
  );
  const ids = (Object.keys(stationed) as UnitId[]).filter((id) => (stationed[id] ?? 0) > 0);
  const reserveOf = (id: UnitId) =>
    Math.max(0, (stationed[id] ?? 0) - (board.wall[id] ?? 0) - (board.gate[id] ?? 0));
  const count = (z: DefenceZone, id: UnitId) => (z === 'reserve' ? reserveOf(id) : (board[z][id] ?? 0));
  const used = (z: 'wall' | 'gate') => unitsTotal(board[z]);
  const drop = (unit: UnitId, from: DefenceZone, to: DefenceZone) =>
    setBoard((b) => moveSquad(b, stationed, cap, unit, from, to, chunk));

  const blocks: Block[] = [
    ...(props.onOpenBoard
      ? [
          {
            k: 'button',
            label: 'وزّع الجنود على أرض القلعة',
            color: 'blue',
            onTap: props.onOpenBoard,
          } as Block,
        ]
      : []),
    { k: 'text', size: 15, text: 'اسحب الفرق (اضغط مطوّلاً ثم اسحب) على السور أو البوابة أو الاحتياطي' },
    {
      k: 'buttons',
      items: [
        {
          label: 'احفظ',
          disabled: props.busy || error !== null,
          onTap: () => {
            const o = ordersFromDrag(board, rule);
            props.onSave({
              wall: o.wall,
              gate: o.gate,
              rule,
              ...(saved.posts?.length ? { posts: saved.posts } : {}),
              ...(saved.reserveAt ? { reserveAt: saved.reserveAt } : {}),
            });
          },
        },
        { label: 'إلغاء', color: 'red', onTap: props.onClose },
      ],
    },
  ];
  if (ids.length === 0) {
    blocks.push({ k: 'text', tone: 'muted', text: 'مفيش جنود في العاصمة. درّب جيش الأول.' });
  } else {
    blocks.push({
      k: 'chips',
      items: CHUNKS.map((c) => ({
        label: c === Infinity ? 'الفرقة كلها' : `${c} جنود`,
        on: chunk === c,
        onTap: () => setChunk(c),
      })),
    });
    const squadsOf = (z: DefenceZone): Squad[] =>
      ids
        .filter((id) => count(z, id) > 0)
        .map((id) => {
          const label = `${unitName(id)} ${count(z, id)}`;
          return { unit: id, label, width: tokenWidth(label) };
        });
    const zoneSquads = Object.fromEntries(ZONES.map((z) => [z, squadsOf(z)])) as Record<DefenceZone, Squad[]>;
    const heights = ZONES.map((z) => zoneHeight(zoneSquads[z]));
    const sig = JSON.stringify({
      b: board,
      cap,
      picked,
      u: [used('wall'), used('gate')],
    });
    blocks.push({
      k: 'custom',
      h: heights.reduce((a, b) => a + b + 8, 0) - 8,
      sig,
      draw: (ctx) =>
        drawBoard(ctx, {
          zones: ZONES.map((z, i) => ({
            zone: z,
            h: heights[i] as number,
            squads: zoneSquads[z],
            head: `${ZONE_ICON[z]} ${GARRISON_GROUP_NAMES[z]}`,
            fill: z === 'reserve' ? null : { used: used(z), cap: cap[z] },
          })),
          picked,
          onPick: (unit, from) =>
            setPicked((p) => (p && p.unit === unit && p.from === from ? null : { unit, from })),
          onDrop: (unit, from, to) => {
            drop(unit, from, to);
            setPicked(null);
          },
          onTapZone: (z) => {
            if (!picked) return;
            drop(picked.unit, picked.from, z);
            setPicked(null);
          },
        }),
    });
  }
  blocks.push(
    {
      k: 'chips',
      items: DEFENCE_RULE_IDS.map((id) => ({
        label: DEFENCE_RULES[id].nameAr,
        on: rule === id,
        onTap: () => setRule(id),
      })),
    },
    { k: 'text', size: 15, tone: 'muted', text: DEFENCE_RULES[rule].descriptionAr },
  );
  if (error) blocks.push({ k: 'text', tone: 'bad', text: ERROR_MESSAGES[error] });
  return blocks;
}

type BoardSpec = {
  zones: {
    zone: DefenceZone;
    h: number;
    squads: Squad[];
    head: string;
    fill: { used: number; cap: number } | null;
  }[];
  picked: { unit: UnitId; from: DefenceZone } | null;
  onPick: (unit: UnitId, from: DefenceZone) => void;
  onDrop: (unit: UnitId, from: DefenceZone, to: DefenceZone) => void;
  onTapZone: (z: DefenceZone) => void;
};

function drawBoard(ctx: CustomCtx, spec: BoardSpec): void {
  const { scene, parent, w } = ctx;
  const zoneTops: { zone: DefenceZone; y: number; h: number }[] = [];
  let y = 0;
  let lifted: { container: Phaser.GameObjects.Container; unit: UnitId; from: DefenceZone } | null = null;
  const zoneAt = (ly: number): DefenceZone | null =>
    zoneTops.find((z) => ly >= z.y && ly <= z.y + z.h)?.zone ?? null;

  for (const z of spec.zones) {
    zoneTops.push({ zone: z.zone, y, h: z.h });
    const g = scene.add.graphics();
    g.fillStyle(z.zone === 'reserve' ? 0xd9c9a0 : z.zone === 'gate' ? 0xe6c97a : 0xcdbf9a, 1).fillRoundedRect(
      0,
      y,
      w,
      z.h,
      10,
    );
    g.lineStyle(3, spec.picked ? 0x3d6fa5 : 0x8a6a3b, 1).strokeRoundedRect(0, y, w, z.h, 10);
    parent.add(g);
    const hit = scene.add.rectangle(0, y, w, z.h, 0xffffff, 0.001).setOrigin(0, 0).setInteractive();
    hit.on('pointerup', () => {
      if (!ctx.scrolled() && !lifted) spec.onTapZone(z.zone);
    });
    parent.add(hit);
    parent.add(kitText(scene, w - 12, y + HEAD_H / 2 + 2, z.head, { size: 17, bold: true, width: w - 100 }));
    if (z.fill) {
      const full = z.fill.used >= z.fill.cap;
      const t = kitText(scene, 14, y + HEAD_H / 2 + 2, `${z.fill.used}/${z.fill.cap}`, {
        size: 16,
        bold: true,
        color: full ? COLORS.bad : COLORS.ink,
      });
      t.setOrigin(0, 0.5).setAlign('left');
      parent.add(t);
      const frac = z.fill.cap > 0 ? Math.min(1, z.fill.used / z.fill.cap) : 0;
      const m = scene.add.graphics();
      m.fillStyle(0x6b5a45, 0.35).fillRect(12, y + HEAD_H, w - 24, 6);
      m.fillStyle(full ? 0xb8453b : 0x4d8f3c, 1).fillRect(12, y + HEAD_H, (w - 24) * frac, 6);
      parent.add(m);
    }
    const rows = rowsOf(z.squads, w - 16);
    if (z.squads.length === 0)
      parent.add(kitText(scene, w - 14, y + HEAD_H + 28, 'فاضي', { size: 15, color: COLORS.inkSoft }));
    rows.forEach((row, ri) => {
      let x = w - 8;
      for (const s of row) {
        x -= s.width;
        const isPicked = spec.picked?.unit === s.unit && spec.picked.from === z.zone;
        const token = makeToken(scene, s, isPicked);
        token.setPosition(x, y + HEAD_H + 12 + ri * (TOKEN_H + 6));
        attachDrag(token, s, z.zone);
        parent.add(token);
        x -= 8;
      }
    });
    y += z.h + 8;
  }

  function makeToken(sc: Phaser.Scene, s: Squad, isPicked: boolean): Phaser.GameObjects.Container {
    const g = sc.add.graphics();
    g.fillStyle(isPicked ? 0xf2c14e : 0x3d6fa5, 1).fillRoundedRect(0, 0, s.width, TOKEN_H, 10);
    g.lineStyle(3, 0x1f3d63, 1).strokeRoundedRect(0, 0, s.width, TOKEN_H, 10);
    const t = kitText(sc, s.width / 2, TOKEN_H / 2, s.label, {
      size: 16,
      bold: true,
      align: 'center',
      color: isPicked ? COLORS.ink : COLORS.cream,
    });
    const c = sc.add.container(0, 0, [g, t]);
    c.setSize(s.width, TOKEN_H);
    c.setInteractive(
      new Phaser.Geom.Rectangle(s.width / 2, TOKEN_H / 2, s.width, TOKEN_H),
      Phaser.Geom.Rectangle.Contains,
    );
    return c;
  }

  function attachDrag(token: Phaser.GameObjects.Container, s: Squad, from: DefenceZone) {
    let timer: Phaser.Time.TimerEvent | null = null;
    let began = false;
    const begin = () => {
      began = true;
      ctx.lockScroll(true);
      const ghost = makeToken(scene, s, true);
      ghost.setAlpha(0.9).setDepth(100);
      parent.add(ghost);
      lifted = { container: ghost, unit: s.unit, from };
      token.setAlpha(0.35);
      const move = (p: Phaser.Input.Pointer) => {
        const l = ctx.toLocal(p);
        ghost.setPosition(l.x - s.width / 2, l.y - TOKEN_H / 2);
      };
      const up = (p: Phaser.Input.Pointer) => {
        scene.input.off('pointermove', move);
        const to = zoneAt(ctx.toLocal(p).y);
        ghost.destroy();
        lifted = null;
        token.setAlpha(1);
        ctx.lockScroll(false);
        if (to && to !== from) spec.onDrop(s.unit, from, to);
        else if (to) spec.onPick(s.unit, from);
      };
      scene.input.on('pointermove', move);
      scene.input.once('pointerup', up);
      move(scene.input.activePointer);
    };
    token.on('pointerdown', (p: Phaser.Input.Pointer) => {
      began = false;
      if (p.event && (p.event as PointerEvent).pointerType === 'mouse') begin();
      else timer = scene.time.delayedCall(LONG_PRESS_MS, begin);
    });
    token.on('pointerout', () => {
      if (!began) timer?.remove(false);
    });
    token.on('pointerup', () => {
      if (began) return;
      timer?.remove(false);
      if (!ctx.scrolled()) spec.onPick(s.unit, from);
    });
  }
}

/** Orders as saved: the drag zones plus where the wall troops stand and where the reserve waits. */
export type SavedGarrison = {
  wall: UnitCounts;
  gate: UnitCounts;
  rule: DefenceRuleId;
  posts?: readonly { col: number; row: number }[] | undefined;
  reserveAt?: { col: number; row: number } | null | undefined;
};

/** The garrison board as a sheet over the capital; its first button opens the board drawn on the castle. */
export function GarrisonSheet(props: Parameters<typeof useGarrisonBlocks>[0]) {
  const [boardOpen, setBoardOpen] = useState(false);
  const blocks = useGarrisonBlocks({ ...props, onOpenBoard: () => setBoardOpen(true) });
  const pieces = props.pieces as SimPiece[];
  const saved = props.saved;
  return (
    <>
      {!boardOpen && (
        <PanelCanvas
          mode="sheet"
          label="الحامية"
          model={{ title: 'الحامية', blocks, onClose: props.onClose }}
        />
      )}
      {boardOpen && (
        <PlanBoard
          model={{
            mode: 'defend',
            title: 'خطة دفاع العاصمة',
            terrain: 'plains',
            pieces,
            stationed: props.stationed,
            initial: defendBoardFromOrders(props.stationed, {
              wall: saved.wall,
              gate: saved.gate,
              rule: saved.rule,
              ...(saved.posts?.length ? { posts: saved.posts } : {}),
              ...(saved.reserveAt ? { reserveAt: saved.reserveAt } : {}),
            }),
            auto: () =>
              defendBoardFromOrders(
                props.stationed,
                autoGarrisonOrders(props.stationed, pieces.length > 0, saved.rule),
              ),
            busy: props.busy,
            onSave: (b) => props.onSave(defendOrders(b)),
            onClose: () => setBoardOpen(false),
          }}
        />
      )}
    </>
  );
}
