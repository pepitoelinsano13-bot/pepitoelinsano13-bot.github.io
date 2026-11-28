/**
 * NovaCode - Aplicación Móvil Principal
 * Orquestador de Cámara, Detección en Tiempo Real, Audio/Hápticos y Generador
 */

document.addEventListener('DOMContentLoaded', () => {

  // ===========================================================================
  // 1. ESTADO DE LA APLICACIÓN
  // ===========================================================================
  const state = {
    currentView: 'view-scan',
    cameraStream: null,
    videoTrack: null,
    facingMode: 'environment', // 'environment' o 'user'
    torchActive: false,
    soundEnabled: true,
    autoRedirect: localStorage.getItem('novacode_autoredirect') === 'true',
    history: JSON.parse(localStorage.getItem('novacode_history') || '[]'),
    lastScannedUrl: null,
    lastScannedTime: 0,
    scanCooldownMs: 2500,
    isScanningActive: false
  };

  const detector = new NovaDetector();
  const trapeDetector = new TrapeDetector();

  // ===========================================================================
  // 2. ELEMENTOS DEL DOM
  // ===========================================================================
  const videoEl = document.getElementById('camera-video');
  const canvasEl = document.getElementById('scanner-canvas');
  const ctx = canvasEl.getContext('2d');
  const statusText = document.getElementById('scan-status-text');

  // Controles de header
  const btnTorch = document.getElementById('btn-torch');
  const btnSwitchCam = document.getElementById('btn-switch-cam');
  const btnSound = document.getElementById('btn-sound-toggle');

  // Popups y Resultados
  const resultPopup = document.getElementById('result-popup');
  const resultDomain = document.getElementById('result-domain');
  const resultUrl = document.getElementById('result-url');
  const btnOpenUrl = document.getElementById('btn-open-url');
  const btnCopyUrl = document.getElementById('btn-copy-url');
  const btnCloseResult = document.getElementById('btn-close-result');
  const chkAutoRedirect = document.getElementById('chk-auto-redirect');

  // Generador
  const inputUrl = document.getElementById('input-url');
  const genFgColor = document.getElementById('gen-fg-color');
  const genBgColor = document.getElementById('gen-bg-color');
  const fgVal = document.getElementById('fg-val');
  const bgVal = document.getElementById('bg-val');
  const genStyle = document.getElementById('gen-style');
  const genLogo = document.getElementById('gen-logo');
  const previewCanvas = document.getElementById('preview-canvas');
  const btnDownloadPng = document.getElementById('btn-download-png');
  const btnDownloadSvg = document.getElementById('btn-download-svg');
  const chipButtons = document.querySelectorAll('.chip-btn');

  // Historial
  const historyContainer = document.getElementById('history-container');
  const btnClearHistory = document.getElementById('btn-clear-history');

  // Navegación
  const navTabs = document.querySelectorAll('.nav-tab');
  const viewSections = document.querySelectorAll('.view-section');

  // Canvas auxiliar fuera de pantalla para procesamiento de fotogramas
  const offscreenCanvas = document.createElement('canvas');
  const offscreenCtx = offscreenCanvas.getContext('2d', { willReadFrequently: true });

  // ===========================================================================
  // 3. SÍNTESIS DE AUDIO Y HÁPTICOS (WEB AUDIO API)
  // ===========================================================================
  let audioCtx = null;

  function playSuccessChime() {
    if (!state.soundEnabled) return;
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }

      const now = audioCtx.currentTime;
      const osc1 = audioCtx.createOscillator();
      const osc2 = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc1.type = 'sine';
      osc2.type = 'triangle';

      // Acorde armónico ascendente
      osc1.frequency.setValueAtTime(587.33, now); // D5
      osc1.frequency.exponentialRampToValueAtTime(880.00, now + 0.12); // A5

      osc2.frequency.setValueAtTime(880.00, now);
      osc2.frequency.exponentialRampToValueAtTime(1174.66, now + 0.18); // D6

      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(audioCtx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.35);
      osc2.stop(now + 0.35);
    } catch (e) {
      console.warn('Audio no disponible:', e);
    }
  }

  function triggerHaptic() {
    if ('vibrate' in navigator) {
      try {
        navigator.vibrate([80, 40, 80]);
      } catch (e) {}
    }
  }

  // ===========================================================================
  // 4. CONTROL DE CÁMARA
  // ===========================================================================
  async function startCamera() {
    stopCamera();
    try {
      statusText.textContent = "Conectando cámara...";
      const constraints = {
        audio: false,
        video: {
          facingMode: { ideal: state.facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      state.cameraStream = stream;
      videoEl.srcObject = stream;
      state.videoTrack = stream.getVideoTracks()[0];

      await videoEl.play();
      state.isScanningActive = true;
      statusText.textContent = "Buscando NovaCode...";
      requestAnimationFrame(scanLoop);

      // Comprobar soporte de linterna
      checkTorchSupport();
    } catch (err) {
      console.error("Error al acceder a la cámara:", err);
      statusText.textContent = "Permiso de cámara requerido";
    }
  }

  function stopCamera() {
    state.isScanningActive = false;
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach(track => track.stop());
      state.cameraStream = null;
      state.videoTrack = null;
    }
  }

  async function checkTorchSupport() {
    if (!state.videoTrack) return;
    try {
      const caps = state.videoTrack.getCapabilities();
      if (caps && caps.torch) {
        btnTorch.style.display = 'flex';
      } else {
        btnTorch.style.display = 'none';
      }
    } catch (e) {
      btnTorch.style.display = 'none';
    }
  }

  async function toggleTorch() {
    if (!state.videoTrack) return;
    try {
      state.torchActive = !state.torchActive;
      await state.videoTrack.applyConstraints({
        advanced: [{ torch: state.torchActive }]
      });
      btnTorch.classList.toggle('active', state.torchActive);
    } catch (e) {
      console.warn("Linterna no soportada:", e);
    }
  }

  // ===========================================================================
  // 5. BUCLE DE ESCANEO A 60 FPS
  // ===========================================================================
  function scanLoop() {
    if (!state.isScanningActive || state.currentView !== 'view-scan') return;

    if (videoEl.readyState === videoEl.HAVE_ENOUGH_DATA) {
      const vw = videoEl.videoWidth;
      const vh = videoEl.videoHeight;

      canvasEl.width = videoEl.clientWidth;
      canvasEl.height = videoEl.clientHeight;
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

      // Dimensiones para detección rápida (480px)
      const targetW = 480;
      const targetH = Math.round((vh / vw) * targetW);
      offscreenCanvas.width = targetW;
      offscreenCanvas.height = targetH;
      offscreenCtx.drawImage(videoEl, 0, 0, targetW, targetH);

      const frameData = offscreenCtx.getImageData(0, 0, targetW, targetH);
      const detection = trapeDetector.detect(frameData) || detector.detect(frameData);

      const now = Date.now();
      if (detection && detection.url) {
        // Escalar puntos al canvas visible
        const scaleX = canvasEl.width / targetW;
        const scaleY = canvasEl.height / targetH;
        const mappedQuad = detection.quad.map(pt => ({
          x: pt.x * scaleX,
          y: pt.y * scaleY
        }));

        // Dibujar polígono verde rastreador
        drawTrackingQuad(mappedQuad);

        // Comprobar cooldown para no re-escanear en bucle inmediato
        if (now - state.lastScannedTime > state.scanCooldownMs || state.lastScannedUrl !== detection.url) {
          state.lastScannedUrl = detection.url;
          state.lastScannedTime = now;
          onCodeScanned(detection.url);
        }
      }
    }

    requestAnimationFrame(scanLoop);
  }

  function drawTrackingQuad(quad) {
    if (!quad || quad.length < 4) return;
    ctx.strokeStyle = '#00f2fe';
    ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(0, 242, 254, 0.2)';
    ctx.shadowColor = '#00f2fe';
    ctx.shadowBlur = 15;

    ctx.beginPath();
    ctx.moveTo(quad[0].x, quad[0].y);
    ctx.lineTo(quad[1].x, quad[1].y);
    ctx.lineTo(quad[2].x, quad[2].y);
    ctx.lineTo(quad[3].x, quad[3].y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Dibujar esquineros destacados
    ctx.fillStyle = '#ffffff';
    ctx.shadowBlur = 0;
    for (const pt of quad) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ===========================================================================
  // 6. ACCIONES AL DETECTAR CÓDIGO
  // ===========================================================================
  function onCodeScanned(url) {
    playSuccessChime();
    triggerHaptic();

    // Guardar en historial
    addToHistory(url);

    if (state.autoRedirect) {
      statusText.textContent = "¡Redirigiendo a URL!";
      setTimeout(() => {
        window.open(url, '_blank') || (window.location.href = url);
      }, 300);
      return;
    }

    // Mostrar tarjeta flotante de resultado
    let domain = "ENLACE WEB";
    try {
      const parsed = new URL(url);
      domain = parsed.hostname;
    } catch (e) {}

    resultDomain.textContent = domain;
    resultUrl.textContent = url;
    resultPopup.classList.add('show');
    statusText.textContent = "¡Código detectado!";
  }

  function addToHistory(url) {
    const item = {
      url,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      date: new Date().toLocaleDateString()
    };
    state.history.unshift(item);
    if (state.history.length > 50) state.history.pop();
    localStorage.setItem('novacode_history', JSON.stringify(state.history));
    renderHistory();
  }

  function renderHistory() {
    if (!historyContainer) return;
    if (state.history.length === 0) {
      historyContainer.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 30px;">No hay escaneos recientes</div>';
      return;
    }
    historyContainer.innerHTML = state.history.map(item => `
      <div class="history-item" onclick="window.open('${item.url}', '_blank')">
        <div class="history-content">
          <div class="history-url">${item.url}</div>
          <div class="history-time">${item.date} • ${item.timestamp}</div>
        </div>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent-cyan)" stroke-width="2">
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
          <polyline points="15 3 21 3 21 9"></polyline>
          <line x1="10" y1="14" x2="21" y2="3"></line>
        </svg>
      </div>
    `).join('');
  }

  // ===========================================================================
  // 7. GENERADOR EN VIVO
  // ===========================================================================
  function updateGeneratorPreview() {
    const url = inputUrl.value.trim() || 'https://google.com';
    const fg = genFgColor.value;
    const bg = genBgColor.value;
    const style = genStyle.value;
    const logo = genLogo.value;

    fgVal.textContent = fg;
    bgVal.textContent = bg;

    try {
      if (style === 'trapezoid') {
        TrapeCode.renderToCanvas(url, previewCanvas, {
          scale: 1.2,
          isPrint: false,
          title: "LAND ROVER",
          subtitle: "GENUINE PARTS"
        });
      } else {
        NovaGenerator.renderToCanvas(url, previewCanvas, {
          cellSize: 10,
          margin: 3,
          fgColor: fg,
          bgColor: bg,
          style: style,
          logoIcon: logo === 'text' ? null : (logo || null),
          logoText: logo === 'text' ? 'NOVA' : null
        });
      }
    } catch (err) {
      console.warn("Error en generador:", err);
    }
  }

  // ===========================================================================
  // 8. LISTENERS Y EVENTOS
  // ===========================================================================

  // Tabs de navegación
  navTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetView = tab.getAttribute('data-view');
      navTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');

      viewSections.forEach(v => v.classList.remove('active'));
      document.getElementById(targetView).classList.add('active');
      state.currentView = targetView;

      if (targetView === 'view-scan') {
        startCamera();
      } else {
        stopCamera();
      }

      if (targetView === 'view-gen') {
        updateGeneratorPreview();
      }

      if (targetView === 'view-history') {
        renderHistory();
      }
    });
  });

  // Linterna
  btnTorch.addEventListener('click', toggleTorch);

  // Alternar cámara frontal/trasera
  btnSwitchCam.addEventListener('click', () => {
    state.facingMode = state.facingMode === 'environment' ? 'user' : 'environment';
    startCamera();
  });

  // Toggle sonido
  btnSound.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    btnSound.classList.toggle('active', state.soundEnabled);
  });

  // Botón Abrir Enlace en popup
  btnOpenUrl.addEventListener('click', () => {
    if (state.lastScannedUrl) {
      window.open(state.lastScannedUrl, '_blank') || (window.location.href = state.lastScannedUrl);
      resultPopup.classList.remove('show');
    }
  });

  // Botón Copiar URL
  btnCopyUrl.addEventListener('click', async () => {
    if (state.lastScannedUrl) {
      try {
        await navigator.clipboard.writeText(state.lastScannedUrl);
        const originalText = btnCopyUrl.innerHTML;
        btnCopyUrl.innerHTML = '✓';
        setTimeout(() => { btnCopyUrl.innerHTML = originalText; }, 1500);
      } catch (e) {}
    }
  });

  // Cerrar popup
  btnCloseResult.addEventListener('click', () => {
    resultPopup.classList.remove('show');
  });

  // Checkbox Auto-Redirect
  chkAutoRedirect.checked = state.autoRedirect;
  chkAutoRedirect.addEventListener('change', (e) => {
    state.autoRedirect = e.target.checked;
    localStorage.setItem('novacode_autoredirect', state.autoRedirect ? 'true' : 'false');
  });

  // Eventos del Generador
  inputUrl.addEventListener('input', updateGeneratorPreview);
  genFgColor.addEventListener('input', updateGeneratorPreview);
  genBgColor.addEventListener('input', updateGeneratorPreview);
  genStyle.addEventListener('change', updateGeneratorPreview);
  genLogo.addEventListener('change', updateGeneratorPreview);

  // Chips de URL
  chipButtons.forEach(chip => {
    chip.addEventListener('click', () => {
      const pfx = chip.getAttribute('data-prefix');
      inputUrl.value = pfx;
      inputUrl.focus();
      updateGeneratorPreview();
    });
  });

  // Descarga PNG alta resolución
  btnDownloadPng.addEventListener('click', () => {
    const url = inputUrl.value.trim() || 'https://google.com';
    const hdCanvas = document.createElement('canvas');
    if (genStyle.value === 'trapezoid') {
      TrapeCode.renderToCanvas(url, hdCanvas, {
        scale: 3,
        isPrint: false,
        title: "LAND ROVER",
        subtitle: "GENUINE PARTS"
      });
    } else {
      NovaGenerator.renderToCanvas(url, hdCanvas, {
        cellSize: 32, // Alta resolución
        margin: 4,
        fgColor: genFgColor.value,
        bgColor: genBgColor.value,
        style: genStyle.value,
        logoIcon: genLogo.value === 'text' ? null : (genLogo.value || null),
        logoText: genLogo.value === 'text' ? 'NOVA' : null
      });
    }

    const a = document.createElement('a');
    a.download = `trapecode-${Date.now()}.png`;
    a.href = hdCanvas.toDataURL('image/png');
    a.click();
  });

  // Descarga SVG vectorial
  btnDownloadSvg.addEventListener('click', () => {
    const url = inputUrl.value.trim() || 'https://google.com';
    const svgStr = NovaGenerator.renderToSVG(url, {
      cellSize: 20,
      margin: 4,
      fgColor: genFgColor.value,
      bgColor: genBgColor.value,
      style: genStyle.value
    });

    const blob = new Blob([svgStr], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.download = `novacode-${Date.now()}.svg`;
    a.href = URL.createObjectURL(blob);
    a.click();
  });

  // Borrar Historial
  btnClearHistory.addEventListener('click', () => {
    if (confirm('¿Deseas vaciar todo el historial de escaneos?')) {
      state.history = [];
      localStorage.removeItem('novacode_history');
      renderHistory();
    }
  });

  // Iniciar cámara por defecto
  startCamera();
  updateGeneratorPreview();
  renderHistory();

  // Registrar Service Worker PWA si está soportado
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
});
