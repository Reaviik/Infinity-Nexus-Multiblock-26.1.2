#!/usr/bin/env node
'use strict';

/*
 * Gera docks/wiki/index.html a partir de docks/wiki/README.md.
 *
 * Uso:
 *   node docks/wiki/build-wiki.js          # escreve index.html
 *   node docks/wiki/build-wiki.js --check  # falha se index.html estiver desatualizado
 *
 * O parser cobre o subconjunto de Markdown usado no README: titulos, paragrafos,
 * listas (com checkbox), tabelas com alinhamento, blocos de codigo, blockquotes,
 * code spans, negrito e links.
 */

const fs = require('fs');
const path = require('path');

const WIKI_DIR = __dirname;
const README_PATH = path.join(WIKI_DIR, 'README.md');
const OUTPUT_PATH = path.join(WIKI_DIR, 'index.html');
const CHECK_ONLY = process.argv.includes('--check');

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/"/g, '&quot;');
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function plainText(markdown) {
  return String(markdown)
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .replace(/\[([^\]]*)\]\(([^)]*)\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function renderInline(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    if (ch === '`') {
      const end = text.indexOf('`', i + 1);
      if (end === -1) {
        out += escapeHtml(text.slice(i));
        break;
      }
      out += '<code>' + escapeHtml(text.slice(i + 1, end)) + '</code>';
      i = end + 1;
      continue;
    }

    if (ch === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2);
      if (end === -1) {
        out += escapeHtml(text.slice(i));
        break;
      }
      out += '<strong>' + renderInline(text.slice(i + 2, end)) + '</strong>';
      i = end + 2;
      continue;
    }

    if (ch === '[') {
      const close = text.indexOf(']', i + 1);
      if (close !== -1 && text[close + 1] === '(') {
        const paren = text.indexOf(')', close + 2);
        if (paren !== -1) {
          const label = text.slice(i + 1, close);
          const url = text.slice(close + 2, paren);
          out += '<a href="' + escapeAttr(url) + '">' + renderInline(label) + '</a>';
          i = paren + 1;
          continue;
        }
      }
    }

    let j = i;
    while (j < text.length) {
      if (text[j] === '`') break;
      if (text[j] === '*' && text[j + 1] === '*') break;
      if (text[j] === '[') break;
      j++;
    }

    if (j === i) {
      out += escapeHtml(text[i]);
      i++;
    } else {
      out += escapeHtml(text.slice(i, j));
      i = j;
    }
  }
  return out;
}

function splitRow(line) {
  let value = line.trim();
  if (value.startsWith('|')) {
    value = value.slice(1);
  }
  if (value.endsWith('|')) {
    value = value.slice(0, -1);
  }
  return value.split('|').map((cell) => cell.trim());
}

function renderMarkdown(source) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const headings = [];
  const html = [];
  let i = 0;

  const isBlank = (line) => /^\s*$/.test(line);
  const headingMatch = (line) => /^(#{1,6})\s+(.*?)\s*$/.exec(line);
  const isFence = (line) => /^```/.test(line);
  const isListStart = (line) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
  const isBlockquote = (line) => /^\s*>/.test(line);
  const isRule = (line) => /^\s*---+\s*$/.test(line);

  function isTableStart(index) {
    if (index + 1 >= lines.length) {
      return false;
    }
    const header = lines[index];
    if (!header.includes('|')) {
      return false;
    }
    const separator = lines[index + 1];
    if (!separator.includes('|') && !/^\s*\|?[-: ]+\|?\s*$/.test(separator)) {
      return false;
    }
    const cells = splitRow(separator);
    return cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell.trim()));
  }

  while (i < lines.length) {
    const line = lines[i];

    if (isBlank(line)) {
      i++;
      continue;
    }

    if (isFence(line)) {
      const language = line.slice(3).trim();
      i++;
      const buffer = [];
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        buffer.push(lines[i]);
        i++;
      }
      if (i < lines.length) {
        i++;
      }
      const classAttr = language ? ' class="language-' + escapeAttr(language) + '"' : '';
      html.push('<pre><code' + classAttr + '>' + escapeHtml(buffer.join('\n')) + '\n</code></pre>');
      continue;
    }

    const heading = headingMatch(line);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2];
      const label = plainText(text);
      const id = slugify(label);
      headings.push({ level, id, label });
      html.push(
        '<h' + level + ' id="' + escapeAttr(id) + '">' +
        '<a class="heading-anchor" href="#' + escapeAttr(id) + '" aria-label="Link para ' + escapeAttr(label) + '">#</a>' +
        renderInline(text) +
        '</h' + level + '>'
      );
      i++;
      continue;
    }

    if (isRule(line)) {
      html.push('<hr>');
      i++;
      continue;
    }

    if (isBlockquote(line)) {
      const buffer = [];
      while (i < lines.length && isBlockquote(lines[i])) {
        buffer.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      html.push('<blockquote>');
      html.push('<p>' + renderInline(buffer.join(' ')) + '</p>');
      html.push('</blockquote>');
      continue;
    }

    if (isTableStart(i)) {
      const headerCells = splitRow(lines[i]);
      const separatorCells = splitRow(lines[i + 1]);
      const aligns = separatorCells.map((cell) => {
        const trimmed = cell.trim();
        const left = trimmed.startsWith(':');
        const right = trimmed.endsWith(':');
        if (left && right) {
          return 'center';
        }
        if (right) {
          return 'right';
        }
        if (left) {
          return 'left';
        }
        return '';
      });
      i += 2;
      const bodyRows = [];
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) {
        bodyRows.push(splitRow(lines[i]));
        i++;
      }
      html.push('<div class="table-wrap"><table>');
      html.push('<thead>');
      html.push('<tr>' + headerCells.map((cell) => '<th>' + renderInline(cell) + '</th>').join('') + '</tr>');
      html.push('</thead>');
      html.push('<tbody>');
      for (const row of bodyRows) {
        const cells = row.map((cell, index) => {
          const align = aligns[index] ? ' align="' + aligns[index] + '"' : '';
          return '<td' + align + '>' + renderInline(cell) + '</td>';
        });
        html.push('<tr>' + cells.join('') + '</tr>');
      }
      html.push('</tbody></table></div>');
      continue;
    }

    if (isListStart(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items = [];
      let current = null;

      while (i < lines.length) {
        const candidate = lines[i];
        const itemMatch = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(candidate);
        if (itemMatch) {
          const itemOrdered = /^\d+[.)]$/.test(itemMatch[2]);
          if (itemOrdered !== ordered) {
            break;
          }
          if (current) {
            items.push(current);
          }
          current = itemMatch[3];
          i++;
          continue;
        }

        if (isBlank(candidate)) {
          break;
        }

        const isContinuation = /^\s{2,}\S/.test(candidate) &&
          !isFence(candidate) &&
          !headingMatch(candidate) &&
          !isBlockquote(candidate) &&
          !isTableStart(i);

        if (isContinuation) {
          if (current !== null) {
            current += ' ' + candidate.trim();
          }
          i++;
          continue;
        }

        break;
      }
      if (current !== null) {
        items.push(current);
      }

      const tag = ordered ? 'ol' : 'ul';
      html.push('<' + tag + '>');
      for (const item of items) {
        const task = /^\[([ xX])\]\s+(.*)$/.exec(item);
        if (task) {
          const checked = task[1].toLowerCase() === 'x';
          html.push('<li><input disabled="" type="checkbox"' + (checked ? ' checked=""' : '') + '> ' + renderInline(task[2]) + '</li>');
        } else {
          html.push('<li>' + renderInline(item) + '</li>');
        }
      }
      html.push('</' + tag + '>');
      continue;
    }

    const paragraph = [];
    while (i < lines.length) {
      const candidate = lines[i];
      if (isBlank(candidate) ||
          isFence(candidate) ||
          headingMatch(candidate) ||
          isListStart(candidate) ||
          isBlockquote(candidate) ||
          isRule(candidate) ||
          isTableStart(i)) {
        break;
      }
      paragraph.push(candidate.trim());
      i++;
    }

    if (paragraph.length === 0) {
      paragraph.push(line.trim());
      i++;
    }
    html.push('<p>' + renderInline(paragraph.join(' ')) + '</p>');
  }

  return { html: html.join('\n'), headings };
}

function renderToc(headings) {
  return headings
    .filter((heading) => heading.level === 2 || heading.level === 3)
    .map((heading) => {
      if (heading.level === 2) {
        return '        <li class="category-item toc-item toc-level-2"><a href="#' + escapeAttr(heading.id) + '">' +
          '<i class="fas fa-scroll"></i><span>' + escapeHtml(heading.label) + '</span></a></li>';
      }
      return '        <li class="toc-item toc-level-3"><a href="#' + escapeAttr(heading.id) + '">' +
        '<i class="fas fa-angle-right"></i><span>' + escapeHtml(heading.label) + '</span></a></li>';
    })
    .join('\n');
}

function renderPage(contentHtml, tocHtml) {
  return [
    '<!DOCTYPE html>',
    '<html lang="pt-BR">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <meta name="description" content="Wiki do desenvolvedor do Infinity Nexus Multiblock: definicoes, patterns, slots, capabilities, GUI, controllers, receitas, boosters, motions e limitacoes.">',
    '  <title>Wiki do Desenvolvedor | Infinity Nexus Multiblock</title>',
    '  <link rel="icon" type="image/png" href="assets/icon.png">',
    '  <link rel="apple-touch-icon" href="assets/icon.png">',
    '  <link rel="preconnect" href="https://fonts.googleapis.com">',
    '  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    '  <link href="https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Roboto:wght@300;400;500;700&display=swap" rel="stylesheet">',
    '  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0-beta3/css/all.min.css">',
    '  <script src="theme.js"></script>',
    '  <link rel="stylesheet" href="wiki.css">',
    '</head>',
    '<body>',
    '  <a class="skip-link" href="#conteudo">Pular para o conteúdo</a>',
    '',
    '  <header class="site-header">',
    '    <div class="logo-area">',
    '      <img class="logo-icon" src="assets/icon.png" alt="Infinity Nexus Mods">',
    '      <div>',
    '        <div class="site-title">INFINITY NEXUS MODS</div>',
    '        <div class="site-subtitle">WIKI DO DESENVOLVEDOR</div>',
    '      </div>',
    '    </div>',
    '',
    '    <button class="theme-toggle" type="button" data-theme-toggle>',
    '      <i class="fas fa-moon"></i>',
    '      <span>Escuro</span>',
    '    </button>',
    '  </header>',
    '',
    '  <div class="wiki-container">',
    '    <aside class="sidebar" aria-label="Índice da wiki">',
    '      <h2><i class="fas fa-book-open"></i> DOCUMENTAÇÃO</h2>',
    '      <ul class="category-list">',
    '        <li class="category-item"><a href="https://infinitywiki.netlify.app/src/multiblock/multiblock"><i class="fas fa-arrow-left"></i><span>Voltar à Wiki</span></a></li>',
    '        <li class="category-item"><a href="../builder/index.html"><i class="fas fa-hammer"></i><span>Voltar ao Builder</span></a></li>',
    '        <li class="category-item"><a href="addons.html"><i class="fas fa-puzzle-piece"></i><span>Guia de Addons</span></a></li>',
    '        <li class="category-item"><a href="README.md"><i class="fas fa-file-lines"></i><span>README.md</span></a></li>',
    '      </ul>',
    '',
    '      <h2 class="sidebar-subtitle">CONTEÚDO</h2>',
    '      <div class="sidebar-search">',
    '        <i class="fas fa-search"></i>',
    '        <input id="tocFilter" type="search" placeholder="Filtrar seções..." autocomplete="off" aria-label="Filtrar seções">',
    '      </div>',
    '      <nav class="toc" aria-label="Seções da wiki">',
    '        <ul class="category-list toc-list">',
    tocHtml,
    '        </ul>',
    '      </nav>',
    '    </aside>',
    '',
    '    <main id="conteudo" class="content-area">',
    '      <div class="welcome-banner">',
    '        <div class="welcome-text">',
    '          <span class="mod-tag">Desenvolvedor</span>',
    '          <h2 class="mod-title">INFINITY NEXUS MULTIBLOCK</h2>',
    '          <p>Guia completo do framework data-driven de máquinas multibloco: JSON, patterns, slots, capabilities, GUI, controllers, receitas, boosters e motions.</p>',
    '        </div>',
    '        <img class="welcome-icon" src="assets/multiblock-logo.png" alt="Infinity Nexus Multiblock">',
    '      </div>',
    '',
    '      <div class="section-title"><i class="fas fa-book"></i> GUIA DO DESENVOLVEDOR</div>',
    '      <div class="wiki-card doc-card">',
    '        <div class="doc-meta">',
    '          <span class="doc-tag">schema_version 2</span>',
    '          <span>Exemplos em Português</span>',
    '        </div>',
    '        <article class="markdown">',
    contentHtml,
    '',
    '        </article>',
    '      </div>',
    '    </main>',
    '  </div>',
    '',
    '  <footer class="site-footer">',
    '    <p><span>Infinity Nexus Multiblock</span> - Wiki do desenvolvedor</p>',
    '  </footer>',
    '',
    '  <script>',
    '    (function () {',
    '      var filter = document.getElementById("tocFilter");',
    '      var items = Array.prototype.slice.call(document.querySelectorAll(".toc-item"));',
    '',
    '      if (filter) {',
    '        filter.addEventListener("input", function () {',
    '          var query = filter.value.trim().toLocaleLowerCase("pt-BR");',
    '          items.forEach(function (item) {',
    '            item.hidden = query.length > 0 && !item.textContent.toLocaleLowerCase("pt-BR").includes(query);',
    '          });',
    '        });',
    '      }',
    '',
    '      if ("IntersectionObserver" in window) {',
    '        var links = new Map();',
    '        document.querySelectorAll(".toc a").forEach(function (link) {',
    '          links.set(decodeURIComponent(link.getAttribute("href").slice(1)), link);',
    '        });',
    '',
    '        var active = null;',
    '        var observer = new IntersectionObserver(function (entries) {',
    '          var visible = entries',
    '            .filter(function (entry) { return entry.isIntersecting; })',
    '            .sort(function (a, b) { return a.boundingClientRect.top - b.boundingClientRect.top; });',
    '',
    '          if (!visible.length) {',
    '            return;',
    '          }',
    '',
    '          var next = links.get(visible[0].target.id);',
    '          if (!next || next === active) {',
    '            return;',
    '          }',
    '',
    '          if (active) {',
    '            active.classList.remove("is-active");',
    '          }',
    '          active = next;',
    '          active.classList.add("is-active");',
    '        }, { rootMargin: "-12% 0px -72% 0px", threshold: 0 });',
    '',
    '        document.querySelectorAll(".markdown h2, .markdown h3").forEach(function (heading) {',
    '          observer.observe(heading);',
    '        });',
    '      }',
    '    }());',
    '  </script>',
    '</body>',
    '</html>',
    ''
  ].join('\n');
}

function build() {
  const markdown = fs.readFileSync(README_PATH, 'utf8');
  const { html, headings } = renderMarkdown(markdown);
  const tocHtml = renderToc(headings);
  return renderPage(html, tocHtml);
}

function main() {
  const output = build();

  if (CHECK_ONLY) {
    const current = fs.existsSync(OUTPUT_PATH) ? fs.readFileSync(OUTPUT_PATH, 'utf8') : '';
    if (current !== output) {
      console.error('index.html esta desatualizado em relacao ao README.md. Rode: node docks/wiki/build-wiki.js');
      process.exit(1);
    }
    console.log('index.html esta atualizado.');
    return;
  }

  fs.writeFileSync(OUTPUT_PATH, output, 'utf8');
  console.log('Gerado ' + path.relative(process.cwd(), OUTPUT_PATH) + '.');
}

main();
