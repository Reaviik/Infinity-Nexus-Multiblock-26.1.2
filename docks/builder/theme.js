(function (root) {
  'use strict';

  var STORAGE_KEY = 'infinity-nexus-builder-theme';
  var html = document.documentElement;

  function normalize(theme) {
    return theme === 'light' ? 'light' : 'dark';
  }

  function current() {
    return html.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function readStored() {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      return null;
    }
  }

  function readQuery() {
    try {
      var theme = new URLSearchParams(root.location.search).get('theme');
      return theme === 'light' || theme === 'dark' ? theme : null;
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
    var isDark = current() === 'dark';
    var icon = button.querySelector('.theme-toggle-icon');
    var label = button.querySelector('.theme-toggle-label');
    var target = isDark ? 'claro' : 'escuro';

    button.setAttribute('aria-pressed', isDark ? 'false' : 'true');
    button.setAttribute('aria-label', 'Mudar para tema ' + target);
    button.setAttribute('title', 'Mudar para tema ' + target);

    if (icon) icon.textContent = isDark ? '☀' : '☾';
    if (label) label.textContent = isDark ? 'Claro' : 'Escuro';
  }

  function syncAll() {
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i += 1) bind(buttons[i]);
  }

  function apply(theme, persist) {
    var next = normalize(theme);

    html.setAttribute('data-theme', next);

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

  apply(readQuery() || readStored() || 'dark', false);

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
