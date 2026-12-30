let offsetX = 0,
  offsetY = 0;
let raf = 0,
  sceneImg = null,
  renderer,
  updateTex = false,
  canvas = $('#optics'),
  px = -400,
  py = -400;
function setWall(src) {
  let img = new Image();
  img.onload = () => {
    sceneImg = img;
    body.style.setProperty('--wall', 'url("' + src + '")');
    refreshLight(true);
  };
  img.src = src;
}
function refreshLight(changed = false) {
  if (changed) updateTex = true;
  if (raf) return;
  raf = (document.hidden ? setTimeout : requestAnimationFrame)(() => {
    raf = 0;
    if (!sceneImg) return;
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
    premultipliedAlpha: false,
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
 uniform float radius,thickness,tone,trans,level;
 void main(){
 vec2 rel=pos-rect.xy, q=abs(rel)-rect.zw+radius;
 float d=radius-(length(max(q,0.))+min(max(q.x,q.y),0.));
 if(d<0.) discard;
 vec2 norm=sign(rel)*(max(q.x,q.y)>0.?normalize(max(q,vec2(.0001))):(q.x>q.y?vec2(1.,0.):vec2(0.,1.)));
 float rim=1.-smoothstep(0.,thickness,d);
 float slope=pow(rim,.68);
 float ref=slope*(1.1-.6*slope*slope);
 vec2 shift=norm*(ref*thickness*2.7+rim*3.);
 vec2 uv=((pos-shift)/size-.5)*.91+.5+pan;
 vec2 split=norm*pow(rim,2.)*1.6/size;
 vec3 img=vec3(texture(sharpTex,uv+split).r,texture(sharpTex,uv).g,texture(sharpTex,uv-split).b);
 vec3 frost=texture(fogTex,uv).rgb;
 vec3 surface=mix(frost,img,pow(rim,2.4)*.83);
 float h=dot(norm,normalize(vec2(-.52,-.86)));
 float light=pow(abs(h),5.)*.8+max(h,0.)*.2;
 float spec=pow(clamp(1.-d/max(1.7,thickness*.18),0.,1.),1.8);
 float inner=exp(-pow((d-thickness*.35)/(thickness*.28),2.));
 float pointer=exp(-length(pos-mouse)/135.);
 vec3 col=mix(surface,vec3(.034,.042,.074)+tone*.93,trans);
 col+=vec3(.025,.038,.06)*(1.-tone)*level;
 col+=texture(sharpTex,(pos+norm*26.)/size).rgb*.25*rim;
 col+=vec3(.92,.97,1.)*((.12+light*.83+pointer*.55)*spec+inner*(.017+.044*light+pointer*.07)+rim*.048*light);
 col+=.022*pointer;
 result=vec4(col,1.);
 }`,
    ),
  );
  g.linkProgram(prog);
  if (!g.getProgramParameter(prog, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(prog));
  g.useProgram(prog);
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
  let cache = {};
  const u = (k) => cache[k] || (cache[k] = uni(k));
  return (tex) => {
    if (tex) upload();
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
      g.uniform1f(u('thickness'), Math.max(1, Math.min(rad, base ? 15 : nav ? 11 : drive ? 10 : 7)));
      g.uniform1f(u('tone'), 0);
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
  new ResizeObserver(() => refreshLight()).observe(app);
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
