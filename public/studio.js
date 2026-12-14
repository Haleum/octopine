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
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function resizeImageFileToJpeg(file, maxDim = 1024) {
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ""));
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    const img = await loadImageEl(dataUrl);
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxDim || h > maxDim) {
      const scale = Math.min(maxDim / w, maxDim / h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(img, 0, 0, w, h);
    const jpegUrl = canvas.toDataURL("image/jpeg", 0.86);
    return { dataUrl: jpegUrl, base64: jpegUrl.split(",")[1] || "" };
  }

  function encodeWav16kMono(samples, sampleRate = 16000) {
    const buf = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buf);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, samples.length * 2, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([buf], { type: "audio/wav" });
  }

  async function audioBlobToWavBase64(blob) {
    const arr = await blob.arrayBuffer();
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const decoded = await ctx.decodeAudioData(arr);
    const targetRate = 16000;
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * targetRate), targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    ctx.close().catch(() => {});
    const wavBlob = encodeWav16kMono(rendered.getChannelData(0), targetRate);
    return await blobToBase64(wavBlob);
  }

  async function readAnyFile(file) {
    const name = file.name || "file";
    const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
    const type = file.type || "";

    if (type.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
      const rawDataUrl = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ""));
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const resized = await resizeImageFileToJpeg(file, 1024);
      return {
        name,
        ext,
        kind: "image",
        mimeType: type || `image/${ext || "png"}`,
        dataUrl: rawDataUrl,
        imageBase64: resized.base64
      };
    }

    if (ext === "pdf" || type === "application/pdf") {
      const buf = await file.arrayBuffer();
      let textContent = "";
      let pageCount = 1;
      try {
        if (window.pdfjsLib) {
          if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
          }
          const pdf = await window.pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
          pageCount = pdf.numPages || 1;
          const pages = [];
          for (let p = 1; p <= Math.min(pageCount, 20); p++) {
            const page = await pdf.getPage(p);
            const tc = await page.getTextContent();
            pages.push(`[Page ${p}]\n` + tc.items.map((it) => it.str).join(" "));
          }
          textContent = pages.join("\n\n");
        }
      } catch {}
      return { name, ext: "pdf", kind: "pdf", arrayBuffer: buf, pageCount, textContent };
    }

    if (ext === "docx") {
      const buf = await file.arrayBuffer();
      let textContent = "";
      if (window.mammoth) {
        try {
          const res = await window.mammoth.extractRawText({ arrayBuffer: buf.slice(0) });
          textContent = res.value || "";
        } catch {}
      }
      return { name, ext: "docx", kind: "docx", arrayBuffer: buf, textContent };
    }

    if (["xlsx", "xls", "csv"].includes(ext)) {
      const buf = await file.arrayBuffer();
      let textContent = "";
      let columns = [];
      let sampleRows = [];
      if (window.XLSX) {
        try {
          const wb = window.XLSX.read(buf.slice(0), { type: "array" });
          const firstSheet = wb.SheetNames[0];
          const ws = wb.Sheets[firstSheet];
          const rows = window.XLSX.utils.sheet_to_json(ws, { defval: "" });
          if (rows.length) {
            columns = Object.keys(rows[0]);
            sampleRows = rows.slice(0, 10);
          }
          textContent = window.XLSX.utils.sheet_to_csv(ws).slice(0, 12000);
        } catch {}
      }
      return { name, ext, kind: "sheet", arrayBuffer: buf, columns, sampleRows, textContent };
    }

    if (["wav", "mp3", "ogg", "m4a"].includes(ext) || type.startsWith("audio/")) {
      const buf = await file.arrayBuffer();
      return { name, ext: ext || "wav", kind: "audio", arrayBuffer: buf, textContent: `[Audio file: ${name}, ${Math.round(buf.byteLength / 1024)} KB]` };
    }

    const textContent = await file.text();
    return { name, ext: ext || "txt", kind: "text", textContent };
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (Number(midi) - 69) / 12);
  }

  function audioBufferToWavBlob(buffer) {
    const numChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const numSamples = buffer.length;
    const bytesPerSample = 2;
    const blockAlign = numChannels * bytesPerSample;
    const dataLength = numSamples * blockAlign;
    const arrayBuffer = new ArrayBuffer(44 + dataLength);
    const view = new DataView(arrayBuffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataLength, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataLength, true);

    const channels = [];
    for (let ch = 0; ch < numChannels; ch++) channels.push(buffer.getChannelData(ch));

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const sample = Math.max(-1, Math.min(1, channels[ch][i]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([arrayBuffer], { type: "audio/wav" });
  }

  function buildMidiBlob(score) {
    const tempo = Math.max(50, Math.min(180, Number(score.tempo) || 92));
    const mpqn = Math.round(60000000 / tempo);
    const ppq = 480;
    const events = [];

    events.push({ tick: 0, bytes: [0xff, 0x51, 0x03, (mpqn >> 16) & 0xff, (mpqn >> 8) & 0xff, mpqn & 0xff] });
    for (const n of (score.melody || [])) {
      const startTick = Math.max(0, Math.round((Number(n.beat) || 0) * ppq));
      const durTick = Math.max(60, Math.round((Number(n.duration) || 0.75) * ppq));
      const midi = Math.max(24, Math.min(108, Math.round(Number(n.midi) || 60)));
      const vel = Math.max(30, Math.min(127, Math.round((Number(n.velocity) || 0.8) * 110)));
      events.push({ tick: startTick, bytes: [0x90, midi, vel] });
      events.push({ tick: startTick + durTick, bytes: [0x80, midi, 0] });
    }
    events.sort((a, b) => a.tick - b.tick);

    const trackBytes = [];
    const pushVlq = (v) => {
      let buf = [v & 0x7f];
      while ((v >>= 7) > 0) buf.unshift((v & 0x7f) | 0x80);
      trackBytes.push(...buf);
    };
    let lastTick = 0;
    for (const ev of events) {
      pushVlq(ev.tick - lastTick);
      lastTick = ev.tick;
      trackBytes.push(...ev.bytes);
    }
    pushVlq(0);
    trackBytes.push(0xff, 0x2f, 0x00);

    const header = [
      0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06,
      0x00, 0x00, 0x00, 0x01, (ppq >> 8) & 0xff, ppq & 0xff,
      0x4d, 0x54, 0x72, 0x6b,
      (trackBytes.length >> 24) & 0xff, (trackBytes.length >> 16) & 0xff,
      (trackBytes.length >> 8) & 0xff, trackBytes.length & 0xff
    ];
    return new Blob([new Uint8Array([...header, ...trackBytes])], { type: "audio/midi" });
  }

  async function synthesizeMusic(rawScore) {
    const score = rawScore || {};
    const tempo = Math.max(60, Math.min(160, Number(score.tempo) || 92));
    const secPerBeat = 60 / tempo;
    const bars = Math.max(4, Math.min(12, Number(score.bars) || 8));
    const totalBeats = bars * 4;
    const durationSec = Math.min(16, Math.max(12, totalBeats * secPerBeat + 1.2));
    const sampleRate = 44100;
    const totalSamples = Math.floor(sampleRate * durationSec);
    const ctx = new OfflineAudioContext(2, totalSamples, sampleRate);

    // Master bus + gentle stereo delay/reverb tail
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.75, 0);
    const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = "lowshelf";
  lowShelf.frequency.value = 120;
  lowShelf.gain.value = bassBoostDb;
  const highShelf = ctx.createBiquadFilter();
  highShelf.type = "highshelf";
  highShelf.frequency.value = 4500;
  highShelf.gain.value = trebleBoostDb;
  masterGain.connect(lowShelf);
  lowShelf.connect(highShelf);
  highShelf.connect(ctx.destination);

    const delayL = ctx.createDelay(1.0);
    const delayR = ctx.createDelay(1.0);
    delayL.delayTime.value = secPerBeat * 0.375;
    delayR.delayTime.value = secPerBeat * 0.5;
    const delayGain = ctx.createGain();
    delayGain.gain.value = 0.22;
    const merger = ctx.createChannelMerger(2);
    delayL.connect(merger, 0, 0);
    delayR.connect(merger, 0, 1);
    merger.connect(delayGain);
    delayGain.connect(masterGain);

    // 1. Warm layered stereo synth pads (chords)
    const chords = Array.isArray(score.chords) && score.chords.length
      ? score.chords
      : [{ beat: 0, duration: 4, notes: [48, 52, 55, 59] }, { beat: 4, duration: 4, notes: [53, 57, 60, 64] }];
    for (let rep = 0; rep < Math.ceil(totalBeats / (chords.length * 4)); rep++) {
      chords.forEach((ch, idx) => {
        const beat = (rep * chords.length + idx) * 4;
        if (beat >= totalBeats - 1) return;
        const start = beat * secPerBeat;
        const dur = Math.min(durationSec - start - 0.1, (Number(ch.duration) || 4) * secPerBeat);
        if (dur <= 0.1) return;
        for (const midi of (ch.notes || [48, 52, 55])) {
          const freq = midiToFreq(midi);
          const osc1 = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          osc1.type = "triangle";
          osc2.type = "sine";
          osc1.frequency.setValueAtTime(freq, start);
          osc2.frequency.setValueAtTime(freq * 1.003, start);
          const filter = ctx.createBiquadFilter();
          filter.type = "lowpass";
          filter.frequency.setValueAtTime(1100, start);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, start);
          g.gain.exponentialRampToValueAtTime(0.055, start + 0.18);
          g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
          osc1.connect(filter);
          osc2.connect(filter);
          filter.connect(g);
          g.connect(masterGain);
          g.connect(delayL);
          osc1.start(start);
          osc2.start(start);
          osc1.stop(start + dur + 0.05);
          osc2.stop(start + dur + 0.05);
        }
      });
    }

    // 2. Expressive melody + arpeggiated shimmer
    for (const n of (score.melody || [])) {
      const start = (Number(n.beat) || 0) * secPerBeat;
      if (start >= durationSec - 0.3) continue;
      const dur = Math.min(durationSec - start - 0.05, Math.max(0.2, (Number(n.duration) || 0.75) * secPerBeat));
      const freq = midiToFreq(n.midi || 64);
      const vel = Math.max(0.2, Math.min(1, Number(n.velocity) || 0.75));
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(2800 + Math.max(0, trebleBoostDb) * 280, start);
      filter.frequency.exponentialRampToValueAtTime(900, start + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.14 * vel, start + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(filter);
      filter.connect(g);
      g.connect(masterGain);
      g.connect(delayL);
      g.connect(delayR);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    }

    // 3. Deep warm bass
    for (const b of (score.bass || [])) {
      const start = (Number(b.beat) || 0) * secPerBeat;
      if (start >= durationSec - 0.3) continue;
      const dur = Math.min(durationSec - start - 0.05, Math.max(0.25, (Number(b.duration) || 1.2) * secPerBeat));
      const freq = midiToFreq(b.midi || 36);
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, start);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(320, start);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      const bassPeak = 0.22 + (bassBoostDb > 0 ? Math.min(0.22, bassBoostDb * 0.018) : 0);
    g.gain.exponentialRampToValueAtTime(bassPeak, start + 0.02);
    if (bassBoostDb > 0) { const sub = ctx.createOscillator(); const sg = ctx.createGain(); sub.type = "sine"; sub.frequency.setValueAtTime(freq * 0.5, start); sg.gain.setValueAtTime(0.0001, start); sg.gain.exponentialRampToValueAtTime(Math.min(0.28, 0.1 + bassBoostDb * 0.015), start + 0.02); sg.gain.exponentialRampToValueAtTime(0.0001, start + dur); sub.connect(sg); sg.connect(masterGain); sub.start(start); sub.stop(start + dur + 0.05); }
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(filter);
      filter.connect(g);
      g.connect(masterGain);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    }

    // 4. Punchy synthesized drums
    const noiseLen = Math.floor(sampleRate * 0.12);
    const noiseBuf = ctx.createBuffer(1, noiseLen, sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) nd[i] = Math.random() * 2 - 1;

    for (let beat = 0; beat < totalBeats; beat += 0.5) {
      const t = beat * secPerBeat;
      if (t >= durationSec - 0.25) break;
      const step = Math.round(beat * 2) % 8;
      // Kick on 0, 3, 4 (or 0, 2, 4, 6 for four_on_floor)
      const isKick = score.drumStyle === "four_on_floor" ? step % 2 === 0 : (step === 0 || step === 3 || step === 4);
      if (isKick) {
        const kOsc = ctx.createOscillator();
        kOsc.type = "sine";
        kOsc.frequency.setValueAtTime(140, t);
        kOsc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
        const kg = ctx.createGain();
        kg.gain.setValueAtTime(0.32, t);
        kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        kOsc.connect(kg);
        kg.connect(masterGain);
        kOsc.start(t);
        kOsc.stop(t + 0.18);
      }
      // Snare on 2, 6
      if (step === 2 || step === 6) {
        const sSrc = ctx.createBufferSource();
        sSrc.buffer = noiseBuf;
        const sf = ctx.createBiquadFilter();
        sf.type = "bandpass";
        sf.frequency.value = 1800;
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.16, t);
        sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
        sSrc.connect(sf);
        sf.connect(sg);
        sg.connect(masterGain);
        sSrc.start(t);
      }
      // Crisp hi-hat on every 8th
      const hSrc = ctx.createBufferSource();
      hSrc.buffer = noiseBuf;
      const hf = ctx.createBiquadFilter();
      hf.type = "highpass";
      hf.frequency.value = 6500;
      const hg = ctx.createGain();
      const hatScale = trebleBoostDb > 0 ? 1 + Math.min(0.8, trebleBoostDb * 0.06) : 1;
      hg.gain.setValueAtTime((step % 2 === 0 ? 0.05 : 0.03) * hatScale, t);
      hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      hSrc.connect(hf);
      hf.connect(hg);
      hg.connect(masterGain);
      hSrc.start(t);
    }

    const rendered = await ctx.startRendering();
    const wavBlob = audioBufferToWavBlob(rendered);
    const midiBlob = buildMidiBlob(score);
    const wavUrl = URL.createObjectURL(wavBlob);
    return { wavBlob, midiBlob, wavUrl, duration: rendered.duration };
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
    const scenes = Array.isArray(plan?.scenes) && plan.scenes.length ? plan.scenes : [
      { duration: 2.5, bgTop: "#0b1120", bgBottom: "#1e1b4b", accent: "#38bdf8", title: "Octopine Video", subtitle: "Studio Render", motion: "particles" }
    ];
    const fps = Number(plan?.fps) || 24;
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 405;
    const ctx = canvas.getContext("2d");
    const stream = canvas.captureStream(fps);
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm";
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    const done = new Promise((resolve) => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: "video/webm" });
        resolve({ blob, url: URL.createObjectURL(blob) });
      };
    });

    recorder.start();
    const totalDur = scenes.reduce((acc, s) => acc + (Number(s.duration) || 2.5), 0);
    let elapsed = 0;

    for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
      const sc = scenes[sIdx];
      const dur = Number(sc.duration) || 2.5;
      const frames = Math.max(10, Math.round(dur * fps));
      for (let f = 0; f < frames; f++) {
        const p = f / frames;
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, sc.bgTop || "#090d16");
        grad.addColorStop(1, sc.bgBottom || "#1e293b");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.strokeStyle = sc.accent || "#38bdf8";
        ctx.lineWidth = 2;
        for (let k = 0; k < 6; k++) {
          ctx.globalAlpha = 0.18 + 0.1 * Math.sin(p * Math.PI * 2 + k);
          ctx.beginPath();
          ctx.arc(360 + Math.cos(p * 3 + k) * 180, 202 + Math.sin(p * 2 + k) * 90, 22 + k * 14, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#f8fafc";
        ctx.font = "bold 30px Inter, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(sc.title || "Octopine Studio"), 360, 195);
        ctx.fillStyle = sc.accent || "#38bdf8";
        ctx.font = "16px Inter, sans-serif";
        ctx.fillText(String(sc.subtitle || ""), 360, 232);

        elapsed += 1 / fps;
        if (onProgress) onProgress(Math.min(99, Math.round((elapsed / totalDur) * 100)));
        await new Promise((r) => setTimeout(r, Math.round(1000 / fps)));
      }
    }
    recorder.stop();
    if (onProgress) onProgress(100);
    return await done;
  }

  function parsePageRanges(specStr, totalPages) {
    const s = String(specStr || "").trim().toLowerCase();
    if (!s || s === "all") return Array.from({ length: totalPages }, (_, i) => i);
    const indices = new Set();
    for (const part of s.split(",")) {
      const p = part.trim();
      if (!p) continue;
      if (p.includes("-")) {
        const [a, b] = p.split("-").map((x) => parseInt(x.trim(), 10));
        if (Number.isFinite(a) && Number.isFinite(b)) {
          const start = Math.max(1, Math.min(a, b));
          const end = Math.min(totalPages, Math.max(a, b));
          for (let i = start; i <= end; i++) indices.add(i - 1);
        }
      } else {
        const n = parseInt(p, 10);
        if (Number.isFinite(n) && n >= 1 && n <= totalPages) indices.add(n - 1);
      }
    }
    return Array.from(indices).sort((a, b) => a - b);
  }

  async function applyPdfOperations(pdfArrayBuffer, operations) {
    if (!window.PDFLib) throw new Error("pdf-lib not loaded yet.");
    const { PDFDocument, rgb, StandardFonts, degrees } = window.PDFLib;
    let pdfDoc = await PDFDocument.load(pdfArrayBuffer.slice(0));
    const applied = [];

    for (const op of (operations || [])) {
      const kind = String(op.op || "").toLowerCase();
      if (kind === "extract_pages" && op.pages) {
        const keep = parsePageRanges(op.pages, pdfDoc.getPageCount());
        if (keep.length) {
          const next = await PDFDocument.create();
          const copied = await next.copyPages(pdfDoc, keep);
          copied.forEach((p) => next.addPage(p));
          pdfDoc = next;
          applied.push(`Extracted pages (${op.pages})`);
        }
      } else if (kind === "delete_pages" && op.pages) {
        const del = new Set(parsePageRanges(op.pages, pdfDoc.getPageCount()));
        const keep = Array.from({ length: pdfDoc.getPageCount() }, (_, i) => i).filter((i) => !del.has(i));
        if (keep.length) {
          const next = await PDFDocument.create();
          const copied = await next.copyPages(pdfDoc, keep);
          copied.forEach((p) => next.addPage(p));
          pdfDoc = next;
          applied.push(`Deleted pages (${op.pages})`);
        }
      } else if (kind === "rotate") {
        const deg = Number(op.degrees) || 90;
        const targets = parsePageRanges(op.pages || "all", pdfDoc.getPageCount());
        for (const idx of targets) {
          const page = pdfDoc.getPage(idx);
          const cur = page.getRotation().angle || 0;
          page.setRotation(degrees((cur + deg) % 360));
        }
        applied.push(`Rotated ${op.pages || "all"} pages by ${deg}°`);
      }
    }

    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const total = pdfDoc.getPageCount();

    for (const op of (operations || [])) {
      const kind = String(op.op || "").toLowerCase();
      if (kind === "header" && op.text) {
        for (let i = 0; i < total; i++) {
          const page = pdfDoc.getPage(i);
          const { width, height } = page.getSize();
          page.drawRectangle({ x: 0, y: height - 34, width, height: 34, color: rgb(0.06, 0.09, 0.16), opacity: 0.9 });
          page.drawText(String(op.text), { x: 24, y: height - 22, size: 11, font, color: rgb(0.22, 0.74, 0.97) });
        }
        applied.push(`Added header "${op.text}"`);
      } else if (kind === "footer" && (op.text || op.pageNumbers)) {
        for (let i = 0; i < total; i++) {
          const page = pdfDoc.getPage(i);
          const { width } = page.getSize();
          const label = op.pageNumbers ? `${op.text ? op.text + " • " : ""}Page ${i + 1} of ${total}` : String(op.text);
          page.drawText(label, { x: 24, y: 16, size: 9, font: regularFont, color: rgb(0.35, 0.42, 0.52) });
          page.drawLine({ start: { x: 24, y: 28 }, end: { x: width - 24, y: 28 }, thickness: 0.5, color: rgb(0.75, 0.8, 0.88) });
        }
        applied.push(`Added footer`);
      } else if (kind === "watermark" && op.text) {
        const opacity = Math.max(0.05, Math.min(0.8, Number(op.opacity) || 0.22));
        const size = Math.max(16, Math.min(96, Number(op.size) || 44));
        for (let i = 0; i < total; i++) {
          const page = pdfDoc.getPage(i);
          const { width, height } = page.getSize();
          page.drawText(String(op.text), {
            x: width * 0.18,
            y: height * 0.42,
            size,
            font,
            color: rgb(0.55, 0.12, 0.18),
            opacity,
            rotate: degrees(35)
          });
        }
        applied.push(`Added watermark "${op.text}"`);
      } else if (kind === "text" && op.text) {
        const pIdx = Math.max(0, Math.min(total - 1, (Number(op.page) || 1) - 1));
        const page = pdfDoc.getPage(pIdx);
        page.drawText(String(op.text), {
          x: Number(op.x) || 40,
          y: Number(op.y) || page.getSize().height - 60,
          size: Number(op.size) || 12,
          font: regularFont,
          color: rgb(0.1, 0.12, 0.2)
        });
        applied.push(`Stamped text on page ${pIdx + 1}`);
      }
    }

    const bytes = await pdfDoc.save();
    return {
      pdfBlob: new Blob([bytes], { type: "application/pdf" }),
      summary: applied.length ? applied.join(" • ") : "Saved PDF",
      pageCount: pdfDoc.getPageCount()
    };
  }

  async function mergePdfs(pdfBuffers) {
    if (!window.PDFLib) throw new Error("pdf-lib not loaded yet.");
    const { PDFDocument } = window.PDFLib;
    const merged = await PDFDocument.create();
    for (const buf of pdfBuffers) {
      const src = await PDFDocument.load(buf.slice(0));
      const pages = await merged.copyPages(src, src.getPageIndices());
      pages.forEach((p) => merged.addPage(p));
    }
    const bytes = await merged.save();
    return new Blob([bytes], { type: "application/pdf" });
  }

  async function editPdfWithSpec(pdfBuffers, spec) {
    const ops = Array.isArray(spec?.operations) ? [...spec.operations] : [];
    if (spec?.header) ops.push({ op: "header", text: spec.header });
    if (spec?.footer) ops.push({ op: "footer", text: spec.footer, pageNumbers: true });
    if (spec?.watermark) ops.push({ op: "watermark", text: spec.watermark, opacity: spec.opacity || 0.22 });
    if (spec?.rotate) ops.push({ op: "rotate", degrees: Number(spec.rotate), pages: spec.pages || "all" });
    if (spec?.extractPages) ops.push({ op: "extract_pages", pages: spec.extractPages });
    if (spec?.deletePages) ops.push({ op: "delete_pages", pages: spec.deletePages });

    let baseBuf = pdfBuffers[0];
    if (pdfBuffers.length > 1) {
      const mergedBlob = await mergePdfs(pdfBuffers);
      baseBuf = await mergedBlob.arrayBuffer();
    }
    return await applyPdfOperations(baseBuf, ops);
  }

  async function imagesToPdf(imageDataUrls) {
    if (!window.PDFLib) throw new Error("pdf-lib not loaded yet.");
    const { PDFDocument } = window.PDFLib;
    const doc = await PDFDocument.create();
    for (const url of imageDataUrls) {
      const bytes = await fetch(url).then((r) => r.arrayBuffer());
      const img = url.includes("image/png") ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      const page = doc.addPage([img.width, img.height]);
      page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    }
    const out = await doc.save();
    return new Blob([out], { type: "application/pdf" });
  }

  async function editSpreadsheet(arrayBuffer, fileName, operations) {
    if (!window.XLSX) throw new Error("SheetJS not loaded yet.");
    const wb = window.XLSX.read(arrayBuffer.slice(0), { type: "array" });
    const sheetName = wb.SheetNames[0];
    let rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: "" });
    let exportFmt = fileName.toLowerCase().endsWith(".csv") ? "csv" : "xlsx";
    const applied = [];

    for (const op of (operations || [])) {
      const kind = String(op.op || "").toLowerCase();
      if (kind === "filter_rows" && op.contains) {
        const needle = String(op.contains).toLowerCase();
        rows = rows.filter((r) => {
          if (op.column && op.column in r) return String(r[op.column]).toLowerCase().includes(needle);
          return Object.values(r).some((v) => String(v).toLowerCase().includes(needle));
        });
        applied.push(`Filtered rows matching "${op.contains}"`);
      } else if (kind === "sort" && op.column) {
        const dir = op.direction === "desc" ? -1 : 1;
        rows.sort((a, b) => String(a[op.column] ?? "").localeCompare(String(b[op.column] ?? ""), undefined, { numeric: true }) * dir);
        applied.push(`Sorted by ${op.column}`);
      } else if (kind === "replace" && op.find !== undefined) {
        rows = rows.map((r) => {
          const copy = { ...r };
          for (const k of Object.keys(copy)) {
            if (!op.column || op.column === k) {
              copy[k] = String(copy[k]).split(String(op.find)).join(String(op.replace ?? ""));
            }
          }
          return copy;
        });
        applied.push(`Replaced "${op.find}"`);
      } else if (kind === "export" && op.format) {
        exportFmt = op.format === "csv" ? "csv" : "xlsx";
      }
    }

    const newWs = window.XLSX.utils.json_to_sheet(rows);
    const newWb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(newWb, newWs, sheetName);

    let blob;
    const base = fileName.replace(/\.[^.]+$/, "");
    const outName = `edited_${base}.${exportFmt}`;
    if (exportFmt === "csv") {
      const csvStr = window.XLSX.utils.sheet_to_csv(newWs);
      blob = new Blob([csvStr], { type: "text/csv;charset=utf-8" });
    } else {
      const outArr = window.XLSX.write(newWb, { bookType: "xlsx", type: "array" });
      blob = new Blob([outArr], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    }
    const columns = rows.length ? Object.keys(rows[0]) : [];
    return { blob, fileName: outName, previewRows: rows.slice(0, 12), columns, summary: applied.join(" • ") || "Exported spreadsheet" };
  }

  async function editImageCanvas(dataUrl, operations) {
    const img = await loadImageEl(dataUrl);
    let targetW = img.naturalWidth || img.width;
    let targetH = img.naturalHeight || img.height;
    let rotateDeg = 0;
    let flipH = false;
    let flipV = false;
    let brightness = 100;
    let contrast = 100;
    let saturate = 100;
    let grayscale = false;
    let blur = 0;
    let watermarkText = "";
    let outFormat = "image/png";
    const applied = [];

    for (const op of (operations || [])) {
      const kind = String(op.op || "").toLowerCase();
      if (kind === "resize") {
        if (Number(op.width) > 0) targetW = Number(op.width);
        if (Number(op.height) > 0) targetH = Number(op.height);
        applied.push(`Resized to ${targetW}x${targetH}`);
      } else if (kind === "rotate") {
        rotateDeg = (rotateDeg + (Number(op.degrees) || 90)) % 360;
        applied.push(`Rotated ${op.degrees || 90}°`);
      } else if (kind === "flip_h") {
        flipH = !flipH;
        applied.push("Flipped horizontally");
      } else if (kind === "flip_v") {
        flipV = !flipV;
        applied.push("Flipped vertically");
      } else if (kind === "filter") {
        if (op.brightness) brightness = Number(op.brightness);
        if (op.contrast) contrast = Number(op.contrast);
        if (op.saturate) saturate = Number(op.saturate);
        if (op.grayscale) grayscale = true;
        if (op.blur) blur = Number(op.blur);
        applied.push("Applied color filters");
      } else if (kind === "watermark" && op.text) {
        watermarkText = String(op.text);
        applied.push(`Added watermark "${watermarkText}"`);
      } else if (kind === "convert" && op.format) {
        outFormat = op.format;
        applied.push(`Converted to ${outFormat.split("/")[1]}`);
      }
    }

    const swap = rotateDeg === 90 || rotateDeg === 270;
    const canvas = document.createElement("canvas");
    canvas.width = swap ? targetH : targetW;
    canvas.height = swap ? targetW : targetH;
    const ctx = canvas.getContext("2d");

    ctx.save();
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) grayscale(${grayscale ? 100 : 0}%) blur(${blur}px)`;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotateDeg * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(img, -targetW / 2, -targetH / 2, targetW, targetH);
    ctx.restore();

    if (watermarkText) {
      ctx.save();
      ctx.font = `bold ${Math.max(18, Math.round(canvas.width * 0.045))}px Inter, sans-serif`;
      ctx.fillStyle = "rgba(255,255,255,0.68)";
      ctx.textAlign = "right";
      ctx.fillText(watermarkText, canvas.width - 20, canvas.height - 20);
      ctx.restore();
    }

    const outDataUrl = canvas.toDataURL(outFormat, 0.92);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, outFormat, 0.92));
    return {
      blob,
      dataUrl: outDataUrl,
      width: canvas.width,
      height: canvas.height,
      ext: outFormat.split("/")[1].replace("jpeg", "jpg"),
      summary: applied.join(" • ") || "Edited image"
    };
  }

  async function editAudioWav(arrayBuffer, operations) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    let startSec = 0;
    let endSec = decoded.duration;
    let gainVal = 1.0;
    let fadeIn = 0;
    let fadeOut = 0;

    for (const op of (operations || [])) {
      if (op.op === "trim") {
        startSec = Math.max(0, Number(op.start) || 0);
        if (Number(op.end) > startSec) endSec = Math.min(decoded.duration, Number(op.end));
      } else if (op.op === "gain") {
        gainVal = Math.max(0.1, Math.min(4.0, Number(op.gain) || 1.0));
      } else if (op.op === "fade") {
        fadeIn = Math.max(0, Number(op.fadeIn) || 0);
        fadeOut = Math.max(0, Number(op.fadeOut) || 0);
      }
    }

    const sr = decoded.sampleRate;
    const startIdx = Math.floor(startSec * sr);
    const endIdx = Math.max(startIdx + 1, Math.floor(endSec * sr));
    const len = endIdx - startIdx;
    const outBuf = ctx.createBuffer(decoded.numberOfChannels, len, sr);
    const fadeInSamples = Math.floor(fadeIn * sr);
    const fadeOutSamples = Math.floor(fadeOut * sr);

    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const src = decoded.getChannelData(ch);
      const dst = outBuf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        let s = src[startIdx + i] * gainVal;
        if (fadeInSamples > 0 && i < fadeInSamples) s *= i / fadeInSamples;
        if (fadeOutSamples > 0 && i > len - fadeOutSamples) s *= (len - i) / fadeOutSamples;
        dst[i] = Math.max(-1, Math.min(1, s));
      }
    }
    ctx.close().catch(() => {});
    const wavBlob = audioBufferToWavBlob(outBuf);
    return { wavBlob, wavUrl: URL.createObjectURL(wavBlob), duration: outBuf.duration };
  }

  async function buildDocxBlob(title, text) {
    if (!window.JSZip) throw new Error("JSZip not loaded.");
    const zip = new window.JSZip();
    zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`);
    zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`);
    const paragraphs = [title, ...String(text || "").split(/\r?\n/)].map((line) =>
      `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`
    ).join("");
    zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`);
    return await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }

  function buildHeadedPdfBlob(title, text) {
    const jsPDF = window.jspdf?.jsPDF;
    if (!jsPDF) throw new Error("jsPDF not loaded.");
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    const drawHeader = () => {
      doc.setFillColor(11, 17, 32);
      doc.rect(0, 0, pageW, 54, "F");
      doc.setTextColor(56, 189, 248);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.text(String(title || "Octopine Executive Document").slice(0, 64), 36, 33);
    };

    drawHeader();
    doc.setTextColor(30, 41, 59);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    const lines = doc.splitTextToSize(String(text || ""), pageW - 72);
    let y = 80;
    for (const line of lines) {
      if (y > pageH - 50) {
        doc.addPage();
        drawHeader();
        doc.setTextColor(30, 41, 59);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(11);
        y = 80;
      }
      doc.text(line, 36, y);
      y += 16;
    }
    return doc.output("blob");
  }

  async function exportContent(format, title, text) {
    const safe = String(title || "octopine_export").replace(/[^a-z0-9_-]/gi, "_").slice(0, 40);
    if (format === "pdf") {
      downloadBlob(buildHeadedPdfBlob(title, text), `${safe}.pdf`);
    } else if (format === "docx") {
      downloadBlob(await buildDocxBlob(title, text), `${safe}.docx`);
    } else if (format === "json") {
      downloadBlob(new Blob([JSON.stringify({ title, text }, null, 2)], { type: "application/json" }), `${safe}.json`);
    } else {
      downloadBlob(new Blob([`# ${title}\n\n${text}`], { type: "text/markdown" }), `${safe}.md`);
    }
  }

    function openMediaDb() {
    return new Promise((res, rej) => {
      if (typeof indexedDB === "undefined") return rej(new Error("No IndexedDB"));
      const req = indexedDB.open("octopine_media", 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("videos")) req.result.createObjectStore("videos"); };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  }
  async function saveVideoBlob(id, blob) {
    try { const db = await openMediaDb(); return await new Promise((r, j) => { const tx = db.transaction("videos", "readwrite"); tx.objectStore("videos").put(blob, id); tx.oncomplete = () => { db.close(); r(true); }; tx.onerror = () => { db.close(); j(tx.error); }; }); } catch { return false; }
  }
  async function getVideoBlob(id) {
    try { const db = await openMediaDb(); return await new Promise((r, j) => { const tx = db.transaction("videos", "readonly"); const q = tx.objectStore("videos").get(id); q.onsuccess = () => { db.close(); r(q.result || null); }; q.onerror = () => { db.close(); j(q.error); }; }); } catch { return null; }
  }
  async function deleteVideoBlob(id) {
    try { const db = await openMediaDb(); return await new Promise((r, j) => { const tx = db.transaction("videos", "readwrite"); tx.objectStore("videos").delete(id); tx.oncomplete = () => { db.close(); r(true); }; tx.onerror = () => { db.close(); j(tx.error); }; }); } catch { return false; }
  }
  window.OctopineStudio = {
    saveVideoBlob,
    getVideoBlob,
    deleteVideoBlob,
    downloadBlob,
    blobToBase64,
    arrayBufferToBase64,
    audioBlobToWavBase64,
    readAnyFile,
    synthesizeMusic,
    renderVideoFromPlan,
    applyPdfOperations,
    mergePdfs,
    editPdfWithSpec,
    imagesToPdf,
    editSpreadsheet,
    editImageCanvas,
    editAudioWav,
    buildDocxBlob,
    buildHeadedPdfBlob,
    exportContent
  };
})();
