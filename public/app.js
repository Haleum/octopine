document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const KEYS = {
    THREADS: "octopine_v3_threads",
    ACTIVE_ID: "octopine_v3_active_id",
    MEMORY: "octopine_v3_memory",
    RULES: "octopine_v3_rules",
    THEME: "octopine_v3_theme"
  };

  const loadJson = (k, fb) => {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : fb;
    } catch {
      return fb;
    }
  };

  const saveJson = (k, v) => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  };

  const state = {
    threads: loadJson(KEYS.THREADS, []),
    activeId: localStorage.getItem(KEYS.ACTIVE_ID) || null,
    memory: loadJson(KEYS.MEMORY, []),
    rules: loadJson(KEYS.RULES, []),
    theme: localStorage.getItem(KEYS.THEME) || "dark",
    mode: "chat",
    webSearch: true,
    mathMode: true,
    autoLearn: false,
    attachments: [],
    sending: false
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    appShell: $("appShell"),
    sidebar: $("sidebar"),
    sidebarToggleBtn: $("sidebarToggleBtn"),
    newChatBtn: $("newChatBtn"),
    chatSearch: $("chatSearch"),
    threadList: $("threadList"),
    threadTitle: $("threadTitle"),
    tierSelect: $("tierSelect"),
    webToggle: $("webToggle"),
    mathToggle: $("mathToggle"),
    learnToggle: $("learnToggle"),
    liveBtn: $("liveBtn"),
    cmdBtn: $("cmdBtn"),
    memoryBtn: $("memoryBtn"),
    rulesBtn: $("rulesBtn"),
    exportBtn: $("exportBtn"),
    themeToggleBtn: $("themeToggleBtn"),
    chatContainer: $("chatContainer"),
    welcomeView: $("welcomeView"),
    messagesList: $("messagesList"),
    fileWorkbench: $("fileWorkbench"),
    attachmentTray: $("attachmentTray"),
    attachBtn: $("attachBtn"),
    fileInput: $("fileInput"),
    promptInput: $("promptInput"),
    micBtn: $("micBtn"),
    sendBtn: $("sendBtn"),
    modeStrip: $("modeStrip"),
    toastContainer: $("toastContainer")
  };

  function toast(msg, kind = "info") {
    if (!el.toastContainer) return;
    const d = document.createElement("div");
    d.className = `toast toast-${kind}`;
    d.textContent = msg;
    el.toastContainer.appendChild(d);
    setTimeout(() => d.remove(), 3500);
  }

  function persistThreads() {
    const clean = state.threads.slice(0, 40).map((t) => ({
      id: t.id,
      title: t.title,
      updatedAt: t.updatedAt,
      messages: (t.messages || []).map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        think: m.think || "",
        meta: m.meta || "",
        sources: m.sources || [],
        artifacts: (m.artifacts || []).map((a) => {
          const copy = { ...a };
          delete copy.wavUrl;
          delete copy.wavBlob;
          delete copy.midiBlob;
          delete copy.videoUrl;
          delete copy.fileBlob;
          delete copy.autoPlay;
          return copy;
        })
      }))
    }));
    saveJson(KEYS.THREADS, clean);
    if (state.activeId) localStorage.setItem(KEYS.ACTIVE_ID, state.activeId);
  }

  function getActiveThread() {
    let t = state.threads.find((x) => x.id === state.activeId);
    if (!t) {
      t = { id: "t_" + Date.now(), title: "New Chat", updatedAt: Date.now(), messages: [] };
      state.threads.unshift(t);
      state.activeId = t.id;
      persistThreads();
    }
    return t;
  }

  function createNewChat() {
    const t = { id: "t_" + Date.now(), title: "New Chat", updatedAt: Date.now(), messages: [] };
    state.threads.unshift(t);
    state.activeId = t.id;
    state.attachments = [];
    renderAttachments();
    persistThreads();
    renderThreads();
    renderMessages();
    el.promptInput?.focus();
  }

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderMarkdown(md) {
    const text = String(md || "");
    const codeBlocks = [];
    const withPlaceholders = text.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(`<pre class="code-block"><div class="code-head"><span>${escHtml(lang || "code")}</span><button type="button" class="copy-code-btn">Copy</button></div><code>${escHtml(code.trimEnd())}</code></pre>`);
      return `@@CODEBLOCK_${idx}@@`;
    });

    let html = escHtml(withPlaceholders)
      .replace(/^### (.+)$/gm, "<h3>$1</h3>")
      .replace(/^## (.+)$/gm, "<h2>$1</h2>")
      .replace(/^# (.+)$/gm, "<h1>$1</h1>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
      .replace(/`([^`\n]+)`/g, "<code>$1</code>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/^\s*[-*] (.+)$/gm, "<li>$1</li>")
      .replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`)
      .replace(/\n{2,}/g, "</p><p>")
      .replace(/\n/g, "<br/>");

    html = `<p>${html}</p>`.replace(/<p><\/p>/g, "");
    codeBlocks.forEach((blk, i) => {
      html = html.replace(`@@CODEBLOCK_${i}@@`, blk);
    });
    return html;
  }

  function drawWaveform(canvas, score) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width = 460;
    const h = canvas.height = 56;
    ctx.fillStyle = "#0b1120";
    ctx.fillRect(0, 0, w, h);
    const notes = score?.melody || [];
    const bars = 48;
    for (let i = 0; i < bars; i++) {
      const n = notes[i % Math.max(1, notes.length)];
      const amp = n ? (0.35 + ((n.midi % 12) / 16)) : 0.35;
      const bh = Math.round(amp * (h - 12));
      ctx.fillStyle = i % 2 === 0 ? "#38bdf8" : "#818cf8";
      ctx.fillRect(i * 9 + 6, (h - bh) / 2, 5, bh);
    }
  }

  function renderArtifact(art) {
    const card = document.createElement("div");
    card.className = "artifact-card";
    card.style.cssText = "margin-top:10px;padding:12px;border-radius:12px;border:1px solid rgba(148,163,184,0.22);background:rgba(15,23,42,0.65);";

    if (art.type === "music") {
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong>🎵 ${escHtml(art.title || "Octopine Studio Track")}</strong>
          <span style="font-size:11px;color:#94a3b8;">${escHtml(art.score?.genre || "")} • ${art.score?.tempo || 92} BPM • ${art.score?.key || "C"}</span>
        </div>
        <canvas style="width:100%;height:56px;border-radius:8px;margin-bottom:8px;display:block;"></canvas>
        <audio controls style="width:100%;margin-bottom:8px;"></audio>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn-sm dl-wav-btn" style="padding:5px 10px;border-radius:6px;border:1px solid rgba(56,189,248,0.4);background:rgba(56,189,248,0.15);color:#e2e8f0;cursor:pointer;">⬇ Download .wav</button>
          <button type="button" class="btn-sm dl-mid-btn" style="padding:5px 10px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:#cbd5e1;cursor:pointer;">⬇ Download .mid</button>
        </div>
      `;
      const audioEl = card.querySelector("audio");
      const waveCanvas = card.querySelector("canvas");
      drawWaveform(waveCanvas, art.score);

      const bindAudio = (wavUrl) => {
        audioEl.src = wavUrl;
        if (art.autoPlay) {
          art.autoPlay = false;
          audioEl.play().catch(() => {});
        }
      };

      if (art.wavBlob instanceof Blob && art.wavUrl) {
        bindAudio(art.wavUrl);
      } else if (art.score && window.OctopineStudio?.synthesizeMusic) {
        window.OctopineStudio.synthesizeMusic(art.score).then((res) => {
          art.wavBlob = res.wavBlob;
          art.midiBlob = res.midiBlob;
          art.wavUrl = res.wavUrl;
          bindAudio(res.wavUrl);
        }).catch(() => {});
      }

      card.querySelector(".dl-wav-btn").onclick = async () => {
        if (!(art.wavBlob instanceof Blob) && art.score) {
          const res = await window.OctopineStudio.synthesizeMusic(art.score);
          art.wavBlob = res.wavBlob;
          art.midiBlob = res.midiBlob;
        }
        if (art.wavBlob) window.OctopineStudio.downloadBlob(art.wavBlob, "octopine_track.wav");
      };
      card.querySelector(".dl-mid-btn").onclick = async () => {
        if (!(art.midiBlob instanceof Blob) && art.score) {
          const res = await window.OctopineStudio.synthesizeMusic(art.score);
          art.wavBlob = res.wavBlob;
          art.midiBlob = res.midiBlob;
        }
        if (art.midiBlob) window.OctopineStudio.downloadBlob(art.midiBlob, "octopine_track.mid");
      };
      return card;
    }

    if (art.type === "image") {
      const rawImg = art.dataUrl || art.imageBase64 || "";
    const src = rawImg ? (rawImg.startsWith("data:") ? rawImg : `data:${art.mimeType || "image/png"};base64,${rawImg}`) : "";
      card.innerHTML = `
        <div style="margin-bottom:6px;"><strong>🎨 ${escHtml(art.title || "Generated Image")}</strong></div>
        ${src ? `<img src="${src}" alt="Generated image" style="max-width:100%;border-radius:10px;display:block;margin-bottom:8px;" />` : ""}
        <button type="button" class="btn-sm dl-img-btn" style="padding:5px 10px;border-radius:6px;border:1px solid rgba(56,189,248,0.4);background:rgba(56,189,248,0.15);color:#e2e8f0;cursor:pointer;">⬇ Download Image</button>
      `;
      card.querySelector(".dl-img-btn").onclick = async () => {
        if (art.fileBlob instanceof Blob) {
          window.OctopineStudio.downloadBlob(art.fileBlob, art.fileName || "octopine_image.png");
        } else if (src) {
          const blob = await fetch(src).then((r) => r.blob());
          window.OctopineStudio.downloadBlob(blob, art.fileName || "octopine_image.png");
        }
      };
      return card;
    }

    if (art.type === "video") {
      card.innerHTML = `
        <div style="margin-bottom:6px;"><strong>🎬 ${escHtml(art.title || "Rendered Video")}</strong></div>
        ${art.videoUrl ? `<video controls src="${art.videoUrl}" style="width:100%;max-height:320px;border-radius:10px;margin-bottom:8px;"></video>` : `<div style="color:#94a3b8;font-size:12px;">Video blob expired on reload. Regenerate to play.</div>`}
      `;
      return card;
    }

    if (art.type === "cad") {
      card.innerHTML = `
        <div style="margin-bottom:8px;"><strong>📐 ${escHtml(art.title || "AutoCAD Blueprint")}</strong></div>
        <div style="margin-bottom:8px;">${art.svg || ""}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn-sm dl-dxf-btn" style="padding:5px 10px;border-radius:6px;border:1px solid rgba(56,189,248,0.4);background:rgba(56,189,248,0.15);color:#e2e8f0;cursor:pointer;">⬇ Download .dxf</button>
          <button type="button" class="btn-sm dl-scr-btn" style="padding:5px 10px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:#cbd5e1;cursor:pointer;">⬇ Download .scr</button>
        </div>
      `;
      card.querySelector(".dl-dxf-btn").onclick = () => window.OctopineStudio.downloadBlob(new Blob([art.dxf || ""], { type: "application/dxf" }), "drawing.dxf");
      card.querySelector(".dl-scr-btn").onclick = () => window.OctopineStudio.downloadBlob(new Blob([art.scr || ""], { type: "text/plain" }), "script.scr");
      return card;
    }

    if (art.type === "file") {
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div><strong>📄 ${escHtml(art.fileName || "edited_file")}</strong><div style="font-size:12px;color:#94a3b8;">${escHtml(art.summary || "Ready for download")}</div></div>
          <button type="button" class="btn-primary btn-sm dl-file-btn">⬇ Download ${escHtml(art.fileName || "File")}</button>
        </div>
        ${art.previewHtml ? `<div style="margin-top:8px;max-height:220px;overflow:auto;">${art.previewHtml}</div>` : ""}
      `;
      card.querySelector(".dl-file-btn").onclick = () => {
        if (art.fileBlob instanceof Blob) {
          window.OctopineStudio.downloadBlob(art.fileBlob, art.fileName || "edited_file");
        } else if (art.textContent !== undefined) {
          window.OctopineStudio.downloadBlob(new Blob([art.textContent], { type: "text/plain" }), art.fileName || "edited_file.txt");
        } else {
          toast("File buffer expired after reload; please re-run edit.", "error");
        }
      };
      return card;
    }

    return card;
  }

  function renderMessages() {
    const t = getActiveThread();
    if (el.threadTitle) el.threadTitle.textContent = t.title || "New Chat";
    if (!el.messagesList) return;
    el.messagesList.innerHTML = "";
    const hasMsgs = t.messages && t.messages.length > 0;
    if (el.welcomeView) el.welcomeView.classList.toggle("hidden", hasMsgs);

    for (const m of (t.messages || [])) {
      const row = document.createElement("div");
      row.className = `msg-row ${m.role === "user" ? "msg-user" : "msg-assistant"}`;

      const bubble = document.createElement("div");
      bubble.className = "msg-bubble";

      if (m.think) {
        const det = document.createElement("details");
        det.style.cssText = "margin-bottom:8px;padding:6px 10px;border-radius:8px;background:rgba(15,23,42,0.5);border:1px solid rgba(148,163,184,0.2);font-size:12px;";
        det.innerHTML = `<summary style="cursor:pointer;color:#94a3b8;">🧠 Reasoning</summary><div style="margin-top:6px;white-space:pre-wrap;color:#cbd5e1;">${escHtml(m.think)}</div>`;
        bubble.appendChild(det);
      }

      const body = document.createElement("div");
      body.className = "msg-content";
      body.innerHTML = m.role === "user" ? escHtml(m.content).replace(/\n/g, "<br/>") : renderMarkdown(m.content);
      bubble.appendChild(body);

      body.querySelectorAll(".copy-code-btn").forEach((btn) => {
        btn.onclick = () => {
          const code = btn.closest("pre")?.querySelector("code")?.textContent || "";
          navigator.clipboard?.writeText(code);
          toast("Copied code!");
        };
      });

      for (const art of (m.artifacts || [])) {
        bubble.appendChild(renderArtifact(art));
      }

      if (m.sources && m.sources.length) {
        const srcDiv = document.createElement("div");
        srcDiv.style.cssText = "margin-top:8px;font-size:11px;color:#94a3b8;display:flex;flex-wrap:wrap;gap:6px;";
        srcDiv.innerHTML = m.sources.map((s, i) => `<a href="${escHtml(s.url)}" target="_blank" rel="noopener noreferrer" style="padding:2px 6px;border-radius:4px;background:rgba(56,189,248,0.12);color:#38bdf8;text-decoration:none;">[${i + 1}] ${escHtml(s.title)}</a>`).join("");
        bubble.appendChild(srcDiv);
      }

      if (m.meta) {
        const meta = document.createElement("div");
        meta.style.cssText = "margin-top:6px;font-size:11px;color:#64748b;";
        meta.textContent = m.meta;
        bubble.appendChild(meta);
      }

      row.appendChild(bubble);
      el.messagesList.appendChild(row);
    }

    if (el.chatContainer) el.chatContainer.scrollTop = el.chatContainer.scrollHeight;
  }

  function renderThreads() {
    if (!el.threadList) return;
    const q = (el.chatSearch?.value || "").trim().toLowerCase();
    el.threadList.innerHTML = "";
    for (const t of state.threads) {
      if (q && !(t.title || "").toLowerCase().includes(q)) continue;
      const btn = document.createElement("button");
      btn.className = `thread-item ${t.id === state.activeId ? "active" : ""}`;
      btn.textContent = t.title || "New Chat";
      btn.onclick = () => {
        state.activeId = t.id;
        persistThreads();
        renderThreads();
        renderMessages();
      };
      el.threadList.appendChild(btn);
    }
  }

  function renderAttachments() {
    if (!el.attachmentTray) return;
    if (!state.attachments.length) {
      el.attachmentTray.classList.add("hidden");
      el.attachmentTray.innerHTML = "";
      return;
    }
    el.attachmentTray.classList.remove("hidden");
    el.attachmentTray.innerHTML = "";
    state.attachments.forEach((a, idx) => {
      const chip = document.createElement("span");
      chip.className = "attach-chip";
      chip.style.cssText = "display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border-radius:6px;background:rgba(56,189,248,0.14);font-size:12px;margin:4px;";
      chip.innerHTML = `📎 ${escHtml(a.name)} <button type="button" style="background:none;border:none;color:#f87171;cursor:pointer;">✕</button>`;
      chip.querySelector("button").onclick = () => {
        state.attachments.splice(idx, 1);
        renderAttachments();
      };
      el.attachmentTray.appendChild(chip);
    });
  }

  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll(".mode-pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.mode === mode);
    });
    if (el.fileWorkbench) {
      el.fileWorkbench.classList.toggle("hidden", mode !== "fileedit");
    }
    if (mode === "autoreset") {
      createNewChat();
      setMode("chat");
      toast("Auto-Reset: Started fresh chat.");
    }
  }

  function detectAutoIntent(text) {
    const t = String(text || "").trim();
    if (!t) return "chat";
    if (state.attachments.length > 0 && /\b(edit|watermark|rotate|merge|delete\s+page|extract\s+page|convert|resize|filter|update\s+this\s+file|stamp|header|footer|trim|sort)\b/i.test(t)) {
      return "fileedit";
    }
    if (/\b(play|compose|make|create|generate)\b.*\b(music|song|beat|track|lofi|lo-fi|melody|tune|audio)\b|^play\s+(some\s+)?music/i.test(t)) {
      return "music";
    }
    if (/\b(generate|create|draw|make|paint)\b.*\b(image|picture|photo|illustration|artwork|logo)\b/i.test(t)) {
      return "image";
    }
    if (/\b(generate|create|make|render)\b.*\b(video|animation|clip|movie)\b/i.test(t)) {
      return "video";
    }
    if (/\b(create|draw|make|generate)\b.*\b(autocad|cad|dxf|blueprint|floor\s*plan)\b/i.test(t)) {
      return "cad";
    }
    return "chat";
  }

  function pushAssistantMessage(thread, content, extra = {}) {
    const raw = typeof content === "string" ? content : (content?.response ?? content?.reply ?? content?.text ?? content?.choices?.[0]?.message?.content ?? JSON.stringify(content, null, 2));
    const safeContent = typeof raw === "string" ? raw : JSON.stringify(raw, null, 2);
    thread.messages.push({
      id: "m_" + Date.now(),
      role: "assistant",
      content: safeContent,
      think: extra.think || "",
      meta: extra.meta || "",
      sources: extra.sources || [],
      artifacts: extra.artifacts || []
    });
    thread.updatedAt = Date.now();
    persistThreads();
    renderMessages();
  }

  async function executeFileEdit(thread, promptText) {
    const att = state.attachments[0];
    if (!att) {
      pushAssistantMessage(thread, "Please attach a file (PDF, DOCX, XLSX, CSV, PNG/JPG/WebP, WAV, DXF, or Code) first to edit it.");
      return;
    }

    if (att.kind === "pdf" && att.arrayBuffer) {
      const res = await fetch("/api/edit-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: promptText,
          fileName: att.name,
          fileType: "pdf",
          pageCount: att.pageCount || 1,
          textPreview: att.textContent || ""
        })
      });
      const plan = await res.json();
      const pdfBuffers = state.attachments.filter((a) => a.kind === "pdf" && a.arrayBuffer).map((a) => a.arrayBuffer);
      const out = await window.OctopineStudio.editPdfWithSpec(pdfBuffers, { operations: plan.operations || [] });
      pushAssistantMessage(thread, `Applied PDF edits to **${att.name}**: ${out.summary} (${out.pageCount} pages).`, {
        artifacts: [{ type: "file", fileName: `edited_${att.name}`, fileBlob: out.pdfBlob, summary: out.summary }]
      });
      return;
    }

    if (att.kind === "image" && att.dataUrl) {
      const res = await fetch("/api/edit-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: promptText, fileName: att.name, fileType: "image" })
      });
      const plan = await res.json();
      const out = await window.OctopineStudio.editImageCanvas(att.dataUrl, plan.operations || []);
      const base = att.name.replace(/\.[^.]+$/, "");
      pushAssistantMessage(thread, `Edited image **${att.name}**: ${out.summary}.`, {
        artifacts: [{ type: "image", title: `edited_${base}.${out.ext}`, dataUrl: out.dataUrl, fileBlob: out.blob, fileName: `edited_${base}.${out.ext}` }]
      });
      return;
    }

    if (att.kind === "sheet" && att.arrayBuffer) {
      const res = await fetch("/api/edit-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: promptText,
          fileName: att.name,
          fileType: "sheet",
          columns: att.columns || [],
          sampleRows: att.sampleRows || []
        })
      });
      const plan = await res.json();
      const out = await window.OctopineStudio.editSpreadsheet(att.arrayBuffer, att.name, plan.operations || []);
      const tableHtml = out.columns.length
        ? `<table style="width:100%;border-collapse:collapse;font-size:11px;"><thead><tr>${out.columns.map((c) => `<th style="border:1px solid #334155;padding:4px;text-align:left;">${escHtml(c)}</th>`).join("")}</tr></thead><tbody>${out.previewRows.map((r) => `<tr>${out.columns.map((c) => `<td style="border:1px solid #334155;padding:4px;">${escHtml(r[c])}</td>`).join("")}</tr>`).join("")}</tbody></table>`
        : "";
      pushAssistantMessage(thread, `Updated spreadsheet **${att.name}**: ${out.summary}.`, {
        artifacts: [{ type: "file", fileName: out.fileName, fileBlob: out.blob, summary: out.summary, previewHtml: tableHtml }]
      });
      return;
    }

    if (att.kind === "audio" && att.arrayBuffer) {
      const res = await fetch("/api/edit-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: promptText, fileName: att.name, fileType: "audio" })
      });
      const plan = await res.json();
      const out = await window.OctopineStudio.editAudioWav(att.arrayBuffer, plan.operations || []);
      pushAssistantMessage(thread, `Processed audio **${att.name}** (${out.duration.toFixed(1)}s).`, {
        artifacts: [{ type: "file", fileName: `edited_${att.name.replace(/\.[^.]+$/, "")}.wav`, fileBlob: out.wavBlob, summary: `${out.duration.toFixed(1)}s WAV` }]
      });
      return;
    }

    // DOCX / Code / Text / JSON / MD / HTML / SVG / DXF
    const res = await fetch("/api/file-edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: promptText, fileName: att.name, fileContent: att.textContent || "" })
    });
    const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    const editedText = data.editedContent || "";
    if (att.kind === "docx") {
      const docxBlob = await window.OctopineStudio.buildDocxBlob(att.name, editedText);
      pushAssistantMessage(thread, `Edited Word document **${att.name}**.`, {
        artifacts: [{ type: "file", fileName: `edited_${att.name}`, fileBlob: docxBlob, summary: "Compiled valid .docx" }]
      });
    } else {
      const blob = new Blob([editedText], { type: "text/plain;charset=utf-8" });
      pushAssistantMessage(thread, `Edited **${att.name}**:\n\n\`\`\`${att.ext || "txt"}\n${editedText.slice(0, 1500)}\n\`\`\``, {
        artifacts: [{ type: "file", fileName: `edited_${att.name}`, fileBlob: blob, textContent: editedText, summary: `Updated .${att.ext || "txt"}` }]
      });
    }
  }

  async function handleSend() {
    if (state.sending) return;
    const rawText = (el.promptInput?.value || "").trim();
    if (!rawText && state.attachments.length === 0) return;

    const thread = getActiveThread();
    if (thread.title === "New Chat" && rawText) {
      thread.title = rawText.slice(0, 42);
    }

    thread.messages.push({ id: "u_" + Date.now(), role: "user", content: rawText || `[Attached ${state.attachments.length} file(s)]` });
    if (el.promptInput) el.promptInput.value = "";
    state.sending = true;
    if (el.sendBtn) el.sendBtn.disabled = true;
    renderThreads();
    renderMessages();

    const effectiveMode = state.mode === "chat" ? detectAutoIntent(rawText) : state.mode;

    try {
      if (effectiveMode === "music") {
        const res = await fetch("/api/music", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: rawText || "Warm chill music" })
        });
        const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        const score = data.score;
        const synth = await window.OctopineStudio.synthesizeMusic(score);
        pushAssistantMessage(thread, `Composed **${score.title || "Octopine Track"}** (${score.genre || "Studio"}, ${score.tempo} BPM, ${Math.round(synth.duration)}s).`, {
          meta: `Music Studio • ${data.modelUsed || ""}`,
          artifacts: [{
            type: "music",
            title: score.title,
            score,
            wavBlob: synth.wavBlob,
            midiBlob: synth.midiBlob,
            wavUrl: synth.wavUrl,
            autoPlay: true
          }]
        });
      } else if (effectiveMode === "image") {
        const res = await fetch("/api/image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: rawText })
        });
        const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        if (!data.imageBase64) throw new Error("Image generator returned an empty image.");
        pushAssistantMessage(thread, `Generated image for: *${rawText}*`, {
          meta: `Image Studio • ${data.modelUsed || ""}`,
          artifacts: [{ type: "image", title: rawText.slice(0, 40), imageBase64: data.imageBase64, mimeType: data.mimeType }]
        });
      } else if (effectiveMode === "video") {
        const res = await fetch("/api/video-plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: rawText })
        });
        const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        const vid = await window.OctopineStudio.renderVideoFromPlan(data.plan);
        const videoId = "vid_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
        if (vid.blob && window.OctopineStudio.saveVideoBlob) await window.OctopineStudio.saveVideoBlob(videoId, vid.blob);
        pushAssistantMessage(thread, `Rendered WebM video: **${data.plan?.title || "Video"}**`, {
          meta: `Video Studio • ${data.modelUsed || ""}`,
          artifacts: [{ type: "video", title: data.plan?.title, videoId, videoUrl: vid.url }]
        });
      } else if (effectiveMode === "cad") {
        const res = await fetch("/api/cad", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: rawText })
        });
        const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        pushAssistantMessage(thread, `Generated 2D AutoCAD R12 DXF & Blueprint: **${data.spec?.title || "CAD"}**`, {
          meta: `AutoCAD Studio • ${data.modelUsed || ""}`,
          artifacts: [{ type: "cad", title: data.spec?.title, dxf: data.dxf, scr: data.scr, svg: data.svg }]
        });
      } else if (effectiveMode === "headedpdf") {
        const pdfBlob = window.OctopineStudio.buildHeadedPdfBlob(rawText.slice(0, 48), rawText);
        pushAssistantMessage(thread, `Generated Headed Executive PDF.`, {
          artifacts: [{ type: "file", fileName: "octopine_document.pdf", fileBlob: pdfBlob, summary: "Headed PDF" }]
        });
      } else if (effectiveMode === "fileedit") {
        await executeFileEdit(thread, rawText);
      } else if (effectiveMode === "agent") {
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ goal: rawText })
        });
        const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        pushAssistantMessage(thread, data.reply || "No response.", {
          sources: data.sources || [],
          meta: `Agent • ${data.modelUsed || ""} • ${data.latencyMs || 0}ms`
        });
      } else {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tier: el.tierSelect?.value || "balanced",
            messages: thread.messages.map((m) => ({ role: m.role, content: m.content })),
            attachments: state.attachments.map((a) => ({ name: a.name, textContent: a.textContent, imageBase64: a.imageBase64 })),
            memory: state.memory,
            rules: state.rules,
            webSearch: state.webSearch,
            mathMode: state.mathMode,
            autoLearn: state.autoLearn
          })
        });
        const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        if (Array.isArray(data.learnedFacts) && data.learnedFacts.length) {
          state.memory = Array.from(new Set([...state.memory, ...data.learnedFacts]));
          saveJson(KEYS.MEMORY, state.memory);
        }
        pushAssistantMessage(thread, data.reply || data.error || "No response.", {
          think: data.think || "",
          sources: data.sources || [],
          meta: `${data.modelUsed || ""} • ${data.latencyMs || 0}ms`
        });
      }
    } catch (err) {
      pushAssistantMessage(thread, `Error: ${err?.message || String(err)}`);
    } finally {
      state.sending = false;
      if (el.sendBtn) el.sendBtn.disabled = false;
      state.attachments = [];
      renderAttachments();
    }
  }

  // Event wiring
  el.newChatBtn?.addEventListener("click", createNewChat);
  el.chatSearch?.addEventListener("input", renderThreads);
  el.sendBtn?.addEventListener("click", handleSend);
  el.promptInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  el.attachBtn?.addEventListener("click", () => el.fileInput?.click());
  el.fileInput?.addEventListener("change", async (e) => {
    for (const f of Array.from(e.target.files || [])) {
      try {
        const parsed = await window.OctopineStudio.readAnyFile(f);
        state.attachments.push(parsed);
      } catch (err) {
        toast(`Failed to read ${f.name}: ${err.message}`, "error");
      }
    }
    e.target.value = "";
    renderAttachments();
  });

  document.querySelectorAll(".mode-pill").forEach((p) => {
    p.addEventListener("click", () => setMode(p.dataset.mode));
  });

  document.querySelectorAll(".quick-chip").forEach((c) => {
    c.addEventListener("click", () => {
      if (el.promptInput) el.promptInput.value = c.dataset.prompt || "";
      handleSend();
    });
  });

  el.webToggle?.addEventListener("click", () => {
    state.webSearch = !state.webSearch;
    el.webToggle.classList.toggle("active", state.webSearch);
  });
  el.mathToggle?.addEventListener("click", () => {
    state.mathMode = !state.mathMode;
    el.mathToggle.classList.toggle("active", state.mathMode);
  });
  el.learnToggle?.addEventListener("click", () => {
    state.autoLearn = !state.autoLearn;
    el.learnToggle.classList.toggle("active", state.autoLearn);
  });
  el.sidebarToggleBtn?.addEventListener("click", () => el.sidebar?.classList.toggle("collapsed"));
  el.themeToggleBtn?.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem(KEYS.THEME, state.theme);
  });

  // Workbench Tabs & Direct Controls
  document.querySelectorAll(".wb-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".wb-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const target = tab.dataset.wbTab;
      $("wbPanelPdf")?.classList.toggle("hidden", target !== "pdf");
      $("wbPanelImage")?.classList.toggle("hidden", target !== "image");
      $("wbPanelSheet")?.classList.toggle("hidden", target !== "sheet");
      $("wbPanelAudio")?.classList.toggle("hidden", target !== "audio");
    });
  });

  $("wbApplyPdfBtn")?.addEventListener("click", async () => {
    const pdfs = state.attachments.filter((a) => a.kind === "pdf" && a.arrayBuffer);
    if (!pdfs.length) return toast("Attach at least one PDF first.", "error");
    const ops = [];
    const header = $("wbPdfHeader")?.value.trim();
    const footer = $("wbPdfFooter")?.value.trim();
    const watermark = $("wbPdfWatermark")?.value.trim();
    const opacity = Number($("wbPdfOpacity")?.value) || 0.22;
    const rotate = Number($("wbPdfRotate")?.value) || 0;
    const pages = $("wbPdfPages")?.value.trim() || "all";
    const pageAction = $("wbPdfPageAction")?.value || "none";
    const stamp = $("wbPdfStampText")?.value.trim();

    if (pageAction === "extract" && pages !== "all") ops.push({ op: "extract_pages", pages });
    if (pageAction === "delete" && pages !== "all") ops.push({ op: "delete_pages", pages });
    if (rotate) ops.push({ op: "rotate", degrees: rotate, pages });
    if (header) ops.push({ op: "header", text: header });
    if (footer) ops.push({ op: "footer", text: footer, pageNumbers: true });
    if (watermark) ops.push({ op: "watermark", text: watermark, opacity });
    if (stamp) ops.push({ op: "text", page: 1, text: stamp, x: 40, y: 720, size: 12 });

    const out = await window.OctopineStudio.editPdfWithSpec(pdfs.map((p) => p.arrayBuffer), { operations: ops });
    const thread = getActiveThread();
    pushAssistantMessage(thread, `Direct PDF Edit complete: ${out.summary} (${out.pageCount} pages).`, {
      artifacts: [{ type: "file", fileName: `edited_${pdfs[0].name}`, fileBlob: out.pdfBlob, summary: out.summary }]
    });
  });

  $("wbMergePdfBtn")?.addEventListener("click", async () => {
    const pdfs = state.attachments.filter((a) => a.kind === "pdf" && a.arrayBuffer);
    if (pdfs.length < 2) return toast("Attach 2 or more PDFs to merge.", "error");
    const blob = await window.OctopineStudio.mergePdfs(pdfs.map((p) => p.arrayBuffer));
    pushAssistantMessage(getActiveThread(), `Merged ${pdfs.length} PDFs into **merged.pdf**.`, {
      artifacts: [{ type: "file", fileName: "merged.pdf", fileBlob: blob, summary: `${pdfs.length} PDFs merged` }]
    });
  });

  $("wbImgsToPdfBtn")?.addEventListener("click", async () => {
    const imgs = state.attachments.filter((a) => a.kind === "image" && a.dataUrl);
    if (!imgs.length) return toast("Attach one or more images first.", "error");
    const blob = await window.OctopineStudio.imagesToPdf(imgs.map((i) => i.dataUrl));
    pushAssistantMessage(getActiveThread(), `Converted ${imgs.length} image(s) to **images.pdf**.`, {
      artifacts: [{ type: "file", fileName: "images.pdf", fileBlob: blob, summary: `${imgs.length} pages` }]
    });
  });

  $("wbApplyImgBtn")?.addEventListener("click", async () => {
    const img = state.attachments.find((a) => a.kind === "image" && a.dataUrl);
    if (!img) return toast("Attach an image first.", "error");
    const ops = [];
    const w = Number($("wbImgWidth")?.value), h = Number($("wbImgHeight")?.value);
    if (w > 0 || h > 0) ops.push({ op: "resize", width: w || undefined, height: h || undefined });
    const rot = Number($("wbImgRotate")?.value) || 0;
    if (rot) ops.push({ op: "rotate", degrees: rot });
    ops.push({
      op: "filter",
      brightness: Number($("wbImgBrightness")?.value) || 100,
      contrast: Number($("wbImgContrast")?.value) || 100,
      grayscale: Boolean($("wbImgGrayscale")?.checked)
    });
    const wm = $("wbImgWatermark")?.value.trim();
    if (wm) ops.push({ op: "watermark", text: wm });
    ops.push({ op: "convert", format: $("wbImgFormat")?.value || "image/png" });
    const out = await window.OctopineStudio.editImageCanvas(img.dataUrl, ops);
    pushAssistantMessage(getActiveThread(), `Edited image **${img.name}**: ${out.summary}.`, {
      artifacts: [{ type: "image", title: `edited_${img.name}`, dataUrl: out.dataUrl, fileBlob: out.blob, fileName: `edited_${img.name.replace(/\.[^.]+$/, "")}.${out.ext}` }]
    });
  });

  $("wbApplySheetBtn")?.addEventListener("click", async () => {
    const sh = state.attachments.find((a) => a.kind === "sheet" && a.arrayBuffer);
    if (!sh) return toast("Attach an Excel or CSV file first.", "error");
    const ops = [];
    const filter = $("wbSheetFilter")?.value.trim();
    const sortCol = $("wbSheetSortCol")?.value.trim();
    const fmt = $("wbSheetFormat")?.value || "xlsx";
    if (filter) ops.push({ op: "filter_rows", contains: filter });
    if (sortCol) ops.push({ op: "sort", column: sortCol, direction: "asc" });
    ops.push({ op: "export", format: fmt });
    const out = await window.OctopineStudio.editSpreadsheet(sh.arrayBuffer, sh.name, ops);
    pushAssistantMessage(getActiveThread(), `Updated spreadsheet **${sh.name}**: ${out.summary}.`, {
      artifacts: [{ type: "file", fileName: out.fileName, fileBlob: out.blob, summary: out.summary }]
    });
  });

  $("wbApplyAudioBtn")?.addEventListener("click", async () => {
    const au = state.attachments.find((a) => a.kind === "audio" && a.arrayBuffer);
    if (!au) return toast("Attach a WAV/Audio file first.", "error");
    const ops = [
      { op: "trim", start: Number($("wbAudioStart")?.value) || 0, end: Number($("wbAudioEnd")?.value) || 0 },
      { op: "gain", gain: Number($("wbAudioGain")?.value) || 1.0 },
      { op: "fade", fadeIn: Number($("wbAudioFadeIn")?.value) || 0, fadeOut: Number($("wbAudioFadeOut")?.value) || 0 }
    ];
    const out = await window.OctopineStudio.editAudioWav(au.arrayBuffer, ops);
    pushAssistantMessage(getActiveThread(), `Edited audio **${au.name}** (${out.duration.toFixed(1)}s).`, {
      artifacts: [{ type: "file", fileName: `edited_${au.name.replace(/\.[^.]+$/, "")}.wav`, fileBlob: out.wavBlob, summary: `${out.duration.toFixed(1)}s WAV` }]
    });
  });

  // Modals (Memory, Rules, Export, Live, Cmd)
  document.querySelectorAll(".close-modal").forEach((b) => {
    b.addEventListener("click", () => $(b.dataset.close)?.classList.add("hidden"));
  });
  el.memoryBtn?.addEventListener("click", () => $("memoryModal")?.classList.remove("hidden"));
  el.rulesBtn?.addEventListener("click", () => $("rulesModal")?.classList.remove("hidden"));
  el.exportBtn?.addEventListener("click", () => $("exportModal")?.classList.remove("hidden"));
  el.liveBtn?.addEventListener("click", () => $("liveModal")?.classList.remove("hidden"));
  el.cmdBtn?.addEventListener("click", () => $("cmdModal")?.classList.remove("hidden"));

  document.querySelectorAll(".export-fmt-btn").forEach((b) => {
    b.addEventListener("click", async () => {
      const t = getActiveThread();
      const text = (t.messages || []).map((m) => `**${m.role.toUpperCase()}**: ${m.content}`).join("\n\n");
      await window.OctopineStudio.exportContent(b.dataset.fmt, t.title || "Octopine Chat", text);
      $("exportModal")?.classList.add("hidden");
    });
  });


  function setupMic() {
    if (!el.micBtn) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null, listening = false;
    el.micBtn.addEventListener("click", () => {
      if (!SR) return toast("Speech recognition is not supported in this browser.", "error");
      if (listening && rec) { rec.stop(); return; }
      rec = new SR();
      rec.continuous = false; rec.interimResults = false; rec.lang = "en-US";
      rec.onstart = () => { listening = true; el.micBtn.classList.add("active"); el.micBtn.setAttribute("aria-pressed", "true"); };
      rec.onresult = (ev) => {
        const t = Array.from(ev.results).map((r) => r[0]?.transcript || "").join(" ").trim();
        if (t) { const c = el.promptInput.value.trim(); el.promptInput.value = c ? c + " " + t : t; el.promptInput.dispatchEvent(new Event("input")); el.promptInput.focus(); }
      };
      rec.onerror = (ev) => toast("Mic error: " + (ev.error || "permission denied"), "error");
      rec.onend = () => { listening = false; el.micBtn.classList.remove("active"); el.micBtn.setAttribute("aria-pressed", "false"); };
      try { rec.start(); } catch (e) { toast("Could not start microphone: " + e.message, "error"); }
    });
  }
  function renderListModal(listId, arr, key, emptyMsg) {
    const list = $(listId);
    if (!list) return;
    if (!arr.length) { list.innerHTML = '<div class="muted" style="padding:8px 0;">' + emptyMsg + '</div>'; return; }
    list.innerHTML = arr.map((item, idx) =>
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,0.08);"><span>' + escHtml(item) + '</span><button class="btn-secondary" data-del="' + idx + '" style="padding:3px 8px;font-size:12px;">Delete</button></div>'
    ).join("");
    list.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
      arr.splice(Number(b.dataset.del), 1); saveJson(key, arr); renderListModal(listId, arr, key, emptyMsg);
    }));
  }
  function setupMemoryAndRules() {
    const bind = (inId, btnId, openBtn, listId, arr, key, emptyMsg) => {
      const inp = $(inId), btn = $(btnId);
      const add = () => { const v = (inp?.value || "").trim(); if (!v) return; if (!arr.includes(v)) { arr.push(v); saveJson(key, arr); } inp.value = ""; renderListModal(listId, arr, key, emptyMsg); };
      btn?.addEventListener("click", add);
      inp?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
      openBtn?.addEventListener("click", () => renderListModal(listId, arr, key, emptyMsg));
      renderListModal(listId, arr, key, emptyMsg);
    };
    bind("memoryInput", "addMemoryBtn", el.memoryBtn, "memoryList", state.memory, KEYS.MEMORY, "No saved memory facts yet.");
    bind("ruleInput", "addRuleBtn", el.rulesBtn, "rulesList", state.rules, KEYS.RULES, "No custom rules added yet.");
  }
  function setupCommandPalette() {
    const inp = $("cmdSearchInput"), list = $("cmdList");
    if (!list) return;
    const cmds = [
      ["New Chat", () => createNewChat()], ["Mode: Chat", () => setMode("chat")],
      ["Mode: Agent", () => setMode("agent")], ["Mode: Image", () => setMode("image")],
      ["Mode: Video", () => setMode("video")], ["Mode: Music", () => setMode("music")],
      ["Mode: CAD", () => setMode("cad")], ["Open Memory", () => el.memoryBtn?.click()],
      ["Open Rules", () => el.rulesBtn?.click()], ["Open Live Mode", () => el.liveBtn?.click()]
    ];
    const render = (q = "") => {
      const t = q.trim().toLowerCase(), f = cmds.filter(([l]) => !t || l.toLowerCase().includes(t));
      list.innerHTML = f.length ? f.map(([l], i) => '<button class="btn-secondary" data-cmd="' + i + '" style="width:100%;text-align:left;padding:8px 10px;margin-bottom:6px;">' + escHtml(l) + '</button>').join("") : '<div class="muted">No matching commands.</div>';
      list.querySelectorAll("[data-cmd]").forEach((b) => b.addEventListener("click", () => { el.cmdModal?.classList.add("hidden"); f[Number(b.dataset.cmd)][1](); }));
    };
    const openCmd = () => { el.cmdModal?.classList.remove("hidden"); if (inp) { inp.value = ""; setTimeout(() => inp.focus(), 30); } render(""); };
    inp?.addEventListener("input", () => render(inp.value));
    el.cmdBtn?.addEventListener("click", openCmd);
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); !el.cmdModal?.classList.contains("hidden") ? el.cmdModal.classList.add("hidden") : openCmd(); }
      else if (e.key === "Escape") document.querySelectorAll(".modal-backdrop:not(.hidden)").forEach((m) => m.classList.add("hidden"));
    });
    render("");
  }

  function setupLiveMode() {
    const startBtn = $("liveStartBtn"), stopBtn = $("liveStopBtn"), camBtn = $("liveCamBtn"),
      vid = $("liveVideoPreview"), statusEl = $("liveStatusText");
    if (!startBtn || !stopBtn) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null, camStream = null, active = false, speaking = false;
    const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };
    const stopCam = () => { if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; } if (vid) vid.srcObject = null; };
    const stopAll = () => { active = false; speaking = false; try { rec?.stop(); } catch {} rec = null; try { window.speechSynthesis?.cancel(); } catch {} stopCam(); setStatus("Live session stopped."); };
    camBtn?.addEventListener("click", async () => {
      if (camStream) { stopCam(); setStatus(active ? "Listening (camera off)..." : "Camera off."); return; }
      if (!navigator.mediaDevices?.getUserMedia) return setStatus("Camera API not supported in this browser.");
      try { camStream = await navigator.mediaDevices.getUserMedia({ video: true }); if (vid) vid.srcObject = camStream; setStatus(active ? "Camera on • Listening..." : "Camera preview ready."); }
      catch (e) { setStatus("Camera permission denied: " + (e.message || e.name)); }
    });
    const speak = (text) => {
      if (!("speechSynthesis" in window) || !text) { speaking = false; if (active) startRec(); return; }
      speaking = true; try { rec?.stop(); } catch {}
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.slice(0, 600));
      u.onend = u.onerror = () => { speaking = false; if (active) { setStatus("Listening..."); startRec(); } };
      setStatus("Speaking reply..."); window.speechSynthesis.speak(u);
    };
    const startRec = () => {
      if (!active || speaking) return;
      rec = new SR(); rec.continuous = true; rec.interimResults = false; rec.lang = "en-US";
      rec.onresult = async (ev) => {
        const txt = Array.from(ev.results).slice(ev.resultIndex).map((r) => r[0]?.transcript || "").join(" ").trim();
        if (!txt || !active) return;
        setStatus("Heard: " + txt + " • Thinking...");
        try {
          const th = getActiveThread();
          const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt: txt, threadId: th.id, history: th.messages.slice(-8).map((m) => ({ role: m.role, content: m.content })), memory: state.memory, rules: state.rules, tier: state.tier }) });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Chat failed");
          speak(data.reply || "Done.");
        } catch (err) { setStatus("Error: " + err.message); }
      };
      rec.onerror = (ev) => { if (ev.error === "not-allowed") { active = false; setStatus("Microphone permission denied."); } };
      rec.onend = () => { if (active && !speaking) try { rec.start(); } catch {} };
      try { rec.start(); } catch (e) { setStatus("Could not start mic: " + e.message); }
    };
    startBtn.addEventListener("click", () => { if (!SR) return setStatus("Speech recognition is not supported in this browser."); active = true; setStatus("Listening... Speak now."); startRec(); });
    stopBtn.addEventListener("click", stopAll);
    el.liveModal?.addEventListener("click", (e) => { if (e.target === el.liveModal || e.target.closest(".close-modal")) stopAll(); });
  }

  // Init
  document.documentElement.setAttribute("data-theme", state.theme);
  renderThreads();
  renderMessages();
});
