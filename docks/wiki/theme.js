(function (root) {
  'use strict';

  var STORAGE_KEY = 'infinity-nexus-theme';
  var html = document.documentElement;

  function normalize(theme) {
    return theme === 'dark' ? 'dark' : 'light';
  }

  function current() {
    return html.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function readStored() {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      return null;
    }
  }

  function store(theme) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch (error) {
      return;
    }
  }

  function syncButton(button) {
    var theme = current();
    var isDark = theme === 'dark';
    var icon = button.querySelector('i');
    var label = button.querySelector('span');

    button.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    button.setAttribute('aria-label', isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro');
    button.setAttribute('title', isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro');

    if (icon) icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
    if (label) label.textContent = isDark ? 'Claro' : 'Escuro';
  }

  function syncAll() {
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i += 1) bind(buttons[i]);
  }

  function apply(theme, persist) {
    var next = normalize(theme);

    if (next === 'dark') {
      html.setAttribute('data-theme', 'dark');
    } else {
      html.removeAttribute('data-theme');
    }

    if (persist) store(next);
    syncAll();
  }

  function toggle() {
    apply(current() === 'dark' ? 'light' : 'dark', true);
  }

  function bind(button) {
    if (!button) return;

    if (button.getAttribute('data-theme-bound') !== 'true') {
      button.setAttribute('data-theme-bound', 'true');
      button.addEventListener('click', toggle);
    }

    syncButton(button);
  }

  apply(readStored(), false);

  root.NexusTheme = {
    apply: apply,
    bind: bind,
    current: current,
    sync: syncAll,
    toggle: toggle
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncAll);
  } else {
    syncAll();
  }
})(typeof window !== 'undefined' ? window : globalThis);
