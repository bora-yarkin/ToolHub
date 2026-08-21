// SPDX-FileCopyrightText: 2026 Bora Yarkın
// SPDX-License-Identifier: GPL-3.0-only

const initPdfRotate = () => {
  const { ensureWorker = () => {}, readFileAsArrayBuffer, renderPdfPage = async () => {} } = window.ToolhubPdf || {};

  const pdfInput = document.getElementById('pdfFile');
  const pageGrid = document.getElementById('pageGrid');
  const selectionStatus = document.getElementById('selectionStatus');
  const previewPane = document.getElementById('previewPane');
  const rotateAllDegField = document.getElementById('rotateAllDeg');
  const rotationsField = document.getElementById('pageRotations');
  const rotateForm = document.getElementById('rotateForm');
  const rotateAllLeft = document.getElementById('rotateAllLeft');
  const rotateAllRight = document.getElementById('rotateAllRight');
  const resetAllBtn = document.getElementById('resetAll');
  const presetButtons = document.querySelectorAll('[data-rotate-preset]');

  let pdfDoc = null;
  let pageAngles = [];
  let selectedPage = -1;

  ensureWorker();

  const normalize = (deg) => {
    const val = Number(deg) || 0;
    const mod = val % 360;
    return mod < 0 ? mod + 360 : mod;
  };

  const syncHiddenFields = () => {
    if (!rotationsField || !rotateAllDegField) return;
    rotationsField.value = JSON.stringify(pageAngles.map(normalize));
    const common = pageAngles.length && pageAngles.every((deg) => normalize(deg) === normalize(pageAngles[0]))
      ? normalize(pageAngles[0])
      : 0;
    rotateAllDegField.value = common;
  };

  const updateSelectionLabel = () => {
    if (!selectionStatus) return;
    if (selectedPage === -1) {
      selectionStatus.textContent = 'No page selected yet.';
    } else {
      selectionStatus.textContent = `Page ${selectedPage + 1} · ${normalize(pageAngles[selectedPage])}°`;
    }
  };

  const renderPage = async (pageIndex, scale = 0.35, targetCanvas = null) => {
    if (!pdfDoc || !pageGrid) return;
    const canvas = targetCanvas || pageGrid.querySelector(`canvas[data-canvas-page="${pageIndex}"]`);
    if (!canvas) return;
    const page = await pdfDoc.getPage(pageIndex + 1);
    await renderPdfPage(page, { scale, rotation: normalize(pageAngles[pageIndex]), canvas });
  };

  const renderPreview = async (pageIndex) => {
    if (!previewPane) return;
    if (!pdfDoc || pageIndex < 0) {
      previewPane.textContent = 'Upload and click a page to preview it here.';
      return;
    }
    previewPane.innerHTML = '';
    const meta = document.createElement('div');
    meta.className = 'text-muted small mb-2';
    meta.textContent = `Page ${pageIndex + 1} · ${normalize(pageAngles[pageIndex])}°`;
    const canvas = document.createElement('canvas');
    previewPane.appendChild(meta);
    previewPane.appendChild(canvas);
    await renderPage(pageIndex, 0.8, canvas);
  };

  const updateBadges = (pageIndex) => {
    if (!pageGrid) return;
    const badge = pageGrid.querySelector(`[data-rot-badge="${pageIndex}"]`);
    if (badge) badge.textContent = `${normalize(pageAngles[pageIndex])}°`;
  };

  const setSelected = (pageIndex) => {
    selectedPage = pageIndex;
    if (pageGrid) {
      pageGrid.querySelectorAll('.page-thumb').forEach((thumb) => {
        thumb.classList.toggle('selected', Number(thumb.dataset.page) === pageIndex);
      });
    }
    updateSelectionLabel();
    renderPreview(pageIndex);
  };

  const rotatePage = (pageIndex, delta) => {
    if (pageIndex < 0 || pageIndex >= pageAngles.length) return;
    pageAngles[pageIndex] = normalize(pageAngles[pageIndex] + delta);
    updateBadges(pageIndex);
    renderPage(pageIndex);
    if (selectedPage === pageIndex) renderPreview(pageIndex);
    syncHiddenFields();
  };

  const setAllTo = (deg) => {
    pageAngles = pageAngles.map(() => normalize(deg));
    pageAngles.forEach((_, idx) => {
      updateBadges(idx);
      renderPage(idx);
    });
    if (selectedPage >= 0) renderPreview(selectedPage);
    syncHiddenFields();
  };

  const rotateAll = (delta) => {
    pageAngles = pageAngles.map((deg) => normalize(deg + delta));
    pageAngles.forEach((_, idx) => {
      updateBadges(idx);
      renderPage(idx);
    });
    if (selectedPage >= 0) renderPreview(selectedPage);
    syncHiddenFields();
  };

  const buildThumb = async (pageIndex) => {
    if (!pageGrid) return;
    const thumb = document.createElement('div');
    thumb.className = 'page-thumb';
    thumb.dataset.page = pageIndex;

    const label = document.createElement('div');
    label.className = 'page-label';
    label.textContent = `Page ${pageIndex + 1}`;

    const angle = document.createElement('div');
    angle.className = 'angle-badge';
    angle.dataset.rotBadge = pageIndex;
    angle.textContent = '0°';

    const canvas = document.createElement('canvas');
    canvas.dataset.canvasPage = pageIndex;

    const actions = document.createElement('div');
    actions.className = 'thumb-actions';
    const left = document.createElement('button');
    left.type = 'button';
    left.className = 'btn btn-outline-light btn-sm flex-grow-1';
    left.textContent = '↺ 90°';
    left.addEventListener('click', (e) => {
      e.stopPropagation();
      rotatePage(pageIndex, -90);
    });
    const right = document.createElement('button');
    right.type = 'button';
    right.className = 'btn btn-outline-light btn-sm flex-grow-1';
    right.textContent = '90° ↻';
    right.addEventListener('click', (e) => {
      e.stopPropagation();
      rotatePage(pageIndex, 90);
    });
    actions.append(left, right);

    thumb.append(label, angle, canvas, actions);
    thumb.addEventListener('click', () => setSelected(pageIndex));

    pageGrid.appendChild(thumb);
    await renderPage(pageIndex, 0.35, canvas);
  };

  const loadPdf = async (arrayBuffer) => {
    try {
      if (pageGrid) pageGrid.innerHTML = '<div class="text-muted small">Rendering pages...</div>';
      if (selectionStatus) selectionStatus.textContent = 'Rendering...';
      ensureWorker();
      pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      selectedPage = -1;
      pageAngles = new Array(pdfDoc.numPages).fill(0);
      if (pageGrid) pageGrid.innerHTML = '';
      for (let i = 0; i < pdfDoc.numPages; i += 1) {
        await buildThumb(i);
      }
      setSelected(0);
      syncHiddenFields();
    } catch (err) {
      console.error(err);
      if (pageGrid) pageGrid.innerHTML = '<div class="text-danger small">Failed to render PDF preview.</div>';
      if (selectionStatus) selectionStatus.textContent = 'Unable to load preview.';
    }
  };

  if (pdfInput) {
    pdfInput.addEventListener('change', () => {
      const file = pdfInput.files?.[0];
      if (!file) {
        if (pageGrid) {
          pageGrid.innerHTML = '<div class="text-muted small">Upload a PDF to see per-page previews and rotation controls.</div>';
        }
        return;
      }
      if (readFileAsArrayBuffer) {
        readFileAsArrayBuffer(file)
          .then((buf) => loadPdf(buf))
          .catch(() => {
            if (pageGrid) pageGrid.innerHTML = '<div class="text-danger small">Failed to read PDF file.</div>';
          });
      }
    });
  }

  if (rotateForm) {
    rotateForm.addEventListener('submit', () => {
      syncHiddenFields();
    });
  }

  if (rotateAllLeft) rotateAllLeft.addEventListener('click', () => rotateAll(-90));
  if (rotateAllRight) rotateAllRight.addEventListener('click', () => rotateAll(90));
  if (resetAllBtn) resetAllBtn.addEventListener('click', () => setAllTo(0));
  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => setAllTo(Number(btn.dataset.rotatePreset) || 0));
  });
};

document.addEventListener('DOMContentLoaded', initPdfRotate);
