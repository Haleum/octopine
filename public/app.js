document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const KEYS = {
    THREADS: "octopine_v2_threads",
    ACTIVE_ID: "octopine_v2_active_id",
    MEMORY: "octopine_v2_memory",
    RULES: "octopine_v2_rules",
    THEME: "octopine_v2_theme",
    THINKING: "octopine_v2_thinking",
    VOICE: "octopine_v2_voice",
    AUTOSPEAK: "octopine_v2_autospeak"
  };

  function loadJson(k, fb) {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : fb;
    } catch (_) {
      return fb;
    }
  }

  function saveJson(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (_) {}
  }

  const state = {
    threads: loadJson(KEYS.THREADS, []),
    activeThreadId: localStorage.getItem(KEYS.ACTIVE_ID) || null,
    memory: loadJson(KEYS.MEMORY, []),
    pinnedRules: loadJson(KEYS.RULES, []),
    theme: localStorage.getItem(KEYS.THEME) || "dark",
    thinkingLevel: localStorage.getItem(KEYS.THINKING) || "balanced",
    voice: localStorage.getItem(KEYS.VOICE) || "asteria",
    autoSpeak: localStorage.getItem(KEYS.AUTOSPEAK) === "true",
    studioMode: "chat",
    options: { liveWeb: true, mathGuard: true, autoLearn: true },
    attachments: [],
    isGenerating: false,
    abortController: null
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    sidebar: $("sidebar"),
    sidebarCollapseBtn: $("sidebarCollapseBtn"),
    sidebarOpenBtn: $("sidebarOpenBtn"),
    newChatBtn: $("newChatBtn"),
    sidebarLiveBtn: $("sidebarLiveBtn"),
    headerLiveBtn: $("headerLiveBtn"),
    composerLiveBtn: $("composerLiveBtn"),
    threadList: $("threadList"),
    memoryCountBadge: $("memoryCountBadge"),
    rulesCountBadge: $("rulesCountBadge"),
    openMemoryBtn: $("openMemoryBtn"),
    openRulesBtn: $("openRulesBtn"),
    headerDrawerBtn: $("headerDrawerBtn"),
    voiceSelect: $("voiceSelect"),
    autoSpeakToggle: $("autoSpeakToggle"),
    themeToggleBtn: $("themeToggleBtn"),
    themeLabel: $("themeLabel"),
    themeIcon: $("themeIcon"),
    statusText: $("statusText"),
    exportChatBtn: $("exportChatBtn"),
    exportChatMenu: $("exportChatMenu"),
    heroSection: $("heroSection"),
    messageFeed: $("messageFeed"),
    chatScroll: $("chatScroll"),
    attachmentTray: $("attachmentTray"),
    promptInput: $("promptInput"),
    fileInput: $("fileInput"),
    attachBtn: $("attachBtn"),
    toggleWebBtn: $("toggleWebBtn"),
    toggleMathBtn: $("toggleMathBtn"),
    toggleLearnBtn: $("toggleLearnBtn"),
    micInputBtn: $("micInputBtn"),
    sendBtn: $("sendBtn"),
    rightDrawer: $("rightDrawer"),
    closeDrawerBtn: $("closeDrawerBtn"),
    tabMemoryBtn: $("tabMemoryBtn"),
    tabRulesBtn: $("tabRulesBtn"),
    drawerMemoryPane: $("drawerMemoryPane"),
    drawerRulesPane: $("drawerRulesPane"),
    newMemoryInput: $("newMemoryInput"),
    addMemoryBtn: $("addMemoryBtn"),
    clearMemoryBtn: $("clearMemoryBtn"),
    memoryList: $("memoryList"),
    newRuleInput: $("newRuleInput"),
    addRuleBtn: $("addRuleBtn"),
    clearRulesBtn: $("clearRulesBtn"),
    rulesList: $("rulesList"),
    liveModal: $("liveModal"),
    liveVoiceSelect: $("liveVoiceSelect"),
    liveOrb: $("liveOrb"),
    liveStateLabel: $("liveStateLabel"),
    liveTranscript: $("liveTranscript"),
    liveMicBtn: $("liveMicBtn"),
    liveInterruptBtn: $("liveInterruptBtn"),
    liveHandsFreeToggle: $("liveHandsFreeToggle"),
    liveEndBtn: $("liveEndBtn"),
    dropOverlay: $("dropOverlay")
  };

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatInline(text) {
    let s = escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return s;
  }

  // FIXED MARKDOWN RENDERER: Groups consecutive ordered & unordered list items into a single <ol> or <ul>
  function renderMarkdown(rawMd) {
    const text = String(rawMd || "").replace(/\r\n/g, "\n");
    const codeBlocks = [];
    const withPlaceholders = text.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push({ lang: lang || "text", code: code.replace(/\n$/, "") });
      return `\n@@CODEBLOCK_${idx}@@\n`;
    });

    const lines = withPlaceholders.split("\n");
    const htmlParts = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      const cbMatch = trimmed.match(/^@@CODEBLOCK_(\d+)@@$/);
      if (cbMatch) {
        const blk = codeBlocks[Number(cbMatch[1])];
        const safeCode = escapeHtml(blk.code);
        htmlParts.push(
          `<div class="code-block-wrap"><div class="code-block-hdr"><span>${escapeHtml(blk.lang)}</span><button class="code-copy-btn" data-copy-code="1">Copy</button></div><pre><code>${safeCode}</code></pre></div>`
        );
        i++;
        continue;
      }

      // Headings
      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const lvl = hMatch[1].length;
        htmlParts.push(`<h${lvl}>${formatInline(hMatch[2])}</h${lvl}>`);
        i++;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith("> ")) {
        const bqLines = [];
        while (i < lines.length && lines[i].trim().startsWith("> ")) {
          bqLines.push(formatInline(lines[i].trim().slice(2)));
          i++;
        }
        htmlParts.push(`<blockquote>${bqLines.join("<br/>")}</blockquote>`);
        continue;
      }

      // Ordered List — Group ALL consecutive "1. ", "2. ", etc. into ONE <ol>
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length) {
          const t = lines[i].trim();
          const m = t.match(/^\d+\.\s+(.+)$/);
          if (!m) break;
          items.push(`<li>${formatInline(m[1])}</li>`);
          i++;
        }
        htmlParts.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      // Unordered List — Group ALL consecutive "- " or "* " into ONE <ul>
      if (/^[-*+]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length) {
          const t = lines[i].trim();
          const m = t.match(/^[-*+]\s+(.+)$/);
          if (!m) break;
          items.push(`<li>${formatInline(m[1])}</li>`);
          i++;
        }
        htmlParts.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      // Markdown Table
      if (trimmed.startsWith("|") && trimmed.endsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
        const headerCells = trimmed.slice(1, -1).split("|").map((c) => `<th>${formatInline(c.trim())}</th>`).join("");
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().startsWith("|") && lines[i].trim().endsWith("|")) {
          const cells = lines[i].trim().slice(1, -1).split("|").map((c) => `<td>${formatInline(c.trim())}</td>`).join("");
          bodyRows.push(`<tr>${cells}</tr>`);
          i++;
        }
        htmlParts.push(`<div class="md-table-wrap"><table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows.join("")}</tbody></table></div>`);
        continue;
      }

      // Paragraph
      const pLines = [];
      while (i < lines.length) {
        const t = lines[i].trim();
        if (!t || /^@@CODEBLOCK_\d+@@$/.test(t) || /^#{1,4}\s+/.test(t) || t.startsWith("> ") || /^\d+\.\s+/.test(t) || /^[-*+]\s+/.test(t) || (t.startsWith("|") && t.endsWith("|"))) {
          break;
        }
        pLines.push(formatInline(t));
        i++;
      }
      if (pLines.length) {
        htmlParts.push(`<p>${pLines.join("<br/>")}</p>`);
      }
    }

    return htmlParts.join("\n");
  }

  function getActiveThread() {
    let t = state.threads.find((x) => x.id === state.activeThreadId);
    if (!t && state.threads.length > 0) {
      t = state.threads[0];
      state.activeThreadId = t.id;
    }
    return t || null;
  }

  function createNewThread() {
    const id = "thr_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    const t = { id, title: "New Chat", messages: [], createdAt: Date.now() };
    state.threads.unshift(t);
    state.activeThreadId = id;
    saveThreads();
    renderThreads();
    renderMessages();
    el.promptInput.focus();
    return t;
  }

  function saveThreads() {
    // Strip huge transient blob URLs/dataUrls if needed, keep clean text
    saveJson(KEYS.THREADS, state.threads.slice(0, 30));
    if (state.activeThreadId) localStorage.setItem(KEYS.ACTIVE_ID, state.activeThreadId);
  }

  function renderThreads() {
    el.threadList.innerHTML = "";
    state.threads.forEach((t) => {
      const div = document.createElement("div");
      div.className = "thread-item" + (t.id === state.activeThreadId ? " active" : "");
      div.innerHTML = `<span class="thread-title">${escapeHtml(t.title || "New Chat")}</span><button class="thread-del" title="Delete thread">✕</button>`;
      div.querySelector(".thread-title").addEventListener("click", () => {
        state.activeThreadId = t.id;
        saveThreads();
        renderThreads();
        renderMessages();
      });
      div.querySelector(".thread-del").addEventListener("click", (e) => {
        e.stopPropagation();
        state.threads = state.threads.filter((x) => x.id !== t.id);
        if (state.activeThreadId === t.id) {
          state.activeThreadId = state.threads[0] ? state.threads[0].id : null;
        }
        saveThreads();
        renderThreads();
        renderMessages();
      });
      el.threadList.appendChild(div);
    });
  }

  function renderVault() {
    el.memoryCountBadge.textContent = String(state.memory.length);
    el.rulesCountBadge.textContent = String(state.pinnedRules.length);

    el.memoryList.innerHTML = "";
    state.memory.forEach((m, idx) => {
      const item = typeof m === "string" ? { text: m, source: "manual" } : m;
      const row = document.createElement("div");
      row.className = "vault-item";
      row.innerHTML = `<div><span class="vault-tag ${item.source === "auto" ? "auto" : "manual"}">${item.source === "auto" ? "Auto-Learned" : "Manual"}</span><div>${escapeHtml(item.text)}</div></div><button class="thread-del" data-del-mem="${idx}">✕</button>`;
      row.querySelector("button").addEventListener("click", () => {
        state.memory.splice(idx, 1);
        saveJson(KEYS.MEMORY, state.memory);
        renderVault();
      });
      el.memoryList.appendChild(row);
    });

    el.rulesList.innerHTML = "";
    state.pinnedRules.forEach((r, idx) => {
      const row = document.createElement("div");
      row.className = "vault-item";
      row.innerHTML = `<div>${escapeHtml(r)}</div><button class="thread-del" data-del-rule="${idx}">✕</button>`;
      row.querySelector("button").addEventListener("click", () => {
        state.pinnedRules.splice(idx, 1);
        saveJson(KEYS.RULES, state.pinnedRules);
        renderVault();
      });
      el.rulesList.appendChild(row);
    });
  }

  function renderArtifact(msg) {
    const a = msg.artifact;
    if (!a) return "";
    if (a.type === "image") {
      return `<div class="artifact-card">
        <div class="artifact-header"><span>🎨 Generated Image (${escapeHtml(a.modelUsed || "FLUX")})</span></div>
        <div class="artifact-body">
          <img class="artifact-img" src="${a.imageUrl}" alt="Generated image" />
          <div class="artifact-actions">
            <a class="btn-sm" href="${a.imageUrl}" download="octopine-image.png">⬇ Download PNG</a>
            <a class="btn-sm" href="${a.imageUrl}" target="_blank" rel="noopener">⤢ Fullscreen</a>
          </div>
        </div>
      </div>`;
    }
    if (a.type === "video") {
      return `<div class="artifact-card">
        <div class="artifact-header"><span>🎬 Video Studio — ${escapeHtml(a.title || "Cinema")}</span></div>
        <div class="artifact-body">
          <video class="artifact-video" controls src="${a.videoUrl}"></video>
          <div class="artifact-actions">
            <a class="btn-sm" href="${a.videoUrl}" download="octopine-video.webm">⬇ Download .webm</a>
          </div>
        </div>
      </div>`;
    }
    if (a.type === "music") {
      return `<div class="artifact-card">
        <div class="artifact-header"><span>🎵 ${escapeHtml(a.title || "Composed Track")} • ${escapeHtml(a.bpm || 112)} BPM (${escapeHtml(a.key || "D")} ${escapeHtml(a.scale || "minor")})</span></div>
        <div class="artifact-body">
          <audio controls src="${a.wavUrl}" style="width:100%;"></audio>
          <div class="artifact-actions">
            <a class="btn-sm" href="${a.wavUrl}" download="octopine-music.wav">⬇ Download .wav</a>
            <a class="btn-sm" href="${a.midiUrl}" download="octopine-music.mid">⬇ Download .mid</a>
          </div>
        </div>
      </div>`;
    }
    if (a.type === "cad") {
      const svgMarkup = window.OctopineStudio ? window.OctopineStudio.renderCadSvg(a.geometry) : "";
      return `<div class="artifact-card">
        <div class="artifact-header"><span>📐 AutoCAD Blueprint — ${escapeHtml(a.title || "CAD")} (${escapeHtml(a.units || "mm")})</span></div>
        <div class="artifact-body">
          ${svgMarkup}
          <div class="artifact-actions">
            <button class="btn-sm" data-download-dxf="1">⬇ Download .dxf</button>
            <button class="btn-sm" data-download-svg="1">⬇ Download .svg</button>
          </div>
        </div>
      </div>`;
    }
    if (a.type === "pdf") {
      return `<div class="artifact-card">
        <div class="artifact-header"><span>📄 Headed PDF Ready</span></div>
        <div class="artifact-body">
          <div class="artifact-actions">
            <button class="btn-sm" data-download-pdf="1">⬇ Download Headed .pdf</button>
          </div>
        </div>
      </div>`;
    }
    return "";
  }

  function renderMessages() {
    const thread = getActiveThread();
    const msgs = thread ? thread.messages : [];
    el.heroSection.classList.toggle("hidden", msgs.length > 0);
    el.messageFeed.innerHTML = "";

    msgs.forEach((msg, idx) => {
      const row = document.createElement("div");
      row.className = `msg-row ${msg.role}`;

      if (msg.role === "user") {
        row.innerHTML = `<div class="msg-bubble-user">${escapeHtml(msg.content)}</div>`;
      } else {
        const metaLeft = `${escapeHtml(msg.modelUsed || "Workers AI")} • ${escapeHtml(msg.thinkingLevel || state.thinkingLevel)}`;
        const metaRight = msg.latencyMs ? `${(msg.latencyMs / 1000).toFixed(2)}s` : "";
        const reasoningHtml = msg.reasoning
          ? `<details class="accordion-box"><summary>🧠 Thinking / Reasoning Process</summary><div class="accordion-content">${escapeHtml(msg.reasoning)}</div></details>`
          : "";
        const traceHtml = Array.isArray(msg.trace) && msg.trace.length
          ? `<details class="accordion-box"><summary>🛡️ Verification Trace • ${msg.trace.length} checks passed</summary><div class="accordion-content">${escapeHtml(msg.trace.join("\n"))}</div></details>`
          : "";
        const sourcesHtml = Array.isArray(msg.sources) && msg.sources.length
          ? `<div class="sources-row">${msg.sources.map((s) => `<a class="source-chip" href="${escapeHtml(s.url)}" target="_blank" rel="noopener">🔗 ${escapeHtml(s.title)}</a>`).join("")}</div>`
          : "";
        const learnedHtml = Array.isArray(msg.learnedFacts) && msg.learnedFacts.length
          ? `<div class="learned-toast">${msg.learnedFacts.map((f) => `<span class="learned-badge">✨ Learned: ${escapeHtml(f)} <button class="learned-undo" data-undo-fact="${escapeHtml(f)}">Undo</button></span>`).join("")}</div>`
          : "";

        row.innerHTML = `<div class="msg-card-assistant">
          <div class="msg-meta-top"><span>${metaLeft}</span><span>${metaRight}</span></div>
          ${reasoningHtml}
          ${traceHtml}
          <div class="md-body">${renderMarkdown(msg.content)}</div>
          ${renderArtifact(msg)}
          ${sourcesHtml}
          ${learnedHtml}
          <div class="msg-actions">
            <button class="action-chip" data-act="listen">🔊 Listen</button>
            <button class="action-chip" data-act="copy">📋 Copy</button>
            <button class="action-chip" data-act="regen">↻ Regenerate</button>
            <div class="dropdown-wrap">
              <button class="action-chip" data-act="export-toggle">Export As ▾</button>
              <div class="dropdown-menu hidden" data-export-menu="1">
                <button data-fmt="pdf">Headed PDF (.pdf)</button>
                <button data-fmt="docx">Word (.docx)</button>
                <button data-fmt="xlsx">Excel (.xlsx)</button>
                <button data-fmt="csv">CSV (.csv)</button>
                <button data-fmt="dxf">AutoCAD (.dxf)</button>
                <button data-fmt="md">Markdown (.md)</button>
                <button data-fmt="html">HTML (.html)</button>
                <button data-fmt="json">JSON (.json)</button>
                <button data-fmt="txt">Plain Text (.txt)</button>
                <button data-fmt="mp3">Voice Audio (.mp3)</button>
              </div>
            </div>
          </div>
        </div>`;

        // Bind code copy buttons
        row.querySelectorAll("[data-copy-code]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const codeEl = btn.closest(".code-block-wrap").querySelector("code");
            navigator.clipboard.writeText(codeEl.textContent || "");
            btn.textContent = "Copied!";
            setTimeout(() => (btn.textContent = "Copy"), 1400);
          });
        });

        // Bind learned fact undo
        row.querySelectorAll("[data-undo-fact]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const fact = btn.getAttribute("data-undo-fact");
            state.memory = state.memory.filter((m) => (typeof m === "string" ? m : m.text) !== fact);
            saveJson(KEYS.MEMORY, state.memory);
            renderVault();
            btn.closest(".learned-badge").remove();
          });
        });

        // Bind artifact buttons
        const dxfBtn = row.querySelector("[data-download-dxf]");
        if (dxfBtn && msg.artifact) {
          dxfBtn.addEventListener("click", () => window.OctopineStudio.exportContent("dxf", { dxfContent: msg.artifact.dxfContent }));
        }
        const svgBtn = row.querySelector("[data-download-svg]");
        if (svgBtn && msg.artifact) {
          svgBtn.addEventListener("click", () => {
            const svg = window.OctopineStudio.renderCadSvg(msg.artifact.geometry);
            window.OctopineStudio.downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `octopine-cad-${Date.now()}.svg`);
          });
        }
        const pdfBtn = row.querySelector("[data-download-pdf]");
        if (pdfBtn) {
          pdfBtn.addEventListener("click", () => window.OctopineStudio.exportContent("pdf", { title: "Octopine Document", text: msg.content, model: msg.modelUsed, thinkingLevel: msg.thinkingLevel }));
        }

        // Bind message action buttons
        row.querySelector('[data-act="listen"]').addEventListener("click", () => {
          window.OctopineStudio.speakText(msg.content, state.voice);
        });
        row.querySelector('[data-act="copy"]').addEventListener("click", (e) => {
          navigator.clipboard.writeText(msg.content || "");
          e.target.textContent = "✓ Copied";
          setTimeout(() => (e.target.textContent = "📋 Copy"), 1400);
        });
        row.querySelector('[data-act="regen"]').addEventListener("click", () => {
          const prevUser = [...msgs.slice(0, idx)].reverse().find((m) => m.role === "user");
          if (prevUser) sendPrompt(prevUser.content);
        });

        const expToggle = row.querySelector('[data-act="export-toggle"]');
        const expMenu = row.querySelector('[data-export-menu]');
        expToggle.addEventListener("click", (e) => {
          e.stopPropagation();
          expMenu.classList.toggle("hidden");
        });
        expMenu.querySelectorAll("[data-fmt]").forEach((b) => {
          b.addEventListener("click", () => {
            expMenu.classList.add("hidden");
            window.OctopineStudio.exportContent(b.getAttribute("data-fmt"), {
              title: thread.title || "Octopine Response",
              text: msg.content,
              model: msg.modelUsed,
              thinkingLevel: msg.thinkingLevel,
              dxfContent: msg.artifact && msg.artifact.dxfContent ? msg.artifact.dxfContent : "",
              speaker: state.voice
            });
          });
        });
      }
      el.messageFeed.appendChild(row);
    });

    el.chatScroll.scrollTop = el.chatScroll.scrollHeight;
  }

  function renderAttachments() {
    if (!state.attachments.length) {
      el.attachmentTray.classList.add("hidden");
      el.attachmentTray.innerHTML = "";
      return;
    }
    el.attachmentTray.classList.remove("hidden");
    el.attachmentTray.innerHTML = "";
    state.attachments.forEach((a, idx) => {
      const chip = document.createElement("div");
      chip.className = "attach-chip";
      chip.innerHTML = `<span>📎 ${escapeHtml(a.name)} (${escapeHtml(a.type)})</span><button title="Remove">✕</button>`;
      chip.querySelector("button").addEventListener("click", () => {
        state.attachments.splice(idx, 1);
        renderAttachments();
      });
      el.attachmentTray.appendChild(chip);
    });
  }

  function setStudioMode(mode) {
    state.studioMode = mode;
    document.querySelectorAll(".mode-tab").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  }

  function detectNaturalStudioMode(text) {
    if (state.studioMode !== "chat") return state.studioMode;
    const t = text.toLowerCase();
    if (/^(generate|create|draw|make)\s+(an?\s+)?(image|picture|photo|illustration|art)\b/.test(t)) return "image";
    if (/^(create|design|draw|generate)\s+(an?\s+)?(autocad|cad|dxf|blueprint)\b/.test(t)) return "cad";
    if (/^(compose|generate|create|make)\s+(an?\s+)?(music|song|track|beat|melody)\b/.test(t)) return "music";
    if (/^(create|generate|make|direct)\s+(an?\s+)?(video|movie|animation|clip)\b/.test(t)) return "video";
    return "chat";
  }

  async function sendPrompt(overrideText = null) {
    const raw = (overrideText !== null ? overrideText : el.promptInput.value).trim();
    if (!raw && !state.attachments.length) return;
    if (state.isGenerating) return;

    let thread = getActiveThread();
    if (!thread) thread = createNewThread();
    if (thread.messages.length === 0) {
      thread.title = raw.slice(0, 42) || "Attachment Chat";
    }

    const mode = detectNaturalStudioMode(raw);
    const attached = [...state.attachments];
    if (overrideText === null) {
      el.promptInput.value = "";
      el.promptInput.style.height = "auto";
    }
    state.attachments = [];
    renderAttachments();

    thread.messages.push({ role: "user", content: raw || `[Attached ${attached.length} file(s)]` });
    saveThreads();
    renderThreads();
    renderMessages();

    state.isGenerating = true;
    el.statusText.textContent = `Running (${mode})...`;

    try {
      if (mode === "image") {
        const res = await fetch("/api/image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: raw, steps: 4 })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Image failed");
        thread.messages.push({
          role: "assistant",
          content: `Generated image for: **${raw}**`,
          modelUsed: data.modelUsed,
          thinkingLevel: "studio",
          latencyMs: data.latencyMs,
          artifact: { type: "image", imageUrl: data.imageUrl, modelUsed: data.modelUsed }
        });
      } else if (mode === "cad") {
        const res = await fetch("/api/cad", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: raw, units: "mm" })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "CAD failed");
        thread.messages.push({
          role: "assistant",
          content: `**${data.title}**\n\n${data.summary}`,
          modelUsed: "AutoCAD DXF Engine",
          thinkingLevel: "studio",
          artifact: { type: "cad", title: data.title, units: data.units, geometry: data.geometry, dxfContent: data.dxfContent }
        });
      } else if (mode === "music") {
        const res = await fetch("/api/music", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: raw, durationSec: 18 })
        });
        const score = await res.json();
        const audio = await window.OctopineStudio.synthesizeMusic(score);
        thread.messages.push({
          role: "assistant",
          content: `Composed **${score.title}** (${score.genre || "Instrumental"}, ${score.bpm} BPM, ${score.key} ${score.scale}).`,
          modelUsed: "WebAudio + MIDI Studio",
          thinkingLevel: "studio",
          artifact: { type: "music", ...score, ...audio }
        });
      } else if (mode === "video") {
        const planRes = await fetch("/api/video-plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: raw, scenes: 3 })
        });
        const plan = await planRes.json();
        const vid = await window.OctopineStudio.createVideoFromPlan(plan, (step) => {
          el.statusText.textContent = step;
        });
        thread.messages.push({
          role: "assistant",
          content: `Directed & rendered **${vid.title}** (${plan.scenes.length} FLUX scenes in 1280×720 WebM).`,
          modelUsed: "FLUX + Canvas MediaRecorder",
          thinkingLevel: "studio",
          artifact: { type: "video", title: vid.title, videoUrl: vid.videoUrl }
        });
      } else {
        // Chat or Headed PDF
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: thread.messages.map((m) => ({ role: m.role, content: m.content })),
            memory: state.memory.map((m) => (typeof m === "string" ? m : m.text)),
            pinnedRules: state.pinnedRules,
            thinkingLevel: state.thinkingLevel,
            voiceMode: false,
            attachments: attached,
            options: state.options
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Chat failed");

        if (Array.isArray(data.learnedFacts) && data.learnedFacts.length) {
          data.learnedFacts.forEach((f) => {
            const exists = state.memory.some((m) => (typeof m === "string" ? m : m.text).toLowerCase() === f.toLowerCase());
            if (!exists) state.memory.push({ text: f, source: "auto" });
          });
          saveJson(KEYS.MEMORY, state.memory);
          renderVault();
        }

        const msgObj = {
          role: "assistant",
          content: data.reply,
          reasoning: data.reasoning,
          modelUsed: data.modelUsed,
          thinkingLevel: data.thinkingLevel,
          latencyMs: data.latencyMs,
          trace: data.trace,
          sources: data.sources,
          learnedFacts: data.learnedFacts
        };
        if (mode === "pdf") {
          msgObj.artifact = { type: "pdf" };
        }
        thread.messages.push(msgObj);

        if (state.autoSpeak) {
          window.OctopineStudio.speakText(data.reply, state.voice);
        }
      }
    } catch (err) {
      thread.messages.push({
        role: "assistant",
        content: `Error: ${err.message || "Request failed."}`,
        modelUsed: "System",
        thinkingLevel: state.thinkingLevel
      });
    } finally {
      state.isGenerating = false;
      el.statusText.textContent = "Workers AI Ready";
      saveThreads();
      renderMessages();
    }
  }

  // Event Listeners
  el.newChatBtn.addEventListener("click", createNewThread);
  el.sidebarCollapseBtn.addEventListener("click", () => el.sidebar.classList.toggle("collapsed"));
  el.sidebarOpenBtn.addEventListener("click", () => el.sidebar.classList.remove("collapsed"));

  document.querySelectorAll(".think-pill").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.level === state.thinkingLevel);
    btn.addEventListener("click", () => {
      state.thinkingLevel = btn.dataset.level;
      localStorage.setItem(KEYS.THINKING, state.thinkingLevel);
      document.querySelectorAll(".think-pill").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  document.querySelectorAll(".mode-tab").forEach((btn) => {
    btn.addEventListener("click", () => setStudioMode(btn.dataset.mode));
  });

  document.querySelectorAll(".starter-card").forEach((card) => {
    card.addEventListener("click", () => {
      const kind = card.dataset.starter;
      const prompt = card.querySelector(".starter-prompt").textContent.trim();
      if (["image", "cad", "music", "video"].includes(kind)) setStudioMode(kind);
      else setStudioMode("chat");
      sendPrompt(prompt);
    });
  });

  el.sendBtn.addEventListener("click", () => sendPrompt());
  el.promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendPrompt();
    }
  });
  el.promptInput.addEventListener("input", () => {
    el.promptInput.style.height = "auto";
    el.promptInput.style.height = Math.min(el.promptInput.scrollHeight, 160) + "px";
  });

  // Theme
  function applyTheme(t) {
    state.theme = t;
    document.documentElement.setAttribute("data-theme", t);
    localStorage.setItem(KEYS.THEME, t);
    el.themeLabel.textContent = t === "dark" ? "Obsidian Dark" : "Warm Light";
    el.themeIcon.textContent = t === "dark" ? "🌙" : "☀️";
  }
  applyTheme(state.theme);
  el.themeToggleBtn.addEventListener("click", () => applyTheme(state.theme === "dark" ? "light" : "dark"));

  // Voice settings
  el.voiceSelect.value = state.voice;
  el.liveVoiceSelect.value = state.voice;
  el.autoSpeakToggle.checked = state.autoSpeak;
  el.voiceSelect.addEventListener("change", () => {
    state.voice = el.voiceSelect.value;
    el.liveVoiceSelect.value = state.voice;
    localStorage.setItem(KEYS.VOICE, state.voice);
  });
  el.liveVoiceSelect.addEventListener("change", () => {
    state.voice = el.liveVoiceSelect.value;
    el.voiceSelect.value = state.voice;
    localStorage.setItem(KEYS.VOICE, state.voice);
  });
  el.autoSpeakToggle.addEventListener("change", () => {
    state.autoSpeak = el.autoSpeakToggle.checked;
    localStorage.setItem(KEYS.AUTOSPEAK, String(state.autoSpeak));
  });

  // Toggles
  el.toggleWebBtn.addEventListener("click", () => {
    state.options.liveWeb = !state.options.liveWeb;
    el.toggleWebBtn.classList.toggle("active", state.options.liveWeb);
  });
  el.toggleMathBtn.addEventListener("click", () => {
    state.options.mathGuard = !state.options.mathGuard;
    el.toggleMathBtn.classList.toggle("active", state.options.mathGuard);
  });
  el.toggleLearnBtn.addEventListener("click", () => {
    state.options.autoLearn = !state.options.autoLearn;
    el.toggleLearnBtn.classList.toggle("active", state.options.autoLearn);
  });

  // File Attachments & Drag/Drop
  async function handleFiles(fileList) {
    for (const file of Array.from(fileList)) {
      const parsed = await window.OctopineStudio.readAnyFile(file);
      state.attachments.push(parsed);
    }
    renderAttachments();
  }
  el.attachBtn.addEventListener("click", () => el.fileInput.click());
  el.fileInput.addEventListener("change", () => {
    if (el.fileInput.files.length) handleFiles(el.fileInput.files);
    el.fileInput.value = "";
  });
  window.addEventListener("dragover", (e) => { e.preventDefault(); el.dropOverlay.classList.remove("hidden"); });
  window.addEventListener("dragleave", (e) => { if (e.target === el.dropOverlay) el.dropOverlay.classList.add("hidden"); });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    el.dropOverlay.classList.add("hidden");
    if (e.dataTransfer && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });

  // Drawer
  function openDrawer(tab = "memory") {
    el.rightDrawer.classList.remove("hidden");
    const isMem = tab === "memory";
    el.tabMemoryBtn.classList.toggle("active", isMem);
    el.tabRulesBtn.classList.toggle("active", !isMem);
    el.drawerMemoryPane.classList.toggle("hidden", !isMem);
    el.drawerRulesPane.classList.toggle("hidden", isMem);
  }
  el.openMemoryBtn.addEventListener("click", () => openDrawer("memory"));
  el.openRulesBtn.addEventListener("click", () => openDrawer("rules"));
  el.headerDrawerBtn.addEventListener("click", () => openDrawer("memory"));
  el.closeDrawerBtn.addEventListener("click", () => el.rightDrawer.classList.add("hidden"));
  el.tabMemoryBtn.addEventListener("click", () => openDrawer("memory"));
  el.tabRulesBtn.addEventListener("click", () => openDrawer("rules"));

  el.addMemoryBtn.addEventListener("click", () => {
    const val = el.newMemoryInput.value.trim();
    if (!val) return;
    state.memory.push({ text: val, source: "manual" });
    el.newMemoryInput.value = "";
    saveJson(KEYS.MEMORY, state.memory);
    renderVault();
  });
  el.clearMemoryBtn.addEventListener("click", () => {
    state.memory = [];
    saveJson(KEYS.MEMORY, state.memory);
    renderVault();
  });
  el.addRuleBtn.addEventListener("click", () => {
    const val = el.newRuleInput.value.trim();
    if (!val) return;
    state.pinnedRules.push(val);
    el.newRuleInput.value = "";
    saveJson(KEYS.RULES, state.pinnedRules);
    renderVault();
  });
  el.clearRulesBtn.addEventListener("click", () => {
    state.pinnedRules = [];
    saveJson(KEYS.RULES, state.pinnedRules);
    renderVault();
  });

  // Header Export Chat
  el.exportChatBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    el.exportChatMenu.classList.toggle("hidden");
  });
  el.exportChatMenu.querySelectorAll("[data-export-chat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      el.exportChatMenu.classList.add("hidden");
      const thread = getActiveThread();
      if (!thread || !thread.messages.length) return;
      const fullText = thread.messages.map((m) => `### ${m.role.toUpperCase()}\n${m.content}`).join("\n\n");
      window.OctopineStudio.exportContent(btn.dataset.exportChat, {
        title: thread.title || "Octopine Chat",
        text: fullText,
        model: "Octopine v2 Omni",
        thinkingLevel: state.thinkingLevel
      });
    });
  });

  document.addEventListener("click", () => {
    el.exportChatMenu.classList.add("hidden");
    document.querySelectorAll("[data-export-menu]").forEach((m) => m.classList.add("hidden"));
  });

  // Keyboard shortcut Cmd/Ctrl + K
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      createNewThread();
    }
  });

  // Mic dictation in composer
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  el.micInputBtn.addEventListener("click", () => {
    if (!SpeechRec) {
      alert("Speech recognition is not supported in this browser.");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.onresult = (ev) => {
      el.promptInput.value = (el.promptInput.value + " " + ev.results[0][0].transcript).trim();
    };
    rec.start();
  });

  // Octopine Live Voice Modal
  let liveActive = false;
  let liveRec = null;

  function setOrbState(mode, label) {
    el.liveOrb.className = `live-orb state-${mode}`;
    el.liveStateLabel.textContent = label;
  }

  function addLiveCaption(who, text) {
    const div = document.createElement("div");
    div.className = "live-caption";
    div.innerHTML = `<strong>${escapeHtml(who)}:</strong> ${escapeHtml(text)}`;
    el.liveTranscript.appendChild(div);
    el.liveTranscript.scrollTop = el.liveTranscript.scrollHeight;
  }

  async function handleLiveUtterance(text) {
    if (!text || !liveActive) return;
    addLiveCaption("You", text);
    setOrbState("thinking", "Thinking...");

    let thread = getActiveThread();
    if (!thread) thread = createNewThread();
    if (thread.messages.length === 0) thread.title = text.slice(0, 42);
    thread.messages.push({ role: "user", content: text });

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: thread.messages.map((m) => ({ role: m.role, content: m.content })),
          memory: state.memory.map((m) => (typeof m === "string" ? m : m.text)),
          pinnedRules: state.pinnedRules,
          thinkingLevel: "balanced",
          voiceMode: true,
          options: state.options
        })
      });
      const data = await res.json();
      const reply = data.reply || "I heard you.";
      thread.messages.push({ role: "assistant", content: reply, modelUsed: data.modelUsed, thinkingLevel: "live" });
      saveThreads();
      addLiveCaption("Octopine", reply);
      setOrbState("speaking", "Speaking...");
      await window.OctopineStudio.speakText(reply, state.voice);
    } catch (e) {
      addLiveCaption("System", "Connection error: " + e.message);
    }

    if (liveActive) {
      setOrbState("listening", "Listening...");
      if (el.liveHandsFreeToggle.checked && liveRec) {
        try { liveRec.start(); } catch (_) {}
      }
    }
  }

  function openLiveModal() {
    liveActive = true;
    el.liveModal.classList.remove("hidden");
    setOrbState("listening", SpeechRec ? "Listening..." : "Mic unavailable in this browser");
    if (SpeechRec) {
      liveRec = new SpeechRec();
      liveRec.lang = "en-US";
      liveRec.interimResults = false;
      liveRec.onresult = (ev) => {
        const transcript = ev.results[0][0].transcript.trim();
        handleLiveUtterance(transcript);
      };
      liveRec.onerror = () => setOrbState("idle", "Tap Mute/Listen to speak");
      try { liveRec.start(); } catch (_) {}
    }
  }

  function closeLiveModal() {
    liveActive = false;
    window.OctopineStudio.stopSpeaking();
    if (liveRec) {
      try { liveRec.stop(); } catch (_) {}
      liveRec = null;
    }
    el.liveModal.classList.add("hidden");
    renderThreads();
    renderMessages();
  }

  [el.sidebarLiveBtn, el.headerLiveBtn, el.composerLiveBtn].forEach((b) => b.addEventListener("click", openLiveModal));
  el.liveEndBtn.addEventListener("click", closeLiveModal);
  el.liveInterruptBtn.addEventListener("click", () => {
    window.OctopineStudio.stopSpeaking();
    setOrbState("listening", "Listening...");
  });
  el.liveMicBtn.addEventListener("click", () => {
    if (!liveRec) return;
    try { liveRec.start(); setOrbState("listening", "Listening..."); } catch (_) {}
  });

  // Init
  renderThreads();
  renderVault();
  renderMessages();
});
