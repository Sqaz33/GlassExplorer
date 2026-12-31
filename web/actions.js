'use strict';
function modal(title, html) {
  pop.hidden = true;
  dlg.innerHTML = `<div class="dtitle"><h2 id="dt">${esc(title)}</h2>${b('dismiss', 'x', 'Закрыть')}</div><div class="inside">${html}</div>`;
  dlg.setAttribute('aria-labelledby', 'dt');
  if (!dlg.open) dlg.showModal();
}
function ask(title, msg, yes) {
  modal(
    title,
    `<p>${esc(msg)}</p><div class="pair">${b('dismiss', '', 'Отмена', true)}<button class="primary" id="confirm">Продолжить</button></div>`,
  );
  $('#confirm').onclick = () => {
    dlg.close();
    yes();
  };
}
function popup(x, y, html) {
  pop.innerHTML = html;
  pop.hidden = false;
  pop.style.left = Math.max(5, Math.min(x, innerWidth - pop.offsetWidth - 7)) + 'px';
  pop.style.top = Math.max(5, Math.min(y, innerHeight - pop.offsetHeight - 7)) + 'px';
  pop.querySelector('button')?.focus({ preventScroll: true });
}
function selection() {
  return [...selected].map((i) => rows[i]).filter(Boolean);
}
function selectedPaths() {
  return [...new Set(selection().map((o) => o.path))];
}
function one() {
  return selection()[0];
}
function context(x, y) {
  const o = one(),
    single = selected.size === 1;
  let html = '';
  if (o) {
    if (single)
      html +=
        b('open', 'folder-open', 'Открыть', true) +
        b('preview', 'eye', 'Быстрый просмотр', true) +
        b('pin', 'star', favs.includes(o.path) ? 'Убрать из избранного' : 'В избранное', true) +
        '<hr>';
    if (selection().every((o) => !o.drive))
      html +=
        b('copy', 'copy', 'Копировать', true) +
        b('cut', 'scissors', 'Вырезать', true) +
        (single ? b('rename', 'pencil', 'Переименовать', true) : '') +
        b('delete', 'trash-2', 'Удалить…', true) +
        '<hr>';
    if (single)
      html +=
        b('props', 'info', 'Свойства', true) +
        b('reveal', 'external-link', 'Показать в Проводнике', true) +
        b('system', 'ellipsis', 'Меню Windows', true);
  } else {
    if (physical() && !term)
      html +=
        b('new', 'folder-plus', 'Создать папку', true) +
        b('create', 'file-plus-2', 'Текстовый документ', true) +
        b('paste', 'clipboard-paste', 'Вставить', true) +
        '<hr>';
    html +=
      b('address', 'folder-open', 'Ввести путь', true) +
      b('refresh', 'rotate-cw', 'Обновить', true) +
      b('explorer', 'external-link', 'В Проводнике', true) +
      b('settings', 'settings-2', 'Настройки', true);
  }
  if (html) popup(x, y, html);
}
function commandMenu(el) {
  const r = el.getBoundingClientRect();
  const html =
    (physical() && !term
      ? b('new', 'folder-plus', 'Создать папку', true) +
        b('create', 'file-plus-2', 'Текстовый документ', true) +
        b('paste', 'clipboard-paste', 'Вставить', true) +
        '<hr>'
      : '') +
    b('address', 'folder-open', 'Ввести путь', true) +
    b('refresh', 'rotate-cw', 'Обновить', true) +
    b('explorer', 'external-link', 'В Проводнике', true) +
    b('hidden', prefs.hidden ? 'check' : 'eye', 'Скрытые объекты', true) +
    b('settings', 'settings-2', 'Настройки', true) +
    b('help', 'circle-help', 'Справка', true);
  popup(r.right - 240, r.bottom + 5, html);
}
function sortMenu(el) {
  const r = el.getBoundingClientRect();
  popup(
    r.right - 220,
    r.bottom + 5,
    ['name', 'time', 'type', 'size']
      .map((v, i) =>
        b(
          'order:' + v,
          prefs.order === v ? 'check' : '',
          ['По имени', 'По дате изменения', 'По типу', 'По размеру'][i],
          true,
        ),
      )
      .join('') +
      '<hr>' +
      b('reverse', prefs.reverse ? 'check' : 'arrow-up-down', 'Обратный порядок', true),
  );
}
async function operate(verb, paths, target = '', name = '') {
  if (busy) return;
  busy = true;
  clearTimeout(refreshTimer);
  try {
    await call(verb, { paths, path: target, name });
    if (verb === 'rename' || verb === 'delete') {
      function update(list) {
        if (verb === 'delete') return list.filter((p) => !paths.includes(p));
        return list.map((p) => (p === paths[0] ? p.slice(0, p.lastIndexOf('\\') + 1) + name : p));
      }
      favs = update(favs);
      opened = update(opened);
      save();
    }
    selected.clear();
    await reload();
    note(
      {
        mkdir: 'Папка создана',
        create: 'Файл создан',
        copy: 'Скопировано',
        move: 'Перемещено',
        rename: 'Имя изменено',
        delete: 'Удалено',
      }[verb],
    );
  } catch (e) {
    await reload();
    report(e);
  } finally {
    busy = false;
  }
}
function nameDialog(a) {
  const o = one(),
    rename = a === 'rename',
    text = a === 'create',
    original = rename ? o.name : text ? 'Новый документ.txt' : 'Новая папка';
  if (rename ? !o || o.drive || selected.size !== 1 : !physical() || term) return;
  modal(
    rename ? 'Переименовать' : text ? 'Текстовый документ' : 'Создать папку',
    `<form><label>Имя<input id="name" maxlength="255" required value="${esc(original)}"></label><p role="alert"></p><button class="primary" type="submit">${rename ? 'Сохранить' : 'Создать'}</button></form>`,
  );
  const t = $('#name');
  t.focus();
  let ix = original.lastIndexOf('.');
  t.setSelectionRange(0, ix > 0 && (text || (rename && !o.dir)) ? ix : original.length);
  $('form').onsubmit = (e) => {
    e.preventDefault();
    const n = t.value;
    if (!n.trim() || /[\\/:*?"<>|]/.test(n) || /[. ]$/.test(n)) {
      $('[role=alert]').textContent = 'Укажите допустимое имя.';
      return;
    }
    dlg.close();
    if (!rename || n !== original) operate(a, rename ? [o.path] : [], loc, n);
  };
}
async function preview(o) {
  if (!o) return;
  modal(
    o.name,
    `<p class="path">${esc(o.path)}</p><div class="pair"><span>${esc(o.kind || 'Файл')}</span><b>${o.drive ? fmt(o.free) + ' свободно из ' + fmt(o.size) : o.dir ? '' : fmt(o.size)}</b></div><div class="pair">${b('props', 'info', 'Свойства', true)}${b('open', 'external-link', 'Открыть', true)}</div>`,
  );
  const inside = $('.inside');
  if (!o.dir) {
    let thumb = await call('thumb', { path: o.path, name: 'large' });
    if (thumb && inside.isConnected) {
      let img = new Image();
      img.className = 'preview';
      img.alt = '';
      img.src = thumb;
      inside.prepend(img);
    }
  }
}
const wallpaperChoices = {
  none: ['Без обоев', 'square', 'За стеклом видны рабочий стол и открытые окна.'],
  builtin: ['Встроенные', 'image', 'Сине-оранжевый фон из макета Glass Explorer.'],
  windows: ['Обои Windows', 'monitor', 'Копия обоев рабочего стола. Чтобы обновить её, нажмите ещё раз.'],
  custom: [
    'Свои обои',
    'folder-open',
    'Картинка с вашего компьютера. Нажмите ещё раз, чтобы выбрать другую.',
  ],
};
function updateWallControls(message = '') {
  if (!$('#wallHelp')) return;
  dlg.querySelectorAll('[data-wall]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.wall === prefs.wall));
  });
  $('#wallHelp').textContent = message || wallpaperChoices[prefs.wall][2];
  $('#wallBlur').hidden = prefs.wall === 'none' || body.classList.contains('plain');
  const reduced = matchMedia('(prefers-reduced-transparency:reduce)').matches;
  $('#liveBox').hidden = body.classList.contains('plain');
  $('#softness').hidden = !liveEnabled || prefs.wall !== 'none';
  liveStatus();
  $('#lensOptions').hidden = body.classList.contains('plain');
  $('#transparencyOptions').hidden = reduced;
  $('#reducedHint').hidden = !reduced;
}
function settings() {
  const range = (key, label, min, max, unit, help = '') =>
    `<label class="slider"><span>${label}</span><output>${prefs[key]}${unit}</output><input type="range" min="${min}" max="${max}" style="--value:${((prefs[key] - min) * 100) / (max - min)}%" data-pref="${key}" data-unit="${unit}" value="${prefs[key]}" aria-label="${label}">${help ? '<small>' + help + '</small>' : ''}</label>`;
  const ck = (key, label) =>
    `<label class="pair">${label}<input type="checkbox" data-pref="${key}" ${prefs[key] ? 'checked' : ''}></label>`;
  const choices = Object.entries(wallpaperChoices)
    .map(
      ([key, [label, icon]]) =>
        `<button type="button" class="wallChoice" data-wall="${key}" data-a="wall:${key}" aria-pressed="false">${I(icon, 17)}<span>${label}</span>${I('check', 16)}</button>`,
    )
    .join('');
  modal(
    'Настройки',
    `<section id="appearance">
 <div class="pair"><h3>Жидкое стекло</h3><button data-a="resetGlass" type="button" class="reset">Сбросить</button></div>
 <small id="reducedHint" hidden>В Windows отключены эффекты прозрачности.</small>
 <div id="liveBox">
 <label class="pair">Живая линза<input type="checkbox" id="liveToggle" ${liveEnabled ? 'checked' : ''}></label>
 <small id="liveHint" hidden>Живая линза временно недоступна.</small>
 <div id="softness">${range('softness', 'Размытие за стеклом', 0, 24, ' px')}</div>
 </div>
 <div id="transparencyOptions">
 ${range('transparency', 'Прозрачность окна', 0, 100, '%', 'При 100% нет затемнения. Размытие регулируется отдельно.')}
 ${range('controls', 'Прозрачность элементов', 0, 100, '%', 'Боковая панель, кнопки, поиск и карточки дисков.')}
 ${range('tint', 'Затемнение стекла', 15, 92, '%')}
 </div>
 <div id="lensOptions">
 ${range('edge', 'Изгиб линзы', 0, 100, '%', 'Усиливает преломление света по краям.')}
 ${range('shine', 'Яркость бликов', 0, 100, '%')}
 </div>
 <div class="section">
 <h3 id="wallTitle">Обои внутри окна</h3>
 <div role="group" aria-labelledby="wallTitle" class="wallChoices">${choices}</div>
 <small id="wallHelp" role="status"></small>
 <input hidden type="file" id="upload" accept="image/png,image/jpeg,image/webp">
 <div id="wallBlur">${range('blur', 'Размытие обоев', 0, 55, ' px')}</div>
 </div>
 <div class="section"><h3>Файлы и папки</h3>
 ${ck('compact', 'Компактный список')}
 ${ck('hidden', 'Показывать скрытые и системные файлы')}
 ${range('scale', 'Размер текста', 85, 125, '%')}</div>
 <div class="pair settingsFoot">${b('forget', 'clock-3', 'Очистить недавние', true)}${b('licenses', '', 'Лицензии', true)}</div>
 <small>Glass Explorer · 0.1.0 beta 7</small></section>`,
  );
  updateWallControls();
  $('#liveToggle').onchange = async (e) => {
    const input = e.target;
    input.disabled = true;
    try {
      liveEnabled = await call('live', { name: input.checked ? 'on' : 'off' });
      if (liveEnabled && prefs.wall !== 'none') await wall('none');
      syncLive();
      updateWallControls();
    } finally {
      input.disabled = false;
      input.checked = liveEnabled;
    }
  };
  $('#upload').onchange = async (e) => {
    const input = e.target,
      file = input.files[0];
    if (!file) return;
    input.value = '';
    const id = ++wallRequest,
      url = URL.createObjectURL(file);
    try {
      const pic = new Image();
      pic.src = url;
      await pic.decode();
      if (id !== wallRequest) return;
      const c = document.createElement('canvas'),
        s = Math.min(1, 2200 / Math.max(pic.width, pic.height));
      c.width = Math.max(1, pic.width * s);
      c.height = Math.max(1, pic.height * s);
      c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
      await wall('custom', c.toDataURL('image/webp', 0.92));
    } catch (err) {
      if (id === wallRequest) updateWallControls('Не удалось открыть выбранное изображение.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };
}
function help() {
  modal(
    'Glass Explorer',
    `<p>Один щелчок открывает папку или файл. Ctrl или Shift и щелчок выделяют объекты. Щёлкните правой кнопкой для действий или выберите «Меню Windows».</p>
 <p>Поиск в папке включает подпапки. На главной он ищет среди дисков, папок и недавних файлов.</p>
 ${[
   ['Ввести путь', 'Ctrl L'],
   ['Поиск', 'Ctrl F'],
   ['Навигация', 'Alt ← → ↑'],
   ['Просмотр', 'Пробел'],
   ['Новая папка', 'Ctrl Shift N'],
   ['Вырезать, копировать, вставить', 'Ctrl X / C / V'],
   ['Переименовать', 'F2'],
   ['Удалить с подтверждением', 'Del'],
   ['Системное меню', 'Shift F10'],
   ['Обновить', 'F5'],
 ]
   .map(([l, k]) => `<div class="pair">${l}<kbd>${k}</kbd></div>`)
   .join(
     '',
   )}<small>Оформление на основе обоев. Для специальных операций доступна кнопка «В Проводнике».</small>`,
  );
}
async function execute(a, k, el) {
  const o = one(),
    paths = selectedPaths();
  if (dlg.open && ['props', 'open', 'dismiss'].includes(a)) dlg.close();
  switch (a) {
    case 'home':
    case 'clear':
      return go(a === 'home' ? '' : loc);
    case 'fav':
    case 'recent':
      return go('@' + a);
    case 'quick':
      return go(folders[k].path);
    case 'back':
      if (pos > 0) return go(historyStack[pos - 1], pos - 1);
      break;
    case 'forward':
      if (pos + 1 < historyStack.length) return go(historyStack[pos + 1], pos + 1);
      break;
    case 'up':
      if (!home()) return go(parent);
      break;
    case 'address':
      return address();
    case 'bin':
      return call('explorer', { path: 'bin' });
    case 'explorer':
      return call('explorer', { path: physical() ? loc : '' });
    case 'reveal':
    case 'props':
    case 'system':
      if (o) {
        await call(a === 'reveal' ? 'explorer' : a, { path: o.path });
        if (a === 'system') await reload();
      }
      break;
    case 'refresh':
      return reload();
    case 'more':
      return commandMenu(el);
    case 'sort':
      return sortMenu(el);
    case 'mode':
      mode = prefs.mode = +k;
      save();
      render();
      break;
    case 'reverse':
    case 'order':
      if (a === 'reverse') prefs.reverse = !prefs.reverse;
      else prefs.order = k;
      save();
      if ((home() || loc === '@recent') && !mode) {
        mode = 2;
      }
      render();
      break;
    case 'moreItems':
      limit += 300;
      render(true);
      break;
    case 'toggle':
      collapsed.has(k) ? collapsed.delete(k) : collapsed.add(k);
      render(true);
      break;
    case 'help':
      return help();
    case 'resetGlass':
      Object.assign(prefs, glassDefaults);
      setLook();
      return settings();
    case 'settings':
      return settings();
    case 'hidden':
      prefs.hidden = !prefs.hidden;
      save();
      return reload();
    case 'licenses': {
      const parts = await Promise.all(
        ['Inter', 'Lucide', 'WebView2', 'NOTICE'].map((n) =>
          fetch('/licenses/' + n + '.txt').then((r) => r.text()),
        ),
      );
      return modal('Лицензии', `<pre class="license">${esc(parts.join('\n\n'))}</pre>`);
    }
    case 'wall':
      if (k === 'custom') {
        $('#upload').click();
        return;
      }
      return wall(k);
    case 'forget':
      return ask('Очистить недавние', 'Убрать историю из Glass Explorer? Файлы останутся на диске.', () => {
        opened = [];
        save();
        reload();
      });
    case 'pin':
      if (!o) return;
      favs = favs.includes(o.path) ? favs.filter((p) => p !== o.path) : [o.path, ...favs];
      save();
      note(favs.includes(o.path) ? 'Добавлено в избранное' : 'Удалено из избранного');
      if (loc === '@fav') await reload();
      break;
    case 'open':
      return openItem(o);
    case 'preview':
      return preview(o);
    case 'new':
    case 'create':
    case 'rename':
      return nameDialog(a === 'new' ? 'mkdir' : a);
    case 'cut':
    case 'copy':
      if (!paths.length || selection().some((o) => o.drive)) return;
      await call('clipboard', { name: a, paths });
      note(a === 'cut' ? 'Выбрано для перемещения' : 'Скопировано в буфер обмена');
      break;
    case 'paste':
      if (!physical() || term) return note('Сначала откройте папку назначения.');
      const clip = await call('paste');
      return operate(clip.cut ? 'move' : 'copy', clip.paths, loc);
    case 'delete':
      if (paths.length && !selection().some((o) => o.drive)) return operate('delete', paths);
      break;
    case 'close':
    case 'min':
    case 'max':
      return call(a);
  }
}
function dispatch(a, k, el) {
  return execute(a, k, el).catch(report);
}
let dragStart = null,
  dragged = false;
document.addEventListener('pointerdown', (e) => {
  if (e.button || dlg.open) return;
  dragged = false;
  const el = e.target.closest('[data-i]'),
    handle = e.target.closest('.resize');
  if (handle) return void call('resize', { name: handle.dataset.edge });
  if (el) dragStart = { x: e.clientX, y: e.clientY, i: +el.dataset.i };
  else if (e.target.closest('header') && !e.target.closest('label,button,input')) {
    if (e.detail === 2) call('max');
    else call('moveWindow');
  }
});
document.addEventListener('pointermove', (e) => {
  if (!dragStart || !(e.buttons & 1) || Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 8)
    return;
  const i = dragStart.i;
  dragStart = null;
  dragged = true;
  if (!selected.has(i)) choose(i);
  if (!selection().some((o) => o.drive)) call('drag', { paths: selectedPaths() }).catch(report);
});
document.addEventListener('pointerup', () => (dragStart = null));
document.addEventListener('pointercancel', () => (dragStart = null));
document.addEventListener('click', (e) => {
  if (dragged) return;
  const el = e.target.closest('[data-a]'),
    row = e.target.closest('[data-i]');
  pop.hidden = true;
  if (row) {
    const i = +row.dataset.i;
    choose(i, e.ctrlKey, e.shiftKey);
    if (!e.ctrlKey && !e.shiftKey) openItem(rows[i]);
  } else if (el) {
    const [action, key] = el.dataset.a.split(':');
    dispatch(action, key, el);
  } else if (e.target.closest('main')) {
    selected.clear();
    syncSelection();
  }
  if (e.target === dlg) {
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
  }
});
document.addEventListener('contextmenu', (e) => {
  if (dlg.open || e.target.matches('input')) return;
  e.preventDefault();
  const el = e.target.closest('[data-i]');
  if (el) {
    let i = +el.dataset.i;
    if (!selected.has(i)) choose(i);
    if (e.shiftKey) return dispatch('system');
  } else {
    selected.clear();
    syncSelection();
  }
  context(e.clientX, e.clientY);
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.type === 'search') {
    term = t.value;
    clearTimeout(searchTimer);
    generation++;
    call('cancel');
    searchTimer = setTimeout(() => {
      limit = 200;
      main.scrollTop = 0;
      selected.clear();
      reload();
    }, 260);
  }
  if (t.dataset.pref) {
    const k = t.dataset.pref;
    prefs[k] = t.type === 'checkbox' ? t.checked : +t.value;
    if (t.type === 'range') {
      t.previousElementSibling.textContent = t.value + t.dataset.unit;
      t.style.setProperty('--value', ((t.value - t.min) * 100) / (t.max - t.min) + '%');
    }
    setLook();
    if (k === 'hidden') reload();
  }
});
dlg.addEventListener('close', () => {
  if (needsRefresh && !term) reload();
});
document.addEventListener('keydown', (e) => {
  if (dlg.open) return;
  const key = e.code;
  if (key === 'Escape') {
    if (!pop.hidden) {
      pop.hidden = true;
      return;
    }
    if (term) {
      dispatch('clear');
      return;
    }
    if (e.target.tagName === 'INPUT') {
      e.target.blur();
      return;
    }
    selected.clear();
    syncSelection();
    return;
  }
  if (!pop.hidden && ['ArrowDown', 'ArrowUp'].includes(key)) {
    e.preventDefault();
    const list = [...pop.querySelectorAll('button')];
    list[(list.indexOf(e.target) + (key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus();
    return;
  }
  if (e.ctrlKey && key === 'KeyF') {
    e.preventDefault();
    $('.search input').focus();
    $('.search input').select();
    return;
  }
  if ((e.ctrlKey && key === 'KeyL') || (e.altKey && key === 'KeyD')) {
    e.preventDefault();
    address();
    return;
  }
  if (e.target.tagName === 'INPUT') return;
  let row = e.target.closest('[data-i]');
  if (row && !selected.has(+row.dataset.i) && ['Space', 'F2', 'F10', 'ContextMenu', 'Delete'].includes(key))
    choose(+row.dataset.i);
  const op = e.altKey
    ? { ArrowLeft: 'back', ArrowRight: 'forward', ArrowUp: 'up', Enter: 'props' }[key]
    : e.ctrlKey
      ? { KeyX: 'cut', KeyC: 'copy', KeyV: 'paste', KeyA: 'select', KeyN: e.shiftKey ? 'new' : null }[key]
      : {
          F5: 'refresh',
          F1: 'help',
          F2: 'rename',
          F10: e.shiftKey ? 'system' : null,
          ContextMenu: 'system',
          Delete: 'delete',
          Space: row ? 'preview' : null,
          Backspace: 'back',
        }[key];
  if (!op) return;
  e.preventDefault();
  pop.hidden = true;
  if (op === 'select') {
    selected = new Set(rows.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0));
    syncSelection();
    return;
  }
  dispatch(op);
});
document.addEventListener('mousedown', (e) => {
  if (e.button === 3 || e.button === 4) {
    e.preventDefault();
    dispatch(e.button === 3 ? 'back' : 'forward');
  }
});
window.addEventListener('resize', () => {
  pop.hidden = true;
});
async function start() {
  for (let n of [2, 3, 6, 8])
    app.insertAdjacentHTML('beforeend', `<div class="resize r${n}" data-edge="${n}"></div>`);
  setLook();
  wall();
  main.innerHTML = '<div class="loading">Открываем диски…</div>';
  const init = await call('init');
  folders = init.folders;
  liveEnabled = init.liveEnabled;
  activeWindow = init.active;
  syncLive();
  body.classList.toggle('max', init.max);
  await go(init.initial);
  if (init.showSettings) settings();
}
const started = start().catch((err) => {
  main.textContent = err.message;
  drawBar();
  throw err;
});
