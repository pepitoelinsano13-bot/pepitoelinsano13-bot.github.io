/**
 * NovaCode - Detector en Tiempo Real (JavaScript / Canvas)
 * Pipeline de Visión por Computadora optimizado para cámaras de celulares:
 * - Binarización adaptativa local rápida con soporte dual de polaridad (modo claro / modo oscuro)
 * - Reconocimiento de fiduciales 1:1:3:1:1
 * - Homografía cuadrilateral de perspectiva
 * - Decodificación y verificación de URL
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../core/codec.js'));
  } else {
    root.NovaDetector = factory(root.NovaCodec);
  }
})(typeof self !== 'undefined' ? self : this, function (Codec) {

  const GRID_SIZE = Codec.GRID_SIZE;

  class NovaCodeDetector {
    constructor() {
      this.codec = new Codec.NovaCodeMatrix(GRID_SIZE);
    }

    static getPerspectiveTransform(src, dst) {
      const A = [];
      const b = [];
      for (let i = 0; i < 4; i++) {
        const sx = src[i].x, sy = src[i].y;
        const dx = dst[i].x, dy = dst[i].y;
        A.push([sx, sy, 1, 0, 0, 0, -sx * dx, -sy * dx]);
        b.push(dx);
        A.push([0, 0, 0, sx, sy, 1, -sx * dy, -sy * dy]);
        b.push(dy);
      }

      const n = 8;
      for (let i = 0; i < n; i++) {
        let maxRow = i;
        for (let k = i + 1; k < n; k++) {
          if (Math.abs(A[k][i]) > Math.abs(A[maxRow][i])) maxRow = k;
        }
        [A[i], A[maxRow]] = [A[maxRow], A[i]];
        [b[i], b[maxRow]] = [b[maxRow], b[i]];

        const pivot = A[i][i];
        if (Math.abs(pivot) < 1e-10) continue;
        for (let j = i; j < n; j++) A[i][j] /= pivot;
        b[i] /= pivot;

        for (let k = 0; k < n; k++) {
          if (k !== i) {
            const factor = A[k][i];
            for (let j = i; j < n; j++) A[k][j] -= factor * A[i][j];
            b[k] -= factor * b[i];
          }
        }
      }

      return [
        b[0], b[1], b[2],
        b[3], b[4], b[5],
        b[6], b[7], 1.0
      ];
    }

    static projectPoint(M, x, y) {
      const w = M[6] * x + M[7] * y + M[8];
      return {
        x: (M[0] * x + M[1] * y + M[2]) / w,
        y: (M[3] * x + M[4] * y + M[5]) / w
      };
    }

    detect(imageData) {
      const width = imageData.width;
      const height = imageData.height;
      const data = imageData.data;

      // 1. Escala de grises
      const gray = new Uint8Array(width * height);
      for (let i = 0, j = 0; i < data.length; i += 4, j++) {
        gray[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      }

      // 2. Umbralización adaptativa local rápida (Integral Image)
      const blockSize = Math.max(15, Math.floor(width / 32)) | 1;
      const halfBlock = Math.floor(blockSize / 2);
      const cConstant = 7;

      const integral = new Uint32Array((width + 1) * (height + 1));
      for (let y = 0; y < height; y++) {
        let sum = 0;
        const rowOffset = y * width;
        const intRowOffset = (y + 1) * (width + 1);
        const prevIntRowOffset = y * (width + 1);
        for (let x = 0; x < width; x++) {
          sum += gray[rowOffset + x];
          integral[intRowOffset + (x + 1)] = integral[prevIntRowOffset + (x + 1)] + sum;
        }
      }

      // Probar ambas polaridades: normal (oscuro sobre fondo claro) e invertida (pantallas oscuras)
      for (const invert of [false, true]) {
        const binary = new Uint8Array(width * height);
        for (let y = 0; y < height; y++) {
          const y0 = Math.max(0, y - halfBlock);
          const y1 = Math.min(height, y + halfBlock + 1);
          const rowOffset = y * width;
          for (let x = 0; x < width; x++) {
            const x0 = Math.max(0, x - halfBlock);
            const x1 = Math.min(width, x + halfBlock + 1);
            const count = (x1 - x0) * (y1 - y0);
            const sum = integral[y1 * (width + 1) + x1]
                      - integral[y0 * (width + 1) + x1]
                      - integral[y1 * (width + 1) + x0]
                      + integral[y0 * (width + 1) + x0];

            const isDark = (gray[rowOffset + x] * count <= sum * (100 - cConstant) / 100);
            binary[rowOffset + x] = invert ? (isDark ? 0 : 1) : (isDark ? 1 : 0);
          }
        }

        const centers = this.findFinderPatterns(binary, width, height);
        if (centers.length >= 3) {
          for (let i = 0; i < centers.length; i++) {
            for (let j = i + 1; j < centers.length; j++) {
              for (let k = j + 1; k < centers.length; k++) {
                const result = this.tryDecodeTrio(centers[i], centers[j], centers[k], binary, width, height);
                if (result) return result;
              }
            }
          }
        }
      }

      return null;
    }

    findFinderPatterns(binary, width, height) {
      const candidates = [];
      const stepY = 3;
      const stateCount = new Int32Array(5);

      for (let y = 0; y < height; y += stepY) {
        stateCount.fill(0);
        let currentState = 0;
        const rowOffset = y * width;

        for (let x = 0; x < width; x++) {
          const isBlack = binary[rowOffset + x] === 1;
          if (isBlack) {
            if ((currentState & 1) === 1) {
              currentState++;
            }
            stateCount[currentState]++;
          } else {
            if ((currentState & 1) === 0) {
              if (currentState === 4) {
                if (this.checkRatio(stateCount)) {
                  const centerCol = this.centerFromEnd(stateCount, x);
                  const centerRow = this.crossCheckVertical(binary, centerCol, y, width, height, stateCount[2]);
                  if (centerRow !== null) {
                    candidates.push({ x: centerCol, y: centerRow });
                  }
                }
                stateCount[0] = stateCount[2];
                stateCount[1] = stateCount[3];
                stateCount[2] = stateCount[4];
                stateCount[3] = 1;
                stateCount[4] = 0;
                currentState = 3;
                continue;
              } else {
                currentState++;
              }
            }
            stateCount[currentState]++;
          }
        }
      }

      const unique = [];
      for (const pt of candidates) {
        let found = false;
        for (const u of unique) {
          if (Math.hypot(pt.x - u.x, pt.y - u.y) < 18) {
            u.x = (u.x * u.count + pt.x) / (u.count + 1);
            u.y = (u.y * u.count + pt.y) / (u.count + 1);
            u.count++;
            found = true;
            break;
          }
        }
        if (!found) {
          unique.push({ x: pt.x, y: pt.y, count: 1 });
        }
      }

      return unique.filter(u => u.count >= 2);
    }

    checkRatio(state) {
      const total = state[0] + state[1] + state[2] + state[3] + state[4];
      if (total < 7) return false;
      const unit = total / 7.0;
      const maxVariance = unit * 0.75;
      return Math.abs(unit - state[0]) < maxVariance &&
             Math.abs(unit - state[1]) < maxVariance &&
             Math.abs(3.0 * unit - state[2]) < 3.0 * maxVariance &&
             Math.abs(unit - state[3]) < maxVariance &&
             Math.abs(unit - state[4]) < maxVariance;
    }

    centerFromEnd(state, endX) {
      return endX - state[4] - state[3] - state[2] / 2.0;
    }

    crossCheckVertical(binary, startX, startY, width, height, centerCount) {
      const col = Math.round(startX);
      if (col < 0 || col >= width) return null;

      const stateCount = new Int32Array(5);
      let y = startY;

      while (y >= 0 && binary[y * width + col] === 1) {
        stateCount[2]++;
        y--;
      }
      if (y < 0) return null;

      while (y >= 0 && binary[y * width + col] === 0) {
        stateCount[1]++;
        y--;
      }
      if (y < 0) return null;

      while (y >= 0 && binary[y * width + col] === 1) {
        stateCount[0]++;
        y--;
      }
      if (y < 0) return null;

      y = startY + 1;
      while (y < height && binary[y * width + col] === 1) {
        stateCount[2]++;
        y++;
      }
      if (y >= height) return null;

      while (y < height && binary[y * width + col] === 0) {
        stateCount[3]++;
        y++;
      }
      if (y >= height) return null;

      while (y < height && binary[y * width + col] === 1) {
        stateCount[4]++;
        y++;
      }
      if (y >= height) return null;

      if (!this.checkRatio(stateCount)) return null;

      return y - stateCount[4] - stateCount[3] - stateCount[2] / 2.0;
    }

    tryDecodeTrio(p0, p1, p2, binary, width, height) {
      const pts = [p0, p1, p2];
      const d01 = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const d12 = Math.hypot(pts[1].x - pts[2].x, pts[1].y - pts[2].y);
      const d20 = Math.hypot(pts[2].x - pts[0].x, pts[2].y - pts[0].y);

      const dists = [d01, d12, d20];
      let maxIdx = 0;
      if (d12 > dists[maxIdx]) maxIdx = 1;
      if (d20 > dists[maxIdx]) maxIdx = 2;

      const tlIdx = (maxIdx + 2) % 3;
      const tl = pts[tlIdx];
      const others = [pts[(tlIdx + 1) % 3], pts[(tlIdx + 2) % 3]];

      const vA = { x: others[0].x - tl.x, y: others[0].y - tl.y };
      const vB = { x: others[1].x - tl.x, y: others[1].y - tl.y };
      const cross = vA.x * vB.y - vA.y * vB.x;

      const tr = cross > 0 ? others[0] : others[1];
      const bl = cross > 0 ? others[1] : others[0];
      const br = { x: tr.x + bl.x - tl.x, y: tr.y + bl.y - tl.y };

      const gridCenters = [
        { x: 3.5, y: 3.5 },    // TL
        { x: 21.5, y: 3.5 },   // TR
        { x: 21.5, y: 21.5 },  // BR
        { x: 3.5, y: 21.5 }    // BL
      ];
      const imgCenters = [tl, tr, br, bl];

      const M = NovaCodeDetector.getPerspectiveTransform(gridCenters, imgCenters);

      for (let rot = 0; rot < 4; rot++) {
        const sampleMat = new Uint8Array(GRID_SIZE * GRID_SIZE);

        for (let r = 0; r < GRID_SIZE; r++) {
          for (let c = 0; c < GRID_SIZE; c++) {
            let effR = r, effC = c;
            if (rot === 1) { effR = c; effC = GRID_SIZE - 1 - r; }
            else if (rot === 2) { effR = GRID_SIZE - 1 - r; effC = GRID_SIZE - 1 - c; }
            else if (rot === 3) { effR = GRID_SIZE - 1 - c; effC = r; }

            const center = NovaCodeDetector.projectPoint(M, effC + 0.5, effR + 0.5);
            const ix = Math.round(center.x);
            const iy = Math.round(center.y);

            let blackVotes = 0;
            let sampleCount = 0;

            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const sx = ix + dx;
                const sy = iy + dy;
                if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
                  blackVotes += binary[sy * width + sx];
                  sampleCount++;
                }
              }
            }

            sampleMat[r * GRID_SIZE + c] = (blackVotes > sampleCount / 2) ? 1 : 0;
          }
        }

        try {
          const url = this.codec.decodeFromMatrix(sampleMat);
          if (url && (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("wa.me/"))) {
            const quad = [
              NovaCodeDetector.projectPoint(M, 0, 0),
              NovaCodeDetector.projectPoint(M, GRID_SIZE, 0),
              NovaCodeDetector.projectPoint(M, GRID_SIZE, GRID_SIZE),
              NovaCodeDetector.projectPoint(M, 0, GRID_SIZE)
            ];
            return { url, quad };
          }
        } catch (e) {}
      }

      return null;
    }
  }

  return NovaCodeDetector;
});
