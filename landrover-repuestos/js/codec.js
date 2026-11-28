/**
 * NovaCode - Core Codec (JavaScript)
 * Tablas GF(2^8), Reed-Solomon (14 símbolos ECC), Compresión de URLs y Matriz 25x25.
 * 100% compatible e interoperable con novacode.py
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NovaCodec = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  // ===========================================================================
  // 1. GALOIS FIELD GF(2^8) Y REED-SOLOMON
  // Polinomio primitivo estándar: x^8 + x^4 + x^3 + x^2 + 1 = 0x11D (285)
  // ===========================================================================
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
      if (x & 0x100) {
        x ^= PRIM_POLY;
      }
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

    // 1. Calcular síndromes
    const synd = new Uint8Array(nsym);
    let hasErrors = false;
    for (let i = 0; i < nsym; i++) {
      synd[i] = gfPolyEval(msg, EXP_TABLE[i]);
      if (synd[i] !== 0) hasErrors = true;
    }

    if (!hasErrors) {
      return { data: msg.slice(0, msg.length - nsym), success: true };
    }

    // 2. Berlekamp-Massey para el polinomio localizador de errores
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

    // 3. Raíces de errLoc (Chien search)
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

    // 4. Forney algorithm
    const coefPos = errPos.map(p => msg.length - 1 - p);
    for (let i = 0; i < coefPos.length; i++) {
      const p = coefPos[i];
      const Xi_inv = EXP_TABLE[(255 - p) % 255];
      let errLocPrime = 1;
      for (let j = 0; j < coefPos.length; j++) {
        if (j !== i) {
          const term = 1 ^ gfMul(Xi_inv, EXP_TABLE[coefPos[j]]);
          errLocPrime = gfMul(errLocPrime, term);
        }
      }
      if (errLocPrime === 0) {
        return { data: msg.slice(0, msg.length - nsym), success: false };
      }
      let sVal = 0;
      for (let s = 0; s < synd.length; s++) {
        sVal ^= gfMul(synd[s], EXP_TABLE[(s * p) % 255]);
      }
      const magnitude = gfDiv(sVal, errLocPrime);
      msg[errPos[i]] ^= magnitude;
    }

    // Verificar síndromes de nuevo
    for (let i = 0; i < nsym; i++) {
      if (gfPolyEval(msg, EXP_TABLE[i]) !== 0) {
        return { data: msg.slice(0, msg.length - nsym), success: false };
      }
    }

    return { data: msg.slice(0, msg.length - nsym), success: true };
  }

  // ===========================================================================
  // 2. ESQUEMA DE COMPRESIÓN DE URLS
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
  for (const [k, v] of Object.entries(URL_PREFIXES)) {
    REV_PREFIXES[v] = parseInt(k, 10);
  }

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
    0x8D: ".online",
    0x8E: ".edu",
    0x8F: ".gob",
  };
  const REV_TLDS = {};
  for (const [k, v] of Object.entries(URL_TLDS)) {
    REV_TLDS[v] = parseInt(k, 10);
  }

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
      if (URL_TLDS[b]) {
        res += URL_TLDS[b];
      } else {
        res += String.fromCharCode(b);
      }
    }
    return res;
  }

  // ===========================================================================
  // 3. MATRIZ Y LAYOUT NOVACODE (25x25)
  // ===========================================================================
  const GRID_SIZE = 25;
  const FINDER_SIZE = 7;
  const ALIGN_SIZE = 5;
  const ECC_SYMBOLS = 14;
  const DATA_CAPACITY_BYTES = 30;
  const TOTAL_CODEWORDS = DATA_CAPACITY_BYTES + ECC_SYMBOLS; // 44 bytes

  class NovaCodeMatrix {
    constructor(size = GRID_SIZE) {
      this.size = size;
      this.matrix = new Uint8Array(size * size);
      this.reserved = new Uint8Array(size * size);
    }

    get(r, c) { return this.matrix[r * this.size + c]; }
    set(r, c, v) { this.matrix[r * this.size + c] = v; }
    isReserved(r, c) { return this.reserved[r * this.size + c] === 1; }
    reserve(r, c) { this.reserved[r * this.size + c] = 1; }

    placeBullseye(top, left, size = 7) {
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          this.reserve(top + r, left + c);
          const dist = Math.max(Math.abs(r - Math.floor(size / 2)), Math.abs(c - Math.floor(size / 2)));
          if (dist === Math.floor(size / 2) || dist === 0) {
            this.set(top + r, left + c, 1);
          } else if (dist === Math.floor(size / 2) - 1) {
            this.set(top + r, left + c, 0);
          } else {
            this.set(top + r, left + c, 1);
          }
        }
      }
    }

    placeAlignMarker(top, left, size = 5) {
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          this.reserve(top + r, left + c);
          if (r === 0 || r === size - 1 || c === 0 || c === size - 1 || (r === 2 && c === 2)) {
            this.set(top + r, left + c, 1);
          } else {
            this.set(top + r, left + c, 0);
          }
        }
      }
    }

    buildLayout() {
      this.matrix.fill(0);
      this.reserved.fill(0);

      // 3 Bullseyes 7x7
      this.placeBullseye(0, 0, FINDER_SIZE);
      this.placeBullseye(0, this.size - FINDER_SIZE, FINDER_SIZE);
      this.placeBullseye(this.size - FINDER_SIZE, 0, FINDER_SIZE);

      // Marcador de alineación 5x5 en BR (fila 19, col 19)
      const br_r = this.size - FINDER_SIZE + 1;
      const br_c = this.size - FINDER_SIZE + 1;
      this.placeAlignMarker(br_r, br_c, ALIGN_SIZE);

      // Pistas de sincronización
      for (let i = FINDER_SIZE; i < this.size - FINDER_SIZE; i++) {
        const val = (i % 2 === 0) ? 1 : 0;
        this.set(FINDER_SIZE, i, val);
        this.reserve(FINDER_SIZE, i);
        this.set(i, FINDER_SIZE, val);
        this.reserve(i, FINDER_SIZE);
      }

      for (let i = FINDER_SIZE; i < br_c; i++) {
        const val = (i % 2 === 0) ? 1 : 0;
        this.set(br_r - 1, i, val);
        this.reserve(br_r - 1, i);
        this.set(i, br_c - 1, val);
        this.reserve(i, br_c - 1);
      }

      // Zona de formato
      for (let i = 0; i < 8; i++) {
        this.reserve(8, i);
        this.reserve(i, 8);
        this.reserve(this.size - 1 - i, 8);
        this.reserve(8, this.size - 1 - i);
      }
    }

    getDataCoords() {
      const coords = [];
      let c = this.size - 1;
      let up = true;
      while (c >= 0) {
        if (c === FINDER_SIZE) c -= 1;
        const rows = up ? Array.from({ length: this.size }, (_, i) => this.size - 1 - i) : Array.from({ length: this.size }, (_, i) => i);
        for (const r of rows) {
          for (const colOffset of [0, -1]) {
            const currC = c + colOffset;
            if (currC >= 0 && currC < this.size) {
              if (!this.isReserved(r, currC)) {
                coords.push([r, currC]);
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
      this.buildLayout();
      const compressed = compressUrl(url);
      if (compressed.length > DATA_CAPACITY_BYTES - 1) {
        throw new Error(`URL demasiado larga para NovaCode (${compressed.length} bytes, máx ${DATA_CAPACITY_BYTES - 1})`);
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

      const codewords = rsEncode(payload, ECC_SYMBOLS);

      const bits = [];
      for (let i = 0; i < codewords.length; i++) {
        const b = codewords[i];
        for (let shift = 7; shift >= 0; shift--) {
          bits.push((b >> shift) & 1);
        }
      }

      const coords = this.getDataCoords();
      for (let idx = 0; idx < coords.length; idx++) {
        const [r, c] = coords[idx];
        const bit = idx < bits.length ? bits[idx] : 0;
        const mask = ((r + c) % 2 === 0) ? 1 : 0;
        this.set(r, c, bit ^ mask);
      }

      const formatVal = 0b010011;
      for (let i = 0; i < 6; i++) {
        const b = (formatVal >> i) & 1;
        this.set(8, i, b);
        this.set(i, 8, b);
      }

      return new Uint8Array(this.matrix);
    }

    decodeFromMatrix(flatMatrix) {
      this.buildLayout();
      const coords = this.getDataCoords();

      const bits = [];
      for (let idx = 0; idx < TOTAL_CODEWORDS * 8; idx++) {
        const [r, c] = coords[idx];
        const mask = ((r + c) % 2 === 0) ? 1 : 0;
        const val = flatMatrix[r * this.size + c] ^ mask;
        bits.push(val & 1);
      }

      const codewords = new Uint8Array(TOTAL_CODEWORDS);
      for (let i = 0; i < TOTAL_CODEWORDS; i++) {
        let b = 0;
        for (let j = 0; j < 8; j++) {
          b = (b << 1) | bits[i * 8 + j];
        }
        codewords[i] = b;
      }

      const { data, success } = rsDecode(codewords, ECC_SYMBOLS);
      if (!success) {
        throw new Error("Error Reed-Solomon: daño excesivo o matriz no válida");
      }

      const dataLen = data[0];
      if (dataLen > DATA_CAPACITY_BYTES - 1) {
        throw new Error("Longitud corrupta");
      }

      return decompressUrl(data.slice(1, 1 + dataLen));
    }
  }

  return {
    GRID_SIZE,
    FINDER_SIZE,
    ALIGN_SIZE,
    ECC_SYMBOLS,
    DATA_CAPACITY_BYTES,
    TOTAL_CODEWORDS,
    compressUrl,
    decompressUrl,
    rsEncode,
    rsDecode,
    NovaCodeMatrix
  };
});
