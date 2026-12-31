let offsetX = 0,
  offsetY = 0;
let raf = 0,
  sceneImg = null,
  renderer,
  updateTex = false,
  canvas = $('#optics'),
  px = -400,
  py = -400;
let liveEnabled = false,
  activeWindow = false,
  liveFrame = false;
let liveTimer,
  requesting = false,
  liveFailure = false,
  testFrame = false;
function wantLive() {
  return (
    liveEnabled &&
    activeWindow &&
    !document.hidden &&
    prefs.wall === 'none' &&
    !body.classList.contains('plain') &&
    !matchMedia('(prefers-reduced-transparency:reduce)').matches
  );
}
function liveStatus() {
  const hint = $('#liveHint');
  if (!hint) return;
  const text = !liveEnabled
    ? 'Читает область экрана под окном. Кадры не сохраняются и не отправляются.'
    : prefs.wall !== 'none'
      ? 'На паузе. Выберите «Без обоев» для живой линзы.'
      : liveFailure
        ? 'Нет изображения. Используется обычная прозрачность.'
        : !activeWindow
          ? 'Пауза, пока окно неактивно.'
          : liveFrame
            ? 'Работает локально, без записи и отправки кадров.'
            : 'Подключение…';
  if (hint.textContent !== text) hint.textContent = text;
}
function dropFrame() {
  if (liveFrame) {
    liveFrame = false;
    refreshLight(true);
  }
  liveStatus();
}
function syncLive() {
  clearTimeout(liveTimer);
  if (!wantLive()) {
    if (requesting || liveFrame || liveFailure) call('stopLens').catch(report);
    liveFailure = false;
    dropFrame();
    return;
  }
  if (!requesting) liveTimer = setTimeout(pullFrame, 0);
}
async function pullFrame() {
  if (!wantLive() || requesting) return;
  requesting = true;
  try {
    if (!(await call('frame')) && wantLive()) {
      liveFailure = true;
      dropFrame();
    }
  } catch {
    liveFailure = true;
    dropFrame();
  } finally {
    requesting = false;
    if (wantLive()) liveTimer = setTimeout(pullFrame, liveFailure ? 1500 : 44);
  }
}
chrome.webview.addEventListener('sharedbufferreceived', (event) => {
  const data = event.getBuffer();
  try {
    if ((!testFrame && !wantLive()) || !renderer) return;
    const { w, h } = event.additionalData;
    if (w * h * 4 !== data.byteLength) return;
    const first = !liveFrame;
    liveFrame = true;
    liveFailure = false;
    renderer(updateTex, { w, h, bytes: new Uint8Array(data) });
    updateTex = false;
    if (first && !testFrame) call('lensReady').catch(report);
    liveStatus();
  } catch (e) {
    liveFailure = true;
    dropFrame();
    canvas.dataset.error = String(e);
  } finally {
    chrome.webview.releaseBuffer(data);
  }
});
document.addEventListener('visibilitychange', syncLive);
function setWall(img = null) {
  sceneImg = img;
  syncLive();
  body.classList.toggle('no-wall', !img);
  if (img) body.style.setProperty('--wall', 'url("' + img.src + '")');
  else body.style.removeProperty('--wall');
  refreshLight(true);
}
function refreshLight(changed = false) {
  if (changed) updateTex = true;
  if (raf) return;
  raf = (document.hidden ? setTimeout : requestAnimationFrame)(() => {
    raf = 0;
    if (!sceneImg && !body.classList.contains('no-wall')) return;
    try {
      if (!renderer) renderer = lenses();
      if (renderer) {
        renderer(updateTex);
        if (!body.classList.contains('rendered')) body.classList.add('rendered');
      }
      updateTex = false;
    } catch (e) {
      console.warn(e);
      canvas.dataset.error = String(e.stack || e);
      body.classList.add('plain');
      renderer = () => {};
    }
  });
}
function lenses() {
  const g = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
    premultipliedAlpha: true,
  });
  if (!g || matchMedia('(prefers-reduced-transparency:reduce)').matches)
    return () => {
      if (!body.classList.contains('plain')) body.classList.add('plain');
    };
  function shader(type, str) {
    let s = g.createShader(type);
    g.shaderSource(s, str);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(s));
    return s;
  }
  let prog = g.createProgram();
  g.attachShader(
    prog,
    shader(
      g.VERTEX_SHADER,
      `#version 300 es
 precision highp float;
 uniform vec4 rect;uniform vec2 size;
 out vec2 pos;
 void main(){
 vec2 uv=vec2(float(gl_VertexID%2),float(gl_VertexID/2));
 pos=rect.xy+(uv*2.-1.)*(rect.zw+1.);
 gl_Position=vec4((pos/size*2.-1.)*vec2(1.,-1.),0.,1.);
 }`,
    ),
  );
  g.attachShader(
    prog,
    shader(
      g.FRAGMENT_SHADER,
      `#version 300 es
 precision highp float;
 in vec2 pos;
 out vec4 result;
 uniform sampler2D sharpTex;
 uniform sampler2D fogTex;
 uniform vec2 size,mouse,pan;
 uniform vec4 rect;
 uniform float radius,thickness,trans,level,bend,shine,opacity;
 uniform bool hasImage,live;
 uniform float softness;
 float bell(float v){return exp(-v*v);}
 void main(){
 vec2 rel=pos-rect.xy, q=abs(rel)-rect.zw+radius;
 float d=radius-(length(max(q,0.))+min(max(q.x,q.y),0.));
 if(d<0.) discard;
 vec2 norm=sign(rel)*(max(q.x,q.y)>0.?normalize(max(q,vec2(.0001))):(q.x>q.y?vec2(1.,0.):vec2(0.,1.)));
 // The lens profile from Liquid.html. Rays fold back near the outer lip.
 float rim=1.-smoothstep(0.,thickness,d);
 float slope=pow(rim,.68);
 float ref=slope*(1.1-.6*slope*slope);
 vec2 shift=norm*(ref*thickness*2.7+rim*3.)*bend*1.35;
 // Deflect the tangential component too, so crossing lines curl into
 // the corners rather than ending at a straight, glowing border.
 vec2 tangent=rel-norm*dot(rel,norm);
 shift+=tangent/max(rect.zw,vec2(1.))*thickness*rim*bend*1.35;
 vec2 uv=(pos-shift)/size;
 if(hasImage) uv=(uv-.5)*.91+.5+pan;
 vec2 split=norm*rim*rim*bend*1.6/size;
 vec3 img=vec3(textureLod(sharpTex,uv+split,0.).r,textureLod(sharpTex,uv,0.).g,textureLod(sharpTex,uv-split,0.).b);
 vec3 frost;
 if(live) {
   img=img.bgr;
   vec2 stepUV=vec2(softness*.31)/size;
   float lod=log2(max(1.,softness));
   frost=(textureLod(sharpTex,uv+stepUV,lod).bgr+textureLod(sharpTex,uv-stepUV,lod).bgr+
     textureLod(sharpTex,uv+stepUV*vec2(1.,-1.),lod).bgr+textureLod(sharpTex,uv-stepUV*vec2(1.,-1.),lod).bgr)*.25;
 } else frost=texture(fogTex,uv).rgb;
 vec3 surface=mix(frost,img,pow(rim,2.4)*.83);
 vec3 col=surface*(1.-trans*(1.-.52*rim*bend));
 vec2 delta=mouse-pos;
 float pointer=exp(-length(delta)/155.);
 vec2 lightDir=normalize(vec2(-.64,-.83)+delta*.006*pointer);
 float facing=dot(norm,lightDir);
 float spot=pow(abs(facing),6.);
 float phase=dot(pos,vec2(.009,.013))+dot(pan,vec2(13.,8.));
 float wave=.5+.5*cos(phase+facing*3.);
 float fresnel=pow(slope,4.);
 float flash=pow(max(0.,dot(norm,normalize(delta+vec2(.001)))),3.)*pointer;
 float lip=bell(d/.86);
 float hot=bell((d-.85)/1.14);
 float caustic=bell((d/thickness-.36-.13*wave)/.15);
 vec3 reflection=textureLod(sharpTex,clamp((pos+norm*26.)/size,0.,1.),0.).rgb;
 if(live) reflection=reflection.bgr;
 col+=bend*rim*reflection*.25;
 if(!hasImage && !live) col+=max(img-frost,vec3(0.))*slope*bend*.67;
 col+=shine*(vec3(1.)*
   (lip*(.14+.68*spot+.49*wave)+hot*(.03+.34*spot+.6*flash))+
   vec3(.79)*(fresnel*(.09+.19*wave+.2*flash)+caustic*bend*(.01+.28*spot+.065*wave+.32*flash)));
 col+=shine*pointer*vec3(.084)*(.68+level);
 if(!hasImage && !live) col=vec3(dot(col,vec3(.2126,.7152,.0722)));
 float optical=(live || hasImage) ? bend*rim*1.48 : 0.;
 float fill=opacity;
 // Avoid superimposing the undistorted desktop on the refracted edge.
 if(live) fill=1.-pow(1.-opacity,2.);
 float alpha=fill+(1.-fill)*clamp(optical+shine*(lip+.64*hot+.25*caustic*bend),0.,1.);
 // A transparent control reveals the panel beneath it. Keep the thin
 // specular rim independent so the window is still easy to find.
 result=vec4(clamp(col,0.,1.)*alpha,alpha);
 }`,
    ),
  );
  g.linkProgram(prog);
  if (!g.getProgramParameter(prog, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(prog));
  g.useProgram(prog);
  g.enable(g.BLEND);
  g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
  let uni = (k) => g.getUniformLocation(prog, k),
    textures = [g.createTexture(), g.createTexture()];
  g.uniform1i(uni('sharpTex'), 0);
  g.uniform1i(uni('fogTex'), 1);
  let off = document.createElement('canvas'),
    ctx = off.getContext('2d', { alpha: false });
  function upload() {
    let w = innerWidth,
      h = innerHeight,
      r = Math.min(devicePixelRatio, 1.65);
    canvas.width = Math.round(w * r);
    canvas.height = Math.round(h * r);
    g.viewport(0, 0, canvas.width, canvas.height);
    if (!sceneImg) {
      lightKey = '';
      return;
    }
    let fac = Math.max(w / sceneImg.width, h / sceneImg.height),
      sw = sceneImg.width * fac,
      sh = sceneImg.height * fac;
    for (let j = 0; j < 2; j++) {
      let scale = j ? 0.58 : r;
      off.width = Math.round((w + 160) * scale);
      off.height = Math.round((h + 160) * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      let x = (w - sw) / 2 + 80,
        y = (h - sh) / 2 + 80;
      ctx.drawImage(sceneImg, x, y, sw, sh);
      for (let i = 0; i < 2; i++) {
        ctx.drawImage(
          sceneImg,
          0,
          i ? sceneImg.height - 1 : 0,
          sceneImg.width,
          1,
          x,
          i ? y + sh : y - 80,
          sw,
          81,
        );
        ctx.drawImage(
          sceneImg,
          i ? sceneImg.width - 1 : 0,
          0,
          1,
          sceneImg.height,
          i ? x + sw : x - 80,
          y,
          81,
          sh,
        );
      }
      let c = document.createElement('canvas');
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      let c2 = c.getContext('2d');
      if (j && blur) c2.filter = 'blur(' + blur * scale + 'px)';
      c2.drawImage(off, -80 * scale, -80 * scale);
      g.activeTexture(g.TEXTURE0 + j);
      g.bindTexture(g.TEXTURE_2D, textures[j]);
      for (let k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.LINEAR);
      for (let k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, c);
    }
  }
  // Build a low-resolution illumination map from the visible controls.
  // Used only when neither a wallpaper nor a live frame is available.
  let lightKey = '';
  const drives = ['system', 'drive'].map((name) => {
    const img = new Image();
    img.onload = () => {
      lightKey = '';
      refreshLight();
    };
    img.src = '/assets/' + name + '.webp';
    return img;
  });
  function localLight() {
    const details = [];
    for (const el of document.querySelectorAll('.drive .hw, .drive .bar i, .rail .active')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.top > innerHeight || r.bottom < 0) continue;
      const bar = el.matches('.bar i');
      const kind = el.matches('.hw') ? (el.matches('.C') ? 0 : 1) : bar ? 2 : 3;
      details.push([kind, r.x, r.y, r.width, r.height]);
    }
    const key = JSON.stringify(details);
    if (key === lightKey) return;
    lightKey = key;
    off.width = Math.ceil(innerWidth / 3);
    off.height = Math.ceil(innerHeight / 3);
    ctx.scale(off.width / innerWidth, off.height / innerHeight);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    // Only the refracted rays see the crisp silhouettes. Paint the diffuse
    // sampler first so the silhouettes never show through the central pane.
    for (let j = 1; j >= 0; j--) {
      if (!j) {
        for (const [kind, x, y, w, h] of details) {
          if (kind < 2) {
            if (drives[kind].naturalWidth) ctx.drawImage(drives[kind], x, y, w, h);
          } else {
            ctx.fillStyle = kind === 2 ? '#eee' : '#fffc';
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, h / 2);
            ctx.fill();
          }
        }
      }
      g.activeTexture(g.TEXTURE0 + j);
      g.bindTexture(g.TEXTURE_2D, textures[j]);
      for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER])
        g.texParameteri(g.TEXTURE_2D, k, g.LINEAR);
      for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, off);
    }
  }
  let cache = {};
  const u = (k) => cache[k] || (cache[k] = uni(k));
  let frameWidth = 0,
    frameHeight = 0;
  return (tex, frame) => {
    if (tex) {
      upload();
      frameWidth = 0;
    }
    if (frame) {
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, textures[0]);
      if (frameWidth !== frame.w || frameHeight !== frame.h) {
        frameWidth = frame.w;
        frameHeight = frame.h;
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
        for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T])
          g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, frame.w, frame.h, 0, g.RGBA, g.UNSIGNED_BYTE, frame.bytes);
      } else {
        g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, frame.w, frame.h, g.RGBA, g.UNSIGNED_BYTE, frame.bytes);
      }
      g.generateMipmap(g.TEXTURE_2D);
    }
    if (!sceneImg && !liveFrame) localLight();
    g.uniform1i(u('live'), liveFrame ? 1 : 0);
    g.uniform1f(u('softness'), prefs.softness * devicePixelRatio);
    g.uniform1i(u('hasImage'), sceneImg ? 1 : 0);
    g.uniform1f(u('shine'), prefs.shine / 70);
    g.uniform1f(u('bend'), prefs.edge / 100);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);
    if (app.hidden) return;
    g.uniform2f(u('size'), innerWidth, innerHeight);
    g.uniform2f(u('mouse'), px, py);
    g.uniform2f(u('pan'), offsetX, offsetY);
    let elements = [...document.querySelectorAll('.lens')];
    for (let el of elements) {
      let r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      let rad = Math.min(r.height / 2, r.width / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius));
      let base = el === app || el.matches('.panel'),
        nav = el.matches('.rail,.side'),
        drive = el.matches('.drive');
      g.uniform4f(u('rect'), r.x + r.width * 0.5, r.y + r.height * 0.5, r.width * 0.5, r.height * 0.5);
      g.uniform1f(u('radius'), rad);
      g.uniform1f(u('level'), base ? 0 : 1);
      g.uniform1f(u('opacity'), 1 - (base ? prefs.transparency : prefs.controls) / 100);
      const depth = ((base ? 24 : nav ? 16 : drive ? 16 : 10) * prefs.edge) / 100;
      g.uniform1f(u('thickness'), Math.max(1, Math.min(rad, depth)));
      g.uniform1f(
        u('trans'),
        Math.min(0.94, Math.max(0.15, tint / 100 + (nav ? -0.09 : drive ? -0.045 : base ? 0 : 0.025))),
      );
      let clip = el.closest('main');
      if (clip) {
        let c = clip.getBoundingClientRect();
        g.enable(g.SCISSOR_TEST);
        g.scissor(
          Math.floor((c.x * canvas.width) / innerWidth),
          Math.ceil(((innerHeight - c.bottom) * canvas.height) / innerHeight),
          Math.round((c.width * canvas.width) / innerWidth),
          Math.floor((c.height * canvas.height) / innerHeight),
        );
      }
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
      if (clip) g.disable(g.SCISSOR_TEST);
    }
  };
}
{
  new MutationObserver(() => refreshLight()).observe(app, {
    attributes: true,
    childList: true,
    subtree: true,
  });
  new MutationObserver(() => refreshLight()).observe(body, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('pointerleave', () => {
    px = py = -400;
    refreshLight();
  });
  const sizeObserver = new ResizeObserver(() => refreshLight());
  for (const el of [app, $('.rail')]) sizeObserver.observe(el);
  window.addEventListener('resize', () => refreshLight(true));
  document.addEventListener('scroll', () => refreshLight(), true);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    document.addEventListener(
      'pointermove',
      (e) => {
        px = e.clientX;
        py = e.clientY;
        refreshLight();
      },
      { passive: true },
    );
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    body.classList.add('plain');
    syncLive();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    renderer = null;
    body.classList.remove('plain');
    syncLive();
    refreshLight(true);
  });
}
