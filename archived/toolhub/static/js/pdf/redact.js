// SPDX-FileCopyrightText: 2026 Bora Yarkın
// SPDX-License-Identifier: GPL-3.0-only

const initPdfRedact = () => {
  const { ensureWorker = () => {}, readFileAsArrayBuffer, renderPdfPage = async () => {} } = window.ToolhubPdf || {};

  const pdfInput = document.getElementById('pdfFile');
  const pageGrid = document.getElementById('pageGrid');
  const previewCanvas = document.getElementById('previewCanvas');
  const overlay = document.getElementById('redactOverlay');
  const pageMeta = document.getElementById('pageMeta');
  const regionList = document.getElementById('regionList');
  const regionCount = document.getElementById('regionCount');
  const redactRegionsField = document.getElementById('redactRegions');
  const redactForm = document.getElementById('redactForm');

  let pdfDoc = null;
  let currentPage = 0;
  let regions = [];
  let drawing = false;
  let startPoint = null;
  let draftBox = null;

  ensureWorker();

  const clearPreview = () => {
    if (pageMeta) pageMeta.textContent = 'No page loaded';
    if (previewCanvas) {
      const ctx = previewCanvas.getContext('2d');
      ctx?.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
      previewCanvas.width = 0;
      previewCanvas.height = 0;
    }
    if (overlay) overlay.innerHTML = '';
  };

  const updateRegionField = () => {
    if (!regionCount || !redactRegionsField || !regionList) return;
    if (!regions.length) {
      regionCount.textContent = 'No regions selected.';
      redactRegionsField.value = '[]';
      regionList.innerHTML = '';
      return;
    }
    regionCount.textContent = `${regions.length} region${regions.length === 1 ? '' : 's'} selected.`;
    redactRegionsField.value = JSON.stringify(regions.map(({ page, x, y, width, height }) => ({
      page,
      x,
      y,
      width,
      height,
    })));
    regionList.innerHTML = '';
    regions.forEach((region) => {
      const row = document.createElement('div');
      row.className = 'redact-row';
      const label = document.createElement('div');
      label.className = 'text-muted small';
      label.textContent = `Page ${region.page + 1} · ${Math.round(region.width * 100)}% x ${Math.round(region.height * 100)}%`;
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-outline-light btn-sm';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        regions = regions.filter((r) => r !== region);
        renderOverlayBoxes();
        updateRegionField();
      });
      row.append(label, removeBtn);
      regionList.appendChild(row);
    });
  };

  const highlightThumb = (pageIndex) => {
    if (!pageGrid) return;
    pageGrid.querySelectorAll('.page-thumb').forEach((thumb) => {
      thumb.classList.toggle('selected', Number(thumb.dataset.page) === pageIndex);
    });
  };

  const renderOverlayBoxes = () => {
    if (!overlay) return;
    overlay.querySelectorAll('.redact-box').forEach((box) => {
      if (!box.classList.contains('draft')) box.remove();
    });
    const rect = overlay.getBoundingClientRect();
    regions.filter((r) => r.page === currentPage).forEach((region) => {
      const box = document.createElement('div');
      box.className = 'redact-box';
      box.style.left = `${region.x * rect.width}px`;
      box.style.top = `${region.y * rect.height}px`;
      box.style.width = `${region.width * rect.width}px`;
      box.style.height = `${region.height * rect.height}px`;
      box.addEventListener('click', (e) => {
        e.stopPropagation();
        regions = regions.filter((r) => r !== region);
        renderOverlayBoxes();
        updateRegionField();
      });
      const tag = document.createElement('div');
      tag.className = 'tag';
      tag.textContent = `P${region.page + 1}`;
      box.appendChild(tag);
      overlay.appendChild(box);
    });
    if (draftBox) overlay.appendChild(draftBox);
  };

  const renderPreview = async (pageIndex) => {
    if (!pdfDoc) {
      clearPreview();
      return;
    }
    if (!previewCanvas || !overlay) return;
    const page = await pdfDoc.getPage(pageIndex + 1);
    const pageRotation = page.rotate || 0;
    const baseViewport = page.getViewport({ scale: 1, rotation: pageRotation });
    const maxWidth = 900;
    const scale = Math.min(1.1, maxWidth / baseViewport.width);
    const { viewport } = await renderPdfPage(page, { scale, rotation: pageRotation, canvas: previewCanvas });
    previewCanvas.style.width = `${viewport.width}px`;
    previewCanvas.style.height = `${viewport.height}px`;
    overlay.style.width = `${viewport.width}px`;
    overlay.style.height = `${viewport.height}px`;
    if (pageMeta) pageMeta.textContent = `Page ${pageIndex + 1} of ${pdfDoc.numPages}`;
    highlightThumb(pageIndex);
    renderOverlayBoxes();
  };

  const setPage = (pageIndex) => {
    currentPage = pageIndex;
    renderPreview(pageIndex);
  };

  const buildThumb = async (pageIndex) => {
    if (!pageGrid) return;
    const page = await pdfDoc.getPage(pageIndex + 1);
    const canvas = document.createElement('canvas');
    await renderPdfPage(page, { scale: 0.25, canvas });
    const thumb = document.createElement('div');
    thumb.className = 'page-thumb';
    thumb.dataset.page = pageIndex;
    const label = document.createElement('div');
    label.className = 'page-label';
    label.textContent = `Page ${pageIndex + 1}`;
    thumb.append(label, canvas);
    thumb.addEventListener('click', () => setPage(pageIndex));
    pageGrid.appendChild(thumb);
  };

  const loadPdf = async (arrayBuffer) => {
    try {
      if (pageGrid) pageGrid.innerHTML = '<div class="text-muted small">Rendering pages...</div>';
      ensureWorker();
      pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      regions = [];
      updateRegionField();
      if (pageGrid) pageGrid.innerHTML = '';
      for (let i = 0; i < pdfDoc.numPages; i += 1) {
        await buildThumb(i);
      }
      setPage(0);
    } catch (err) {
      console.error(err);
      if (pageGrid) pageGrid.innerHTML = '<div class="text-danger small">Failed to render PDF.</div>';
      clearPreview();
    }
  };

  const finishDraft = (event) => {
    if (!drawing || !overlay || !startPoint) return;
    const rect = overlay.getBoundingClientRect();
    const end = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const x = Math.min(startPoint.x, end.x);
    const y = Math.min(startPoint.y, end.y);
    const w = Math.abs(startPoint.x - end.x);
    const h = Math.abs(startPoint.y - end.y);
    if (draftBox && draftBox.parentElement) draftBox.remove();
    drawing = false;
    draftBox = null;
    if (w < 4 || h < 4) return;
    regions.push({
      page: currentPage,
      x: x / rect.width,
      y: y / rect.height,
      width: w / rect.width,
      height: h / rect.height,
    });
    renderOverlayBoxes();
    updateRegionField();
  };

  if (overlay) {
    overlay.addEventListener('mousedown', (event) => {
      if (!pdfDoc || event.button !== 0 || event.target !== overlay) return;
      event.preventDefault();
      const rect = overlay.getBoundingClientRect();
      startPoint = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      drawing = true;
      draftBox = document.createElement('div');
      draftBox.className = 'redact-box draft';
      overlay.appendChild(draftBox);
    });

    overlay.addEventListener('mousemove', (event) => {
      if (!drawing || !draftBox || !startPoint) return;
      const rect = overlay.getBoundingClientRect();
      const current = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const x = Math.min(startPoint.x, current.x);
      const y = Math.min(startPoint.y, current.y);
      const w = Math.abs(startPoint.x - current.x);
      const h = Math.abs(startPoint.y - current.y);
      draftBox.style.left = `${x}px`;
      draftBox.style.top = `${y}px`;
      draftBox.style.width = `${w}px`;
      draftBox.style.height = `${h}px`;
    });

    overlay.addEventListener('mouseup', finishDraft);
    overlay.addEventListener('mouseleave', () => {
      if (drawing && draftBox && draftBox.parentElement) {
        draftBox.remove();
      }
      drawing = false;
      draftBox = null;
    });
  }

  if (pdfInput) {
    pdfInput.addEventListener('change', () => {
      const file = pdfInput.files?.[0];
      if (!file) {
        clearPreview();
        if (pageGrid) pageGrid.innerHTML = '<div class="text-muted small">Upload a PDF to navigate pages.</div>';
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

  if (redactForm) {
    redactForm.addEventListener('submit', () => {
      updateRegionField();
    });
  }
};

document.addEventListener('DOMContentLoaded', initPdfRedact);
