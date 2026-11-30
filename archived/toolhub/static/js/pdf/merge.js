// SPDX-FileCopyrightText: 2026 Bora Yarkın
// SPDX-License-Identifier: GPL-3.0-only

const initPdfMerge = () => {
  const input = document.getElementById('pdfMulti');
  const list = document.getElementById('orderList');
  const orderField = document.getElementById('mergeOrder');
  const form = document.getElementById('mergeForm');
  let files = [];
  let dragIndex = null;

  const renderList = () => {
    if (!list || !orderField) return;
    list.innerHTML = '';
    if (!files.length) {
      list.textContent = 'Select files to see and reorder them.';
      orderField.value = '';
      return;
    }
    files.forEach((file, idx) => {
      const item = document.createElement('div');
      item.className = 'drag-item';
      item.setAttribute('draggable', 'true');
      item.dataset.index = idx;
      const handle = document.createElement('span');
      handle.className = 'drag-handle';
      handle.textContent = '↕';
      const name = document.createElement('span');
      name.className = 'drag-name';
      name.textContent = file.name;
      const index = document.createElement('span');
      index.className = 'drag-index';
      index.textContent = `#${idx + 1}`;
      item.append(handle, name, index);
      item.addEventListener('dragstart', (e) => {
        dragIndex = idx;
        item.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      item.addEventListener('dragend', () => {
        dragIndex = null;
        item.classList.remove('dragging');
      });
      item.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (dragIndex === null || dragIndex === idx) return;
        const moved = files.splice(dragIndex, 1)[0];
        files.splice(idx, 0, moved);
        dragIndex = idx;
        renderList();
      });
      list.appendChild(item);
    });
    orderField.value = files.map((_, i) => i + 1).join(',');
  };

  if (input) {
    input.addEventListener('change', () => {
      files = Array.from(input.files || []);
      renderList();
    });
  }

  if (form) {
    form.addEventListener('submit', () => {
      if (files.length && input) {
        const dt = new DataTransfer();
        files.forEach((f) => dt.items.add(f));
        input.files = dt.files;
        if (orderField) {
          orderField.value = files.map((_, i) => i + 1).join(',');
        }
      }
    });
  }

  renderList();
};

document.addEventListener('DOMContentLoaded', initPdfMerge);
