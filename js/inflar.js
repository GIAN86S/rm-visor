/*
 * Descompresor DEFLATE en JavaScript puro (respaldo para navegadores
 * antiguos sin DecompressionStream). Basado en el algoritmo de "puff".
 * inflarRaw(Uint8Array datos, número tamañoEsperado) -> Uint8Array
 */
(function (global) {
  'use strict';

  var LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var ORDEN = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function construir(longitudes, n) {
    var cuenta = new Uint16Array(16), despl = new Uint16Array(16), simbolos = new Uint16Array(n), i;
    for (i = 0; i < n; i++) cuenta[longitudes[i]]++;
    cuenta[0] = 0;
    for (i = 1; i < 16; i++) despl[i] = despl[i - 1] + cuenta[i - 1];
    for (i = 0; i < n; i++) if (longitudes[i]) simbolos[despl[longitudes[i]]++] = i;
    return { cuenta: cuenta, simbolos: simbolos };
  }

  var FIJA_L, FIJA_D;
  (function () {
    var l = new Uint8Array(288), i;
    for (i = 0; i < 144; i++) l[i] = 8;
    for (; i < 256; i++) l[i] = 9;
    for (; i < 280; i++) l[i] = 7;
    for (; i < 288; i++) l[i] = 8;
    FIJA_L = construir(l, 288);
    var d = new Uint8Array(30);
    for (i = 0; i < 30; i++) d[i] = 5;
    FIJA_D = construir(d, 30);
  })();

  function inflarRaw(src, tamano) {
    var pos = 0, buf = 0, nbits = 0;
    var out = new Uint8Array(tamano || Math.max(1024, src.length * 4)), op = 0;

    function bits(n) {
      while (nbits < n) {
        if (pos >= src.length) throw new Error('Datos incompletos');
        buf |= src[pos++] << nbits;
        nbits += 8;
      }
      var v = buf & ((1 << n) - 1);
      buf >>>= n;
      nbits -= n;
      return v;
    }
    function asegurar(n) {
      if (op + n <= out.length) return;
      var nl = out.length * 2;
      while (nl < op + n) nl *= 2;
      var o = new Uint8Array(nl);
      o.set(out.subarray(0, op));
      out = o;
    }
    function decodificar(h) {
      var codigo = 0, primero = 0, indice = 0, len, c;
      for (len = 1; len < 16; len++) {
        codigo |= bits(1);
        c = h.cuenta[len];
        if (codigo - c < primero) return h.simbolos[indice + (codigo - primero)];
        indice += c;
        primero += c;
        primero <<= 1;
        codigo <<= 1;
      }
      throw new Error('Codigo invalido');
    }
    function bloque(hl, hd) {
      for (;;) {
        var s = decodificar(hl);
        if (s < 256) {
          asegurar(1);
          out[op++] = s;
        } else if (s === 256) {
          return;
        } else {
          s -= 257;
          var len = LBASE[s] + bits(LEXT[s]);
          var ds = decodificar(hd);
          var dist = DBASE[ds] + bits(DEXT[ds]);
          if (dist > op) throw new Error('Distancia invalida');
          asegurar(len);
          for (var k = 0; k < len; k++, op++) out[op] = out[op - dist];
        }
      }
    }

    var final;
    do {
      final = bits(1);
      var tipo = bits(2);
      if (tipo === 0) {
        buf = 0; nbits = 0;
        var n = src[pos] | (src[pos + 1] << 8);
        pos += 4;
        asegurar(n);
        out.set(src.subarray(pos, pos + n), op);
        pos += n; op += n;
      } else if (tipo === 1) {
        bloque(FIJA_L, FIJA_D);
      } else if (tipo === 2) {
        var hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        var lens = new Uint8Array(19), i;
        for (i = 0; i < hclen; i++) lens[ORDEN[i]] = bits(3);
        var hc = construir(lens, 19);
        var todas = new Uint8Array(hlit + hdist);
        i = 0;
        while (i < hlit + hdist) {
          var sym = decodificar(hc), rep, val = 0;
          if (sym < 16) { todas[i++] = sym; continue; }
          if (sym === 16) { if (i === 0) throw new Error('Repeticion invalida'); val = todas[i - 1]; rep = 3 + bits(2); }
          else if (sym === 17) rep = 3 + bits(3);
          else rep = 11 + bits(7);
          while (rep--) todas[i++] = val;
        }
        bloque(construir(todas.subarray(0, hlit), hlit), construir(todas.subarray(hlit), hdist));
      } else {
        throw new Error('Bloque invalido');
      }
    } while (!final);

    return op === out.length ? out : out.subarray(0, op);
  }

  global.inflarRaw = inflarRaw;
  if (typeof module !== 'undefined') module.exports = inflarRaw;
})(typeof window !== 'undefined' ? window : globalThis);
