// =====================================================================
//  mp4_fix.js  –  Konverter Fragmented MP4 (Chrome MediaRecorder)
//  menjadi Standard Progressive Faststart MP4 yang kompatibel di HP
//  (Android Gallery, iOS Photos, WhatsApp, CapCut, TikTok, Instagram).
//  - Menghapus fragmentasi moof/mvex -> 1 moov (faststart) + 1 mdat
//  - Mengisi durasi asli, stts, stss (keyframes), stsc, stsz, stco
//  - Menghapus H.264 SVC Prefix NAL (type 14) bawaan OpenH264 Chrome
//  - Menyesuaikan H.264 Level menjadi 4.2 (1080p60) pada avcC + SPS
// =====================================================================
(function (root) {
  "use strict";

  const enc = (str) => new Uint8Array([str.charCodeAt(0), str.charCodeAt(1), str.charCodeAt(2), str.charCodeAt(3)]);
  const u32 = (v) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v >>> 0, false);
    return b;
  };
  const concat = (parts) => {
    let total = 0;
    for (let i = 0; i < parts.length; i++) total += parts[i].byteLength;
    const out = new Uint8Array(total);
    let off = 0;
    for (let i = 0; i < parts.length; i++) {
      out.set(parts[i], off);
      off += parts[i].byteLength;
    }
    return out;
  };
  const makeBox = (type, parts) => {
    const body = Array.isArray(parts) ? concat(parts) : parts;
    return concat([u32(8 + body.byteLength), enc(type), body]);
  };
  const makeFullBox = (type, ver, flags, parts) => {
    const vf = u32(((ver & 0xff) << 24) | (flags & 0xffffff));
    const body = Array.isArray(parts) ? concat(parts) : parts;
    return makeBox(type, [vf, body]);
  };

  function readType(u8, off) {
    return String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
  }

  function iterBoxes(u8, dv, start, end) {
    const list = [];
    let pos = start;
    while (pos + 8 <= end) {
      let sz = dv.getUint32(pos, false);
      const typ = readType(u8, pos + 4);
      let hl = 8;
      if (sz === 1) {
        if (pos + 16 > end) break;
        const hi = dv.getUint32(pos + 8, false);
        const lo = dv.getUint32(pos + 12, false);
        sz = hi * 4294967296 + lo;
        hl = 16;
      } else if (sz === 0) {
        sz = end - pos;
      }
      if (sz < hl || pos + sz > end) break;
      list.push({ typ, b0: pos, p0: pos + hl, b1: pos + sz });
      pos += sz;
    }
    return list;
  }

  function findBox(u8, dv, start, end, typ) {
    const all = iterBoxes(u8, dv, start, end);
    for (let i = 0; i < all.length; i++) if (all[i].typ === typ) return all[i];
    return null;
  }

  function patchStsdLevel42(stsdBytes) {
    const b = new Uint8Array(stsdBytes);
    for (let i = 4; i + 16 < b.length; i++) {
      if (b[i] === 0x61 && b[i + 1] === 0x76 && b[i + 2] === 0x63 && b[i + 3] === 0x43) { // 'avcC'
        const p = i + 4;
        if (b[p] === 1 && b[p + 3] < 42) {
          b[p + 3] = 42;
          const numSps = b[p + 5] & 0x1f;
          if (numSps >= 1) {
            const spsLen = (b[p + 6] << 8) | b[p + 7];
            if (spsLen >= 4 && (b[p + 8] & 0x1f) === 7 && b[p + 11] < 42) {
              b[p + 11] = 42;
            }
          }
        }
        break;
      }
    }
    return b;
  }

  function stripSvcPrefixNals(u8, dv, start, len) {
    const slices = [];
    let pos = start;
    const end = start + len;
    let keptBytes = 0;
    let stripped = false;
    while (pos + 4 <= end) {
      const nalLen = dv.getUint32(pos, false);
      const nalEnd = pos + 4 + nalLen;
      if (nalLen === 0 || nalEnd > end) return u8.subarray(start, end);
      const nalType = u8[pos + 4] & 0x1f;
      if (nalType === 14) {
        stripped = true;
      } else {
        slices.push(u8.subarray(pos, nalEnd));
        keptBytes += 4 + nalLen;
      }
      pos = nalEnd;
    }
    if (!stripped || keptBytes === 0) return u8.subarray(start, end);
    if (slices.length === 1) return slices[0];
    return concat(slices);
  }

  function convertFmp4ToMobileMp4(arrayBuffer) {
    const u8 = new Uint8Array(arrayBuffer);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const top = iterBoxes(u8, dv, 0, u8.byteLength);

    const hasMoof = top.some((b) => b.typ === "moof");
    if (!hasMoof) return u8; // Already progressive MP4

    const moovBox = top.find((b) => b.typ === "moov");
    if (!moovBox) return u8;

    // 1. Parse tracks & mvex defaults from moov
    const tracks = new Map();
    const defDur = new Map(), defSz = new Map(), defFlg = new Map();
    const mvex = findBox(u8, dv, moovBox.p0, moovBox.b1, "mvex");
    if (mvex) {
      for (const b of iterBoxes(u8, dv, mvex.p0, mvex.b1)) {
        if (b.typ === "trex") {
          const tid = dv.getUint32(b.p0 + 4, false);
          defDur.set(tid, dv.getUint32(b.p0 + 12, false));
          defSz.set(tid, dv.getUint32(b.p0 + 16, false));
          defFlg.set(tid, dv.getUint32(b.p0 + 20, false));
        }
      }
    }

    for (const tb of iterBoxes(u8, dv, moovBox.p0, moovBox.b1)) {
      if (tb.typ !== "trak") continue;
      const tkhd = findBox(u8, dv, tb.p0, tb.b1, "tkhd");
      const mdia = findBox(u8, dv, tb.p0, tb.b1, "mdia");
      if (!tkhd || !mdia) continue;
      const tv = u8[tkhd.p0];
      const tid = dv.getUint32(tkhd.p0 + (tv === 1 ? 20 : 12), false);
      const width = dv.getUint32(tkhd.b1 - 8, false);
      const height = dv.getUint32(tkhd.b1 - 4, false);

      const mdhd = findBox(u8, dv, mdia.p0, mdia.b1, "mdhd");
      const hdlr = findBox(u8, dv, mdia.p0, mdia.b1, "hdlr");
      const minf = findBox(u8, dv, mdia.p0, mdia.b1, "minf");
      if (!mdhd || !hdlr || !minf) continue;

      const mv = u8[mdhd.p0];
      const timescale = dv.getUint32(mdhd.p0 + (mv === 1 ? 20 : 12), false);
      const handler = readType(u8, hdlr.p0 + 8);
      const stbl = findBox(u8, dv, minf.p0, minf.b1, "stbl");
      const stsd = stbl ? findBox(u8, dv, stbl.p0, stbl.b1, "stsd") : null;
      const dinf = findBox(u8, dv, minf.p0, minf.b1, "dinf");
      const mhdr = findBox(u8, dv, minf.p0, minf.b1, "vmhd") || findBox(u8, dv, minf.p0, minf.b1, "smhd");
      if (!stsd || !dinf || !mhdr) continue;

      let stsdBytes = u8.subarray(stsd.b0, stsd.b1);
      if (handler === "vide") stsdBytes = patchStsdLevel42(stsdBytes);

      tracks.set(tid, {
        id: tid, width, height, timescale, handler,
        hdlrBox: u8.subarray(hdlr.b0, hdlr.b1),
        mhdrBox: u8.subarray(mhdr.b0, mhdr.b1),
        dinfBox: u8.subarray(dinf.b0, dinf.b1),
        stsdBox: stsdBytes,
        defDur: defDur.get(tid) || 0,
        defSz: defSz.get(tid) || 0,
        defFlg: defFlg.get(tid) || 0,
        samples: [],
        chunks: [],
      });
    }

    if (tracks.size === 0) return u8;

    // 2. Parse all moof fragments and collect cleaned sample slices
    const orderedChunks = [];
    for (const mb of top) {
      if (mb.typ !== "moof") continue;
      for (const traf of iterBoxes(u8, dv, mb.p0, mb.b1)) {
        if (traf.typ !== "traf") continue;
        const tfhd = findBox(u8, dv, traf.p0, traf.b1, "tfhd");
        if (!tfhd) continue;
        const tfFlags = (u8[tfhd.p0 + 1] << 16) | (u8[tfhd.p0 + 2] << 8) | u8[tfhd.p0 + 3];
        const tid = dv.getUint32(tfhd.p0 + 4, false);
        const tr = tracks.get(tid);
        if (!tr) continue;

        let off = tfhd.p0 + 8;
        let baseDataOff = mb.b0;
        if (tfFlags & 0x000001) {
          baseDataOff = dv.getUint32(off, false) * 4294967296 + dv.getUint32(off + 4, false);
          off += 8;
        }
        if (tfFlags & 0x000002) off += 4;
        let ddur = tr.defDur, dsz = tr.defSz, dflg = tr.defFlg;
        if (tfFlags & 0x000008) { ddur = dv.getUint32(off, false); off += 4; }
        if (tfFlags & 0x000010) { dsz = dv.getUint32(off, false); off += 4; }
        if (tfFlags & 0x000020) { dflg = dv.getUint32(off, false); off += 4; }

        for (const trun of iterBoxes(u8, dv, traf.p0, traf.b1)) {
          if (trun.typ !== "trun") continue;
          const tver = u8[trun.p0];
          const tflags = (u8[trun.p0 + 1] << 16) | (u8[trun.p0 + 2] << 8) | u8[trun.p0 + 3];
          const sc = dv.getUint32(trun.p0 + 4, false);
          let toff = trun.p0 + 8;
          let dataOffset = 0;
          if (tflags & 0x000001) { dataOffset = dv.getInt32(toff, false); toff += 4; }
          let firstFlags = null;
          if (tflags & 0x000004) { firstFlags = dv.getUint32(toff, false); toff += 4; }

          let curOff = baseDataOff + dataOffset;
          const isVide = tr.handler === "vide";
          const payloadSlices = [];
          let chunkBytes = 0;

          for (let si = 0; si < sc; si++) {
            let sdur = ddur, ssz = dsz, scts = 0;
            let sflg = (si === 0 && firstFlags !== null) ? firstFlags : dflg;
            if (tflags & 0x000100) { sdur = dv.getUint32(toff, false); toff += 4; }
            if (tflags & 0x000200) { ssz = dv.getUint32(toff, false); toff += 4; }
            if (tflags & 0x000400) { sflg = dv.getUint32(toff, false); toff += 4; }
            if (tflags & 0x000800) { scts = tver === 1 ? dv.getInt32(toff, false) : dv.getUint32(toff, false); toff += 4; }
            const isSync = (sflg & 0x00010000) === 0;

            const slice = isVide ? stripSvcPrefixNals(u8, dv, curOff, ssz) : u8.subarray(curOff, curOff + ssz);
            payloadSlices.push(slice);
            tr.samples.push({ dur: sdur, sz: slice.byteLength, cts: scts, sync: isSync });
            chunkBytes += slice.byteLength;
            curOff += ssz;
          }

          if (sc > 0) {
            const ci = tr.chunks.length;
            const ch = { sc, bytes: chunkBytes, slices: payloadSlices, offset: 0 };
            tr.chunks.push(ch);
            orderedChunks.push({ sortKey: baseDataOff + dataOffset, tr, ci, ch });
          }
        }
      }
    }

    orderedChunks.sort((a, b) => a.sortKey - b.sortKey);
    let totalMdatPayload = 0;
    for (const oc of orderedChunks) totalMdatPayload += oc.ch.bytes;
    if (totalMdatPayload === 0) return u8;

    const mvhdTimescale = 1000;
    let maxDurMs = 0;
    let maxTid = 1;
    for (const tr of tracks.values()) {
      let sumD = 0;
      for (const s of tr.samples) sumD += s.dur;
      tr.totalDur = sumD;
      tr.durMs = Math.round((sumD * mvhdTimescale) / Math.max(1, tr.timescale));
      if (tr.durMs > maxDurMs) maxDurMs = tr.durMs;
      if (tr.id > maxTid) maxTid = tr.id;
    }

    const matrix = concat([
      u32(0x00010000), u32(0), u32(0),
      u32(0), u32(0x00010000), u32(0),
      u32(0), u32(0), u32(0x40000000),
    ]);

    function buildMoov(mdatDataStart) {
      let curOff = mdatDataStart;
      for (const oc of orderedChunks) {
        oc.ch.offset = curOff;
        curOff += oc.ch.bytes;
      }

      const mvhdBody = concat([
        u32(0), u32(0), u32(mvhdTimescale), u32(maxDurMs),
        u32(0x00010000), new Uint8Array([0x01, 0x00]),
        new Uint8Array(10),
        matrix,
        new Uint8Array(24),
        u32(maxTid + 1),
      ]);
      const moovParts = [makeFullBox("mvhd", 0, 0, mvhdBody)];

      const sortedTracks = Array.from(tracks.values()).sort((a, b) => a.id - b.id);
      for (const tr of sortedTracks) {
        const isAudio = tr.handler === "soun";
        const tkhdBody = concat([
          u32(0), u32(0), u32(tr.id), u32(0), u32(tr.durMs),
          new Uint8Array(8),
          new Uint8Array([0, 0, 0, 0, isAudio ? 1 : 0, 0, 0, 0]),
          matrix,
          u32(tr.width), u32(tr.height),
        ]);
        const tkhd = makeFullBox("tkhd", 0, 3, tkhdBody);

        const mdhdBody = concat([
          u32(0), u32(0), u32(tr.timescale), u32(tr.totalDur),
          new Uint8Array([0x55, 0xc4, 0x00, 0x00]),
        ]);
        const mdhd = makeFullBox("mdhd", 0, 0, mdhdBody);

        // stts (RLE)
        const sttsPairs = [];
        for (const s of tr.samples) {
          if (sttsPairs.length && sttsPairs[sttsPairs.length - 1][1] === s.dur) {
            sttsPairs[sttsPairs.length - 1][0]++;
          } else {
            sttsPairs.push([1, s.dur]);
          }
        }
        const sttsBuf = new Uint8Array(4 + sttsPairs.length * 8);
        const sttsDv = new DataView(sttsBuf.buffer);
        sttsDv.setUint32(0, sttsPairs.length, false);
        for (let i = 0; i < sttsPairs.length; i++) {
          sttsDv.setUint32(4 + i * 8, sttsPairs[i][0], false);
          sttsDv.setUint32(8 + i * 8, sttsPairs[i][1], false);
        }
        const stts = makeFullBox("stts", 0, 0, sttsBuf);

        // stss (video keyframes)
        const stblParts = [tr.stsdBox, stts];
        if (!isAudio) {
          const syncs = [];
          for (let i = 0; i < tr.samples.length; i++) if (tr.samples[i].sync) syncs.push(i + 1);
          if (syncs.length > 0 && syncs.length < tr.samples.length) {
            const stssBuf = new Uint8Array(4 + syncs.length * 4);
            const stssDv = new DataView(stssBuf.buffer);
            stssDv.setUint32(0, syncs.length, false);
            for (let i = 0; i < syncs.length; i++) stssDv.setUint32(4 + i * 4, syncs[i], false);
            stblParts.push(makeFullBox("stss", 0, 0, stssBuf));
          }
        }

        // ctts if needed
        if (tr.samples.some((s) => s.cts !== 0)) {
          const cttsPairs = [];
          for (const s of tr.samples) {
            if (cttsPairs.length && cttsPairs[cttsPairs.length - 1][1] === s.cts) {
              cttsPairs[cttsPairs.length - 1][0]++;
            } else {
              cttsPairs.push([1, s.cts]);
            }
          }
          const cttsBuf = new Uint8Array(4 + cttsPairs.length * 8);
          const cttsDv = new DataView(cttsBuf.buffer);
          cttsDv.setUint32(0, cttsPairs.length, false);
          for (let i = 0; i < cttsPairs.length; i++) {
            cttsDv.setUint32(4 + i * 8, cttsPairs[i][0], false);
            cttsDv.setInt32(8 + i * 8, cttsPairs[i][1], false);
          }
          stblParts.push(makeFullBox("ctts", 1, 0, cttsBuf));
        }

        // stsc (RLE)
        const stscRows = [];
        for (let ci = 0; ci < tr.chunks.length; ci++) {
          const sc = tr.chunks[ci].sc;
          if (!stscRows.length || stscRows[stscRows.length - 1][1] !== sc) {
            stscRows.push([ci + 1, sc, 1]);
          }
        }
        const stscBuf = new Uint8Array(4 + stscRows.length * 12);
        const stscDv = new DataView(stscBuf.buffer);
        stscDv.setUint32(0, stscRows.length, false);
        for (let i = 0; i < stscRows.length; i++) {
          stscDv.setUint32(4 + i * 12, stscRows[i][0], false);
          stscDv.setUint32(8 + i * 12, stscRows[i][1], false);
          stscDv.setUint32(12 + i * 12, stscRows[i][2], false);
        }
        stblParts.push(makeFullBox("stsc", 0, 0, stscBuf));

        // stsz
        const stszBuf = new Uint8Array(8 + tr.samples.length * 4);
        const stszDv = new DataView(stszBuf.buffer);
        stszDv.setUint32(0, 0, false);
        stszDv.setUint32(4, tr.samples.length, false);
        for (let i = 0; i < tr.samples.length; i++) stszDv.setUint32(8 + i * 4, tr.samples[i].sz, false);
        stblParts.push(makeFullBox("stsz", 0, 0, stszBuf));

        // stco
        const stcoBuf = new Uint8Array(4 + tr.chunks.length * 4);
        const stcoDv = new DataView(stcoBuf.buffer);
        stcoDv.setUint32(0, tr.chunks.length, false);
        for (let i = 0; i < tr.chunks.length; i++) stcoDv.setUint32(4 + i * 4, tr.chunks[i].offset >>> 0, false);
        stblParts.push(makeFullBox("stco", 0, 0, stcoBuf));

        const stbl = makeBox("stbl", stblParts);
        const minf = makeBox("minf", [tr.mhdrBox, tr.dinfBox, stbl]);
        const mdia = makeBox("mdia", [mdhd, tr.hdlrBox, minf]);
        moovParts.push(makeBox("trak", [tkhd, mdia]));
      }

      return makeBox("moov", moovParts);
    }

    const ftyp = makeBox("ftyp", [
      enc("isom"), u32(512), enc("isom"), enc("iso2"), enc("avc1"), enc("mp41"),
    ]);
    const moovProbe = buildMoov(0);
    const mdatHeader = concat([u32(8 + totalMdatPayload), enc("mdat")]);
    const mdatDataStart = ftyp.byteLength + moovProbe.byteLength + mdatHeader.byteLength;
    const moovFinal = buildMoov(mdatDataStart);

    // Return array of Uint8Array parts (avoids doubling RAM when building Blob!)
    const parts = [ftyp, moovFinal, mdatHeader];
    for (const oc of orderedChunks) {
      for (let i = 0; i < oc.ch.slices.length; i++) parts.push(oc.ch.slices[i]);
    }
    return parts;
  }

  root.convertFmp4ToMobileMp4 = convertFmp4ToMobileMp4;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { convertFmp4ToMobileMp4 };
  }
})(typeof window !== "undefined" ? window : globalThis);
