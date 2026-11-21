if (process.env.NODE_ENV === 'production') throw new Error('Playtest requires a development process');

// The dedicated pnpm command explicitly opts in without loading an env file.
process.env.PLAYTEST = '1';
await import('./start.ts');

export {};
