/*
 * Visor de Resonancia Magnética
 * - Portada con datos del paciente y estudios
 * - Visor con 1 o 2 pantallas, comparación 2023 / 2026
 * - Herramientas: cortes, mover, zoom, brillo/contraste, regla, ángulo,
 *   área, flecha, ubicar (líneas de referencia), rotar, voltear, invertir,
 *   foto, pantalla completa, cine.
 */
(function () {
  'use strict';

  var D = window.ESTUDIOS;
  var CFG = window.CONFIG || {};
  if (!D) { document.body.innerHTML = '<p style="font-size:24px;padding:30px">No se encontraron los datos (data/estudios.js).</p>'; return; }

  // ------------------------------------------------------------------
  // Utilidades
  // ------------------------------------------------------------------
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var MESES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  function partes(iso) { var p = iso.split('-').map(Number); return { a: p[0], m: p[1], d: p[2] }; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function fechaLarga(iso) { var f = partes(iso); var dt = new Date(f.a, f.m - 1, f.d); return cap(DIAS[dt.getDay()]) + ' ' + f.d + ' de ' + MESES[f.m - 1] + ' de ' + f.a; }
  function fechaMedia(iso) { var f = partes(iso); return f.d + ' de ' + MESES[f.m - 1] + ' de ' + f.a; }
  function fechaCorta(iso) { var f = partes(iso); return f.d + ' ' + MESES_C[f.m - 1] + ' ' + f.a; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cruz(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function pad3(n) { return ('00' + n).slice(-3); }
  function leer(clave, def) { try { var v = localStorage.getItem(clave); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function guardar(clave, v) { try { localStorage.setItem(clave, JSON.stringify(v)); } catch (e) { /* sin espacio */ } }
  function descEstudio(s) {
    var t = s.toLowerCase().replace(/^irm\s+/, '').replace(/\bcol\b/, 'columna').replace(/\s*s\/c\b/, ', sin contraste');
    return 'Resonancia magnética de ' + t;
  }
  function nombrePaciente() { return (D.paciente.nombres + ' ' + D.paciente.apellidos).trim(); }

  var COLORES = ['#3b8cff', '#ff9f1a'];
  var RM = D.estudios.filter(function (e) { return e.tipo !== 'rx'; });
  D.estudios.forEach(function (e) {
    var i = RM.indexOf(e);
    e.esRx = e.tipo === 'rx';
    e.color = e.esRx ? '#35d07f' : COLORES[i % 2];
    e.anio = e.fecha.slice(0, 4);
    e.etiqueta = (e.esRx ? 'Rx ' : 'RM ') + e.anio;
    e.numero = i + 1;
    e.totalImagenes = 0;
    e.series.forEach(function (s) {
      s.estudio = e;
      s.cargados = 0;
      e.totalImagenes += s.cortes.length;
      s.cortes.forEach(function (c) { c.datos = null; c.promesa = null; });
    });
  });

  var aviso = (function () {
    var t = null;
    return function (txt, ms) {
      var el = $('#aviso');
      el.textContent = txt;
      el.hidden = false;
      clearTimeout(t);
      t = setTimeout(function () { el.hidden = true; }, ms || 2600);
    };
  })();

  // ------------------------------------------------------------------
  // Carga y descompresión de las imágenes
  // ------------------------------------------------------------------
  var sinDS = typeof DecompressionStream !== 'function';
  function inflar(bytes, tam) {
    if (!sinDS) {
      try {
        var st = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
        return new Response(st).arrayBuffer().then(function (ab) {
          if (ab.byteLength === tam) return new Uint8Array(ab);
          throw new Error('tamaño');
        }).catch(function () { sinDS = true; return window.inflarRaw(bytes.subarray(2), tam); });
      } catch (e) { sinDS = true; }
    }
    return Promise.resolve(window.inflarRaw(bytes.subarray(2), tam));
  }

  function obtenerCorte(s, i) {
    var c = s.cortes[i];
    if (c.datos) return Promise.resolve(c.datos);
    if (c.promesa) return c.promesa;
    var n = s.filas * s.columnas;
    c.promesa = fetch(s.carpeta + pad3(i + 1) + '.bin').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(function (ab) {
      return inflar(new Uint8Array(ab), 2 * n);
    }).then(function (raw) {
      var out = new Int16Array(n), filas = s.filas, cols = s.columnas, k = 0, acc, x, y;
      for (y = 0; y < filas; y++) {
        acc = 0;
        for (x = 0; x < cols; x++, k++) {
          acc = (acc + (raw[k] | (raw[n + k] << 8))) & 0xffff;
          out[k] = acc;
        }
      }
      c.datos = out;
      s.cargados++;
      avisarCarga(s);
      return out;
    }).catch(function (e) {
      c.promesa = null;
      s.error = true;
      avisarCarga(s);
      throw e;
    });
    return c.promesa;
  }

  function cargarSerie(s, centro) {
    if (s.cola) return;
    s.cola = true;
    s.error = false;
    var orden = s.cortes.map(function (_, i) { return i; });
    orden.sort(function (a, b) { return Math.abs(a - centro) - Math.abs(b - centro); });
    var k = 0;
    function trabajador() {
      if (k >= orden.length) return Promise.resolve();
      var i = orden[k++];
      return obtenerCorte(s, i).catch(function () { }).then(trabajador);
    }
    var ps = [];
    for (var w = 0; w < 4; w++) ps.push(trabajador());
    Promise.all(ps).then(function () { if (s.cargados < s.cortes.length) s.cola = false; });
  }

  function avisarCarga(s) {
    app.paneles.forEach(function (p) {
      if (p.serie === s) { p.actualizarProgreso(); p.pedirRender(); }
    });
  }

  // ------------------------------------------------------------------
  // Geometría (coordenadas del paciente, en mm)
  // ------------------------------------------------------------------
  function geom(s, idx) {
    var c = s.cortes[idx], iop = c.iop || s.iop;
    var r = iop.slice(0, 3), cc = iop.slice(3, 6);
    return { pos: c.pos, r: r, c: cc, n: cruz(r, cc) };
  }
  function imgAPac(s, idx, x, y) {
    var g = geom(s, idx), a = (x - 0.5) * s.pixel[1], b = (y - 0.5) * s.pixel[0];
    return [g.pos[0] + g.r[0] * a + g.c[0] * b, g.pos[1] + g.r[1] * a + g.c[1] * b, g.pos[2] + g.r[2] * a + g.c[2] * b];
  }
  function pacAImg(s, idx, P) {
    var g = geom(s, idx), d = sub(P, g.pos);
    return { x: dot(d, g.r) / s.pixel[1] + 0.5, y: dot(d, g.c) / s.pixel[0] + 0.5, dist: dot(d, g.n) };
  }
  function corteMasCercano(s, P) {
    var mejor = 0, md = Infinity;
    for (var k = 0; k < s.cortes.length; k++) {
      var g = geom(s, k), d = Math.abs(dot(sub(P, g.pos), g.n));
      if (d < md) { md = d; mejor = k; }
    }
    return mejor;
  }
  function etiquetaDir(v) {
    var ax = [Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])];
    var i = ax[0] >= ax[1] && ax[0] >= ax[2] ? 0 : ax[1] >= ax[2] ? 1 : 2;
    var pos = v[i] > 0;
    return [pos ? 'IZQ' : 'DER', pos ? 'POST' : 'ANT', pos ? 'SUP' : 'INF'][i];
  }

  // ------------------------------------------------------------------
  // Medidas (guardadas en este equipo)
  // ------------------------------------------------------------------
  var MED = leer('rm-medidas-v1', {});
  function guardarMedidas() { guardar('rm-medidas-v1', MED); }
  function valorMedida(s, m) {
    var psx = s.pixel[1], psy = s.pixel[0], p = m.pts;
    if (s.foto && m.tipo === 'regla') return 'foto: sin escala en mm';
    if (s.foto && m.tipo === 'area') return 'foto: sin escala en cm²';
    if (m.tipo === 'regla') {
      return (Math.hypot((p[1].x - p[0].x) * psx, (p[1].y - p[0].y) * psy)).toFixed(1) + ' mm';
    }
    if (m.tipo === 'angulo') {
      if (p.length < 3) return '';
      var v1 = [(p[0].x - p[1].x) * psx, (p[0].y - p[1].y) * psy], v2 = [(p[2].x - p[1].x) * psx, (p[2].y - p[1].y) * psy];
      var l = Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]);
      if (l === 0) return '';
      return (Math.acos(clamp((v1[0] * v2[0] + v1[1] * v2[1]) / l, -1, 1)) * 180 / Math.PI).toFixed(1) + '°';
    }
    if (m.tipo === 'area') {
      var a = Math.abs(p[1].x - p[0].x) / 2 * psx, b = Math.abs(p[1].y - p[0].y) / 2 * psy;
      return (Math.PI * a * b / 100).toFixed(2) + ' cm²  (' + (2 * a).toFixed(1) + ' × ' + (2 * b).toFixed(1) + ' mm)';
    }
    return '';
  }

  // ------------------------------------------------------------------
  // Estado de la aplicación
  // ------------------------------------------------------------------
  var app = {
    herramienta: 'cortes',
    layout: 1,
    activo: 0,
    sync: true,
    textos: true,
    estudioLista: D.estudios[0],
    paneles: [],
    cine: null,
    punto: null,
    escala: leer('rm-escala', 1)
  };

  function aplicarEscala() {
    document.documentElement.style.setProperty('--escala', app.escala);
    guardar('rm-escala', app.escala);
    setTimeout(function () { app.paneles.forEach(function (p) { p.redimensionar(); }); }, 50);
  }
  function cambiarEscala(d) {
    app.escala = Math.round(clamp(app.escala + d, 0.8, 1.6) * 10) / 10;
    aplicarEscala();
    aviso('Tamaño de letra: ' + Math.round(app.escala * 100) + ' %', 1200);
  }

  // ------------------------------------------------------------------
  // Panel (cada pantalla de imagen)
  // ------------------------------------------------------------------
  function Panel(i) {
    var self = this;
    this.i = i;
    var el = this.el = document.createElement('div');
    el.className = 'panel';
    el.innerHTML =
      '<canvas></canvas>' +
      '<div class="capa">' +
      '<div class="esq ai"></div><div class="esq ad"></div><div class="esq bi"></div><div class="esq bd"></div>' +
      '<div class="ori n"></div><div class="ori s"></div><div class="ori o"></div><div class="ori e"></div>' +
      '<div class="progreso"></div></div>' +
      '<div class="panel-vacio">Elija una serie de la lista<br>para mostrarla aquí</div>';
    this.cv = el.querySelector('canvas');
    this.ctx = this.cv.getContext('2d');
    this.capa = el.querySelector('.capa');
    this.vacio = el.querySelector('.panel-vacio');
    this.prog = el.querySelector('.progreso');
    this.esq = { ai: $('.ai', el), ad: $('.ad', el), bi: $('.bi', el), bd: $('.bd', el) };
    this.ori = { n: $('.ori.n', el), s: $('.ori.s', el), o: $('.ori.o', el), e: $('.ori.e', el) };
    this.img = document.createElement('canvas');
    this.imgCtx = this.img.getContext('2d');
    this.imgClave = '';
    this.serie = null;
    this.idx = 0;
    this.v = { zoom: 1, panX: 0, panY: 0, rot: 0, flip: false };
    this.inv = false;
    this.W = 1; this.H = 1; this.dpr = 1;
    this.punteros = {};
    this.nPunteros = 0;
    this.op = null;
    this.pend = null;
    this.pinch = null;
    this.rueda = 0;
    this.rafId = 0;
    this.mensaje = null;

    var cv = this.cv;
    cv.addEventListener('pointerdown', function (e) { self.alPresionar(e); });
    cv.addEventListener('pointermove', function (e) { self.alMover(e); });
    cv.addEventListener('pointerup', function (e) { self.alSoltar(e); });
    cv.addEventListener('pointercancel', function (e) { self.alSoltar(e, true); });
    cv.addEventListener('wheel', function (e) { self.alRueda(e); }, { passive: false });
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    el.addEventListener('pointerdown', function () { activarPanel(self.i); }, true);
    if (window.ResizeObserver) new ResizeObserver(function () { self.redimensionar(); }).observe(el);
  }

  Panel.prototype.redimensionar = function () {
    var r = this.el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.W = this.cv.clientWidth || r.width;
    this.H = this.cv.clientHeight || r.height;
    var w = Math.round(this.W * this.dpr), h = Math.round(this.H * this.dpr);
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    this.render();
  };

  Panel.prototype.mostrarSerie = function (s, idx) {
    this.detenerOps();
    this.serie = s;
    var n = s.cortes.length;
    this.idx = idx == null ? (s.foto ? 0 : Math.floor((n - 1) / 2)) : clamp(idx, 0, n - 1);
    this.v = { zoom: 1, panX: 0, panY: 0, rot: 0, flip: false };
    this.inv = false;
    this.wc = s.wc; this.ww = s.ww;
    this.imgClave = '';
    this.vacio.hidden = true;
    this.quitarMensaje();
    cargarSerie(s, this.idx);
    this.actualizarProgreso();
    this.pedirRender();
    if (app.paneles[app.activo] === this) actualizarUI();
  };

  Panel.prototype.vaciar = function () {
    this.serie = null;
    this.vacio.hidden = false;
    this.pedirRender();
  };

  Panel.prototype.detenerOps = function () { this.op = null; this.pend = null; this.pinch = null; };

  Panel.prototype.setIdx = function (i, desdeSync) {
    if (!this.serie) return;
    i = clamp(i, 0, this.serie.cortes.length - 1);
    if (i === this.idx) return;
    this.idx = i;
    this.pend = null;
    if (!desdeSync) sincronizarDesde(this);
    this.pedirRender();
    var otro = otroPanel(this);
    if (otro && otro.serie && app.layout === 2) otro.pedirRender();
    if (app.paneles[app.activo] === this) { if (this.serie.foto) actualizarUI(); else actualizarNav(); }
  };

  Panel.prototype.vistaCambiada = function () {
    this.pedirRender();
    if (app.sync && app.layout === 2) {
      var o = otroPanel(this);
      if (o && o.serie && o.serie.plano === this.serie.plano && !this.serie.foto) {
        o.v = { zoom: this.v.zoom, panX: this.v.panX, panY: this.v.panY, rot: this.v.rot, flip: this.v.flip };
        o.pedirRender();
      }
    }
  };

  // Matriz imagen (pixel) -> pantalla (px CSS): [a,b,c,d,e,f]
  Panel.prototype.matriz = function () {
    var s = this.serie, W = this.W, H = this.H, v = this.v;
    var psx = s.pixel[1], psy = s.pixel[0];
    var mmW = s.columnas * psx, mmH = s.filas * psy;
    var rot = v.rot % 2 === 1;
    var ajuste = Math.min(W / (rot ? mmH : mmW), H / (rot ? mmW : mmH)) * 0.97;
    var k = ajuste * v.zoom;
    var ang = v.rot * Math.PI / 2, cs = Math.round(Math.cos(ang)), sn = Math.round(Math.sin(ang));
    var fx = v.flip ? -1 : 1;
    var a = k * cs * fx * psx, b = k * sn * fx * psx, c = -k * sn * psy, d = k * cs * psy;
    var e = W / 2 + v.panX - (a * s.columnas / 2 + c * s.filas / 2);
    var f = H / 2 + v.panY - (b * s.columnas / 2 + d * s.filas / 2);
    return [a, b, c, d, e, f];
  };
  Panel.prototype.aPantalla = function (q) {
    var m = this.matriz();
    return { x: m[0] * q.x + m[2] * q.y + m[4], y: m[1] * q.x + m[3] * q.y + m[5] };
  };
  Panel.prototype.aImagen = function (p) {
    var m = this.matriz(), det = m[0] * m[3] - m[1] * m[2];
    var X = p.x - m[4], Y = p.y - m[5];
    return { x: (m[3] * X - m[2] * Y) / det, y: (-m[1] * X + m[0] * Y) / det };
  };

  Panel.prototype.zoomEn = function (factor, p) {
    var ancla = this.aImagen(p);
    this.v.zoom = clamp(this.v.zoom * factor, 0.25, 25);
    var s = this.aPantalla(ancla);
    this.v.panX += p.x - s.x;
    this.v.panY += p.y - s.y;
    this.vistaCambiada();
  };

  Panel.prototype.clave = function () { return this.serie.estudio.id + '/' + this.serie.id + '/' + this.idx; };
  Panel.prototype.medidas = function () { return MED[this.clave()] || []; };
  Panel.prototype.agregarMedida = function (m) {
    var k = this.clave();
    (MED[k] = MED[k] || []).push(m);
    guardarMedidas();
  };

  Panel.prototype.prepararImagen = function () {
    var s = this.serie, c = s.cortes[this.idx];
    if (!c.datos) return false;
    var clave = s.estudio.id + s.id + '|' + this.idx + '|' + this.wc + '|' + this.ww + '|' + this.inv;
    if (clave === this.imgClave) return true;
    if (this.img.width !== s.columnas || this.img.height !== s.filas || !this.imgData) {
      this.img.width = s.columnas; this.img.height = s.filas;
      this.imgData = this.imgCtx.createImageData(s.columnas, s.filas);
      this.px32 = new Uint32Array(this.imgData.data.buffer);
    }
    var min = s.min, rango = s.max - s.min + 1, lut = new Uint32Array(rango);
    var lo = this.wc - this.ww / 2, f = 255 / Math.max(1, this.ww), inv = this.inv;
    for (var v = 0; v < rango; v++) {
      var g = (v + min - lo) * f;
      g = g < 0 ? 0 : g > 255 ? 255 : g | 0;
      if (inv) g = 255 - g;
      lut[v] = 0xff000000 | (g << 16) | (g << 8) | g;
    }
    var d = c.datos, p = this.px32, n = d.length, top = rango - 1;
    for (var k = 0; k < n; k++) {
      var x = d[k] - min;
      p[k] = lut[x < 0 ? 0 : x > top ? top : x];
    }
    this.imgCtx.putImageData(this.imgData, 0, 0);
    this.imgClave = clave;
    return true;
  };

  Panel.prototype.pedirRender = function () {
    var self = this;
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(function () { self.rafId = 0; self.render(); });
  };

  Panel.prototype.render = function () {
    var ctx = this.ctx, dpr = this.dpr, self = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.cv.width, this.cv.height);
    this.capa.style.display = this.serie ? '' : 'none';
    if (!this.serie) return;
    var s = this.serie, m = this.matriz();
    if (this.prepararImagen()) {
      ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5]);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.img, 0, 0);
      this.quitarMensaje();
    } else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#ccc';
      ctx.font = 'bold ' + Math.round(20 * app.escala) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      if (s.error && !s.cortes[this.idx].promesa) {
        this.ponerMensaje();
      } else {
        ctx.fillText('Cargando imagen…', this.W / 2, this.H / 2);
        obtenerCorte(s, this.idx).then(function () { self.pedirRender(); }, function () { self.pedirRender(); });
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dibujarReferencias(ctx);
    var lista = this.medidas();
    for (var i = 0; i < lista.length; i++) this.dibujarMedida(ctx, lista[i]);
    if (this.op && this.op.medida) this.dibujarMedida(ctx, this.op.medida);
    if (this.pend) this.dibujarMedida(ctx, this.pend.m, true);
    this.actualizarTextos();
  };

  Panel.prototype.ponerMensaje = function () {
    if (this.mensaje) return;
    var self = this, div = document.createElement('div');
    div.className = 'mensaje-panel';
    var local = location.protocol === 'file:';
    div.innerHTML = local
      ? 'Las imágenes no se pueden abrir con doble clic.<br>Use el archivo <b>ver-local.bat</b> o súbalo a internet.'
      : 'No se pudo cargar la imagen.<br>Revise su conexión a internet.<br><button>Reintentar</button>';
    var b = div.querySelector('button');
    if (b) b.addEventListener('click', function () {
      self.quitarMensaje();
      self.serie.cola = false;
      self.serie.error = false;
      cargarSerie(self.serie, self.idx);
      self.pedirRender();
    });
    this.el.appendChild(div);
    this.mensaje = div;
  };
  Panel.prototype.quitarMensaje = function () {
    if (this.mensaje) { this.mensaje.remove(); this.mensaje = null; }
  };

  Panel.prototype.actualizarProgreso = function () {
    var s = this.serie;
    if (!s) { this.prog.style.width = '0'; return; }
    var f = s.cargados / s.cortes.length;
    this.prog.style.width = f >= 1 ? '0' : (f * 100).toFixed(1) + '%';
  };

  Panel.prototype.actualizarTextos = function () {
    var s = this.serie, e = s.estudio, c = s.cortes[this.idx], n = s.cortes.length;
    var t = this.el.classList;
    if (app.textos) t.remove('sin-textos'); else t.add('sin-textos');
    var cargando = s.cargados < n ? '<br>Cargando ' + s.cargados + ' de ' + n + '…' : '';
    if (s.foto) {
      this.esq.ai.innerHTML = '<span class="chip" style="--c:' + e.color + '">' + e.etiqueta + '</span>' +
        '<span class="t1">' + esc(c.titulo || s.nombre) + '</span><br>' + fechaCorta(e.fecha) + cargando;
      this.esq.ad.innerHTML = '<span class="grande">Radiografía ' + (this.idx + 1) + ' / ' + n + '</span>';
      this.esq.bi.innerHTML = 'Zoom ' + Math.round(this.v.zoom * 100) + ' %' + (this.inv ? '<br>Invertido' : '');
      this.esq.bd.innerHTML = 'Foto de la placa';
      this.ori.n.textContent = this.ori.s.textContent = this.ori.o.textContent = this.ori.e.textContent = '';
      return;
    }
    this.esq.ai.innerHTML = '<span class="chip" style="--c:' + e.color + '">' + e.etiqueta + '</span>' +
      '<span class="t1">' + esc(s.nombre) + '</span><br>' + fechaCorta(e.fecha) + cargando;
    this.esq.ad.innerHTML = '<span class="grande">Imagen ' + (this.idx + 1) + ' / ' + n + '</span>' +
      (c.loc != null ? '<br>Posición ' + c.loc.toFixed(1) + ' mm' : '');
    this.esq.bi.innerHTML = 'Zoom ' + Math.round(this.v.zoom * 100) + ' %' +
      '<br>Brillo ' + Math.round(this.wc) + ' · Contraste ' + Math.round(this.ww) + (this.inv ? '<br>Invertido' : '');
    this.esq.bd.innerHTML = (s.grosor ? 'Grosor ' + s.grosor + ' mm<br>' : '') + cap(s.plano);
    // Orientación: dirección del paciente hacia la derecha y hacia abajo de la pantalla
    var m = this.matriz(), det = m[0] * m[3] - m[1] * m[2], g = geom(s, this.idx);
    var dr = [m[3] / det * s.pixel[1], -m[1] / det * s.pixel[0]];
    var dd = [-m[2] / det * s.pixel[1], m[0] / det * s.pixel[0]];
    function vec(q) { return [g.r[0] * q[0] + g.c[0] * q[1], g.r[1] * q[0] + g.c[1] * q[1], g.r[2] * q[0] + g.c[2] * q[1]]; }
    var vr = vec(dr), vd = vec(dd);
    this.ori.e.textContent = etiquetaDir(vr);
    this.ori.o.textContent = etiquetaDir([-vr[0], -vr[1], -vr[2]]);
    this.ori.s.textContent = etiquetaDir(vd);
    this.ori.n.textContent = etiquetaDir([-vd[0], -vd[1], -vd[2]]);
  };

  // Líneas de referencia y punto ubicado
  Panel.prototype.dibujarReferencias = function (ctx) {
    var s = this.serie, self = this;
    if (app.layout !== 2 || s.foto) return;
    var o = otroPanel(this);
    if (o && o.serie && o.serie.marco && o.serie.marco === s.marco && o.serie !== s) {
      var gA = geom(o.serie, o.idx), gB = geom(s, this.idx);
      if (Math.abs(dot(gA.n, gB.n)) < 0.9) {
        var esqs = [[0, 0], [s.columnas, 0], [s.columnas, s.filas], [0, s.filas]].map(function (q) { return imgAPac(s, self.idx, q[0], q[1]); });
        var pts = [];
        for (var i = 0; i < 4; i++) {
          var P0 = esqs[i], P1 = esqs[(i + 1) % 4];
          var d0 = dot(sub(P0, gA.pos), gA.n), d1 = dot(sub(P1, gA.pos), gA.n);
          if ((d0 <= 0 && d1 > 0) || (d0 > 0 && d1 <= 0)) {
            var t = d0 / (d0 - d1);
            var P = [P0[0] + (P1[0] - P0[0]) * t, P0[1] + (P1[1] - P0[1]) * t, P0[2] + (P1[2] - P0[2]) * t];
            var q = pacAImg(s, this.idx, P);
            pts.push(this.aPantalla(q));
          }
        }
        if (pts.length >= 2) {
          ctx.save();
          ctx.setLineDash([10, 7]);
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = 'rgba(0,0,0,.8)';
          ctx.lineWidth = 5;
          ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); ctx.lineTo(pts[1].x, pts[1].y); ctx.stroke();
          ctx.strokeStyle = '#3ff0ff';
          ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); ctx.lineTo(pts[1].x, pts[1].y); ctx.stroke();
          ctx.restore();
        }
      }
    }
    if (app.punto && app.punto.marco === s.marco) {
      var r = pacAImg(s, this.idx, app.punto.P);
      var lim = Math.max(s.espacio || 0, s.grosor || 0, 3);
      if (Math.abs(r.dist) <= lim) {
        var p = this.aPantalla(r);
        ctx.save();
        ctx.lineWidth = 5; ctx.strokeStyle = '#000';
        cruzPunto(ctx, p);
        ctx.lineWidth = 2.5; ctx.strokeStyle = '#ff3fb4';
        cruzPunto(ctx, p);
        ctx.restore();
      }
    }
  };
  function cruzPunto(ctx, p) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
    ctx.moveTo(p.x - 26, p.y); ctx.lineTo(p.x - 6, p.y);
    ctx.moveTo(p.x + 6, p.y); ctx.lineTo(p.x + 26, p.y);
    ctx.moveTo(p.x, p.y - 26); ctx.lineTo(p.x, p.y - 6);
    ctx.moveTo(p.x, p.y + 6); ctx.lineTo(p.x, p.y + 26);
    ctx.stroke();
  }

  Panel.prototype.dibujarMedida = function (ctx, m, pendiente) {
    var self = this, P = m.pts.map(function (q) { return self.aPantalla(q); });
    var color = pendiente ? '#7dff8a' : '#ffd400';
    function trazo(fn) {
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineWidth = 6; ctx.beginPath(); fn(); ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = 2.6; ctx.beginPath(); fn(); ctx.stroke();
      ctx.restore();
    }
    var texto = valorMedida(this.serie, m), donde = null;
    if (m.tipo === 'regla') {
      trazo(function () {
        ctx.moveTo(P[0].x, P[0].y); ctx.lineTo(P[1].x, P[1].y);
        var dx = P[1].x - P[0].x, dy = P[1].y - P[0].y, l = Math.hypot(dx, dy) || 1, nx = -dy / l * 9, ny = dx / l * 9;
        ctx.moveTo(P[0].x - nx, P[0].y - ny); ctx.lineTo(P[0].x + nx, P[0].y + ny);
        ctx.moveTo(P[1].x - nx, P[1].y - ny); ctx.lineTo(P[1].x + nx, P[1].y + ny);
      });
      donde = { x: (P[0].x + P[1].x) / 2, y: (P[0].y + P[1].y) / 2 };
    } else if (m.tipo === 'angulo') {
      trazo(function () {
        ctx.moveTo(P[0].x, P[0].y); ctx.lineTo(P[1].x, P[1].y);
        if (P[2]) {
          ctx.lineTo(P[2].x, P[2].y);
          var a1 = Math.atan2(P[0].y - P[1].y, P[0].x - P[1].x), a2 = Math.atan2(P[2].y - P[1].y, P[2].x - P[1].x);
          var d = a2 - a1;
          while (d > Math.PI) d -= 2 * Math.PI;
          while (d < -Math.PI) d += 2 * Math.PI;
          ctx.moveTo(P[1].x + 24 * Math.cos(a1), P[1].y + 24 * Math.sin(a1));
          ctx.arc(P[1].x, P[1].y, 24, a1, a1 + d, d < 0);
        }
      });
      donde = P[1];
    } else if (m.tipo === 'area') {
      var mt = this.matriz(), dpr = this.dpr, q = m.pts;
      var cx = (q[0].x + q[1].x) / 2, cy = (q[0].y + q[1].y) / 2, rx = Math.abs(q[1].x - q[0].x) / 2, ry = Math.abs(q[1].y - q[0].y) / 2;
      trazo(function () {
        ctx.save();
        ctx.setTransform(dpr * mt[0], dpr * mt[1], dpr * mt[2], dpr * mt[3], dpr * mt[4], dpr * mt[5]);
        ctx.ellipse(cx, cy, Math.max(rx, 0.01), Math.max(ry, 0.01), 0, 0, Math.PI * 2);
        ctx.restore();
      });
      var c0 = this.aPantalla({ x: cx, y: cy });
      donde = { x: c0.x, y: Math.max(P[0].y, P[1].y) + 4 };
    } else if (m.tipo === 'flecha') {
      trazo(function () {
        ctx.moveTo(P[1].x, P[1].y); ctx.lineTo(P[0].x, P[0].y);
        var a = Math.atan2(P[0].y - P[1].y, P[0].x - P[1].x);
        ctx.moveTo(P[0].x - 20 * Math.cos(a - 0.45), P[0].y - 20 * Math.sin(a - 0.45));
        ctx.lineTo(P[0].x, P[0].y);
        ctx.lineTo(P[0].x - 20 * Math.cos(a + 0.45), P[0].y - 20 * Math.sin(a + 0.45));
      });
    }
    // asas (puntos para mover)
    ctx.save();
    for (var i = 0; i < P.length; i++) {
      ctx.beginPath(); ctx.arc(P[i].x, P[i].y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.stroke();
    }
    ctx.restore();
    if (texto && donde) {
      ctx.save();
      var fs = Math.round(17 * app.escala);
      ctx.font = 'bold ' + fs + 'px system-ui, -apple-system, Segoe UI, sans-serif';
      var w = ctx.measureText(texto).width + 16, h = fs + 12;
      var x = clamp(donde.x + 14, 4, this.W - w - 4), y = clamp(donde.y + 10, 4, this.H - h - 4);
      ctx.fillStyle = 'rgba(0,0,0,.8)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, 8); else ctx.rect(x, y, w, h);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.textBaseline = 'middle';
      ctx.fillText(texto, x + 8, y + h / 2 + 1);
      ctx.restore();
    }
  };

  // ------------------------- Eventos del puntero -------------------------
  Panel.prototype.pos = function (e) {
    var r = this.cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  Panel.prototype.buscarAsa = function (p, radio) {
    var lista = this.medidas(), mejor = null, md = radio;
    for (var i = 0; i < lista.length; i++) {
      for (var j = 0; j < lista[i].pts.length; j++) {
        var s = this.aPantalla(lista[i].pts[j]), d = Math.hypot(s.x - p.x, s.y - p.y);
        if (d < md) { md = d; mejor = { m: lista[i], j: j }; }
      }
    }
    return mejor;
  };

  Panel.prototype.alPresionar = function (e) {
    if (!this.serie) return;
    e.preventDefault();
    detenerCine();
    try { this.cv.setPointerCapture(e.pointerId); } catch (x) { /* */ }
    var p = this.pos(e);
    if (!this.punteros[e.pointerId]) this.nPunteros++;
    this.punteros[e.pointerId] = p;

    if (this.nPunteros === 2) {
      // Dos dedos: zoom y mover
      if (this.op && this.op.modo === 'angulo') this.pend = null;
      this.op = null;
      var ps = this.listaPunteros();
      var mid = { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 };
      this.pinch = { d0: Math.max(10, Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y)), zoom0: this.v.zoom, ancla: this.aImagen(mid) };
      this.pedirRender();
      return;
    }
    if (this.nPunteros > 2) return;

    var ip = this.aImagen(p);
    var modo;
    if (e.button === 2) modo = 'brillo';
    else if (e.button === 1) modo = 'mover';
    else if (this.pend) modo = 'angulo-sig';
    else {
      var asa = this.buscarAsa(p, e.pointerType === 'touch' ? 28 : 14);
      if (asa) modo = 'editar';
      else modo = app.herramienta;
    }
    var op = this.op = { modo: modo, x0: p.x, y0: p.y, movido: false, tactil: e.pointerType === 'touch' };
    switch (modo) {
      case 'editar': op.asa = asa; break;
      case 'regla': case 'flecha': case 'area':
        op.medida = { tipo: modo, pts: [ip, { x: ip.x, y: ip.y }] }; break;
      case 'angulo':
        this.pend = { m: { tipo: 'angulo', pts: [ip, { x: ip.x, y: ip.y }] } };
        op.primero = true; break;
      case 'angulo-sig':
        this.pend.m.pts[this.pend.m.pts.length - 1] = ip; break;
      case 'zoom': op.zoom0 = this.v.zoom; op.ancla = ip; break;
      case 'brillo': op.wc0 = this.wc; op.ww0 = this.ww; break;
      case 'mover': op.pan0 = { x: this.v.panX, y: this.v.panY }; break;
      case 'cortes': op.acum = 0; op.ult = p.y; break;
      case 'ubicar': this.ubicar(ip); break;
    }
    this.pedirRender();
  };

  Panel.prototype.listaPunteros = function () {
    var r = [];
    for (var k in this.punteros) r.push(this.punteros[k]);
    return r;
  };

  Panel.prototype.alMover = function (e) {
    if (!this.serie) return;
    var p = this.pos(e);
    if (this.punteros[e.pointerId]) this.punteros[e.pointerId] = p;

    if (this.pinch) {
      if (this.nPunteros < 2) return;
      var ps = this.listaPunteros();
      var d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      var mid = { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 };
      this.v.zoom = clamp(this.pinch.zoom0 * d / this.pinch.d0, 0.25, 25);
      var sc = this.aPantalla(this.pinch.ancla);
      this.v.panX += mid.x - sc.x;
      this.v.panY += mid.y - sc.y;
      this.vistaCambiada();
      return;
    }

    var op = this.op;
    if (!op) {
      if (this.pend && e.pointerType === 'mouse') {
        this.pend.m.pts[this.pend.m.pts.length - 1] = this.aImagen(p);
        this.pedirRender();
      }
      this.cv.style.cursor = this.buscarAsa(p, 14) ? 'move' : cursorDe(app.herramienta);
      return;
    }
    var dx = p.x - op.x0, dy = p.y - op.y0;
    if (Math.hypot(dx, dy) > (op.tactil ? 8 : 4)) op.movido = true;
    var ip = this.aImagen(p), s = this.serie;
    switch (op.modo) {
      case 'editar':
        op.asa.m.pts[op.asa.j] = ip; this.pedirRender(); break;
      case 'regla': case 'flecha': case 'area':
        op.medida.pts[1] = ip; this.pedirRender(); break;
      case 'angulo': case 'angulo-sig':
        if (this.pend) { this.pend.m.pts[this.pend.m.pts.length - 1] = ip; this.pedirRender(); }
        break;
      case 'zoom':
        this.v.zoom = clamp(op.zoom0 * Math.exp(-dy / 160), 0.25, 25);
        var sc = this.aPantalla(op.ancla);
        this.v.panX += op.x0 - sc.x; this.v.panY += op.y0 - sc.y;
        this.vistaCambiada(); break;
      case 'brillo':
        var rango = Math.max(50, s.max - s.min);
        this.ww = Math.max(1, op.ww0 - dx * rango / 500);
        this.wc = op.wc0 + dy * rango / 700;
        this.pedirRender(); break;
      case 'mover':
        this.v.panX = op.pan0.x + dx; this.v.panY = op.pan0.y + dy;
        this.vistaCambiada(); break;
      case 'cortes':
        var paso = clamp(this.H / (s.cortes.length * 1.4), 10, 40);
        op.acum += p.y - op.ult; op.ult = p.y;
        while (Math.abs(op.acum) >= paso) {
          var sg = op.acum > 0 ? 1 : -1;
          this.setIdx(this.idx + sg);
          op.acum -= sg * paso;
        }
        break;
      case 'ubicar': this.ubicar(ip); break;
    }
  };

  Panel.prototype.alSoltar = function (e, cancelado) {
    if (this.punteros[e.pointerId]) { delete this.punteros[e.pointerId]; this.nPunteros--; }
    if (this.pinch) {
      if (this.nPunteros < 2) { this.pinch = null; this.op = null; this.punteros = {}; this.nPunteros = 0; }
      return;
    }
    var op = this.op;
    if (!op) return;
    this.op = null;
    if (cancelado) { if (op.modo === 'angulo') this.pend = null; this.pedirRender(); return; }
    switch (op.modo) {
      case 'regla': case 'flecha': case 'area':
        var a = this.aPantalla(op.medida.pts[0]), b = this.aPantalla(op.medida.pts[1]);
        if (Math.hypot(a.x - b.x, a.y - b.y) >= 6) {
          this.agregarMedida(op.medida);
        } else {
          aviso(op.modo === 'area' ? 'Arrastre para dibujar el óvalo' : 'Arrastre de un punto a otro', 1800);
        }
        break;
      case 'angulo':
        if (op.movido) this.pend.m.pts.push(copiar(this.pend.m.pts[1]));
        else aviso('Ahora toque el vértice del ángulo', 1800);
        break;
      case 'angulo-sig':
        var pts = this.pend.m.pts;
        if (pts.length === 2) { pts.push(copiar(pts[1])); aviso('Ahora toque el tercer punto', 1600); }
        else { this.agregarMedida(this.pend.m); this.pend = null; }
        break;
      case 'editar':
        guardarMedidas(); break;
    }
    this.pedirRender();
  };
  function copiar(q) { return { x: q.x, y: q.y }; }

  Panel.prototype.alRueda = function (e) {
    if (!this.serie) return;
    e.preventDefault();
    activarPanel(this.i);
    var dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    if (e.ctrlKey || app.herramienta === 'zoom') {
      this.zoomEn(Math.exp(-dy * 0.0022), this.pos(e));
      return;
    }
    if (Math.abs(dy) >= 50) { this.rueda = 0; this.setIdx(this.idx + (dy > 0 ? 1 : -1)); return; }
    this.rueda += dy;
    if (Math.abs(this.rueda) >= 40) { this.setIdx(this.idx + (this.rueda > 0 ? 1 : -1)); this.rueda = 0; }
  };

  Panel.prototype.ubicar = function (ip) {
    var s = this.serie;
    if (s.foto) { aviso('Ubicar solo funciona con las resonancias', 2500); return; }
    var P = imgAPac(s, this.idx, ip.x, ip.y);
    app.punto = { marco: s.marco, P: P };
    var o = otroPanel(this);
    if (app.layout === 2 && o && o.serie && o.serie.marco === s.marco) {
      o.setIdx(corteMasCercano(o.serie, P), true);
      o.pedirRender();
    } else if (!app.avisoUbicar) {
      app.avisoUbicar = true;
      aviso('Ubicar funciona con 2 pantallas del mismo año (por ejemplo Sagital y Axial)', 4000);
    }
    this.pedirRender();
  };

  Panel.prototype.reiniciar = function () {
    if (!this.serie) return;
    this.v = { zoom: 1, panX: 0, panY: 0, rot: 0, flip: false };
    this.wc = this.serie.wc; this.ww = this.serie.ww; this.inv = false;
    this.vistaCambiada();
  };

  Panel.prototype.brilloAuto = function () {
    var d = this.serie.cortes[this.idx].datos;
    if (!d) return;
    var m = [], umbral = this.serie.min + (this.serie.max - this.serie.min) * 0.03;
    for (var k = 0; k < d.length; k += 5) if (d[k] > umbral) m.push(d[k]);
    if (m.length < 50) return;
    m.sort(function (a, b) { return a - b; });
    var lo = m[Math.floor(m.length * 0.01)], hi = m[Math.floor(m.length * 0.995)];
    this.ww = Math.max(10, hi - lo);
    this.wc = (hi + lo) / 2;
    this.pedirRender();
  };

  function cursorDe(h) {
    return { cortes: 'ns-resize', mover: 'grab', zoom: 'zoom-in', brillo: 'crosshair' }[h] || 'crosshair';
  }

  function otroPanel(p) { return app.paneles[p.i === 0 ? 1 : 0]; }

  function sincronizarDesde(A) {
    if (!app.sync || app.layout !== 2) return;
    var B = otroPanel(A);
    if (!B || !B.serie || !A.serie || B.serie.plano !== A.serie.plano || A.serie.foto) return;
    var j;
    if (A.serie.marco && A.serie.marco === B.serie.marco) {
      var s = A.serie;
      j = corteMasCercano(B.serie, imgAPac(s, A.idx, s.columnas / 2, s.filas / 2));
    } else {
      var nA = A.serie.cortes.length, nB = B.serie.cortes.length;
      j = nA > 1 ? Math.round(A.idx / (nA - 1) * (nB - 1)) : 0;
    }
    B.setIdx(j, true);
  }

  // ------------------------------------------------------------------
  // Interfaz del visor
  // ------------------------------------------------------------------
  var ICO = {
    cortes: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 12 10 5 10-5"/><path d="m2 17 10 5 10-5"/>',
    mover: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
    zoom: '<circle cx="11" cy="11" r="7"/><path d="m21 21-5-5M11 8v6M8 11h6"/>',
    brillo: '<circle cx="12" cy="12" r="4.5"/><path d="M12 12V7.5a4.5 4.5 0 0 1 0 9z" fill="currentColor"/><path d="M12 1.5v2.5M12 20v2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M1.5 12H4M20 12h2.5M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8"/>',
    regla: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
    angulo: '<path d="M4 20h17M4 20 15 5"/><path d="M10 20a6 6 0 0 0-2.5-4.9"/>',
    area: '<ellipse cx="12" cy="12" rx="9.5" ry="6.5"/><path d="M8 12h8" stroke-dasharray="2 2"/>',
    flecha: '<path d="M19 19 5 5M5 13V5h8"/>',
    ubicar: '<circle cx="12" cy="12" r="7"/><path d="M12 1v6M12 17v6M1 12h6M17 12h6"/>',
    reiniciar: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 3v6h6"/>',
    rotar: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>',
    voltear: '<path d="M12 2v20M9 7 3 17h6zM15 7l6 10h-6z"/>',
    invertir: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
    auto: '<path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z"/>',
    borrar: '<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6"/>',
    foto: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
    textos: '<path d="M4 6h16M4 12h10M4 18h14"/>',
    una: '<rect x="3" y="4" width="18" height="16" rx="2"/>',
    dos: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M12 4v16"/>',
    sync: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    completa: '<path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/>'
  };
  function svg(id) { return '<svg viewBox="0 0 24 24">' + ICO[id] + '</svg>'; }

  var GRUPOS = [
    { titulo: 'Herramientas', items: [
      ['cortes', 'Cortes', 'Arrastre arriba/abajo para pasar las imágenes'],
      ['mover', 'Mover', 'Arrastre para mover la imagen'],
      ['zoom', 'Zoom', 'Arrastre arriba para acercar, abajo para alejar'],
      ['brillo', 'Brillo', 'Arriba/abajo: brillo. Izquierda/derecha: contraste'],
      ['regla', 'Regla', 'Medir distancia en milímetros'],
      ['angulo', 'Ángulo', 'Medir un ángulo con 3 puntos'],
      ['area', 'Área', 'Dibujar un óvalo y medir su área'],
      ['flecha', 'Flecha', 'Señalar algo con una flecha'],
      ['ubicar', 'Ubicar', 'Ubicar el mismo punto en la otra pantalla']
    ] },
    { titulo: 'Imagen', items: [
      ['reiniciar', 'Reiniciar', 'Volver al tamaño y brillo original', true],
      ['auto', 'Ajustar brillo', 'Opciones de brillo y contraste', true],
      ['rotar', 'Rotar', 'Girar la imagen 90 grados', true],
      ['voltear', 'Voltear', 'Voltear como en un espejo', true],
      ['invertir', 'Invertir', 'Invertir blanco y negro', true],
      ['borrar', 'Borrar medidas', 'Borrar medidas de esta imagen', true],
      ['foto', 'Guardar foto', 'Guardar esta imagen como foto', true],
      ['textos', 'Textos', 'Mostrar u ocultar los textos', true]
    ] },
    { titulo: 'Pantallas', items: [
      ['una', '1 pantalla', 'Ver una sola imagen', true],
      ['dos', '2 pantallas', 'Ver dos imágenes a la vez', true],
      ['sync', 'Sincronizar', 'Mover las dos pantallas juntas', true],
      ['completa', 'Pantalla completa', 'Usar toda la pantalla', true]
    ] }
  ];

  function construirBarra() {
    var h = '';
    GRUPOS.forEach(function (g, gi) {
      if (gi) h += '<div class="sep"></div>';
      h += '<div class="titulo-grupo">' + g.titulo + '</div>';
      g.items.forEach(function (it) {
        h += '<button class="herr" data-' + (it[3] ? 'acc' : 'herr') + '="' + it[0] + '" title="' + esc(it[2]) + '">' + svg(it[0]) + '<span>' + it[1] + '</span></button>';
      });
    });
    var barra = $('#barra');
    barra.innerHTML = h;
    barra.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.herr) elegirHerramienta(b.dataset.herr);
      else accion(b.dataset.acc, b);
    });
  }

  var NOMBRE_HERR = {};
  GRUPOS[0].items.forEach(function (it) { NOMBRE_HERR[it[0]] = it[2]; });

  function elegirHerramienta(h) {
    app.herramienta = h;
    app.paneles.forEach(function (p) { p.pend = null; p.cv.style.cursor = cursorDe(h); p.pedirRender(); });
    actualizarBarra();
    if (h === 'ubicar' && app.layout !== 2) {
      aviso('Ubicar: use 2 pantallas del mismo año. Toque un punto y la otra pantalla lo busca.', 4000);
    } else {
      aviso(NOMBRE_HERR[h], 1800);
    }
  }

  function panelActivo() { return app.paneles[app.activo]; }

  function accion(a, boton) {
    var P = panelActivo();
    switch (a) {
      case 'reiniciar': if (P) P.reiniciar(); break;
      case 'rotar': if (P && P.serie) { P.v.rot = (P.v.rot + 1) % 4; P.v.panX = P.v.panY = 0; P.vistaCambiada(); } break;
      case 'voltear': if (P && P.serie) { P.v.flip = !P.v.flip; P.vistaCambiada(); } break;
      case 'invertir': if (P && P.serie) { P.inv = !P.inv; P.pedirRender(); } break;
      case 'auto': menuBrillo(boton); break;
      case 'borrar': menuBorrar(boton); break;
      case 'foto': guardarFoto(); break;
      case 'textos':
        app.textos = !app.textos;
        app.paneles.forEach(function (p) { p.pedirRender(); });
        break;
      case 'una': ponerLayout(1); break;
      case 'dos': ponerLayout(2); break;
      case 'sync':
        app.sync = !app.sync;
        aviso(app.sync ? 'Las dos pantallas se mueven juntas' : 'Cada pantalla se mueve por separado', 2200);
        if (app.sync && P) sincronizarDesde(P);
        break;
      case 'completa': pantallaCompleta(); break;
    }
    actualizarBarra();
  }

  function menuPop(boton, opciones) {
    cerrarMenus();
    var m = document.createElement('div');
    m.className = 'menu-pop';
    opciones.forEach(function (o) {
      var b = document.createElement('button');
      b.textContent = o[0];
      b.addEventListener('click', function () { cerrarMenus(); o[1](); });
      m.appendChild(b);
    });
    document.body.appendChild(m);
    var r = boton.getBoundingClientRect(), mr = m.getBoundingClientRect(), x, y;
    if (r.top > window.innerHeight * 0.6 && r.left - mr.width - 8 < 8 || (r.top > window.innerHeight * 0.6 && window.innerWidth < 1000 && window.innerHeight > 560)) {
      // barra abajo (celular): menú encima del botón
      x = r.left + r.width / 2 - mr.width / 2;
      y = r.top - mr.height - 8;
    } else {
      // barra a la derecha: menú a la izquierda del botón
      x = r.left - mr.width - 8;
      y = r.top;
    }
    m.style.left = clamp(x, 8, window.innerWidth - mr.width - 8) + 'px';
    m.style.top = clamp(y, 8, window.innerHeight - mr.height - 8) + 'px';
    setTimeout(function () { document.addEventListener('pointerdown', cerrarSiFuera, true); }, 0);
  }
  function cerrarSiFuera(e) { if (!e.target.closest('.menu-pop')) cerrarMenus(); }
  function cerrarMenus() {
    document.removeEventListener('pointerdown', cerrarSiFuera, true);
    var ms = document.querySelectorAll('.menu-pop');
    for (var i = 0; i < ms.length; i++) ms[i].remove();
  }

  function menuBrillo(boton) {
    var P = panelActivo();
    if (!P || !P.serie) return;
    function f(fn) { return function () { fn(); P.pedirRender(); }; }
    menuPop(boton, [
      ['Original (como vino)', f(function () { P.wc = P.serie.wc; P.ww = P.serie.ww; })],
      ['Automático', f(function () { P.brilloAuto(); })],
      ['Más brillo', f(function () { P.wc -= P.ww * 0.12; })],
      ['Menos brillo', f(function () { P.wc += P.ww * 0.12; })],
      ['Más contraste', f(function () { P.ww = Math.max(5, P.ww * 0.8); })],
      ['Menos contraste', f(function () { P.ww = P.ww * 1.25; })]
    ]);
  }

  function menuBorrar(boton) {
    var P = panelActivo();
    if (!P || !P.serie) return;
    menuPop(boton, [
      ['Borrar la última medida', function () {
        var l = MED[P.clave()];
        if (l && l.length) { l.pop(); guardarMedidas(); aviso('Medida borrada', 1400); } else aviso('Esta imagen no tiene medidas', 1800);
        P.pend = null; P.pedirRender();
      }],
      ['Borrar todas las de esta imagen', function () {
        delete MED[P.clave()]; guardarMedidas(); P.pend = null; P.pedirRender(); aviso('Medidas borradas', 1400);
      }],
      ['Borrar todas las medidas de todos los estudios', function () {
        if (!confirm('¿Borrar TODAS las medidas de todas las imágenes?')) return;
        MED = {}; guardarMedidas(); app.paneles.forEach(function (p) { p.pend = null; p.pedirRender(); });
        aviso('Todas las medidas fueron borradas', 1800);
      }]
    ]);
  }

  function guardarFoto() {
    var P = panelActivo();
    if (!P || !P.serie) return;
    P.render();
    var s = P.serie, e = s.estudio, dpr = P.dpr;
    var c = document.createElement('canvas');
    c.width = P.cv.width; c.height = P.cv.height;
    var x = c.getContext('2d');
    x.drawImage(P.cv, 0, 0);
    x.scale(dpr, dpr);
    var fs = 16;
    x.font = 'bold ' + fs + 'px system-ui, sans-serif';
    x.fillStyle = '#fff';
    x.shadowColor = '#000'; x.shadowBlur = 4;
    var lineas = [nombrePaciente(), fechaMedia(e.fecha) + ' — ' + s.nombre, 'Imagen ' + (P.idx + 1) + ' de ' + s.cortes.length];
    lineas.forEach(function (l, i) { x.fillText(l, 10, 24 + i * (fs + 6)); });
    var nombre = ('Resonancia_' + e.anio + '_' + s.nombre + '_imagen' + (P.idx + 1)).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_') + '.png';
    c.toBlob(function (blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = nombre;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      aviso('Foto guardada en Descargas', 2200);
    }, 'image/png');
  }

  function pantallaCompleta() {
    var v = $('#visor'), on = !v.classList.contains('enfocado');
    v.classList.toggle('enfocado', on);
    var d = document, el = d.documentElement;
    try {
      if (on && (el.requestFullscreen || el.webkitRequestFullscreen) && !(d.fullscreenElement || d.webkitFullscreenElement)) {
        var r = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
        if (r && r.catch) r.catch(function () { });
      } else if (!on && (d.fullscreenElement || d.webkitFullscreenElement)) {
        (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      }
    } catch (e) { /* no soportado (iPhone): queda el modo enfocado */ }
    actualizarBarra();
  }
  function alCambiarFullscreen() {
    if (!(document.fullscreenElement || document.webkitFullscreenElement)) {
      $('#visor').classList.remove('enfocado');
      actualizarBarra();
    }
  }
  document.addEventListener('fullscreenchange', alCambiarFullscreen);
  document.addEventListener('webkitfullscreenchange', alCambiarFullscreen);

  function actualizarBarra() {
    var bs = document.querySelectorAll('#barra .herr');
    var P = panelActivo();
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i], h = b.dataset.herr, a = b.dataset.acc;
      if (h) b.classList.toggle('sel', h === app.herramienta);
      if (a === 'una') b.classList.toggle('sel', app.layout === 1);
      if (a === 'dos') b.classList.toggle('sel', app.layout === 2);
      if (a === 'sync') { b.classList.toggle('on', app.sync && app.layout === 2); b.disabled = app.layout !== 2; }
      if (a === 'textos') b.classList.toggle('on', !app.textos);
      if (a === 'invertir') b.classList.toggle('on', !!(P && P.inv));
      if (a === 'completa') b.classList.toggle('on', $('#visor').classList.contains('enfocado'));
    }
  }

  function ponerLayout(n) {
    app.layout = n;
    var vis = $('#vistas');
    vis.classList.toggle('una', n === 1);
    vis.classList.toggle('dos', n === 2);
    if (n === 1) {
      if (app.activo !== 0 && app.paneles[app.activo].serie) {
        // la pantalla activa pasa a ser la única
        var b = app.paneles[1];
        app.paneles[0].mostrarSerie(b.serie, b.idx);
      }
      app.activo = 0;
    } else {
      var A = app.paneles[0], B = app.paneles[1];
      if (!B.serie && A.serie && A.serie.foto) {
        B.mostrarSerie(A.serie, Math.min(A.idx + 1, A.serie.cortes.length - 1));
      } else if (!B.serie && A.serie) {
        // por defecto: misma fecha, otro plano (para ver líneas de referencia)
        var e = A.serie.estudio, quiero = A.serie.plano === 'axial' ? 'sagital' : 'axial';
        var alt = e.series.filter(function (s) { return s.plano === quiero && s.orden < 80; })[0] || e.series[0];
        B.mostrarSerie(alt);
      }
      if (!app.avisoDos) {
        app.avisoDos = true;
        aviso('Toque una pantalla para elegirla (borde amarillo) y luego elija la serie en la lista', 4000);
      }
    }
    app.paneles.forEach(function (p) { p.el.classList.toggle('activo', p.i === app.activo); });
    setTimeout(function () { app.paneles.forEach(function (p) { p.redimensionar(); }); }, 30);
    actualizarUI();
  }

  function activarPanel(i) {
    if (app.activo === i) return;
    app.activo = i;
    app.paneles.forEach(function (p) { p.el.classList.toggle('activo', p.i === i); });
    var P = panelActivo();
    if (P.serie) app.estudioLista = P.serie.estudio;
    actualizarUI();
  }

  function actualizarNav() {
    var P = panelActivo(), sl = $('#deslizador');
    if (!P || !P.serie) {
      $('#navTexto').textContent = 'Elija una serie';
      sl.max = 1; sl.value = 1; sl.disabled = true;
      return;
    }
    var n = P.serie.cortes.length;
    sl.disabled = false;
    sl.max = n;
    sl.value = P.idx + 1;
    var lado = '';
    if (app.layout === 2) {
      var vertical = window.matchMedia('(orientation: portrait)').matches && !window.matchMedia('(max-height: 560px) and (orientation: landscape)').matches;
      lado = ' · ' + (P.i === 0 ? (vertical ? 'arriba' : 'izquierda') : (vertical ? 'abajo' : 'derecha'));
    }
    $('#navTexto').textContent = (P.serie.foto ? 'Radiografía ' : 'Imagen ') + (P.idx + 1) + ' de ' + n + lado;
  }

  function actualizarUI() {
    var P = panelActivo();
    $('#vPaciente').textContent = nombrePaciente();
    if (P && P.serie) {
      var e = P.serie.estudio;
      $('#vEstudio').textContent = e.esRx
        ? 'Radiografías del ' + fechaMedia(e.fecha) + ' · ' + (P.serie.cortes[P.idx].titulo || '')
        : 'Resonancia del ' + fechaMedia(e.fecha) + ' · ' + P.serie.nombre;
      app.estudioLista = e;
    } else {
      $('#vEstudio').textContent = '';
    }
    construirLateral();
    actualizarNav();
    actualizarBarra();
  }

  function construirLateral() {
    var est = app.estudioLista, P = panelActivo();
    $('.lat-sub').textContent = est.esRx ? 'Toque una radiografía para verla:' : 'Toque una serie para verla:';
    var h = '';
    D.estudios.forEach(function (e) {
      h += '<button class="pestana' + (e === est ? ' sel' : '') + '" data-est="' + e.id + '" style="--c:' + e.color + '"><b>' + e.etiqueta + '</b><small>' + (e.esRx ? 'Radiografías' : 'Resonancia') + '</small></button>';
    });
    $('#pestanas').innerHTML = h;
    h = '';
    var extra = false;
    if (est.esRx) {
      var sr = est.series[0];
      sr.cortes.forEach(function (c, k) {
        var sel = P && P.serie === sr && P.idx === k;
        h += '<button class="serie' + (sel ? ' sel' : '') + '" data-est="' + est.id + '" data-serie="' + sr.id + '" data-idx="' + k + '">' +
          '<img src="' + c.miniatura + '" alt="">' +
          '<div><b>' + (k + 1) + '. ' + esc(c.titulo) + '</b><em>' + (sel ? 'en pantalla' : '') + '</em></div></button>';
      });
      $('#listaSeries').innerHTML = h;
      return;
    }
    est.series.forEach(function (s) {
      if (s.orden >= 80 && !extra) { extra = true; h += '<div class="grupo-extra">Imágenes adicionales (columna completa por partes):</div>'; }
      var sel = P && P.serie === s;
      h += '<button class="serie' + (sel ? ' sel' : '') + '" data-est="' + est.id + '" data-serie="' + s.id + '">' +
        '<img src="' + s.miniatura + '" alt="" loading="lazy">' +
        '<div><b>' + esc(s.nombre) + '</b><span>' + esc(s.explicacion) + '</span><em>' + s.cortes.length + ' imágenes' + (sel ? ' · en pantalla' : '') + '</em></div></button>';
    });
    $('#listaSeries').innerHTML = h;
  }

  function buscarSerie(eid, sid) {
    var e = D.estudios.filter(function (x) { return x.id === eid; })[0];
    return e && e.series.filter(function (s) { return s.id === sid; })[0];
  }
  function seriePrincipal(e) {
    return e.series.filter(function (s) { return s.descripcion.toUpperCase() === 'SAG T2 FRFSE'; })[0] || e.series[0];
  }

  function comparar() {
    var A = RM[0], B = RM[RM.length - 1];
    var P = panelActivo(), desc = P && P.serie && !P.serie.foto && P.serie.orden < 80 ? P.serie.descripcion : 'Sag T2 frFSE';
    function igual(e) { return e.series.filter(function (s) { return s.descripcion === desc; })[0] || seriePrincipal(e); }
    app.paneles[0].mostrarSerie(igual(A));
    app.paneles[1].mostrarSerie(igual(B));
    ponerLayout(2);
    app.sync = true;
    app.activo = 1;
    activarPanel(0);
    cerrarLateral();
    var vertical = window.matchMedia('(orientation: portrait)').matches;
    aviso((vertical ? 'Arriba: ' : 'Izquierda: ') + A.etiqueta + '   ·   ' + (vertical ? 'Abajo: ' : 'Derecha: ') + B.etiqueta, 3500);
    actualizarUI();
  }

  function abrirLateral() {
    var v = $('#visor');
    if (window.matchMedia('(max-width: 999px)').matches) v.classList.add('lateral-abierto');
    else { v.classList.toggle('sin-lateral'); setTimeout(function () { app.paneles.forEach(function (p) { p.redimensionar(); }); }, 30); }
  }
  function cerrarLateral() { $('#visor').classList.remove('lateral-abierto'); }

  // Cine (pasar imágenes automáticamente)
  function alternarCine() {
    if (app.cine) { detenerCine(); return; }
    var P = panelActivo();
    if (!P || !P.serie) return;
    $('#bPlay').classList.add('on');
    app.cine = setInterval(function () {
      var n = P.serie.cortes.length;
      var sig = (P.idx + 1) % n;
      if (!P.serie.cortes[sig].datos) { obtenerCorte(P.serie, sig).catch(function () { }); return; }
      P.setIdx(sig);
    }, 140);
  }
  function detenerCine() {
    if (!app.cine) return;
    clearInterval(app.cine);
    app.cine = null;
    $('#bPlay').classList.remove('on');
  }

  function iniciarVisor() {
    if (app.iniciado) return;
    app.iniciado = true;
    var vis = $('#vistas');
    for (var i = 0; i < 2; i++) {
      var p = new Panel(i);
      app.paneles.push(p);
      vis.appendChild(p.el);
    }
    construirBarra();

    $('#bInicio').addEventListener('click', function () { location.hash = '#inicio'; });
    $('#bSeries').addEventListener('click', abrirLateral);
    $('#bCerrarLateral').addEventListener('click', cerrarLateral);
    $('#fondoLateral').addEventListener('click', cerrarLateral);
    $('#bAyuda').addEventListener('click', abrirAyuda);
    $('#bMas').addEventListener('click', function () { cambiarEscala(0.1); });
    $('#bMenos').addEventListener('click', function () { cambiarEscala(-0.1); });
    $('#bComparar').addEventListener('click', comparar);
    $('#pestanas').addEventListener('click', function (e) {
      var b = e.target.closest('[data-est]');
      if (!b) return;
      app.estudioLista = D.estudios.filter(function (x) { return x.id === b.dataset.est; })[0];
      construirLateral();
    });
    $('#listaSeries').addEventListener('click', function (e) {
      var b = e.target.closest('[data-serie]');
      if (!b) return;
      detenerCine();
      var P0 = panelActivo(), sb = buscarSerie(b.dataset.est, b.dataset.serie);
      if (b.dataset.idx != null && P0.serie === sb) P0.setIdx(+b.dataset.idx);
      else P0.mostrarSerie(sb, b.dataset.idx != null ? +b.dataset.idx : null);
      cerrarLateral();
      actualizarUI();
    });
    $('#bAnterior').addEventListener('click', function () { detenerCine(); var P = panelActivo(); if (P) P.setIdx(P.idx - 1); });
    $('#bSiguiente').addEventListener('click', function () { detenerCine(); var P = panelActivo(); if (P) P.setIdx(P.idx + 1); });
    $('#bPlay').addEventListener('click', alternarCine);
    $('#deslizador').addEventListener('input', function (e) { detenerCine(); var P = panelActivo(); if (P) P.setIdx(+e.target.value - 1); });

    document.addEventListener('keydown', function (e) {
      if ($('#visor').hidden) return;
      if (!$('#ayuda').hidden) { if (e.key === 'Escape') cerrarAyuda(); return; }
      if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
      var P = panelActivo();
      if (!P || !P.serie) return;
      var k = e.key, hecho = true;
      if (k === 'ArrowUp' || k === 'ArrowLeft' || k === 'PageUp') P.setIdx(P.idx - 1);
      else if (k === 'ArrowDown' || k === 'ArrowRight' || k === 'PageDown') P.setIdx(P.idx + 1);
      else if (k === 'Home') P.setIdx(0);
      else if (k === 'End') P.setIdx(P.serie.cortes.length - 1);
      else if (k === '+' || k === '=') P.zoomEn(1.2, { x: P.W / 2, y: P.H / 2 });
      else if (k === '-') P.zoomEn(1 / 1.2, { x: P.W / 2, y: P.H / 2 });
      else if (k === 'r' || k === 'R') P.reiniciar();
      else if (k === ' ') alternarCine();
      else if (k === 'Escape') { app.paneles.forEach(function (p) { p.pend = null; p.op = null; p.pedirRender(); }); cerrarLateral(); cerrarMenus(); }
      else hecho = false;
      if (hecho) { e.preventDefault(); if (e.target.blur && e.target !== document.body) e.target.blur(); }
    });
    window.addEventListener('resize', function () {
      cerrarMenus();
      app.paneles.forEach(function (p) { p.redimensionar(); });
      actualizarNav();
    });
    app.paneles[0].el.classList.add('activo');
  }

  // ------------------------------------------------------------------
  // Ayuda
  // ------------------------------------------------------------------
  function abrirAyuda() { $('#ayuda').hidden = false; $('#bCerrarAyuda').focus(); }
  function cerrarAyuda() { $('#ayuda').hidden = true; }
  $('#bCerrarAyuda').addEventListener('click', cerrarAyuda);
  $('#bEntendido').addEventListener('click', cerrarAyuda);
  $('#ayuda').addEventListener('click', function (e) { if (e.target.id === 'ayuda') cerrarAyuda(); });

  // ------------------------------------------------------------------
  // Portada
  // ------------------------------------------------------------------
  function construirPortada() {
    var p = D.paciente, h = '';
    var estudios = D.estudios;
    h += '<div class="tamano">Tamaño de letra: <button id="pMenos" aria-label="Letra más pequeña">A−</button><button id="pMas" aria-label="Letra más grande">A+</button></div>';
    h += '<header class="portada-cab"><h1>' + esc(CFG.titulo || 'Resonancia Magnética') + '</h1>';
    var RXs = estudios.filter(function (e) { return e.esRx; });
    h += '<p class="sub">' + (RXs.length ? 'Radiografías (' + RXs.map(function (e) { return e.anio; }).join(', ') + ') y ' : '') +
      RM.length + ' resonancias magnéticas (' + RM.map(function (e) { return e.anio; }).join(' y ') + ')</p>';
    h += '<div class="paciente"><div class="nombre">' + esc(nombrePaciente()) + '</div>';
    h += '<div class="dato"><small>Paciente (apellidos)</small><span>' + esc(p.apellidos) + '</span></div>';
    h += '<div class="dato"><small>Fecha de nacimiento</small><span>' + (p.nacimiento ? fechaMedia(p.nacimiento) : '—') + '</span></div>';
    h += '<div class="dato"><small>Sexo</small><span>' + esc(p.sexo || '—') + '</span></div>';
    h += '<div class="dato"><small>N.º de identificación</small><span>' + esc(p.id || '—') + '</span></div>';
    if (CFG.medico) h += '<div class="dato"><small>Para</small><span>' + esc(CFG.medico) + '</span></div>';
    h += '</div></header>';

    if (CFG.mensaje || CFG.contacto) {
      h += '<div class="mensaje">' + (CFG.mensaje ? '<strong>Mensaje para el doctor:</strong>' + esc(CFG.mensaje) : '') +
        (CFG.contacto ? (CFG.mensaje ? '\n\n' : '') + '<strong>Contacto:</strong>' + esc(CFG.contacto) : '') + '</div>';
    }

    // 1) RADIOGRAFÍAS (primero)
    RXs.forEach(function (e) {
      var sr = e.series[0];
      h += '<h2 class="titulo-seccion">1. Radiografías</h2>';
      h += '<article class="tarjeta tarjeta-rx" style="--c:' + e.color + '">';
      h += '<span class="etq">Radiografías · ' + e.anio + '</span>';
      h += '<h2>' + fechaLarga(e.fecha) + '</h2>';
      h += '<p class="desc">' + esc(e.descripcion) + ' · ' + sr.cortes.length + ' placas (fotos)</p>';
      h += '<ul>';
      h += '<li>🏥 <b>Lugar:</b> ' + esc(e.institucion) + '</li>';
      if (e.medico) h += '<li>👩‍⚕️ <b>Médico:</b> ' + esc(e.medico) + '</li>';
      if (e.edad) h += '<li>🎂 <b>Edad en ese estudio:</b> ' + esc(e.edad) + '</li>';
      h += '</ul>';
      h += '<div class="miniaturas rx">' + sr.cortes.map(function (c, k) {
        return '<a href="#estudio/' + e.id + '/' + sr.id + '/' + k + '" title="' + esc(c.titulo) + '"><img src="' + c.miniatura + '" alt="' + esc(c.titulo) + '"><span>' + (k + 1) + '</span></a>';
      }).join('') + '</div>';
      h += '<a class="bgrande" href="#estudio/' + e.id + '">Ver las radiografías</a>';
      h += '</article>';
    });

    // 2) RESONANCIAS
    h += '<h2 class="titulo-seccion">' + (RXs.length ? '2. ' : '') + 'Resonancias magnéticas</h2>';
    h += '<div class="bcomparar-portada"><a class="bgrande verde" href="#comparar">' +
      '<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M12 4v16"/></svg>' +
      'Comparar resonancias ' + RM.map(function (e) { return e.anio; }).join(' y ') + ' lado a lado</a></div>';

    h += '<div class="estudios">';
    RM.slice().reverse().forEach(function (e) {
      var principales = e.series.filter(function (s) { return s.orden < 80; });
      h += '<article class="tarjeta" style="--c:' + e.color + '">';
      h += '<span class="etq">Resonancia ' + e.anio + (e.numero === RM.length ? ' · la más reciente' : ' · anterior') + '</span>';
      h += '<h2>' + fechaLarga(e.fecha) + '</h2>';
      h += '<p class="desc">' + esc(descEstudio(e.descripcion)) + '</p>';
      h += '<ul>';
      h += '<li>🏥 <b>Lugar:</b> ' + esc(e.institucion) + '</li>';
      h += '<li>🧲 <b>Equipo:</b> ' + esc(e.equipo) + (e.campo ? ' · ' + e.campo + ' Tesla' : '') + '</li>';
      if (e.edad) h += '<li>🎂 <b>Edad en ese estudio:</b> ' + esc(e.edad) + '</li>';
      h += '<li>🖼️ <b>' + e.series.length + ' series</b> · ' + e.totalImagenes + ' imágenes</li>';
      h += '</ul>';
      h += '<div class="miniaturas">' + principales.slice(0, 4).map(function (s) { return '<img src="' + s.miniatura + '" alt="' + esc(s.nombre) + '">'; }).join('') + '</div>';
      h += '<a class="bgrande" href="#estudio/' + e.id + '">Ver resonancia de ' + e.anio + '</a>';
      h += '</article>';
    });
    h += '</div>';

    h += '<section class="seccion"><h2>¿Cómo se usa?</h2><div class="pasos">' +
      '<div><b>1</b><p>Toque <strong>“Ver estudio”</strong> o <strong>“Comparar”</strong>.</p></div>' +
      '<div><b>2</b><p>Use los botones <strong>◀ ▶</strong> de abajo para pasar las imágenes.</p></div>' +
      '<div><b>3</b><p>Elija una herramienta: <strong>Regla</strong>, <strong>Zoom</strong>, <strong>Brillo</strong>… El botón <strong>Ayuda</strong> lo explica todo.</p></div>' +
      '</div></section>';

    h += '<section class="seccion"><details class="descargas"><summary>📥 Descargar archivos originales</summary>' +
      '<p>Solo si desea guardarlos o abrir las resonancias (DICOM) en un programa médico (RadiAnt, Horos, OsiriX, etc.). Para mirar las imágenes no hace falta descargar nada.</p>';
    estudios.forEach(function (e) {
      h += '<h3>' + (e.esRx ? 'Radiografías (fotos originales a color)' : 'Resonancia') + ' del ' + fechaMedia(e.fecha) + '</h3>';
      e.series.forEach(function (s) {
        h += '<a href="' + s.zip + '" download><span>' + esc(s.nombre) + ' (' + s.cortes.length + ' imágenes)</span><span>' + s.zipMB + ' MB</span></a>';
      });
    });
    h += '</details></section>';

    h += '<p class="pie">🔒 Información médica confidencial de ' + esc(nombrePaciente()) + '.<br>Por favor no comparta este enlace.</p>';

    $('#inicioContenido').innerHTML = h;
    $('#pMas').addEventListener('click', function () { cambiarEscala(0.1); });
    $('#pMenos').addEventListener('click', function () { cambiarEscala(-0.1); });
    document.title = 'Resonancia — ' + nombrePaciente();
  }

  // ------------------------------------------------------------------
  // Navegación entre portada y visor (#inicio, #estudio/2023, #comparar)
  // ------------------------------------------------------------------
  function ruta() {
    var h = location.hash.replace(/^#/, '');
    var enVisor = h.indexOf('estudio/') === 0 || h === 'comparar';
    $('#inicio').hidden = enVisor;
    $('#visor').hidden = !enVisor;
    document.body.classList.toggle('en-visor', enVisor);
    detenerCine();
    cerrarMenus();
    if (!enVisor) { window.scrollTo(0, 0); return; }
    iniciarVisor();
    if (h === 'comparar') {
      comparar();
    } else {
      var partesRuta = h.split('/');
      var e = D.estudios.filter(function (x) { return x.id === partesRuta[1]; })[0] || D.estudios[D.estudios.length - 1];
      var s = (partesRuta[2] && buscarSerie(e.id, partesRuta[2])) || seriePrincipal(e);
      ponerLayout(1);
      app.estudioLista = e;
      app.paneles[1].vaciar();
      app.paneles[0].mostrarSerie(s, partesRuta[3] != null && partesRuta[3] !== '' ? +partesRuta[3] : null);
      actualizarUI();
    }
    setTimeout(function () { app.paneles.forEach(function (p) { p.redimensionar(); }); }, 30);
    if (!leer('rm-vio-ayuda', false)) {
      guardar('rm-vio-ayuda', true);
      setTimeout(function () { aviso('¿Primera vez? Toque el botón “Ayuda” (arriba a la derecha) para ver cómo se usa.', 5000); }, 800);
    }
  }

  aplicarEscala();
  construirPortada();
  window.addEventListener('hashchange', ruta);
  ruta();

  // Para pruebas automáticas
  window.__visor = { app: app, obtenerCorte: obtenerCorte, D: D };
})();
