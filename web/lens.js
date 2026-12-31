let offsetX = 0,
  offsetY = 0;
let raf = 0,
  sceneImg = null,
  renderer,
  updateTex = false,
  canvas = $('#optics'),
  px = -400,
  py = -400;
function setWall(img = null) {
  sceneImg = img;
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
 uniform bool hasImage;
 float bell(float v){return exp(-v*v);}
 void main(){
 vec2 rel=pos-rect.xy, q=abs(rel)-rect.zw+radius;
 float d=radius-(length(max(q,0.))+min(max(q.x,q.y),0.));
 if(d<0.) discard;
 vec2 norm=sign(rel)*(max(q.x,q.y)>0.?normalize(max(q,vec2(.0001))):(q.x>q.y?vec2(1.,0.):vec2(0.,1.)));
 // A circular bevel bends rays most at the silhouette. Use a second,
 // reflected ray on the lip, with dispersion across its steepest part.
 float t=clamp(1.-d/thickness,0.,1.);
 float slope=t*t*(3.-2.*t);
 float angle=asin(min(.999,slope));
 float ref=sin(angle-asin(slope/1.49));
 vec2 shift=norm*thickness*ref*(hasImage?3.4:8.5)*bend;
 vec2 uv=(pos-shift)/size;
 if(hasImage) uv=(uv-.5)*.91+.5+pan;
 vec2 split=norm*slope*bend*2.25/size;
 vec3 img=vec3(texture(sharpTex,uv+split).r,texture(sharpTex,uv).g,texture(sharpTex,uv-split).b);
 vec3 frost=texture(fogTex,uv).rgb;
 vec3 surface=mix(frost,img,slope*bend);
 vec3 col=mix(surface,vec3(.012),trans);
 col+=vec3(.046)*level;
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
 vec3 reflection=texture(sharpTex,clamp((pos+norm*thickness*1.6)/size,0.,1.)).rgb;
 col+=bend*slope*(reflection*.47-col*.3);
 if(!hasImage) col+=max(img-frost,vec3(0.))*slope*bend*.67;
 col+=shine*(vec3(1.)*
   (lip*(.14+.68*spot+.49*wave)+hot*(.03+.34*spot+.6*flash))+
   vec3(.79)*(fresnel*(.09+.19*wave+.2*flash)+caustic*bend*(.01+.28*spot+.065*wave+.32*flash)));
 col+=shine*pointer*vec3(.084)*(.68+level);
 // The local reflection map includes drive icons. Use only their
 // luminance on clear glass. Only explicit wallpapers supply colour.
 if(!hasImage) col=vec3(dot(col,vec3(.2126,.7152,.0722)));
 float alpha=opacity+(1.-opacity)*clamp(shine*(lip+.64*hot+.25*caustic*bend),0.,1.);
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
  // Never read pixels from the desktop or other applications.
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
    ctx.fillStyle = '#303030';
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
  return (tex) => {
    if (tex) upload();
    if (!sceneImg) localLight();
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
  });
  canvas.addEventListener('webglcontextrestored', () => {
    renderer = null;
    body.classList.remove('plain');
    refreshLight(true);
  });
}
