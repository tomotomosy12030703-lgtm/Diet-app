// 外部ライブラリなしの軽量Canvasグラフ描画モジュール(オフラインで動作)

function getCssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name);
  return v ? v.trim() : fallback;
}

function niceRange(min, max) {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const pad = (max - min) * 0.15 || 1;
  return [Math.floor(min - pad), Math.ceil(max + pad)];
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{labels:string[], datasets:{data:(number|null)[], color:string, label:string, dashed?:boolean}[], yFormat?:(v:number)=>string}} opts
 */
export function drawLineChart(canvas, opts) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const width = rect.width || canvas.parentElement.clientWidth || 320;
  const height = 220;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const { labels, datasets, yFormat = (v) => String(Math.round(v)) } = opts;
  const textColor = getCssVar('--chart-text', '#6b7280');
  const gridColor = getCssVar('--chart-grid', '#e5e7eb');
  const padR = 12, padT = 14, padB = 26;

  if (!labels || labels.length === 0) {
    ctx.fillStyle = textColor;
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('データがありません', width / 2, height / 2);
    return;
  }

  const allVals = datasets.flatMap(d => d.data.filter(v => v !== null && v !== undefined));
  if (allVals.length === 0) {
    ctx.fillStyle = textColor;
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('データがありません', width / 2, height / 2);
    return;
  }
  const [minV, maxV] = niceRange(Math.min(...allVals), Math.max(...allVals));

  // Y軸ラベルの最大幅に合わせて左余白を可変にする(桁数が増えても欠けないように)
  ctx.font = '11px sans-serif';
  const gridLines = 4;
  let maxLabelWidth = 0;
  for (let i = 0; i <= gridLines; i++) {
    const v = minV + ((maxV - minV) * i) / gridLines;
    maxLabelWidth = Math.max(maxLabelWidth, ctx.measureText(yFormat(v)).width);
  }
  const padL = Math.ceil(maxLabelWidth) + 18;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xStep = labels.length > 1 ? plotW / (labels.length - 1) : 0;
  const xAt = (i) => padL + xStep * i;
  const yAt = (v) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

  // グリッド線・Y軸ラベル
  ctx.strokeStyle = gridColor;
  ctx.fillStyle = textColor;
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= gridLines; i++) {
    const v = minV + ((maxV - minV) * i) / gridLines;
    const y = yAt(v);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(width - padR, y);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillText(yFormat(v), padL - 6, y);
  }

  // X軸ラベル(間引き表示)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const maxLabels = Math.max(2, Math.floor(plotW / 55));
  const labelStep = Math.max(1, Math.ceil(labels.length / maxLabels));
  labels.forEach((lab, i) => {
    if (i % labelStep === 0 || i === labels.length - 1) {
      ctx.fillText(lab, xAt(i), height - padB + 6);
    }
  });

  // エリア塗り(先頭データセットのみ、実線の場合に強調表示)
  const primary = datasets[0];
  if (primary && !primary.dashed) {
    const pts = [];
    primary.data.forEach((v, i) => { if (v !== null && v !== undefined) pts.push([xAt(i), yAt(v)]); });
    if (pts.length > 1) {
      const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      grad.addColorStop(0, primary.color + '33');
      grad.addColorStop(1, primary.color + '00');
      ctx.beginPath();
      ctx.moveTo(pts[0][0], padT + plotH);
      pts.forEach(([x, y]) => ctx.lineTo(x, y));
      ctx.lineTo(pts[pts.length - 1][0], padT + plotH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }

  // データ系列描画
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  datasets.forEach((ds) => {
    ctx.strokeStyle = ds.color;
    ctx.lineWidth = ds.dashed ? 1.5 : 2.4;
    ctx.setLineDash(ds.dashed ? [5, 4] : []);
    ctx.beginPath();
    let started = false;
    ds.data.forEach((v, i) => {
      if (v === null || v === undefined) { started = false; return; }
      const x = xAt(i), y = yAt(v);
      if (!started) { ctx.moveTo(x, y); started = true; }
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    if (!ds.dashed) {
      const surfaceColor = getCssVar('--surface', '#ffffff');
      ds.data.forEach((v, i) => {
        if (v === null || v === undefined) return;
        ctx.beginPath();
        ctx.arc(xAt(i), yAt(v), 3.2, 0, Math.PI * 2);
        ctx.fillStyle = ds.color;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(xAt(i), yAt(v), 1.3, 0, Math.PI * 2);
        ctx.fillStyle = surfaceColor;
        ctx.fill();
      });
    }
  });

  // 凡例
  let lx = padL;
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const ly = 8;
  datasets.forEach((ds) => {
    ctx.fillStyle = ds.color;
    ctx.fillRect(lx, ly - 4, 10, 3);
    ctx.fillStyle = textColor;
    const w = ctx.measureText(ds.label).width;
    ctx.fillText(ds.label, lx + 14, ly - 2);
    lx += 14 + w + 14;
  });
}
