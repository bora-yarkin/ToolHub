// SPDX-FileCopyrightText: 2026 Bora Yarkın
// SPDX-License-Identifier: GPL-3.0-only

(() => {
  const body = document.body;
  const toggle = document.getElementById("themeToggle");
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;

  const applyTheme = (mode) => {
    body.classList.toggle("theme-dark", mode === "dark");
  };

  const toggleTheme = () => {
    applyTheme(body.classList.contains("theme-dark") ? "light" : "dark");
  };

  applyTheme(prefersDark ? "dark" : "light");
  toggle?.addEventListener("click", toggleTheme);

})();
