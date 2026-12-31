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
    phase = 'no wallpaper';
    assert(
      prefs.wall === 'none' && !sceneImg && body.classList.contains('no-wall'),
      'Expected no wallpaper by default',
    );
    assert(wallpaperMode('default') === 'none', 'Beta 1 migration failed');
    assert(
      wallpaperMode('builtin') === 'builtin' &&
        wallpaperMode('custom') === 'custom' &&
        wallpaperMode('windows') === 'windows',
      'Explicit choice was lost',
    );
    assert(
      !performance.getEntriesByType('resource').some((r) => r.name.endsWith('night.webp')),
      'Default loaded the built-in wallpaper',
    );
    await call('picture');
    settings();
    assert(
      $('#wallBlur').hidden && $('[data-wall="none"]').getAttribute('aria-pressed') === 'true',
      'Wallpaper controls out of sync',
    );
    await sleep(220);
    assert($('#liveHint').hidden,'Unexpected lens caption');
    await call('picture', { name: 'settings' });
    phase = 'glass controls';
    function adjust(key, value) {
      const input = dlg.querySelector('[data-pref="' + key + '"]');
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      assert(saved('prefs', {})[key] === value, 'Cannot save ' + key);
    }
    const before = canvas.toDataURL();
    adjust('edge', 0);
    adjust('shine', 0);
    await sleep(150);
    assert(body.classList.contains('plain') || before !== canvas.toDataURL(), 'No shader change');
    phase = 'transparency';
    if (!body.classList.contains('plain')) {
      const gl = canvas.getContext('webgl2');
      const pixel = (x, y) => {
        const color = new Uint8Array(4);
        gl.readPixels(
          Math.floor((x * canvas.width) / innerWidth),
          canvas.height - 1 - Math.floor((y * canvas.height) / innerHeight),
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          color,
        );
        assert(color[0] === color[1] && color[1] === color[2], 'Tinted clear glass');
        return color[3];
      };
      const pane = $('.panel').getBoundingClientRect();
      const nav = rail.getBoundingClientRect();
      const card = $('.drive').getBoundingClientRect();
      const panelAlpha = () => pixel(pane.left + 90, pane.top + 80);
      const railAlpha = () => pixel(nav.left + nav.width / 2, nav.top + nav.height / 2);
      const cardAlpha = () => pixel(card.left + card.width / 2, card.top + card.height / 2);
      assert(
        pixel(0, 0) === 0 &&
          pixel(pane.left + 2, pane.top + 2) === 0 &&
          pixel((nav.right + pane.left) / 2, nav.top + 60) === 0,
        'Nonempty pixels outside the panes',
      );
      adjust('transparency', 100);
      adjust('controls', 0);
      await sleep(180);
      assert(
        panelAlpha() === 0 && railAlpha() === 255 && cardAlpha() === 255,
        'Clear window + opaque controls',
      );
      adjust('transparency', 0);
      adjust('controls', 100);
      await sleep(180);
      assert(
        panelAlpha() === 255 && railAlpha() === 0 && cardAlpha() === 255,
        'Controls punched through panel',
      );
      adjust('transparency', 50);
      await sleep(180);
      assert(Math.abs(panelAlpha() - 128) <= 1 && panelAlpha() === cardAlpha(), 'Half transparent panel');
      adjust('transparency', 100);
      await sleep(180);
      assert(panelAlpha() === 0 && cardAlpha() === 0 && railAlpha() === 0, 'Glass still opaque');
    }
    $('[data-a="resetGlass"]').click();
    await sleep(200);
    assert(
      prefs.transparency === glassDefaults.transparency &&
        prefs.controls === glassDefaults.controls &&
        prefs.edge === glassDefaults.edge &&
        prefs.shine === glassDefaults.shine &&
        prefs.wall === 'none',
      'Glass reset',
    );
    phase = 'live grid';
    assert(!liveEnabled && !liveFrame && !(await call('frame')), 'Capture must be opt-in');
    if (!body.classList.contains('plain')) {
      dlg.close();
      testFrame = true;
      assert(await call('grid'), 'Cannot share a test frame');
      await sleep(350);
      assert(liveFrame && !canvas.dataset.error, 'Missing live frame ' + canvas.dataset.error);
      await call('picture', { name: 'grid' });
      const gl = canvas.getContext('webgl2');
      const pane = $('.panel').getBoundingClientRect();
      const y = Math.floor(canvas.height * 0.41);
      const readEdge = () => {
        const line = new Uint8Array(4 * 20);
        gl.readPixels(
          Math.floor((pane.x * canvas.width) / innerWidth),
          y,
          20,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          line,
        );
        return line;
      };
      prefs.shine = 0;
      prefs.softness = 0;
      prefs.transparency = 0;
      refreshLight();
      await sleep(150);
      const curved = readEdge();
      prefs.edge = 0;
      refreshLight();
      await sleep(150);
      const flat = readEdge();
      assert(
        curved.some((v, i) => Math.abs(v - flat[i]) > 50),
        'Edge does not displace pixels',
      );
      phase = 'live blur and motion';
      // Compare a flat patch against the same physical screen pixels after
      // moving the native window. No desktop capture is used for this test.
      const sampleY =
        canvas.height -
        1 -
        Math.floor(
          ((Math.floor((innerHeight * devicePixelRatio * 0.53) / 44) * 44 + 21) * canvas.height) /
            (innerHeight * devicePixelRatio),
        );
      function row() {
        const line = new Uint8Array(224 * 4);
        gl.readPixels(Math.floor(canvas.width * 0.41), sampleY, 224, 1, gl.RGBA, gl.UNSIGNED_BYTE, line);
        return line;
      }
      const contrast = (line) => {
        const red = line.filter((_, i) => i % 4 === 0);
        return Math.max(...red) - Math.min(...red);
      };
      const next = () => new Promise((resolve) => requestAnimationFrame(resolve));
      prefs.transparency = 85;
      prefs.shine = 0;
      refreshLight();
      await next();
      const sharp = row();
      prefs.softness = 12;
      refreshLight();
      await next();
      const blurred = row();
      assert(
        blurred.every((v, i) => i % 4 !== 3 || v === 255),
        'Sharp desktop leaking through',
      );
      assert(contrast(sharp) > 80 && contrast(blurred) < contrast(sharp) * 0.45, 'Background remains sharp');
      prefs.softness = 8;
      refreshLight();
      await next();
      const base = row();
      const timings = [];
      for (let i = 0; i < 12; i++) {
        const was = windowX;
        await call('motion', { name: i % 2 ? 'back' : i === 0 ? 'start' : 'step' });
        for (let n = 0; n < 40 && windowX === was; n++) await next();
        assert(windowX !== was, 'Window position not delivered');
        await next();
        const moved = row();
        const dx = Math.round(((windowX - sourceX) * canvas.width) / (devicePixelRatio * innerWidth));
        const ms = await call('elapsed');
        timings.push(+ms.toFixed(2));
        for (let p = 48; p < 160; p++)
          assert(
            Math.abs(moved[p * 4] - base[(p + dx) * 4]) <= 6,
            'Texture followed window instead of screen',
          );
      }
      await call('metrics', {
        name: JSON.stringify({ sharp: contrast(sharp), blurred: contrast(blurred), timings }),
      });
      testFrame = false;
      dropFrame();
      Object.assign(prefs, glassDefaults);
      setLook();
      settings();
    }
    phase = 'wallpaper';
    $('[data-wall="builtin"]').click();
    for (let i = 0; i < 60 && !sceneImg; i++) await sleep(50);
    assert(
      sceneImg && !$('#wallBlur').hidden && prefs.wall === 'builtin' && dlg.open,
      'Cannot enable wallpaper',
    );
    await sleep(250);
    await call('picture', { name: 'with-wall' });
    $('[data-wall="none"]').click();
    assert(
      !sceneImg &&
        !body.style.getPropertyValue('--wall') &&
        $('#wallBlur').hidden &&
        saved('prefs', {}).wall === 'none',
      'Failed to remove wallpaper',
    );
    const delayed = wall('builtin');
    await wall('none');
    await delayed;
    assert(!sceneImg && prefs.wall === 'none', 'Slow wallpaper replaced no wallpaper');
    dlg.close();
    await sleep(280);
    await call('picture', { name: 'cleared' });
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
