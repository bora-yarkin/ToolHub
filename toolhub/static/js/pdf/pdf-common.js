// SPDX-FileCopyrightText: 2026 Bora Yarkın
// SPDX-License-Identifier: GPL-3.0-only

(() => {
  const PDF_WORKER_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  const ensureWorker = (src = PDF_WORKER_SRC) => {
    if (!window.pdfjsLib || !window.pdfjsLib.GlobalWorkerOptions) return;
    if (window.pdfjsLib.GlobalWorkerOptions.workerSrc !== src) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = src;
    }
  };

  const readFileAsArrayBuffer = (file) => new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No file provided'));
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const buffer = event.target?.result;
      if (buffer) {
        resolve(buffer);
      } else {
        reject(new Error('Unable to read file'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read file'));
    reader.readAsArrayBuffer(file);
  });

  const renderPdfPage = async (page, opts = {}) => {
    const { scale = 1, rotation, canvas } = opts;
    const target = canvas || document.createElement('canvas');
    const effectiveRotation = rotation ?? page.rotate ?? 0;
    const viewport = page.getViewport({ scale, rotation: effectiveRotation });
    target.width = viewport.width;
    target.height = viewport.height;
    const ctx = target.getContext('2d');
    await page.render({ canvasContext: ctx, viewport }).promise;
    return { canvas: target, viewport };
  };

  const api = { ensureWorker, readFileAsArrayBuffer, renderPdfPage };
  window.ToolhubPdf = Object.assign(window.ToolhubPdf || {}, api);
})();
