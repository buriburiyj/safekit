/* SafeKit local file engine — canvas compression, EXIF strip, ZIP (store), pure-JS PDF writer.
   Nothing in this file touches the network. */
(function () {
  var encoder = new TextEncoder();

  function formatBytes(n) {
    if (n === null || n === undefined || isNaN(n)) return "—";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) {
      var kb = n / 1024;
      return (kb >= 100 ? Math.round(kb) : kb.toFixed(1)) + " KB";
    }
    var mb = n / 1048576;
    return (mb >= 100 ? Math.round(mb) : mb.toFixed(1)) + " MB";
  }

  function loadBitmap(fileOrBlob) {
    if (typeof createImageBitmap === "function") {
      return createImageBitmap(fileOrBlob, { imageOrientation: "from-image" }).catch(function () {
        return createImageBitmap(fileOrBlob);
      }).catch(function () {
        return loadWithImg(fileOrBlob);
      });
    }
    return loadWithImg(fileOrBlob);
  }

  function loadWithImg(fileOrBlob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(fileOrBlob);
      var img = new Image();
      img.onload = function () {
        var bmp = { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, _img: img, _url: url };
        resolve(bmp);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode_failed")); };
      img.src = url;
    });
  }

  function releaseBitmap(bmp) {
    if (!bmp) return;
    if (bmp.close) { try { bmp.close(); } catch (e) {} }
    if (bmp._url) { try { URL.revokeObjectURL(bmp._url); } catch (e) {} }
  }

  async function compressImage(file, opts) {
    opts = opts || {};
    var quality = typeof opts.quality === "number" ? opts.quality : 0.8;
    var maxDim = opts.maxDim || 0;
    var mime = opts.mime || "image/jpeg";
    var bmp = await loadBitmap(file);
    var w = bmp.width, h = bmp.height;
    var scale = 1;
    if (maxDim && Math.max(w, h) > maxDim) scale = maxDim / Math.max(w, h);
    var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
    var canvas = document.createElement("canvas");
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cw, ch);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, cw, ch);
    releaseBitmap(bmp);
    var blob = await new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error("encode_failed")); }, mime, quality);
    });
    canvas.width = 0; canvas.height = 0;
    return { blob: blob, width: cw, height: ch, origWidth: w, origHeight: h };
  }

  // Detect an EXIF APP1 header in the first 128KB of a file (for the "EXIF found → removed" badge)
  async function hasExif(file) {
    try {
      var buf = await file.slice(0, 131072).arrayBuffer();
      var u8 = new Uint8Array(buf);
      var sig = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
      outer: for (var i = 0; i < u8.length - sig.length; i++) {
        for (var j = 0; j < sig.length; j++) if (u8[i + j] !== sig[j]) continue outer;
        return true;
      }
      return false;
    } catch (e) { return false; }
  }

  /* ------------------------------------------------ ZIP (store, no compression) */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function dosDateTime(d) {
    d = d || new Date();
    var time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
    var date = (((Math.max(1980, d.getFullYear()) - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time: time, date: date };
  }

  function buildZip(entries) {
    // entries: [{ name, data: Uint8Array }]
    var parts = [], central = [], offset = 0;
    var dt = dosDateTime();
    entries.forEach(function (en) {
      var nameBytes = encoder.encode(en.name);
      var data = en.data;
      var crc = crc32(data);
      var lh = new Uint8Array(30 + nameBytes.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true); // UTF-8 names
      dv.setUint16(8, 0, true);      // store
      dv.setUint16(10, dt.time, true);
      dv.setUint16(12, dt.date, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      parts.push(lh, data);

      var ch = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dt.time, true);
      cv.setUint16(14, dt.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    var cdOffset = offset, cdSize = 0;
    central.forEach(function (c) { parts.push(c); cdSize += c.length; });
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, cdOffset, true);
    ev.setUint16(20, 0, true);
    parts.push(eocd);
    return new Blob(parts, { type: "application/zip" });
  }

  /* ------------------------------------------------ PDF (single JPEG per page, A4) */
  function buildPdf(jpegs) {
    // jpegs: [{ data: Uint8Array, width, height }]
    var parts = [], len = 0;
    function push(u8) { parts.push(u8); len += u8.length; }
    function ascii(s) { push(encoder.encode(s)); }

    var A4W = 595.28, A4H = 841.89, M = 22;
    var n = jpegs.length;
    var kids = [];
    for (var i = 0; i < n; i++) kids.push((3 + i * 3) + " 0 R");

    var offsets = {};
    function beginObj(num) { offsets[num] = len; ascii(num + " 0 obj\n"); }
    function endObj() { ascii("endobj\n"); }

    ascii("%PDF-1.4\n");
    push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

    beginObj(1);
    ascii("<< /Type /Catalog /Pages 2 0 R >>\n"); endObj();

    beginObj(2);
    ascii("<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + n + " >>\n"); endObj();

    jpegs.forEach(function (img, idx) {
      var pageNum = 3 + idx * 3, contentNum = pageNum + 1, imgNum = pageNum + 2;
      var landscape = img.width > img.height;
      var pw = landscape ? A4H : A4W, ph = landscape ? A4W : A4H;
      var scale = Math.min((pw - 2 * M) / img.width, (ph - 2 * M) / img.height);
      var dw = img.width * scale, dh = img.height * scale;
      var x = (pw - dw) / 2, y = (ph - dh) / 2;

      beginObj(pageNum);
      ascii("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pw.toFixed(2) + " " + ph.toFixed(2) + "] " +
        "/Resources << /XObject << /Im0 " + imgNum + " 0 R >> >> /Contents " + contentNum + " 0 R >>\n");
      endObj();

      var stream = "q " + dw.toFixed(2) + " 0 0 " + dh.toFixed(2) + " " + x.toFixed(2) + " " + y.toFixed(2) + " cm /Im0 Do Q\n";
      beginObj(contentNum);
      ascii("<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream\n"); endObj();

      beginObj(imgNum);
      ascii("<< /Type /XObject /Subtype /Image /Width " + img.width + " /Height " + img.height +
        " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + img.data.length + " >>\nstream\n");
      push(img.data);
      ascii("\nendstream\n"); endObj();
    });

    var maxObj = 2 + n * 3;
    var xrefOffset = len;
    var xref = "xref\n0 " + (maxObj + 1) + "\n0000000000 65535 f \n";
    for (var k = 1; k <= maxObj; k++) {
      xref += String(offsets[k]).padStart(10, "0") + " 00000 n \n";
    }
    ascii(xref);
    ascii("trailer\n<< /Size " + (maxObj + 1) + " /Root 1 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF\n");
    return new Blob(parts, { type: "application/pdf" });
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { URL.revokeObjectURL(url); } catch (e) {}
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 4000);
  }

  window.SAFEKIT_FILES = {
    formatBytes: formatBytes,
    compressImage: compressImage,
    hasExif: hasExif,
    buildZip: buildZip,
    buildPdf: buildPdf,
    downloadBlob: downloadBlob,
    crc32: crc32
  };
})();
