export function regionExposure(
  kingdomId: string,
  stationed: number,
  neighbors: readonly { ownerKingdomId: string | null }[],
) {
  const enemyBorder = neighbors.some(
    ({ ownerKingdomId }) => ownerKingdomId !== null && ownerKingdomId !== kingdomId,
  );
  return { enemyBorder, exposed: enemyBorder && stationed === 0 };
}
