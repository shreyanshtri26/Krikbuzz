export type PredictionBucket = '0-5' | '6-10' | '11+';

export const BUCKET_ORDER: readonly PredictionBucket[] = ['0-5', '6-10', '11+'];

export function bucketOf(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * 10 points for an exact bucket match, 3 points for an adjacent bucket, 0 otherwise.
 */
export function pointsForPrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  const pIdx = BUCKET_ORDER.indexOf(predicted);
  const aIdx = BUCKET_ORDER.indexOf(actual);
  if (pIdx === -1 || aIdx === -1) return 0;
  const dist = Math.abs(pIdx - aIdx);
  if (dist === 0) return 10;
  if (dist === 1) return 3;
  return 0;
}
