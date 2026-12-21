export type ExtraType = 'wd' | 'nb' | 'b' | 'lb' | null;

/**
 * Wides and no-balls are NOT legal deliveries; byes, leg-byes, and normal balls are legal.
 */
export function isLegalDelivery(extraType: ExtraType): boolean {
  return extraType !== 'wd' && extraType !== 'nb';
}

/**
 * Given the count of completed legal balls before the next delivery,
 * returns the 1-indexed over number.
 */
export function overOf(legalBallsBefore: number): number {
  return Math.floor(legalBallsBefore / 6) + 1;
}

/**
 * Given the count of completed legal balls before the current delivery,
 * returns the 1-indexed legal ball number in the over (or current slot for extras).
 */
export function ballInOverOf(legalBallsBefore: number, isLegal: boolean): number {
  const mod = legalBallsBefore % 6;
  return isLegal ? mod + 1 : mod + 1;
}
