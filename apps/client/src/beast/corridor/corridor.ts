/** The corridors' own words, out of the shared package's one name for them. */
import { corridor } from '@mamalik/shared';

export const { BEAST_STAGE, replay, resultOf, wayOf } = corridor;
export type Bout<X extends object = object> = corridor.Bout<X>;
export type Order = corridor.Order;
export type Setup = corridor.Setup;
export type Walk<X extends object = object> = corridor.Walk<X>;
export type Way = corridor.Way;
