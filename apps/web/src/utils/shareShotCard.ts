import type { ZoneStat } from './wagonAnalytics';

export interface ShareShotCardOptions {
  matchLabel: string;
  scoreLine: string;
  lensLabel: string;
  counts: { 6: number; 4: number; 3: number; 2: number; 1: number; all: number };
  hotspot: ZoneStat | null;
  sourceCanvas: HTMLCanvasElement | null;
}

/**
 * Generates and downloads a crisp Sunlit Parchment & Terracotta Shot Card PNG
 * combining the live 3D WebGL canvas (if available), Krikbuzz branding, score,
 * boundary counts, and #1 scoring zone.
 */
export function downloadShotCardPng(opts: ShareShotCardOptions): boolean {
  const width = 1200;
  const height = 675;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // Sunlit Parchment background
  ctx.fillStyle = '#F7F3EB';
  ctx.fillRect(0, 0, width, height);

  // Subtle Warm Sand border & header bar
  ctx.fillStyle = '#EBE3D5';
  ctx.fillRect(0, 0, width, 96);
  ctx.fillStyle = '#E05A2B';
  ctx.fillRect(0, 96, width, 4);

  // Brand title
  ctx.fillStyle = '#1C1E21';
  ctx.font = 'bold 34px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('Krikbuzz', 44, 58);
  ctx.fillStyle = '#E05A2B';
  ctx.fillText('Live', 200, 58);

  ctx.fillStyle = '#6B635B';
  ctx.font = '600 19px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${opts.matchLabel} · ${opts.scoreLine}`, width - 44, 56);
  ctx.textAlign = 'left';

  // Left: snapshot of the 3D Wagon Wheel canvas (or clean turf fallback circle)
  const imgX = 44;
  const imgY = 128;
  const imgW = 730;
  const imgH = 496;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(imgX, imgY, imgW, imgH, 16);
  ctx.clip();

  if (opts.sourceCanvas) {
    try {
      ctx.drawImage(opts.sourceCanvas, imgX, imgY, imgW, imgH);
    } catch {
      ctx.fillStyle = '#2E6F40';
      ctx.fillRect(imgX, imgY, imgW, imgH);
    }
  } else {
    ctx.fillStyle = '#2E6F40';
    ctx.fillRect(imgX, imgY, imgW, imgH);
  }
  ctx.restore();

  ctx.strokeStyle = '#D6CBB9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(imgX, imgY, imgW, imgH, 16);
  ctx.stroke();

  // Right stats panel
  const px = 808;
  const pw = width - px - 44;
  ctx.fillStyle = '#EBE3D5';
  ctx.beginPath();
  ctx.roundRect(px, imgY, pw, imgH, 16);
  ctx.fill();
  ctx.strokeStyle = '#D6CBB9';
  ctx.stroke();

  ctx.fillStyle = '#E05A2B';
  ctx.font = 'bold 14px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(opts.lensLabel.toUpperCase(), px + 28, imgY + 46);

  ctx.fillStyle = '#1C1E21';
  ctx.font = 'bold 30px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('Shot Card', px + 28, imgY + 86);

  // Hotspot box
  ctx.fillStyle = '#F7F3EB';
  ctx.beginPath();
  ctx.roundRect(px + 24, imgY + 116, pw - 48, 108, 12);
  ctx.fill();
  ctx.strokeStyle = '#E05A2B';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#6B635B';
  ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('TOP SCORING ZONE', px + 42, imgY + 148);
  ctx.fillStyle = '#E05A2B';
  ctx.font = 'bold 30px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(opts.hotspot ? opts.hotspot.label : 'Building…', px + 42, imgY + 186);
  ctx.fillStyle = '#1C1E21';
  ctx.font = '600 16px ui-monospace, monospace';
  ctx.fillText(
    opts.hotspot ? `${opts.hotspot.runs} runs · ${opts.hotspot.pct}% share` : '—',
    px + 42,
    imgY + 210,
  );

  // Breakdown counters
  const rows: Array<[string, string, string]> = [
    ['SIXES (6s)', String(opts.counts[6]), '#E05A2B'],
    ['FOURS (4s)', String(opts.counts[4]), '#E05A2B'],
    ['THREES (3s)', String(opts.counts[3]), '#2E6F40'],
    ['TWOS (2s)', String(opts.counts[2]), '#2E6F40'],
    ['SINGLES (1s)', String(opts.counts[1]), '#2E6F40'],
    ['TOTAL SHOTS', String(opts.counts.all), '#1C1E21'],
  ];

  rows.forEach(([label, value, color], i) => {
    const ry = imgY + 266 + i * 36;
    ctx.fillStyle = '#6B635B';
    ctx.font = '600 14px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(label, px + 28, ry);
    ctx.fillStyle = color;
    ctx.font = 'bold 20px ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(value, px + pw - 28, ry);
    ctx.textAlign = 'left';
  });

  // Footer disclosure
  ctx.fillStyle = '#6B635B';
  ctx.font = '500 13px ui-monospace, monospace';
  ctx.fillText('krikbuzz.vercel.app · Illustrative Path (derived from ball outcome & shot zone)', 44, height - 22);

  const link = document.createElement('a');
  link.download = `krikbuzz-shot-card-${Date.now()}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}
