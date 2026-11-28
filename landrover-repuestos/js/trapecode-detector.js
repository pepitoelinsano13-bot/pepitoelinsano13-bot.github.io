/**
 * TrapeCode Detector - Detector y Decodificador en Tiempo Real (JavaScript / Canvas)
 * Reconocimiento de contornos trapezoidales y homografía proyectiva a 60 FPS para celulares.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../core/trapecode.js'));
  } else {
    root.TrapeDetector = factory(root.TrapeCode);
  }
})(typeof self !== 'undefined' ? self : this, function (TrapeCode) {

  const GRID_SIZE = TrapeCode.GRID_SIZE;

  class TrapeDetector {
    constructor() {
      this.codec = new TrapeCode.TrapeMatrix(GRID_SIZE);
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

    _orderTrapezoid(pts) {
      // Ordenar angularmente alrededor del centro
      let cx = 0, cy = 0;
      for (let i = 0; i < 4; i++) { cx += pts[i].x; cy += pts[i].y; }
      cx /= 4; cy /= 4;

      const sorted = [...pts].sort((a, b) => {
        return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx);
      });

      // Longitudes cíclicas L0=(0-1), L1=(1-2), L2=(2-3), L3=(3-0)
      const L = [];
      for (let i = 0; i < 4; i++) {
        const p1 = sorted[i];
        const p2 = sorted[(i + 1) % 4];
        L.push(Math.hypot(p2.x - p1.x, p2.y - p1.y));
      }

      const diff02 = Math.abs(L[0] - L[2]);
      const diff13 = Math.abs(L[1] - L[3]);

      let TL, TR, BR, BL;
      if (diff02 > diff13) {
        if (L[0] < L[2]) {
          TL = sorted[0]; TR = sorted[1]; BR = sorted[2]; BL = sorted[3];
        } else {
          TL = sorted[2]; TR = sorted[3]; BR = sorted[0]; BL = sorted[1];
        }
      } else {
        if (L[1] < L[3]) {
          TL = sorted[1]; TR = sorted[2]; BR = sorted[3]; BL = sorted[0];
        } else {
          TL = sorted[3]; TR = sorted[0]; BR = sorted[1]; BL = sorted[2];
        }
      }

      // Validar sentido horario con producto vectorial v_top x v_right
      const vTop = { x: TR.x - TL.x, y: TR.y - TL.y };
      const vRight = { x: BR.x - TR.x, y: BR.y - TR.y };
      const cross = vTop.x * vRight.y - vTop.y * vRight.x;
      if (cross < 0) {
        // Invertir par izquierdo y derecho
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

      // 2. Integral image para binarización adaptativa ultrarrápida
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
      // 3. Detección rápida de componentes conectados para encontrar el polígono trapezoidal
      const visited = new Uint8Array(width * height);
      const minArea = (width * height) * 0.03; // Mínimo 3% de la pantalla
      const maxArea = (width * height) * 0.95;

      for (let y = 10; y < height - 10; y += 4) {
        for (let x = 10; x < width - 10; x += 4) {
          const idx = y * width + x;
          if (binary[idx] === 1 && visited[idx] === 0) {
            // Iniciar Flood Fill / Bounding Box de la mancha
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
              // Ajustar cuadrilátero a los puntos extremos
              const quad = this._findQuadrilateral(borderPoints, minX, maxX, minY, maxY);
              if (quad) {
                const ordered = this._orderTrapezoid(quad);
                const topLen = Math.hypot(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y);
                const botLen = Math.hypot(ordered[2].x - ordered[3].x, ordered[2].y - ordered[3].y);

                if (botLen > 0 && (topLen / botLen) >= 0.40 && (topLen / botLen) <= 0.88) {
                  // Muestrear e intentar decodificar
                  const url = this._sampleAndDecode(gray, width, height, ordered);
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
      // Encontrar las 4 esquinas extremas del contorno
      let tl = points[0], tr = points[0], br = points[0], bl = points[0];
      let minTL = Infinity, minTR = Infinity, minBR = -Infinity, minBL = Infinity;

      for (const p of points) {
        const dTL = Math.hypot(p.x - minX, p.y - minY);
        if (dTL < minTL) { minTL = dTL; tl = p; }

        const dTR = Math.hypot(p.x - maxX, p.y - minY);
        if (dTR < minTR) { minTR = dTR; tr = p; }

        const dBR = Math.hypot(p.x - maxX, p.y - maxY);
        if (dBR < minBL) { minBL = dBR; br = p; }

        const dBL = Math.hypot(p.x - minX, p.y - maxY);
        if (dBL < minTR) { minTR = dBL; bl = p; }
      }

      return [tl, tr, br, bl];
    }

    _sampleAndDecode(gray, width, height, ordered) {
      const W_CAN = 360;
      const H_CAN = 320;
      const destCorners = [
        { x: (90.0 - 18.0) * 2, y: (32.0 - 18.0) * 2 },
        { x: (270.0 + 18.0) * 2, y: (32.0 - 18.0) * 2 },
        { x: (330.0 + 18.0 * 1.2) * 2, y: (288.0 + 18.0) * 2 },
        { x: (30.0 - 18.0 * 1.2) * 2, y: (288.0 + 18.0) * 2 }
      ];

      const M = TrapeDetector.getPerspectiveTransform(destCorners, ordered);
      const n = GRID_SIZE;
      const scale = 2;
      const sTL = [90.0 * scale, 32.0 * scale];
      const sTR = [270.0 * scale, 32.0 * scale];
      const sBR = [330.0 * scale, 288.0 * scale];
      const sBL = [30.0 * scale, 288.0 * scale];

      const sampleMat = new Uint8Array(n * n);

      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const u = c / (n - 1);
          const v = r / (n - 1);
          const canX = (1 - u) * (1 - v) * sTL[0] + u * (1 - v) * sTR[0] + u * v * sBR[0] + (1 - u) * v * sBL[0];
          const canY = (1 - u) * (1 - v) * sTL[1] + u * (1 - v) * sTR[1] + u * v * sBR[1] + (1 - u) * v * sBL[1];

          const p = TrapeDetector.projectPoint(M, canX, canY);
          const px = Math.round(p.x);
          const py = Math.round(p.y);

          if (px >= 0 && px < width && py >= 0 && py < height) {
            sampleMat[r * n + c] = gray[py * width + px] > 115 ? 1 : 0;
          } else {
            sampleMat[r * n + c] = 0;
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

  return TrapeDetector;
});
