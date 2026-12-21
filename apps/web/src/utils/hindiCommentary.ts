import type { BallEvent } from '../types';
import {
  getStyledCommentary,
  outcomeLabelHi,
  translateShotZoneHi,
} from './commentaryStyles';

export { outcomeLabelHi, translateShotZoneHi };

export function formatHindiCommentary(b: BallEvent): string {
  return getStyledCommentary(b, 'hi', 'mix', 'mix').text;
}
