import type { BallEvent } from '../types';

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
  keeper: 'विकेटकीपर के पास',
  wide: 'वाइड दिशा में',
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

export function formatHindiCommentary(b: BallEvent): string {
  const zoneHi = translateShotZoneHi(b.shotZone);

  if (b.wicket) {
    const dis = b.dismissal ? ` (${b.dismissal})` : '';
    return `विकेट! ${b.bowler} को बड़ी सफलता — ${b.batter} पवेलियन लौटे${dis}।`;
  }
  if (b.runs === 6) {
    return `शानदार छक्का! ${b.batter} ने ${b.bowler} की गेंद को ${zoneHi} के ऊपर से बाउंड्री पार भेज दिया।`;
  }
  if (b.runs === 4) {
    return `जबरदस्त चौका! ${b.batter} ने ${zoneHi} की दिशा में सटीक शॉट लगाकर चार रन बटोरे।`;
  }
  if (b.extraType === 'wd') {
    return `वाइड गेंद! ${b.bowler} लाइन से भटके, खाते में ${b.extras || 1} अतिरिक्त रन जुड़ा।`;
  }
  if (b.extraType === 'nb') {
    return b.runs > 0
      ? `नो बॉल! ${b.batter} ने ${b.runs} रन भी लिए, अतिरिक्त गेंद मिलेगी।`
      : `नो बॉल! ${b.bowler} का ओवरस्टेप, अतिरिक्त गेंद मिलेगी।`;
  }
  if (b.runs === 0) {
    return `डॉट बॉल। ${b.bowler} की सटीक लाइन और लेंथ, ${b.batter} रन नहीं ले सके।`;
  }
  if (b.runs === 1) {
    return `${b.batter} ने ${zoneHi} की ओर खेलकर 1 आसान रन लिया, स्ट्राइक रोटेट हुई।`;
  }
  return `${b.batter} ने ${zoneHi} के गैप में खेलकर तेजी से ${b.runs} रन पूरे किए।`;
}
