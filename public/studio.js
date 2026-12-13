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
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  // 1. ALL-FORMAT INPUT READER
  async function readAnyFile(file) {
    const name = file.name || "file";
    const ext = name.split(".").pop().toLowerCase();
    const mime = file.type || "";

    if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
      const dataUrl = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      return { kind: "image", name, type: mime || `image/${ext}`, dataUrl };
    }

    if (mime.startsWith("audio/") || ["mp3", "wav", "m4a", "ogg", "webm"].includes(ext)) {
      try {
        const fd = new FormData();
        fd.append("audio", file, name);
        const res = await fetch("/api/transcribe", { method: "POST", body: fd });
        if (res.ok) {
          const data = await res.json();
          if (data.text) {
            return { kind: "audio", name, type: "audio-transcript", textContent: `[Audio Transcript of ${name}]:\n${data.text}` };
          }
        }
      } catch (_) {}
      return { kind: "audio", name, type: mime || "audio", textContent: `[Attached audio file: ${name}, ${Math.round(file.size / 1024)} KB]` };
    }

    if (ext === "pdf" && window.pdfjsLib) {
      try {
        if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
        }
        const buf = await file.arrayBuffer();
        const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
        const pages = [];
        for (let i = 1; i <= Math.min(pdf.numPages, 25); i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          pages.push(`--- Page ${i} ---\n` + content.items.map((it) => it.str).join(" "));
        }
        return { kind: "document", name, type: "pdf", textContent: pages.join("\n\n") };
      } catch (e) {
        return { kind: "document", name, type: "pdf", textContent: `[PDF attached: ${name}, text extraction fallback: ${e.message}]` };
      }
    }

    if (ext === "docx" && window.mammoth) {
      try {
        const buf = await file.arrayBuffer();
        const res = await window.mammoth.extractRawText({ arrayBuffer: buf });
        return { kind: "document", name, type: "docx", textContent: res.value || "" };
      } catch (e) {
        return { kind: "document", name, type: "docx", textContent: `[DOCX attached: ${name}, ${e.message}]` };
      }
    }

    if (["xlsx", "xls"].includes(ext) && window.XLSX) {
      try {
        const buf = await file.arrayBuffer();
        const wb = window.XLSX.read(buf, { type: "array" });
        const out = wb.SheetNames.map((sn) => `### Sheet: ${sn}\n` + window.XLSX.utils.sheet_to_csv(wb.Sheets[sn])).join("\n\n");
        return { kind: "spreadsheet", name, type: ext, textContent: out };
      } catch (e) {
        return { kind: "spreadsheet", name, type: ext, textContent: `[Spreadsheet attached: ${name}]` };
      }
    }

    if (ext === "zip" && window.JSZip) {
      try {
        const buf = await file.arrayBuffer();
        const zip = await window.JSZip.loadAsync(buf);
        const entries = [];
        let count = 0;
        for (const [path, entry] of Object.entries(zip.files)) {
          if (entry.dir) continue;
          if (count < 15 && /\.(txt|md|json|js|ts|py|csv|html|css|dxf)$/i.test(path)) {
            const content = await entry.async("string");
            entries.push(`--- ${path} ---\n${content.slice(0, 2000)}`);
          } else {
            entries.push(`- ${path}`);
          }
          count++;
        }
        return { kind: "archive", name, type: "zip", textContent: entries.join("\n") };
      } catch (_) {}
    }

    if (mime.startsWith("video/") || ["mp4", "mov", "avi"].includes(ext)) {
      return { kind: "video", name, type: mime || "video", textContent: `[Attached video: ${name}, size: ${Math.round(file.size / 1024)} KB]` };
    }

    // Default text / code / csv / dxf / md / json
    const text = await file.text();
    return { kind: "text", name, type: ext || "text", textContent: text };
  }

  // 2. ALL-FORMAT OUTPUT EXPORTER
  function parseMarkdownTable(text) {
    const lines = String(text || "").split("\n");
    const rows = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
        if (/^\|[\s:-]+\|$/.test(trimmed.replace(/\|/g, "|"))) {
          const cells = trimmed.slice(1, -1).split("|").map((c) => c.trim());
          if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
        }
        const cells = trimmed.slice(1, -1).split("|").map((c) => c.trim());
        rows.push(cells);
      }
    }
    if (rows.length >= 2) return rows;
    return String(text || "")
      .split("\n")
      .filter((l) => l.trim())
      .map((l, i) => [i + 1, l.trim()]);
  }

  function exportHeadedPDF({ title, text, model, thinkingLevel }) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      alert("PDF library is still loading. Please try again in a moment.");
      return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 44;

    // Executive Dark Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageW, 74, "F");
    doc.setTextColor(34, 211, 238);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("OCTOPINE AI  •  VERIFIED DOCUMENT", margin, 26);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text(String(title || "Octopine Report").slice(0, 62), margin, 48);
    doc.setTextColor(148, 163, 184);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`UTC: ${new Date().toISOString()}   |   Model: ${model || "Workers AI"}   |   Thinking: ${thinkingLevel || "balanced"}`, margin, 64);

    // Body
    doc.setTextColor(24, 26, 32);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    const cleanText = String(text || "").replace(/\*\*/g, "").replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-z]*\n?/gi, "").replace(/```/g, ""));
    const lines = doc.splitTextToSize(cleanText, pageW - margin * 2);
    let y = 102;
    const lineH = 16;

    for (const line of lines) {
      if (y > pageH - 54) {
        doc.addPage();
        y = 50;
      }
      doc.text(line, margin, y);
      y += lineH;
    }

    // Footers
    const totalPages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFontSize(9);
      doc.setTextColor(120, 128, 145);
      doc.text(`Page ${p} of ${totalPages}`, pageW - margin - 55, pageH - 24);
    }

    doc.save(`octopine-${Date.now()}.pdf`);
  }

  async function exportDOCX({ title, text }) {
    if (!window.JSZip) {
      downloadBlob(new Blob([text], { type: "text/plain" }), `octopine-${Date.now()}.txt`);
      return;
    }
    const zip = new window.JSZip();
    zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`);
    zip.folder("_rels").file(".rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`);
    const paragraphs = [title || "Octopine AI Document", ...String(text || "").split("\n")]
      .map((line) => `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`)
      .join("");
    zip.folder("word").file("document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${paragraphs}</w:body>
</w:document>`);
    const blob = await zip.generateAsync({ type: "blob" });
    downloadBlob(blob, `octopine-${Date.now()}.docx`);
  }

  function exportXLSX({ text }) {
    const rows = parseMarkdownTable(text);
    if (window.XLSX) {
      const ws = window.XLSX.utils.aoa_to_sheet(rows);
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, "Octopine");
      window.XLSX.writeFile(wb, `octopine-${Date.now()}.xlsx`);
    } else {
      exportCSV({ text });
    }
  }

  function exportCSV({ text }) {
    const rows = parseMarkdownTable(text);
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `octopine-${Date.now()}.csv`);
  }

  function exportDXF({ text, dxfContent }) {
    if (dxfContent) {
      downloadBlob(new Blob([dxfContent], { type: "application/dxf" }), `octopine-cad-${Date.now()}.dxf`);
      return;
    }
    const lines = ["0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1009", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"];
    const textLines = String(text || "").split("\n").slice(0, 40);
    textLines.forEach((l, idx) => {
      lines.push("0", "TEXT", "8", "0", "10", "10", "20", String(280 - idx * 7), "30", "0", "40", "4", "1", l.slice(0, 80));
    });
    lines.push("0", "ENDSEC", "0", "EOF");
    downloadBlob(new Blob([lines.join("\n")], { type: "application/dxf" }), `octopine-${Date.now()}.dxf`);
  }

  async function exportContent(format, payload) {
    const { title = "Octopine Document", text = "", model = "", thinkingLevel = "", dxfContent = "", speaker = "asteria" } = payload;
    if (format === "pdf") return exportHeadedPDF({ title, text, model, thinkingLevel });
    if (format === "docx") return exportDOCX({ title, text });
    if (format === "xlsx") return exportXLSX({ text });
    if (format === "csv") return exportCSV({ text });
    if (format === "dxf") return exportDXF({ text, dxfContent });
    if (format === "md") return downloadBlob(new Blob([text], { type: "text/markdown;charset=utf-8" }), `octopine-${Date.now()}.md`);
    if (format === "txt") return downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), `octopine-${Date.now()}.txt`);
    if (format === "json") return downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), `octopine-${Date.now()}.json`);
    if (format === "html") {
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeXml(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:800px;margin:40px auto;line-height:1.6;padding:0 20px;}</style></head><body><h1>${escapeXml(title)}</h1><pre style="white-space:pre-wrap;font-family:inherit;">${escapeXml(text)}</pre></body></html>`;
      return downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), `octopine-${Date.now()}.html`);
    }
    if (format === "mp3") {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, speaker })
      });
      if (!res.ok) {
        alert("Neural MP3 export is temporarily unavailable.");
        return;
      }
      const blob = await res.blob();
      return downloadBlob(blob, `octopine-voice-${Date.now()}.mp3`);
    }
  }

  // 3. MUSIC WAV / MIDI SYNTHESIZER
  const NOTE_MAP = { C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11 };
  function noteToMidi(noteStr) {
    const m = String(noteStr || "C4").match(/^([A-G][#b]?)(-?\d)$/);
    if (!m) return 60;
    return (Number(m[2]) + 1) * 12 + (NOTE_MAP[m[1]] ?? 0);
  }
  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function audioBufferToWavBlob(buffer) {
    const numCh = buffer.numberOfChannels;
    const len = buffer.length * numCh * 2 + 44;
    const ab = new ArrayBuffer(len);
    const view = new DataView(ab);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, "RIFF");
    view.setUint32(4, len - 8, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * numCh * 2, true);
    view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, buffer.length * numCh * 2, true);

    let offset = 44;
    const ch0 = buffer.getChannelData(0);
    const ch1 = numCh > 1 ? buffer.getChannelData(1) : ch0;
    for (let i = 0; i < buffer.length; i++) {
      const s0 = Math.max(-1, Math.min(1, ch0[i]));
      const s1 = Math.max(-1, Math.min(1, ch1[i]));
      view.setInt16(offset, s0 < 0 ? s0 * 0x8000 : s0 * 0x7fff, true);
      offset += 2;
      if (numCh > 1) {
        view.setInt16(offset, s1 < 0 ? s1 * 0x8000 : s1 * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([ab], { type: "audio/wav" });
  }

  function buildMidiBlob(score) {
    const bpm = Number(score.bpm) || 112;
    const mpqn = Math.round(60000000 / bpm);
    const ppq = 480;
    const events = [];

    const addNote = (beat, dur, midi, vel = 90) => {
      const t0 = Math.max(0, Math.round(beat * ppq));
      const t1 = Math.max(t0 + 60, Math.round((beat + dur) * ppq));
      events.push({ tick: t0, bytes: [0x90, midi & 127, vel & 127] });
      events.push({ tick: t1, bytes: [0x80, midi & 127, 0] });
    };

    (score.chords || []).forEach((c) => (c.notes || []).forEach((n) => addNote(c.beat, c.duration || 2, noteToMidi(n), 68)));
    (score.melody || []).forEach((m) => addNote(m.beat, m.duration || 1, noteToMidi(m.note), Math.round((m.velocity || 0.85) * 110)));
    (score.bass || []).forEach((b) => addNote(b.beat, b.duration || 2, noteToMidi(b.note), 95));

    events.sort((a, b) => a.tick - b.tick);
    const trackBytes = [0x00, 0xff, 0x51, 0x03, (mpqn >> 16) & 255, (mpqn >> 8) & 255, mpqn & 255];
    let lastTick = 0;
    const writeVar = (v) => {
      const out = [v & 0x7f];
      let val = v >> 7;
      while (val > 0) {
        out.unshift((val & 0x7f) | 0x80);
        val >>= 7;
      }
      return out;
    };
    for (const ev of events) {
      const delta = ev.tick - lastTick;
      lastTick = ev.tick;
      trackBytes.push(...writeVar(delta), ...ev.bytes);
    }
    trackBytes.push(0x00, 0xff, 0x2f, 0x00);

    const hdr = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (ppq >> 8) & 255, ppq & 255];
    const tLen = trackBytes.length;
    const trkHdr = [0x4d, 0x54, 0x72, 0x6b, (tLen >> 24) & 255, (tLen >> 16) & 255, (tLen >> 8) & 255, tLen & 255];
    return new Blob([new Uint8Array([...hdr, ...trkHdr, ...trackBytes])], { type: "audio/midi" });
  }

  async function synthesizeMusic(score) {
    const bpm = Number(score.bpm) || 112;
    const secPerBeat = 60 / bpm;
    const totalBeats = Number(score.totalBeats) || 32;
    const durationSec = Math.min(Math.max(totalBeats * secPerBeat + 1.5, 6), 45);
    const sampleRate = 44100;
    const ctx = new OfflineAudioContext(2, Math.floor(durationSec * sampleRate), sampleRate);

    const master = ctx.createGain();
    master.gain.value = 0.65;
    master.connect(ctx.destination);

    // Chords (warm pad)
    (score.chords || []).forEach((ch) => {
      const t = (Number(ch.beat) || 0) * secPerBeat;
      const d = (Number(ch.duration) || 2) * secPerBeat;
      (ch.notes || []).forEach((n) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = midiToFreq(noteToMidi(n));
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.12, t + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, t + d);
        osc.connect(g).connect(master);
        osc.start(t);
        osc.stop(t + d + 0.05);
      });
    });

    // Melody (lead synth)
    (score.melody || []).forEach((m) => {
      const t = (Number(m.beat) || 0) * secPerBeat;
      const d = (Number(m.duration) || 1) * secPerBeat;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.value = midiToFreq(noteToMidi(m.note));
      filter.type = "lowpass";
      filter.frequency.value = 2400;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.18 * (m.velocity || 0.85), t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + d);
      osc.connect(filter).connect(g).connect(master);
      osc.start(t);
      osc.stop(t + d + 0.04);
    });

    // Bass
    (score.bass || []).forEach((b) => {
      const t = (Number(b.beat) || 0) * secPerBeat;
      const d = (Number(b.duration) || 2) * secPerBeat;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = midiToFreq(noteToMidi(b.note));
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.28, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + d);
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + d + 0.05);
    });

    // Drums
    const drums = score.drums || {};
    (drums.kick || []).forEach((beat) => {
      const t = beat * secPerBeat;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.setValueAtTime(140, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      g.gain.setValueAtTime(0.45, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + 0.2);
    });

    const rendered = await ctx.startRendering();
    const wavBlob = audioBufferToWavBlob(rendered);
    const midiBlob = buildMidiBlob(score);
    return {
      wavUrl: URL.createObjectURL(wavBlob),
      midiUrl: URL.createObjectURL(midiBlob)
    };
  }

  // 4. VIDEO CANVAS / MEDIARECORDER STUDIO
  async function createVideoFromPlan(plan, onProgress) {
    const scenes = Array.isArray(plan.scenes) ? plan.scenes.slice(0, 4) : [];
    const loadedFrames = [];

    for (let i = 0; i < scenes.length; i++) {
      onProgress(`Generating scene ${i + 1} of ${scenes.length} with FLUX...`);
      const res = await fetch("/api/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: scenes[i].imagePrompt, steps: 4 })
      });
      const data = await res.json();
      if (!data.imageUrl) throw new Error("Scene image generation failed");
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = data.imageUrl;
      });
      loadedFrames.push({ img, scene: scenes[i] });
    }

    onProgress("Rendering 1280×720 WebM video...");
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext("2d");

    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm" });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    const donePromise = new Promise((resolve) => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: "video/webm" });
        resolve(URL.createObjectURL(blob));
      };
    });

    recorder.start();
    const fps = 30;
    for (const frame of loadedFrames) {
      const dur = Number(frame.scene.durationSec) || 3.5;
      const totalFrames = Math.floor(dur * fps);
      for (let f = 0; f < totalFrames; f++) {
        const p = f / totalFrames;
        const motion = frame.scene.motion || "zoom-in";
        let scale = 1.05;
        let ox = 0;
        if (motion === "zoom-in") scale = 1 + p * 0.12;
        else if (motion === "zoom-out") scale = 1.12 - p * 0.12;
        else if (motion === "pan-left") ox = -p * 48;
        else if (motion === "pan-right") ox = p * 48;

        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const w = canvas.width * scale;
        const h = canvas.height * scale;
        ctx.drawImage(frame.img, (canvas.width - w) / 2 + ox, (canvas.height - h) / 2, w, h);

        // Cinematic subtitle bar
        ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
        ctx.fillRect(0, canvas.height - 84, canvas.width, 84);
        ctx.fillStyle = "#ffffff";
        ctx.font = "600 26px Inter, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(frame.scene.caption || "", canvas.width / 2, canvas.height - 34);

        await new Promise((r) => setTimeout(r, 1000 / fps));
      }
    }
    recorder.stop();
    const videoUrl = await donePromise;
    return { videoUrl, title: plan.title || "Octopine Cinema" };
  }

  // 5. AUTOCAD SVG BLUEPRINT RENDERER
  function renderCadSvg(geometry) {
    const entities = Array.isArray(geometry && geometry.entities) ? geometry.entities : [];
    let minX = 0, minY = 0, maxX = 200, maxY = 120;
    entities.forEach((e) => {
      if (e.type === "RECT") {
        minX = Math.min(minX, e.x || 0);
        minY = Math.min(minY, e.y || 0);
        maxX = Math.max(maxX, (e.x || 0) + (e.width || 0));
        maxY = Math.max(maxY, (e.y || 0) + (e.height || 0));
      } else if (e.type === "CIRCLE" || e.type === "ARC") {
        minX = Math.min(minX, (e.cx || 0) - (e.r || 0));
        minY = Math.min(minY, (e.cy || 0) - (e.r || 0));
        maxX = Math.max(maxX, (e.cx || 0) + (e.r || 0));
        maxY = Math.max(maxY, (e.cy || 0) + (e.r || 0));
      } else if (e.type === "LINE") {
        minX = Math.min(minX, e.x1 || 0, e.x2 || 0);
        minY = Math.min(minY, e.y1 || 0, e.y2 || 0);
        maxX = Math.max(maxX, e.x1 || 0, e.x2 || 0);
        maxY = Math.max(maxY, e.y1 || 0, e.y2 || 0);
      }
    });
    const pad = Math.max((maxX - minX) * 0.18, 25);
    const vx = minX - pad;
    const vy = minY - pad;
    const vw = (maxX - minX) + pad * 2;
    const vh = (maxY - minY) + pad * 2;

    const svgItems = entities.map((e) => {
      const layer = String(e.layer || "OUTLINE").toUpperCase();
      const color = layer === "CENTERLINES" ? "#f43f5e" : layer === "DIMENSIONS" ? "#facc15" : layer === "HOLES" ? "#34d399" : "#22d3ee";
      const dash = layer === "CENTERLINES" ? 'stroke-dasharray="4 3"' : "";
      if (e.type === "RECT") {
        return `<rect x="${e.x}" y="${e.y}" width="${e.width}" height="${e.height}" fill="none" stroke="${color}" stroke-width="1.4" />`;
      }
      if (e.type === "CIRCLE") {
        return `<circle cx="${e.cx}" cy="${e.cy}" r="${e.r}" fill="none" stroke="${color}" stroke-width="1.3" />`;
      }
      if (e.type === "LINE") {
        return `<line x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}" stroke="${color}" stroke-width="1.1" ${dash} />`;
      }
      if (e.type === "POLYLINE" && Array.isArray(e.points)) {
        const pts = e.points.map((p) => `${p[0]},${p[1]}`).join(" ");
        return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.3" />`;
      }
      if (e.type === "TEXT") {
        return `<text x="${e.x}" y="${e.y}" fill="#facc15" font-size="${Math.max(e.height || 5, 4)}" font-family="JetBrains Mono, monospace">${escapeXml(e.text)}</text>`;
      }
      return "";
    }).join("\n");

    return `<svg class="artifact-cad-svg" viewBox="${vx} ${vy} ${vw} ${vh}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="cadGrid" width="20" height="20" patternUnits="userSpaceOnUse">
      <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(34,211,238,0.1)" stroke-width="0.6"/>
    </pattern>
  </defs>
  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#0a192f"/>
  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="url(#cadGrid)"/>
  ${svgItems}
</svg>`;
  }

  // 6. OCTOPINE LIVE VOICE & TTS ENGINE
  let activeAudio = null;

  function stopSpeaking() {
    if (activeAudio) {
      activeAudio.pause();
      activeAudio = null;
    }
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }

  async function speakText(text, speaker = "asteria") {
    stopSpeaking();
    const clean = String(text || "").replace(/```[\s\S]*?```/g, "").replace(/[*_#`>]/g, "").trim();
    if (!clean) return;
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean, speaker })
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        activeAudio = new Audio(url);
        await new Promise((resolve) => {
          activeAudio.onended = resolve;
          activeAudio.onerror = resolve;
          activeAudio.play().catch(resolve);
        });
        URL.revokeObjectURL(url);
        return;
      }
    } catch (_) {}

    // Fallback to browser SpeechSynthesis
    if (window.speechSynthesis) {
      await new Promise((resolve) => {
        const utter = new SpeechSynthesisUtterance(clean.slice(0, 900));
        utter.onend = resolve;
        utter.onerror = resolve;
        window.speechSynthesis.speak(utter);
      });
    }
  }

  window.OctopineStudio = {
    readAnyFile,
    exportContent,
    synthesizeMusic,
    createVideoFromPlan,
    renderCadSvg,
    speakText,
    stopSpeaking,
    downloadBlob
  };
})();
