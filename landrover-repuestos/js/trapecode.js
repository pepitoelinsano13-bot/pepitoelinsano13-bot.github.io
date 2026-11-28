/**
 * TrapeCode (NovaTrapezoid) - Core JavaScript Codec & Visual Generator
 * Código óptico propietario en forma de Trapecio Isósceles con emblema central Land Rover.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TrapeCode = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  // ===========================================================================
  // 1. REED-SOLOMON GF(2^8) & URL COMPRESSION
  // ===========================================================================
  const GRID_SIZE = 25;
  const FINDER_SIZE = 5;
  const ECC_SYMBOLS = 14;
  const DATA_CAPACITY_BYTES = 36;
  const TOTAL_CODEWORDS = DATA_CAPACITY_BYTES + ECC_SYMBOLS; // 50 bytes

  const PRIM_POLY = 0x11D;
  const EXP_TABLE = new Uint8Array(512);
  const LOG_TABLE = new Uint8Array(256);

  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP_TABLE[i] = x;
      EXP_TABLE[i + 255] = x;
      LOG_TABLE[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= PRIM_POLY;
    }
    LOG_TABLE[0] = 0;
  })();

  function gfMul(x, y) {
    if (x === 0 || y === 0) return 0;
    return EXP_TABLE[LOG_TABLE[x] + LOG_TABLE[y]];
  }

  function gfDiv(x, y) {
    if (y === 0) throw new Error("Division by zero in GF(256)");
    if (x === 0) return 0;
    return EXP_TABLE[(LOG_TABLE[x] - LOG_TABLE[y] + 255) % 255];
  }

  function gfPolyMul(p, q) {
    const r = new Uint8Array(p.length + q.length - 1);
    for (let j = 0; j < q.length; j++) {
      for (let i = 0; i < p.length; i++) {
        r[i + j] ^= gfMul(p[i], q[j]);
      }
    }
    return r;
  }

  function rsGeneratorPoly(nsym) {
    let g = new Uint8Array([1]);
    for (let i = 0; i < nsym; i++) {
      g = gfPolyMul(g, new Uint8Array([1, EXP_TABLE[i]]));
    }
    return g;
  }

  function rsEncode(msgBytes, nsym) {
    const gen = rsGeneratorPoly(nsym);
    const msgOut = new Uint8Array(msgBytes.length + nsym);
    msgOut.set(msgBytes);

    for (let i = 0; i < msgBytes.length; i++) {
      const coef = msgOut[i];
      if (coef !== 0) {
        for (let j = 1; j < gen.length; j++) {
          msgOut[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    msgOut.set(msgBytes);
    return msgOut;
  }

  function gfPolyEval(p, x) {
    let y = p[0];
    for (let i = 1; i < p.length; i++) {
      y = gfMul(y, x) ^ p[i];
    }
    return y;
  }

  function rsDecode(msgIn, nsym) {
    const msg = new Uint8Array(msgIn);
    const synd = new Uint8Array(nsym);
    let hasErrors = false;
    for (let i = 0; i < nsym; i++) {
      synd[i] = gfPolyEval(msg, EXP_TABLE[i]);
      if (synd[i] !== 0) hasErrors = true;
    }
    if (!hasErrors) {
      return { data: msg.slice(0, msg.length - nsym), success: true };
    }

    // Berlekamp-Massey
    let errLoc = [1];
    let oldLoc = [1];
    for (let i = 0; i < nsym; i++) {
      let delta = synd[i];
      for (let j = 1; j < errLoc.length; j++) {
        delta ^= gfMul(errLoc[errLoc.length - 1 - j], synd[i - j]);
      }
      oldLoc.push(0);
      if (delta !== 0) {
        if (oldLoc.length > errLoc.length) {
          const newLoc = oldLoc.map(x => gfMul(x, delta));
          const invDelta = gfDiv(1, delta);
          oldLoc = errLoc.map(x => gfMul(x, invDelta));
          errLoc = newLoc;
        }
        const scale = delta;
        const scaledOld = oldLoc.map(x => gfMul(x, scale));
        while (errLoc.length < scaledOld.length) errLoc.unshift(0);
        for (let k = 0; k < scaledOld.length; k++) {
          errLoc[errLoc.length - 1 - k] ^= scaledOld[scaledOld.length - 1 - k];
        }
      }
    }

    // Chien search
    const errPos = [];
    const numErrors = errLoc.length - 1;
    for (let i = 0; i < msg.length; i++) {
      if (gfPolyEval(errLoc, EXP_TABLE[(255 - i) % 255]) === 0) {
        errPos.push(msg.length - 1 - i);
      }
    }
    if (errPos.length !== numErrors) {
      return { data: msg.slice(0, msg.length - nsym), success: false };
    }

    // Forney algorithm
    const syndRev = new Uint8Array(synd).reverse();
    const fullEval = gfPolyMul(syndRev, errLoc);
    const errEval = fullEval.slice(Math.max(0, fullEval.length - (errLoc.length - 1)));

    const coefPos = errPos.map(p => msg.length - 1 - p);
    const X = coefPos.map(p => EXP_TABLE[p]);

    for (let i = 0; i < X.length; i++) {
      const Xi = X[i];
      const Xi_inv = gfDiv(1, Xi);

      let errLocPrime = 1;
      for (let j = 0; j < X.length; j++) {
        if (j !== i) {
          errLocPrime = gfMul(errLocPrime, 1 ^ gfMul(Xi_inv, X[j]));
        }
      }
      if (errLocPrime === 0) return { data: msg.slice(0, msg.length - nsym), success: false };

      const y = gfPolyEval(errEval, Xi_inv);
      const magnitude = gfDiv(y, errLocPrime);
      msg[errPos[i]] ^= magnitude;
    }

    for (let i = 0; i < nsym; i++) {
      if (gfPolyEval(msg, EXP_TABLE[i]) !== 0) {
        return { data: msg.slice(0, msg.length - nsym), success: false };
      }
    }
    return { data: msg.slice(0, msg.length - nsym), success: true };
  }

  // Prefijos y TLDs
  const URL_PREFIXES = {
    0x01: "https://",
    0x02: "https://www.",
    0x03: "http://",
    0x04: "http://www.",
    0x05: "https://t.me/",
    0x06: "https://wa.me/",
    0x07: "https://maps.google.com/?q=",
    0x08: "https://instagram.com/",
    0x09: "https://twitter.com/",
    0x0A: "https://youtube.com/watch?v=",
    0x0B: "https://pepitoelinsano13-bot.github.io/landrover-repuestos/index.html?part=",
    0x0C: "https://pepitoelinsano13-bot.github.io/landrover-repuestos/",
    0x0D: "https://pepitoelinsano13-bot.github.io/novacode/",
    0x0E: "https://pepitoelinsano13-bot.github.io/",
    0x0F: "part=",
  };
  const REV_PREFIXES = {};
  for (const [k, v] of Object.entries(URL_PREFIXES)) REV_PREFIXES[v] = parseInt(k, 10);

  const URL_TLDS = {
    0x81: ".com",
    0x82: ".org",
    0x83: ".net",
    0x84: ".io",
    0x85: ".app",
    0x86: ".es",
    0x87: ".ar",
    0x88: ".cl",
    0x89: ".mx",
    0x8A: ".co",
    0x8B: ".dev",
    0x8C: ".ai",
  };
  const REV_TLDS = {};
  for (const [k, v] of Object.entries(URL_TLDS)) REV_TLDS[v] = parseInt(k, 10);

  function compressUrl(url) {
    url = url.trim();
    let prefixByte = 0x00;
    let remainder = url;

    const sortedPfx = Object.keys(REV_PREFIXES).sort((a, b) => b.length - a.length);
    for (const pfx of sortedPfx) {
      if (url.startsWith(pfx)) {
        prefixByte = REV_PREFIXES[pfx];
        remainder = url.slice(pfx.length);
        break;
      }
    }

    const out = [prefixByte];
    const slashIdx = remainder.indexOf("/");
    const domain = slashIdx !== -1 ? remainder.slice(0, slashIdx) : remainder;
    const path = slashIdx !== -1 ? remainder.slice(slashIdx) : "";

    let tldFound = false;
    const sortedTld = Object.keys(REV_TLDS).sort((a, b) => b.length - a.length);
    for (const tld of sortedTld) {
      if (domain.endsWith(tld)) {
        const domPrefix = domain.slice(0, -tld.length);
        for (let i = 0; i < domPrefix.length; i++) out.push(domPrefix.charCodeAt(i));
        out.push(REV_TLDS[tld]);
        tldFound = true;
        break;
      }
    }
    if (!tldFound) {
      for (let i = 0; i < domain.length; i++) out.push(domain.charCodeAt(i));
    }
    if (path) {
      for (let i = 0; i < path.length; i++) out.push(path.charCodeAt(i));
    }
    return new Uint8Array(out);
  }

  function decompressUrl(rawBytes) {
    if (!rawBytes || rawBytes.length === 0) return "";
    const prefixCode = rawBytes[0];
    const prefix = URL_PREFIXES[prefixCode] || "";
    let res = prefix;

    for (let i = 1; i < rawBytes.length; i++) {
      const b = rawBytes[i];
      if (URL_TLDS[b]) res += URL_TLDS[b];
      else res += String.fromCharCode(b);
    }
    return res;
  }

  // ===========================================================================
  // 2. MATRIZ Y DISTRIBUCIÓN TRAPEZOIDAL
  // ===========================================================================
  class TrapeMatrix {
    constructor(size = GRID_SIZE) {
      this.size = size;
      this.matrix = new Uint8Array(size * size);
      this.reserved = new Uint8Array(size * size);
    }

    _isCenterBadge(r, c) {
      const norm_r = (r - 12.0) / 3.4;
      const norm_c = (c - 12.0) / 4.6;
      return (norm_r * norm_r + norm_c * norm_c) <= 1.0;
    }

    _isFinderCorner(r, c) {
      const n = this.size;
      const s = FINDER_SIZE;
      return (
        (r < s && c < s) ||
        (r < s && c >= n - s) ||
        (r >= n - s && c < s) ||
        (r >= n - s && c >= n - s)
      );
    }

    _placeRadarAnchor(top, left) {
      const s = FINDER_SIZE;
      const n = this.size;
      for (let r = 0; r < s; r++) {
        for (let c = 0; c < s; c++) {
          const idx = (top + r) * n + (left + c);
          this.reserved[idx] = 1;
          if (r === 0 || r === s - 1 || c === 0 || c === s - 1 || (r === 2 && c === 2)) {
            this.matrix[idx] = 1;
          } else {
            this.matrix[idx] = 0;
          }
        }
      }
    }

    _buildLayout() {
      this.matrix.fill(0);
      this.reserved.fill(0);
      const n = this.size;
      const s = FINDER_SIZE;

      this._placeRadarAnchor(0, 0);
      this._placeRadarAnchor(0, n - s);
      this._placeRadarAnchor(n - s, 0);
      this._placeRadarAnchor(n - s, n - s);

      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (this._isCenterBadge(r, c)) {
            this.reserved[r * n + c] = 1;
          }
        }
      }

      // Timing tracks
      for (let i = s; i < n - s; i++) {
        const val = (i % 2 === 0) ? 1 : 0;
        const topRow = s * n + i;
        const botRow = (n - s - 1) * n + i;
        if (!this.reserved[topRow]) { this.matrix[topRow] = val; this.reserved[topRow] = 1; }
        if (!this.reserved[botRow]) { this.matrix[botRow] = val; this.reserved[botRow] = 1; }
      }
    }

    _getDataCoords() {
      const coords = [];
      const n = this.size;
      let c = n - 1;
      let up = true;
      while (c >= 0) {
        const rows = up ? Array.from({length: n}, (_, i) => n - 1 - i) : Array.from({length: n}, (_, i) => i);
        for (const r of rows) {
          for (const colOffset of [0, -1]) {
            const currC = c + colOffset;
            if (currC >= 0 && currC < n) {
              const idx = r * n + currC;
              if (!this.reserved[idx]) coords.push([r, currC]);
            }
          }
        }
        up = !up;
        c -= 2;
      }
      return coords;
    }

    encode(url) {
      this._buildLayout();
      const compressed = compressUrl(url);
      if (compressed.length > DATA_CAPACITY_BYTES - 1) {
        throw new Error(`URL demasiado larga (${compressed.length} bytes, máx ${DATA_CAPACITY_BYTES - 1})`);
      }

      const payload = new Uint8Array(DATA_CAPACITY_BYTES);
      payload[0] = compressed.length;
      payload.set(compressed, 1);

      const padBytes = [0xEC, 0x11];
      let padIdx = 0;
      for (let i = 1 + compressed.length; i < DATA_CAPACITY_BYTES; i++) {
        payload[i] = padBytes[padIdx % 2];
        padIdx++;
      }

      const fullCodewords = rsEncode(payload, ECC_SYMBOLS);
      const dataBits = [];
      for (let i = 0; i < fullCodewords.length; i++) {
        const b = fullCodewords[i];
        for (let shift = 7; shift >= 0; shift--) {
          dataBits.push((b >> shift) & 1);
        }
      }

      const coords = this._getDataCoords();
      const n = this.size;
      for (let idx = 0; idx < coords.length; idx++) {
        const [r, c] = coords[idx];
        if (idx < dataBits.length) {
          const mask = ((r + c) % 2 === 0) ? 1 : 0;
          this.matrix[r * n + c] = dataBits[idx] ^ mask;
        } else {
          this.matrix[r * n + c] = 0;
        }
      }
      return new Uint8Array(this.matrix);
    }

    decodeFromMatrix(rawMat) {
      this._buildLayout();
      const coords = this._getDataCoords();
      const totalBits = TOTAL_CODEWORDS * 8;
      const n = this.size;

      const bits = [];
      for (let idx = 0; idx < totalBits; idx++) {
        const [r, c] = coords[idx];
        const val = rawMat[r * n + c];
        const mask = ((r + c) % 2 === 0) ? 1 : 0;
        bits.push(val ^ mask);
      }

      const codewords = new Uint8Array(TOTAL_CODEWORDS);
      for (let i = 0; i < TOTAL_CODEWORDS; i++) {
        let b = 0;
        for (let j = 0; j < 8; j++) {
          b = (b << 1) | bits[i * 8 + j];
        }
        codewords[i] = b;
      }

      const res = rsDecode(codewords, ECC_SYMBOLS);
      if (!res.success) return "";
      const length = res.data[0];
      if (length <= 0 || length > DATA_CAPACITY_BYTES - 1) return "";
      const comp = res.data.slice(1, 1 + length);
      return decompressUrl(comp);
    }
  }

  // ===========================================================================
  // 3. GENERADOR VISUAL EN CANVAS Y SVG
  // ===========================================================================
  function renderToCanvas(url, canvas, options = {}) {
    const {
      scale = 2,
      isPrint = false,
      title = "LAND ROVER",
      subtitle = "GENUINE PARTS"
    } = options;

    const tc = new TrapeMatrix();
    const flatMat = tc.encode(url);
    const n = GRID_SIZE;

    const W_CAN = 360;
    const H_CAN = 320;
    const TL = [90.0, 32.0];
    const TR = [270.0, 32.0];
    const BR = [330.0, 288.0];
    const BL = [30.0, 288.0];

    canvas.width = W_CAN * scale;
    canvas.height = H_CAN * scale;
    const ctx = canvas.getContext('2d');

    const sTL = [TL[0] * scale, TL[1] * scale];
    const sTR = [TR[0] * scale, TR[1] * scale];
    const sBR = [BR[0] * scale, BR[1] * scale];
    const sBL = [BL[0] * scale, BL[1] * scale];

    // Fondo
    ctx.fillStyle = isPrint ? '#ffffff' : '#0b110e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    function offsetTrap(d) {
      return [
        [sTL[0] - d, sTL[1] - d],
        [sTR[0] + d, sTR[1] - d],
        [sBR[0] + d * 1.2, sBR[1] + d],
        [sBL[0] - d * 1.2, sBL[1] + d]
      ];
    }

    function drawPoly(pts, fill, stroke, strokeW) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeW; ctx.stroke(); }
    }

    if (!isPrint) {
      // Placa de metal exterior biselada
      drawPoly(offsetTrap(18 * scale), '#15221b', '#52b788', 2.5 * scale);
      drawPoly(offsetTrap(6 * scale), '#0a0f0d', 'rgba(0, 242, 254, 0.8)', 1.5 * scale);

      // Tornillos esquineros con hendidura
      const boltR = 5 * scale;
      const bolts = [
        [sTL[0] - 11 * scale, sTL[1] - 9 * scale],
        [sTR[0] + 11 * scale, sTR[1] - 9 * scale],
        [sBR[0] + 13 * scale, sBR[1] + 9 * scale],
        [sBL[0] - 13 * scale, sBL[1] + 9 * scale]
      ];
      for (const [bx, by] of bolts) {
        ctx.beginPath();
        ctx.arc(bx, by, boltR, 0, Math.PI * 2);
        ctx.fillStyle = '#1e2d26';
        ctx.fill();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1 * scale;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(bx - boltR / 2, by);
        ctx.lineTo(bx + boltR / 2, by);
        ctx.stroke();
      }
    } else {
      drawPoly(offsetTrap(14 * scale), '#ffffff', '#000000', 3 * scale);
      drawPoly(offsetTrap(5 * scale), '#ffffff', '#000000', 1.5 * scale);
    }

    function gridToXY(r, c) {
      const u = c / (n - 1);
      const v = r / (n - 1);
      const x = (1 - u) * (1 - v) * sTL[0] + u * (1 - v) * sTR[0] + u * v * sBR[0] + (1 - u) * v * sBL[0];
      const y = (1 - u) * (1 - v) * sTL[1] + u * (1 - v) * sTR[1] + u * v * sBR[1] + (1 - u) * v * sBL[1];
      return [x, y];
    }

    // Dibujar perlas de datos
    const dotColor = isPrint ? '#000000' : '#52b788';
    const dotStroke = isPrint ? '#000000' : '#00f2fe';

    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (tc._isFinderCorner(r, c) || tc._isCenterBadge(r, c)) continue;
        const val = flatMat[r * n + c];
        const [x, y] = gridToXY(r, c);

        const v = r / (n - 1);
        const x0 = (1 - v) * sTL[0] + v * sBL[0];
        const x1 = (1 - v) * sTR[0] + v * sBR[0];
        const cellW = (x1 - x0) / (n - 1);
        const rad = cellW * 0.40;

        if (val === 1) {
          ctx.beginPath();
          ctx.arc(x, y, rad, 0, Math.PI * 2);
          ctx.fillStyle = dotColor;
          ctx.fill();
          ctx.strokeStyle = dotStroke;
          ctx.lineWidth = Math.max(1, 0.5 * scale);
          ctx.stroke();
        } else if (!isPrint) {
          ctx.beginPath();
          ctx.arc(x, y, Math.max(1, 0.8 * scale), 0, Math.PI * 2);
          ctx.fillStyle = '#111a15';
          ctx.fill();
        }
      }
    }

    // Dianas de las 4 esquinas
    function drawCornerAnchor(centerR, centerC) {
      const [ax, ay] = gridToXY(centerR, centerC);
      const ar = 14 * scale;
      const ir = 8.5 * scale;
      const cr = 4 * scale;

      ctx.beginPath();
      ctx.arc(ax, ay, ar, 0, Math.PI * 2);
      ctx.fillStyle = isPrint ? '#000000' : '#52b788';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(ax, ay, ir, 0, Math.PI * 2);
      ctx.fillStyle = isPrint ? '#ffffff' : '#0a0f0d';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(ax, ay, cr, 0, Math.PI * 2);
      ctx.fillStyle = isPrint ? '#000000' : '#00f2fe';
      ctx.fill();
    }

    drawCornerAnchor(2, 2);
    drawCornerAnchor(2, n - 3);
    drawCornerAnchor(n - 3, 2);
    drawCornerAnchor(n - 3, n - 3);

    // Emblema Central Land Rover
    const cx = (W_CAN / 2) * scale;
    const cy = (H_CAN / 2 + 5) * scale;
    const rx = 52 * scale;
    const ry = 28 * scale;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#0f3d2e';
    ctx.fill();
    ctx.strokeStyle = '#e9c46a';
    ctx.lineWidth = 2.5 * scale;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(cx, cy, rx - 3 * scale, ry - 3 * scale, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1 * scale;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(10 * scale)}px sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, cx, cy - 4 * scale);

    ctx.font = `bold ${Math.round(6 * scale)}px sans-serif`;
    ctx.fillStyle = '#e9c46a';
    ctx.fillText(subtitle, cx, cy + 9 * scale);
    ctx.restore();
  }

  function generateDataURL(url, options = {}) {
    const canvas = document.createElement('canvas');
    renderToCanvas(url, canvas, options);
    return canvas.toDataURL('image/png');
  }

  return {
    GRID_SIZE,
    TrapeMatrix,
    compressUrl,
    decompressUrl,
    renderToCanvas,
    generateDataURL
  };
});
