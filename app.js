/* استوديو الرسم — محرك الرسم */
(function () {
  'use strict';

  /* ---------------- DOM ---------------- */
  var app = document.getElementById('app');
  var view = document.getElementById('view');
  var vctx = view.getContext('2d');
  var canvasArea = document.getElementById('canvasArea');
  var panel = document.getElementById('panel');
  var toastEl = document.getElementById('toast');
  var cursorEl = document.getElementById('brushCursor');
  var zoomLabel = document.getElementById('zoomLabel');
  var layersListEl = document.getElementById('layersList');
  var docTitleEl = document.getElementById('docTitle');

  /* ---------------- document model ---------------- */
  var DOC = { w: 1800, h: 1800, bg: '#ffffff' };
  var layers = [];
  var activeId = null;
  var layerSeq = 0;
  var viewState = { scale: 1, rot: 0, panX: 0, panY: 0 };

  var PRESETS = {
    pencil:  { label: 'رصاص',   size: 14,  opacity: 0.92, hardness: 0.80, spacing: 0.06, smoothing: 0.50, pressureSize: 0.8, jitter: 0.06 },
    ink:     { label: 'حبر',    size: 18, opacity: 1.00, hardness: 1.00, spacing: 0.03, smoothing: 0.55, pressureSize: 1.0, jitter: 0 },
    soft:    { label: 'ناعمة',  size: 60, opacity: 0.90, hardness: 0.12, spacing: 0.08, smoothing: 0.40, pressureSize: 0.7, jitter: 0 },
    air:     { label: 'إيربرش', size: 110, opacity: 0.55, hardness: 0.03, spacing: 0.04, smoothing: 0.35, pressureSize: 0.5, jitter: 0, flow: 0.14 },
    bristle: { label: 'زيتية',  size: 40, opacity: 0.95, hardness: 0.65, spacing: 0.09, smoothing: 0.45, pressureSize: 0.8, jitter: 0.55, bristles: 5 },
    marker:  { label: 'ماركر',  size: 34, opacity: 0.45, hardness: 0.90, spacing: 0.05, smoothing: 0.50, pressureSize: 0.2, jitter: 0 },
    water:   { label: 'مائية',  size: 52, opacity: 0.28, hardness: 0.25, spacing: 0.12, smoothing: 0.60, pressureSize: 0.6, jitter: 0.35 },
    tech:    { label: 'راسم',   size: 7,  opacity: 1.00, hardness: 1.00, spacing: 0.02, smoothing: 0.70, pressureSize: 0 }
  };

  var brush = {
    preset: 'pencil',
    size: 14,
    opacity: 0.92,
    hardness: 0.80,
    spacing: 0.06,
    smoothing: 0.50,
    pressureSize: 0.8,
    jitter: 0.06,
    flow: 1,
    bristles: 0,
    color: '#1b1d22'
  };
  var tool = 'brush';

  /* ---------------- helpers ---------------- */
  function uid() { return 'L' + (++layerSeq) + '_' + Math.random().toString(36).slice(2, 7); }

  function newLayerCanvas() {
    var c = document.createElement('canvas');
    c.width = DOC.w;
    c.height = DOC.h;
    return c;
  }

  function makeLayer(name) {
    var c = newLayerCanvas();
    return {
      id: uid(),
      name: name || ('طبقة ' + (layers.length + 1)),
      canvas: c,
      ctx: c.getContext('2d', { willReadFrequently: true }),
      visible: true,
      opacity: 1,
      blend: 'normal'
    };
  }

  function activeLayer() {
    for (var i = 0; i < layers.length; i++) if (layers[i].id === activeId) return layers[i];
    return null;
  }
  function layerById(id) {
    for (var i = 0; i < layers.length; i++) if (layers[i].id === id) return layers[i];
    return null;
  }
  function activeIndex() {
    for (var i = 0; i < layers.length; i++) if (layers[i].id === activeId) return i;
    return -1;
  }

  function blendOp(b) { return b === 'normal' || !b ? 'source-over' : b; }

  function hexToRgb(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  function rgbToHex(r, g, b) {
    function p(n) { n = Math.max(0, Math.min(255, Math.round(n))); return (n < 16 ? '0' : '') + n.toString(16); }
    return '#' + p(r) + p(g) + p(b);
  }
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    var h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return { h: h, s: max ? d / max : 0, v: max };
  }
  function hsvToRgb(h, s, v) {
    var c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
  }

  /* ---------------- render ---------------- */
  var renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(function () { renderQueued = false; render(); });
  }

  function render() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var rect = canvasArea.getBoundingClientRect();
    var W = Math.max(1, Math.round(rect.width));
    var H = Math.max(1, Math.round(rect.height));
    if (view.width !== Math.round(W * dpr) || view.height !== Math.round(H * dpr)) {
      view.width = Math.round(W * dpr);
      view.height = Math.round(H * dpr);
    }
    view.style.width = W + 'px';
    view.style.height = H + 'px';

    vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    vctx.clearRect(0, 0, W, H);
    vctx.fillStyle = '#0b0d11';
    vctx.fillRect(0, 0, W, H);

    vctx.save();
    vctx.translate(W / 2 + viewState.panX, H / 2 + viewState.panY);
    vctx.rotate(viewState.rot);
    vctx.scale(viewState.scale, viewState.scale);
    vctx.translate(-DOC.w / 2, -DOC.h / 2);

    // paper
    vctx.save();
    vctx.shadowColor = 'rgba(0,0,0,.65)';
    vctx.shadowBlur = 24 / viewState.scale;
    vctx.fillStyle = DOC.bg;
    vctx.fillRect(0, 0, DOC.w, DOC.h);
    vctx.restore();

    for (var i = 0; i < layers.length; i++) {
      var L = layers[i];
      if (!L.visible || L.opacity <= 0) continue;
      vctx.globalAlpha = L.opacity;
      vctx.globalCompositeOperation = blendOp(L.blend);
      vctx.drawImage(L.canvas, 0, 0);
    }
    vctx.globalAlpha = 1;
    vctx.globalCompositeOperation = 'source-over';

    // boundary
    vctx.lineWidth = 1 / viewState.scale;
    vctx.strokeStyle = 'rgba(255,255,255,.35)';
    vctx.strokeRect(0, 0, DOC.w, DOC.h);
    vctx.restore();

    updateZoomLabel();
  }

  function updateZoomLabel() {
    if (zoomLabel) zoomLabel.textContent = Math.round(viewState.scale * 100) + '%';
  }

  /* ---------------- view transform ---------------- */
  function toDoc(clientX, clientY) {
    var r = view.getBoundingClientRect();
    var x = clientX - r.left - (r.width / 2 + viewState.panX);
    var y = clientY - r.top - (r.height / 2 + viewState.panY);
    var c = Math.cos(viewState.rot), s = Math.sin(viewState.rot);
    var rx = x * c + y * s;
    var ry = -x * s + y * c;
    return { x: rx / viewState.scale + DOC.w / 2, y: ry / viewState.scale + DOC.h / 2 };
  }

  function fitView() {
    var r = canvasArea.getBoundingClientRect();
    var s = Math.min((r.width - 48) / DOC.w, (r.height - 48) / DOC.h);
    viewState.scale = Math.max(0.02, s);
    viewState.panX = 0;
    viewState.panY = 0;
    viewState.rot = 0;
    render();
  }

  function zoomBy(factor, cx, cy) {
    var before = toDoc(cx == null ? (canvasArea.getBoundingClientRect().left + canvasArea.getBoundingClientRect().width / 2) : cx,
                       cy == null ? (canvasArea.getBoundingClientRect().top + canvasArea.getBoundingClientRect().height / 2) : cy);
    viewState.scale = Math.max(0.02, Math.min(12, viewState.scale * factor));
    var after = toDoc(cx == null ? (canvasArea.getBoundingClientRect().left + canvasArea.getBoundingClientRect().width / 2) : cx,
                      cy == null ? (canvasArea.getBoundingClientRect().top + canvasArea.getBoundingClientRect().height / 2) : cy);
    // keep the point under the cursor fixed
    var dx = (after.x - before.x) * viewState.scale;
    var dy = (after.y - before.y) * viewState.scale;
    var c = Math.cos(viewState.rot), s = Math.sin(viewState.rot);
    viewState.panX += dx * c - dy * s;
    viewState.panY += dx * s + dy * c;
    render();
  }

  /* ---------------- undo / redo ---------------- */
  var undoStack = [];
  var redoStack = [];
  var undoBytes = 0;
  var UNDO_LIMIT_BYTES = 140 * 1024 * 1024;
  var UNDO_LIMIT_STEPS = 60;

  function entryBytes(e) {
    if (e.type === 'pixels') return (e.before ? e.before.data.length : 0) + (e.after ? e.after.data.length : 0);
    return 1024;
  }

  function pushUndo(entry) {
    undoStack.push(entry);
    undoBytes += entryBytes(entry);
    redoStack.length = 0;
    while (undoStack.length > UNDO_LIMIT_STEPS || (undoBytes > UNDO_LIMIT_BYTES && undoStack.length > 1)) {
      undoBytes -= entryBytes(undoStack.shift());
    }
    updateUndoButtons();
  }

  function applyEntry(e, side) {
    if (e.type === 'pixels') {
      var L = layerById(e.layerId);
      if (!L) return;
      var img = side === 'before' ? e.before : e.after;
      if (img) L.ctx.putImageData(img, e.x, e.y);
    } else if (e.type === 'struct') {
      var snap = side === 'before' ? e.before : e.after;
      layers = snap.layers.slice();
      activeId = snap.activeId;
      syncLayersUI();
    }
  }

  function undo() {
    if (!undoStack.length) return;
    var e = undoStack.pop();
    applyEntry(e, 'before');
    redoStack.push(e);
    undoBytes -= entryBytes(e);
    updateUndoButtons();
    render();
    scheduleSave();
    toast('تراجع');
  }

  function redo() {
    if (!redoStack.length) return;
    var e = redoStack.pop();
    applyEntry(e, 'after');
    undoStack.push(e);
    undoBytes += entryBytes(e);
    updateUndoButtons();
    render();
    scheduleSave();
    toast('إعادة');
  }

  function structSnapshot() {
    return { layers: layers.slice(), activeId: activeId };
  }

  /* ---------------- brush engine ---------------- */
  var scratch = null, scratchCtx = null;
  function ensureScratch() {
    if (!scratch || scratch.width !== DOC.w || scratch.height !== DOC.h) {
      scratch = newLayerCanvas();
      scratchCtx = scratch.getContext('2d', { willReadFrequently: true });
    }
  }

  var stroke = null;

  function rgba(color, a) {
    var c = hexToRgb(color);
    return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')';
  }

  function stampDot(ctx, x, y, radius, alpha, hardness, color, angle, squash, erase) {
    if (radius <= 0 || alpha <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    if (squash && squash !== 1) ctx.scale(1, squash);
    if (hardness >= 0.985) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      var inner = Math.max(0, radius * hardness * 0.92);
      var g = ctx.createRadialGradient(0, 0, inner, 0, 0, radius);
      g.addColorStop(0, rgba(color, 1));
      g.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function stampAt(x, y, pressure, tiltX, tiltY, erase) {
    var L = activeLayer();
    if (!L) return;
    var p = pressure == null ? 1 : pressure;
    var radius = (brush.size / 2) * (1 - brush.pressureSize + brush.pressureSize * p);
    var alpha = brush.opacity * (brush.flow < 1 ? brush.flow : 1);
    var angle = 0, squash = 1;
    var tiltMag = Math.hypot(tiltX || 0, tiltY || 0);
    if (tiltMag > 0.05) {
      squash = Math.max(0.25, 1 - tiltMag * 0.9);
      angle = Math.atan2(tiltX || 0, tiltY || 0);
    }
    var ctx = L.ctx;

    if (brush.bristles) {
      for (var b = 0; b < brush.bristles; b++) {
        var off = (b / Math.max(1, brush.bristles - 1) - 0.5) * radius * 1.3;
        var ox = Math.cos(angle + Math.PI / 2) * off;
        var oy = Math.sin(angle + Math.PI / 2) * off;
        stampDot(ctx, x + ox, y + oy, radius * 0.42, alpha, brush.hardness, brush.color, angle, squash, erase);
      }
    } else {
      stampDot(ctx, x, y, radius, alpha, brush.hardness, brush.color, angle, squash, erase);
    }

    if (brush.jitter) {
      var n = Math.random() < 0.5 ? 1 : 2;
      for (var i = 0; i < n; i++) {
        var jr = radius * (0.55 + Math.random() * 0.35);
        var jx = x + (Math.random() - 0.5) * radius * brush.jitter * 2;
        var jy = y + (Math.random() - 0.5) * radius * brush.jitter * 2;
        stampDot(ctx, jx, jy, jr, alpha * 0.28, brush.hardness, brush.color, angle, squash, erase);
      }
    }

    expandBBox(x, y, radius * 1.6 + 2);
  }

  function expandBBox(x, y, pad) {
    if (!stroke) return;
    var b = stroke.bbox;
    var x0 = x - pad, y0 = y - pad, x1 = x + pad, y1 = y + pad;
    if (!b) stroke.bbox = { x0: x0, y0: y0, x1: x1, y1: y1 };
    else {
      if (x0 < b.x0) b.x0 = x0;
      if (y0 < b.y0) b.y0 = y0;
      if (x1 > b.x1) b.x1 = x1;
      if (y1 > b.y1) b.y1 = y1;
    }
  }

  function beginStroke(p, pressure, tiltX, tiltY, erase) {
    var L = activeLayer();
    if (!L) { toast('اختاري طبقة الأول'); return; }
    ensureScratch();
    scratchCtx.clearRect(0, 0, DOC.w, DOC.h);
    scratchCtx.drawImage(L.canvas, 0, 0);
    stroke = {
      layerId: L.id,
      bbox: null,
      last: { x: p.x, y: p.y },
      sx: p.x, sy: p.y,
      dist: 0,
      erase: !!erase
    };
    var step = Math.max(0.6, brush.size * brush.spacing);
    stroke.step = step;
    stampAt(p.x, p.y, pressure, tiltX, tiltY, erase);
    scheduleRender();
  }

  function moveStroke(p, pressure, tiltX, tiltY, erase) {
    if (!stroke) return;
    var sm = Math.min(0.95, Math.max(0, brush.smoothing));
    stroke.sx += (p.x - stroke.sx) * (1 - sm);
    stroke.sy += (p.y - stroke.sy) * (1 - sm);
    var tx = stroke.sx, ty = stroke.sy;
    var lx = stroke.last.x, ly = stroke.last.y;
    var dx = tx - lx, dy = ty - ly;
    var dist = Math.hypot(dx, dy);
    if (dist < stroke.step * 0.4) return;
    var steps = Math.max(1, Math.floor(dist / stroke.step));
    for (var i = 1; i <= steps; i++) {
      var t = i / steps;
      stampAt(lx + dx * t, ly + dy * t, pressure, tiltX, tiltY, erase);
    }
    stroke.last = { x: tx, y: ty };
    scheduleRender();
  }

  function endStroke() {
    if (!stroke) return;
    var L = layerById(stroke.layerId);
    if (L && stroke.bbox) {
      var b = stroke.bbox;
      var x = Math.max(0, Math.floor(b.x0));
      var y = Math.max(0, Math.floor(b.y0));
      var w = Math.min(DOC.w - x, Math.ceil(b.x1 - b.x0) + 2);
      var h = Math.min(DOC.h - y, Math.ceil(b.y1 - b.y0) + 2);
      if (w > 0 && h > 0) {
        var before = scratchCtx.getImageData(x, y, w, h);
        var after = L.ctx.getImageData(x, y, w, h);
        pushUndo({ type: 'pixels', layerId: L.id, x: x, y: y, before: before, after: after });
      }
    }
    stroke = null;
    refreshThumb(activeLayer());
    scheduleSave();
    scheduleRender();
  }

  /* ---------------- pointer input ---------------- */
  var pointers = new Map();
  var gesture = null;
  var drawing = false;

  function pressureOf(ev) {
    if (ev.pointerType === 'pen' && ev.pressure > 0) return ev.pressure;
    if (ev.pointerType === 'pen') return 1;
    return 1;
  }

  function startPinch() {
    var pts = Array.from(pointers.values());
    if (pts.length < 2) return;
    var a = pts[0], b = pts[1];
    gesture = {
      type: 'pinch',
      dist: Math.hypot(b.x - a.x, b.y - a.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      scale: viewState.scale,
      rot: viewState.rot,
      panX: viewState.panX,
      panY: viewState.panY
    };
  }

  canvasArea.addEventListener('pointerdown', function (ev) {
    if (ev.target && ev.target.closest && ev.target.closest('.hud')) return;
    canvasArea.setPointerCapture && canvasArea.setPointerCapture(ev.pointerId);
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (pointers.size === 2) {
      if (drawing) { endStroke(); drawing = false; }
      startPinch();
      return;
    }
    if (pointers.size > 2) return;

    var p = toDoc(ev.clientX, ev.clientY);

    if (tool === 'pan') {
      gesture = { type: 'pan', startX: ev.clientX, startY: ev.clientY, panX: viewState.panX, panY: viewState.panY };
      return;
    }
    if (tool === 'eyedropper') {
      pickColorAt(ev.clientX, ev.clientY);
      return;
    }
    if (p.x < -8 || p.y < -8 || p.x > DOC.w + 8 || p.y > DOC.h + 8) return;

    drawing = true;
    beginStroke(p, pressureOf(ev), ev.tiltX, ev.tiltY, tool === 'eraser');
    hideCursor();
  }, { passive: false });

  canvasArea.addEventListener('pointermove', function (ev) {
    if (!pointers.has(ev.pointerId)) {
      updateCursor(ev);
      return;
    }
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (gesture && gesture.type === 'pinch' && pointers.size >= 2) {
      var pts = Array.from(pointers.values());
      var a = pts[0], b = pts[1];
      var dist = Math.hypot(b.x - a.x, b.y - a.y);
      var angle = Math.atan2(b.y - a.y, b.x - a.x);
      var mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      viewState.scale = Math.max(0.02, Math.min(12, gesture.scale * (dist / Math.max(1, gesture.dist))));
      viewState.rot = gesture.rot + (angle - gesture.angle);
      viewState.panX = gesture.panX + (mid.x - gesture.mid.x);
      viewState.panY = gesture.panY + (mid.y - gesture.mid.y);
      scheduleRender();
      return;
    }
    if (gesture && gesture.type === 'pan') {
      viewState.panX = gesture.panX + (ev.clientX - gesture.startX);
      viewState.panY = gesture.panY + (ev.clientY - gesture.startY);
      scheduleRender();
      return;
    }
    if (drawing) {
      var coalesced = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
      var list = coalesced && coalesced.length ? coalesced : [ev];
      for (var i = 0; i < list.length; i++) {
        var e2 = list[i];
        var p = toDoc(e2.clientX, e2.clientY);
        moveStroke(p, pressureOf(e2), e2.tiltX, e2.tiltY, tool === 'eraser');
      }
    }
    updateCursor(ev);
  }, { passive: false });

  function pointerEnd(ev) {
    pointers.delete(ev.pointerId);
    if (pointers.size < 2 && gesture && gesture.type === 'pinch') gesture = null;
    if (gesture && gesture.type === 'pan' && pointers.size === 0) gesture = null;
    if (drawing) { endStroke(); drawing = false; }
    if (pointers.size === 0) gesture = null;
  }
  canvasArea.addEventListener('pointerup', pointerEnd);
  canvasArea.addEventListener('pointercancel', pointerEnd);
  canvasArea.addEventListener('pointerleave', function (ev) {
    if (!drawing) hideCursor();
  });

  canvasArea.addEventListener('wheel', function (ev) {
    ev.preventDefault();
    zoomBy(ev.deltaY < 0 ? 1.12 : 0.89, ev.clientX, ev.clientY);
  }, { passive: false });

  canvasArea.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* cursor ring */
  function updateCursor(ev) {
    if (ev.pointerType === 'touch') { hideCursor(); return; }
    var r = brush.size * viewState.scale / 2;
    cursorEl.style.display = 'block';
    cursorEl.style.width = (r * 2) + 'px';
    cursorEl.style.height = (r * 2) + 'px';
    var rect = canvasArea.getBoundingClientRect();
    cursorEl.style.left = (ev.clientX - rect.left) + 'px';
    cursorEl.style.top = (ev.clientY - rect.top) + 'px';
  }
  function hideCursor() { cursorEl.style.display = 'none'; }

  /* eyedropper */
  function pickColorAt(clientX, clientY) {
    var r = view.getBoundingClientRect();
    var dpr = view.width / r.width;
    var x = Math.round((clientX - r.left) * dpr);
    var y = Math.round((clientY - r.top) * dpr);
    try {
      var d = vctx.getImageData(x, y, 1, 1).data;
      var hex = rgbToHex(d[0], d[1], d[2]);
      setColor(hex, true);
      toast('اللون: ' + hex);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- UI: toast, undo buttons ---------------- */
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1500);
  }

  var btnUndo = document.getElementById('btnUndo');
  var btnRedo = document.getElementById('btnRedo');
  function updateUndoButtons() {
    if (btnUndo) btnUndo.disabled = undoStack.length === 0;
    if (btnRedo) btnRedo.disabled = redoStack.length === 0;
  }
  btnUndo.addEventListener('click', undo);
  btnRedo.addEventListener('click', redo);

  /* ---------------- layout & tabs ---------------- */
  function setLayout() {
    var compact = window.innerWidth < 900;
    app.dataset.layout = compact ? 'compact' : 'wide';
    if (!compact) panel.classList.remove('open');
  }

  function showTab(name, openPanel) {
    var bodies = document.querySelectorAll('[data-body]');
    for (var i = 0; i < bodies.length; i++) {
      bodies[i].classList.toggle('hidden', bodies[i].dataset.body !== name);
    }
    var tabs = document.querySelectorAll('.ptab[data-tab]');
    for (var j = 0; j < tabs.length; j++) tabs[j].classList.toggle('active', tabs[j].dataset.tab === name);
    var btns = document.querySelectorAll('#tabbar button');
    for (var k = 0; k < btns.length; k++) btns[k].classList.toggle('active', btns[k].dataset.tab === name);
    if (openPanel && app.dataset.layout === 'compact') panel.classList.add('open');
  }

  document.querySelectorAll('.ptab[data-tab]').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.tab, true); });
  });
  document.querySelectorAll('#tabbar button').forEach(function (b) {
    b.addEventListener('click', function () {
      var isOpen = panel.classList.contains('open');
      var sameTab = b.classList.contains('active');
      if (isOpen && sameTab) { panel.classList.remove('open'); return; }
      showTab(b.dataset.tab, true);
    });
  });
  document.getElementById('btnClosePanel').addEventListener('click', function () {
    panel.classList.remove('open');
  });

  /* ---------------- tools ---------------- */
  document.querySelectorAll('.tool[data-tool]').forEach(function (b) {
    b.addEventListener('click', function () {
      tool = b.dataset.tool;
      document.querySelectorAll('.tool[data-tool]').forEach(function (x) {
        x.classList.toggle('active', x === b);
      });
      if (tool === 'eyedropper' || tool === 'pan') hideCursor();
      toast(tool === 'brush' ? 'فرشاة' : tool === 'eraser' ? 'ممحاة' : tool === 'eyedropper' ? 'قطارة' : 'تحريك');
    });
  });

  /* ---------------- brush presets & sliders ---------------- */
  var presetsEl = document.getElementById('presets');
  Object.keys(PRESETS).forEach(function (key) {
    var p = PRESETS[key];
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset' + (key === brush.preset ? ' active' : '');
    b.dataset.preset = key;
    b.textContent = p.label;
    presetsEl.appendChild(b);
  });

  presetsEl.addEventListener('click', function (e) {
    var b = e.target.closest('.preset');
    if (!b) return;
    applyPreset(b.dataset.preset);
  });

  function applyPreset(key) {
    var p = PRESETS[key];
    if (!p) return;
    brush.preset = key;
    brush.size = p.size;
    brush.opacity = p.opacity;
    brush.hardness = p.hardness;
    brush.spacing = p.spacing;
    brush.smoothing = p.smoothing;
    brush.pressureSize = p.pressureSize || 0;
    brush.jitter = p.jitter || 0;
    brush.bristles = p.bristles || 0;
    brush.flow = p.flow || 1;
    document.querySelectorAll('.preset').forEach(function (x) {
      x.classList.toggle('active', x.dataset.preset === key);
    });
    syncBrushSliders();
    if (tool !== 'brush') {
      tool = 'brush';
      document.querySelectorAll('.tool[data-tool]').forEach(function (x) {
        x.classList.toggle('active', x.dataset.tool === 'brush');
      });
    }
  }

  var sizeEl = document.getElementById('size');
  var opacityEl = document.getElementById('opacity');
  var hardnessEl = document.getElementById('hardness');
  var spacingEl = document.getElementById('spacing');
  var smoothingEl = document.getElementById('smoothing');

  function syncBrushSliders() {
    sizeEl.value = String(Math.round(brush.size));
    document.getElementById('sizeOut').textContent = Math.round(brush.size);
    opacityEl.value = String(Math.round(brush.opacity * 100));
    document.getElementById('opacityOut').textContent = Math.round(brush.opacity * 100);
    hardnessEl.value = String(Math.round(brush.hardness * 100));
    document.getElementById('hardnessOut').textContent = Math.round(brush.hardness * 100);
    spacingEl.value = String(Math.round(brush.spacing * 100));
    document.getElementById('spacingOut').textContent = Math.round(brush.spacing * 100);
    smoothingEl.value = String(Math.round(brush.smoothing * 100));
    document.getElementById('smoothingOut').textContent = Math.round(brush.smoothing * 100);
  }

  sizeEl.addEventListener('input', function () {
    brush.size = +sizeEl.value;
    document.getElementById('sizeOut').textContent = sizeEl.value;
  });
  opacityEl.addEventListener('input', function () {
    brush.opacity = +opacityEl.value / 100;
    document.getElementById('opacityOut').textContent = opacityEl.value;
  });
  hardnessEl.addEventListener('input', function () {
    brush.hardness = +hardnessEl.value / 100;
    document.getElementById('hardnessOut').textContent = hardnessEl.value;
  });
  spacingEl.addEventListener('input', function () {
    brush.spacing = +spacingEl.value / 100;
    document.getElementById('spacingOut').textContent = spacingEl.value;
  });
  smoothingEl.addEventListener('input', function () {
    brush.smoothing = +smoothingEl.value / 100;
    document.getElementById('smoothingOut').textContent = smoothingEl.value;
  });

  /* ---------------- colour ---------------- */
  var svCanvas = document.getElementById('svCanvas');
  var svCtx = svCanvas.getContext('2d');
  var svCursor = document.getElementById('svCursor');
  var hueEl = document.getElementById('hue');
  var hexEl = document.getElementById('hexInput');
  var currentSwatch = document.getElementById('currentSwatch');
  var savedEl = document.getElementById('savedSwatches');
  var recentEl = document.getElementById('recentSwatches');

  var colorState = { h: 220, s: 0.04, v: 0.92 };
  var savedColors = loadLS('studio.swatches', ['#1b1d22', '#ff6b6b', '#ffb84d', '#4dd07a', '#5b8cff', '#b06bff', '#2a2f3a', '#ffffff']);
  var recentColors = loadLS('studio.recent', []);

  function loadLS(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key));
      return Array.isArray(v) ? v : fallback;
    } catch (e) { return fallback; }
  }
  function saveLS(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function drawSV() {
    var w = svCanvas.width, h = svCanvas.height;
    svCtx.clearRect(0, 0, w, h);
    var base = hsvToRgb(colorState.h, 1, 1);
    svCtx.fillStyle = rgbToHex(base.r, base.g, base.b);
    svCtx.fillRect(0, 0, w, h);
    var gw = svCtx.createLinearGradient(0, 0, w, 0);
    gw.addColorStop(0, 'rgba(255,255,255,1)');
    gw.addColorStop(1, 'rgba(255,255,255,0)');
    svCtx.fillStyle = gw;
    svCtx.fillRect(0, 0, w, h);
    var gb = svCtx.createLinearGradient(0, 0, 0, h);
    gb.addColorStop(0, 'rgba(0,0,0,0)');
    gb.addColorStop(1, 'rgba(0,0,0,1)');
    svCtx.fillStyle = gb;
    svCtx.fillRect(0, 0, w, h);
    positionSVCursor();
  }

  function positionSVCursor() {
    var w = svCanvas.clientWidth || 240, h = svCanvas.clientHeight || 150;
    svCursor.style.left = (colorState.s * w) + 'px';
    svCursor.style.top = ((1 - colorState.v) * h) + 'px';
  }

  function svFromEvent(ev) {
    var r = svCanvas.getBoundingClientRect();
    var s = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    var v = 1 - Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
    colorState.s = s;
    colorState.v = v;
    var c = hsvToRgb(colorState.h, s, v);
    applyColorHex(rgbToHex(c.r, c.g, c.b), false);
    positionSVCursor();
  }

  var svDragging = false;
  svCanvas.addEventListener('pointerdown', function (ev) {
    svDragging = true;
    svCanvas.setPointerCapture && svCanvas.setPointerCapture(ev.pointerId);
    svFromEvent(ev);
  });
  svCanvas.addEventListener('pointermove', function (ev) { if (svDragging) svFromEvent(ev); });
  svCanvas.addEventListener('pointerup', function () { svDragging = false; });
  svCanvas.addEventListener('pointercancel', function () { svDragging = false; });

  hueEl.addEventListener('input', function () {
    colorState.h = +hueEl.value;
    var c = hsvToRgb(colorState.h, colorState.s, colorState.v);
    applyColorHex(rgbToHex(c.r, c.g, c.b), false);
    drawSV();
  });

  hexEl.addEventListener('change', function () {
    var v = hexEl.value.trim();
    if (/^#?[0-9a-fA-F]{6}$/.test(v)) setColor(v.charAt(0) === '#' ? v : '#' + v, true);
    else hexEl.value = brush.color;
  });

  function applyColorHex(hex, pushRecent) {
    brush.color = hex;
    currentSwatch.style.background = hex;
    hexEl.value = hex;
    var rgb = hexToRgb(hex);
    var hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    colorState.h = hsv.h;
    hueEl.value = String(Math.round(hsv.h));
    if (pushRecent) {
      recentColors = [hex].concat(recentColors.filter(function (c) { return c.toLowerCase() !== hex.toLowerCase(); })).slice(0, 16);
      saveLS('studio.recent', recentColors);
      renderSwatches();
    }
  }

  function setColor(hex, pushRecent) {
    hex = hex.toLowerCase();
    applyColorHex(hex, !!pushRecent);
    colorState.s = rgbToHsv(hexToRgb(hex).r, hexToRgb(hex).g, hexToRgb(hex).b).s;
    colorState.v = rgbToHsv(hexToRgb(hex).r, hexToRgb(hex).g, hexToRgb(hex).b).v;
    drawSV();
  }

  function renderSwatches() {
    savedEl.innerHTML = '';
    savedColors.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = c;
      b.title = c;
      b.addEventListener('click', function () { setColor(c, true); });
      savedEl.appendChild(b);
    });
    recentEl.innerHTML = '';
    recentColors.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = c;
      b.title = c;
      b.addEventListener('click', function () { setColor(c, true); });
      recentEl.appendChild(b);
    });
  }

  document.getElementById('btnSaveSwatch').addEventListener('click', function () {
    var hex = brush.color.toLowerCase();
    if (savedColors.indexOf(hex) === -1) {
      savedColors.push(hex);
      saveLS('studio.swatches', savedColors);
      renderSwatches();
      toast('اللون اتحفظ');
    } else {
      toast('اللون محفوظ بالفعل');
    }
  });

  document.getElementById('btnEyedrop').addEventListener('click', function () {
    tool = 'eyedropper';
    document.querySelectorAll('.tool[data-tool]').forEach(function (x) {
      x.classList.toggle('active', x.dataset.tool === 'eyedropper');
    });
    toast('دوسي على الرسمة تاخدي اللون');
  });

  /* ---------------- layers UI ---------------- */
  function syncLayersUI() {
    if (!layersListEl) return;
    layersListEl.innerHTML = '';
    for (var i = layers.length - 1; i >= 0; i--) {
      var L = layers[i];
      var row = document.createElement('div');
      row.className = 'layer' + (L.id === activeId ? ' active' : '');
      row.dataset.id = L.id;

      var eye = document.createElement('button');
      eye.type = 'button';
      eye.className = 'eye';
      eye.textContent = L.visible ? '👁' : '—';
      eye.addEventListener('click', function (L2, ev) {
        ev.stopPropagation();
        pushUndo({ type: 'struct', before: structSnapshot(), after: null });
        L2.visible = !L2.visible;
        undoStack[undoStack.length - 1].after = structSnapshot();
        syncLayersUI();
        render();
        scheduleSave();
      }.bind(null, L));

      var thumb = document.createElement('canvas');
      thumb.className = 'thumb';
      thumb.width = 34;
      thumb.height = 34;
      thumb.dataset.thumb = L.id;
      drawThumb(thumb, L);

      var name = document.createElement('div');
      name.className = 'lname';
      name.textContent = L.name;
      name.title = L.name + ' (دوسي مرتين لتغيير الاسم)';
      name.addEventListener('dblclick', function (L2, ev) {
        ev.stopPropagation();
        var nn = window.prompt('اسم الطبقة', L2.name);
        if (nn) {
          pushUndo({ type: 'struct', before: structSnapshot(), after: null });
          L2.name = nn;
          undoStack[undoStack.length - 1].after = structSnapshot();
          syncLayersUI();
          scheduleSave();
        }
      }.bind(null, L));

      var meta = document.createElement('div');
      meta.className = 'lmeta';
      meta.textContent = Math.round(L.opacity * 100) + '%' + (L.blend !== 'normal' ? ' · ' + L.blend : '');

      row.appendChild(eye);
      row.appendChild(thumb);
      row.appendChild(name);
      row.appendChild(meta);
      row.addEventListener('click', function (L2) {
        activeId = L2.id;
        syncLayersUI();
        syncLayerControls();
      }.bind(null, L));
      layersListEl.appendChild(row);
    }
    syncLayerControls();
  }

  function drawThumb(canvasEl, L) {
    var c = canvasEl.getContext('2d');
    c.clearRect(0, 0, 34, 34);
    c.fillStyle = '#0b0d11';
    c.fillRect(0, 0, 34, 34);
    try { c.drawImage(L.canvas, 0, 0, 34, 34); } catch (e) {}
  }

  function refreshThumb(L) {
    if (!L) return;
    var el = layersListEl.querySelector('[data-thumb="' + L.id + '"]');
    if (el) drawThumb(el, L);
  }

  var layerOpacityEl = document.getElementById('layerOpacity');
  var layerOpacityOut = document.getElementById('layerOpacityOut');
  var layerBlendEl = document.getElementById('layerBlend');

  function syncLayerControls() {
    var L = activeLayer();
    if (!L) return;
    layerOpacityEl.value = String(Math.round(L.opacity * 100));
    layerOpacityOut.textContent = String(Math.round(L.opacity * 100));
    layerBlendEl.value = L.blend;
  }

  layerOpacityEl.addEventListener('input', function () {
    var L = activeLayer();
    if (!L) return;
    if (!layerOpacityEl.dataset.dirty) {
      pushUndo({ type: 'struct', before: structSnapshot(), after: null });
      layerOpacityEl.dataset.dirty = '1';
    }
    L.opacity = +layerOpacityEl.value / 100;
    layerOpacityOut.textContent = layerOpacityEl.value;
    undoStack[undoStack.length - 1].after = structSnapshot();
    syncLayersUI();
    render();
    scheduleSave();
  });
  layerOpacityEl.addEventListener('change', function () {
    delete layerOpacityEl.dataset.dirty;
  });

  layerBlendEl.addEventListener('change', function () {
    var L = activeLayer();
    if (!L) return;
    pushUndo({ type: 'struct', before: structSnapshot(), after: null });
    L.blend = layerBlendEl.value;
    undoStack[undoStack.length - 1].after = structSnapshot();
    syncLayersUI();
    render();
    scheduleSave();
  });

  function addLayer() {
    pushUndo({ type: 'struct', before: structSnapshot(), after: null });
    var L = makeLayer('طبقة ' + (layers.length + 1));
    var idx = activeIndex();
    layers.splice(idx + 1, 0, L);
    activeId = L.id;
    undoStack[undoStack.length - 1].after = structSnapshot();
    syncLayersUI();
    render();
    scheduleSave();
    toast('طبقة جديدة');
  }

  function duplicateLayer() {
    var L = activeLayer();
    if (!L) return;
    pushUndo({ type: 'struct', before: structSnapshot(), after: null });
    var c = newLayerCanvas();
    c.getContext('2d').drawImage(L.canvas, 0, 0);
    var copy = {
      id: uid(), name: L.name + ' (نسخة)', canvas: c,
      ctx: c.getContext('2d', { willReadFrequently: true }),
      visible: L.visible, opacity: L.opacity, blend: L.blend
    };
    layers.splice(activeIndex() + 1, 0, copy);
    activeId = copy.id;
    undoStack[undoStack.length - 1].after = structSnapshot();
    syncLayersUI();
    render();
    scheduleSave();
    toast('اتنسخت');
  }

  function moveLayer(dir) {
    var i = activeIndex();
    if (i < 0) return;
    var j = i + dir;
    if (j < 0 || j >= layers.length) return;
    pushUndo({ type: 'struct', before: structSnapshot(), after: null });
    var tmp = layers[i];
    layers[i] = layers[j];
    layers[j] = tmp;
    undoStack[undoStack.length - 1].after = structSnapshot();
    syncLayersUI();
    render();
    scheduleSave();
  }

  function deleteLayer() {
    if (layers.length <= 1) { toast('لازم تفضل طبقة واحدة على الأقل'); return; }
    var i = activeIndex();
    if (i < 0) return;
    pushUndo({ type: 'struct', before: structSnapshot(), after: null });
    layers.splice(i, 1);
    activeId = layers[Math.max(0, i - 1)].id;
    undoStack[undoStack.length - 1].after = structSnapshot();
    syncLayersUI();
    render();
    scheduleSave();
    toast('الطبقة اتمسحت');
  }

  document.getElementById('btnLayerAdd').addEventListener('click', addLayer);
  document.getElementById('btnLayerDup').addEventListener('click', duplicateLayer);
  document.getElementById('btnLayerUp').addEventListener('click', function () { moveLayer(1); });
  document.getElementById('btnLayerDown').addEventListener('click', function () { moveLayer(-1); });
  document.getElementById('btnLayerDel').addEventListener('click', deleteLayer);

  /* ---------------- zoom / pan controls ---------------- */
  document.getElementById('btnZoomIn').addEventListener('click', function () { zoomBy(1.25); });
  document.getElementById('btnZoomOut').addEventListener('click', function () { zoomBy(0.8); });
  document.getElementById('btnFit').addEventListener('click', fitView);
  document.getElementById('btnRotReset').addEventListener('click', function () {
    viewState.rot = 0;
    render();
    toast('اتلغى الدوران');
  });

  /* ---------------- export ---------------- */
  function composite(includeBg) {
    var c = document.createElement('canvas');
    c.width = DOC.w;
    c.height = DOC.h;
    var x = c.getContext('2d');
    if (includeBg) {
      x.fillStyle = DOC.bg;
      x.fillRect(0, 0, DOC.w, DOC.h);
    }
    for (var i = 0; i < layers.length; i++) {
      var L = layers[i];
      if (!L.visible) continue;
      x.globalAlpha = L.opacity;
      x.globalCompositeOperation = blendOp(L.blend);
      x.drawImage(L.canvas, 0, 0);
    }
    return c;
  }

  function exportImage(kind) {
    closeModal();
    var transparent = kind === 'png-transparent';
    var c = composite(!transparent);
    var mime = kind === 'jpg' ? 'image/jpeg' : 'image/png';
    c.toBlob(function (blob) {
      if (!blob) { toast('مش عارفة أصدّر'); return; }
      var stamp = new Date();
      var name = 'art-' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) + '-' + pad(stamp.getHours()) + pad(stamp.getMinutes()) +
        (kind === 'jpg' ? '.jpg' : '.png');
      var file = new File([blob], name, { type: mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: 'الرسمة' }).catch(function () { download(blob, name); });
      } else {
        download(blob, name);
      }
      toast('جاري التصدير…');
    }, mime, kind === 'jpg' ? 0.92 : undefined);
  }

  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 5000);
    toast('اتصدّرت');
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }

  /* ---------------- modal ---------------- */
  var modal = document.getElementById('modal');
  var modalTitle = document.getElementById('modalTitle');
  var modalBody = document.getElementById('modalBody');
  var modalActions = document.getElementById('modalActions');

  function openModal(title, html, actions) {
    modalTitle.textContent = title;
    modalBody.innerHTML = html || '';
    modalBody.style.display = html ? '' : 'none';
    modalActions.innerHTML = '';
    (actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mbtn';
      b.textContent = a.label;
      b.addEventListener('click', a.act);
      modalActions.appendChild(b);
    });
    modal.classList.remove('hidden');
  }
  function closeModal() { modal.classList.add('hidden'); }
  document.getElementById('modalClose').addEventListener('click', closeModal);
  modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });

  document.getElementById('btnExport').addEventListener('click', function () {
    openModal('تصدير', '<p>اختاري صيغة الملف.</p>', [
      { label: 'PNG (خلفية بيضاء)', act: function () { exportImage('png'); } },
      { label: 'JPG (أصغر حجماً)', act: function () { exportImage('jpg'); } },
      { label: 'PNG شفاف (بدون خلفية)', act: function () { exportImage('png-transparent'); } }
    ]);
  });

  document.getElementById('btnMenu').addEventListener('click', function () {
    openModal('القائمة', '', [
      { label: 'لوحة جديدة', act: function () { newCanvasDialog(); } },
      { label: 'صورة مرجعية', act: function () { closeModal(); document.getElementById('refInput').click(); } },
      { label: 'تصدير الرسمة', act: function () { closeModal(); document.getElementById('btnExport').click(); } },
      { label: 'عن الاستوديو', act: function () { about(); } }
    ]);
  });

  function about() {
    openModal('عن الاستوديو',
      '<p>استوديو رسم احترافي: طبقات بأوضاع دمج، فرش بحجم وصلابة وتباعد وتنعيم، ضغط القلم وميله، تكبير وتحريك ودوران بإصبعين، تراجع عميق، وحفظ تلقائي.</p>' +
      '<p>بيشتغل من غير إنترنت بعد التثبيت.</p>');
  }

  function newCanvasDialog() {
    openModal('لوحة جديدة', '<p>المقاس الحالي ' + DOC.w + '×' + DOC.h + '. اللوحة الجديدة هتبدأ فاضية (شغلك الحالي محفوظ لحد ما تعملي لوحة جديدة).</p>', [
      { label: '1600 × 1600', act: function () { newDocument(1600); } },
      { label: '2048 × 2048', act: function () { newDocument(2048); } },
      { label: '1200 × 1200', act: function () { newDocument(1200); } }
    ]);
  }

  function newDocument(size) {
    closeModal();
    DOC.w = size;
    DOC.h = size;
    layers = [makeLayer('طبقة 1')];
    activeId = layers[0].id;
    undoStack = []; redoStack = []; undoBytes = 0;
    updateUndoButtons();
    syncLayersUI();
    fitView();
    scheduleSave();
    toast('لوحة جديدة ' + size + '×' + size);
  }

  /* ---------------- reference image ---------------- */
  document.getElementById('btnRef').addEventListener('click', function () {
    document.getElementById('refInput').click();
  });
  document.getElementById('refInput').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var img = new Image();
    img.onload = function () {
      pushUndo({ type: 'struct', before: structSnapshot(), after: null });
      var L = makeLayer('مرجع');
      var scale = Math.min((DOC.w * 0.9) / img.width, (DOC.h * 0.9) / img.height, 1);
      var w = img.width * scale, h = img.height * scale;
      L.ctx.drawImage(img, (DOC.w - w) / 2, (DOC.h - h) / 2, w, h);
      L.opacity = 0.6;
      layers.push(L);
      activeId = L.id;
      undoStack[undoStack.length - 1].after = structSnapshot();
      syncLayersUI();
      render();
      scheduleSave();
      toast('الصورة اتضافت كطبقة مرجعية');
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(f);
    e.target.value = '';
  });

  /* ---------------- autosave (IndexedDB) ---------------- */
  var DB_NAME = 'studio-db';
  var DB_STORE = 'docs';
  var dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }

  function idbPut(key, val) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(val, key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function idbGet(key) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, 'readonly');
        var r = tx.objectStore(DB_STORE).get(key);
        r.onsuccess = function () { resolve(r.result); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }

  var saveTimer = null;
  var saving = false;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveDoc, 1800);
  }

  function saveDoc() {
    if (saving) { scheduleSave(); return; }
    saving = true;
    var snapshotLayers = layers.slice();
    Promise.all(snapshotLayers.map(function (L) {
      return new Promise(function (resolve) {
        L.canvas.toBlob(function (blob) {
          resolve({ id: L.id, name: L.name, visible: L.visible, opacity: L.opacity, blend: L.blend, blob: blob });
        }, 'image/png');
      });
    })).then(function (out) {
      return idbPut('main', {
        w: DOC.w, h: DOC.h, bg: DOC.bg,
        activeId: activeId,
        layers: out,
        savedAt: Date.now()
      });
    }).then(function () {
      saving = false;
      setSavedLabel();
    }).catch(function () {
      saving = false;
    });
  }

  function setSavedLabel() {
    if (docTitleEl) docTitleEl.textContent = 'محفوظ تلقائياً · ' + DOC.w + '×' + DOC.h;
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') saveDoc();
  });
  window.addEventListener('pagehide', function () { saveDoc(); });

  function restoreDoc() {
    return idbGet('main').then(function (rec) {
      if (!rec || !rec.layers || !rec.layers.length) return false;
      DOC.w = rec.w || DOC.w;
      DOC.h = rec.h || DOC.h;
      DOC.bg = rec.bg || '#ffffff';
      return Promise.all(rec.layers.map(function (r) {
        return new Promise(function (resolve) {
          var L = {
            id: r.id || uid(), name: r.name || 'طبقة',
            canvas: newLayerCanvas(),
            ctx: null, visible: r.visible !== false,
            opacity: typeof r.opacity === 'number' ? r.opacity : 1,
            blend: r.blend || 'normal'
          };
          L.ctx = L.canvas.getContext('2d', { willReadFrequently: true });
          if (!r.blob) { resolve(L); return; }
          var img = new Image();
          img.onload = function () {
            L.ctx.drawImage(img, 0, 0);
            URL.revokeObjectURL(img.src);
            resolve(L);
          };
          img.onerror = function () { resolve(L); };
          img.src = URL.createObjectURL(r.blob);
        });
      })).then(function (ls) {
        layers = ls;
        activeId = rec.activeId && ls.some(function (l) { return l.id === rec.activeId; }) ? rec.activeId : ls[ls.length - 1].id;
        return true;
      });
    }).catch(function () { return false; });
  }

  /* ---------------- PWA ---------------- */
  var deferredPrompt = null;
  var btnInstall = document.getElementById('btnInstall');
  var swReg = null;

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (r) { swReg = r; }).catch(function () {});
    });
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    btnInstall.classList.remove('hidden');
  });
  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    btnInstall.classList.add('hidden');
    toast('اتثبت التطبيق');
  });
  btnInstall.addEventListener('click', function () {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function () {
        deferredPrompt = null;
        btnInstall.classList.add('hidden');
      });
      return;
    }
    openModal('تثبيت التطبيق',
      '<p><b>آيفون / آيباد:</b> من Safari، زر المشاركة ثم «إضافة إلى الشاشة الرئيسية».</p>' +
      '<p><b>أندرويد:</b> من Chrome، ⋮ ثم «تثبيت التطبيق».</p>');
  });

  /* ---------------- diagnostics ---------------- */
  window.__studio = function () {
    var ink = 0;
    try {
      var c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      var x = c.getContext('2d');
      for (var i = 0; i < layers.length; i++) x.drawImage(layers[i].canvas, 0, 0, 64, 64);
      var d = x.getImageData(0, 0, 64, 64).data;
      for (var k = 3; k < d.length; k += 4) if (d[k] > 8) ink++;
    } catch (e) {}
    return {
      doc: { w: DOC.w, h: DOC.h },
      layers: layers.length,
      active: activeId,
      layerInfo: layers.map(function (L) { return { name: L.name, visible: L.visible, opacity: L.opacity, blend: L.blend }; }),
      tool: tool,
      brush: { preset: brush.preset, size: brush.size, opacity: brush.opacity, hardness: brush.hardness, spacing: brush.spacing, smoothing: brush.smoothing },
      color: brush.color,
      undo: undoStack.length,
      redo: redoStack.length,
      view: { scale: +viewState.scale.toFixed(3), rot: +viewState.rot.toFixed(3), panX: Math.round(viewState.panX), panY: Math.round(viewState.panY) },
      inkSamples: ink,
      swController: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
      swRegistered: !!swReg,
      installPromptSeen: !!deferredPrompt,
      installVisible: !btnInstall.classList.contains('hidden'),
      layout: app.dataset.layout
    };
  };


  /* export self-check used by automated verification */
  window.__studioExportCheck = function (transparent) {
    var c = composite(!transparent);
    var d = c.getContext('2d').getImageData(0, 0, 1, 1).data;
    return new Promise(function (resolve) {
      c.toBlob(function (b) {
        resolve(JSON.stringify({ w: c.width, h: c.height, bytes: b ? b.size : 0, corner: [d[0], d[1], d[2], d[3]] }));
      }, transparent ? 'image/png' : 'image/jpeg');
    });
  };

  /* ---------------- boot ---------------- */
  function boot() {
    setLayout();
    applyPreset('pencil');
    setColor('#1b1d22', false);
    renderSwatches();
    showTab('brush', false);

    restoreDoc().then(function (restored) {
      if (!restored) {
        layers = [makeLayer('طبقة 1')];
        activeId = layers[0].id;
      }
      syncLayersUI();
      fitView();
      updateUndoButtons();
      if (restored) {
        setSavedLabel();
        toast('اتفتح شغلك المحفوظ');
      } else {
        setSavedLabel();
      }
      drawSV();
    });
  }

  window.addEventListener('resize', function () {
    setLayout();
    render();
    positionSVCursor();
  });
  window.addEventListener('orientationchange', function () {
    setTimeout(function () { render(); }, 250);
  });

  boot();
})();
