/**
 * Development only (`?formation=defence|attack&combat=v6`, optional `&terrain=forest|mountain|river&roster=small|big`):
 * Tactical Ranks formation editor against an in-memory stubbed API so the screen can be driven in a browser
 * with no database. Never shipped: main.tsx only reads the parameter in DEV.
 */
import { useState } from 'react';
import {
  FORMATION_V6,
  autoFormationRanks,
  templateFromSquadsRanks,
  validateFormationRanks,
  type CountsV6,
  type FormationTemplateViewRanks,
  type RanksFormationSquad,
  type V6Unit,
} from '@mamalik/shared';
import { setCombatV6 } from '../rules.ts';
import { FormationEditorV6, type AttackSourceV6 } from './FormationEditorV6.tsx';
import type { TerrainV6 } from './FormationSceneRanks.ts';

const BIG: CountsV6 = {
  shieldbearer: 30,
  swordsman: 20,
  halberdier: 20,
  cavalry: 25,
  archer: 25,
  sapper: 15,
  hakim: 10,
};
const SMALL: CountsV6 = { shieldbearer: 25, archer: 20, cavalry: 15, hakim: 10 };

function installStub(garrison: CountsV6, terrain: TerrainV6) {
  let squads: RanksFormationSquad[] = autoFormationRanks(garrison, terrain);
  let templates: FormationTemplateViewRanks[] = [];
  const levels: Partial<Record<V6Unit, number>> = {
    shieldbearer: 2,
    swordsman: 1,
    halberdier: 3,
    cavalry: 2,
    archer: 4,
    sapper: 1,
    hakim: 2,
  };
  const view = () => ({
    combat: 'v6',
    regionId: 'demo',
    regionName: 'مرج التين',
    terrain,
    barracksLevel: 2,
    fortLevel: 2,
    garrison,
    garrisonMax: FORMATION_V6.garrisonMax,
    squads,
    reserve: {},
    source: 'saved',
    templateId: null,
    templates,
    trap: null,
  });
  const json = (o: unknown, status = 200) =>
    new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const m = /\/api\/rooms\/demo\/(.*)$/.exec(url);
    if (!m) return real(input, init);
    const path = m[1] ?? '';
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (path === 'units/levels') return json({ levels });
    if (path.endsWith('/formation') && method === 'GET') return json({ formation: view() });
    if (path.endsWith('/formation') && method === 'PUT') {
      const f = body['squads'] as RanksFormationSquad[];
      const bad = validateFormationRanks({ squads: f, kind: 'defence', terrain, available: garrison });
      if (bad) return json({ error: bad }, 409);
      squads = f;
      return json({ formation: view() });
    }
    if (path === 'formation-templates' && method === 'GET') return json({ templates });
    if (path === 'formation-templates' && method === 'POST') {
      const f = body['squads'] as RanksFormationSquad[];
      templates = [
        ...templates,
        {
          id: `t${templates.length + 1}${Date.now()}`,
          slot: templates.length,
          name: String(body['name']),
          kind: (body['kind'] as 'defence' | 'attack') ?? 'defence',
          isDefault: false,
          squads: templateFromSquadsRanks(f),
          linked: 0,
        },
      ];
      return json({ id: templates.at(-1)?.id, templates });
    }
    if (path.startsWith('formation-templates/') && method === 'DELETE') {
      templates = templates.filter((t) => !path.endsWith(t.id));
      return json({ templates });
    }
    if (path.startsWith('formation-templates/') && method === 'PATCH') {
      templates = templates.map((t) =>
        path.endsWith(t.id) && body['squads']
          ? { ...t, squads: templateFromSquadsRanks(body['squads'] as RanksFormationSquad[]) }
          : t,
      );
      return json({ templates });
    }
    if (path === 'preview-v6')
      return json({
        preview: {
          games: 10,
          winPct: 65,
          terrain,
          enemyEstimated: false,
          avgSurvivors: { mine: 42, enemy: 18 },
        },
      });
    return json({ error: 'not_found' }, 404);
  };
}

export function FormationDemoV6({ params }: { params: URLSearchParams }) {
  const roster = params.get('roster') === 'small' ? SMALL : BIG;
  const t = params.get('terrain');
  const terrain: TerrainV6 = t === 'forest' || t === 'mountain' || t === 'river' ? t : 'plain';
  const [ready] = useState(() => {
    setCombatV6(true);
    installStub(roster, terrain);
    return true;
  });
  if (!ready) return null;
  const common = {
    roomId: 'demo',
    color: 0,
    navBack: () => undefined,
    onClose: () => location.reload(),
    onBarracks: () => undefined,
  };
  if (params.get('formation') !== 'attack') return <FormationEditorV6 regionId="demo" {...common} />;
  const attack: AttackSourceV6 = {
    combat: 'v6',
    title: 'هجوم على وادي النخيل',
    terrain,
    armyId: null,
    templates: [],
    load: () => Promise.resolve({ units: roster, squads: [] }),
    save: (f) => Promise.resolve(f),
  };
  return <FormationEditorV6 regionId="attack" attack={attack} {...common} />;
}
