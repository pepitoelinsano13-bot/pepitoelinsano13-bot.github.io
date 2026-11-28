/**
 * TrapecioRectanguloCode (RightTrapezoidCode) - Core JavaScript Codec & Visual Generator
 * 
 * Código óptico propietario en forma de Trapecio Rectángulo.
 * Formado exclusivamente por cuadrados negros y blancos de alto contraste.
 * Dos ángulos rectos (90°) en el lateral izquierdo, base superior corta, base inferior larga y diagonal derecha.
 * Sin efectos metálicos, biseles ni cromados: estrictamente geométrico, limpio y legible.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RightTrapezoidCode = factory();
    root.TrapeCode = root.RightTrapezoidCode;
  }
})(typeof self !== 'undefined' ? self : this, function () {

  // ===========================================================================
  // 1. PARÁMETROS GEOMÉTRICOS Y REED-SOLOMON GF(2^8)
  // ===========================================================================
  const ROWS = 23;
  const W_TOP = 15;
  const W_BOT = 26;
  const ECC_SYMBOLS = 10;
  const DATA_CAPACITY_BYTES = 24;
  const TOTAL_CODEWORDS = DATA_CAPACITY_BYTES + ECC_SYMBOLS; // 34 bytes = 272 bits

  const PRIM_POLY = 0x11D; // 285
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

  // ===========================================================================
  // 2. COMPRESIÓN Y DESCOMPRESIÓN DE URLS
  // ===========================================================================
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

    const sortedPrefixes = Object.keys(REV_PREFIXES).sort((a, b) => b.length - a.length);
    for (const pfx of sortedPrefixes) {
      if (url.startsWith(pfx)) {
        prefixByte = REV_PREFIXES[pfx];
        remainder = url.slice(pfx.length);
        break;
      }
    }

    const out = [prefixByte];
    const slashIdx = remainder.indexOf('/');
    let domain = slashIdx !== -1 ? remainder.slice(0, slashIdx) : remainder;
    let path = slashIdx !== -1 ? remainder.slice(slashIdx) : "";

    let tldFound = false;
    const sortedTlds = Object.keys(REV_TLDS).sort((a, b) => b.length - a.length);
    for (const tld of sortedTlds) {
      if (domain.endsWith(tld)) {
        const domPrefix = domain.slice(0, -tld.length);
        for (let i = 0; i < domPrefix.length; i++) out.push(domain.charCodeAt(i));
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
      if (URL_TLDS[b]) {
        res += URL_TLDS[b];
      } else {
        res += String.fromCharCode(b);
      }
    }
    return res;
  }

  // ===========================================================================
  // 3. MODELO DE MATRIZ DEL TRAPECIO RECTÁNGULO
  // ===========================================================================
  class RightTrapezoidMatrix {
    constructor(rows = ROWS, wTop = W_TOP, wBot = W_BOT) {
      this.rows = rows;
      this.wTop = wTop;
      this.wBot = wBot;

      this.rowWidths = [];
      for (let r = 0; r < rows; r++) {
        const w_r = wTop + Math.floor((r + 1) / 2);
        this.rowWidths.push(w_r);
      }

      this.totalModules = this.rowWidths.reduce((a, b) => a + b, 0);
      this.matrix = {};
      this.reserved = {};
      this._buildLayout();
    }

    _key(r, c) {
      return `${r},${c}`;
    }

    _buildLayout() {
      this.matrix = {};
      this.reserved = {};

      for (let r = 0; r < this.rows; r++) {
        const w_r = this.rowWidths[r];
        for (let c = 0; c < w_r; c++) {
          this.matrix[this._key(r, c)] = 0;
          this.reserved[this._key(r, c)] = false;
        }
      }

      // 1. Borde sólido vertical en x = 0 (Pared izquierda de 90°)
      for (let r = 0; r < this.rows; r++) {
        this.matrix[this._key(r, 0)] = 1;
        this.reserved[this._key(r, 0)] = true;
      }

      // 2. Borde sólido horizontal en la base inferior (Base inferior de 90°)
      const botW = this.rowWidths[this.rows - 1];
      for (let c = 0; c < botW; c++) {
        this.matrix[this._key(this.rows - 1, c)] = 1;
        this.reserved[this._key(this.rows - 1, c)] = true;
      }

      // 3. Diana Finder Cuadrada 5x5 en Top-Left (Esquina de 90°)
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          this.reserved[this._key(r, c)] = true;
          const dist = Math.max(Math.abs(r - 2), Math.abs(c - 2));
          this.matrix[this._key(r, c)] = (dist === 2 || dist === 0) ? 1 : 0;
        }
      }

      // 4. Diana Finder Cuadrada 5x5 en Bottom-Left (Esquina de 90°)
      for (let dr = 0; dr < 5; dr++) {
        const r = this.rows - 5 + dr;
        for (let c = 0; c < 5; c++) {
          this.reserved[this._key(r, c)] = true;
          const dist = Math.max(Math.abs(dr - 2), Math.abs(c - 2));
          this.matrix[this._key(r, c)] = (dist === 2 || dist === 0) ? 1 : 0;
        }
      }

      // 5. Marcador angular en Top-Right (módulos finales de las primeras 4 filas)
      for (let r = 0; r < 4; r++) {
        const w_r = this.rowWidths[r];
        for (let c = w_r - 4; c < w_r; c++) {
          this.reserved[this._key(r, c)] = true;
          this.matrix[this._key(r, c)] = ((r + c) % 2 === 0) ? 1 : 0;
        }
      }

      // 6. Marcador angular en Bottom-Right (módulos finales de las últimas 4 filas)
      for (let r = this.rows - 4; r < this.rows; r++) {
        const w_r = this.rowWidths[r];
        for (let c = w_r - 4; c < w_r; c++) {
          this.reserved[this._key(r, c)] = true;
          this.matrix[this._key(r, c)] = ((r + c) % 2 === 0) ? 1 : 0;
        }
      }

      // 7. Pistas de sincronización alternadas (timing tracks)
      // Horizontal en fila 5
      for (let c = 5; c < this.rowWidths[5] - 4; c++) {
        this.matrix[this._key(5, c)] = (c % 2 === 0) ? 1 : 0;
        this.reserved[this._key(5, c)] = true;
      }

      // Vertical en columna 5
      for (let r = 5; r < this.rows - 5; r++) {
        this.matrix[this._key(r, 5)] = (r % 2 === 0) ? 1 : 0;
        this.reserved[this._key(r, 5)] = true;
      }
    }

    _getDataCoords() {
      const coords = [];
      let c = this.wBot - 1;
      let up = true;

      while (c >= 0) {
        const rowsRange = [];
        if (up) {
          for (let r = this.rows - 1; r >= 0; r--) rowsRange.push(r);
        } else {
          for (let r = 0; r < this.rows; r++) rowsRange.push(r);
        }

        for (const r of rowsRange) {
          for (const colOff of [0, -1]) {
            const currC = c + colOff;
            if (currC >= 0 && currC < this.rowWidths[r]) {
              const k = this._key(r, currC);
              if (!this.reserved[k]) {
                coords.push({ r, c: currC });
              }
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
      for (let i = 0; i < coords.length; i++) {
        const { r, c } = coords[i];
        if (i < dataBits.length) {
          const mask = ((r + c) % 2 === 0) ? 1 : 0;
          this.matrix[this._key(r, c)] = dataBits[i] ^ mask;
        } else {
          this.matrix[this._key(r, c)] = 0;
        }
      }

      return Object.assign({}, this.matrix);
    }

    decodeFromMatrix(matrixDict) {
      this._buildLayout();
      const coords = this._getDataCoords();
      const totalBits = TOTAL_CODEWORDS * 8;

      const bits = [];
      for (let i = 0; i < totalBits; i++) {
        if (i >= coords.length) break;
        const { r, c } = coords[i];
        const val = (matrixDict[this._key(r, c)] !== undefined) ? matrixDict[this._key(r, c)] : (matrixDict[`${r},${c}`] || 0);
        const mask = ((r + c) % 2 === 0) ? 1 : 0;
        bits.push(val ^ mask);
      }

      const codewords = new Uint8Array(TOTAL_CODEWORDS);
      for (let i = 0; i < TOTAL_CODEWORDS; i++) {
        let byteVal = 0;
        for (let j = 0; j < 8; j++) {
          byteVal = (byteVal << 1) | (bits[i * 8 + j] || 0);
        }
        codewords[i] = byteVal;
      }

      try {
        const decoded = rsDecode(codewords, ECC_SYMBOLS);
        if (!decoded.success) return "";
        const dataBytes = decoded.data;
        const length = dataBytes[0];
        if (length <= 0 || length > DATA_CAPACITY_BYTES - 1) return "";
        const compressed = dataBytes.slice(1, 1 + length);
        return decompressUrl(compressed);
      } catch (e) {
        return "";
      }
    }
  }

  // ===========================================================================
  // 4. GENERADOR VISUAL EN CANVAS: CUADRADOS BLANCOS Y NEGROS
  // ===========================================================================
  function renderToCanvas(url, canvas, options = {}) {
    const cellSize = options.cellSize || 14;
    const margin = options.margin !== undefined ? options.margin : 3;

    const rtc = new RightTrapezoidMatrix();
    const matrix = rtc.encode(url);

    const wMax = rtc.wBot;
    const hRows = rtc.rows;

    const canvasW = (wMax + 2 * margin) * cellSize;
    const canvasH = (hRows + 2 * margin) * cellSize;

    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');

    // Limpiar canvas
    ctx.clearRect(0, 0, canvasW, canvasH);

    const xLeft = margin * cellSize;
    const yTop = margin * cellSize;
    const yBot = (margin + hRows) * cellSize;
    const xTopRight = (margin + rtc.wTop) * cellSize;
    const xBotRight = (margin + rtc.wBot) * cellSize;

    // 1. Rellenar de blanco únicamente la silueta del trapecio rectángulo
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(xLeft, yTop);
    ctx.lineTo(xTopRight, yTop);
    ctx.lineTo(xBotRight, yBot);
    ctx.lineTo(xLeft, yBot);
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.clip(); // Cortar al polígono del trapecio

    // 2. Módulos: cuadrados negros (#000000) o blancos (#ffffff)
    for (let r = 0; r < rtc.rows; r++) {
      const w_r = rtc.rowWidths[r];
      for (let c = 0; c < w_r; c++) {
        const x = (margin + c) * cellSize;
        const y = (margin + r) * cellSize;
        const val = matrix[`${r},${c}`] || 0;

        ctx.fillStyle = (val === 1) ? "#000000" : "#ffffff";
        ctx.fillRect(x, y, cellSize, cellSize);
      }
    }
    ctx.restore();

    // 3. Marco exterior nítido del trapecio rectángulo (línea negra definida)
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = Math.max(3, Math.floor(cellSize / 4));
    ctx.lineJoin = "miter";
    ctx.beginPath();
    ctx.moveTo(xLeft, yTop);
    ctx.lineTo(xTopRight, yTop);
    ctx.lineTo(xBotRight, yBot);
    ctx.lineTo(xLeft, yBot);
    ctx.closePath();
    ctx.stroke();

    return canvas;
  }

  return {
    ROWS,
    W_TOP,
    W_BOT,
    ECC_SYMBOLS,
    DATA_CAPACITY_BYTES,
    TOTAL_CODEWORDS,
    compressUrl,
    decompressUrl,
    RightTrapezoidMatrix,
    renderToCanvas,
    TrapeMatrix: RightTrapezoidMatrix
  };
});
