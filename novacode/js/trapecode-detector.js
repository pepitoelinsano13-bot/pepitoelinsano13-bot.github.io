/**
 * TrapecioRectanguloDetector & UnifiedVisionDetector (JavaScript / Canvas)
 * Detector de Visión por Computadora unificado a 60 FPS para cámaras de celulares:
 * - Detección 1: Trapecio Rectángulo (2 ángulos de 90° en lateral izquierdo) por contornos y Douglas-Peucker.
 * - Detección 2: Cuadrado Propietario (NovaCode B&W) por ratio de finders fiduciales (1:1:3:1:1).
 * Invariante a rotación, escala e iluminación en tiempo real.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const TR = require('../core/trapecio_rectangulo.js');
    let Nova = null;
    try { Nova = require('../core/codec.js'); } catch (e) {}
    module.exports = factory(TR, Nova);
  } else {
    root.RightTrapezoidDetector = factory(root.RightTrapezoidCode || root.TrapeCode, root.NovaCodec);
    root.TrapeDetector = root.RightTrapezoidDetector;
  }
})(typeof self !== 'undefined' ? self : this, function (TRCode, NovaCode) {

  const ROWS = TRCode.ROWS || 23;
  const W_TOP = TRCode.W_TOP || 15;
  const W_BOT = TRCode.W_BOT || 26;

  class RightTrapezoidDetector {
    constructor() {
      this.rtc = new TRCode.RightTrapezoidMatrix(ROWS, W_TOP, W_BOT);
      this.novaCodec = NovaCode ? new NovaCode.NovaCodeMatrix() : null;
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

    _orderRightTrapezoid(pts) {
      let cx = 0, cy = 0;
      for (let i = 0; i < 4; i++) { cx += pts[i].x; cy += pts[i].y; }
      cx /= 4; cy /= 4;

      const sorted = [...pts].sort((a, b) => {
        return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx);
      });

      const cosAngles = [];
      for (let i = 0; i < 4; i++) {
        const p = sorted[i];
        const prevP = sorted[(i - 1 + 4) % 4];
        const nextP = sorted[(i + 1) % 4];
        const v1x = prevP.x - p.x, v1y = prevP.y - p.y;
        const v2x = nextP.x - p.x, v2y = nextP.y - p.y;
        const norm = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
        const cosA = norm > 0 ? (v1x * v2x + v1y * v2y) / norm : 0;
        cosAngles.push({ idx: i, cosAbs: Math.abs(cosA) });
      }

      cosAngles.sort((a, b) => a.cosAbs - b.cosAbs);
      const idx1 = cosAngles[0].idx;
      const idx2 = cosAngles[1].idx;

      const diffIdx = Math.abs(idx1 - idx2);
      if (diffIdx !== 1 && diffIdx !== 3) {
        const L = [];
        for (let i = 0; i < 4; i++) {
          const p1 = sorted[i], p2 = sorted[(i + 1) % 4];
          L.push(Math.hypot(p2.x - p1.x, p2.y - p1.y));
        }
        let TL, TR, BR, BL;
        if (Math.abs(L[0] - L[2]) > Math.abs(L[1] - L[3])) {
          if (L[0] < L[2]) { TL = sorted[0]; TR = sorted[1]; BR = sorted[2]; BL = sorted[3]; }
          else { TL = sorted[2]; TR = sorted[3]; BR = sorted[0]; BL = sorted[1]; }
        } else {
          if (L[1] < L[3]) { TL = sorted[1]; TR = sorted[2]; BR = sorted[3]; BL = sorted[0]; }
          else { TL = sorted[3]; TR = sorted[0]; BR = sorted[1]; BL = sorted[2]; }
        }
        return [TL, TR, BR, BL];
      }

      const p_r1 = sorted[idx1];
      const p_r2 = sorted[idx2];
      const otherIndices = [0, 1, 2, 3].filter(i => i !== idx1 && i !== idx2);
      const p_o1 = sorted[otherIndices[0]];
      const p_o2 = sorted[otherIndices[1]];

      const d1_1 = Math.hypot(p_r1.x - p_o1.x, p_r1.y - p_o1.y);
      const d1_2 = Math.hypot(p_r1.x - p_o2.x, p_r1.y - p_o2.y);

      let base1End, base2End;
      if (d1_1 < d1_2) {
        base1End = p_o1;
        base2End = p_o2;
      } else {
        base1End = p_o2;
        base2End = p_o1;
      }

      const lenBase1 = Math.hypot(p_r1.x - base1End.x, p_r1.y - base1End.y);
      const lenBase2 = Math.hypot(p_r2.x - base2End.x, p_r2.y - base2End.y);

      let TL, TR, BL, BR;
      if (lenBase1 < lenBase2) {
        TL = p_r1; TR = base1End;
        BL = p_r2; BR = base2End;
      } else {
        TL = p_r2; TR = base2End;
        BL = p_r1; BR = base1End;
      }

      const vTopX = TR.x - TL.x, vTopY = TR.y - TL.y;
      const vRightX = BR.x - TR.x, vRightY = BR.y - TR.y;
      const cross = vTopX * vRightY - vTopY * vRightX;
      if (cross < 0) {
        [TL, TR] = [TR, TL];
        [BL, BR] = [BR, BL];
      }

      return [TL, TR, BR, BL];
    }

    _pointLineDist(p, a, b) {
      const l2 = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y);
      if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2));
      return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
    }

    _dpCurve(pts, eps) {
      if (pts.length <= 2) return pts;
      let maxD = 0, maxIdx = 0;
      for (let i = 1; i < pts.length - 1; i++) {
        const d = this._pointLineDist(pts[i], pts[0], pts[pts.length - 1]);
        if (d > maxD) { maxD = d; maxIdx = i; }
      }
      if (maxD > eps) {
        const r1 = this._dpCurve(pts.slice(0, maxIdx + 1), eps);
        const r2 = this._dpCurve(pts.slice(maxIdx), eps);
        return r1.slice(0, r1.length - 1).concat(r2);
      }
      return [pts[0], pts[pts.length - 1]];
    }

    _approxClosedPolygon(pts, epsRatio = 0.035) {
      if (pts.length < 4) return pts;
      let peri = 0;
      for (let i = 0; i < pts.length; i++) {
        peri += Math.hypot(pts[(i + 1) % pts.length].x - pts[i].x, pts[(i + 1) % pts.length].y - pts[i].y);
      }
      const eps = epsRatio * peri;

      let maxDist = 0, idxA = 0, idxB = 0;
      const step = Math.max(1, Math.floor(pts.length / 50));
      for (let i = 0; i < pts.length; i += step) {
        for (let j = i + 1; j < pts.length; j += step) {
          const d = (pts[i].x - pts[j].x) ** 2 + (pts[i].y - pts[j].y) ** 2;
          if (d > maxDist) { maxDist = d; idxA = i; idxB = j; }
        }
      }

      const curve1 = idxA < idxB ? pts.slice(idxA, idxB + 1) : pts.slice(idxA).concat(pts.slice(0, idxB + 1));
      const curve2 = idxB < idxA ? pts.slice(idxB, idxA + 1) : pts.slice(idxB).concat(pts.slice(0, idxA + 1));

      const p1 = this._dpCurve(curve1, eps);
      const p2 = this._dpCurve(curve2, eps);
      const poly = p1.slice(0, p1.length - 1).concat(p2.slice(0, p2.length - 1));
      return poly;
    }

    _findContours(bin, w, h, minLen = 50) {
      const visited = new Uint8Array(w * h);
      const contours = [];
      const dx = [1, 1, 0, -1, -1, -1, 0, 1];
      const dy = [0, 1, 1, 1, 0, -1, -1, -1];

      for (let y = 2; y < h - 2; y += 2) {
        for (let x = 2; x < w - 2; x += 2) {
          const idx = y * w + x;
          if (bin[idx] === 1 && bin[idx - 1] === 0 && visited[idx] === 0) {
            const contour = [{ x, y }];
            visited[idx] = 1;
            let cx = x, cy = y, dir = 7, steps = 0;
            while (steps < 4000) {
              steps++;
              let nextDir = -1;
              for (let i = 0; i < 8; i++) {
                const checkDir = (dir + i) % 8;
                const nx = cx + dx[checkDir], ny = cy + dy[checkDir];
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && bin[ny * w + nx] === 1) {
                  nextDir = checkDir; cx = nx; cy = ny; break;
                }
              }
              if (nextDir === -1 || (cx === x && cy === y)) break;
              contour.push({ x: cx, y: cy });
              visited[cy * w + cx] = 1;
              dir = (nextDir + 5) % 8;
            }
            if (contour.length >= minLen) contours.push(contour);
          }
        }
      }
      return contours;
    }

    // --- RECONOCIMIENTO DE FINDERS CUADRADOS (1:1:3:1:1) ---
    _findFinderPatterns(binary, width, height) {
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
            if ((currentState & 1) === 1) currentState++;
            stateCount[currentState]++;
          } else {
            if ((currentState & 1) === 0) {
              if (currentState === 4) {
                if (this._checkRatio(stateCount)) {
                  const centerCol = x - stateCount[4] - stateCount[3] - stateCount[2] / 2.0;
                  const centerRow = this._crossCheckVertical(binary, centerCol, y, width, height, stateCount[2]);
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
          if (Math.hypot(pt.x - u.x, pt.y - u.y) < 22) {
            u.x = (u.x * u.count + pt.x) / (u.count + 1);
            u.y = (u.y * u.count + pt.y) / (u.count + 1);
            u.count++;
            found = true;
            break;
          }
        }
        if (!found) unique.push({ x: pt.x, y: pt.y, count: 1 });
      }

      return unique.filter(u => u.count >= 2);
    }

    _checkRatio(state) {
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

    _crossCheckVertical(binary, startX, startY, width, height, centerCount) {
      const col = Math.round(startX);
      if (col < 0 || col >= width) return null;
      const stateCount = new Int32Array(5);
      let y = startY;

      while (y >= 0 && binary[y * width + col] === 1) { stateCount[2]++; y--; }
      if (y < 0) return null;
      while (y >= 0 && binary[y * width + col] === 0) { stateCount[1]++; y--; }
      if (y < 0) return null;
      while (y >= 0 && binary[y * width + col] === 1) { stateCount[0]++; y--; }
      if (y < 0) return null;

      y = startY + 1;
      while (y < height && binary[y * width + col] === 1) { stateCount[2]++; y++; }
      if (y >= height) return null;
      while (y < height && binary[y * width + col] === 0) { stateCount[3]++; y++; }
      if (y >= height) return null;
      while (y < height && binary[y * width + col] === 1) { stateCount[4]++; y++; }
      if (y >= height) return null;

      if (!this._checkRatio(stateCount)) return null;
      return y - stateCount[4] - stateCount[3] - stateCount[2] / 2.0;
    }

    _tryDecodeSquareTrio(p0, p1, p2, binary, width, height) {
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

      const GRID = (this.novaCodec && this.novaCodec.size) || 25;
      const gridCenters = [
        { x: 3.5, y: 3.5 },
        { x: GRID - 3.5, y: 3.5 },
        { x: GRID - 3.5, y: GRID - 3.5 },
        { x: 3.5, y: GRID - 3.5 }
      ];
      const imgCenters = [tl, tr, br, bl];
      const M = RightTrapezoidDetector.getPerspectiveTransform(gridCenters, imgCenters);

      for (let rot = 0; rot < 4; rot++) {
        const sampleMat = new Uint8Array(GRID * GRID);
        for (let r = 0; r < GRID; r++) {
          for (let c = 0; c < GRID; c++) {
            let effR = r, effC = c;
            if (rot === 1) { effR = c; effC = GRID - 1 - r; }
            else if (rot === 2) { effR = GRID - 1 - r; effC = GRID - 1 - c; }
            else if (rot === 3) { effR = GRID - 1 - c; effC = r; }

            const center = RightTrapezoidDetector.projectPoint(M, effC + 0.5, effR + 0.5);
            const ix = Math.round(center.x);
            const iy = Math.round(center.y);

            let blackVotes = 0, sampleCount = 0;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const sx = ix + dx, sy = iy + dy;
                if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
                  blackVotes += binary[sy * width + sx];
                  sampleCount++;
                }
              }
            }
            sampleMat[r * GRID + c] = (blackVotes > sampleCount / 2) ? 1 : 0;
          }
        }

        try {
          const url = this.novaCodec.decodeFromMatrix(sampleMat);
          if (url) {
            return {
              url,
              quad: [tl, tr, br, bl]
            };
          }
        } catch (e) {}
      }
      return null;
    }

    // --- DETECTOR PRINCIPAL A 60 FPS ---
    detect(imageData) {
      const width = imageData.width;
      const height = imageData.height;
      const data = imageData.data;

      // 1. Escala de grises
      const gray = new Uint8Array(width * height);
      for (let i = 0, j = 0; i < data.length; i += 4, j++) {
        gray[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      }

      // 2. Integral image con bloque adaptativo generoso (no ahueca módulos grandes)
      const blockSize = Math.max(35, Math.floor(width / 8)) | 1;
      const halfBlock = Math.floor(blockSize / 2);
      const cConstant = 6;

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

        // --- RUTA 1: Trapecio Rectángulo por contornos ---
        const contours = this._findContours(binary, width, height, 80);
        contours.sort((a, b) => b.length - a.length);

        for (const cnt of contours) {
          for (const epsRatio of [0.035, 0.045, 0.025]) {
            const poly = this._approxClosedPolygon(cnt, epsRatio);
            if (poly.length === 4 && this._isConvex(poly)) {
              const ordered = this._orderRightTrapezoid(poly);
              const urlTR = this._sampleAndDecode(binary, gray, width, height, ordered);
              if (urlTR) {
                return { url: urlTR, quad: ordered };
              }
            }
          }
        }

        // --- RUTA 2: Cuadrado Propietario por finders 1:1:3:1:1 ---
        if (this.novaCodec) {
          const centers = this._findFinderPatterns(binary, width, height);
          if (centers.length >= 3) {
            for (let i = 0; i < centers.length; i++) {
              for (let j = i + 1; j < centers.length; j++) {
                for (let k = j + 1; k < centers.length; k++) {
                  const resSq = this._tryDecodeSquareTrio(centers[i], centers[j], centers[k], binary, width, height);
                  if (resSq) return resSq;
                }
              }
            }
          }
        }
      }

      return null;
    }

    _isConvex(pts) {
      if (pts.length < 3) return false;
      let prevSign = 0;
      for (let i = 0; i < pts.length; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % pts.length];
        const p3 = pts[(i + 2) % pts.length];
        const cross = (p2.x - p1.x) * (p3.y - p2.y) - (p2.y - p1.y) * (p3.x - p2.x);
        if (Math.abs(cross) > 1e-4) {
          const sign = cross > 0 ? 1 : -1;
          if (prevSign === 0) prevSign = sign;
          else if (prevSign !== sign) return false;
        }
      }
      return true;
    }

    _sampleAndDecode(binary, gray, width, height, ordered) {
      const CELL_CAN = 16;
      const W_TOP_CAN = W_TOP * CELL_CAN;
      const W_BOT_CAN = W_BOT * CELL_CAN;
      const H_CAN = ROWS * CELL_CAN;

      const destCorners = [
        { x: 0, y: 0 },
        { x: W_TOP_CAN, y: 0 },
        { x: W_BOT_CAN, y: H_CAN },
        { x: 0, y: H_CAN }
      ];

      const M = RightTrapezoidDetector.getPerspectiveTransform(destCorners, ordered);
      const sampleMat = {};

      for (let r = 0; r < ROWS; r++) {
        const w_r = this.rtc.rowWidths[r];
        for (let c = 0; c < w_r; c++) {
          const canX = (c + 0.5) * CELL_CAN;
          const canY = (r + 0.5) * CELL_CAN;

          const p = RightTrapezoidDetector.projectPoint(M, canX, canY);
          const px = Math.round(p.x);
          const py = Math.round(p.y);

          if (px >= 0 && px < width && py >= 0 && py < height) {
            let sumBin = 0, countPatch = 0;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const sx = px + dx, sy = py + dy;
                if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
                  sumBin += binary[sy * width + sx];
                  countPatch++;
                }
              }
            }
            sampleMat[`${r},${c}`] = (sumBin > countPatch / 2) ? 1 : 0;
          } else {
            sampleMat[`${r},${c}`] = 0;
          }
        }
      }

      try {
        return this.rtc.decodeFromMatrix(sampleMat);
      } catch (e) {
        return "";
      }
    }
  }

  return RightTrapezoidDetector;
});
