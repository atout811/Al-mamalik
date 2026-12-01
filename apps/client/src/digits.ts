/**
 * Arabic-Indic digits for numbers shown in v2 screens (docs/visual-language.md § Typography). Source code keeps
 * ASCII digits (see digits.test.ts); numbers are converted only where they are displayed. Codes and names
 * (invite codes, "bot1") are never passed through this.
 */
export const arDigits = (v: number | string): string =>
  String(v).replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));
