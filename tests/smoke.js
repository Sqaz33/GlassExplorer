(async () => {
  let phase = 'init';
  function assert(v, label) {
    if (!v) throw Error(label);
  }
  function done(name) {
    chrome.webview.postMessage({ action: 'smokeend', name });
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    await started;
    assert(folders.length === 6 && vols.length > 0, 'Missing drives or folders');
    assert($('.drive'), 'No drive UI');
    for (let i = 0; i < 60 && !body.classList.contains('rendered'); i++) await sleep(100);
    assert(body.classList.contains('rendered'), 'Graphics did not start');
    assert(!canvas.dataset.error, 'Lens error');
    await sleep(220);
    let root = await call('smokeready');
    phase = 'sample';
    const real = vols;
    vols = [
      {
        path: 'C:\\',
        name: 'Система (C:)',
        system: true,
        dir: true,
        drive: true,
        size: 512 * 2 ** 30,
        free: 186 * 2 ** 30,
      },
      {
        path: 'D:\\',
        name: 'Данные (D:)',
        dir: true,
        drive: true,
        size: 1024 * 2 ** 30,
        free: 638 * 2 ** 30,
      },
    ];
    recent = ['Форма и свет.pptx', 'Бюджет поездки.xlsx', 'Путеводитель.pdf'].map((name, i) => ({
      name,
      path: 'D:\\Документы\\' + name,
      kind: name.split('.')[1].toUpperCase(),
      time: Date.now() - i * 3600000,
      size: [5025482, 82718, 2679048][i],
    }));
    render();
    await sleep(500);
    assert(document.querySelectorAll('.drive').length === 2, 'Two-drive layout');
    await call('picture');
    vols = real;
    recent = [];
    phase = 'fixture';
    await go(root);
    assert(loc === root, 'Cannot navigate');
    assert(
      items.some((o) => o.name === 'example.txt'),
      'Missing fixture',
    );
    phase = 'thumbnail';
    const preview = await call('thumb', { path: root + '\\thumbnail.png' });
    assert(preview?.startsWith('data:image/png'), 'Thumbnail');
    phase = 'create';
    const work = root + '\\Тест папка',
      entry = work + '\\Первый.txt',
      copy = root + '\\Первый.txt';
    await call('mkdir', { path: root, name: 'Тест папка' });
    await go(work);
    assert(loc === work, 'Cannot enter folder');
    await call('create', { path: work, name: 'Первый.txt' });
    await reload();
    assert(
      items.some((o) => o.path === entry),
      'New item missing',
    );
    phase = 'copy';
    await call('copy', { paths: [entry], path: root });
    phase = 'rename';
    await call('rename', { paths: [copy], name: 'Второй.txt' });
    phase = 'move';
    await call('move', { paths: [root + '\\Второй.txt'], path: work });
    await reload();
    assert(items.length === 2, 'Move failed');
    phase = 'search';
    await go(root);
    term = 'Второй';
    await reload();
    assert(items.length === 1 && items[0].name === 'Второй.txt', 'Search failed');
    phase = 'selection';
    await go(work);
    choose(0);
    choose(1, true);
    assert(selected.size === 2, 'Multiselect');
    await execute('mode', '1');
    assert($('.tile'), 'Tile view');
    await execute('mode', '2');
    assert($('.row'), 'Row view');
    await execute('back');
    assert(loc === root, 'Back');
    await execute('forward');
    assert(loc === work, 'Forward');
    phase = 'invalid name';
    let denied = false;
    try {
      await call('mkdir', { path: root, name: '..\\outside' });
    } catch {
      denied = true;
    }
    assert(denied, 'Invalid name accepted');
    phase = 'settings';
    settings();
    assert($('#upload'), 'Settings');
    dlg.close();
    phase = 'isolation';
    assert(!(await fetch('/unlisted.txt').then((r) => r.ok)), 'Unexpected resource');
    await sleep(250);
    done('PASS');
  } catch (e) {
    done(phase + ' ' + e.message + ' ' + e.stack);
  }
})();
