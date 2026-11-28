/**
 * TrapecioRectanguloDetector - Detector y Decodificador en Tiempo Real (JavaScript / Canvas)
 * Reconocimiento de contornos trapezoidales rectángulos y homografía proyectiva a 60 FPS.
 * Detecta exclusivamente trapecios rectángulos (dos ángulos de 90° en el lateral izquierdo).
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../core/trapecio_rectangulo.js'));
  } else {
    root.RightTrapezoidDetector = factory(root.RightTrapezoidCode || root.TrapeCode);
    root.TrapeDetector = root.RightTrapezoidDetector;
  }
})(typeof self !== 'undefined' ? self : this, function (TrapeCode) {

  const ROWS = TrapeCode.ROWS || 23;
  const W_TOP = TrapeCode.W_TOP || 15;
  const W_BOT = TrapeCode.W_BOT || 26;

  class RightTrapezoidDetector {
    constructor() {
      this.codec = new TrapeCode.RightTrapezoidMatrix(ROWS, W_TOP, W_BOT);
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
      // 1. Ordenar angularmente alrededor del centroide
      let cx = 0, cy = 0;
      for (let i = 0; i < 4; i++) { cx += pts[i].x; cy += pts[i].y; }
      cx /= 4; cy /= 4;

      const sorted = [...pts].sort((a, b) => {
        return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx);
      });

      // 2. Calcular los 4 ángulos interiores mediante coseno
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

      // Ordenar por cercanía a 90° (cos más cercano a 0)
      cosAngles.sort((a, b) => a.cosAbs - b.cosAbs);
      const idx1 = cosAngles[0].idx;
      const idx2 = cosAngles[1].idx;

      // Si no son adyacentes cíclicamente, fallback por diferencias de bases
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

      // Los dos vértices de 90° son p_r1 y p_r2
      const p_r1 = sorted[idx1];
      const p_r2 = sorted[idx2];
      const otherIndices = [0, 1, 2, 3].filter(i => i !== idx1 && i !== idx2);
      const p_o1 = sorted[otherIndices[0]];
      const p_o2 = sorted[otherIndices[1]];

      // Conectar cada vértice de 90° a su respectivo extremo opuesto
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

      // Validar sentido horario
      const vTopX = TR.x - TL.x, vTopY = TR.y - TL.y;
      const vRightX = BR.x - TR.x, vRightY = BR.y - TR.y;
      const cross = vTopX * vRightY - vTopY * vRightX;
      if (cross < 0) {
        [TL, TR] = [TR, TL];
        [BL, BR] = [BR, BL];
      }

      return [TL, TR, BR, BL];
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

      // 2. Integral image para binarización adaptativa de alto rendimiento
      const blockSize = Math.max(15, Math.floor(width / 32)) | 1;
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

            const isBright = (gray[rowOffset + x] * count >= sum * (100 + cConstant) / 100);
            binary[rowOffset + x] = invert ? (isBright ? 0 : 1) : (isBright ? 1 : 0);
          }
        }

        const res = this._detectFromBinary(binary, gray, width, height);
        if (res) return res;
      }

      return null;
    }

    _detectFromBinary(binary, gray, width, height) {
      const visited = new Uint8Array(width * height);
      const minArea = (width * height) * 0.03;
      const maxArea = (width * height) * 0.95;

      for (let y = 10; y < height - 10; y += 4) {
        for (let x = 10; x < width - 10; x += 4) {
          const idx = y * width + x;
          if (binary[idx] === 1 && visited[idx] === 0) {
            let minX = x, maxX = x, minY = y, maxY = y;
            let count = 0;
            const queue = [x, y];
            visited[idx] = 1;
            const borderPoints = [];

            while (queue.length > 0 && count < 8000) {
              const qy = queue.pop();
              const qx = queue.pop();
              count++;

              if (qx < minX) minX = qx;
              if (qx > maxX) maxX = qx;
              if (qy < minY) minY = qy;
              if (qy > maxY) maxY = qy;

              const neighbors = [
                [qx + 1, qy], [qx - 1, qy], [qx, qy + 1], [qx, qy - 1]
              ];

              let isBorder = false;
              for (const [nx, ny] of neighbors) {
                if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                  const nIdx = ny * width + nx;
                  if (binary[nIdx] === 0) {
                    isBorder = true;
                  } else if (visited[nIdx] === 0) {
                    visited[nIdx] = 1;
                    queue.push(nx, ny);
                  }
                }
              }
              if (isBorder && borderPoints.length < 500) {
                borderPoints.push({ x: qx, y: qy });
              }
            }

            const boxW = maxX - minX;
            const boxH = maxY - minY;
            const area = boxW * boxH;

            if (area >= minArea && area <= maxArea && borderPoints.length >= 20) {
              const quad = this._findQuadrilateral(borderPoints, minX, maxX, minY, maxY);
              if (quad) {
                const ordered = this._orderRightTrapezoid(quad);
                const topLen = Math.hypot(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y);
                const botLen = Math.hypot(ordered[2].x - ordered[3].x, ordered[2].y - ordered[3].y);

                if (botLen > 0 && (topLen / botLen) >= 0.38 && (topLen / botLen) <= 0.88) {
                  const url = this._sampleAndDecode(binary, gray, width, height, ordered);
                  if (url) {
                    return { url, quad: ordered };
                  }
                }
              }
            }
          }
        }
      }
      return null;
    }

    _findQuadrilateral(points, minX, maxX, minY, maxY) {
      let tl = points[0], tr = points[0], br = points[0], bl = points[0];
      let minTL = Infinity, minTR = Infinity, minBR = Infinity, minBL = Infinity;

      for (const p of points) {
        const dTL = Math.hypot(p.x - minX, p.y - minY);
        if (dTL < minTL) { minTL = dTL; tl = p; }

        const dTR = Math.hypot(p.x - maxX, p.y - minY);
        if (dTR < minTR) { minTR = dTR; tr = p; }

        const dBR = Math.hypot(p.x - maxX, p.y - maxY);
        if (dBR < minBR) { minBR = dBR; br = p; }

        const dBL = Math.hypot(p.x - minX, p.y - maxY);
        if (dBL < minBL) { minBL = dBL; bl = p; }
      }

      return [tl, tr, br, bl];
    }

    _sampleAndDecode(binary, gray, width, height, ordered) {
      // Espacio canónico: trapecio rectángulo con módulos cuadrados
      const CELL_CAN = 16;
      const W_TOP_CAN = W_TOP * CELL_CAN;
      const W_BOT_CAN = W_BOT * CELL_CAN;
      const H_CAN = ROWS * CELL_CAN;

      const destCorners = [
        { x: 0, y: 0 },                       // TL (90°)
        { x: W_TOP_CAN, y: 0 },               // TR
        { x: W_BOT_CAN, y: H_CAN },           // BR
        { x: 0, y: H_CAN }                    // BL (90°)
      ];

      // Mapear de canónico -> imagen
      const M = RightTrapezoidDetector.getPerspectiveTransform(destCorners, ordered);
      const sampleMat = {};

      for (let r = 0; r < ROWS; r++) {
        const w_r = this.codec.rowWidths[r];
        for (let c = 0; c < w_r; c++) {
          const canX = (c + 0.5) * CELL_CAN;
          const canY = (r + 0.5) * CELL_CAN;

          const p = RightTrapezoidDetector.projectPoint(M, canX, canY);
          const px = Math.round(p.x);
          const py = Math.round(p.y);

          if (px >= 0 && px < width && py >= 0 && py < height) {
            // Muestrear 3x3 patch en binario
            let sumBin = 0;
            let countPatch = 0;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const sx = px + dx;
                const sy = py + dy;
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
        return this.codec.decodeFromMatrix(sampleMat);
      } catch (e) {
        return "";
      }
    }
  }

  return RightTrapezoidDetector;
});
