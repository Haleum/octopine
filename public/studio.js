(function () {
  "use strict";

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || "");
        resolve(res.includes(",") ? res.split(",")[1] : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function resizeImageFileToJpeg(file, maxDim = 1024, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = (e) => {
        URL.revokeObjectURL(url);
        reject(e);
      };
      img.src = url;
    });
  }

  function encodeWav16kMono(float32Samples, sampleRate) {
    const targetRate = 16000;
    let samples = float32Samples;
    if (sampleRate !== targetRate) {
      const ratio = sampleRate / targetRate;
      const newLen = Math.max(1, Math.floor(float32Samples.length / ratio));
      samples = new Float32Array(newLen);
      for (let i = 0; i < newLen; i++) {
        samples[i] = float32Samples[Math.min(float32Samples.length - 1, Math.floor(i * ratio))];
      }
    }
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, samples.length * 2, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  async function audioBlobToWavBase64(blob) {
    try {
      const arr = await blob.arrayBuffer();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(arr);
      const ch0 = decoded.getChannelData(0);
      const mono = new Float32Array(ch0.length);
      if (decoded.numberOfChannels > 1) {
        const ch1 = decoded.getChannelData(1);
        for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;
      } else {
        mono.set(ch0);
      }
      await ctx.close();
      const wavBlob = encodeWav16kMono(mono, decoded.sampleRate);
      return await blobToBase64(wavBlob);
    } catch {
      return await blobToBase64(blob);
    }
  }

  function extractVideoKeyframe(file) {
    return new Promise((resolve) => {
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      const url = URL.createObjectURL(file);
      video.onloadeddata = () => {
        video.currentTime = Math.min(1.0, (video.duration || 1) * 0.25);
      };
      video.onseeked = () => {
        try {
          const canvas = document.createElement("canvas");
          const w = Math.min(960, video.videoWidth || 640);
          const h = Math.round(w * ((video.videoHeight || 360) / (video.videoWidth || 640)));
          canvas.width = w;
          canvas.height = h;
          canvas.getContext("2d").drawImage(video, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
          URL.revokeObjectURL(url);
          resolve(dataUrl);
        } catch {
          URL.revokeObjectURL(url);
          resolve(null);
        }
      };
      video.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      video.src = url;
    });
  }

  async function readAnyFile(file) {
    const name = file.name || "file";
    const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "txt";

    if (["png", "jpg", "jpeg", "webp", "gif", "bmp"].includes(ext) || file.type.startsWith("image/")) {
      const imageDataUrl = await resizeImageFileToJpeg(file, 1024, 0.82);
      return { name, ext, type: "image", imageDataUrl, textContent: `[Image: ${name}]`, size: file.size };
    }

    if (ext === "pdf") {
      const arrayBuffer = await file.arrayBuffer();
      let textContent = "";
      let pageCount = 0;
      if (window.pdfjsLib) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc =
          "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
        const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer.slice(0)) }).promise;
        pageCount = pdf.numPages;
        const parts = [];
        for (let p = 1; p <= Math.min(pdf.numPages, 30); p++) {
          const page = await pdf.getPage(p);
          const tc = await page.getTextContent();
          parts.push(`[Page ${p}]\n` + tc.items.map((it) => it.str).join(" "));
        }
        textContent = parts.join("\n\n");
      }
      return { name, ext, type: "pdf", arrayBuffer, pageCount, textContent: textContent || `[PDF: ${name}]`, size: file.size };
    }

    if (ext === "docx" && window.mammoth) {
      const arrayBuffer = await file.arrayBuffer();
      const res = await window.mammoth.extractRawText({ arrayBuffer: arrayBuffer.slice(0) });
      return { name, ext, type: "docx", arrayBuffer, textContent: res.value || "", size: file.size };
    }

    if (["xlsx", "xls", "csv"].includes(ext) && window.XLSX) {
      const arrayBuffer = await file.arrayBuffer();
      const wb = window.XLSX.read(arrayBuffer.slice(0), { type: "array" });
      const sheets = wb.SheetNames.map((sn) => `### Sheet: ${sn}\n` + window.XLSX.utils.sheet_to_csv(wb.Sheets[sn]));
      return { name, ext, type: "spreadsheet", arrayBuffer, textContent: sheets.join("\n\n"), size: file.size };
    }

    if (["mp3", "wav", "m4a", "ogg", "webm", "mp4"].includes(ext) || file.type.startsWith("audio/") || file.type.startsWith("video/")) {
      let imageDataUrl = null;
      if (ext === "mp4" || ext === "webm" || file.type.startsWith("video/")) {
        imageDataUrl = await extractVideoKeyframe(file);
      }
      let transcript = "";
      try {
        const b64 = await audioBlobToWavBase64(file);
        const res = await fetch("/api/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ audioBase64: b64 })
        });
        const data = await res.json();
        transcript = data.text || "";
      } catch {}
      return {
        name, ext,
        type: imageDataUrl ? "video" : "audio",
        imageDataUrl,
        textContent: transcript ? `[Audio/Video Transcript of ${name}]:\n${transcript}` : `[Media file: ${name}]`,
        size: file.size
      };
    }

    if (ext === "zip" && window.JSZip) {
      const arrayBuffer = await file.arrayBuffer();
      const zip = await window.JSZip.loadAsync(arrayBuffer);
      const entries = [];
      for (const [path, obj] of Object.entries(zip.files)) {
        if (!obj.dir) entries.push(path);
      }
      return {
        name, ext, type: "zip", arrayBuffer,
        textContent: `[ZIP Archive: ${name} (${entries.length} files)]\n` + entries.slice(0, 80).join("\n"),
        size: file.size
      };
    }

    const textContent = await file.text();
    return { name, ext, type: "text", textContent, size: file.size };
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (Number(midi) - 69) / 12);
  }

  function audioBufferToWavBlob(audioBuffer) {
    const numCh = audioBuffer.numberOfChannels;
    const rate = audioBuffer.sampleRate;
    const len = audioBuffer.length;
    const dataBytes = len * numCh * 2;
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * numCh * 2, true);
    view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataBytes, true);
    const channels = [];
    for (let c = 0; c < numCh; c++) channels.push(audioBuffer.getChannelData(c));
    let offset = 44;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = Math.max(-0.98, Math.min(0.98, channels[c][i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  function buildMidiBlob(score) {
    const bpm = Number(score.bpm) || 110;
    const usPerBeat = Math.round(60000000 / bpm);
    const ppq = 480;
    const events = [];
    const addNote = (beat, dur, note, vel = 90) => {
      const start = Math.max(0, Math.round(beat * ppq));
      const end = Math.max(start + 60, Math.round((beat + dur) * ppq));
      const n = Math.min(127, Math.max(0, Math.round(note)));
      events.push({ tick: start, data: [0x90, n, Math.min(127, Math.round(vel))] });
      events.push({ tick: end, data: [0x80, n, 0] });
    };
    (score.melody || []).forEach((m) => addNote(m.beat, m.duration || 0.5, m.note, (m.velocity || 0.8) * 110));
    (score.bass || []).forEach((b) => addNote(b.beat, b.duration || 0.75, b.note, (b.velocity || 0.8) * 105));
    (score.chords || []).forEach((c) => (c.notes || []).forEach((n) => addNote(c.beat, c.duration || 2, n, 72)));
    events.sort((a, b) => a.tick - b.tick);

    const trackBytes = [
      0x00, 0xff, 0x51, 0x03,
      (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff
    ];
    let lastTick = 0;
    for (const ev of events) {
      let delta = ev.tick - lastTick;
      lastTick = ev.tick;
      const vlq = [];
      vlq.push(delta & 0x7f);
      while ((delta >>= 7) > 0) vlq.unshift((delta & 0x7f) | 0x80);
      trackBytes.push(...vlq, ...ev.data);
    }
    trackBytes.push(0x00, 0xff, 0x2f, 0x00);

    const header = [
      0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06,
      0x00, 0x00, 0x00, 0x01, (ppq >> 8) & 0xff, ppq & 0xff,
      0x4d, 0x54, 0x72, 0x6b,
      (trackBytes.length >> 24) & 0xff, (trackBytes.length >> 16) & 0xff,
      (trackBytes.length >> 8) & 0xff, trackBytes.length & 0xff
    ];
    return new Blob([new Uint8Array([...header, ...trackBytes])], { type: "audio/midi" });
  }

  async function synthesizeMusic(score) {
    const bpm = Number(score.bpm) || 110;
    const beatSec = 60 / bpm;
    const totalBeats = Number(score.totalBeats) || 16;
    const durationSec = totalBeats * beatSec + 1.2;
    const sampleRate = 44100;
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new OfflineCtx(2, Math.ceil(durationSec * sampleRate), sampleRate);

    const master = ctx.createGain();
    master.gain.value = 0.65;
    master.connect(ctx.destination);

    function playTone(freq, start, dur, type, vol, panVal = 0) {
      if (!Number.isFinite(freq) || freq <= 0) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(vol, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.08, dur));
      osc.connect(gain);
      if (panner) {
        panner.pan.value = panVal;
        gain.connect(panner);
        panner.connect(master);
      } else {
        gain.connect(master);
      }
      osc.start(start);
      osc.stop(start + dur + 0.05);
    }

    (score.chords || []).forEach((c) => {
      const st = (c.beat || 0) * beatSec;
      const dur = (c.duration || 4) * beatSec;
      (c.notes || []).forEach((n, idx) => {
        playTone(midiToFreq(n), st, dur, "triangle", 0.11, (idx - 1) * 0.25);
      });
    });

    (score.bass || []).forEach((b) => {
      playTone(midiToFreq(b.note), (b.beat || 0) * beatSec, (b.duration || 0.75) * beatSec, "sawtooth", 0.18 * (b.velocity || 0.8), 0);
    });

    (score.melody || []).forEach((m) => {
      playTone(midiToFreq(m.note), (m.beat || 0) * beatSec, (m.duration || 0.5) * beatSec, "sine", 0.24 * (m.velocity || 0.8), 0.15);
    });

    (score.drums || []).forEach((d) => {
      const st = (d.beat || 0) * beatSec;
      if (d.type === "kick") {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.setValueAtTime(140, st);
        osc.frequency.exponentialRampToValueAtTime(42, st + 0.14);
        g.gain.setValueAtTime(0.45, st);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.18);
        osc.connect(g); g.connect(master);
        osc.start(st); osc.stop(st + 0.2);
      } else if (d.type === "snare" || d.type === "hihat") {
        const bufSize = Math.floor(sampleRate * (d.type === "snare" ? 0.14 : 0.05));
        const noiseBuf = ctx.createBuffer(1, bufSize, sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        const g = ctx.createGain();
        g.gain.setValueAtTime(d.type === "snare" ? 0.18 : 0.08, st);
        g.gain.exponentialRampToValueAtTime(0.001, st + (d.type === "snare" ? 0.13 : 0.045));
        src.connect(g); g.connect(master);
        src.start(st);
      }
    });

    const rendered = await ctx.startRendering();
    const wavBlob = audioBufferToWavBlob(rendered);
    const midiBlob = buildMidiBlob(score);
    return { wavBlob, midiBlob, audioBuffer: rendered };
  }

  function loadImageEl(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function renderVideoFromPlan(plan, onProgress) {
    const scenes = (plan.scenes || []).slice(0, 3);
    const frames = [];
    for (let i = 0; i < scenes.length; i++) {
      if (onProgress) onProgress(i + 1, scenes.length, `Generating Scene ${i + 1}/${scenes.length}...`);
      const res = await fetch("/api/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: scenes[i].imagePrompt, steps: 4 })
      });
      const data = await res.json();
      if (!res.ok || !data.dataUrl) throw new Error(data.error || `Scene ${i + 1} failed`);
      const img = await loadImageEl(data.dataUrl);
      frames.push({ img, dataUrl: data.dataUrl, scene: scenes[i] });
    }

    if (onProgress) onProgress(scenes.length, scenes.length, "Rendering HD Video...");

    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext("2d");

    const codecs = [
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
      "video/mp4"
    ];
    const mimeType = codecs.find((c) => window.MediaRecorder && MediaRecorder.isTypeSupported(c)) || "";
    const stream = canvas.captureStream(24);
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    const donePromise = new Promise((resolve) => {
      let resolved = false;
      const finish = () => {
        if (!resolved) {
          resolved = true;
          resolve(new Blob(chunks, { type: mimeType || "video/webm" }));
        }
      };
      recorder.onstop = finish;
      setTimeout(finish, 11000);
    });

    recorder.start(150);
    const sceneDurationMs = 2000;
    const totalMs = frames.length * sceneDurationMs;
    const startTime = performance.now();

    await new Promise((resolve) => {
      const timer = setInterval(() => {
        const elapsed = performance.now() - startTime;
        if (elapsed >= totalMs) {
          clearInterval(timer);
          resolve();
          return;
        }
        const idx = Math.min(frames.length - 1, Math.floor(elapsed / sceneDurationMs));
        const localT = (elapsed % sceneDurationMs) / sceneDurationMs;
        const { img, scene } = frames[idx];

        ctx.fillStyle = "#050811";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const zoom = scene.motion === "zoom_out" ? (1.16 - 0.14 * localT) : (1.0 + 0.14 * localT);
        const panX = scene.motion === "pan_right" ? (-24 + 48 * localT) : scene.motion === "pan_left" ? (24 - 48 * localT) : 0;
        const dw = canvas.width * zoom;
        const dh = canvas.height * zoom;
        const dx = (canvas.width - dw) / 2 + panX;
        const dy = (canvas.height - dh) / 2;
        ctx.drawImage(img, dx, dy, dw, dh);

        if (localT < 0.12 && idx > 0) {
          ctx.fillStyle = `rgba(5, 8, 17, ${1 - localT / 0.12})`;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        ctx.fillStyle = "rgba(7, 9, 15, 0.72)";
        ctx.fillRect(28, canvas.height - 76, canvas.width - 56, 48);
        ctx.fillStyle = "#22d3ee";
        ctx.fillRect(28, canvas.height - 76, 4, 48);
        ctx.fillStyle = "#f8fafc";
        ctx.font = "600 18px Inter, sans-serif";
        ctx.fillText(String(scene.caption || scene.title || "").slice(0, 64), 46, canvas.height - 46);
      }, 41);
    });

    if (recorder.state !== "inactive") recorder.stop();
    const videoBlob = await donePromise;
    return { videoBlob, frames: frames.map((f) => ({ dataUrl: f.dataUrl, title: f.scene.title })) };
  }

  async function editPdfWithSpec(arrayBuffers, spec) {
    if (!window.PDFLib) throw new Error("pdf-lib not loaded yet.");
    const { PDFDocument, rgb, degrees, StandardFonts } = window.PDFLib;
    const baseDoc = await PDFDocument.load(arrayBuffers[0].slice(0));

    for (let i = 1; i < arrayBuffers.length; i++) {
      const extraDoc = await PDFDocument.load(arrayBuffers[i].slice(0));
      const copied = await baseDoc.copyPages(extraDoc, extraDoc.getPageIndices());
      copied.forEach((p) => baseDoc.addPage(p));
    }

    if (Array.isArray(spec.keepPages) && spec.keepPages.length > 0) {
      const keepSet = new Set(spec.keepPages.map((n) => Number(n) - 1));
      const total = baseDoc.getPageCount();
      for (let i = total - 1; i >= 0; i--) {
        if (!keepSet.has(i)) baseDoc.removePage(i);
      }
    } else if (Array.isArray(spec.deletePages) && spec.deletePages.length > 0) {
      const delSet = new Set(spec.deletePages.map((n) => Number(n) - 1));
      const total = baseDoc.getPageCount();
      for (let i = total - 1; i >= 0; i--) {
        if (delSet.has(i) && baseDoc.getPageCount() > 1) baseDoc.removePage(i);
      }
    }

    const font = await baseDoc.embedFont(StandardFonts.HelveticaBold);
    const pages = baseDoc.getPages();

    if (Array.isArray(spec.rotatePages)) {
      for (const r of spec.rotatePages) {
        const idx = Number(r.page) - 1;
        if (pages[idx]) {
          const cur = pages[idx].getRotation().angle || 0;
          pages[idx].setRotation(degrees((cur + Number(r.degrees || 90)) % 360));
        }
      }
    }

    pages.forEach((page) => {
      const { width, height } = page.getSize();
      if (spec.header) {
        page.drawRectangle({ x: 0, y: height - 34, width, height: 34, color: rgb(0.06, 0.09, 0.16) });
        page.drawText(String(spec.header).slice(0, 90), {
          x: 24, y: height - 22, size: 11, font, color: rgb(0.95, 0.97, 1)
        });
      }
      if (spec.watermark) {
        page.drawText(String(spec.watermark).slice(0, 40), {
          x: width * 0.18, y: height * 0.45, size: 42, font,
          color: rgb(0.85, 0.15, 0.25), opacity: 0.24, rotate: degrees(32)
        });
      }
    });

    if (Array.isArray(spec.addText)) {
      for (const t of spec.addText) {
        const idx = Math.max(0, (Number(t.page) || 1) - 1);
        if (pages[idx] && t.text) {
          pages[idx].drawText(String(t.text), {
            x: Number(t.x) || 40, y: Number(t.y) || 40, size: 12, font, color: rgb(0.1, 0.2, 0.6)
          });
        }
      }
    }

    const bytes = await baseDoc.save();
    return new Blob([bytes], { type: "application/pdf" });
  }

  async function imagesToPdf(imageDataUrls) {
    if (!window.PDFLib) throw new Error("pdf-lib not loaded yet.");
    const { PDFDocument } = window.PDFLib;
    const doc = await PDFDocument.create();
    for (const url of imageDataUrls) {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      const img = url.includes("image/png") ? await doc.embedPng(buf) : await doc.embedJpg(buf);
      const page = doc.addPage([img.width, img.height]);
      page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    }
    const bytes = await doc.save();
    return new Blob([bytes], { type: "application/pdf" });
  }

  async function buildDocxBlob(title, text) {
    if (!window.JSZip) throw new Error("JSZip not loaded.");
    const zip = new window.JSZip();
    zip.file("[Content_Types].xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>'
    );
    zip.folder("_rels").file(".rels",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>'
    );
    const paras = [title, ...String(text || "").split(/\r?\n/)].map((line) =>
      `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`
    ).join("");
    zip.folder("word").file("document.xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      paras +
      '</w:body></w:document>'
    );
    return await zip.generateAsync({ type: "blob" });
  }

  function buildHeadedPdfBlob(title, bodyText) {
    if (!window.jspdf) throw new Error("jsPDF not loaded.");
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    doc.setFillColor(10, 14, 26);
    doc.rect(0, 0, pw, 56, "F");
    doc.setTextColor(34, 211, 238);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text("OCTOPINE AI", 36, 26);
    doc.setTextColor(241, 245, 249);
    doc.setFontSize(11);
    doc.text(String(title || "Report").slice(0, 72), 36, 44);

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    const lines = doc.splitTextToSize(String(bodyText || ""), pw - 72);
    let y = 84;
    for (const line of lines) {
      if (y > ph - 48) {
        doc.addPage();
        y = 48;
      }
      doc.text(line, 36, y);
      y += 15;
    }
    return doc.output("blob");
  }

  async function exportContent(format, title, content, extra = {}) {
    const safe = String(title || "octopine_export").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 36);
    if (format === "headedpdf") {
      downloadBlob(buildHeadedPdfBlob(title, content), `${safe}.pdf`);
    } else if (format === "docx") {
      downloadBlob(await buildDocxBlob(title, content), `${safe}.docx`);
    } else if (format === "xlsx" && window.XLSX) {
      const rows = String(content || "").split(/\r?\n/).map((r) => r.split(","));
      const ws = window.XLSX.utils.aoa_to_sheet(rows);
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
      const out = window.XLSX.write(wb, { bookType: "xlsx", type: "array" });
      downloadBlob(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${safe}.xlsx`);
    } else if (format === "csv") {
      downloadBlob(new Blob([content], { type: "text/csv;charset=utf-8" }), `${safe}.csv`);
    } else if (format === "md") {
      downloadBlob(new Blob([content], { type: "text/markdown;charset=utf-8" }), `${safe}.md`);
    } else if (format === "html") {
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeXml(title)}</title><style>body{font-family:Inter,sans-serif;max-width:820px;margin:40px auto;line-height:1.6;padding:0 16px;}</style></head><body><h1>${escapeXml(title)}</h1><pre style="white-space:pre-wrap;font-family:inherit;">${escapeXml(content)}</pre></body></html>`;
      downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), `${safe}.html`);
    } else if (format === "json") {
      downloadBlob(new Blob([JSON.stringify(extra.thread || { title, content }, null, 2)], { type: "application/json" }), `${safe}.json`);
    } else if (format === "txt") {
      downloadBlob(new Blob([content], { type: "text/plain;charset=utf-8" }), `${safe}.txt`);
    } else if (format === "mp3") {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: content.slice(0, 1800), speaker: extra.speaker || "asteria" })
      });
      if (!res.ok) throw new Error("TTS export failed");
      downloadBlob(await res.blob(), `${safe}.mp3`);
    }
  }

  window.OctopineStudio = {
    downloadBlob,
    blobToBase64,
    arrayBufferToBase64,
    audioBlobToWavBase64,
    readAnyFile,
    synthesizeMusic,
    renderVideoFromPlan,
    editPdfWithSpec,
    imagesToPdf,
    buildDocxBlob,
    buildHeadedPdfBlob,
    exportContent
  };
})();
