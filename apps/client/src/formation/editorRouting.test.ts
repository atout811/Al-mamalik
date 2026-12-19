import { describe, expect, it } from 'vitest';
import { editorFor } from './editorFor.ts';

describe('editorFor: the season picks the formation editor', () => {
  it('Combat V6 uses the V6 editor, with or without an attack source', () => {
    expect(editorFor(undefined, true, false)).toBe('v6');
    expect(editorFor({ combat: 'v6' }, true, false)).toBe('v6');
  });
  it('V6 wins when both flags are somehow on, and refuses a source of another ruleset', () => {
    expect(editorFor(undefined, true, true)).toBe('v6');
    expect(editorFor({ combat: 'v5' }, true, false)).toBeNull();
  });
  it('Combat V5 keeps its own editor', () => {
    expect(editorFor(undefined, false, true)).toBe('v5');
    expect(editorFor({ combat: 'v5' }, false, true)).toBe('v5');
    expect(editorFor({ combat: 'v6' }, false, true)).toBeNull();
  });
  it('V2-V4 and the default season keep the cell-board editor', () => {
    expect(editorFor(undefined, false, false)).toBe('v4');
    expect(editorFor({}, false, false)).toBe('v4');
    expect(editorFor({ combat: 'v6' }, false, false)).toBeNull();
  });
});
