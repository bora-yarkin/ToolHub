// SPDX-FileCopyrightText: 2026 Bora Yarkın
// SPDX-License-Identifier: GPL-3.0-only

document.addEventListener("DOMContentLoaded", () => {
  const fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
  if (!fileInputs.length) {
    return;
  }

  const overlay = document.createElement("div");
  overlay.className = "drag-drop-overlay";
  overlay.innerHTML = `
    <div class="drag-drop-bubble">
      <div class="drag-drop-ring" aria-hidden="true"></div>
      <p class="fw-semibold mb-0">Drop files anywhere</p>
      <small>We’ll add them to the nearest upload field.</small>
    </div>
  `;
  document.body.appendChild(overlay);

  let dragCounter = 0;
  let hoveredFileInput = null;

  fileInputs.forEach((input) => {
    input.addEventListener("pointerenter", () => {
      hoveredFileInput = input;
    });
    input.addEventListener("pointerleave", () => {
      hoveredFileInput = null;
    });
  });

  const activateOverlay = () => overlay.classList.add("active");
  const deactivateOverlay = () => overlay.classList.remove("active");

  window.addEventListener("dragenter", (event) => {
    const dataTransfer = event.dataTransfer;
    if (!dataTransfer) {
      return;
    }
    const types = Array.from(dataTransfer.types || []);
    if (!types.includes("Files")) {
      return;
    }
    dragCounter += 1;
    event.preventDefault();
    activateOverlay();
  });

  window.addEventListener("dragleave", (event) => {
    if (!event.dataTransfer) {
      return;
    }
    dragCounter -= 1;
    if (dragCounter <= 0) {
      dragCounter = 0;
      deactivateOverlay();
    }
  });

  window.addEventListener("dragover", (event) => {
    if (!event.dataTransfer) {
      return;
    }
    event.preventDefault();
    if (dragCounter > 0) {
      event.dataTransfer.dropEffect = "copy";
    }
  });

  window.addEventListener("drop", (event) => {
    const dataTransfer = event.dataTransfer;
    if (!dataTransfer) {
      return;
    }
    event.preventDefault();
    dragCounter = 0;
    deactivateOverlay();
    hoveredFileInput = null;

    const files = Array.from(dataTransfer.files || []);
    if (files.length && fileInputs.length) {
      const target = hoveredFileInput || fileInputs[0];
      if (target) {
        if (typeof DataTransfer === "function") {
          const clipboard = new DataTransfer();
          files.forEach((file) => clipboard.items.add(file));
          target.files = clipboard.files;
        }
        target.dispatchEvent(new Event("change", { bubbles: true }));
        return;
      }
    }

  });
});
