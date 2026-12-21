export interface InfographicExportPayload {
  year: number;
  totalMembersCount: number;
  totalAssessedSum: number;
  totalPaidSum: number;
  netOutstandingSum: number;
  totalOverpaymentsSum: number;
  totalIndebtednessBeforeOffsets: number;
  fullyPaidCount: number;
  partiallyPaidCount: number;
  delinquentCount: number;
  fullyPaidPct: number;
  partiallyPaidPct: number;
  delinquentPct: number;
  collectionRate: number;
  outstandingRate: number;
  bucketCounts: Array<{ label: string; shortLabel?: string; count: number; color: string }>;
  bucketAmounts: Array<{ label: string; amount: number; color: string }>;
  delinquentAmt: number;
  partiallyPaidAmt: number;
  fullyPaidAmt: number;
  highestOutstanding: number;
  averageOutstandingAll: number;
  averageOutstandingExcludingOverpaid: number;
  medianOutstanding: number;
  monthlyCollections: Array<{ monthLabel: string; amount: number; count: number }>;
  composition: {
    totalArrearsBF: number;
    totalCurrentAssessment: number;
    totalBilled: number;
  };
  ageBrackets: Array<{
    label: string;
    discountLabel: string;
    count: number;
    billedAmount: number;
    discountRelief: number;
    color: string;
  }>;
}

const fmtGhs = (n: number) =>
  `GH₵${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtAbsGhs = (n: number) =>
  n < 0 ? `(${fmtGhs(Math.abs(n))})` : fmtGhs(n);

const fmtShortGhs = (n: number) => {
  const abs = Math.abs(n || 0);
  const str =
    abs >= 1000
      ? `GH₵${(abs / 1000).toFixed(abs >= 10000 ? 1 : 2)}k`
      : `GH₵${abs.toFixed(0)}`;
  return n < 0 ? `(${str})` : str;
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawInsightBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  opts?: { bg?: string; border?: string; color?: string }
) {
  drawRoundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = opts?.bg || '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = opts?.border || '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = opts?.color || '#334155';
  ctx.font = '600 17px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Simple 2-line word wrap
  const maxW = w - 36;
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  const startY = lines.length === 1 ? y + h / 2 : y + h / 2 - 12;
  lines.slice(0, 2).forEach((ln, idx) => {
    ctx.fillText(ln, x + 18, startY + idx * 24);
  });
}

export async function downloadInfographicCardPng(
  cardNumber: number,
  title: string,
  data: InfographicExportPayload
): Promise<void> {
  const W = 1200;
  const H = 780;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = '#061B33';
  ctx.fillRect(0, 0, W, 92);
  ctx.fillStyle = '#C9A84C';
  ctx.fillRect(0, 92, W, 4);

  // Card Number Badge
  ctx.beginPath();
  ctx.arc(58, 46, 22, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.fillStyle = '#061B33';
  ctx.font = '900 22px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(cardNumber), 58, 47);

  // Title & Subtitle
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 24px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(title.toUpperCase(), 96, 36);

  ctx.fillStyle = '#E5C97B';
  ctx.font = '600 14px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`St. Margaret-Mary Commandery #500 • ${data.year} Financial Analytics`, 96, 65);

  const dateLabel = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  ctx.textAlign = 'right';
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 14px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`As of ${dateLabel}`, W - 40, 48);

  // Body area: y = 118..720
  const bx = 48;
  const by = 122;
  const bw = W - 96;
  const bh = 592;

  if (cardNumber === 1) {
    const tiles = [
      { label: 'TOTAL ASSESSED MEMBERS', value: String(data.totalMembersCount), bg: '#F0F4F8', border: '#CBD5E1', color: '#0A1628' },
      { label: 'TOTAL ASSESSED', value: fmtGhs(data.totalAssessedSum), bg: '#F0FDF4', border: '#BBF7D0', color: '#15803D' },
      { label: 'TOTAL PAID', value: fmtGhs(data.totalPaidSum), bg: '#ECFDF5', border: '#A7F3D0', color: '#047857' },
      { label: 'NET OUTSTANDING', value: fmtGhs(data.netOutstandingSum), bg: '#FFFBEB', border: '#FDE68A', color: '#B45309' },
      { label: 'TOTAL OVERPAYMENTS', value: fmtGhs(data.totalOverpaymentsSum), bg: '#FFF5F5', border: '#FECACA', color: '#B91C1C' },
      { label: 'ACTUAL INDEBTEDNESS', value: fmtGhs(data.totalIndebtednessBeforeOffsets), bg: '#F5F3FF', border: '#DDD6FE', color: '#6D28D9' },
    ];
    const cols = 2;
    const gap = 22;
    const tileW = (bw - gap) / cols;
    const tileH = (bh - gap * 2) / 3;
    tiles.forEach((t, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const tx = bx + col * (tileW + gap);
      const ty = by + row * (tileH + gap);
      drawRoundRect(ctx, tx, ty, tileW, tileH, 14);
      ctx.fillStyle = t.bg;
      ctx.fill();
      ctx.strokeStyle = t.border;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = t.color;
      ctx.font = '800 15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(t.label, tx + 28, ty + 48);

      ctx.font = '900 38px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(t.value, tx + 28, ty + 110);
    });
  } else if (cardNumber === 2) {
    const cx = bx + 250;
    const cy = by + 230;
    const r = 155;
    const lw = 38;
    const segments = [
      { pct: data.fullyPaidPct, color: '#16A34A', label: 'Fully Paid', count: data.fullyPaidCount },
      { pct: data.partiallyPaidPct, color: '#F59E0B', label: 'Partially Paid', count: data.partiallyPaidCount },
      { pct: data.delinquentPct, color: '#DC2626', label: 'Delinquent', count: data.delinquentCount },
    ];

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#F1F5F9';
    ctx.lineWidth = lw;
    ctx.stroke();

    let startAngle = -Math.PI / 2;
    for (const seg of segments) {
      if (seg.pct <= 0) continue;
      const sweep = (seg.pct / 100) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, startAngle, startAngle + sweep);
      ctx.strokeStyle = seg.color;
      ctx.lineWidth = lw;
      ctx.stroke();
      startAngle += sweep;
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0A1628';
    ctx.font = '900 54px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(String(data.totalMembersCount), cx, cy - 10);
    ctx.fillStyle = '#64748B';
    ctx.font = '800 15px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('ASSESSED BROTHERS', cx, cy + 28);

    // Legend
    const lx = bx + 510;
    segments.forEach((seg, idx) => {
      const ly = by + 115 + idx * 90;
      drawRoundRect(ctx, lx, ly - 14, 24, 24, 5);
      ctx.fillStyle = seg.color;
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F172A';
      ctx.font = '800 22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(seg.label, lx + 38, ly - 4);
      ctx.fillStyle = '#475569';
      ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`${seg.count} Brothers (${seg.pct.toFixed(1)}%)`, lx + 38, ly + 24);
    });

    drawInsightBox(
      ctx,
      bx,
      by + bh - 80,
      bw,
      72,
      `Insight: ${data.fullyPaidPct.toFixed(1)}% (${data.fullyPaidCount}) are fully paid, ${data.partiallyPaidPct.toFixed(1)}% (${data.partiallyPaidCount}) have made partial payments, and ${data.delinquentCount} brother(s) (${data.delinquentPct.toFixed(1)}%) have made zero payments.`
    );
  } else if (cardNumber === 3 || cardNumber === 5) {
    const isAmount = cardNumber === 5;
    const rows = isAmount
      ? data.bucketAmounts.map(b => ({ label: b.label, val: Math.abs(b.amount), text: fmtAbsGhs(b.amount), color: b.color }))
      : data.bucketCounts.map(b => ({
          label: b.label,
          val: b.count,
          text: `${b.count} (${data.totalMembersCount > 0 ? ((b.count / data.totalMembersCount) * 100).toFixed(0) : '0'}%)`,
          color: b.color,
        }));
    const maxV = Math.max(...rows.map(r => r.val), 1);

    rows.forEach((row, idx) => {
      const ry = by + 24 + idx * 84;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#334155';
      ctx.font = '800 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(row.label, bx + 170, ry + 20);

      const barX = bx + 195;
      const barMaxW = bw - 390;
      drawRoundRect(ctx, barX, ry, barMaxW, 40, 8);
      ctx.fillStyle = '#F1F5F9';
      ctx.fill();

      const fillW = Math.max(row.val > 0 ? 10 : 0, (row.val / maxV) * barMaxW);
      if (fillW > 0) {
        drawRoundRect(ctx, barX, ry, fillW, 40, 8);
        ctx.fillStyle = row.color;
        ctx.fill();
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0A1628';
      ctx.font = '800 19px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(row.text, barX + barMaxW + 18, ry + 20);
    });

    if (isAmount) {
      drawInsightBox(
        ctx,
        bx,
        by + bh - 80,
        bw,
        72,
        `Net Outstanding: ${fmtGhs(data.netOutstandingSum)} • Total Overpayments / Credits: ${fmtGhs(data.totalOverpaymentsSum)} • Gross Active Debt: ${fmtGhs(data.totalIndebtednessBeforeOffsets)}.`
      );
    } else {
      const lowPct = data.totalMembersCount > 0
        ? (((data.bucketCounts[3]?.count || 0) + (data.bucketCounts[4]?.count || 0)) / data.totalMembersCount) * 100
        : 0;
      const highPct = data.totalMembersCount > 0
        ? (((data.bucketCounts[0]?.count || 0) + (data.bucketCounts[1]?.count || 0)) / data.totalMembersCount) * 100
        : 0;
      drawInsightBox(
        ctx,
        bx,
        by + bh - 80,
        bw,
        72,
        `Summary: ${lowPct.toFixed(1)}% of assessed brothers owe GH₵500 or less, while ${highPct.toFixed(1)}% owe GH₵1,000 or more.`
      );
    }
  } else if (cardNumber === 4) {
    const cx = bx + 250;
    const cy = by + 230;
    const r = 155;
    const lw = 38;

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#F1F5F9';
    ctx.lineWidth = lw;
    ctx.stroke();

    const collSweep = (Math.min(100, Math.max(0, data.collectionRate)) / 100) * Math.PI * 2;
    const start = -Math.PI / 2;
    if (collSweep > 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, start, start + collSweep);
      ctx.strokeStyle = '#16A34A';
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    if (data.outstandingRate > 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, start + collSweep, start + Math.PI * 2);
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#16A34A';
    ctx.font = '900 44px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${data.collectionRate.toFixed(1)}%`, cx, cy - 8);
    ctx.fillStyle = '#64748B';
    ctx.font = '800 14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('COLLECTION RATE', cx, cy + 28);

    const items = [
      { label: 'TOTAL ASSESSED (100%)', val: fmtGhs(data.totalAssessedSum), color: '#1D4ED8' },
      { label: `TOTAL PAID (${data.collectionRate.toFixed(1)}%)`, val: fmtGhs(data.totalPaidSum), color: '#16A34A' },
      { label: `NET OUTSTANDING (${data.outstandingRate.toFixed(1)}%)`, val: fmtGhs(data.netOutstandingSum), color: '#DC2626' },
    ];
    items.forEach((it, idx) => {
      const ly = by + 115 + idx * 92;
      drawRoundRect(ctx, bx + 500, ly - 12, 18, 18, 4);
      ctx.fillStyle = it.color;
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.font = '800 15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(it.label, bx + 530, ly - 3);
      ctx.fillStyle = it.color;
      ctx.font = '900 28px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(it.val, bx + 530, ly + 28);
    });

    drawInsightBox(
      ctx,
      bx,
      by + bh - 80,
      bw,
      72,
      `We have collected ${data.collectionRate.toFixed(1)}% of total assessments (${fmtGhs(data.totalPaidSum)}). ${fmtGhs(data.netOutstandingSum)} remains outstanding.`
    );
  } else if (cardNumber === 6) {
    // True dynamically-scaled waterfall chart
    const chartBottom = by + 400;
    const maxChartH = 290;
    const maxVal = Math.max(data.totalAssessedSum, data.totalPaidSum, data.netOutstandingSum, data.totalOverpaymentsSum, 1);

    const billedH = Math.max(12, (data.totalAssessedSum / maxVal) * maxChartH);
    const paidH = Math.max(10, (data.totalPaidSum / maxVal) * maxChartH);
    const owedH = Math.max(10, (Math.max(0, data.netOutstandingSum) / maxVal) * maxChartH);
    const overH = Math.max(8, (data.totalOverpaymentsSum / maxVal) * maxChartH);

    const billedY = chartBottom - billedH;
    const paidY = billedY; // descends from top of Billed
    const owedY = chartBottom - owedH;
    const overY = chartBottom - overH;

    // Grid lines
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, chartBottom);
    ctx.lineTo(bx + bw, chartBottom);
    ctx.stroke();

    const cols = [
      { label: 'Total Billed', val: fmtGhs(data.totalAssessedSum), x: bx + 80, y: billedY, h: billedH, color: '#1E3A8A' },
      { label: 'Total Paid', val: `(${fmtGhs(data.totalPaidSum)})`, x: bx + 330, y: paidY, h: paidH, color: '#16A34A' },
      { label: 'Net Owed', val: fmtGhs(data.netOutstandingSum), x: bx + 580, y: owedY, h: owedH, color: '#DC2626' },
      { label: 'Overpaid', val: fmtGhs(data.totalOverpaymentsSum), x: bx + 830, y: overY, h: overH, color: '#64748B' },
    ];

    const colW = 130;
    // Step connectors
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cols[0].x + colW, cols[0].y);
    ctx.lineTo(cols[1].x, cols[1].y);
    ctx.moveTo(cols[1].x + colW, cols[1].y + cols[1].h);
    ctx.lineTo(cols[2].x, cols[2].y);
    ctx.stroke();
    ctx.restore();

    cols.forEach(c => {
      drawRoundRect(ctx, c.x, c.y, colW, c.h, 6);
      ctx.fillStyle = c.color;
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = c.color;
      ctx.font = '800 17px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(c.val, c.x + colW / 2, c.y - 16);

      ctx.fillStyle = '#334155';
      ctx.font = '800 16px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(c.label.toUpperCase(), c.x + colW / 2, chartBottom + 28);
    });

    drawInsightBox(
      ctx,
      bx,
      by + bh - 80,
      bw,
      72,
      `Gross Debt (Before Overpayment Offsets): ${fmtGhs(data.totalIndebtednessBeforeOffsets)} • Net Debt (After Offsets): ${fmtGhs(data.netOutstandingSum)}.`
    );
  } else if (cardNumber === 7) {
    const chartBottom = by + 390;
    const maxChartH = 270;
    const cols = [
      { label: 'Delinquent', count: data.delinquentCount, amt: data.delinquentAmt, color: '#DC2626', x: bx + 180 },
      { label: 'Partially Paid', count: data.partiallyPaidCount, amt: data.partiallyPaidAmt, color: '#F59E0B', x: bx + 550 },
      { label: 'Fully Paid', count: data.fullyPaidCount, amt: data.fullyPaidAmt, color: '#16A34A', x: bx + 920 },
    ];
    const maxCount = Math.max(...cols.map(c => c.count), 1);
    const maxAmt = Math.max(...cols.map(c => Math.max(0, c.amt)), 1);

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, chartBottom);
    ctx.lineTo(bx + bw, chartBottom);
    ctx.stroke();

    // Draw member count bars
    cols.forEach(c => {
      const barH = Math.max(16, (c.count / maxCount) * maxChartH);
      drawRoundRect(ctx, c.x - 45, chartBottom - barH, 90, barH, 6);
      ctx.fillStyle = `${c.color}26`;
      ctx.fill();
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#0A1628';
      ctx.font = '800 17px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(c.label.toUpperCase(), c.x, chartBottom + 28);
      ctx.fillStyle = '#475569';
      ctx.font = '700 15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`${c.count} Brothers`, c.x, chartBottom + 52);
    });

    // Draw amount line
    const pts = cols.map(c => ({
      x: c.x,
      y: c.amt <= 0 ? chartBottom - 8 : chartBottom - (c.amt / maxAmt) * (maxChartH - 25),
      amtText: fmtAbsGhs(c.amt),
    }));

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 4;
    ctx.stroke();

    pts.forEach((p, idx) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#DC2626';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#991B1B';
      ctx.font = '800 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(p.amtText, p.x, idx === 2 ? p.y - 20 : p.y - 18);
    });

    const partialShare = data.totalIndebtednessBeforeOffsets > 0
      ? (data.partiallyPaidAmt / data.totalIndebtednessBeforeOffsets) * 100
      : 0;
    drawInsightBox(
      ctx,
      bx,
      by + bh - 80,
      bw,
      72,
      `Bars = Brother count • Line = Outstanding debt. Partially paid brothers represent ${partialShare.toFixed(1)}% of gross unpaid debt.`
    );
  } else if (cardNumber === 8) {
    const chartBottom = by + 400;
    const maxChartH = 290;
    const maxC = Math.max(...data.bucketCounts.map(b => b.count), 1);

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, chartBottom);
    ctx.lineTo(bx + bw, chartBottom);
    ctx.stroke();

    const spacing = bw / data.bucketCounts.length;
    const barW = 92;
    data.bucketCounts.forEach((b, idx) => {
      const cx = bx + idx * spacing + spacing / 2;
      const barH = Math.max(b.count > 0 ? 12 : 0, (b.count / maxC) * maxChartH);
      const y = chartBottom - barH;
      if (barH > 0) {
        drawRoundRect(ctx, cx - barW / 2, y, barW, barH, 8);
        ctx.fillStyle = b.color;
        ctx.fill();
      }
      const pct = data.totalMembersCount > 0 ? ((b.count / data.totalMembersCount) * 100).toFixed(1) : '0.0';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0A1628';
      ctx.font = '900 20px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`${b.count} (${pct}%)`, cx, y - 16);

      ctx.fillStyle = '#334155';
      ctx.font = '800 15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(b.label, cx, chartBottom + 28);
    });

    const smallDebtPct = data.totalMembersCount > 0
      ? (((data.bucketCounts[3]?.count || 0) / data.totalMembersCount) * 100).toFixed(1)
      : '0.0';
    drawInsightBox(
      ctx,
      bx,
      by + bh - 80,
      bw,
      72,
      `${smallDebtPct}% of assessed brothers owe between GH₵1 and GH₵499.`
    );
  } else if (cardNumber === 9) {
    const stats = [
      { label: 'HIGHEST OWED', val: fmtGhs(data.highestOutstanding), color: '#DC2626' },
      { label: 'AVERAGE (ALL ASSESSED)', val: fmtGhs(data.averageOutstandingAll), color: '#1D4ED8' },
      { label: 'AVERAGE (OWED ONLY)', val: fmtGhs(data.averageOutstandingExcludingOverpaid), color: '#EA580C' },
      { label: 'MEDIAN OWED', val: fmtGhs(data.medianOutstanding), color: '#16A34A' },
      { label: 'TOTAL OVERPAID', val: fmtGhs(data.totalOverpaymentsSum), color: '#64748B' },
      { label: 'GROSS DEBT BEFORE OFFSETS', val: fmtGhs(data.totalIndebtednessBeforeOffsets), color: '#7C3AED' },
    ];
    const cols = 2;
    const gap = 22;
    const cardW = (bw - gap) / cols;
    const cardH = 132;
    stats.forEach((st, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const sx = bx + col * (cardW + gap);
      const sy = by + row * (cardH + 18);
      drawRoundRect(ctx, sx, sy, cardW, cardH, 12);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = st.color;
      ctx.fillRect(sx, sy + 14, 6, cardH - 28);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.font = '800 14px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(st.label, sx + 26, sy + 40);

      ctx.fillStyle = '#0A1628';
      ctx.font = '900 32px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(st.val, sx + 26, sy + 88);
    });

    drawInsightBox(
      ctx,
      bx,
      by + bh - 80,
      bw,
      72,
      `Mean active debt is ${fmtGhs(data.averageOutstandingExcludingOverpaid)}, while the median brother owing debt sits at ${fmtGhs(data.medianOutstanding)}.`,
      { bg: '#F5F3FF', border: '#DDD6FE', color: '#5B21B6' }
    );
  } else if (cardNumber === 10) {
    const chartBottom = by + 400;
    const maxChartH = 290;
    const maxAmt = Math.max(...data.monthlyCollections.map(m => m.amount), 1);
    const peak = data.monthlyCollections.reduce(
      (best, cur) => (cur.amount > best.amount ? cur : best),
      data.monthlyCollections[0] || { monthLabel: '—', amount: 0, count: 0 }
    );
    const ytdTotal = data.monthlyCollections.reduce((s, m) => s + m.amount, 0);

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, chartBottom);
    ctx.lineTo(bx + bw, chartBottom);
    ctx.stroke();

    const spacing = bw / 12;
    const barW = 48;
    data.monthlyCollections.forEach((m, idx) => {
      const cx = bx + idx * spacing + spacing / 2;
      const barH = m.amount > 0 ? Math.max(12, (m.amount / maxAmt) * maxChartH) : 0;
      const y = chartBottom - barH;
      const isPeak = m.amount > 0 && m.monthLabel === peak.monthLabel;

      if (barH > 0) {
        drawRoundRect(ctx, cx - barW / 2, y, barW, barH, 6);
        ctx.fillStyle = isPeak ? '#C9A84C' : '#1E3A8A';
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = isPeak ? '#92400E' : '#0A1628';
        ctx.font = '800 13px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(fmtShortGhs(m.amount), cx, y - 14);
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = '#334155';
      ctx.font = '800 15px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(m.monthLabel, cx, chartBottom + 26);
    });

    drawInsightBox(
      ctx,
      bx,
      by + bh - 80,
      bw,
      72,
      `${data.year} Assessment Cash Collected YTD: ${fmtGhs(ytdTotal)} • Peak Collection Month: ${peak.monthLabel} (${fmtGhs(peak.amount)}).`
    );
  } else if (cardNumber === 11) {
    const { totalArrearsBF, totalCurrentAssessment, totalBilled } = data.composition;
    const bars = [
      { label: `${data.year} Annual Billing`, val: totalCurrentAssessment, color: '#1E3A8A' },
      { label: 'Prior Arrears B/F', val: totalArrearsBF, color: totalArrearsBF < 0 ? '#16A34A' : '#EA580C' },
      { label: 'Combined Assessed', val: totalBilled, color: '#0F172A' },
    ];
    const maxV = Math.max(...bars.map(b => Math.abs(b.val)), 1);

    bars.forEach((b, idx) => {
      const ry = by + 56 + idx * 120;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#334155';
      ctx.font = '800 19px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(b.label, bx + 230, ry + 26);

      const barX = bx + 255;
      const barMaxW = bw - 480;
      drawRoundRect(ctx, barX, ry, barMaxW, 50, 10);
      ctx.fillStyle = '#F1F5F9';
      ctx.fill();

      const fillW = Math.max(12, (Math.abs(b.val) / maxV) * barMaxW);
      drawRoundRect(ctx, barX, ry, fillW, 50, 10);
      ctx.fillStyle = b.color;
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0A1628';
      ctx.font = '900 22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(fmtAbsGhs(b.val), barX + barMaxW + 20, ry + 26);
    });

    const currShare = totalBilled > 0 ? (totalCurrentAssessment / totalBilled) * 100 : 0;
    drawInsightBox(
      ctx,
      bx,
      by + bh - 80,
      bw,
      72,
      `${currShare.toFixed(1)}% of ${data.year} total billed dues comes from ${data.year} annual assessments; net prior-year carryover accounts for ${fmtAbsGhs(totalArrearsBF)}.`
    );
  } else if (cardNumber === 12) {
    const maxCount = Math.max(...data.ageBrackets.map(b => b.count), 1);
    const totalRelief = data.ageBrackets.reduce((s, b) => s + b.discountRelief, 0);
    const seniorCount = data.ageBrackets
      .filter(b => !b.discountLabel.startsWith('Full Rate'))
      .reduce((s, b) => s + b.count, 0);

    data.ageBrackets.forEach((b, idx) => {
      const ry = by + 38 + idx * 102;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0F172A';
      ctx.font = '800 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(b.label, bx + 200, ry + 14);
      ctx.fillStyle = '#64748B';
      ctx.font = '700 14px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(b.discountLabel, bx + 200, ry + 36);

      const barX = bx + 225;
      const barMaxW = bw - 480;
      drawRoundRect(ctx, barX, ry + 2, barMaxW, 42, 8);
      ctx.fillStyle = '#F1F5F9';
      ctx.fill();

      const fillW = b.count > 0 ? Math.max(12, (b.count / maxCount) * barMaxW) : 0;
      if (fillW > 0) {
        drawRoundRect(ctx, barX, ry + 2, fillW, 42, 8);
        ctx.fillStyle = b.color;
        ctx.fill();
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0A1628';
      ctx.font = '800 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`${b.count} Brothers`, barX + barMaxW + 18, ry + 14);
      ctx.fillStyle = '#475569';
      ctx.font = '700 14px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(
        b.discountRelief > 0 ? `Relief: ${fmtGhs(b.discountRelief)}` : `Billed: ${fmtGhs(b.billedAmount)}`,
        barX + barMaxW + 18,
        ry + 36
      );
    });

    drawInsightBox(
      ctx,
      bx,
      by + bh - 80,
      bw,
      72,
      `${seniorCount} Senior Brother(s) (Age 70+) receive graduated KSJI discounts totaling ${fmtGhs(totalRelief)} in ${data.year} dues relief.`,
      { bg: '#EFF6FF', border: '#BFDBFE', color: '#1E3A8A' }
    );
  }

  // Footer
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, H - 44, W, 44);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(0, H - 44, W, 1);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`KSJI Commandery #500 Official Infographic • Chart #${cardNumber}`, 48, H - 22);

  ctx.textAlign = 'right';
  ctx.fillText('app.ksji500.org • Ready for WhatsApp Sharing', W - 48, H - 22);

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to generate PNG image');

  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const filename = `ksji-chart-${String(cardNumber).padStart(2, '0')}-${slug}.png`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
