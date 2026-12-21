export const REFUSAL_MESSAGE = "I can't answer that from this match's data.";

const NUMBER_RE = /\d+(?:\.\d+)?/g;

function normalizeNumberToken(token: string): string {
  const num = Number(token);
  if (!Number.isFinite(num)) return token;
  return String(num);
}

/**
 * Extracts every numeric token (integers and decimals) from arbitrary text.
 */
export function extractNumbers(text: string): string[] {
  const matches = text.match(NUMBER_RE);
  if (!matches) return [];
  return matches;
}

/**
 * Validates that every number appearing in `answer` also appears inside `toolOutputs`
 * (matching either raw token or normalized numeric value, e.g. "8.0" == "8").
 */
export function validateNumbers(
  answer: string,
  toolOutputs: unknown,
): { valid: boolean; offending: string[] } {
  const answerNums = extractNumbers(answer);
  if (answerNums.length === 0) {
    return { valid: true, offending: [] };
  }

  const haystack =
    typeof toolOutputs === 'string' ? toolOutputs : JSON.stringify(toolOutputs ?? '');
  const allowedRaw = new Set(extractNumbers(haystack));
  const allowedNorm = new Set([...allowedRaw].map(normalizeNumberToken));

  const offending: string[] = [];
  for (const token of answerNums) {
    const norm = normalizeNumberToken(token);
    if (!allowedRaw.has(token) && !allowedNorm.has(norm)) {
      offending.push(token);
    }
  }

  return {
    valid: offending.length === 0,
    offending,
  };
}

/**
 * Basic scope guardrail for Ask the Match.
 */
export function isQuestionInScope(question: string): boolean {
  const q = question.toLowerCase();
  const offTopicPatterns = [
    /\b(weather|stock|crypto|bitcoin|recipe|capital of|president|prime minister|movie|song|poem|joke|code|python|javascript|homework|translate)\b/i,
  ];
  return !offTopicPatterns.some((re) => re.test(q));
}

export interface BallTemplateInput {
  runsBat: number;
  extras: number;
  extraType: 'wd' | 'nb' | 'b' | 'lb' | null;
  isWicket: boolean;
  batter: string;
  bowler: string;
  dismissal?: string | null;
  shotZone?: string | null;
}

/**
 * Deterministic commentary fallback when LLM is down or fails numeric validation.
 */
export function templateCommentary(ball: BallTemplateInput): string {
  const zone = ball.shotZone ? ` toward ${ball.shotZone}` : '';
  if (ball.isWicket) {
    const reason = ball.dismissal ? ` (${ball.dismissal})` : '';
    return `WICKET! ${ball.batter} is out${reason} off ${ball.bowler}!`;
  }
  if (ball.extraType === 'wd') {
    return `Wide ball from ${ball.bowler}, extra run added.`;
  }
  if (ball.extraType === 'nb') {
    return `No-ball by ${ball.bowler}! Free hit coming up.`;
  }
  if (ball.runsBat === 6) {
    return `SIX! ${ball.batter} launches ${ball.bowler} into the stands${zone}!`;
  }
  if (ball.runsBat === 4) {
    return `FOUR! Cracked cleanly by ${ball.batter}${zone}.`;
  }
  if (ball.runsBat === 0) {
    return `Dot ball. Tight line from ${ball.bowler} to ${ball.batter}.`;
  }
  return `${ball.runsBat} run${ball.runsBat > 1 ? 's' : ''} worked${zone} by ${ball.batter}.`;
}
