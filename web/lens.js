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
  nativeSurface = false,
  liveFrame = false;
let liveTimer,
  requesting = false,
  liveFailure = false,
  testFrame = false;
// Coordinates are physical screen pixels. Between captures, reproject the
// existing texture immediately instead of dragging it along with the window.
let sourceX = 0,
  sourceY = 0,
  windowX = 0,
  windowY = 0,
  motionUntil = 0;
function moveLens(left, top) {
  windowX = left;
  windowY = top;
  if (!liveFrame) return;
  const now = performance.now();
  if (now >= motionUntil && !requesting && wantLive()) {
    clearTimeout(liveTimer);
    pullFrame();
  }
  motionUntil = now + 140;
  refreshLight();
}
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
  hint.hidden = !liveEnabled || !liveFailure;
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
    const panes = [$('.panel'), rail].flatMap((el) => {
      const r = el.getBoundingClientRect();
      return [
        r.x,
        r.y,
        r.width,
        r.height,
        Math.min(r.width / 2, r.height / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius)),
      ];
    });
    if (!(await call('frame', { panes, blur: prefs.softness * devicePixelRatio })) && wantLive()) {
      liveFailure = true;
      dropFrame();
    }
  } catch {
    liveFailure = true;
    dropFrame();
  } finally {
    requesting = false;
    if (wantLive()) {
      // Only one request in flight. Skip idle throttling while dragging.
      if (!liveFailure && performance.now() < motionUntil) pullFrame();
      else liveTimer = setTimeout(pullFrame, liveFailure ? 1500 : 18);
    }
  }
}
chrome.webview.addEventListener('sharedbufferreceived', (event) => {
  const data = event.getBuffer();
  try {
    if ((!testFrame && !wantLive()) || !renderer) return;
    const { w, h, srcX, srcY, left, top } = event.additionalData;
    nativeSurface = event.additionalData.native;
    sourceX = srcX;
    sourceY = srcY;
    windowX = left;
    windowY = top;
    if (w * h * 4 !== data.byteLength) return;
    const first = !liveFrame;
    liveFrame = true;
    liveFailure = false;
    renderer(updateTex, { w, h, bytes: new Uint8Array(data) });
    updateTex = false;
    refreshLight();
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
 uniform vec2 origin, extent, pixelScale;
 uniform bool shell,nativeLayer;
 // Filter only the captured pixels. A transparent layer over a blurred
 // copy would leak sharp text from the real desktop into every glyph.
 vec3 blurLive(vec2 uv) {
   if(softness<=0.) return textureLod(sharpTex,uv,0.).bgr;
   vec3 blurred=textureLod(fogTex,uv,0.).bgr;
   if(softness<1.) return mix(textureLod(sharpTex,uv,0.).bgr,blurred,softness);
   return blurred;
 }
 float bell(float v){return exp(-v*v);}
 void main(){
 vec2 rel=pos-rect.xy, q=abs(rel)-rect.zw+radius;
 float d=radius-(length(max(q,0.))+min(max(q.x,q.y),0.));
 if(d<0.) discard;
 vec2 registered=(pos*pixelScale+origin)/extent;
 float absorption=trans;
 if(live) {
   // A screen-space sample already contains the transmitted light. Adjust
   // transmission here, keeping the underlying desktop fully covered.
   if(shell) absorption*=opacity*(2.-opacity);
   // With a native backdrop only shading and the refracting lip belong
   // in the WebView. Moving the window no longer waits for a browser frame.
   if(nativeLayer && d>=thickness) {
     float shade=shell?absorption:opacity*trans*.24;
     float glint=shine*exp(-length(mouse-pos)/155.)*.084*(.68+level);
     result=vec4(vec3(glint),shade+(1.-shade)*glint);
     return;
   }
   // Newly exposed strips are outside the previous capture. Do not stretch
   // stale edge texels across them while the next capture is in flight.
   if(any(lessThan(registered,vec2(0.))) || any(greaterThan(registered,vec2(1.)))) {
     result=vec4(0.,0.,0.,shell?absorption:0.);
     return;
   }
   if(d>=thickness) {
     vec3 interior=blurLive(registered)*(1.-absorption);
     interior+=shine*exp(-length(mouse-pos)/155.)*.084*(.68+level);
     float a=shell?1.:opacity;
     result=vec4(clamp(interior,0.,1.)*a,a);
     return;
   }
 }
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
 vec2 uv=live?registered-shift*pixelScale/extent:(pos-shift)/size;
 if(hasImage) uv=(uv-.5)*.91+.5+pan;
 vec2 split=norm*rim*rim*bend*1.6/size;
 vec3 img=vec3(textureLod(sharpTex,uv+split,0.).r,textureLod(sharpTex,uv,0.).g,textureLod(sharpTex,uv-split,0.).b);
 vec3 frost;
 if(live) {
   img=img.bgr;
   frost=blurLive(uv);
 } else frost=texture(fogTex,uv).rgb;
 vec3 surface=mix(frost,img,pow(rim,2.4)*.83*(live ? bend : 1.));
 vec3 col=surface*(1.-absorption*(1.-.52*rim*bend));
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
 vec2 mirror=live?registered+norm*26.*pixelScale/extent:(pos+norm*26.)/size;
 vec3 reflection=textureLod(sharpTex,clamp(mirror,0.,1.),0.).rgb;
 if(live) reflection=reflection.bgr;
 col+=bend*rim*reflection*.25;
 if(!hasImage && !live) col+=max(img-frost,vec3(0.))*slope*bend*.67;
 col+=shine*(vec3(1.)*
   (lip*(.14+.68*spot+.49*wave)+hot*(.03+.34*spot+.6*flash))+
   vec3(.79)*(fresnel*(.09+.19*wave+.2*flash)+caustic*bend*(.01+.28*spot+.065*wave+.32*flash)));
 col+=shine*pointer*vec3(.084)*(.68+level);
 if(!hasImage && !live) col=vec3(dot(col,vec3(.2126,.7152,.0722)));
 float optical=(live || hasImage) ? bend*rim*1.48 : 0.;
 float fill=live && shell ? 1. : opacity;
 float alpha=fill+(1.-fill)*clamp(optical+shine*(lip+.64*hot+.25*caustic*bend),0.,1.);
 // A transparent control reveals the panel beneath it. Keep the thin
 // specular rim independent so the window is still easy to find.
 result=vec4(clamp(col,0.,1.)*alpha,alpha);
 if(live && nativeLayer) {
   float shade=shell?absorption:opacity*trans*.24;
   vec4 layer=vec4(vec3(0.),shade);
   float weight=clamp(bend*rim*1.65+shine*(lip+hot),0.,1.);
   result=mix(layer,vec4(clamp(col,0.,1.),1.),weight);
 }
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
  // Equal-area downsampling followed by a separable Gaussian. Driver
  // mipmaps on odd-sized windows can skip whole stems of desktop text.
  const blurProgram = g.createProgram();
  g.attachShader(
    blurProgram,
    shader(
      g.VERTEX_SHADER,
      `#version 300 es
    void main() {
      gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);
    }`,
    ),
  );
  g.attachShader(
    blurProgram,
    shader(
      g.FRAGMENT_SHADER,
      `#version 300 es
    precision highp float;
    uniform sampler2D source;
    uniform vec2 axis;
    uniform float sigma,scale;
    out vec4 pixel;
    void main() {
      vec2 texel=1./vec2(textureSize(source,0));
      vec2 uv=gl_FragCoord.xy*texel;
      if(scale>0.) {
        uv*=scale;
        if(scale<4.) {pixel=texture(source,uv);return;}
        vec2 d=texel*vec2(1.,-1.);
        pixel=(texture(source,uv+texel)+texture(source,uv-texel)+
               texture(source,uv+d)+texture(source,uv-d))*.25;
        return;
      }
      vec3 sum=texture(source,uv).rgb;
      float total=1.;
      // Adjacent kernel weights share one bilinear lookup.
      for(int i=1;i<=48;i+=2) {
        float a=float(i);
        if(a>ceil(3.*sigma))break;
        vec2 x=vec2(a,a+1.)/sigma;
        vec2 weights=exp(-.5*x*x);
        float weight=weights.x+weights.y;
        vec2 stepUV=texel*axis*(a+weights.y/weight);
        sum+=weight*(texture(source,uv+stepUV).rgb+texture(source,uv-stepUV).rgb);
        total+=2.*weight;
      }
      pixel=vec4(sum/total,1.);
    }`,
    ),
  );
  g.linkProgram(blurProgram);
  if (!g.getProgramParameter(blurProgram, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(blurProgram));
  const intermediate = [g.createTexture(), g.createTexture()];
  const fbo = g.createFramebuffer();
  const axis = g.getUniformLocation(blurProgram, 'axis'),
    sigma = g.getUniformLocation(blurProgram, 'sigma'),
    factor = g.getUniformLocation(blurProgram, 'scale');
  let fogWidth = 0,
    fogHeight = 0,
    lastBlur = -1;
  function filterFrame(radius) {
    lastBlur = radius;
    const scale = radius >= 4 ? 4 : radius >= 2 ? 2 : 1;
    const w = Math.ceil(frameWidth / scale),
      h = Math.ceil(frameHeight / scale);
    g.activeTexture(g.TEXTURE0);
    if (w !== fogWidth || h !== fogHeight) {
      for (const tex of [...intermediate, textures[1]]) {
        g.bindTexture(g.TEXTURE_2D, tex);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
        for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T])
          g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
      }
      fogWidth = w;
      fogHeight = h;
    }
    g.disable(g.BLEND);
    g.useProgram(blurProgram);
    g.bindFramebuffer(g.FRAMEBUFFER, fbo);
    g.viewport(0, 0, w, h);
    g.uniform1f(sigma, Math.max(0.7, (radius * 0.85) / scale));
    function pass(input, output, x, y, downsample) {
      g.bindTexture(g.TEXTURE_2D, input);
      g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, output, 0);
      g.uniform2f(axis, x, y);
      g.uniform1f(factor, downsample);
      g.drawArrays(g.TRIANGLES, 0, 3);
    }
    if (scale > 1) pass(textures[0], intermediate[0], 0, 0, scale);
    pass(scale > 1 ? intermediate[0] : textures[0], intermediate[1], 1, 0, 0);
    pass(intermediate[1], textures[1], 0, 1, 0);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, canvas.width, canvas.height);
    g.bindTexture(g.TEXTURE_2D, textures[0]);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, textures[1]);
    g.enable(g.BLEND);
    g.useProgram(prog);
  }
  let frameWidth = 0,
    frameHeight = 0;
  return (tex, frame) => {
    if (tex) {
      upload();
      if (!liveFrame) {
        frameWidth = 0;
        fogWidth = 0;
      }
    }
    if (frame) {
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, textures[0]);
      if (frameWidth !== frame.w || frameHeight !== frame.h) {
        frameWidth = frame.w;
        frameHeight = frame.h;
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
        for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T])
          g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, frame.w, frame.h, 0, g.RGBA, g.UNSIGNED_BYTE, frame.bytes);
      } else {
        g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, frame.w, frame.h, g.RGBA, g.UNSIGNED_BYTE, frame.bytes);
      }
      lastBlur = -1;
      return; // Coalesce capture, pointer and motion updates into one draw per display frame.
    }
    if (!sceneImg && !liveFrame) localLight();
    const radius = prefs.softness * devicePixelRatio;
    if (liveFrame && radius > 0 && lastBlur !== radius) filterFrame(radius);
    g.uniform1i(u('live'), liveFrame ? 1 : 0);
    g.uniform1i(u('nativeLayer'), nativeSurface ? 1 : 0);
    g.uniform2f(u('origin'), windowX - sourceX, windowY - sourceY);
    g.uniform2f(u('extent'), Math.max(1, frameWidth), Math.max(1, frameHeight));
    g.uniform2f(u('pixelScale'), devicePixelRatio, devicePixelRatio);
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
      g.uniform1i(u('shell'), base || nav ? 1 : 0);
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
