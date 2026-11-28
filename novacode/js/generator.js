/**
 * NovaCode - Generator Visual (Canvas y SVG)
 * Renderizado de alta definición vectorial y rasterizado para exportación e impresión.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./codec.js'));
  } else {
    root.NovaGenerator = factory(root.NovaCodec);
  }
})(typeof self !== 'undefined' ? self : this, function (Codec) {

  const GRID_SIZE = Codec.GRID_SIZE;
  const FINDER_SIZE = Codec.FINDER_SIZE;
  const ALIGN_SIZE = Codec.ALIGN_SIZE;

  /**
   * Renderiza el código NovaCode en un elemento HTML5 Canvas.
   */
  function renderToCanvas(url, canvas, options = {}) {
    const {
      cellSize = 16,
      margin = 4,
      fgColor = '#0f172a',
      bgColor = '#ffffff',
      style = 'rounded', // 'square', 'rounded', 'dots'
      logoIcon = null,    // 'star', 'zap', 'globe', 'link', o SVG path
      logoText = null
    } = options;

    const nc = new Codec.NovaCodeMatrix();
    const flatMat = nc.encode(url);
    const n = GRID_SIZE;
    const totalSize = (n + 2 * margin) * cellSize;

    canvas.width = totalSize;
    canvas.height = totalSize;
    const ctx = canvas.getContext('2d');

    // Fondo
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, totalSize, totalSize);

    // Dibujar celdas de datos
    ctx.fillStyle = fgColor;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const isFinder = (
          (r < FINDER_SIZE && c < FINDER_SIZE) ||
          (r < FINDER_SIZE && c >= n - FINDER_SIZE) ||
          (r >= n - FINDER_SIZE && c < FINDER_SIZE) ||
          (r >= n - FINDER_SIZE + 1 && r < n - FINDER_SIZE + 1 + ALIGN_SIZE &&
           c >= n - FINDER_SIZE + 1 && c < n - FINDER_SIZE + 1 + ALIGN_SIZE)
        );

        if (!isFinder && flatMat[r * n + c] === 1) {
          const x = (c + margin) * cellSize;
          const y = (r + margin) * cellSize;

          if (style === 'dots') {
            ctx.beginPath();
            ctx.arc(x + cellSize / 2, y + cellSize / 2, (cellSize / 2) * 0.85, 0, Math.PI * 2);
            ctx.fill();
          } else if (style === 'rounded') {
            const rad = Math.max(2, cellSize * 0.25);
            drawRoundedRect(ctx, x + 0.5, y + 0.5, cellSize - 1, cellSize - 1, rad);
            ctx.fill();
          } else {
            ctx.fillRect(x, y, cellSize, cellSize);
          }
        }
      }
    }

    // Dibujar 3 marcadores Bullseye 7x7 sólidos
    function drawBullseye(topMod, leftMod) {
      const x = (leftMod + margin) * cellSize;
      const y = (topMod + margin) * cellSize;
      const s = FINDER_SIZE * cellSize;

      ctx.fillStyle = fgColor;
      drawRoundedRect(ctx, x, y, s, s, cellSize);
      ctx.fill();

      ctx.fillStyle = bgColor;
      const ws = s - 2 * cellSize;
      drawRoundedRect(ctx, x + cellSize, y + cellSize, ws, ws, Math.max(1, cellSize - 2));
      ctx.fill();

      ctx.fillStyle = fgColor;
      const cs = 3 * cellSize;
      drawRoundedRect(ctx, x + 2 * cellSize, y + 2 * cellSize, cs, cs, Math.max(1, cellSize - 4));
      ctx.fill();
    }

    drawBullseye(0, 0);
    drawBullseye(0, n - FINDER_SIZE);
    drawBullseye(n - FINDER_SIZE, 0);

    // Dibujar marcador de alineación 5x5 en Bottom-Right (módulo 19 a 23)
    const brR = n - FINDER_SIZE + 1;
    const brC = n - FINDER_SIZE + 1;
    const brX = (brC + margin) * cellSize;
    const brY = (brR + margin) * cellSize;
    const brS = ALIGN_SIZE * cellSize;

    ctx.fillStyle = fgColor;
    ctx.fillRect(brX, brY, brS, brS);
    ctx.fillStyle = bgColor;
    ctx.fillRect(brX + cellSize, brY + cellSize, brS - 2 * cellSize, brS - 2 * cellSize);
    ctx.fillStyle = fgColor;
    ctx.fillRect(brX + 2 * cellSize, brY + 2 * cellSize, cellSize, cellSize);

    // Logo central decorativo (opcional)
    if (logoIcon || logoText) {
      const centerMod = Math.floor(n / 2);
      const logoModRadius = 2; // área 5x5 en el centro protegida por ECC
      const lx = (centerMod - logoModRadius + margin) * cellSize;
      const ly = (centerMod - logoModRadius + margin) * cellSize;
      const ls = (2 * logoModRadius + 1) * cellSize;

      // Caja circular blanca de fondo para el logo
      ctx.fillStyle = bgColor;
      ctx.beginPath();
      ctx.arc(lx + ls / 2, ly + ls / 2, (ls / 2) * 1.05, 0, Math.PI * 2);
      ctx.fill();

      // Borde del logo
      ctx.strokeStyle = fgColor;
      ctx.lineWidth = Math.max(2, cellSize * 0.2);
      ctx.stroke();

      // Contenido del logo
      ctx.fillStyle = fgColor;
      if (logoIcon === 'star') {
        drawStar(ctx, lx + ls / 2, ly + ls / 2, 5, ls * 0.35, ls * 0.18);
        ctx.fill();
      } else if (logoIcon === 'zap') {
        drawLightning(ctx, lx + ls / 2, ly + ls / 2, ls * 0.35);
        ctx.fill();
      } else if (logoText) {
        ctx.font = `bold ${Math.round(ls * 0.4)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(logoText.slice(0, 3), lx + ls / 2, ly + ls / 2);
      }
    }

    return canvas;
  }

  /**
   * Genera el código NovaCode como string SVG vectorial independiente.
   */
  function renderToSVG(url, options = {}) {
    const {
      cellSize = 16,
      margin = 4,
      fgColor = '#0f172a',
      bgColor = '#ffffff',
      style = 'rounded'
    } = options;

    const nc = new Codec.NovaCodeMatrix();
    const flatMat = nc.encode(url);
    const n = GRID_SIZE;
    const totalSize = (n + 2 * margin) * cellSize;

    let elements = [];
    // Fondo
    elements.push(`<rect width="${totalSize}" height="${totalSize}" fill="${bgColor}"/>`);

    // Data modules
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const isFinder = (
          (r < FINDER_SIZE && c < FINDER_SIZE) ||
          (r < FINDER_SIZE && c >= n - FINDER_SIZE) ||
          (r >= n - FINDER_SIZE && c < FINDER_SIZE) ||
          (r >= n - FINDER_SIZE + 1 && r < n - FINDER_SIZE + 1 + ALIGN_SIZE &&
           c >= n - FINDER_SIZE + 1 && c < n - FINDER_SIZE + 1 + ALIGN_SIZE)
        );

        if (!isFinder && flatMat[r * n + c] === 1) {
          const x = (c + margin) * cellSize;
          const y = (r + margin) * cellSize;
          if (style === 'dots') {
            const rad = (cellSize / 2) * 0.85;
            elements.push(`<circle cx="${x + cellSize / 2}" cy="${y + cellSize / 2}" r="${rad}" fill="${fgColor}"/>`);
          } else if (style === 'rounded') {
            const rad = Math.max(2, cellSize * 0.25);
            elements.push(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${cellSize - 1}" height="${cellSize - 1}" rx="${rad}" fill="${fgColor}"/>`);
          } else {
            elements.push(`<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" fill="${fgColor}"/>`);
          }
        }
      }
    }

    // 3 Bullseyes
    function svgBullseye(topMod, leftMod) {
      const x = (leftMod + margin) * cellSize;
      const y = (topMod + margin) * cellSize;
      const s = FINDER_SIZE * cellSize;
      const ws = s - 2 * cellSize;
      const cs = 3 * cellSize;
      return `
        <rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${cellSize}" fill="${fgColor}"/>
        <rect x="${x + cellSize}" y="${y + cellSize}" width="${ws}" height="${ws}" rx="${Math.max(1, cellSize - 2)}" fill="${bgColor}"/>
        <rect x="${x + 2 * cellSize}" y="${y + 2 * cellSize}" width="${cs}" height="${cs}" rx="${Math.max(1, cellSize - 4)}" fill="${fgColor}"/>
      `;
    }

    elements.push(svgBullseye(0, 0));
    elements.push(svgBullseye(0, n - FINDER_SIZE));
    elements.push(svgBullseye(n - FINDER_SIZE, 0));

    // Alignment marker BR
    const brR = n - FINDER_SIZE + 1;
    const brC = n - FINDER_SIZE + 1;
    const brX = (brC + margin) * cellSize;
    const brY = (brR + margin) * cellSize;
    const brS = ALIGN_SIZE * cellSize;
    elements.push(`
      <rect x="${brX}" y="${brY}" width="${brS}" height="${brS}" fill="${fgColor}"/>
      <rect x="${brX + cellSize}" y="${brY + cellSize}" width="${brS - 2 * cellSize}" height="${brS - 2 * cellSize}" fill="${bgColor}"/>
      <rect x="${brX + 2 * cellSize}" y="${brY + 2 * cellSize}" width="${cellSize}" height="${cellSize}" fill="${fgColor}"/>
    `);

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalSize} ${totalSize}" width="${totalSize}" height="${totalSize}">
      ${elements.join('\n')}
    </svg>`;
  }

  function drawRoundedRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawStar(ctx, cx, cy, spikes, outerRadius, innerRadius) {
    let rot = Math.PI / 2 * 3;
    let x = cx;
    let y = cy;
    let step = Math.PI / spikes;

    ctx.beginPath();
    ctx.moveTo(cx, cy - outerRadius);
    for (let i = 0; i < spikes; i++) {
      x = cx + Math.cos(rot) * outerRadius;
      y = cy + Math.sin(rot) * outerRadius;
      ctx.lineTo(x, y);
      rot += step;

      x = cx + Math.cos(rot) * innerRadius;
      y = cy + Math.sin(rot) * innerRadius;
      ctx.lineTo(x, y);
      rot += step;
    }
    ctx.lineTo(cx, cy - outerRadius);
    ctx.closePath();
  }

  function drawLightning(ctx, cx, cy, size) {
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.2, cy - size * 0.8);
    ctx.lineTo(cx + size * 0.4, cy - size * 0.8);
    ctx.lineTo(cx, cy - size * 0.1);
    ctx.lineTo(cx + size * 0.5, cy - size * 0.1);
    ctx.lineTo(cx - size * 0.4, cy + size * 0.9);
    ctx.lineTo(cx - size * 0.1, cy + size * 0.2);
    ctx.lineTo(cx - size * 0.5, cy + size * 0.2);
    ctx.closePath();
  }

  return {
    renderToCanvas,
    renderToSVG
  };
});
