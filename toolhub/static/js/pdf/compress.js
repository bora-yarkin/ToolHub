// SPDX-FileCopyrightText: 2026 Bora Yarkın
// SPDX-License-Identifier: GPL-3.0-only

const initPdfCompress = () => {
  const fileInput = document.getElementById('pdfFile');
  const est = document.getElementById('sizeEst');
  const radios = document.querySelectorAll('input[name="compression_level"]');
  const multipliers = { low: 0.9, medium: 0.65, high: 0.45 };
  const labels = { low: 'Low', medium: 'Medium', high: 'High' };

  const formatSize = (bytes) => {
    if (!bytes && bytes !== 0) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let size = bytes;
    let i = 0;
    while (size >= 1024 && i < units.length - 1) {
      size /= 1024;
      i += 1;
    }
    return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[i]}`;
  };

  const updateEstimate = () => {
    if (!fileInput?.files?.length || !est) {
      if (est) est.textContent = 'Choose a file to view estimated output sizes.';
      return;
    }
    const size = fileInput.files[0].size || 0;
    const parts = [];
    Object.entries(multipliers).forEach(([key, mult]) => {
      parts.push(`${labels[key]} ~ ${formatSize(size * mult)}`);
    });
    est.textContent = `Original ${formatSize(size)} · ${parts.join(' · ')}`;
  };

  if (fileInput) fileInput.addEventListener('change', updateEstimate);
  radios.forEach((r) => r.addEventListener('change', updateEstimate));
};

document.addEventListener('DOMContentLoaded', initPdfCompress);
