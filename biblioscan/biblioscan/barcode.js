/* BiblioScan - lettura del codice a barre ISBN da una foto.
 *
 * Perché non basta "decodeFromImage": le foto dell'iPhone sono enormi (12 MP) e il codice a barre
 * è spesso una piccola parte dell'immagine, a volte ruotata. Qui l'immagine viene ridimensionata a
 * più scale, ritagliata in più zone e ruotata, con due algoritmi di binarizzazione; si accetta
 * solo un ISBN con check digit corretto (978/979), così le letture sbagliate vengono scartate.
 *
 * Funziona sia nel browser (window.BiblioBarcode) sia in Node (per i test).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BiblioBarcode = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clean(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^0-9X]/g, ''); }

  function check13(d) {
    var sum = 0;
    for (var i = 0; i < 12; i++) sum += (i % 2 === 0 ? 1 : 3) * Number(d[i]);
    return (10 - (sum % 10)) % 10;
  }
  function isValid13(d) { return /^97[89]\d{10}$/.test(d) && Number(d[12]) === check13(d); }
  function isValid10(d) {
    if (!/^\d{9}[\dX]$/.test(d)) return false;
    var sum = 0;
    for (var i = 0; i < 10; i++) sum += (10 - i) * (d[i] === 'X' ? 10 : Number(d[i]));
    return sum % 11 === 0;
  }
  // ISBN-13 valido a partire da un testo letto (accetta anche un ISBN-10), altrimenti null.
  function toIsbn13(text) {
    var d = clean(text);
    if (d.length === 13 && isValid13(d)) return d;
    if (d.length === 10 && isValid10(d)) { var b = '978' + d.slice(0, 9); return b + check13(b + '0'); }
    return null;
  }

  function buildHints(ZX) {
    var hints = new Map();
    hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, [
      ZX.BarcodeFormat.EAN_13, ZX.BarcodeFormat.EAN_8, ZX.BarcodeFormat.UPC_A, ZX.BarcodeFormat.CODE_128
    ]);
    hints.set(ZX.DecodeHintType.TRY_HARDER, true);
    return hints;
  }

  function render(img, crop, scale, rot, makeCanvas) {
    var dw = Math.max(1, Math.round(crop.sw * scale));
    var dh = Math.max(1, Math.round(crop.sh * scale));
    var swap = rot === 90 || rot === 270;
    var c = makeCanvas(swap ? dh : dw, swap ? dw : dh);
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.save();
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(rot * Math.PI / 180);
    ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    return c;
  }

  var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };

  /**
   * ZX: la libreria @zxing/library (global ZXing nel browser)
   * img: elemento immagine già caricato; makeCanvas(w, h): crea un canvas
   * Restituisce { isbn, attempts } oppure { isbn: null, attempts }.
   */
  async function decodeImage(ZX, img, makeCanvas, opts) {
    opts = opts || {};
    var iw = img.naturalWidth || img.width;
    var ih = img.naturalHeight || img.height;
    var reader = new ZX.MultiFormatReader();
    reader.setHints(buildHints(ZX));

    // Zone: immagine intera, metà bassa (il codice è quasi sempre in basso sul retro), centro, metà alta.
    var zones = [
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 0, y: 0.4, w: 1, h: 0.6 },
      { x: 0.05, y: 0.2, w: 0.9, h: 0.6 },
      { x: 0, y: 0, w: 1, h: 0.6 },
      { x: 0.25, y: 0.35, w: 0.75, h: 0.65 }
    ];
    var targets = [1400, 900, 600];
    var rotations = [0, 90, 270, 180];
    var binarizers = [ZX.HybridBinarizer, ZX.GlobalHistogramBinarizer];
    var attempts = 0;

    for (var zi = 0; zi < zones.length; zi++) {
      var z = zones[zi];
      var crop = { sx: Math.round(z.x * iw), sy: Math.round(z.y * ih), sw: Math.round(z.w * iw), sh: Math.round(z.h * ih) };
      for (var ti = 0; ti < targets.length; ti++) {
        var scale = Math.min(1, targets[ti] / Math.max(crop.sw, crop.sh));
        for (var ri = 0; ri < rotations.length; ri++) {
          var canvas = render(img, crop, scale, rotations[ri], makeCanvas);
          for (var bi = 0; bi < binarizers.length; bi++) {
            attempts++;
            try {
              var lum = new ZX.HTMLCanvasElementLuminanceSource(canvas);
              var bitmap = new ZX.BinaryBitmap(new binarizers[bi](lum));
              var result = reader.decode(bitmap);
              var isbn = toIsbn13(result.getText());
              if (isbn) return { isbn: isbn, attempts: attempts };
            } catch (e) { /* nessun codice in questo tentativo */ }
          }
          if (attempts % 4 === 0) {
            if (opts.onProgress) opts.onProgress(attempts);
            await tick(); // lascia respirare l'interfaccia
          }
        }
      }
    }
    return { isbn: null, attempts: attempts };
  }

  return { decodeImage: decodeImage, toIsbn13: toIsbn13, isValid13: isValid13, isValid10: isValid10, check13: check13, buildHints: buildHints };
});
