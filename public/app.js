document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const KEYS = {
    THREADS: "octopine_v3_threads",
    ACTIVE_ID: "octopine_v3_active_id",
    MEMORY: "octopine_v3_memory",
    RULES: "octopine_v3_rules",
    THEME: "octopine_v3_theme",
    THINKING: "octopine_v3_thinking",
    VOICE: "octopine_v3_voice"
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
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  };

  const state = {
    threads: loadJson(KEYS.THREADS, []),
    activeId: localStorage.getItem(KEYS.ACTIVE_ID) || null,
    memory: loadJson(KEYS.MEMORY, []),
    rules: loadJson(KEYS.RULES, []),
    theme: localStorage.getItem(KEYS.THEME) || "dark",
    thinkingLevel: localStorage.getItem(KEYS.THINKING) || "balanced",
    voice: localStorage.getItem(KEYS.VOICE) || "asteria",
    mode: "chat",
    modeLocked: false,
    webSearch: true,
    mathMode: true,
    autoLearn: true,
    attachments: [],
    isBusy: false,
    liveStream: null,
    liveAudioStream: null,
    liveVadOn: false,
    liveTtsAudio: null
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    sidebar: $("sidebar"),
    sidebarToggleBtn: $("sidebarToggleBtn"),
    newChatBtn: $("newChatBtn"),
    threadList: $("threadList"),
    memoryCount: $("memoryCount"),
    rulesCount: $("rulesCount"),
    voiceSelect: $("voiceSelect"),
    liveVoiceSelect: $("liveVoiceSelect"),
    themeToggleBtn: $("themeToggleBtn"),
    themeIcon: $("themeIcon"),
    themeLabel: $("themeLabel"),
    thinkingControl: $("thinkingControl"),
    agentToggleBtn: $("agentToggleBtn"),
    heroEmpty: $("heroEmpty"),
    messagesEl: $("messagesEl"),
    chatCanvas: $("chatCanvas"),
    modeStrip: $("modeStrip"),
    modeLockBtn: $("modeLockBtn"),
    attachmentTray: $("attachmentTray"),
    promptInput: $("promptInput"),
    fileInput: $("fileInput"),
    attachBtn: $("attachBtn"),
    webToggle: $("webToggle"),
    mathToggle: $("mathToggle"),
    learnToggle: $("learnToggle"),
    micBtn: $("micBtn"),
    liveOrbBtn: $("liveOrbBtn"),
    liveLaunchBtn: $("liveLaunchBtn"),
    headerLiveBtn: $("headerLiveBtn"),
    sendBtn: $("sendBtn"),
    dropOverlay: $("dropOverlay"),
    exportChatBtn: $("exportChatBtn"),
    exportChatMenu: $("exportChatMenu"),
    memoryModal: $("memoryModal"),
    memoryBtn: $("memoryBtn"),
    sidebarMemoryBtn: $("sidebarMemoryBtn"),
    sidebarRulesBtn: $("sidebarRulesBtn"),
    memoryCloseBtn: $("memoryCloseBtn"),
    newMemoryInput: $("newMemoryInput"),
    addMemoryBtn: $("addMemoryBtn"),
    memoryList: $("memoryList"),
    newRuleInput: $("newRuleInput"),
    addRuleBtn: $("addRuleBtn"),
    rulesList: $("rulesList"),
    cmdPalette: $("cmdPalette"),
    cmdPaletteBtn: $("cmdPaletteBtn"),
    cmdSearchInput: $("cmdSearchInput"),
    cmdResults: $("cmdResults"),
    liveModal: $("liveModal"),
    liveCloseBtn: $("liveCloseBtn"),
    liveVideoPreview: $("liveVideoPreview"),
    liveVideoPlaceholder: $("liveVideoPlaceholder"),
    liveCamBtn: $("liveCamBtn"),
    liveScreenBtn: $("liveScreenBtn"),
    liveAskViewBtn: $("liveAskViewBtn"),
    liveVisualizer: $("liveVisualizer"),
    liveStatusText: $("liveStatusText"),
    liveTranscriptLog: $("liveTranscriptLog"),
    livePttBtn: $("livePttBtn"),
    liveVadBtn: $("liveVadBtn"),
    liveInterruptBtn: $("liveInterruptBtn"),
    toastContainer: $("toastContainer")
  };

  function toast(msg) {
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = msg;
    el.toastContainer.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(KEYS.THEME, theme);
    el.themeIcon.textContent = theme === "dark" ? "☀" : "☾";
    el.themeLabel.textContent = theme === "dark" ? "Ivory Light" : "Obsidian Dark";
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function renderMarkdown(md) {
    const src = String(md || "").replace(/\r\n/g, "\n");
    const codeBlocks = [];
    const withPlaceholders = src.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(`<pre><code class="lang-${escapeHtml(lang)}">${escapeHtml(code.trimEnd())}</code></pre>`);
      return `@@CODEBLOCK_${idx}@@`;
    });

    const lines = withPlaceholders.split("\n");
    const out = [];
    let inUl = false;
    let inOl = false;

    const closeLists = () => {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (inOl) { out.push("</ol>"); inOl = false; }
    };

    const inlineFormat = (txt) => {
      let s = escapeHtml(txt);
      s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
      s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
      s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
      return s;
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed.startsWith("@@CODEBLOCK_")) {
        closeLists();
        const idx = Number(trimmed.replace(/[^0-9]/g, ""));
        out.push(codeBlocks[idx] || "");
        continue;
      }
      if (!trimmed) {
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        closeLists();
        const lvl = hMatch[1].length;
        out.push(`<h${lvl}>${inlineFormat(hMatch[2])}</h${lvl}>`);
        continue;
      }

      const olMatch = line.match(/^\s*(\d+)\.\s+(.+)$/);
      if (olMatch) {
        if (inUl) { out.push("</ul>"); inUl = false; }
        if (!inOl) { out.push("<ol>"); inOl = true; }
        out.push(`<li>${inlineFormat(olMatch[2])}</li>`);
        continue;
      }

      const ulMatch = line.match(/^(\s*)[-*•]\s+(.+)$/);
      if (ulMatch) {
        const isNestedUnderOl = inOl && ulMatch[1].length >= 2;
        if (isNestedUnderOl) {
          out.push(`<div style="margin-left:18px;">• ${inlineFormat(ulMatch[2])}</div>`);
        } else {
          if (inOl) { out.push("</ol>"); inOl = false; }
          if (!inUl) { out.push("<ul>"); inUl = true; }
          out.push(`<li>${inlineFormat(ulMatch[2])}</li>`);
        }
        continue;
      }

      closeLists();
      out.push(`<p>${inlineFormat(trimmed)}</p>`);
    }
    closeLists();
    return out.join("\n");
  }

  function getActiveThread() {
    let t = state.threads.find((x) => x.id === state.activeId);
    if (!t) {
      t = { id: "thr_" + Date.now(), title: "New Thread", messages: [], updatedAt: Date.now() };
      state.threads.unshift(t);
      state.activeId = t.id;
      saveThreads();
    }
    return t;
  }

  function saveThreads() {
    saveJson(KEYS.THREADS, state.threads.slice(0, 30));
    if (state.activeId) localStorage.setItem(KEYS.ACTIVE_ID, state.activeId);
  }

  function renderThreads() {
    el.threadList.innerHTML = "";
    for (const t of state.threads) {
      const item = document.createElement("div");
      item.className = "thread-item" + (t.id === state.activeId ? " active" : "");
      const title = document.createElement("span");
      title.className = "thread-title";
      title.textContent = t.title || "New Thread";
      const del = document.createElement("button");
      del.className = "thread-del";
      del.textContent = "✕";
      del.onclick = (e) => {
        e.stopPropagation();
        state.threads = state.threads.filter((x) => x.id !== t.id);
        if (state.activeId === t.id) state.activeId = state.threads[0]?.id || null;
        saveThreads();
        renderThreads();
        renderMessages();
      };
      item.onclick = () => {
        state.activeId = t.id;
        saveThreads();
        renderThreads();
        renderMessages();
      };
      item.append(title, del);
      el.threadList.appendChild(item);
    }
  }

  function renderArtifact(art) {
    const card = document.createElement("div");
    card.className = "artifact-card";

    if (art.type === "image") {
      card.innerHTML = `
        <div class="artifact-head">
          <span class="artifact-title">Generated Image (${escapeHtml(art.modelUsed || "FLUX")})</span>
          <div class="artifact-actions">
            <button class="btn-artifact" data-dl-img>⬇ Download Image</button>
          </div>
        </div>
        <img class="artifact-img" src="${art.dataUrl}" alt="${escapeHtml(art.prompt || "Generated Image")}" />
      `;
      card.querySelector("[data-dl-img]").onclick = async () => {
        const res = await fetch(art.dataUrl);
        window.OctopineStudio.downloadBlob(await res.blob(), `octopine_image_${Date.now()}.jpg`);
      };
    } else if (art.type === "music") {
      const score = art.score || {};
      card.innerHTML = `
        <div class="artifact-head">
          <span class="artifact-title">♫ ${escapeHtml(score.title || "Octopine Track")} — ${escapeHtml(score.bpm || 110)} BPM · ${escapeHtml(score.key || "")}</span>
          <div class="artifact-actions">
            <button class="btn-artifact" data-dl-wav>⬇ Download .wav</button>
            <button class="btn-artifact" data-dl-mid>⬇ Download .mid</button>
          </div>
        </div>
        <canvas width="640" height="58" style="width:100%;height:58px;border-radius:8px;background:var(--bg-canvas);"></canvas>
        <audio controls style="width:100%;"></audio>
      `;
      const audioEl = card.querySelector("audio");
      const waveCanvas = card.querySelector("canvas");
      if (art.wavUrl) {
        audioEl.src = art.wavUrl;
      }
      if (art.wavBlob && waveCanvas) {
        const wctx = waveCanvas.getContext("2d");
        wctx.fillStyle = "#22d3ee";
        for (let x = 0; x < 640; x += 5) {
          const h = 10 + Math.abs(Math.sin(x * 0.08) * 34);
          wctx.fillRect(x, (58 - h) / 2, 3, h);
        }
      }
      card.querySelector("[data-dl-wav]").onclick = () => {
        if (art.wavBlob) window.OctopineStudio.downloadBlob(art.wavBlob, `octopine_music_${Date.now()}.wav`);
      };
      card.querySelector("[data-dl-mid]").onclick = () => {
        if (art.midiBlob) window.OctopineStudio.downloadBlob(art.midiBlob, `octopine_music_${Date.now()}.mid`);
      };
    } else if (art.type === "video") {
      card.innerHTML = `
        <div class="artifact-head">
          <span class="artifact-title">▶ ${escapeHtml(art.title || "Octopine Video")}</span>
          <div class="artifact-actions">
            <button class="btn-artifact" data-dl-vid>⬇ Download .webm</button>
            <button class="btn-artifact" data-dl-frames>⬇ Download Storyboard Frames</button>
          </div>
        </div>
        <video class="artifact-video" controls autoplay loop muted playsinline src="${art.videoUrl}"></video>
      `;
      card.querySelector("[data-dl-vid]").onclick = () => {
        if (art.videoBlob) window.OctopineStudio.downloadBlob(art.videoBlob, `octopine_video_${Date.now()}.webm`);
      };
      card.querySelector("[data-dl-frames]").onclick = async () => {
        for (let i = 0; i < (art.frames || []).length; i++) {
          const res = await fetch(art.frames[i].dataUrl);
          window.OctopineStudio.downloadBlob(await res.blob(), `scene_${i + 1}.jpg`);
        }
      };
    } else if (art.type === "cad") {
      card.innerHTML = `
        <div class="artifact-head">
          <span class="artifact-title">⌘ ${escapeHtml(art.title || "AutoCAD Blueprint")} (${art.entityCount || 0} entities)</span>
          <div class="artifact-actions">
            <button class="btn-artifact" data-dl-dxf>⬇ Download AutoCAD .dxf</button>
            <button class="btn-artifact" data-dl-scr title="Runs in AutoCAD via SCRIPT command to build and save a genuine binary .dwg">⬇ Download .dwg Auto-Script (.scr)</button>
            <button class="btn-artifact" data-dl-svg>⬇ Download .svg</button>
          </div>
        </div>
        <div class="cad-svg-wrap">${art.svg || ""}</div>
        <div class="cad-note">Strict AutoCAD R12 (AC1009) DXF opens directly in AutoCAD, LibreCAD &amp; AutoCAD Web. Note: binary .dwg is proprietary to Autodesk, so run the <strong>.scr</strong> script inside AutoCAD to auto-draw &amp; save a native <code>.dwg</code>.</div>
      `;
      card.querySelector("[data-dl-dxf]").onclick = () => {
        window.OctopineStudio.downloadBlob(new Blob([art.dxf], { type: "application/dxf" }), `octopine_cad_${Date.now()}.dxf`);
      };
      card.querySelector("[data-dl-scr]").onclick = () => {
        window.OctopineStudio.downloadBlob(new Blob([art.scr], { type: "text/plain" }), `octopine_dwg_builder_${Date.now()}.scr`);
      };
      card.querySelector("[data-dl-svg]").onclick = () => {
        window.OctopineStudio.downloadBlob(new Blob([art.svg], { type: "image/svg+xml" }), `octopine_cad_${Date.now()}.svg`);
      };
    } else if (art.type === "file") {
      card.innerHTML = `
        <div class="artifact-head">
          <span class="artifact-title">✎ ${escapeHtml(art.filename || "Edited File")}</span>
          <div class="artifact-actions">
            <button class="btn-artifact" data-dl-file>⬇ Download ${escapeHtml(art.filename)}</button>
          </div>
        </div>
        <div class="cad-note">${escapeHtml(art.summary || "File ready for download.")}</div>
      `;
      card.querySelector("[data-dl-file]").onclick = () => {
        if (art.blob) window.OctopineStudio.downloadBlob(art.blob, art.filename);
      };
    }
    return card;
  }

  function renderMessages() {
    const thread = getActiveThread();
    el.messagesEl.innerHTML = "";
    if (!thread.messages || thread.messages.length === 0) {
      el.heroEmpty.classList.remove("hidden");
      return;
    }
    el.heroEmpty.classList.add("hidden");

    for (const m of thread.messages) {
      const row = document.createElement("div");
      row.className = `msg-row ${m.role}`;
      const bubble = document.createElement("div");
      bubble.className = "msg-bubble";

      if (m.steps && m.steps.length > 0) {
        const det = document.createElement("details");
        det.className = "agent-timeline";
        det.open = true;
        det.innerHTML = `<summary>✦ Autonomous Agent Timeline (${m.steps.length} step${m.steps.length > 1 ? "s" : ""})</summary>`;
        for (const st of m.steps) {
          const stepDiv = document.createElement("div");
          stepDiv.className = "agent-step";
          stepDiv.innerHTML = `
            <div class="agent-step-head">
              <span>Step ${st.iteration}</span>
              <span class="tool-badge">${escapeHtml(st.tool)}</span>
              <span>${st.status === "ok" ? "✓" : "⚠"}</span>
            </div>
            <div><em>${escapeHtml(st.thought)}</em></div>
            <div style="margin-top:4px;color:var(--text-secondary);">${escapeHtml(st.observation)}</div>
          `;
          det.appendChild(stepDiv);
        }
        bubble.appendChild(det);
      }

      const contentDiv = document.createElement("div");
      contentDiv.className = "md-body";
      contentDiv.innerHTML = m.role === "assistant" ? renderMarkdown(m.content) : `<p>${escapeHtml(m.content)}</p>`;
      bubble.appendChild(contentDiv);

      if (Array.isArray(m.artifacts)) {
        for (const art of m.artifacts) {
          bubble.appendChild(renderArtifact(art));
        }
      }

      if (m.role === "assistant" && m.content) {
        const actions = document.createElement("div");
        actions.className = "msg-actions";
        const copyBtn = document.createElement("button");
        copyBtn.className = "msg-action-btn";
        copyBtn.textContent = "Copy";
        copyBtn.onclick = () => {
          navigator.clipboard.writeText(m.content);
          toast("Copied to clipboard");
        };
        const speakBtn = document.createElement("button");
        speakBtn.className = "msg-action-btn";
        speakBtn.textContent = "🔊 Speak";
        speakBtn.onclick = () => speakText(m.content);
        actions.append(copyBtn, speakBtn);
        bubble.appendChild(actions);
      }

      row.appendChild(bubble);
      if (m.meta) {
        const meta = document.createElement("div");
        meta.className = "msg-meta";
        meta.textContent = m.meta;
        row.appendChild(meta);
      }
      el.messagesEl.appendChild(row);
    }
    el.chatCanvas.scrollTop = el.chatCanvas.scrollHeight;
  }

  function setMode(mode) {
    state.mode = mode;
    el.modeStrip.querySelectorAll(".mode-pill").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === mode);
    });
    el.agentToggleBtn.classList.toggle("active", mode === "agent");
    const placeholders = {
      chat: "Ask Octopine anything, or attach any file...",
      agent: "Give the Autonomous Agent a multi-step research, math, or creation goal...",
      image: "Describe the image to generate with FLUX-1-Schnell...",
      video: "Describe the 3-scene cinematic video to create...",
      music: "Describe the music track (genre, mood, BPM, key)...",
      cad: "Describe the 2D engineering CAD blueprint in millimeters...",
      fileedit: "Attach a PDF, XLSX, DOCX, Image, or Code file and describe the edit...",
      headedpdf: "Describe the formatted Headed PDF document to generate..."
    };
    el.promptInput.placeholder = placeholders[mode] || placeholders.chat;
  }

  function maybeAutoResetMode(usedMode) {
    const oneOffModes = ["image", "video", "music", "cad", "fileedit", "headedpdf"];
    if (!state.modeLocked && oneOffModes.includes(usedMode)) {
      setMode("chat");
    }
  }

  async function speakText(text) {
    try {
      const clean = String(text || "").replace(/[#*`>_]/g, " ").slice(0, 1500);
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean, speaker: state.voice })
      });
      if (!res.ok) throw new Error("TTS failed");
      const url = URL.createObjectURL(await res.blob());
      if (state.liveTtsAudio) state.liveTtsAudio.pause();
      const audio = new Audio(url);
      state.liveTtsAudio = audio;
      await audio.play();
    } catch (e) {
      toast("Voice playback error: " + e.message);
    }
  }

  function renderAttachments() {
    el.attachmentTray.innerHTML = "";
    if (state.attachments.length === 0) {
      el.attachmentTray.classList.add("hidden");
      return;
    }
    el.attachmentTray.classList.remove("hidden");
    state.attachments.forEach((att, idx) => {
      const chip = document.createElement("div");
      chip.className = "att-chip";
      if (att.imageDataUrl) {
        const img = document.createElement("img");
        img.src = att.imageDataUrl;
        chip.appendChild(img);
      }
      const lbl = document.createElement("span");
      lbl.textContent = att.name + (att.pageCount ? ` (${att.pageCount}p)` : "");
      const rm = document.createElement("button");
      rm.className = "att-remove";
      rm.textContent = "✕";
      rm.onclick = () => {
        state.attachments.splice(idx, 1);
        renderAttachments();
      };
      chip.append(lbl, rm);
      el.attachmentTray.appendChild(chip);
    });
  }

  async function handleFiles(fileList) {
    for (const file of Array.from(fileList || [])) {
      try {
        toast(`Reading ${file.name}...`);
        const parsed = await window.OctopineStudio.readAnyFile(file);
        state.attachments.push(parsed);
      } catch (err) {
        toast(`Failed to read ${file.name}: ${err.message}`);
      }
    }
    renderAttachments();
  }

  async function handleSend() {
    if (state.isBusy) return;
    const text = el.promptInput.value.trim();
    if (!text && state.attachments.length === 0) return;

    const currentMode = state.mode;
    const thread = getActiveThread();
    if (thread.messages.length === 0 && text) {
      thread.title = text.slice(0, 40);
    }

    const userMsg = { role: "user", content: text || `[Attached ${state.attachments.map((a) => a.name).join(", ")}]` };
    thread.messages.push(userMsg);
    const attachedSnapshot = [...state.attachments];
    state.attachments = [];
    renderAttachments();
    el.promptInput.value = "";
    el.promptInput.style.height = "auto";
    renderThreads();
    renderMessages();

    state.isBusy = true;
    el.sendBtn.disabled = true;

    const placeholderMsg = { role: "assistant", content: "Thinking...", artifacts: [] };
    thread.messages.push(placeholderMsg);
    renderMessages();

    try {
      if (currentMode === "image") {
        placeholderMsg.content = "Generating image with FLUX-1-Schnell...";
        renderMessages();
        const res = await fetch("/api/image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: text, steps: 4 })
        });
        const data = await res.json();
        if (!res.ok || !data.dataUrl) throw new Error(data.error || "Image generation failed");
        placeholderMsg.content = `Generated image for: **${text}**`;
        placeholderMsg.artifacts = [{ type: "image", dataUrl: data.dataUrl, prompt: text, modelUsed: data.modelUsed }];
      } else if (currentMode === "music") {
        placeholderMsg.content = "Composing multi-track score & synthesizing stereo WAV...";
        renderMessages();
        const res = await fetch("/api/music", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: text })
        });
        const data = await res.json();
        if (!res.ok || !data.score) throw new Error(data.error || "Music generation failed");
        const synth = await window.OctopineStudio.synthesizeMusic(data.score);
        const wavUrl = URL.createObjectURL(synth.wavBlob);
        placeholderMsg.content = `Composed **${data.score.title}** (${data.score.bpm} BPM, ${data.score.key}).`;
        placeholderMsg.artifacts = [{ type: "music", score: data.score, wavBlob: synth.wavBlob, midiBlob: synth.midiBlob, wavUrl }];
      } else if (currentMode === "video") {
        placeholderMsg.content = "Planning 3-scene cinematic storyboard...";
        renderMessages();
        const res = await fetch("/api/video-plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: text })
        });
        const data = await res.json();
        if (!res.ok || !data.plan) throw new Error(data.error || "Video planning failed");
        const rendered = await window.OctopineStudio.renderVideoFromPlan(data.plan, (idx, tot, label) => {
          placeholderMsg.content = `Video Studio: **${label}**`;
          renderMessages();
        });
        const videoUrl = URL.createObjectURL(rendered.videoBlob);
        placeholderMsg.content = `Rendered HD WebM video: **${data.plan.title}**`;
        placeholderMsg.artifacts = [{ type: "video", title: data.plan.title, videoUrl, videoBlob: rendered.videoBlob, frames: rendered.frames }];
      } else if (currentMode === "cad") {
        placeholderMsg.content = "Compiling strict AutoCAD R12 (AC1009) DXF + .scr script...";
        renderMessages();
        const res = await fetch("/api/cad", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: text })
        });
        const data = await res.json();
        if (!res.ok || !data.dxf) throw new Error(data.error || "CAD generation failed");
        placeholderMsg.content = data.summary || "AutoCAD R12 Blueprint ready.";
        placeholderMsg.artifacts = [{ type: "cad", ...data }];
      } else if (currentMode === "headedpdf") {
        const blob = window.OctopineStudio.buildHeadedPdfBlob(text.slice(0, 50), text);
        placeholderMsg.content = "Headed PDF generated.";
        placeholderMsg.artifacts = [{ type: "file", filename: `octopine_report_${Date.now()}.pdf`, blob, summary: "Formatted A4 Headed PDF ready." }];
      } else if (currentMode === "fileedit") {
        const pdfAtts = attachedSnapshot.filter((a) => a.type === "pdf" && a.arrayBuffer);
        const imgAtts = attachedSnapshot.filter((a) => a.type === "image" && a.imageDataUrl);
        if (pdfAtts.length > 0) {
          placeholderMsg.content = "Applying PDF edits with pdf-lib...";
          renderMessages();
          const res = await fetch("/api/file-edit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ instruction: text, fileName: pdfAtts[0].name, fileType: "pdf", content: pdfAtts[0].textContent })
          });
          const data = await res.json();
          const blob = await window.OctopineStudio.editPdfWithSpec(pdfAtts.map((p) => p.arrayBuffer), data.pdfSpec || {});
          placeholderMsg.content = data.summary || "PDF edited successfully.";
          placeholderMsg.artifacts = [{ type: "file", filename: `edited_${pdfAtts[0].name}`, blob, summary: data.summary }];
        } else if (imgAtts.length > 0 && /pdf/i.test(text)) {
          const blob = await window.OctopineStudio.imagesToPdf(imgAtts.map((i) => i.imageDataUrl));
          placeholderMsg.content = `Converted ${imgAtts.length} image(s) into a multi-page PDF.`;
          placeholderMsg.artifacts = [{ type: "file", filename: `images_${Date.now()}.pdf`, blob, summary: "Images converted to PDF." }];
        } else if (attachedSnapshot.length > 0) {
          const target = attachedSnapshot[0];
          const res = await fetch("/api/file-edit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ instruction: text, fileName: target.name, fileType: target.type, content: target.textContent })
          });
          const data = await res.json();
          const edited = data.editedContent || target.textContent;
          let blob = new Blob([edited], { type: "text/plain;charset=utf-8" });
          if (target.type === "docx") blob = await window.OctopineStudio.buildDocxBlob(target.name, edited);
          placeholderMsg.content = data.summary || "File edited.";
          placeholderMsg.artifacts = [{ type: "file", filename: `edited_${target.name}`, blob, summary: data.summary }];
        } else {
          throw new Error("Please attach a PDF, DOCX, XLSX, CSV, Image, or Code file to edit.");
        }
      } else if (currentMode === "agent") {
        placeholderMsg.content = "Running Autonomous ReAct Agent...";
        renderMessages();
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: text, thinkingLevel: state.thinkingLevel, memory: state.memory })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Agent failed");
        placeholderMsg.content = data.reply || "Done.";
        placeholderMsg.steps = data.steps || [];
        placeholderMsg.artifacts = data.artifacts || [];
        placeholderMsg.meta = `Agent · ${(data.steps || []).length} steps · ${data.latencyMs || 0}ms`;
        if (Array.isArray(data.learnedFacts) && data.learnedFacts.length) {
          state.memory.push(...data.learnedFacts);
          saveVault();
        }
      } else {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: thread.messages.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
            prompt: text,
            thinkingLevel: state.thinkingLevel,
            webSearch: state.webSearch,
            mathMode: state.mathMode,
            autoLearn: state.autoLearn,
            memory: state.memory,
            rules: state.rules,
            attachments: attachedSnapshot.map((a) => ({ name: a.name, type: a.type, textContent: a.textContent, imageDataUrl: a.imageDataUrl }))
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Chat request failed");
        placeholderMsg.content = data.reply || "";
        placeholderMsg.meta = `${data.modelUsed || "Workers AI"} · ${data.latencyMs || 0}ms${data.webSearched ? " · Web" : ""}`;
        if (Array.isArray(data.learnedFacts) && data.learnedFacts.length) {
          state.memory.push(...data.learnedFacts);
          saveVault();
        }
      }
    } catch (err) {
      placeholderMsg.content = `**Error:** ${err.message || "Request failed."}`;
    } finally {
      state.isBusy = false;
      el.sendBtn.disabled = false;
      saveThreads();
      renderMessages();
      maybeAutoResetMode(currentMode);
    }
  }

  // Whisper Mic Dictation
  let micRecorder = null;
  let micChunks = [];
  el.micBtn.onclick = async () => {
    if (micRecorder && micRecorder.state === "recording") {
      micRecorder.stop();
      el.micBtn.classList.remove("recording");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micChunks = [];
      micRecorder = new MediaRecorder(stream);
      micRecorder.ondataavailable = (e) => { if (e.data.size > 0) micChunks.push(e.data); };
      micRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(micChunks, { type: micRecorder.mimeType || "audio/webm" });
        toast("Transcribing with Whisper v3 Turbo...");
        const b64 = await window.OctopineStudio.audioBlobToWavBase64(blob);
        const res = await fetch("/api/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ audioBase64: b64 })
        });
        const data = await res.json();
        if (data.text) {
          el.promptInput.value = (el.promptInput.value ? el.promptInput.value + " " : "") + data.text;
          el.promptInput.focus();
        } else {
          toast("No speech detected.");
        }
      };
      micRecorder.start();
      el.micBtn.classList.add("recording");
      toast("Recording... Click mic again to transcribe");
    } catch (e) {
      toast("Mic permission denied: " + e.message);
    }
  };

  // Octopine Live (Voice + Camera + Screen Share)
  function captureLiveFrameDataUrl() {
    const v = el.liveVideoPreview;
    if (!state.liveStream || !v || v.readyState < 2) return null;
    const w = Math.min(960, v.videoWidth || 640);
    const h = Math.round(w * ((v.videoHeight || 360) / (v.videoWidth || 640)));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d").drawImage(v, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.8);
  }

  function appendLiveLog(who, text) {
    const div = document.createElement("div");
    div.innerHTML = `<strong>${escapeHtml(who)}:</strong> ${escapeHtml(text)}`;
    el.liveTranscriptLog.appendChild(div);
    el.liveTranscriptLog.scrollTop = el.liveTranscriptLog.scrollHeight;
  }

  async function sendLiveTurn(spokenText) {
    const frame = captureLiveFrameDataUrl();
    appendLiveLog("You", spokenText + (frame ? " [with live frame]" : ""));
    el.liveStatusText.textContent = "Octopine is thinking...";
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: spokenText,
        messages: [{ role: "user", content: spokenText }],
        voiceMode: true,
        thinkingLevel: "balanced",
        imageDataUrl: frame
      })
    });
    const data = await res.json();
    const reply = data.reply || "I heard you.";
    appendLiveLog("Octopine", reply);
    el.liveStatusText.textContent = "Speaking...";
    await speakText(reply);
    el.liveStatusText.textContent = state.liveVadOn ? "Auto-VAD listening..." : "Ready";
  }

  async function startLiveVideo(kind) {
    if (state.liveStream) {
      state.liveStream.getTracks().forEach((t) => t.stop());
      state.liveStream = null;
    }
    try {
      const stream = kind === "camera"
        ? await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      state.liveStream = stream;
      el.liveVideoPreview.srcObject = stream;
      el.liveVideoPreview.classList.remove("hidden");
      el.liveVideoPlaceholder.classList.add("hidden");
      el.liveAskViewBtn.classList.remove("hidden");
    } catch (e) {
      toast("Video error: " + e.message);
    }
  }

  let liveRec = null;
  let liveChunks = [];
  async function toggleLiveTalk() {
    if (liveRec && liveRec.state === "recording") {
      liveRec.stop();
      el.livePttBtn.classList.remove("active");
      el.livePttBtn.textContent = "🎙 Hold to Talk (or Click)";
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.liveAudioStream = stream;
      liveChunks = [];
      liveRec = new MediaRecorder(stream);
      liveRec.ondataavailable = (e) => { if (e.data.size > 0) liveChunks.push(e.data); };
      liveRec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(liveChunks, { type: liveRec.mimeType || "audio/webm" });
        el.liveStatusText.textContent = "Transcribing...";
        const b64 = await window.OctopineStudio.audioBlobToWavBase64(blob);
        const tr = await fetch("/api/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ audioBase64: b64 })
        }).then((r) => r.json());
        if (tr.text) await sendLiveTurn(tr.text);
        else el.liveStatusText.textContent = "Ready";
      };
      liveRec.start();
      el.livePttBtn.classList.add("active");
      el.livePttBtn.textContent = "⏹ Stop & Send";
      el.liveStatusText.textContent = "Listening...";
    } catch (e) {
      toast("Mic error: " + e.message);
    }
  }

  function openLiveModal() { el.liveModal.classList.remove("hidden"); }
  function closeLiveModal() {
    el.liveModal.classList.add("hidden");
    if (state.liveStream) { state.liveStream.getTracks().forEach((t) => t.stop()); state.liveStream = null; }
    if (state.liveTtsAudio) state.liveTtsAudio.pause();
  }

  // Memory & Rules
  function saveVault() {
    saveJson(KEYS.MEMORY, state.memory);
    saveJson(KEYS.RULES, state.rules);
    el.memoryCount.textContent = String(state.memory.length);
    el.rulesCount.textContent = String(state.rules.length);
    renderVaultLists();
  }

  function renderVaultLists() {
    el.memoryList.innerHTML = "";
    state.memory.forEach((m, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<span>${escapeHtml(m)}</span><button class="att-remove">✕</button>`;
      li.querySelector("button").onclick = () => { state.memory.splice(i, 1); saveVault(); };
      el.memoryList.appendChild(li);
    });
    el.rulesList.innerHTML = "";
    state.rules.forEach((r, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<span>${escapeHtml(r)}</span><button class="att-remove">✕</button>`;
      li.querySelector("button").onclick = () => { state.rules.splice(i, 1); saveVault(); };
      el.rulesList.appendChild(li);
    });
  }

  // Command Palette
  const commands = [
    { label: "New Chat", action: () => { state.activeId = null; getActiveThread(); renderThreads(); renderMessages(); } },
    { label: "Open Octopine Live (Voice + Video)", action: openLiveModal },
    { label: "Switch Mode: Autonomous Agent", action: () => setMode("agent") },
    { label: "Switch Mode: Generate Image (FLUX)", action: () => setMode("image") },
    { label: "Switch Mode: AutoCAD Blueprint", action: () => setMode("cad") },
    { label: "Switch Mode: File / PDF Editor", action: () => setMode("fileedit") },
    { label: "Switch Mode: Compose Music", action: () => setMode("music") },
    { label: "Switch Mode: Create Video", action: () => setMode("video") },
    { label: "Toggle Dark / Light Theme", action: () => applyTheme(state.theme === "dark" ? "light" : "dark") }
  ];

  function openCmdPalette() {
    el.cmdPalette.classList.remove("hidden");
    el.cmdSearchInput.value = "";
    renderCmdResults("");
    el.cmdSearchInput.focus();
  }

  function renderCmdResults(q) {
    el.cmdResults.innerHTML = "";
    commands
      .filter((c) => c.label.toLowerCase().includes(q.toLowerCase()))
      .forEach((c) => {
        const btn = document.createElement("button");
        btn.className = "cmd-item";
        btn.textContent = c.label;
        btn.onclick = () => {
          el.cmdPalette.classList.add("hidden");
          c.action();
        };
        el.cmdResults.appendChild(btn);
      });
  }

  // Event Bindings
  el.sidebarToggleBtn.onclick = () => el.sidebar.classList.toggle("collapsed");
  el.newChatBtn.onclick = () => { state.activeId = null; getActiveThread(); renderThreads(); renderMessages(); };
  el.themeToggleBtn.onclick = () => applyTheme(state.theme === "dark" ? "light" : "dark");
  el.voiceSelect.onchange = (e) => { state.voice = e.target.value; el.liveVoiceSelect.value = state.voice; localStorage.setItem(KEYS.VOICE, state.voice); };
  el.liveVoiceSelect.onchange = (e) => { state.voice = e.target.value; el.voiceSelect.value = state.voice; localStorage.setItem(KEYS.VOICE, state.voice); };

  el.thinkingControl.querySelectorAll(".seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.level === state.thinkingLevel);
    b.onclick = () => {
      state.thinkingLevel = b.dataset.level;
      localStorage.setItem(KEYS.THINKING, state.thinkingLevel);
      el.thinkingControl.querySelectorAll(".seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    };
  });

  el.agentToggleBtn.onclick = () => setMode(state.mode === "agent" ? "chat" : "agent");
  el.modeStrip.querySelectorAll(".mode-pill").forEach((b) => {
    b.onclick = () => setMode(b.dataset.mode);
  });
  el.modeLockBtn.onclick = () => {
    state.modeLocked = !state.modeLocked;
    el.modeLockBtn.classList.toggle("locked", state.modeLocked);
    el.modeLockBtn.textContent = state.modeLocked ? "🔒 Locked" : "🔓 Auto-Reset";
  };

  document.querySelectorAll(".quick-card").forEach((card) => {
    card.onclick = () => {
      const m = card.dataset.quickMode;
      const p = card.dataset.quickPrompt;
      if (m) setMode(m);
      if (p) { el.promptInput.value = p; }
      el.promptInput.focus();
    };
  });

  el.webToggle.onclick = () => { state.webSearch = !state.webSearch; el.webToggle.classList.toggle("active", state.webSearch); };
  el.mathToggle.onclick = () => { state.mathMode = !state.mathMode; el.mathToggle.classList.toggle("active", state.mathMode); };
  el.learnToggle.onclick = () => { state.autoLearn = !state.autoLearn; el.learnToggle.classList.toggle("active", state.autoLearn); };

  el.attachBtn.onclick = () => el.fileInput.click();
  el.fileInput.onchange = (e) => { handleFiles(e.target.files); el.fileInput.value = ""; };

  el.promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });
  el.promptInput.addEventListener("input", () => {
    el.promptInput.style.height = "auto";
    el.promptInput.style.height = Math.min(180, el.promptInput.scrollHeight) + "px";
  });
  el.sendBtn.onclick = handleSend;

  window.addEventListener("dragover", (e) => { e.preventDefault(); el.dropOverlay.classList.remove("hidden"); });
  el.dropOverlay.addEventListener("dragleave", (e) => { if (e.target === el.dropOverlay) el.dropOverlay.classList.add("hidden"); });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    el.dropOverlay.classList.add("hidden");
    if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
  });

  el.exportChatBtn.onclick = () => el.exportChatMenu.classList.toggle("hidden");
  document.addEventListener("click", (e) => {
    if (!el.exportChatBtn.contains(e.target) && !el.exportChatMenu.contains(e.target)) {
      el.exportChatMenu.classList.add("hidden");
    }
  });
  el.exportChatMenu.querySelectorAll("button").forEach((b) => {
    b.onclick = async () => {
      el.exportChatMenu.classList.add("hidden");
      const t = getActiveThread();
      const txt = t.messages.map((m) => `${m.role.toUpperCase()}:\n${m.content}`).join("\n\n");
      await window.OctopineStudio.exportContent(b.dataset.export, t.title || "Octopine_Chat", txt, { thread: t, speaker: state.voice });
    };
  });

  [el.memoryBtn, el.sidebarMemoryBtn, el.sidebarRulesBtn].forEach((b) => {
    b.onclick = () => el.memoryModal.classList.remove("hidden");
  });
  el.memoryCloseBtn.onclick = () => el.memoryModal.classList.add("hidden");
  el.addMemoryBtn.onclick = () => {
    const v = el.newMemoryInput.value.trim();
    if (v) { state.memory.push(v); el.newMemoryInput.value = ""; saveVault(); }
  };
  el.addRuleBtn.onclick = () => {
    const v = el.newRuleInput.value.trim();
    if (v) { state.rules.push(v); el.newRuleInput.value = ""; saveVault(); }
  };

  [el.liveOrbBtn, el.liveLaunchBtn, el.headerLiveBtn].forEach((b) => { b.onclick = openLiveModal; });
  el.liveCloseBtn.onclick = closeLiveModal;
  el.liveCamBtn.onclick = () => startLiveVideo("camera");
  el.liveScreenBtn.onclick = () => startLiveVideo("screen");
  el.liveAskViewBtn.onclick = () => sendLiveTurn("Describe and analyze what you currently see in my view.");
  el.livePttBtn.onclick = toggleLiveTalk;
  el.liveVadBtn.onclick = () => {
    state.liveVadOn = !state.liveVadOn;
    el.liveVadBtn.classList.toggle("active", state.liveVadOn);
    el.liveVadBtn.textContent = state.liveVadOn ? "⚡ Auto-VAD: On" : "⚡ Auto-VAD: Off";
  };
  el.liveInterruptBtn.onclick = () => {
    if (state.liveTtsAudio) state.liveTtsAudio.pause();
    el.liveStatusText.textContent = "Interrupted — Ready";
  };

  el.cmdPaletteBtn.onclick = openCmdPalette;
  el.cmdSearchInput.oninput = (e) => renderCmdResults(e.target.value);
  el.cmdPalette.onclick = (e) => { if (e.target === el.cmdPalette) el.cmdPalette.classList.add("hidden"); };
  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openCmdPalette();
    }
  });

  // Init
  applyTheme(state.theme);
  el.voiceSelect.value = state.voice;
  el.liveVoiceSelect.value = state.voice;
  saveVault();
  renderThreads();
  renderMessages();
});
