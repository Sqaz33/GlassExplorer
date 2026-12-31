const main = $('main'),
  dlg = $('dialog'),
  pop = $('#popup'),
  rail = $('.rail'),
  tools = $('.tools');
const bg = '/assets/night.webp',
  saved = (k, fallback) => {
    try {
      return JSON.parse(localStorage[k]) ?? fallback;
    } catch {
      return fallback;
    }
  };
const glassDefaults = {
  blur: 19,
  softness: 8,
  tint: 30,
  transparency: 45,
  controls: 34,
  edge: 72,
  shine: 70,
};
const previous = saved('prefs', {});
const prefs = Object.assign(
  {
    ...glassDefaults,
    hidden: false,
    compact: false,
    wall: 'none',
    mode: 0,
    order: 'name',
    reverse: false,
    scale: 100,
  },
  previous,
);
// Beta 1 wrote "default" for every installation, including untouched profiles.
function wallpaperMode(value) {
  return ['builtin', 'windows', 'custom'].includes(value) ? value : 'none';
}
prefs.wall = wallpaperMode(prefs.wall);
// Preserve explicit alpha choices. Old defaults used a whole-window blur layer.
if (previous.transparency == null && Number.isFinite(previous.opacity)) {
  const oldDefault = previous.edge == null ? 96 : 68;
  if (previous.opacity !== oldDefault || prefs.wall !== 'none')
    prefs.transparency = Math.max(0, Math.min(100, 100 - previous.opacity));
}
if (previous.softness == null && previous.tint === 52) prefs.tint = glassDefaults.tint;
if (previous.opticsVersion == null && previous.softness === 5) prefs.softness = glassDefaults.softness;
prefs.opticsVersion = 2;
delete prefs.opacity;
delete prefs.frost;
let blur = prefs.blur,
  tint = prefs.tint,
  seq = 0,
  generation = 0,
  mode = prefs.mode;
let loc = '',
  parent = '',
  term = '',
  items = [],
  folders = [],
  vols = [],
  recent = [],
  rows = [],
  pos = -1,
  historyStack = [],
  limit = 200;
let selected = new Set(),
  anchor = -1,
  collapsed = new Set(),
  busy = false,
  refreshTimer,
  searchTimer,
  toastTimer,
  needsRefresh = false;
let favs = saved('favs', []),
  opened = saved('opened', []);
const pending = new Map(),
  home = () => loc === '',
  physical = () => loc !== '' && !loc.startsWith('@');
const label = () =>
  loc === '@fav'
    ? 'Избранное'
    : loc === '@recent'
      ? 'Недавние файлы'
      : home()
        ? 'Мой компьютер'
        : loc.split('\\').filter(Boolean).at(-1) || loc;
function save() {
  localStorage.prefs = JSON.stringify(prefs);
  localStorage.favs = JSON.stringify(favs);
  localStorage.opened = JSON.stringify(opened);
}
function call(action, args = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    chrome.webview.postMessage({ id, action, ...args });
  });
}
function note(msg) {
  clearTimeout(toastTimer);
  $('#toast').textContent = String(msg);
  $('#toast').className = 'seen';
  toastTimer = setTimeout(() => ($('#toast').className = ''), 3500);
}
function report(err) {
  note(err.message || err);
}
window.addEventListener('unhandledrejection', (e) => report(e.reason));
chrome.webview.addEventListener('message', (e) => {
  const { id, value, error, topic } = e.data;
  if (topic === 'active') {
    activeWindow = value;
    syncLive();
    return;
  }
  if (topic === 'pan') {
    moveLens(value.left, value.top);
    offsetX = Math.max(-0.045, Math.min(0.045, value.x * 0.26));
    offsetY = Math.max(-0.045, Math.min(0.045, value.y * 0.26));
    refreshLight();
    return;
  }
  if (topic === 'state') {
    body.classList.toggle('max', value);
    drawBar();
    return;
  }
  if (topic === 'changed' && loc === value) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (busy || dlg.open || !pop.hidden || term) {
        needsRefresh = true;
        return;
      }
      reload(true);
    }, 440);
    return;
  }
  if (topic === 'drop') {
    ask('Копирование', `Скопировать в «${value.to}» выбранные объекты (${value.paths.length})?`, () =>
      operate('copy', value.paths, value.to),
    );
    return;
  }
  const job = pending.get(id);
  if (!job) return;
  pending.delete(id);
  if (error) job.reject(new Error(error));
  else job.resolve(value);
});
function setLook() {
  document.documentElement.style.fontSize = (14 * prefs.scale) / 100 + 'px';
  body.style.setProperty('--panel-alpha', 1 - prefs.transparency / 100);
  body.style.setProperty('--control-alpha', 1 - prefs.controls / 100);
  body.style.setProperty('--blur', prefs.blur + 'px');
  body.style.setProperty('--tint', prefs.tint / 100);
  body.classList.toggle('compact', prefs.compact);
  const changed = blur !== prefs.blur;
  blur = prefs.blur;
  tint = prefs.tint;
  refreshLight(changed);
  save();
}
let wallRequest = 0;
async function wall(next = prefs.wall, customSource = null) {
  const request = ++wallRequest;
  const mode = wallpaperMode(next);
  const oldMode = prefs.wall;
  if (mode === 'none') {
    prefs.wall = 'none';
    setWall();
    save();
    updateWallControls();
    return;
  }
  updateWallControls('Загрузка обоев…');
  try {
    let source;
    if (mode === 'windows') source = await call('wallpaper');
    if (mode === 'builtin') source = bg;
    if (mode === 'custom') source = customSource || localStorage.wall;
    if (request !== wallRequest) return;
    if (!source) throw new Error('Сохранённое изображение недоступно.');
    const img = new Image();
    img.src = source;
    await img.decode();
    if (request !== wallRequest) return;
    if (customSource) localStorage.wall = customSource;
    prefs.wall = mode;
    save();
    setWall(img);
    updateWallControls();
  } catch (e) {
    if (request !== wallRequest) return;
    prefs.wall = sceneImg ? oldMode : 'none';
    if (!sceneImg) setWall();
    save();
    const message =
      e.name === 'QuotaExceededError'
        ? 'Не хватает места. Выберите изображение поменьше.'
        : 'Не удалось загрузить обои. Проверьте изображение или выберите другой фон.';
    if ($('#wallHelp')) updateWallControls(message);
    else note(message);
  }
}
function fmt(n) {
  if (!n) return '0 Б';
  const u = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ', 'ПБ'];
  let j = 0;
  while (n >= 1024 && j < u.length - 1) {
    n /= 1024;
    j++;
  }
  return n.toLocaleString('ru-RU', { maximumFractionDigits: n >= 10 ? 0 : 1 }) + ' ' + u[j];
}
function when(t) {
  if (!t) return '';
  let d = new Date(t),
    now = new Date(),
    date = d.toLocaleDateString('ru-RU');
  let title = date === now.toLocaleDateString('ru-RU') ? 'Сегодня' : date;
  return title + ', ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}
const collate = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
function sort(a) {
  return [...a].sort((x, y) => {
    if (x.dir !== y.dir) return x.dir ? -1 : 1;
    let c =
      prefs.order === 'size'
        ? y.size - x.size
        : prefs.order === 'time'
          ? y.time - x.time
          : prefs.order === 'type'
            ? collate.compare(x.kind || '', y.kind || '')
            : 0;
    return (prefs.reverse ? -1 : 1) * (c || collate.compare(x.name, y.name));
  });
}
function commandBar() {
  return `<div class="commands">${physical() && !term ? b('new', 'folder-plus', 'Создать папку (Ctrl+Shift+N)', false, 'lens extra') : ''}<div class="seg lens">${['panels-top-left', 'layout-grid', 'list'].map((ic, i) => b('mode:' + i, ic, ['Обзор', 'Плитки', 'Список'][i], false, mode === i ? 'active' : '', `aria-pressed="${mode === i}"`)).join('')}</div>${b('sort', 'arrow-up-down', 'Сортировка', false, 'lens') + b('more', 'ellipsis', 'Ещё', false, 'lens')}</div>`;
}
function drawBar() {
  const nav = (a, ic, l, active) => b(a, ic, l, false, active ? 'active' : '');
  rail.innerHTML =
    nav('home', 'monitor', 'Мой компьютер', home()) +
    nav('recent', 'clock-3', 'Недавние файлы', loc === '@recent') +
    nav('fav', 'star', 'Избранное', loc === '@fav') +
    '<hr>' +
    [1, 2, 3, 4, 5]
      .filter((i) => folders[i])
      .map((i) => nav('quick:' + i, folders[i].icon, folders[i].name, folders[i].path === loc))
      .join('') +
    '<hr>' +
    nav('bin', 'trash-2', 'Корзина Windows') +
    nav('settings', 'settings-2', 'Настройки');
  let arrows =
    b('back', 'chevron-left', 'Назад (Alt+←)', false, '', pos <= 0 ? 'disabled' : '') +
    b(
      'forward',
      'chevron-right',
      'Вперёд (Alt+→)',
      false,
      '',
      pos === historyStack.length - 1 ? 'disabled' : '',
    ) +
    (!home() ? b('up', 'arrow-up', 'Вверх (Alt+↑)') : '');
  let win =
    b('min', 'minus', 'Свернуть') +
    b('max', body.classList.contains('max') ? 'copy' : 'square', 'Развернуть или восстановить') +
    b('close', 'x', 'Закрыть');
  tools.classList.toggle('hasPath', !home());
  tools.innerHTML = `<div class="arrows lens">${arrows}</div>${home() ? '<div class="spacer"></div>' : b('address', 'folder-open', physical() ? loc : label(), true, 'address lens')}<label class="search lens">${I('search')}<input type="search" value="${esc(term)}" placeholder="Поиск" aria-label="Поиск" autocomplete="off"><kbd>Ctrl F</kbd></label>${home() ? '<div class="spacer"></div>' : ''}<div class="winbuttons">${win}</div>`;
}
function footer() {
  let chosen = [...selected].map((i) => rows[i]).filter(Boolean);
  let status = chosen.length
    ? 'Выбрано ' +
      chosen.length +
      (chosen.every((o) => !o.dir) ? ' · ' + fmt(chosen.reduce((t, o) => t + o.size, 0)) : '')
    : home() && !term
      ? 'Дисков — ' + vols.length
      : 'Объектов — ' + items.length;
  $('footer').innerHTML =
    b('explorer', 'external-link', 'В Проводнике', true) +
    b('refresh', 'rotate-cw', 'Обновить (F5)') +
    '<div class="spacer"></div><span role="status">' +
    status +
    '</span>' +
    b('help', 'circle-help', 'Справка (F1)');
}
const thumbCache = new Map(),
  thumbQueue = [];
let activeThumbs = 0;
function pump() {
  while (activeThumbs < 3 && thumbQueue.length) {
    const node = thumbQueue.shift();
    if (!node.isConnected) continue;
    const item = rows[+node.closest('[data-i]').dataset.i];
    if (!item) continue;
    const key = item.path + '|' + item.time;
    function paint(src) {
      if (!src || !node.isConnected) return;
      let img = new Image();
      img.alt = '';
      img.src = src;
      node.replaceChildren(img);
    }
    if (thumbCache.has(key)) {
      paint(thumbCache.get(key));
      continue;
    }
    activeThumbs++;
    call('thumb', { path: item.path })
      .then((src) => {
        if (thumbCache.size > 160) thumbCache.delete(thumbCache.keys().next().value);
        thumbCache.set(key, src);
        paint(src);
      })
      .catch(() => {})
      .finally(() => {
        activeThumbs--;
        pump();
      });
  }
}
const observeThumbs = new IntersectionObserver(
  (entries) => {
    for (let e of entries)
      if (e.isIntersecting) {
        observeThumbs.unobserve(e.target);
        thumbQueue.push(e.target);
      }
    pump();
  },
  { root: main },
);
function graphic(o, large) {
  if (o.drive) return `<span class="hw ${o.system ? 'C' : 'D'}"></span>`;
  if (o.dir) return large ? printableFolder(o.icon === 'folder' ? '' : I(o.icon, 24)) : I('folder', 21);
  const ext = o.kind;
  if (['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF', 'HEIC', 'TIFF', 'ICO'].includes(ext))
    return '<span class="thumb">' + I('image', 23) + '</span>';
  let [ic, c] = {
    PDF: ['file-text', 3],
    XLSX: ['sheet', 1],
    CSV: ['sheet', 1],
    PPTX: ['presentation', 5],
    ZIP: ['archive', 5],
    RAR: ['archive', 5],
    MP3: ['music', 3],
    MP4: ['film', 0],
    EXE: ['package', 0],
    HTML: ['code-xml', 5],
    LNK: ['external-link', 0],
  }[ext] || ['file-text', 0];
  return `<span class="filetype f${c}">${I(ic, 20)}</span>`;
}
function item(o, m) {
  const i = rows.push(o) - 1;
  let attr = `data-i="${i}" title="${esc(o.path || o.name)}" aria-label="${esc(o.name)}" aria-pressed="false"${o.disabled ? ' disabled' : ''}`;
  if (m === 'drive') {
    const p = o.size ? Math.round((1 - o.free / o.size) * 100) : 0;
    return `<button class="drive lens vol${o.system ? 'C' : 'D'}" ${attr}>${graphic(o, true)}<span class="stats"><strong>${esc(o.name)}</strong><span class="bar"><i style="width:${p}%"></i></span><small>${o.disabled ? 'Нет доступа' : fmt(o.free) + ' свободно из ' + fmt(o.size)}</small></span></button>`;
  }
  const folderName = o.path.slice(0, Math.max(0, o.path.lastIndexOf('\\')));
  const kind = term || !physical() ? folderName.split('\\').at(-1) || o.kind : o.kind || 'Файл';
  return `<button class="entry ${m}" ${attr}>${graphic(o, m !== 'row')}<span class="ename">${esc(o.name)}</span>${m === 'row' ? `<small>${esc(kind || '')}</small><small>${when(o.time)}</small><small>${o.drive ? fmt(o.free) : o.dir ? '' : fmt(o.size)}</small>` : ''}</button>`;
}
function group(key, title, html, more = false) {
  let open = !collapsed.has(key);
  return `<section class="group"><div class="ghead"><button class="sub" data-a="toggle:${key}" aria-expanded="${open}">${title} ${I(open ? 'chevron-down' : 'chevron-right', 14)}</button><div class="spacer"></div>${more ? b('recent', '', 'Показать все', true, 'all') : ''}</div>${open ? html() : ''}</section>`;
}
function render(keep = false) {
  const scroll = keep ? main.scrollTop : 0;
  const prior = new Set(keep ? [...selected].map((i) => rows[i]?.path) : []);
  selected.clear();
  anchor = -1;
  rows = [];
  observeThumbs.disconnect();
  thumbQueue.length = 0;
  let head = `<div class="headline"><h1 title="${esc(label())}">${esc(term ? 'Результаты поиска' : label())}</h1>${commandBar()}</div>`;
  let html;
  if (home() && !term && mode === 0) {
    html =
      `<div class="drives">${vols.map((o) => item(o, 'drive')).join('')}</div>` +
      group(
        'q',
        'Папки',
        () => '<div class="quick">' + folders.map((o) => item(o, 'quickitem')).join('') + '</div>',
      ) +
      group(
        'r',
        'Недавние файлы',
        () =>
          '<div class="files">' +
          (recent
            .slice(0, 3)
            .map((o) => item(o, 'row'))
            .join('') || '<div class="empty">Здесь появятся файлы, открытые в Glass Explorer.</div>') +
          '</div>',
        true,
      );
  } else {
    let view = mode === 1 ? 'tile' : 'row';
    let sorted = loc === '@recent' && !term && prefs.order === 'name' && !prefs.reverse ? items : sort(items);
    html = `<div class="${mode === 1 ? 'tiles' : 'rows'}">${sorted
      .slice(0, limit)
      .map((o) => item(o, view))
      .join('')}</div>`;
    if (!items.length)
      html = `<div class="empty">${I(term ? 'search' : 'folder-open', 40)}${term ? 'Ничего не найдено' : loc === '@fav' ? 'Добавьте объект через контекстное меню' : loc === '@recent' ? 'Нет недавних файлов' : 'Здесь пока пусто'}${term ? b('clear', '', 'Очистить поиск', true) : ''}</div>`;
    if (items.length > limit) rows = rows.concat(sorted.slice(limit));
    if (items.length > limit)
      html += b('moreItems', '', 'Показать ещё · ' + (items.length - limit), true, 'moreItems');
  }
  main.innerHTML = head + html;
  main.scrollTop = scroll;
  main.querySelectorAll('.thumb').forEach((el) => observeThumbs.observe(el));
  for (let i = 0; i < rows.length; i++) if (prior.has(rows[i].path)) selected.add(i);
  syncSelection();
  refreshLight();
}
function syncSelection() {
  main.querySelectorAll('[data-i]').forEach((el) => {
    const on = selected.has(+el.dataset.i);
    el.classList.toggle('sel', on);
    el.setAttribute('aria-pressed', String(on));
  });
  footer();
}
function choose(i, ctrl = false, shift = false) {
  if (!ctrl) selected.clear();
  if (shift && anchor >= 0) {
    for (let n = Math.min(i, anchor); n <= Math.max(i, anchor); n++) if (!rows[n].disabled) selected.add(n);
  } else {
    if (ctrl && selected.has(i)) selected.delete(i);
    else selected.add(i);
    anchor = i;
  }
  syncSelection();
}
async function load(to, keep = false, step = null) {
  const id = ++generation,
    search = term.trim();
  clearTimeout(refreshTimer);
  const spinner = setTimeout(() => {
    if (id === generation) main.setAttribute('aria-busy', 'true');
  }, 350);
  try {
    let data,
      newparent = '',
      extra = '';
    if (to === '' || to.startsWith('@')) {
      if (to === '') {
        const [ds, rs] = await Promise.all([call('home'), call('lookup', { paths: opened.slice(0, 8) })]);
        if (id !== generation) return;
        vols = ds;
        recent = rs;
        data = search ? [...ds, ...folders, ...rs] : [...ds, ...folders];
      } else {
        await call('virtual');
        data = await call('lookup', { paths: to === '@fav' ? favs : opened });
      }
      if (search) data = data.filter((e) => e.name.toLowerCase().includes(search.toLowerCase()));
    } else {
      let res = await call('list', { path: to, query: search, hidden: prefs.hidden });
      data = res.items;
      to = res.path;
      newparent = res.parent;
      if (res.more) extra = 'Показана часть результатов. Уточните запрос.';
      else if (res.skipped) extra = 'Пропущено недоступных объектов — ' + res.skipped;
    }
    if (id !== generation) return;
    if (step !== null) pos = step;
    else if (historyStack[pos] !== to) {
      historyStack.splice(pos + 1);
      historyStack.push(to);
      pos++;
    }
    loc = to;
    parent = newparent;
    items = data;
    needsRefresh = false;
    if (!keep) limit = 200;
    if (!keep || !$('.search')) drawBar();
    render(keep);
    if (extra) note(extra);
  } catch (e) {
    if (id === generation) {
      note(e.message);
      drawBar();
      if (pos < 0 && to !== '') return go('');
    }
  } finally {
    clearTimeout(spinner);
    if (id === generation) main.removeAttribute('aria-busy');
  }
}
function reload(keep = true) {
  return load(loc, keep);
}
function go(to, step = null) {
  clearTimeout(searchTimer);
  term = '';
  pop.hidden = true;
  return load(to, false, step);
}
async function openItem(o) {
  if (!o || o.disabled) return;
  if (o.dir) return go(o.path);
  try {
    await call('open', { path: o.path });
    opened = [o.path, ...opened.filter((p) => p !== o.path)].slice(0, 60);
    save();
  } catch (e) {
    report(e);
  }
}
function address() {
  const old = $('.address') || $('.tools .spacer');
  if (!old) return;
  old.outerHTML =
    '<label class="address lens">' +
    I('folder-open') +
    '<input id="path" aria-label="Путь" placeholder="C:\\ или \\\\сервер\\папка"></label>';
  const input = $('#path');
  input.value = physical() ? loc : '';
  input.focus();
  input.select();
  refreshLight();
  input.onblur = () => {
    if (input.isConnected) drawBar();
  };
  input.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      input.blur();
    }
    if (e.key === 'Enter') {
      let v = input.value.trim().replace(/^"|"$/g, '');
      if (/^[a-z]:$/i.test(v)) v += '\\';
      input.blur();
      go(v);
    }
  };
}
