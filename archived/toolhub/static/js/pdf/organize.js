// SPDX-FileCopyrightText: 2026 Bora Yarkın
// SPDX-License-Identifier: GPL-3.0-only

const initPdfOrganize = () => {
  const { ensureWorker = () => {}, readFileAsArrayBuffer, renderPdfPage = async () => {} } = window.ToolhubPdf || {};

  const pdfInput = document.getElementById('pdfFile');
  const pageGrid = document.getElementById('pageGrid');
  const selectionStatus = document.getElementById('selectionStatus');
  const organizeAction = document.getElementById('organizeAction');
  const removePagesField = document.getElementById('removePages');
  const extractPagesField = document.getElementById('extractPages');
  const form = document.getElementById('organizeForm');
  const previewPane = document.getElementById('previewPane');
  const downloadClean = document.getElementById('downloadClean');
  const removeBtn = document.getElementById('removeSelected');
  const layoutRow = document.getElementById('organizeLayoutRow');

  let pdfDoc = null;
  const selected = new Set();
  const removed = new Set();
  let lastClickedPage = null;
  let isLandscapePdf = false;

  ensureWorker();

  const updateSelectionStatus = () => {
    if (!selectionStatus) return;
    const pages = Array.from(selected).sort((a, b) => a - b);
    const msg = pages.length ? `Selected pages: ${pages.map((n) => n + 1).join(', ')}` : 'No pages selected.';
    selectionStatus.textContent = msg;
  };

  const setThumbSelected = (pageIdx, on) => {
    const thumb = pageGrid?.querySelector(`.page-thumb[data-page="${pageIdx}"]`);
    if (thumb) thumb.classList.toggle('selected', on);
  };

  const applyLayoutMode = (landscape) => {
    if (pageGrid) pageGrid.classList.toggle('two-cols', landscape);
    if (previewPane) previewPane.classList.toggle('landscape-preview', landscape);
    if (layoutRow) layoutRow.classList.toggle('landscape-mode', landscape);
  };

  const showPreview = async (pageNumber) => {
    if (!previewPane || !pdfDoc) return;
    previewPane.innerHTML = '';
    const page = await pdfDoc.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    const availableWidth = Math.max(previewPane.clientWidth - 16, 200);
    const scaled = Math.min(1.2, availableWidth / baseViewport.width || 1);
    const { canvas } = await renderPdfPage(page, { scale: scaled });
    const label = document.createElement('div');
    label.className = 'text-muted small mb-2';
    label.textContent = `Page ${pageNumber}`;
    previewPane.appendChild(label);
    previewPane.appendChild(canvas);
  };

  const buildThumb = async (pageNumber) => {
    if (!pageGrid) return;
    const page = await pdfDoc.getPage(pageNumber);
    const canvas = document.createElement('canvas');
    await renderPdfPage(page, { scale: 0.4, canvas });

    const thumb = document.createElement('div');
    thumb.className = 'page-thumb';
    thumb.dataset.page = pageNumber - 1;

    const label = document.createElement('div');
    label.className = 'page-label';
    label.textContent = `Page ${pageNumber}`;

    thumb.append(label, canvas);

    thumb.addEventListener('click', async (event) => {
      const idx = Number(thumb.dataset.page);
      if (event.shiftKey && lastClickedPage !== null) {
        const start = Math.min(lastClickedPage, idx);
        const end = Math.max(lastClickedPage, idx);
        for (let i = start; i <= end; i += 1) {
          selected.add(i);
          setThumbSelected(i, true);
        }
      } else if (selected.has(idx)) {
        selected.delete(idx);
        thumb.classList.remove('selected');
      } else {
        selected.add(idx);
        thumb.classList.add('selected');
      }
      lastClickedPage = idx;
      updateSelectionStatus();
      await showPreview(pageNumber);
    });

    pageGrid.appendChild(thumb);
  };

  const renderPages = async (arrayBuffer) => {
    if (!pageGrid) return;
    pageGrid.innerHTML = '<div class="text-muted small">Rendering pages...</div>';
    selected.clear();
    removed.clear();
    lastClickedPage = null;
    isLandscapePdf = false;
    applyLayoutMode(false);
    if (downloadClean) downloadClean.disabled = true;
    updateSelectionStatus();
    try {
      ensureWorker();
      pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      if (pdfDoc.numPages > 0) {
        const firstPage = await pdfDoc.getPage(1);
        const viewport = firstPage.getViewport({ scale: 1 });
        isLandscapePdf = viewport.width > viewport.height;
        applyLayoutMode(isLandscapePdf);
      }
      pageGrid.innerHTML = '';
      for (let i = 1; i <= pdfDoc.numPages; i += 1) {
        await buildThumb(i);
      }
    } catch (err) {
      console.error(err);
      pageGrid.innerHTML = '<div class="text-danger small">Failed to render PDF preview.</div>';
    }
  };

  const removeFromView = () => {
    if (!selected.size || !pageGrid) return;
    selected.forEach((idx) => {
      removed.add(idx);
      const thumb = pageGrid.querySelector(`.page-thumb[data-page="${idx}"]`);
      if (thumb) thumb.remove();
    });
    selected.clear();
    lastClickedPage = null;
    updateSelectionStatus();
    if (downloadClean) downloadClean.disabled = removed.size === 0;
    if (previewPane) previewPane.textContent = 'Tap a page to preview it here.';
  };

  if (pdfInput) {
    pdfInput.addEventListener('change', () => {
      const file = pdfInput.files?.[0];
      if (!file) {
        if (pageGrid) pageGrid.innerHTML = '<div class="text-muted small">Upload a PDF to see page previews.</div>';
        return;
      }
      if (readFileAsArrayBuffer) {
        readFileAsArrayBuffer(file)
          .then((buf) => renderPages(buf))
          .catch(() => {
            if (pageGrid) pageGrid.innerHTML = '<div class="text-danger small">Failed to read PDF file.</div>';
          });
      }
    });
  }

  if (removeBtn) {
    removeBtn.addEventListener('click', removeFromView);
  }

  if (form) {
    form.addEventListener('click', (e) => {
      const { target } = e;
      if (!(target instanceof HTMLButtonElement) || !target.dataset.action || !organizeAction) return;
      organizeAction.value = target.dataset.action;
    });

    form.addEventListener('submit', (e) => {
      if (!organizeAction || !removePagesField || !extractPagesField) return;
      const action = organizeAction.value;
      if (action === 'remove') {
        const pages = Array.from(removed).map((n) => n + 1).sort((a, b) => a - b);
        if (!pages.length) {
          e.preventDefault();
          if (selectionStatus) {
            selectionStatus.textContent = 'Remove pages first, then download.';
            selectionStatus.classList.remove('text-muted');
          }
          return;
        }
        removePagesField.value = pages.join(',');
        extractPagesField.value = '';
      } else {
        const pages = Array.from(selected).map((n) => n + 1).sort((a, b) => a - b);
        if (!pages.length) {
          e.preventDefault();
          if (selectionStatus) {
            selectionStatus.textContent = 'Select pages to extract.';
            selectionStatus.classList.remove('text-muted');
          }
          return;
        }
        extractPagesField.value = pages.join(',');
        removePagesField.value = '';
      }
      if (selectionStatus) selectionStatus.classList.add('text-muted');
    });
  }
};

document.addEventListener('DOMContentLoaded', initPdfOrganize);
