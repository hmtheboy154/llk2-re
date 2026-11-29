/* ==========================================================================
   KAWAI連連看2 — Pure Client-Side Browser Asset Extractor (JS)
   1:1 port of tools/unpack_aspack.py + tools/extract_assets.py + ZIP reader
   Runs 100% locally in the browser — original binaries never leave the device.
   ========================================================================== */
(function (root) {
  "use strict";

  var KNOWN_HASHES = {
    "72c8a9882badac35faf618e40b751d4c11d1f1cdf935fb94043c41afdba64c7a": "v1.02 (D4s.exe)",
    "d5306b7fdc3125259d49cee9054eaffebf67237f9240da82b244b932af7c919b": "v1.00-cn (lianliankan2.ExE)"
  };

  var FORM_MAIN_NAMES = [
    "Form_Main_Icon",
    "Pic_Title_Picture",
    "Pic_Level_6_Picture",
    "Pic_Level_5_Picture",
    "Pic_Level_4_Picture",
    "Pic_Level_3_Picture",
    "Pic_Level_2_Picture",
    "Pic_Level_1_Picture",
    "Pic_Level_0_Picture",
    "Pic_Data_Picture",
    "Pic_MjData_Picture"
  ];

  var LEN_BASE = [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 28,
    32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224
  ];

  var LEN_EXTRA = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5
  ];

  var DIST_EXTRA = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
    7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14,
    15, 15, 16, 16, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17,
    17, 17, 18, 18, 18, 18, 18, 18, 18, 18
  ];

  var DIST_BASE = (function () {
    var out = new Int32Array(DIST_EXTRA.length);
    var acc = 0;
    for (var i = 0; i < DIST_EXTRA.length; i++) {
      out[i] = acc;
      acc += (1 << DIST_EXTRA[i]);
    }
    return out;
  })();

  var STUB_SIGNATURE = [0x60, 0xE8, 0x03, 0x00, 0x00, 0x00, 0xE9, 0xEB, 0x04, 0x5D, 0x45, 0x55, 0xC3];

  function u16(buf, off) {
    return (buf[off] | (buf[off + 1] << 8)) >>> 0;
  }

  function u32(buf, off) {
    return (
      (buf[off]) |
      (buf[off + 1] << 8) |
      (buf[off + 2] << 16) |
      (buf[off + 3] << 24)
    ) >>> 0;
  }

  function writeU32(buf, off, val) {
    buf[off] = val & 0xFF;
    buf[off + 1] = (val >>> 8) & 0xFF;
    buf[off + 2] = (val >>> 16) & 0xFF;
    buf[off + 3] = (val >>> 24) & 0xFF;
  }

  function findBytes(haystack, needle, start, end) {
    var lim = (end === undefined ? haystack.length : Math.min(end, haystack.length)) - needle.length;
    var first = needle[0];
    outer: for (var i = start || 0; i <= lim; i++) {
      if (haystack[i] !== first) continue;
      for (var j = 1; j < needle.length; j++) {
        if (haystack[i + j] !== needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  }

  function bytesToAscii(buf, off, len) {
    var s = "";
    for (var i = 0; i < len; i++) {
      var c = buf[off + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function bytesToUtf16LE(buf, off, charCount) {
    var s = "";
    for (var i = 0; i < charCount; i++) {
      s += String.fromCharCode(u16(buf, off + i * 2));
    }
    return s;
  }

  /* ---- ASPack 2.12 Bitstream & Canonical Huffman ---- */

  function BitReader(buf, offset) {
    this.buf = buf;
    this.pos = offset;
    this.bitsAvail = 32;
    this.bitbuf = 0;
    this.blen = buf.length;
  }

  BitReader.prototype.fill = function () {
    while (this.bitsAvail >= 8) {
      var b = this.pos < this.blen ? this.buf[this.pos] : 0;
      this.pos++;
      this.bitbuf = (((this.bitbuf << 8) >>> 0) | b) >>> 0;
      this.bitsAvail -= 8;
    }
  };

  BitReader.prototype.readBits = function (n) {
    if (n === 0) return 0;
    this.fill();
    var shift = 8 - this.bitsAvail;
    var val = shift >= 0 ? (this.bitbuf >>> shift) : ((this.bitbuf << (-shift)) >>> 0);
    val = (val & 0xFFFFFF) >>> (24 - n);
    this.bitsAvail += n;
    return val;
  };

  BitReader.prototype.peek24MsbAligned = function () {
    this.fill();
    var shift = 8 - this.bitsAvail;
    var val = shift >= 0 ? (this.bitbuf >>> shift) : ((this.bitbuf << (-shift)) >>> 0);
    return (val & 0xFFFE00) >>> 0;
  };

  function HuffTable(numSyms) {
    this.numSyms = numSyms;
    this.minCode = new Uint32Array(17);
    this.delta = new Int32Array(16);
    this.syms = new Uint16Array(numSyms);
    this.fastLut = new Uint8Array(256);
  }

  HuffTable.prototype.build = function (lengths, offset) {
    var off = offset || 0;
    var counts = new Int32Array(16);
    for (var i = 0; i < this.numSyms; i++) {
      counts[lengths[off + i]]++;
    }

    this.minCode.fill(0);
    this.delta.fill(0);
    this.fastLut.fill(0);

    var code = 0;
    var prevFast = 0;
    var shift = 23;
    var running = 0;
    var cursors = new Int32Array(16);

    for (var bitlen = 1; bitlen < 16; bitlen++) {
      this.minCode[bitlen] = code >>> 0;
      this.delta[bitlen] = running;
      cursors[bitlen] = running;
      running += counts[bitlen];
      code += counts[bitlen] * Math.pow(2, shift);
      if (code > 0x1000000) {
        throw new Error("Invalid canonical Huffman code space");
      }
      if (shift >= 16) {
        var top = code >>> 16;
        for (var f = prevFast; f < top; f++) {
          this.fastLut[f] = bitlen;
        }
        prevFast = top;
      }
      shift--;
    }
    this.minCode[16] = code >>> 0;
    if (code !== 0x1000000) {
      throw new Error("Incomplete Huffman tree: 0x" + code.toString(16));
    }

    for (var sym = 0; sym < this.numSyms; sym++) {
      var bl = lengths[off + sym];
      if (bl !== 0) {
        var pos = cursors[bl];
        this.syms[pos] = sym;
        cursors[bl] = pos + 1;
      }
    }
  };

  HuffTable.prototype.decode = function (br) {
    var val = br.peek24MsbAligned();
    var mc = this.minCode;
    var bitlen;
    if (val < mc[9]) {
      bitlen = this.fastLut[val >>> 16];
    } else if (val < mc[11]) {
      bitlen = val < mc[10] ? 9 : 10;
    } else if (val < mc[12]) {
      bitlen = 11;
    } else if (val < mc[13]) {
      bitlen = 12;
    } else if (val < mc[14]) {
      bitlen = 13;
    } else if (val < mc[15]) {
      bitlen = 14;
    } else {
      bitlen = 15;
    }
    br.bitsAvail += bitlen;
    var idx = this.delta[bitlen] + ((val - mc[bitlen]) >>> (24 - bitlen));
    return this.syms[idx];
  };

  function decompressSection(srcBuf, srcOff, dstLen) {
    var br = new BitReader(srcBuf, srcOff);
    var mainTree = new HuffTable(721);
    var lenTree = new HuffTable(28);
    var distTree = new HuffTable(8);
    var codelenTree = new HuffTable(19);

    var prevLengths = new Uint8Array(757);
    var clLengths = new Uint8Array(19);
    var lengths = new Uint8Array(757);
    var useDistTree = false;
    var lru0 = 0, lru1 = 0, lru2 = 0;

    function readTrees() {
      var flag = br.readBits(1);
      if (flag === 0) {
        prevLengths.fill(0);
      }
      for (var c = 0; c < 19; c++) {
        clLengths[c] = br.readBits(4);
      }
      codelenTree.build(clLengths, 0);

      lengths.fill(0);
      var i = 0;
      while (i < 757) {
        var sym = codelenTree.decode(br);
        if (sym < 16) {
          lengths[i] = (prevLengths[i] + sym) & 0xF;
          i++;
        } else if (sym === 16) {
          var rep = br.readBits(2) + 3;
          var prevVal = lengths[i - 1];
          while (rep > 0 && i < 757) {
            lengths[i++] = prevVal;
            rep--;
          }
        } else {
          var zrep = (sym === 17) ? (br.readBits(3) + 3) : (br.readBits(7) + 11);
          while (zrep > 0 && i < 757) {
            lengths[i++] = 0;
            zrep--;
          }
        }
      }

      mainTree.build(lengths, 0);
      lenTree.build(lengths, 721);
      distTree.build(lengths, 749);
      useDistTree = false;
      for (var d = 749; d < 757; d++) {
        if (lengths[d] !== 3) {
          useDistTree = true;
          break;
        }
      }
      prevLengths.set(lengths);
    }

    readTrees();
    var out = new Uint8Array(dstLen);
    var outPos = 0;

    while (outPos < dstLen) {
      var sym = mainTree.decode(br);
      if (sym < 256) {
        out[outPos++] = sym;
      } else if (sym < 720) {
        var v = sym - 256;
        var distSlot = v >>> 3;
        var lenLow = v & 7;
        var matchLen = lenLow + 2;
        if (lenLow === 7) {
          var lsym = lenTree.decode(br);
          matchLen += LEN_BASE[lsym] + br.readBits(LEN_EXTRA[lsym]);
        }

        var dbase = DIST_BASE[distSlot];
        var dextra = DIST_EXTRA[distSlot];
        var distCode;
        if (useDistTree && dextra >= 3) {
          var high = br.readBits(dextra - 3);
          var low = distTree.decode(br);
          distCode = dbase + (high << 3) + low;
        } else {
          distCode = dbase + br.readBits(dextra);
        }

        var actualDist;
        if (distCode === 0) {
          actualDist = lru0;
        } else if (distCode === 1) {
          actualDist = lru1;
          lru1 = lru0;
          lru0 = actualDist;
        } else if (distCode === 2) {
          actualDist = lru2;
          lru2 = lru0;
          lru0 = actualDist;
        } else {
          actualDist = distCode - 3;
          lru2 = lru1;
          lru1 = lru0;
          lru0 = actualDist;
        }

        var srcIdx = outPos - (actualDist + 1);
        for (var k = 0; k < matchLen; k++) {
          out[outPos++] = out[srcIdx++];
        }
      } else {
        readTrees();
      }
    }
    return out;
  }

  function unfilterE8E9(buf) {
    var limit = buf.length - 6;
    var i = 0;
    while (i < limit) {
      var b = buf[i];
      if (b === 0xE8 || b === 0xE9) {
        var val = u32(buf, i + 1);
        writeU32(buf, i + 1, (val - i) >>> 0);
        i += 5;
      } else {
        i += 1;
      }
    }
  }

  function parsePeHeaders(raw) {
    if (raw.length < 0x40 || raw[0] !== 0x4D || raw[1] !== 0x5A) {
      throw new Error("Not an MZ/PE executable");
    }
    var eLfanew = u32(raw, 0x3C);
    if (eLfanew + 24 > raw.length ||
        raw[eLfanew] !== 0x50 || raw[eLfanew + 1] !== 0x45 ||
        raw[eLfanew + 2] !== 0 || raw[eLfanew + 3] !== 0) {
      throw new Error("Invalid PE signature");
    }
    var nsec = u16(raw, eLfanew + 6);
    var optSize = u16(raw, eLfanew + 20);
    var oh = eLfanew + 24;
    var epRva = u32(raw, oh + 16);
    var imageBase = u32(raw, oh + 28);
    var sizeOfImage = u32(raw, oh + 56);
    var sizeOfHeaders = u32(raw, oh + 60);
    var secOff = oh + optSize;

    var sections = [];
    for (var i = 0; i < nsec; i++) {
      var off = secOff + i * 40;
      sections.push({
        name: bytesToAscii(raw, off, 8),
        vsize: u32(raw, off + 8),
        va: u32(raw, off + 12),
        rawSize: u32(raw, off + 16),
        rawPtr: u32(raw, off + 20),
        chars: u32(raw, off + 36)
      });
    }
    return {
      eLfanew: eLfanew,
      oh: oh,
      optSize: optSize,
      epRva: epRva,
      imageBase: imageBase,
      sizeOfImage: sizeOfImage,
      sizeOfHeaders: sizeOfHeaders,
      sections: sections
    };
  }

  function findSectionByRva(sections, rva) {
    for (var i = 0; i < sections.length; i++) {
      var s = sections[i];
      var span = Math.max(s.vsize, s.rawSize);
      if (rva >= s.va && rva < s.va + span) return s;
    }
    return null;
  }

  function unpackPeBytes(raw) {
    var info = parsePeHeaders(raw);
    var sections = info.sections;
    var epSec = findSectionByRva(sections, info.epRva);
    if (!epSec) {
      throw new Error("EP RVA 0x" + info.epRva.toString(16) + " not in any section");
    }
    var epOff = epSec.rawPtr + (info.epRva - epSec.va);
    var isAspack = true;
    for (var k = 0; k < STUB_SIGNATURE.length; k++) {
      if (raw[epOff + k] !== STUB_SIGNATURE[k]) {
        isAspack = false;
        break;
      }
    }
    if (!isAspack) {
      throw new Error("Unsupported executable packer (expected original ASPack 2.12 D4s.exe or lianliankan2.ExE)");
    }

    var stubRva = epSec.va;
    var stubFile = epSec.rawPtr;

    var imgEnd = 0;
    for (var i = 0; i < sections.length; i++) {
      var s = sections[i];
      imgEnd = Math.max(imgEnd, s.va + Math.max(s.vsize, s.rawSize));
    }
    var imgSize = Math.max(info.sizeOfImage, (imgEnd + 0xFFF) & ~0xFFF);
    var image = new Uint8Array(imgSize);
    var hdrCopy = Math.min(info.sizeOfHeaders, raw.length, image.length);
    image.set(raw.subarray(0, hdrCopy), 0);

    for (var j = 0; j < sections.length; j++) {
      var sec = sections[j];
      if (sec.rawSize && sec.rawPtr) {
        var endPtr = Math.min(sec.rawPtr + sec.rawSize, raw.length);
        image.set(raw.subarray(sec.rawPtr, endPtr), sec.va);
      }
    }

    var tblOff = stubFile + 0x57C;
    var idx = 0;
    while (true) {
      var secRva = u32(raw, tblOff + idx * 8);
      var dstLen = u32(raw, tblOff + idx * 8 + 4);
      if (secRva === 0) break;
      if (secRva < stubRva) {
        var dec = decompressSection(image, secRva, dstLen);
        if (idx === 0) {
          unfilterE8E9(dec);
        }
        image.set(dec, secRva);
      }
      idx++;
    }

    return { image: image, info: info };
  }

  /* ---- VB5 FRX & PE Resource Extraction ---- */

  function guessExt(blob) {
    if (blob.length >= 4 && blob[0] === 0 && blob[1] === 0 && blob[2] === 1 && blob[3] === 0) return ".ico";
    if (blob.length >= 2 && blob[0] === 0xFF && blob[1] === 0xD8) return ".jpg";
    if (blob.length >= 4 && blob[0] === 0x47 && blob[1] === 0x49 && blob[2] === 0x46 && blob[3] === 0x38) return ".gif";
    if (blob.length >= 2 && blob[0] === 0x42 && blob[1] === 0x4D) return ".bmp";
    return ".bin";
  }

  function extractFormMedia(image, formName) {
    var pat = new Uint8Array(2 + formName.length + 2);
    pat[0] = formName.length & 0xFF;
    pat[1] = (formName.length >>> 8) & 0xFF;
    for (var i = 0; i < formName.length; i++) {
      pat[2 + i] = formName.charCodeAt(i);
    }
    pat[2 + formName.length] = 0x00;
    pat[3 + formName.length] = 0x0D;

    var idx = findBytes(image, pat, 0, image.length);
    if (idx < 9) {
      throw new Error("VB5 form anchor not found: " + formName);
    }
    var propsLen = u32(image, idx - 9);
    var p = idx;
    var lim = Math.min(image.length, idx - 5 + propsLen);
    var magic = [0x6C, 0x74, 0x00, 0x00];
    var blobs = [];

    while (true) {
      var h = findBytes(image, magic, p, lim);
      if (h < 0 || h < 4 || h + 8 > lim) break;
      var outer = u32(image, h - 4);
      var inner = u32(image, h + 4);
      if (inner > 16 && outer === inner + 8 && h + 8 + inner <= lim) {
        var blob = image.slice(h + 8, h + 8 + inner);
        if (guessExt(blob) !== ".bin") {
          blobs.push(blob);
          p = h + 8 + inner;
          continue;
        }
      }
      p = h + 1;
    }
    return blobs;
  }

  function parseRsrcEntries(image, rsrcRva) {
    var out = [];
    function walk(dirOff, path) {
      if (rsrcRva + dirOff + 16 > image.length) return;
      var namedCnt = u16(image, rsrcRva + dirOff + 12);
      var idCnt = u16(image, rsrcRva + dirOff + 14);
      var total = namedCnt + idCnt;
      for (var i = 0; i < total; i++) {
        var ent = rsrcRva + dirOff + 16 + i * 8;
        if (ent + 8 > image.length) break;
        var nameOrId = u32(image, ent);
        var offTo = u32(image, ent + 4);
        var key;
        if ((nameOrId & 0x80000000) !== 0) {
          var strRva = rsrcRva + (nameOrId & 0x7FFFFFFF);
          var slen = u16(image, strRva);
          key = bytesToUtf16LE(image, strRva + 2, slen);
        } else {
          key = nameOrId;
        }
        var nextPath = path.concat([key]);
        if ((offTo & 0x80000000) !== 0) {
          walk(offTo & 0x7FFFFFFF, nextPath);
        } else {
          var dRva = rsrcRva + offTo;
          var dataRva = u32(image, dRva);
          var dataSz = u32(image, dRva + 4);
          var blob = image.slice(dataRva, dataRva + dataSz);
          out.push({ path: nextPath, blob: blob });
        }
      }
    }
    walk(0, []);
    return out;
  }

  async function sha256Hex(uint8) {
    var subtle = (typeof crypto !== "undefined" && crypto.subtle) ? crypto.subtle : null;
    if (!subtle && typeof require === "function") {
      return require("crypto").createHash("sha256").update(uint8).digest("hex");
    }
    var digest = await subtle.digest("SHA-256", uint8);
    var arr = new Uint8Array(digest);
    var hex = "";
    for (var i = 0; i < arr.length; i++) {
      hex += arr[i].toString(16).padStart(2, "0");
    }
    return hex;
  }

  async function extractFromExeBytes(raw, options) {
    options = options || {};
    var sha256 = await sha256Hex(raw);
    var edition = KNOWN_HASHES[sha256] || null;
    if (!edition && !options.allowUnknownHash) {
      var err = new Error("Unrecognized EXE SHA-256 (" + sha256.slice(0, 16) + "...). Expected official D4s.exe (v1.02) or lianliankan2.ExE (v1.00-cn).");
      err.code = "HASH_MISMATCH";
      err.sha256 = sha256;
      throw err;
    }

    var unpacked = unpackPeBytes(raw);
    var image = unpacked.image;
    var info = unpacked.info;
    var files = {};

    var mainBlobs = extractFormMedia(image, "Form_Main");
    if (mainBlobs.length !== FORM_MAIN_NAMES.length) {
      throw new Error("Expected " + FORM_MAIN_NAMES.length + " Form_Main blobs, got " + mainBlobs.length);
    }
    for (var i = 0; i < FORM_MAIN_NAMES.length; i++) {
      var slot = FORM_MAIN_NAMES[i];
      var blob = mainBlobs[i];
      var ext = guessExt(blob);
      var relPath = (ext === ".ico" ? "icons/" : "images/") + slot + ext;
      files[relPath] = blob;
    }

    var extraForms = [
      ["Form_Explain", "Form_Explain_Picture"],
      ["Form_Author", "Form_Author_Picture"]
    ];
    for (var ef = 0; ef < extraForms.length; ef++) {
      var eblobs = extractFormMedia(image, extraForms[ef][0]);
      if (eblobs.length !== 1) {
        throw new Error("Expected 1 blob in " + extraForms[ef][0] + ", got " + eblobs.length);
      }
      files["images/" + extraForms[ef][1] + guessExt(eblobs[0])] = eblobs[0];
    }

    var ddir = info.oh + 96;
    var rsrcRva = u32(image, ddir + 2 * 8);
    var entries = parseRsrcEntries(image, rsrcRva);
    var wavCount = 0;
    var midCount = 0;
    for (var r = 0; r < entries.length; r++) {
      var p = entries[r].path;
      if (p.length < 2) continue;
      if (p[0] === "CUSTOM") {
        files["sfx/" + p[1] + ".wav"] = entries[r].blob;
        wavCount++;
      } else if (p[0] === "MIDI") {
        files["midi/" + p[1] + ".mid"] = entries[r].blob;
        midCount++;
      }
    }

    if (wavCount < 6 || midCount < 3) {
      throw new Error("Incomplete audio resources extracted (WAV=" + wavCount + ", MIDI=" + midCount + ")");
    }

    return {
      kind: "exe",
      sha256: sha256,
      edition: edition || "Custom / Modified EXE",
      files: files,
      fileCount: Object.keys(files).length
    };
  }

  /* ---- Zero-Dependency Browser ZIP Reader (STORE + DEFLATE via DecompressionStream) ---- */

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream !== "undefined") {
      var ds = new DecompressionStream("deflate-raw");
      var writer = ds.writable.getWriter();
      var writePromise = writer.write(compressedBytes).then(function () { return writer.close(); });
      var reader = ds.readable.getReader();
      var chunks = [];
      var totalLen = 0;
      while (true) {
        var res = await reader.read();
        if (res.done) break;
        chunks.push(res.value);
        totalLen += res.value.length;
      }
      await writePromise;
      var merged = new Uint8Array(totalLen);
      var off = 0;
      for (var i = 0; i < chunks.length; i++) {
        merged.set(chunks[i], off);
        off += chunks[i].length;
      }
      return merged;
    }
    if (typeof require === "function") {
      return new Uint8Array(require("zlib").inflateRawSync(compressedBytes));
    }
    throw new Error("Browser does not support DecompressionStream('deflate-raw')");
  }

  async function parseZipEntries(raw) {
    // Locate End of Central Directory (0x06054b50)
    var minOff = Math.max(0, raw.length - 65557);
    var eocd = -1;
    for (var pos = raw.length - 22; pos >= minOff; pos--) {
      if (raw[pos] === 0x50 && raw[pos + 1] === 0x4B && raw[pos + 2] === 0x05 && raw[pos + 3] === 0x06) {
        eocd = pos;
        break;
      }
    }
    if (eocd < 0) {
      throw new Error("Invalid ZIP archive (End of Central Directory not found)");
    }
    var cdEntries = u16(raw, eocd + 10);
    var cdOffset = u32(raw, eocd + 16);
    var decoder = new TextDecoder("utf-8", { fatal: false });
    var out = [];
    var cur = cdOffset;

    for (var i = 0; i < cdEntries; i++) {
      if (u32(raw, cur) !== 0x02014B50) break;
      var method = u16(raw, cur + 10);
      var compSize = u32(raw, cur + 20);
      var nameLen = u16(raw, cur + 28);
      var extraLen = u16(raw, cur + 30);
      var commentLen = u16(raw, cur + 32);
      var localHdrOff = u32(raw, cur + 42);
      var name = decoder.decode(raw.subarray(cur + 46, cur + 46 + nameLen)).replace(/\\/g, "/");
      cur += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith("/")) continue;
      if (u32(raw, localHdrOff) !== 0x04034B50) continue;
      var lhNameLen = u16(raw, localHdrOff + 26);
      var lhExtraLen = u16(raw, localHdrOff + 28);
      var dataStart = localHdrOff + 30 + lhNameLen + lhExtraLen;
      var compData = raw.subarray(dataStart, dataStart + compSize);

      var fileBytes;
      if (method === 0) {
        fileBytes = compData.slice();
      } else if (method === 8) {
        fileBytes = await inflateRaw(compData);
      } else {
        throw new Error("Unsupported ZIP compression method (" + method + ") for " + name);
      }
      out.push({ name: name, bytes: fileBytes });
    }
    return out;
  }

  function normalizeAssetRelPath(rawPath) {
    var clean = String(rawPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
    var parts = clean.split("/").filter(Boolean);
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i].toLowerCase();
      if (seg === "images" || seg === "sfx" || seg === "midi" || seg === "icons" || seg === "ost" || seg === "locales") {
        return parts.slice(i).join("/");
      }
    }
    return null;
  }

  async function extractFromZipBytes(raw, options) {
    var entries = await parseZipEntries(raw);
    // 1. Check if the ZIP contains an extracted assets/ or mod pack folder
    var assetFiles = {};
    for (var i = 0; i < entries.length; i++) {
      var rel = normalizeAssetRelPath(entries[i].name);
      if (rel) {
        assetFiles[rel] = entries[i].bytes;
      }
    }
    var assetCount = Object.keys(assetFiles).length;
    if (assetCount >= 6) {
      return {
        kind: "pack",
        sha256: await sha256Hex(raw),
        edition: "Asset / Mod Pack ZIP (" + assetCount + " files)",
        files: assetFiles,
        fileCount: assetCount
      };
    }

    // 2. Otherwise find D4s.exe / lianliankan2.ExE inside the ZIP
    var exeEntries = entries.filter(function (e) {
      return e.name.toLowerCase().endsWith(".exe");
    });
    if (!exeEntries.length) {
      throw new Error("ZIP contains neither an assets/ folder nor a .exe file");
    }

    var chosen = null;
    for (var j = 0; j < exeEntries.length; j++) {
      var h = await sha256Hex(exeEntries[j].bytes);
      if (KNOWN_HASHES[h]) {
        chosen = exeEntries[j];
        break;
      }
    }
    if (!chosen) {
      chosen = exeEntries.find(function (e) {
        var base = e.name.split("/").pop().toLowerCase();
        return base === "d4s.exe" || base === "lianliankan2.exe";
      }) || exeEntries[0];
    }

    var res = await extractFromExeBytes(chosen.bytes, options);
    res.fromZipMember = chosen.name;
    return res;
  }

  async function extractFromAnyBytes(filename, raw, options) {
    var lower = String(filename || "").toLowerCase();
    var isZipMagic = raw.length >= 4 && raw[0] === 0x50 && raw[1] === 0x4B && raw[2] === 0x03 && raw[3] === 0x04;
    if (lower.endsWith(".zip") || isZipMagic) {
      return extractFromZipBytes(raw, options);
    }
    return extractFromExeBytes(raw, options);
  }

  root.LLK2Extractor = {
    KNOWN_HASHES: KNOWN_HASHES,
    sha256Hex: sha256Hex,
    unpackPeBytes: unpackPeBytes,
    extractFromExeBytes: extractFromExeBytes,
    extractFromZipBytes: extractFromZipBytes,
    extractFromAnyBytes: extractFromAnyBytes,
    normalizeAssetRelPath: normalizeAssetRelPath
  };
})(typeof window !== "undefined" ? window : globalThis);
