document.addEventListener("DOMContentLoaded", () => {
  const STORAGE_KEYS = {
    THREADS: "octopine_threads_v2",
    ACTIVE_ID: "octopine_active_thread_v2",
    MEMORY: "octopine_memory_v2",
    RULES: "octopine_rules_v2",
    THEME: "octopine_theme_v2",
    MODEL: "octopine_model_v2"
  };

  const state = {
    threads: loadJson(STORAGE_KEYS.THREADS, []),
    activeThreadId: localStorage.getItem(STORAGE_KEYS.ACTIVE_ID) || null,
    memory: loadJson(STORAGE_KEYS.MEMORY, []),
    pinnedRules: loadJson(STORAGE_KEYS.RULES, []),
    theme: localStorage.getItem(STORAGE_KEYS.THEME) || "dark",
    modelMode: localStorage.getItem(STORAGE_KEYS.MODEL) || "pro",
    options: {
      liveWeb: true,
      mathGuard: true,
      deepVerify: true
    },
    isGenerating: false,
    abortController: null
  };

  const el = {
    appShell: document.getElementById("appShell"),
    sidebarCollapseBtn: document.getElementById("sidebarCollapseBtn"),
    sidebarOpenBtn: document.getElementById("sidebarOpenBtn"),
    newChatBtn: document.getElementById("newChatBtn"),
    chatHistoryList: document.getElementById("chatHistoryList"),
    openMemoryBtn: document.getElementById("openMemoryBtn"),
    openRulesBtn: document.getElementById("openRulesBtn"),
    memoryCountBadge: document.getElementById("memoryCountBadge"),
    rulesCountBadge: document.getElementById("rulesCountBadge"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    themeLabel: document.getElementById("themeLabel"),
    modelPillPro: document.getElementById("modelPillPro"),
    modelPillFast: document.getElementById("modelPillFast"),
    healthDot: document.getElementById("healthDot"),
    healthLabel: document.getElementById("healthLabel"),
    openDrawerBtn: document.getElementById("openDrawerBtn"),
    exportMdBtn: document.getElementById("exportMdBtn"),
    chatScrollArea: document.getElementById("chatScrollArea"),
    emptyHero: document.getElementById("emptyHero"),
    messageFeed: document.getElementById("messageFeed"),
    composerForm: document.getElementById("composerForm"),
    composerInput: document.getElementById("composerInput"),
    toggleWeb: document.getElementById("toggleWeb"),
    toggleMath: document.getElementById("toggleMath"),
    toggleVerify: document.getElementById("toggleVerify"),
    sendBtn: document.getElementById("sendBtn"),
    drawerBackdrop: document.getElementById("drawerBackdrop"),
    vaultDrawer: document.getElementById("vaultDrawer"),
    closeDrawerBtn: document.getElementById("closeDrawerBtn"),
    tabMemoryBtn: document.getElementById("tabMemoryBtn"),
    tabRulesBtn: document.getElementById("tabRulesBtn"),
    memoryTabPanel: document.getElementById("memoryTabPanel"),
    rulesTabPanel: document.getElementById("rulesTabPanel"),
    memoryInput: document.getElementById("memoryInput"),
    addMemoryBtn: document.getElementById("addMemoryBtn"),
    memoryList: document.getElementById("memoryList"),
    ruleInput: document.getElementById("ruleInput"),
    addRuleBtn: document.getElementById("addRuleBtn"),
    rulesList: document.getElementById("rulesList")
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEYS.THREADS, JSON.stringify(state.threads));
      if (state.activeThreadId) {
        localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, state.activeThreadId);
      } else {
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_ID);
      }
      localStorage.setItem(STORAGE_KEYS.MEMORY, JSON.stringify(state.memory));
      localStorage.setItem(STORAGE_KEYS.RULES, JSON.stringify(state.pinnedRules));
      localStorage.setItem(STORAGE_KEYS.THEME, state.theme);
      localStorage.setItem(STORAGE_KEYS.MODEL, state.modelMode);
    } catch {
      // Ignore storage quota errors
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatInlineMarkdown(text) {
    let out = text;
    out = out.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    );
    return out;
  }

  function renderMarkdown(rawText) {
    const escaped = escapeHtml(rawText);
    const codeBlocks = [];
    const withPlaceholders = escaped.replace(
      /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g,
      (_, lang, code) => {
        const idx = codeBlocks.length;
        const safeLang = lang || "text";
        codeBlocks.push(
          `<div class="code-block-wrap"><div class="code-block-header"><span>${safeLang}</span><button type="button" class="code-copy-btn" data-copy-code="${idx}">Copy</button></div><pre><code data-code-idx="${idx}">${code}</code></pre></div>`
        );
        return `@@CODEBLOCK_${idx}@@`;
      }
    );

    const lines = withPlaceholders.split("\n");
    const htmlParts = [];
    let inUl = false;
    let inOl = false;
    let inTable = false;

    const closeLists = () => {
      if (inUl) {
        htmlParts.push("</ul>");
        inUl = false;
      }
      if (inOl) {
        htmlParts.push("</ol>");
        inOl = false;
      }
      if (inTable) {
        htmlParts.push("</tbody></table>");
        inTable = false;
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        closeLists();
        continue;
      }

      if (/^@@CODEBLOCK_\d+@@$/.test(trimmed)) {
        closeLists();
        htmlParts.push(trimmed);
        continue;
      }

      if (trimmed.startsWith("### ")) {
        closeLists();
        htmlParts.push(`<h3>${formatInlineMarkdown(trimmed.slice(4))}</h3>`);
        continue;
      }
      if (trimmed.startsWith("## ")) {
        closeLists();
        htmlParts.push(`<h2>${formatInlineMarkdown(trimmed.slice(3))}</h2>`);
        continue;
      }
      if (trimmed.startsWith("# ")) {
        closeLists();
        htmlParts.push(`<h1>${formatInlineMarkdown(trimmed.slice(2))}</h1>`);
        continue;
      }

      if (trimmed.startsWith("&gt; ")) {
        closeLists();
        htmlParts.push(
          `<blockquote>${formatInlineMarkdown(trimmed.slice(5))}</blockquote>`
        );
        continue;
      }

      if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
        const cells = trimmed
          .slice(1, -1)
          .split("|")
          .map((c) => c.trim());
        const isSeparator = cells.every((c) => /^[-:]+$/.test(c));
        if (isSeparator) continue;
        if (!inTable) {
          closeLists();
          htmlParts.push("<table><thead><tr>");
          cells.forEach((c) =>
            htmlParts.push(`<th>${formatInlineMarkdown(c)}</th>`)
          );
          htmlParts.push("</tr></thead><tbody>");
          inTable = true;
        } else {
          htmlParts.push("<tr>");
          cells.forEach((c) =>
            htmlParts.push(`<td>${formatInlineMarkdown(c)}</td>`)
          );
          htmlParts.push("</tr>");
        }
        continue;
      }

      const ulMatch = trimmed.match(/^[-*]\s+(.*)$/);
      if (ulMatch) {
        if (inOl) {
          htmlParts.push("</ol>");
          inOl = false;
        }
        if (inTable) {
          htmlParts.push("</tbody></table>");
          inTable = false;
        }
        if (!inUl) {
          htmlParts.push("<ul>");
          inUl = true;
        }
        htmlParts.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
        continue;
      }

      const olMatch = trimmed.match(/^\d+\.\s+(.*)$/);
      if (olMatch) {
        if (inUl) {
          htmlParts.push("</ul>");
          inUl = false;
        }
        if (inTable) {
          htmlParts.push("</tbody></table>");
          inTable = false;
        }
        if (!inOl) {
          htmlParts.push("<ol>");
          inOl = true;
        }
        htmlParts.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
        continue;
      }

      closeLists();
      htmlParts.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
    }

    closeLists();
    let finalHtml = htmlParts.join("\n");
    codeBlocks.forEach((block, idx) => {
      finalHtml = finalHtml.replace(`@@CODEBLOCK_${idx}@@`, block);
    });
    return finalHtml;
  }

  function getActiveThread() {
    return state.threads.find((t) => t.id === state.activeThreadId) || null;
  }

  function ensureActiveThread(firstPrompt) {
    let thread = getActiveThread();
    if (!thread) {
      thread = {
        id: "t_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
        title: (firstPrompt || "New Chat").slice(0, 44),
        messages: [],
        updatedAt: Date.now()
      };
      state.threads.unshift(thread);
      state.activeThreadId = thread.id;
      saveState();
    }
    return thread;
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    if (el.themeLabel) {
      el.themeLabel.textContent =
        state.theme === "dark" ? "Light Mode" : "Dark Mode";
    }
  }

  function applyModelPills() {
    if (el.modelPillPro) {
      el.modelPillPro.classList.toggle("active", state.modelMode === "pro");
    }
    if (el.modelPillFast) {
      el.modelPillFast.classList.toggle("active", state.modelMode === "fast");
    }
  }

  function renderSidebarHistory() {
    if (!el.chatHistoryList) return;
    el.chatHistoryList.innerHTML = "";
    if (state.threads.length === 0) {
      const empty = document.createElement("div");
      empty.className = "drawer-help";
      empty.style.padding = "8px 6px";
      empty.textContent = "No saved threads yet.";
      el.chatHistoryList.appendChild(empty);
      return;
    }

    state.threads.forEach((thread) => {
      const item = document.createElement("div");
      item.className =
        "history-item" + (thread.id === state.activeThreadId ? " active" : "");

      const titleSpan = document.createElement("span");
      titleSpan.className = "history-title";
      titleSpan.textContent = thread.title || "Untitled";
      item.appendChild(titleSpan);

      const delBtn = document.createElement("button");
      delBtn.className = "history-delete";
      delBtn.type = "button";
      delBtn.title = "Delete thread";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.threads = state.threads.filter((t) => t.id !== thread.id);
        if (state.activeThreadId === thread.id) {
          state.activeThreadId = state.threads[0]?.id || null;
        }
        saveState();
        renderSidebarHistory();
        renderMessages();
      });
      item.appendChild(delBtn);

      item.addEventListener("click", () => {
        state.activeThreadId = thread.id;
        saveState();
        renderSidebarHistory();
        renderMessages();
        el.appShell?.classList.remove("sidebar-open");
      });

      el.chatHistoryList.appendChild(item);
    });
  }

  function renderVaultLists() {
    if (el.memoryCountBadge) {
      el.memoryCountBadge.textContent = String(state.memory.length);
    }
    if (el.rulesCountBadge) {
      el.rulesCountBadge.textContent = String(state.pinnedRules.length);
    }

    if (el.memoryList) {
      el.memoryList.innerHTML = "";
      state.memory.forEach((item, idx) => {
        const li = document.createElement("li");
        li.className = "drawer-list-item";
        const span = document.createElement("span");
        span.textContent = item;
        const btn = document.createElement("button");
        btn.className = "drawer-remove-btn";
        btn.type = "button";
        btn.textContent = "×";
        btn.addEventListener("click", () => {
          state.memory.splice(idx, 1);
          saveState();
          renderVaultLists();
        });
        li.append(span, btn);
        el.memoryList.appendChild(li);
      });
    }

    if (el.rulesList) {
      el.rulesList.innerHTML = "";
      state.pinnedRules.forEach((item, idx) => {
        const li = document.createElement("li");
        li.className = "drawer-list-item";
        const span = document.createElement("span");
        span.textContent = item;
        const btn = document.createElement("button");
        btn.className = "drawer-remove-btn";
        btn.type = "button";
        btn.textContent = "×";
        btn.addEventListener("click", () => {
          state.pinnedRules.splice(idx, 1);
          saveState();
          renderVaultLists();
        });
        li.append(span, btn);
        el.rulesList.appendChild(li);
      });
    }
  }

  function renderMessages() {
    const thread = getActiveThread();
    const messages = thread ? thread.messages : [];
    if (el.emptyHero) {
      el.emptyHero.classList.toggle("hidden", messages.length > 0);
    }
    if (!el.messageFeed) return;
    el.messageFeed.innerHTML = "";

    messages.forEach((msg, index) => {
      const row = document.createElement("div");
      row.className = `message-row ${msg.role}`;

      if (msg.role === "user") {
        const bubble = document.createElement("div");
        bubble.className = "user-bubble";
        bubble.textContent = msg.content;
        row.appendChild(bubble);
      } else {
        const block = document.createElement("div");
        block.className = "assistant-block";

        const meta = document.createElement("div");
        meta.className = "assistant-meta";
        const label = document.createElement("span");
        label.textContent = "Octopine";
        meta.appendChild(label);
        if (msg.modelUsed) {
          const badge = document.createElement("span");
          badge.className = "assistant-badge";
          badge.textContent = msg.modelUsed.includes("70b")
            ? "70B Pro"
            : "8B Fast";
          meta.appendChild(badge);
        }
        if (msg.audited) {
          const auditBadge = document.createElement("span");
          auditBadge.className = "assistant-badge";
          auditBadge.textContent = "Self-Audited";
          meta.appendChild(auditBadge);
        }
        block.appendChild(meta);

        if (Array.isArray(msg.trace) && msg.trace.length > 0) {
          const details = document.createElement("details");
          details.className = "trace-details";
          const summary = document.createElement("summary");
          summary.className = "trace-summary";
          const sec = msg.latencyMs ? (msg.latencyMs / 1000).toFixed(1) : "0.0";
          summary.textContent = `Verified in ${sec}s • ${msg.trace.length} checks passed ▾`;
          details.appendChild(summary);

          const traceList = document.createElement("div");
          traceList.className = "trace-list";
          msg.trace.forEach((t) => {
            const item = document.createElement("div");
            item.className = "trace-item";
            const step = document.createElement("span");
            step.className = "trace-step";
            step.textContent = `✓ ${t.step}:`;
            const detail = document.createElement("span");
            detail.className = "trace-detail";
            detail.textContent = t.detail;
            item.append(step, detail);
            traceList.appendChild(item);
          });
          details.appendChild(traceList);
          block.appendChild(details);
        }

        if (Array.isArray(msg.sources) && msg.sources.length > 0) {
          const sourcesRow = document.createElement("div");
          sourcesRow.className = "sources-row";
          msg.sources.forEach((src) => {
            const a = document.createElement("a");
            a.className = "source-pill";
            a.href = src.url;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            const title = document.createElement("span");
            title.className = "source-title";
            title.textContent = src.title;
            const domain = document.createElement("span");
            domain.className = "source-domain";
            domain.textContent = src.domain || "source";
            a.append(title, domain);
            sourcesRow.appendChild(a);
          });
          block.appendChild(sourcesRow);
        }

        const md = document.createElement("div");
        md.className = "markdown-body";
        md.innerHTML = renderMarkdown(msg.content);
        md.querySelectorAll(".code-copy-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            const idx = btn.getAttribute("data-copy-code");
            const codeEl = md.querySelector(`code[data-code-idx="${idx}"]`);
            if (codeEl && navigator.clipboard) {
              navigator.clipboard.writeText(codeEl.textContent || "");
              btn.textContent = "Copied!";
              setTimeout(() => {
                btn.textContent = "Copy";
              }, 1500);
            }
          });
        });
        block.appendChild(md);

        const actions = document.createElement("div");
        actions.className = "message-actions";

        const copyBtn = document.createElement("button");
        copyBtn.className = "msg-action-btn";
        copyBtn.type = "button";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", () => {
          if (navigator.clipboard) {
            navigator.clipboard.writeText(msg.content || "");
            copyBtn.textContent = "Copied!";
            setTimeout(() => {
              copyBtn.textContent = "Copy";
            }, 1500);
          }
        });
        actions.appendChild(copyBtn);

        if (index === messages.length - 1) {
          const regenBtn = document.createElement("button");
          regenBtn.className = "msg-action-btn";
          regenBtn.type = "button";
          regenBtn.textContent = "Regenerate";
          regenBtn.addEventListener("click", () => {
            if (state.isGenerating) return;
            const lastUser = messages
              .slice(0, index)
              .reverse()
              .find((m) => m.role === "user");
            if (!lastUser) return;
            thread.messages.pop();
            saveState();
            renderMessages();
            sendChatRequest(lastUser.content, true);
          });
          actions.appendChild(regenBtn);
        }
        block.appendChild(actions);

        if (
          index === messages.length - 1 &&
          Array.isArray(msg.followUps) &&
          msg.followUps.length > 0
        ) {
          const followRow = document.createElement("div");
          followRow.className = "followups-row";
          msg.followUps.forEach((promptText) => {
            const chip = document.createElement("button");
            chip.className = "followup-chip";
            chip.type = "button";
            chip.textContent = promptText;
            chip.addEventListener("click", () => sendMessage(promptText));
            followRow.appendChild(chip);
          });
          block.appendChild(followRow);
        }

        row.appendChild(block);
      }

      el.messageFeed.appendChild(row);
    });

    scrollToBottom();
  }

  function scrollToBottom() {
    if (el.chatScrollArea) {
      el.chatScrollArea.scrollTop = el.chatScrollArea.scrollHeight;
    }
  }

  function setGenerating(active) {
    state.isGenerating = active;
    if (el.sendBtn) {
      el.sendBtn.classList.toggle("generating", active);
      el.sendBtn.title = active ? "Stop generating" : "Send message";
    }
  }

  function appendThinkingIndicator() {
    if (!el.messageFeed) return null;
    const row = document.createElement("div");
    row.className = "message-row assistant";
    row.id = "thinkingRow";
    row.innerHTML =
      '<div class="thinking-card"><span class="pulse-dot"></span><span>Grounding sources &amp; checking logic...</span></div>';
    el.messageFeed.appendChild(row);
    scrollToBottom();
    return row;
  }

  function appendErrorCard(errorMessage, retryPrompt) {
    if (!el.messageFeed) return;
    const row = document.createElement("div");
    row.className = "message-row assistant";
    const card = document.createElement("div");
    card.className = "error-card";
    const msg = document.createElement("span");
    msg.textContent = `Request failed: ${errorMessage}`;
    const retryBtn = document.createElement("button");
    retryBtn.className = "retry-btn";
    retryBtn.type = "button";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", () => {
      row.remove();
      sendChatRequest(retryPrompt, true);
    });
    card.append(msg, retryBtn);
    row.appendChild(card);
    el.messageFeed.appendChild(row);
    scrollToBottom();
  }

  async function sendChatRequest(userPrompt, isRetry = false) {
    const thread = ensureActiveThread(userPrompt);
    if (!isRetry) {
      thread.messages.push({ role: "user", content: userPrompt });
      thread.updatedAt = Date.now();
      saveState();
      renderSidebarHistory();
      renderMessages();
    }

    const thinkingRow = appendThinkingIndicator();
    setGenerating(true);
    state.abortController = new AbortController();

    try {
      const payload = {
        messages: thread.messages.map((m) => ({
          role: m.role,
          content: m.content
        })),
        memory: state.memory,
        pinnedRules: state.pinnedRules,
        modelMode: state.modelMode,
        options: state.options
      };

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: state.abortController.signal
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      thread.messages.push({
        role: "assistant",
        content: data.reply || "",
        modelUsed: data.modelUsed,
        latencyMs: data.latencyMs,
        trace: data.trace,
        sources: data.sources,
        audited: data.audited,
        followUps: data.followUps
      });
      thread.updatedAt = Date.now();
      saveState();
      renderMessages();
    } catch (err) {
      if (thinkingRow) thinkingRow.remove();
      if (err.name === "AbortError") {
        appendErrorCard("Generation stopped by user.", userPrompt);
      } else {
        appendErrorCard(err.message || "Network error", userPrompt);
      }
    } finally {
      setGenerating(false);
      state.abortController = null;
    }
  }

  function sendMessage(rawText) {
    const text = String(rawText || "").trim();
    if (!text || state.isGenerating) return;
    if (el.composerInput) {
      el.composerInput.value = "";
      el.composerInput.style.height = "auto";
    }
    sendChatRequest(text, false);
  }

  function startNewChat() {
    if (state.isGenerating && state.abortController) {
      state.abortController.abort();
    }
    state.activeThreadId = null;
    saveState();
    renderSidebarHistory();
    renderMessages();
    el.composerInput?.focus();
  }

  function openDrawer(tab = "memory") {
    el.drawerBackdrop?.removeAttribute("hidden");
    el.vaultDrawer?.classList.add("open");
    el.vaultDrawer?.setAttribute("aria-hidden", "false");
    const isMem = tab === "memory";
    el.tabMemoryBtn?.classList.toggle("active", isMem);
    el.tabRulesBtn?.classList.toggle("active", !isMem);
    if (el.memoryTabPanel) el.memoryTabPanel.hidden = !isMem;
    if (el.rulesTabPanel) el.rulesTabPanel.hidden = isMem;
  }

  function closeDrawer() {
    el.drawerBackdrop?.setAttribute("hidden", "");
    el.vaultDrawer?.classList.remove("open");
    el.vaultDrawer?.setAttribute("aria-hidden", "true");
  }

  async function checkHealth() {
    if (!el.healthDot || !el.healthLabel) return;
    try {
      const res = await fetch("/api/health");
      const data = await res.json();
      if (res.ok && data.ok) {
        el.healthDot.className = "health-dot online";
        el.healthLabel.textContent = data.aiBound ? "Workers AI Ready" : "API Ready";
      } else {
        el.healthDot.className = "health-dot offline";
        el.healthLabel.textContent = "Degraded";
      }
    } catch {
      el.healthDot.className = "health-dot offline";
      el.healthLabel.textContent = "Offline";
    }
  }

  /* ---------- Event Listeners ---------- */
  el.composerInput?.addEventListener("input", () => {
    el.composerInput.style.height = "auto";
    el.composerInput.style.height =
      Math.min(el.composerInput.scrollHeight, 180) + "px";
  });

  el.composerInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(el.composerInput.value);
    }
  });

  el.composerForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (state.isGenerating && state.abortController) {
      state.abortController.abort();
      return;
    }
    sendMessage(el.composerInput?.value || "");
  });

  document.querySelectorAll(".starter-card").forEach((card) => {
    card.addEventListener("click", () => {
      const prompt = card.getAttribute("data-prompt");
      if (prompt) sendMessage(prompt);
    });
  });

  const bindOptionPill = (btn, key) => {
    btn?.addEventListener("click", () => {
      state.options[key] = !state.options[key];
      btn.classList.toggle("active", state.options[key]);
      btn.setAttribute("aria-pressed", String(state.options[key]));
    });
  };
  bindOptionPill(el.toggleWeb, "liveWeb");
  bindOptionPill(el.toggleMath, "mathGuard");
  bindOptionPill(el.toggleVerify, "deepVerify");

  el.modelPillPro?.addEventListener("click", () => {
    state.modelMode = "pro";
    saveState();
    applyModelPills();
  });
  el.modelPillFast?.addEventListener("click", () => {
    state.modelMode = "fast";
    saveState();
    applyModelPills();
  });

  el.newChatBtn?.addEventListener("click", startNewChat);

  el.sidebarCollapseBtn?.addEventListener("click", () => {
    el.appShell?.classList.toggle("sidebar-collapsed");
    el.appShell?.classList.remove("sidebar-open");
  });

  el.sidebarOpenBtn?.addEventListener("click", () => {
    if (window.innerWidth <= 768) {
      el.appShell?.classList.toggle("sidebar-open");
    } else {
      el.appShell?.classList.toggle("sidebar-collapsed");
    }
  });

  el.themeToggleBtn?.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    saveState();
    applyTheme();
  });

  el.openMemoryBtn?.addEventListener("click", () => openDrawer("memory"));
  el.openRulesBtn?.addEventListener("click", () => openDrawer("rules"));
  el.openDrawerBtn?.addEventListener("click", () => openDrawer("memory"));
  el.closeDrawerBtn?.addEventListener("click", closeDrawer);
  el.drawerBackdrop?.addEventListener("click", closeDrawer);
  el.tabMemoryBtn?.addEventListener("click", () => openDrawer("memory"));
  el.tabRulesBtn?.addEventListener("click", () => openDrawer("rules"));

  el.addMemoryBtn?.addEventListener("click", () => {
    const val = el.memoryInput?.value.trim();
    if (!val) return;
    state.memory.push(val);
    el.memoryInput.value = "";
    saveState();
    renderVaultLists();
  });

  el.addRuleBtn?.addEventListener("click", () => {
    const val = el.ruleInput?.value.trim();
    if (!val) return;
    state.pinnedRules.push(val);
    el.ruleInput.value = "";
    saveState();
    renderVaultLists();
  });

  el.exportMdBtn?.addEventListener("click", () => {
    const thread = getActiveThread();
    if (!thread || thread.messages.length === 0) return;
    const md = thread.messages
      .map(
        (m) =>
          `## ${m.role === "user" ? "User" : "Octopine"}\n\n${m.content}\n`
      )
      .join("\n---\n\n");
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `octopine-${thread.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      startNewChat();
    } else if (
      e.key === "/" &&
      document.activeElement?.tagName !== "TEXTAREA" &&
      document.activeElement?.tagName !== "INPUT"
    ) {
      e.preventDefault();
      el.composerInput?.focus();
    }
  });

  /* ---------- Initialize ---------- */
  applyTheme();
  applyModelPills();
  renderSidebarHistory();
  renderVaultLists();
  renderMessages();
  checkHealth();
});
