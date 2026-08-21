// SPDX-FileCopyrightText: 2026 Bora Yarkın
// SPDX-License-Identifier: GPL-3.0-only

const initConvertToPdf = () => {
  const dpiRow = document.getElementById('renderDpiRow');
  const modeInputs = document.querySelectorAll('input[name="pdf_output_mode"]');
  const form = document.querySelector('form[action*="/tools/pdf/convert/to/action"]');
  const overlay = document.getElementById('conversionOverlay');
  const submitBtn = form?.querySelector('button[type="submit"]');
  const progressBar = overlay?.querySelector('.progress-bar');
  const progressLabel = overlay?.querySelector('.progress-percent');
  const actionUrl = form?.getAttribute('action') || '';

  const update = () => {
    const selected = document.querySelector('input[name="pdf_output_mode"]:checked');
    const isImage = selected?.value === 'image';
    if (dpiRow) dpiRow.classList.toggle('d-none', !isImage);
  };

  const setProgress = (value) => {
    const pct = Math.max(0, Math.min(100, Math.round(value)));
    if (progressBar) {
      progressBar.style.width = `${pct}%`;
      progressBar.setAttribute('aria-valuenow', String(pct));
    }
    if (progressLabel) progressLabel.textContent = `${pct}%`;
  };

  const showOverlay = () => {
    overlay?.classList.remove('d-none');
    submitBtn?.setAttribute('disabled', 'disabled');
    setProgress(5);
  };

  const hideOverlay = () => {
    overlay?.classList.add('d-none');
    submitBtn?.removeAttribute('disabled');
  };

  const startFakeProgress = () => {
    let pct = 5;
    setProgress(pct);
    const timer = setInterval(() => {
      pct = Math.min(95, pct + Math.random() * 7);
      setProgress(pct);
    }, 400);
    return () => clearInterval(timer);
  };

  const parseFilename = (header) => {
    if (!header) return '';
    const match = /filename\*?=([^;]+)/i.exec(header);
    if (!match) return '';
    const raw = match[1].trim();
    if (raw.startsWith("UTF-8''")) {
      return decodeURIComponent(raw.slice(7));
    }
    return raw.replace(/['"]/g, '');
  };

  const downloadBlob = (blob, filename) => {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'download.pdf';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      window.URL.revokeObjectURL(url);
      a.remove();
    }, 500);
  };

  const handleSubmit = async (evt) => {
    if (!form) return;
    evt.preventDefault();
    const targetUrl = actionUrl || window.location.href;
    showOverlay();
    const stop = startFakeProgress();
    try {
      const fd = new FormData(form);
      const resp = await fetch(targetUrl, {
        method: 'POST',
        body: fd,
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      const contentType = resp.headers.get('Content-Type') || '';
      const disposition = resp.headers.get('Content-Disposition');
      if (!resp.ok || resp.redirected || (contentType.includes('text/html') && !disposition)) {
        let message = 'Conversion failed. Please try again.';
        try {
          if (contentType.includes('application/json')) {
            const data = await resp.json();
            message = data?.error || message;
          } else if (!contentType.includes('text/html')) {
            const text = await resp.text();
            if (text) message = text;
          }
        } catch (e) {
          console.error('Failed to parse error response', e);
        }
        throw new Error(message);
      }
      setProgress(95);
      const blob = await resp.blob();
      const name = parseFilename(resp.headers.get('Content-Disposition')) || 'converted.pdf';
      downloadBlob(blob, name);
      setProgress(100);
    } catch (err) {
      console.error(err);
      const message = err?.message || 'Conversion failed. Please try again.';
      alert(message);
    } finally {
      stop();
      setTimeout(() => {
        hideOverlay();
        setProgress(0);
      }, 600);
    }
  };

  form?.addEventListener('submit', handleSubmit);
  modeInputs.forEach((input) => input.addEventListener('change', update));
  update();
};

document.addEventListener('DOMContentLoaded', initConvertToPdf);
