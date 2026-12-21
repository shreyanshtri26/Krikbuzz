import type { BallEvent } from '../types';

export type CommentaryLang = 'en' | 'hi';
export type EnVoice = 'mix' | 'shastri' | 'bhogle';
export type HiVoice = 'mix' | 'razdan' | 'sidhu';
export type UnifiedVoice = 'all' | 'shastri' | 'bhogle' | 'razdan' | 'sidhu';

const ZONE_HI: Record<string, string> = {
  cover: 'कवर',
  'extra-cover': 'एक्स्ट्रा कवर',
  'mid-off': 'मिड-ऑफ',
  'mid-on': 'मिड-ऑन',
  'mid-wicket': 'मिड-विकेट',
  'long-on': 'लॉन्ग-ऑन',
  'long-off': 'लॉन्ग-ऑफ',
  'deep-square': 'डीप स्क्वायर लेग',
  'fine-leg': 'फाइन लेग',
  'third-man': 'थर्ड मैन',
  point: 'पॉइंट',
  keeper: 'विकेटकीपर के दस्तानों में',
  wide: 'वाइड दिशा',
};

export function translateShotZoneHi(zone?: string | null): string {
  if (!zone) return 'मैदान';
  return ZONE_HI[zone] ?? zone;
}

export function outcomeLabelHi(b: BallEvent): string {
  if (b.wicket) return 'आउट!';
  if (b.runs === 6) return 'छक्का!';
  if (b.runs === 4) return 'चौका!';
  if (b.extraType === 'wd') return 'वाइड';
  if (b.extraType === 'nb') return 'नो बॉल';
  if (b.runs === 0) return 'डॉट बॉल';
  return `${b.runs} रन`;
}

function pick<T>(arr: T[], seed: number): T {
  return arr[Math.abs(seed) % arr.length];
}

export interface StyledCommentary {
  speaker: 'Shastri' | 'Bhogle' | 'Razdan' | 'Sidhu';
  text: string;
}

function formatShastri(b: BallEvent): StyledCommentary {
  const zone = b.shotZone && b.shotZone !== 'wide' ? b.shotZone : 'the outfield';
  const dis = b.dismissal ? ` (${b.dismissal})` : '';

  if (b.wicket) {
    return {
      speaker: 'Shastri',
      text: pick(
        [
          `OH, IT'S IN THE AIR... AND GONE! ${b.batter} walks back${dis} — ${b.bowler} erupts!`,
          `Timber! Strikes like thunder from ${b.bowler}! ${b.batter} has to depart${dis}!`,
          `Big breakthrough! ${b.bowler} breaks the shackles — ${b.batter} is out${dis}!`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 6) {
    return {
      speaker: 'Shastri',
      text: pick(
        [
          `SMASHED! Into the crowd over ${zone}! ${b.batter} sends ${b.bowler} into orbit!`,
          `That's gone a long, long way over ${zone}! ${b.batter} finishes it off in style!`,
          `Stand and deliver! ${b.batter} launches ${b.bowler} straight into the stands at ${zone}!`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 4) {
    return {
      speaker: 'Shastri',
      text: pick(
        [
          `Like a tracer bullet! ${b.batter} crunches ${b.bowler} through ${zone} for FOUR!`,
          `Cracked away! Not a field in the world stops that one through ${zone} — FOUR!`,
          `Hammered through ${zone}! ${b.batter} making a statement off ${b.bowler}!`,
        ],
        b.seq,
      ),
    };
  }
  if (b.extraType === 'wd') {
    return {
      speaker: 'Shastri',
      text: `Wide! ${b.bowler} under pressure, sprays it outside the tramline — ${b.extras || 1} extra.`,
    };
  }
  if (b.extraType === 'nb') {
    return {
      speaker: 'Shastri',
      text: `NO BALL from ${b.bowler}! Overstepped when it matters — ${b.batter} takes ${b.runs} and gets another go!`,
    };
  }
  if (b.runs === 0) {
    return {
      speaker: 'Shastri',
      text: pick(
        [
          `Dot ball! Tight, disciplined heat from ${b.bowler} to ${b.batter}. Pressure builds!`,
          `Right on the money from ${b.bowler}! No room for ${b.batter} there.`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 1) {
    return {
      speaker: 'Shastri',
      text: `Smart cricket! ${b.batter} nudges ${b.bowler} toward ${zone} and keeps the scoreboard ticking.`,
    };
  }
  return {
    speaker: 'Shastri',
    text: `Push hard, push two! ${b.batter} runs well through ${zone} for ${b.runs} off ${b.bowler}.`,
  };
}

function formatBhogle(b: BallEvent): StyledCommentary {
  const zone = b.shotZone && b.shotZone !== 'wide' ? b.shotZone : 'the gap';
  const dis = b.dismissal ? ` (${b.dismissal})` : '';

  if (b.wicket) {
    return {
      speaker: 'Bhogle',
      text: pick(
        [
          `Ah, cricket turns on a single delivery. ${b.bowler} outwits ${b.batter}${dis}.`,
          `Patience rewarded for ${b.bowler}. ${b.batter} departs${dis} — the pendulum swings.`,
          `What a subtle piece of bowling from ${b.bowler}! ${b.batter} falls${dis}.`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 6) {
    return {
      speaker: 'Bhogle',
      text: pick(
        [
          `That is pure poetry in motion. ${b.batter} clears ${zone} without even trying to hit it hard.`,
          `You don't just see shots like that — you admire them. Six over ${zone} off ${b.bowler}.`,
          `Oh, the geometry of that loft! ${b.batter} finds the cleanest arc over ${zone}.`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 4) {
    return {
      speaker: 'Bhogle',
      text: pick(
        [
          `Just kissed the ball into ${zone}. You don't chase timing like that; you applaud it.`,
          `Delightful placement from ${b.batter}! Between two fielders at ${zone} for four.`,
          `A crease, a calm head, and an open face of the bat — four through ${zone} off ${b.bowler}.`,
        ],
        b.seq,
      ),
    };
  }
  if (b.extraType === 'wd') {
    return {
      speaker: 'Bhogle',
      text: `A tiny slip in control from ${b.bowler}. Wide called — ${b.extras || 1} free run on the board.`,
    };
  }
  if (b.extraType === 'nb') {
    return {
      speaker: 'Bhogle',
      text: `Oh dear, the front foot has wandered past the line. No ball from ${b.bowler}, ${b.runs} run${b.runs === 1 ? '' : 's'} taken.`,
    };
  }
  if (b.runs === 0) {
    return {
      speaker: 'Bhogle',
      text: pick(
        [
          `Dot ball, and sometimes dots speak louder than boundaries. Nice control by ${b.bowler}.`,
          `Respectful defence from ${b.batter}. Good contest developing with ${b.bowler}.`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 1) {
    return {
      speaker: 'Bhogle',
      text: `Quiet, intelligent cricket. ${b.batter} taps into ${zone} and turns the strike over with ease.`,
    };
  }
  return {
    speaker: 'Bhogle',
    text: `Lovely awareness in the gap at ${zone} — ${b.batter} turns a single into ${b.runs}.`,
  };
}

function formatRazdan(b: BallEvent): StyledCommentary {
  const zoneHi = translateShotZoneHi(b.shotZone);
  const dis = b.dismissal ? ` (${b.dismissal})` : '';

  if (b.wicket) {
    return {
      speaker: 'Razdan',
      text: pick(
        [
          `और यह पल इतिहास बन गया! ${b.bowler} ने कर दिखाया — ${b.batter} को लौटना होगा${dis}।`,
          `सन्नाटा छा गया मैदान में… ${b.bowler} की एक जादुई गेंद ने ${b.batter} की पारी थाम ली${dis}!`,
          `घमंड नहीं, अब धैर्य की परीक्षा है — ${b.batter} आउट${dis}, मैच ने फिर करवट ली!`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 6) {
    return {
      speaker: 'Razdan',
      text: pick(
        [
          `टूटा है सन्नाटा! ${b.batter} का यह छक्का ${zoneHi} के ऊपर से नहीं, सीधे आसमान में लिख गया है!`,
          `क्या लय, क्या विश्वास! ${b.bowler} की गेंद पर ${b.batter} ने ${zoneHi} की ओर कविता रच दी — छक्का!`,
          `हवा में तैरती हुई ये जीत की गूँज! ${b.batter} ने ${zoneHi} के पार छक्का जड़ दिया!`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 4) {
    return {
      speaker: 'Razdan',
      text: pick(
        [
          `सीमा रेखा से पार! ${b.batter} ने ${zoneHi} में मानो समय को थाम लिया — लाजवाब चौका!`,
          `बल्ला नहीं, जैसे आत्मविश्वास बोल रहा हो! ${zoneHi} की दिशा में ${b.batter} के चार शानदार रन।`,
          `कदमों का संगीत और बल्ले का सुर — ${b.bowler} के खिलाफ ${zoneHi} से चौका!`,
        ],
        b.seq,
      ),
    };
  }
  if (b.extraType === 'wd') {
    return {
      speaker: 'Razdan',
      text: `रेखा से थोड़ा भटके ${b.bowler}। वाइड गेंद, खाते में ${b.extras || 1} अतिरिक्त रन जुड़ा।`,
    };
  }
  if (b.extraType === 'nb') {
    return {
      speaker: 'Razdan',
      text: `नो बॉल! दबाव के क्षण में ${b.bowler} का कदम आगे निकला — ${b.batter} को अतिरिक्त अवसर मिला।`,
    };
  }
  if (b.runs === 0) {
    return {
      speaker: 'Razdan',
      text: pick(
        [
          `डॉट बॉल। शांत समुद्र की तरह गहरा मुकाबला — ${b.bowler} और ${b.batter} आँखों ही आँखों में तौल रहे हैं।`,
          `ठहरकर देखिए, यह ख़ामोशी अगली बड़ी लहर की दस्तक है। सधी हुई गेंद ${b.bowler} की।`,
        ],
        b.seq,
      ),
    };
  }
  return {
    speaker: 'Razdan',
    text: `सुलझी हुई सोच! ${b.batter} ने ${zoneHi} की ओर खेलकर ${b.runs} कीमती रन अपने नाम किए।`,
  };
}

function formatSidhu(b: BallEvent): StyledCommentary {
  const zoneHi = translateShotZoneHi(b.shotZone);
  const dis = b.dismissal ? ` (${b.dismissal})` : '';

  if (b.wicket) {
    return {
      speaker: 'Sidhu',
      text: pick(
        [
          `ठोको ताली! गजब कर दिया गुरु! ${b.bowler} ने ${b.batter} को चलता कर दिया${dis}!`,
          `ओए होए! आँधी आई और विकेट उड़ा ले गई! ${b.batter} आउट${dis}!`,
          `जो सो रहा है वो खो रहा है — ${b.bowler} का शानदार वार, ${b.batter} आउट${dis}!`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 6) {
    return {
      speaker: 'Sidhu',
      text: pick(
        [
          `ठोको ताली! ये गेंद नहीं, तूफ़ान था! ${b.batter} ने ${zoneHi} के पार छक्का मार दिया, गुरु!`,
          `आसमान की ऊँचाइयाँ छू लो! ${b.bowler} की गेंद गई सीधा तारामंडल में — छक्का!`,
          `डर के आगे जीत है! ${b.batter} ने ${zoneHi} में बवंडर खड़ा कर दिया — छह रन!`,
        ],
        b.seq,
      ),
    };
  }
  if (b.runs === 4) {
    return {
      speaker: 'Sidhu',
      text: pick(
        [
          `गोली की रफ़्तार! ${b.batter} का यह शॉट ${zoneHi} को चीरता हुआ चौका — कमाल कर दिया गुरु!`,
          `फ़ील्डर देखते रह गए और गेंद ने बाउंड्री को चूम लिया! शानदार चौका ${zoneHi} की तरफ!`,
          `बल्ला गरजा तो चौका बरसा! ${b.batter} ने ${b.bowler} को ${zoneHi} में सबक सिखाया!`,
        ],
        b.seq,
      ),
    };
  }
  if (b.extraType === 'wd') {
    return {
      speaker: 'Sidhu',
      text: `अरे गुरु, ये गेंद तो पटरी से उतर गई! वाइड बॉल — ${b.extras || 1} फ्री का रन!`,
    };
  }
  if (b.extraType === 'nb') {
    return {
      speaker: 'Sidhu',
      text: `नो बॉल! लाइन लाँघी तो सज़ा पक्की! ${b.bowler} ने ${b.batter} को तोहफ़ा दे दिया!`,
    };
  }
  if (b.runs === 0) {
    return {
      speaker: 'Sidhu',
      text: pick(
        [
          `पत्थर की लकीर जैसी गेंद! ${b.bowler} ने ${b.batter} को बाँध कर रख दिया — डॉट बॉल!`,
          `जहाँ मेहनत है वहाँ जीत है — क्या कसी हुई गेंद डाली ${b.bowler} ने!`,
        ],
        b.seq,
      ),
    };
  }
  return {
    speaker: 'Sidhu',
    text: `बूंद-बूंद से घड़ा भरता है गुरु! ${b.batter} ने ${zoneHi} की ओर से ${b.runs} रन चुरा लिए!`,
  };
}

export function getStyledCommentary(
  b: BallEvent,
  lang: CommentaryLang,
  enVoice: EnVoice,
  hiVoice: HiVoice,
): StyledCommentary {
  if (lang === 'hi') {
    if (hiVoice === 'razdan') return formatRazdan(b);
    if (hiVoice === 'sidhu') return formatSidhu(b);
    return b.seq % 2 === 0 ? formatRazdan(b) : formatSidhu(b);
  }

  if (enVoice === 'shastri') return formatShastri(b);
  if (enVoice === 'bhogle') return formatBhogle(b);
  return b.seq % 2 === 0 ? formatShastri(b) : formatBhogle(b);
}

/**
 * Unified 4-commentator feed combining English (Shastri + Bhogle) and Hindi (Razdan + Sidhu)
 * into a single rotating broadcast box, or locked to one chosen commentator.
 */
export function getUnifiedCommentary(
  b: BallEvent,
  voice: UnifiedVoice,
): StyledCommentary & { isHindi: boolean } {
  if (voice === 'shastri') return { ...formatShastri(b), isHindi: false };
  if (voice === 'bhogle') return { ...formatBhogle(b), isHindi: false };
  if (voice === 'razdan') return { ...formatRazdan(b), isHindi: true };
  if (voice === 'sidhu') return { ...formatSidhu(b), isHindi: true };

  switch (Math.abs(b.seq) % 4) {
    case 0:
      return { ...formatShastri(b), isHindi: false };
    case 1:
      return { ...formatRazdan(b), isHindi: true };
    case 2:
      return { ...formatBhogle(b), isHindi: false };
    default:
      return { ...formatSidhu(b), isHindi: true };
  }
}
