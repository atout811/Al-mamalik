import { DEMO } from '../demo.ts';

export const visualDemo = DEMO && new URLSearchParams(location.search).has('visuals');
