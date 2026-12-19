/**
 * Development only (`?formation=defence|attack&combat=v6`, optional `&terrain=forest|mountain|river&roster=small|big`):
 * the Combat V6 formation editor against an in-memory stand-in for the server (a stubbed `fetch` for `/api/rooms/demo/…`),
 * so the screen can be driven in a browser with no database. Never shipped: main.tsx only reads the parameter in DEV.
 */
import { useState } from 'react';
import {
  autoFormationV6,
  fitToGarrisonV6,
  templateFromFightersV6,
  validateFormationV6,
  type CountsV6,
  type FormationFighterV6,
  type FormationTemplateViewV6,
  type V6Unit,
} from '@mamalik/shared';
import { setCombatV6 } from '../rules.ts';
import { FormationEditorV6, type AttackSourceV6 } from './FormationEditorV6.tsx';
import type { TerrainV6 } from './FormationSceneV6.ts';

const BIG: CountsV6 = {
  shieldbearer: 3,
  swordsman: 2,
  halberdier: 2,
  cavalry: 3,
  archer: 3,
  sapper: 2,
  hakim: 2,
};
const SMALL: CountsV6 = { shieldbearer: 2, archer: 3, cavalry: 1, hakim: 1 };

function installStub(garrison: CountsV6, terrain: TerrainV6) {
  let fighters: FormationFighterV6[] = fitToGarrisonV6(autoFormationV6(garrison), garrison).fighters;
  let templates: FormationTemplateViewV6[] = [];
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
    garrison,
    garrisonMax: 18,
    fighters,
    reserve: {},
    source: 'saved',
    templateId: null,
    templates,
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
      const f = body['fighters'] as FormationFighterV6[];
      const bad = validateFormationV6({ fighters: f, kind: 'defence', available: garrison });
      if (bad) return json({ error: bad }, 409);
      fighters = f;
      return json({ formation: view() });
    }
    if (path === 'formation-templates' && method === 'GET') return json({ templates });
    if (path === 'formation-templates' && method === 'POST') {
      const f = body['fighters'] as FormationFighterV6[];
      templates = [
        ...templates,
        {
          id: `t${templates.length + 1}${Date.now()}`,
          slot: templates.length,
          name: String(body['name']),
          kind: (body['kind'] as 'defence' | 'attack') ?? 'defence',
          isDefault: false,
          fighters: templateFromFightersV6(f),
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
        path.endsWith(t.id) && body['fighters']
          ? { ...t, fighters: templateFromFightersV6(body['fighters'] as FormationFighterV6[]) }
          : t,
      );
      return json({ templates });
    }
    if (path === 'preview-v6')
      return json({
        preview: {
          games: 10,
          winPct: 60,
          terrain,
          enemyEstimated: false,
          avgSurvivors: { mine: 4, enemy: 2 },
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
    load: () => Promise.resolve({ units: roster, fighters: [] }),
    save: (f) => Promise.resolve(f),
  };
  return <FormationEditorV6 regionId="attack" attack={attack} {...common} />;
}
