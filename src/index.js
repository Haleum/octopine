const MODEL_INSTANT = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
const MODEL_BALANCED = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MODEL_DEEP_PRIMARY = "@cf/openai/gpt-oss-120b";
const MODEL_DEEP_FALLBACK = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MODEL_MAX_PRIMARY = "@cf/openai/gpt-oss-120b";
const MODEL_MAX_FALLBACK = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MODEL_VISION_PRIMARY = "@cf/meta/llama-4-scout-17b-16e-instruct";
const MODEL_VISION_FALLBACK = "@cf/google/gemma-3-12b-it";
const MODEL_IMAGE_PRIMARY = "@cf/black-forest-labs/flux-1-schnell";
const MODEL_IMAGE_FALLBACK = "@cf/leonardo/lucid-origin";
const MODEL_TTS = "@cf/deepgram/aura-1";
const MODEL_WHISPER_PRIMARY = "@cf/openai/whisper-large-v3-turbo";
const MODEL_WHISPER_FALLBACK = "@cf/openai/whisper";

const VALID_SPEAKERS = new Set([
  "asteria", "orion", "luna", "zeus", "athena", "arcas", "helios", "stella",
  "hera", "perseus", "angus", "orpheus"
]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS }
  });
}

function base64ToUint8Array(base64) {
  const clean = String(base64 || "").replace(/^data:[^;]+;base64,/, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function uint8ArrayToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function streamToUint8Array(stream) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function isSimpleConversational(text) {
  const t = String(text || "").trim().toLowerCase();
  if (!t || t.length > 55) return false;
  return /^(hi|hello|hey|yo|sup|good morning|good afternoon|good evening|how are you|thanks|thank you|thx|ok|okay|cool|nice|bye|goodbye|who are you|what is your name)[!?. ]*$/i.test(t);
}

function evaluateMath(query) {
  const t = String(query || "").trim();
  const m = t.match(/^(?:what is|calculate|compute|eval|solve)?\s*([0-9+\-*/().^\s]+)\s*\??$/i);
  if (!m) return null;
  const expr = m[1].trim();
  if (!/[+\-*/^]/.test(expr) || expr.length > 100) return null;
  try {
    const tokens = expr.replace(/\^/g, "**");
    if (/[^0-9+\-*/().\s]/.test(tokens)) return null;
    const fn = new Function(`"use strict"; return (${tokens});`);
    const val = fn();
    if (typeof val === "number" && Number.isFinite(val)) {
      return { expression: expr, value: val };
    }
  } catch {}
  return null;
}

async function searchWeb(query) {
  const q = encodeURIComponent(String(query || "").trim());
  if (!q) return [];
  const results = [];
  try {
    const ddgRes = await fetch(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1&skip_disambig=1`, {
      headers: { "User-Agent": "Octopine/3.1" }
    });
    if (ddgRes.ok) {
      const ddg = await ddgRes.json();
      if (ddg.AbstractText) {
        results.push({
          title: ddg.Heading || query,
          url: ddg.AbstractURL || `https://duckduckgo.com/?q=${q}`,
          snippet: ddg.AbstractText
        });
      }
      for (const topic of (ddg.RelatedTopics || []).slice(0, 4)) {
        if (topic && topic.Text && topic.FirstURL) {
          results.push({
            title: topic.Text.split(" - ")[0].slice(0, 80),
            url: topic.FirstURL,
            snippet: topic.Text
          });
        }
      }
    }
  } catch {}
  try {
    const wikiRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&utf8=&format=json&srlimit=3`, {
      headers: { "User-Agent": "Octopine/3.1" }
    });
    if (wikiRes.ok) {
      const wiki = await wikiRes.json();
      for (const item of (wiki.query?.search || [])) {
        results.push({
          title: item.title,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, "_"))}`,
          snippet: String(item.snippet || "").replace(/<[^>]+>/g, "")
        });
      }
    }
  } catch {}
  return results.slice(0, 6);
}

function extractThinkAndClean(rawText) {
  const raw = String(rawText || "");
  let thinkParts = [];
  let clean = raw.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
    const trimmed = String(inner || "").trim();
    if (trimmed) thinkParts.push(trimmed);
    return "";
  });
  const unclosedIdx = clean.search(/<think>/i);
  if (unclosedIdx !== -1) {
    const trailing = clean.slice(unclosedIdx + 7).trim();
    if (trailing) thinkParts.push(trailing);
    clean = clean.slice(0, unclosedIdx);
  }
  clean = clean.replace(/<\/?think>/gi, "").trim();
  return { think: thinkParts.join("\n\n").trim(), clean };
}

async function runTextAI(env, model, messages, max_tokens = 2500, temperature = 0.25) {
  let res;
  try {
    res = await env.AI.run(model, { messages, max_tokens, temperature });
  } catch (err) {
    const fallbackModel = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
    if (model !== fallbackModel) {
      res = await env.AI.run(fallbackModel, { messages, max_tokens, temperature });
    } else {
      throw err;
    }
  }
  const raw = res?.response ?? res?.reply ?? res?.text ?? res?.choices?.[0]?.message?.content ?? res;
  return typeof raw === "string" ? raw : JSON.stringify(raw, null, 2);
}

async function runVisionAI(env, imageBase64, prompt) {
  const cleanB64 = String(imageBase64 || "").replace(/^data:[^;]+;base64,/, "");
  const dataUri = `data:image/jpeg;base64,${cleanB64}`;
  try {
    const res = await env.AI.run(MODEL_VISION_PRIMARY, {
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt || "Describe and analyze this image accurately." },
            { type: "image_url", image_url: { url: dataUri } }
          ]
        }
      ],
      max_tokens: 1500,
      temperature: 0.2
    });
    return res?.response || res?.choices?.[0]?.message?.content || "";
  } catch {
    const bytes = Array.from(base64ToUint8Array(cleanB64));
    const res = await env.AI.run(MODEL_VISION_FALLBACK, {
      image: bytes,
      prompt: prompt || "Describe this image.",
      max_tokens: 1024
    });
    return res?.description || res?.response || "";
  }
}

function detectImageMimeFromBytes(bytes) {
  if (bytes && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes && bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes && bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return "image/webp";
  return "image/png";
}

function normalizeImageDataUrl(b64OrDataUrl) {
  const s = String(b64OrDataUrl || "").trim();
  if (!s) return null;
  if (s.startsWith("data:image/")) {
    const m = s.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    return { imageBase64: s, mimeType: m ? m[1] : "image/png" };
  }
  const mimeType = s.startsWith("/9j/") ? "image/jpeg" : s.startsWith("UklGR") ? "image/webp" : "image/png";
  return { imageBase64: `data:${mimeType};base64,${s}`, mimeType };
}

async function extractImageResult(out, modelUsed) {
  if (!out) return null;
  if (typeof out === "string") {
    const norm = normalizeImageDataUrl(out);
    return norm ? { ...norm, modelUsed } : null;
  }
  if (typeof out.image === "string") {
    const norm = normalizeImageDataUrl(out.image);
    return norm ? { ...norm, modelUsed } : null;
  }
  if (out.result && typeof out.result.image === "string") {
    const norm = normalizeImageDataUrl(out.result.image);
    return norm ? { ...norm, modelUsed } : null;
  }
  let bytes = null;
  if (out instanceof ReadableStream) {
    bytes = await streamToUint8Array(out);
  } else if (typeof Response !== "undefined" && out instanceof Response) {
    bytes = new Uint8Array(await out.arrayBuffer());
  } else if (out instanceof ArrayBuffer) {
    bytes = new Uint8Array(out);
  } else if (ArrayBuffer.isView(out)) {
    bytes = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  }
  if (bytes && bytes.length > 0) {
    const mimeType = detectImageMimeFromBytes(bytes);
    return { imageBase64: `data:${mimeType};base64,${uint8ArrayToBase64(bytes)}`, mimeType, modelUsed };
  }
  return null;
}

async function runImageGen(env, prompt, steps = 4, requestedModel = "") {
  const candidates = [];
  if (requestedModel && typeof requestedModel === "string" && requestedModel.startsWith("@cf/")) {
    candidates.push(requestedModel);
  }
  if (!candidates.includes(MODEL_IMAGE_PRIMARY)) candidates.push(MODEL_IMAGE_PRIMARY);
  if (!candidates.includes(MODEL_IMAGE_FALLBACK)) candidates.push(MODEL_IMAGE_FALLBACK);

  let lastErr = null;
  for (const model of candidates) {
    try {
      const payload = model.includes("flux")
        ? { prompt, num_steps: Math.min(8, Math.max(1, Number(steps) || 4)) }
        : { prompt };
      const out = await env.AI.run(model, payload);
      const parsed = await extractImageResult(out, model);
      if (parsed && parsed.imageBase64) return parsed;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Image generation returned empty output");
}

async function runTranscribe(env, audioBytes) {
  const arr = Array.from(audioBytes);
  try {
    const res = await env.AI.run(MODEL_WHISPER_PRIMARY, { audio: arr });
    if (res?.text) return { text: res.text, modelUsed: MODEL_WHISPER_PRIMARY };
  } catch {}
  const fb = await env.AI.run(MODEL_WHISPER_FALLBACK, { audio: arr });
  return { text: fb?.text || "", modelUsed: MODEL_WHISPER_FALLBACK };
}

function extractJsonObject(text) {
  const s = String(text || "").trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    } catch {}
  }
  return null;
}

function shouldUseWebSearch(query, liveWeb) {
  if (!liveWeb) return false;
  const t = String(query || "").trim().toLowerCase();
  if (!t || isSimpleConversational(t)) return false;
  if (/^(add more|more |make it|give me|send |try again|remix|change |regenerate|redo|continue|go on|keep going|shorter|longer|faster|slower|louder|quieter|darker|brighter|better|fix |update |edit )/i.test(t)) return false;
  if (/\b(bass|base|treble|song|track|beat|music|audio|midi|wav|image|picture|photo|video|cad|blueprint|dxf|pdf)\b/i.test(t) && !/\b(who is|what is|when did|where is|history of|define|explain)\b/i.test(t)) return false;
  return /\b(who is|who was|who are|what is|what are|what was|when did|when was|where is|where are|latest|news|price of|population|capital of|weather|define|explain|history of|today's date|current date)\b/i.test(t);
}

function parseMusicIntent(prompt, prev, bassBoost, trebleBoost) {
  const p = String(prompt || "").toLowerCase();
  const hasB = /\b(bass|base|sub|low end|low-end|punchy|heavy)\b/i.test(p);
  const hasT = /\b(treble|bright|crisp|hi-hat|hihat|sparkle|highs|high-end)\b/i.test(p);
  const more = /\b(more|boost|increase|add|extra|heavy|louder|pump|max)\b/i.test(p);
  let bassBoostDb = Number.isFinite(Number(bassBoost)) ? Number(bassBoost) : (Number(prev?.bassBoostDb) || 0);
  let trebleBoostDb = Number.isFinite(Number(trebleBoost)) ? Number(trebleBoost) : (Number(prev?.trebleBoostDb) || 0);
  if (hasB) bassBoostDb = more ? Math.max(bassBoostDb, 10) : Math.max(bassBoostDb, 6);
  if (hasT) trebleBoostDb = more ? Math.max(trebleBoostDb, 8) : Math.max(trebleBoostDb, 5);
  let tempoDelta = /\b(faster|upbeat|energetic|speed up|quicker)\b/i.test(p) ? 16 : (/\b(slower|chill|relax|calm|slow down|downtempo)\b/i.test(p) ? -14 : 0);
  let genreHint = null;
  if (/\b(lofi|lo-fi|chillhop)\b/i.test(p)) genreHint = "Lofi Chill";
  else if (/\b(synthwave|cyberpunk|retro|80s|outrun)\b/i.test(p)) genreHint = "Cyberpunk Synthwave";
  else if (/\b(house|edm|club|dance|techno)\b/i.test(p)) genreHint = "Deep House";
  else if (/\b(piano|ambient|cinematic|peaceful)\b/i.test(p)) genreHint = "Ambient Piano";
  else if (/\b(trap|hip hop|hip-hop|hiphop|rap|808)\b/i.test(p)) genreHint = "Bass Trap";
  else if (/\b(jazz|nu-jazz|funk|soul|groove|rock)\b/i.test(p)) genreHint = "Nu-Jazz Groove";
  return { bassBoostDb, trebleBoostDb, tempoDelta, genreHint };
}

function buildProceduralMusic(prompt, opts = {}) {
  const { previousTrack = null, bassBoost, trebleBoost, variationSeed } = opts;
  const intent = parseMusicIntent(prompt, previousTrack, bassBoost, trebleBoost);
  const seed = Number(variationSeed) || Math.floor(Math.random() * 100000);
  const presets = [
    { title: "Midnight Lofi Tape", genre: "Lofi Chill", bpm: 84, key: "F Minor", drums: "lofi", chords: [[53,56,60,63],[49,53,56,60],[51,55,58,62],[48,51,55,58]], scale: [53,55,56,58,60,61,63,65,68,70] },
    { title: "Neon Grid Runner", genre: "Cyberpunk Synthwave", bpm: 118, key: "D Minor", drums: "four_on_floor", chords: [[50,53,57],[46,50,53],[48,52,55],[45,48,52]], scale: [50,52,53,55,57,58,60,62,65,69] },
    { title: "Velvet Horizon", genre: "Deep House", bpm: 124, key: "A Minor", drums: "four_on_floor", chords: [[57,60,64,67],[53,57,60,64],[55,59,62,65],[52,55,59,62]], scale: [57,59,60,62,64,65,67,69,72,74] },
    { title: "Glass Rain Reverie", genre: "Ambient Piano", bpm: 76, key: "G Major", drums: "ambient", chords: [[55,59,62,66],[52,55,59,62],[48,52,55,59],[50,54,57,60]], scale: [55,57,59,62,64,66,67,71,74,76] },
    { title: "Subwoofer District", genre: "Bass Trap", bpm: 140, key: "C Minor", drums: "trap", chords: [[48,51,55],[44,48,51],[46,50,53],[43,46,50]], scale: [48,50,51,53,55,56,58,60,63,67] },
    { title: "Espresso Boulevard", genre: "Nu-Jazz Groove", bpm: 96, key: "E Minor", drums: "groove", chords: [[52,55,59,62],[57,60,64,67],[54,57,60,64],[59,63,66,69]], scale: [52,54,55,57,59,60,62,64,67,71] }
  ];
  let p = intent.genreHint ? presets.find(x => x.genre === intent.genreHint) : (previousTrack?.genre ? presets.find(x => x.genre === previousTrack.genre) : null);
  if (!p) p = presets[(seed + Math.floor(Math.random() * presets.length)) % presets.length];
  const bpm = Math.max(64, Math.min(168, (Number(previousTrack?.bpm || previousTrack?.tempo) || p.bpm) + intent.tempoDelta));
  const bars = 4, totalBeats = 16, chords = [], melody = [], bass = [];
  for (let i = 0; i < bars; i++) {
    const ch = p.chords[i % p.chords.length]; chords.push({ beat: i * 4, duration: 4, notes: ch });
    const root = ch[0] - 12, bv = intent.bassBoostDb > 0 ? 0.96 : 0.82;
    bass.push({ beat: i * 4, midi: root, duration: 1.5, velocity: bv }, { beat: i * 4 + 2, midi: root + ((i + seed) % 2 === 0 ? 0 : 7), duration: 1.5, velocity: bv * 0.92 });
    if (intent.bassBoostDb >= 8 || p.drums === "trap") bass.push({ beat: i * 4 + 3.25, midi: root, duration: 0.75, velocity: 0.95 });
    for (let s = 0; s < 4; s++) {
      const idx = (seed + i * 3 + s * 2 + Math.floor(Math.random() * 3)) % p.scale.length;
      melody.push({ beat: i * 4 + s + (s % 2 ? 0.5 : 0), midi: p.scale[idx] + 12, duration: s === 3 ? 0.9 : 0.55, velocity: intent.trebleBoostDb > 0 ? 0.86 : 0.72 });
    }
  }
  return { title: previousTrack?.title ? previousTrack.title + " (Remix)" : p.title, genre: p.genre, bpm, tempo: bpm, key: previousTrack?.key || p.key, bars, totalBeats, durationSeconds: Number(((totalBeats * 60) / bpm).toFixed(1)), bassBoostDb: intent.bassBoostDb, trebleBoostDb: intent.trebleBoostDb, chords, melody, bass, drums: p.drums, drumStyle: p.drums };
}

function fmtNum(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toFixed(4) : "0.0000";
}

function normalizeCadSpec(raw, prompt) {
  const spec = raw && typeof raw === "object" ? raw : {};
  const layers = Array.isArray(spec.layers) && spec.layers.length ? spec.layers : ["WALLS", "DIMENSIONS", "ANNOTATIONS"];
  const entities = Array.isArray(spec.entities) && spec.entities.length
    ? spec.entities
    : [
        { type: "RECT", layer: "WALLS", x1: 0, y1: 0, x2: 120, y2: 80 },
        { type: "LINE", layer: "WALLS", x1: 0, y1: 40, x2: 120, y2: 40 },
        { type: "CIRCLE", layer: "DIMENSIONS", cx: 60, cy: 40, r: 15 },
        { type: "TEXT", layer: "ANNOTATIONS", x: 10, y: 88, height: 5, text: String(prompt || "OCTOPINE CAD").slice(0, 40) }
      ];
  return {
    title: spec.title || String(prompt || "CAD Drawing").slice(0, 50),
    units: spec.units || "mm",
    layers,
    entities
  };
}

function layerColor(layer) {
  const l = String(layer || "").toUpperCase();
  if (l.includes("DIM")) return 2;
  if (l.includes("ANN") || l.includes("TEXT")) return 3;
  if (l.includes("CENTER") || l.includes("AXIS")) return 1;
  return 7;
}

function compileStrictR12DXF(spec) {
  const lines = ["0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1009", "0", "ENDSEC"];
  lines.push("0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", String(spec.layers.length));
  for (const l of spec.layers) {
    lines.push("0", "LAYER", "2", String(l).toUpperCase(), "70", "0", "62", String(layerColor(l)), "6", "CONTINUOUS");
  }
  lines.push("0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES");
  for (const e of spec.entities) {
    const layer = String(e.layer || "WALLS").toUpperCase();
    if (e.type === "LINE") {
      lines.push("0", "LINE", "8", layer, "10", fmtNum(e.x1), "20", fmtNum(e.y1), "30", "0.0", "11", fmtNum(e.x2), "21", fmtNum(e.y2), "31", "0.0");
    } else if (e.type === "RECT") {
      const x1 = Number(e.x1 || 0), y1 = Number(e.y1 || 0), x2 = Number(e.x2 || 100), y2 = Number(e.y2 || 100);
      const pts = [[x1, y1, x2, y1], [x2, y1, x2, y2], [x2, y2, x1, y2], [x1, y2, x1, y1]];
      for (const [ax, ay, bx, by] of pts) {
        lines.push("0", "LINE", "8", layer, "10", fmtNum(ax), "20", fmtNum(ay), "30", "0.0", "11", fmtNum(bx), "21", fmtNum(by), "31", "0.0");
      }
    } else if (e.type === "CIRCLE") {
      lines.push("0", "CIRCLE", "8", layer, "10", fmtNum(e.cx), "20", fmtNum(e.cy), "30", "0.0", "40", fmtNum(e.r || 10));
    } else if (e.type === "TEXT") {
      lines.push("0", "TEXT", "8", layer, "10", fmtNum(e.x), "20", fmtNum(e.y), "30", "0.0", "40", fmtNum(e.height || 4), "1", String(e.text || ""));
    }
  }
  lines.push("0", "ENDSEC", "0", "EOF");
  return lines.join("\n");
}

function compileAutoCADScript(spec) {
  const cmds = [`; Octopine CAD Script: ${spec.title}`];
  for (const e of spec.entities) {
    if (e.type === "LINE") cmds.push(`_LINE ${fmtNum(e.x1)},${fmtNum(e.y1)} ${fmtNum(e.x2)},${fmtNum(e.y2)} `);
    else if (e.type === "RECT") cmds.push(`_RECTANG ${fmtNum(e.x1)},${fmtNum(e.y1)} ${fmtNum(e.x2)},${fmtNum(e.y2)}`);
    else if (e.type === "CIRCLE") cmds.push(`_CIRCLE ${fmtNum(e.cx)},${fmtNum(e.cy)} ${fmtNum(e.r || 10)}`);
    else if (e.type === "TEXT") cmds.push(`_TEXT ${fmtNum(e.x)},${fmtNum(e.y)} ${fmtNum(e.height || 4)} 0 ${String(e.text || "")}`);
  }
  cmds.push("_ZOOM _EXTENTS");
  return cmds.join("\n");
}

function compileBlueprintSVG(spec) {
  let minX = 0, minY = 0, maxX = 120, maxY = 100;
  for (const e of spec.entities) {
    if (e.x1 !== undefined) { minX = Math.min(minX, e.x1, e.x2 || e.x1); maxX = Math.max(maxX, e.x1, e.x2 || e.x1); }
    if (e.y1 !== undefined) { minY = Math.min(minY, e.y1, e.y2 || e.y1); maxY = Math.max(maxY, e.y1, e.y2 || e.y1); }
    if (e.cx !== undefined) { minX = Math.min(minX, e.cx - (e.r || 10)); maxX = Math.max(maxX, e.cx + (e.r || 10)); }
    if (e.cy !== undefined) { minY = Math.min(minY, e.cy - (e.r || 10)); maxY = Math.max(maxY, e.cy + (e.r || 10)); }
  }
  const pad = 16;
  const vbX = minX - pad, vbY = minY - pad, vbW = Math.max(40, maxX - minX + pad * 2), vbH = Math.max(40, maxY - minY + pad * 2);
  const shapes = spec.entities.map((e) => {
    const stroke = e.layer === "DIMENSIONS" ? "#38bdf8" : e.layer === "ANNOTATIONS" ? "#fbbf24" : "#e2e8f0";
    if (e.type === "LINE") return `<line x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}" stroke="${stroke}" stroke-width="1.2"/>`;
    if (e.type === "RECT") {
      const x = Math.min(e.x1, e.x2), y = Math.min(e.y1, e.y2), w = Math.abs(e.x2 - e.x1), h = Math.abs(e.y2 - e.y1);
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${stroke}" stroke-width="1.4"/>`;
    }
    if (e.type === "CIRCLE") return `<circle cx="${e.cx}" cy="${e.cy}" r="${e.r || 10}" fill="none" stroke="${stroke}" stroke-width="1.2"/>`;
    if (e.type === "TEXT") return `<text x="${e.x}" y="${e.y}" fill="${stroke}" font-size="${e.height || 4}" font-family="monospace">${String(e.text || "").replace(/[<>&]/g, "")}</text>`;
    return "";
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" style="background:#0b1528;border-radius:10px;width:100%;max-height:360px">${shapes}</svg>`;
}

async function handleChat(request, env) {
  const started = Date.now();
  const body = await request.json();
  const tier = String(body.tier || "balanced").toLowerCase();
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const attachments = Array.isArray(body.attachments) ? body.attachments : [];
  const memory = Array.isArray(body.memory) ? body.memory : [];
  const rules = Array.isArray(body.rules) ? body.rules : [];
  const webSearch = Boolean(body.webSearch);
  const mathMode = body.mathMode !== false;
  const autoLearn = Boolean(body.autoLearn);
  const voiceMode = Boolean(body.voiceMode);

  const lastUserMsg = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const conversational = isSimpleConversational(lastUserMsg) && attachments.length === 0;

  let mathResult = null;
  if (mathMode && lastUserMsg) {
    mathResult = evaluateMath(lastUserMsg);
  }

  let sources = [];
  if (shouldUseWebSearch(lastUserMsg, webSearch)) {
    sources = await searchWeb(lastUserMsg);
  }

  const sysParts = [
    "You are Octopine V3 APEX, a flagship-grade AI assistant.",
    "CORE RESPONSE STANDARDS:",
    "1. Lead directly with the answer or solution. Zero filler, zero robotic disclaimers, zero throat-clearing.",
    "2. ANTI-HALLUCINATION RULE: NEVER pretend to perform an action you did not actually execute. NEVER say 'Playing music...', 'I have generated your image...', 'I have edited your PDF...', or 'Here is your audio...' in plain text. Only discuss real outputs from tools/studios that actually ran, or clearly guide the user to the appropriate studio/mode.",
    "3. For simple or casual questions, reply in a crisp, warm, natural 1-2 sentences.",
    "4. For complex technical, coding, analytical, or academic questions, provide a thorough, concrete, well-structured Markdown response with exact code, formulas, edge cases, and clear step-by-step reasoning.",
    "5. Use proper Markdown headings, fenced code blocks with language tags, and cleanly indented lists.",
    "6. You have built-in native studios for Music, Image, Video, AutoCAD, and PDF/File Editing. Never say \"I don't have the capability to produce or share audio files\" or pretend to edit audio in plain text."
  ];

  if (voiceMode) {
    sysParts.push("VOICE MODE ACTIVE: Respond in natural, conversational spoken English without markdown tables or code fences.");
  }
  if (rules.length > 0) {
    sysParts.push("PINNED USER RULES:\n" + rules.map((r) => `- ${r}`).join("\n"));
  }
  if (memory.length > 0) {
    sysParts.push("USER MEMORY VAULT:\n" + memory.slice(0, 15).map((m) => `- ${m}`).join("\n"));
  }
  if (mathResult) {
    sysParts.push(`VERIFIED DETERMINISTIC CALCULATION: ${mathResult.expression} = ${mathResult.value}`);
  }
  if (sources.length > 0) {
    sysParts.push("LIVE WEB SOURCES:\n" + sources.map((s, idx) => `[${idx + 1}] ${s.title} (${s.url}): ${s.snippet}`).join("\n"));
  }

  const attachmentText = attachments
    .filter((a) => a.textContent)
    .map((a) => `--- Attached File: ${a.name} ---\n${String(a.textContent).slice(0, 12000)}`)
    .join("\n\n");

  const cleanHistory = messages.slice(-12).map((m) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: String(m.content || "")
  }));

  if (attachmentText && cleanHistory.length > 0) {
    cleanHistory[cleanHistory.length - 1].content += `\n\n${attachmentText}`;
  }

  const imageAttachment = attachments.find((a) => a.imageBase64);
  if (imageAttachment) {
    const visionOut = await runVisionAI(env, imageAttachment.imageBase64, lastUserMsg || "Analyze this image in detail.");
    return jsonResponse({
      reply: visionOut,
      think: "",
      modelUsed: MODEL_VISION_PRIMARY,
      sources,
      learnedFacts: [],
      webSearched: sources.length > 0,
      latencyMs: Date.now() - started
    });
  }

  const llmMessages = [{ role: "system", content: sysParts.join("\n\n") }, ...cleanHistory];
  let modelUsed = MODEL_BALANCED;
  let rawOut = "";

  if (tier === "instant" || conversational) {
    modelUsed = MODEL_INSTANT;
    rawOut = await runTextAI(env, MODEL_INSTANT, llmMessages, 512, 0.4);
  } else if (tier === "deep") {
    modelUsed = MODEL_DEEP_PRIMARY;
    try {
      rawOut = await runTextAI(env, MODEL_DEEP_PRIMARY, llmMessages, 2048, 0.3);
    } catch {
      modelUsed = MODEL_DEEP_FALLBACK;
      rawOut = await runTextAI(env, MODEL_DEEP_FALLBACK, llmMessages, 2048, 0.3);
    }
  } else if (tier === "max") {
    modelUsed = MODEL_MAX_PRIMARY;
    try {
      rawOut = await runTextAI(env, MODEL_MAX_PRIMARY, llmMessages, 2048, 0.3);
    } catch {
      modelUsed = MODEL_MAX_FALLBACK;
      rawOut = await runTextAI(env, MODEL_MAX_FALLBACK, llmMessages, 2048, 0.3);
    }
  } else {
    modelUsed = MODEL_BALANCED;
    rawOut = await runTextAI(env, MODEL_BALANCED, llmMessages, 1024, 0.6);
  }

  const { think, clean } = extractThinkAndClean(rawOut);
  let learnedFacts = [];
  if (autoLearn && lastUserMsg.length > 12 && !conversational) {
    const factMatch = lastUserMsg.match(/\b(my name is|i live in|i work as|i prefer|always use|i am a)\s+([^.!?\n]{3,60})/i);
    if (factMatch) learnedFacts.push(factMatch[0].trim());
  }

  return jsonResponse({
    reply: clean || rawOut,
    think,
    modelUsed,
    sources,
    learnedFacts,
    webSearched: sources.length > 0,
    latencyMs: Date.now() - started
  });
}

async function handleAgent(request, env) {
  const started = Date.now();
  const body = await request.json();
  const goal = String(body.goal || body.prompt || "").trim();
  const steps = [];
  steps.push({ step: "Decomposing goal & querying live web sources" });
  const sources = await searchWeb(goal);
  steps.push({ step: `Retrieved ${sources.length} web sources; synthesizing final brief` });

  const sys = "You are Octopine Autonomous Agent. Synthesize a thorough, well-cited, actionable report using the provided web sources. Lead directly with the key findings.";
  const user = `Goal: ${goal}\n\nSources:\n${sources.map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n${s.snippet}`).join("\n\n")}`;
  const raw = await runTextAI(env, MODEL_BALANCED, [{ role: "system", content: sys }, { role: "user", content: user }], 2500, 0.1);
  const { clean } = extractThinkAndClean(raw);
  const replyCandidate = clean || raw;
  const replyNorm = typeof replyCandidate === "string" ? replyCandidate : (replyCandidate?.response ?? replyCandidate?.reply ?? replyCandidate?.text ?? replyCandidate?.choices?.[0]?.message?.content ?? JSON.stringify(replyCandidate, null, 2));
  const safeReply = typeof replyNorm === "string" ? replyNorm : JSON.stringify(replyNorm, null, 2);

  return jsonResponse({
    reply: safeReply,
    steps,
    sources,
    modelUsed: MODEL_BALANCED,
    latencyMs: Date.now() - started
  });
}

async function handleTranscribe(request, env) {
  const body = await request.json();
  const bytes = base64ToUint8Array(body.audioBase64 || "");
  const out = await runTranscribe(env, bytes);
  return jsonResponse(out);
}

async function handleTTS(request, env) {
  const body = await request.json();
  const text = String(body.text || "").slice(0, 1500);
  const speaker = VALID_SPEAKERS.has(body.speaker) ? body.speaker : "asteria";
  const out = await env.AI.run(MODEL_TTS, { text, speaker });
  let bytes;
  if (out instanceof ReadableStream) bytes = await streamToUint8Array(out);
  else if (typeof Response !== "undefined" && out instanceof Response) bytes = new Uint8Array(await out.arrayBuffer());
  else if (out instanceof ArrayBuffer) bytes = new Uint8Array(out);
  else if (ArrayBuffer.isView(out)) bytes = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  else if (out && typeof out.audio === "string") bytes = base64ToUint8Array(out.audio);
  else bytes = new Uint8Array(out || 0);
  return jsonResponse({
    audioBase64: uint8ArrayToBase64(bytes),
    mimeType: "audio/mpeg",
    modelUsed: MODEL_TTS
  });
}

async function handleImage(request, env) {
  const body = await request.json();
  const prompt = String(body.prompt || "A detailed futuristic cityscape at dusk");
  const out = await runImageGen(env, prompt, body.steps || 4, body.model || "");
  return jsonResponse(out);
}

async function handleMusic(request, env) {
  const body = await request.json();
  const prompt = String(body.prompt || "Warm ambient electronic groove").trim();
  const previousTrack = body.previousTrack && typeof body.previousTrack === "object" ? body.previousTrack : null;
  const { bassBoost, trebleBoost } = body;
  const variationSeed = body.variationSeed ?? Date.now();
  const intent = parseMusicIntent(prompt, previousTrack, bassBoost, trebleBoost);
  const sys = `You are a music producer AI. Return ONLY valid JSON (no markdown) with fields: title, genre, bpm (64-168), key, bassBoostDb (0-14), trebleBoostDb (0-12), totalBeats (16), drums ("lofi"|"four_on_floor"|"groove"|"trap"|"ambient"), chords ([{beat,duration,notes}]), melody ([{beat,midi,duration,velocity}]), bass ([{beat,midi,duration,velocity}]). Interpret typos naturally ("base" means "bass"). Evolve previousTrack if provided. Detected EQ intent: bassBoostDb=${intent.bassBoostDb}, trebleBoostDb=${intent.trebleBoostDb}, tempoDelta=${intent.tempoDelta}, genreHint=${intent.genreHint || "any"}.`;
  const usr = previousTrack ? `Prompt: ${prompt}\nPrevious track: ${JSON.stringify({ title: previousTrack.title, genre: previousTrack.genre, bpm: previousTrack.bpm || previousTrack.tempo, key: previousTrack.key, bassBoostDb: previousTrack.bassBoostDb || 0, trebleBoostDb: previousTrack.trebleBoostDb || 0 })}\nSeed: ${variationSeed}` : `Prompt: ${prompt}\nSeed: ${variationSeed}`;
  let score = null;
  try {
    const raw = await runTextAI(env, MODEL_BALANCED, [{ role: "system", content: sys }, { role: "user", content: usr }], 1600, 0.85);
    const p = extractJsonObject(raw);
    if (p && Array.isArray(p.chords) && Array.isArray(p.melody) && p.chords.length > 0) {
      const bpm = Math.max(64, Math.min(168, Number(p.bpm || p.tempo) || 100));
      const totalBeats = Number(p.totalBeats) || ((Number(p.bars) || 4) * 4);
      const drums = String(p.drums || p.drumStyle || "groove");
      score = { ...p, bpm, tempo: bpm, totalBeats, bars: Math.max(1, Math.round(totalBeats / 4)), durationSeconds: Number(((totalBeats * 60) / bpm).toFixed(1)), bassBoostDb: Math.max(intent.bassBoostDb, Number(p.bassBoostDb) || 0), trebleBoostDb: Math.max(intent.trebleBoostDb, Number(p.trebleBoostDb) || 0), drums, drumStyle: drums };
    }
  } catch {}
  if (!score) score = buildProceduralMusic(prompt, { previousTrack, bassBoost, trebleBoost, variationSeed });
  return jsonResponse({ score, modelUsed: MODEL_BALANCED });
}

async function handleVideoPlan(request, env) {
  const body = await request.json();
  const prompt = String(body.prompt || "Futuristic neon city flythrough");
  const sys = `Output ONLY valid JSON for a 4-scene animated storyboard video:
{
  "title": "string",
  "fps": 24,
  "scenes": [
    {"duration": 2.5, "bgTop": "#0b1120", "bgBottom": "#1e293b", "accent": "#38bdf8", "title": "Scene 1", "subtitle": "caption", "motion": "zoom" | "pan" | "particles" | "waves"}
  ]
}`;
  let plan = null;
  try {
    const raw = await runTextAI(env, MODEL_BALANCED, [{ role: "system", content: sys }, { role: "user", content: prompt }], 1000, 0.3);
    const parsed = extractJsonObject(raw);
    if (parsed && Array.isArray(parsed.scenes) && parsed.scenes.length) plan = parsed;
  } catch {}
  if (!plan) {
    plan = {
      title: prompt.slice(0, 48),
      fps: 24,
      scenes: [
        { duration: 2.5, bgTop: "#090d16", bgBottom: "#1e1b4b", accent: "#38bdf8", title: prompt.slice(0, 36), subtitle: "Opening Sequence", motion: "particles" },
        { duration: 2.5, bgTop: "#0f172a", bgBottom: "#064e3b", accent: "#34d399", title: "Dynamic Motion", subtitle: "Octopine Video Studio", motion: "waves" },
        { duration: 2.5, bgTop: "#1e1b4b", bgBottom: "#31102f", accent: "#f472b6", title: "Finale", subtitle: "Rendered in WebM", motion: "zoom" }
      ]
    };
  }
  return jsonResponse({ plan, modelUsed: MODEL_BALANCED });
}

async function handleCad(request, env) {
  const body = await request.json();
  const prompt = String(body.prompt || "Floor plan 120x80mm");
  const sys = `Output ONLY valid JSON for a 2D CAD drawing:
{
  "title": "string",
  "units": "mm",
  "layers": ["WALLS", "DIMENSIONS", "ANNOTATIONS"],
  "entities": [
    {"type": "RECT", "layer": "WALLS", "x1": 0, "y1": 0, "x2": 120, "y2": 80},
    {"type": "LINE", "layer": "WALLS", "x1": 0, "y1": 40, x2: 120, "y2": 40},
    {"type": "CIRCLE", "layer": "DIMENSIONS", "cx": 60, "cy": 40, "r": 12},
    {"type": "TEXT", "layer": "ANNOTATIONS", "x": 10, "y": 86, "height": 5, "text": "TITLE"}
  ]
}`;
  let rawSpec = null;
  try {
    const raw = await runTextAI(env, MODEL_BALANCED, [{ role: "system", content: sys }, { role: "user", content: prompt }], 1500, 0.2);
    rawSpec = extractJsonObject(raw);
  } catch {}
  const spec = normalizeCadSpec(rawSpec, prompt);
  return jsonResponse({
    dxf: compileStrictR12DXF(spec),
    scr: compileAutoCADScript(spec),
    svg: compileBlueprintSVG(spec),
    spec,
    modelUsed: MODEL_BALANCED
  });
}

async function handleEditPlan(request, env) {
  const body = await request.json();
  const prompt = String(body.prompt || "").trim();
  const fileName = String(body.fileName || "file");
  const fileType = String(body.fileType || "pdf");
  const pageCount = Number(body.pageCount || 1);
  const textPreview = String(body.textPreview || "").slice(0, 3000);
  const columns = Array.isArray(body.columns) ? body.columns : [];
  const sampleRows = Array.isArray(body.sampleRows) ? body.sampleRows.slice(0, 8) : [];

  const sys = `You are Octopine File Edit Planner. Convert the user's natural language edit instruction into a strict JSON execution plan.
Output ONLY valid JSON with this exact structure:
{
  "summary": "Brief description of operations to apply",
  "operations": [
    // Supported PDF ops:
    // {"op": "header", "text": "..."}
    // {"op": "footer", "text": "...", "pageNumbers": true}
    // {"op": "watermark", "text": "CONFIDENTIAL", "opacity": 0.22, "size": 48}
    // {"op": "text", "page": 1, "text": "...", "x": 50, "y": 700, "size": 12}
    // {"op": "rotate", "degrees": 90, "pages": "all"}
    // {"op": "extract_pages", "pages": "1-3"}
    // {"op": "delete_pages", "pages": "2"}
    // Supported Image ops:
    // {"op": "resize", "width": 1200, "height": 800}
    // {"op": "rotate", "degrees": 90}
    // {"op": "flip_h"} | {"op": "flip_v"}
    // {"op": "filter", "brightness": 110, "contrast": 115, "saturate": 100, "grayscale": false, "blur": 0}
    // {"op": "watermark", "text": "..."}
    // {"op": "convert", "format": "image/png" | "image/jpeg" | "image/webp"}
    // Supported Spreadsheet ops:
    // {"op": "sort", "column": "ColName", "direction": "asc" | "desc"}
    // {"op": "filter_rows", "column": "ColName", "contains": "value"}
    // {"op": "replace", "column": "ColName", "find": "old", "replace": "new"}
    // {"op": "export", "format": "xlsx" | "csv"}
    // Supported Audio ops:
    // {"op": "trim", "start": 0, "end": 10}
    // {"op": "gain", "gain": 1.5}
    // {"op": "fade", "fadeIn": 1.0, "fadeOut": 1.0}
  ]
}`;

  const userMsg = `File: ${fileName} (type: ${fileType}, pages: ${pageCount})\n${columns.length ? `Columns: ${columns.join(", ")}\nSample rows: ${JSON.stringify(sampleRows)}\n` : ""}${textPreview ? `Content preview:\n${textPreview}\n` : ""}\nUser instruction: ${prompt}`;
  const raw = await runTextAI(env, MODEL_BALANCED, [{ role: "system", content: sys }, { role: "user", content: userMsg }], 1200, 0.15);
  const parsed = extractJsonObject(raw) || { summary: "No structured operations parsed", operations: [] };
  return jsonResponse({
    operations: Array.isArray(parsed.operations) ? parsed.operations : [],
    summary: parsed.summary || "Prepared edit plan",
    modelUsed: MODEL_BALANCED
  });
}

async function handleFileEdit(request, env) {
  const body = await request.json();
  const prompt = String(body.prompt || "").trim();
  const fileName = String(body.fileName || "document.txt");
  const fileContent = String(body.fileContent || "").slice(0, 24000);
  const ext = fileName.includes(".") ? fileName.split(".").pop().toLowerCase() : "txt";

  const sys = `You are Octopine Universal File Editor.
Perform the requested edit accurately on the provided file (${fileName}, .${ext}).
Return ONLY the complete updated file content without markdown fences or commentary, preserving valid syntax for .${ext} files.`;
  const raw = await runTextAI(env, MODEL_BALANCED, [
    { role: "system", content: sys },
    { role: "user", content: `Instruction: ${prompt}\n\nOriginal file (${fileName}):\n${fileContent}` }
  ], 3500, 0.2);

  let editedContent = extractThinkAndClean(raw).clean || raw;
  const fenced = editedContent.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)```$/);
  if (fenced) editedContent = fenced[1];

  return jsonResponse({
    result: `Edited ${fileName} successfully.`,
    editedContent,
    modelUsed: MODEL_BALANCED
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === "/api/health") {
        return jsonResponse({ ok: true, version: "3.1.0-apex" });
      }
      if (path === "/api/chat" && request.method === "POST") return await handleChat(request, env);
      if (path === "/api/agent" && request.method === "POST") return await handleAgent(request, env);
      if (path === "/api/transcribe" && request.method === "POST") return await handleTranscribe(request, env);
      if (path === "/api/tts" && request.method === "POST") return await handleTTS(request, env);
      if (path === "/api/image" && request.method === "POST") return await handleImage(request, env);
      if (path === "/api/music" && request.method === "POST") return await handleMusic(request, env);
      if (path === "/api/video-plan" && request.method === "POST") return await handleVideoPlan(request, env);
      if (path === "/api/cad" && request.method === "POST") return await handleCad(request, env);
      if (path === "/api/edit-plan" && request.method === "POST") return await handleEditPlan(request, env);
      if (path === "/api/file-edit" && request.method === "POST") return await handleFileEdit(request, env);
    } catch (err) {
      return jsonResponse({ error: err?.message || String(err) }, 500);
    }

    return env.ASSETS.fetch(request);
  }
};
