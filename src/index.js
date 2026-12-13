const MODEL_INSTANT = "@cf/meta/llama-3.1-8b-instruct";
const MODEL_BALANCED = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MODEL_DEEP_PRIMARY = "@cf/qwen/qwq-32b";
const MODEL_DEEP_FALLBACK = "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b";
const MODEL_MAX_PRIMARY = "@cf/deepseek-ai/deepseek-r1-distill-qwen-32b";
const MODEL_MAX_FALLBACK = "@cf/qwen/qwq-32b";
const MODEL_VISION_PRIMARY = "@cf/meta/llama-4-scout-17b-16e-instruct";
const MODEL_VISION_FALLBACK = "@cf/llava-hf/llava-1.5-7b-hf";
const MODEL_IMAGE_PRIMARY = "@cf/black-forest-labs/flux-1-schnell";
const MODEL_IMAGE_FALLBACK = "@cf/stabilityai/stable-diffusion-xl-base-1.0";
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
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS
    }
  });
}

function base64ToUint8Array(base64) {
  const cleaned = String(base64 || "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  const binary = atob(cleaned);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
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
    chunks.push(value);
    total += value.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

function isSimpleConversational(text) {
  const raw = String(text || "").trim().toLowerCase();
  if (!raw) return true;
  const normalized = raw.replace(/[^\w\s']/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return true;

  const exactGreetings = new Set([
    "hi", "hii", "hiii", "hello", "hey", "heyy", "yo", "hola", "namaste", "sup",
    "whats up", "what's up", "wyd", "how are you", "how r u", "how are u",
    "how do you do", "how's it going", "hows it going", "good morning",
    "good afternoon", "good evening", "good night", "gn", "gm",
    "who are you", "what are you", "what is your name", "whats your name",
    "thanks", "thank you", "thx", "ty", "tysm", "ok", "okay", "k", "kk",
    "cool", "nice", "great", "awesome", "bye", "goodbye", "cya", "see ya",
    "lol", "haha", "hehe", "wow", "hmm", "yes", "no", "maybe", "sure"
  ]);
  if (exactGreetings.has(normalized)) return true;

  if (/^(hi|hello|hey|yo|namaste|good morning|good evening|good afternoon)\b.{0,18}$/i.test(normalized)) {
    return true;
  }
  if (/^(how (are|r) (you|u|ya)|what'?s up|who are you|thank you|thanks)\b.{0,15}$/i.test(normalized)) {
    return true;
  }

  const factualTriggers = /\b(capital|population|weather|price|cost|news|latest|current|today|year|when|where|who is|who was|what is|what are|define|explain|calculate|solve|compare|difference|convert|how to|how many|how much|why does|why is|code|python|javascript|sql|api|history|recipe|stock)\b/i;
  if (factualTriggers.test(normalized)) return false;

  const words = normalized.split(" ").filter(Boolean);
  if (words.length < 4 && !raw.includes("?")) return true;
  if (words.length <= 3 && /^(how|hi|hey|yo|what|who)\b/i.test(normalized)) return true;
  return false;
}

function evaluateMath(input) {
  const raw = String(input || "").trim();
  if (!raw) return null;

  let expr = raw;
  const match = raw.match(/(?:calculate|compute|evaluate|solve|what is|=)\s*([0-9+\-*/^%().,\s]+(?:sqrt|sin|cos|tan|log|ln|abs|pi|e)?[0-9+\-*/^%().,\s]*)/i);
  if (match && match[1]) {
    expr = match[1];
  } else if (!/^[0-9+\-*/^%().,\s\w]+$/.test(expr) || !/[+\-*/^%]/.test(expr)) {
    return null;
  }

  expr = expr.replace(/(\d),(\d{3})/g, "$1$2");
  expr = expr.replace(/\bpi\b/gi, String(Math.PI));
  expr = expr.replace(/\be\b/g, String(Math.E));
  expr = expr.replace(/\^/g, "**");

  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = "";
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        num += expr[i++];
      }
      const val = Number(num);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: "num", value: val });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = "";
      while (i < expr.length && /[a-zA-Z]/.test(expr[i])) {
        id += expr[i++];
      }
      const lower = id.toLowerCase();
      if (["sqrt", "sin", "cos", "tan", "log", "ln", "abs"].includes(lower)) {
        tokens.push({ type: "fn", value: lower });
        continue;
      }
      return null;
    }
    if (ch === "*" && expr[i + 1] === "*") {
      tokens.push({ type: "op", value: "^" });
      i += 2;
      continue;
    }
    if ("+-*/%()".includes(ch)) {
      tokens.push({ type: ch === "(" || ch === ")" ? ch : "op", value: ch });
      i++;
      continue;
    }
    return null;
  }

  if (tokens.length === 0) return null;
  let pos = 0;

  function peek() {
    return tokens[pos];
  }
  function consume() {
    return tokens[pos++];
  }

  function parseExpression() {
    let left = parseTerm();
    while (peek() && peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek() && peek().type === "op" && (peek().value === "*" || peek().value === "/" || peek().value === "%")) {
      const op = consume().value;
      const right = parsePower();
      if (op === "*") left *= right;
      else if (op === "/") {
        if (right === 0) throw new Error("Division by zero");
        left /= right;
      } else left %= right;
    }
    return left;
  }

  function parsePower() {
    const base = parseUnary();
    if (peek() && peek().type === "op" && peek().value === "^") {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary() {
    if (peek() && peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const val = parseUnary();
      return op === "-" ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error("Unexpected end");
    if (tok.type === "num") {
      consume();
      return tok.value;
    }
    if (tok.type === "fn") {
      const fn = consume().value;
      if (!peek() || peek().type !== "(") throw new Error("Expected (");
      consume();
      const arg = parseExpression();
      if (!peek() || peek().type !== ")") throw new Error("Expected )");
      consume();
      if (fn === "sqrt") return Math.sqrt(arg);
      if (fn === "sin") return Math.sin(arg);
      if (fn === "cos") return Math.cos(arg);
      if (fn === "tan") return Math.tan(arg);
      if (fn === "log") return Math.log10(arg);
      if (fn === "ln") return Math.log(arg);
      if (fn === "abs") return Math.abs(arg);
    }
    if (tok.type === "(") {
      consume();
      const val = parseExpression();
      if (!peek() || peek().type !== ")") throw new Error("Expected )");
      consume();
      return val;
    }
    throw new Error("Invalid token");
  }

  try {
    const result = parseExpression();
    if (pos !== tokens.length || !Number.isFinite(result)) return null;
    const formatted = Number.isInteger(result) ? result.toLocaleString("en-US") : Number(result.toPrecision(12)).toString();
    return { expression: raw, result, formatted };
  } catch {
    return null;
  }
}

async function searchWeb(query) {
  const q = String(query || "").trim();
  if (!q) return [];
  const sources = [];
  try {
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`;
    const ddgRes = await fetch(ddgUrl, { headers: { "User-Agent": "OctopineAI/3.0" } });
    if (ddgRes.ok) {
      const ddg = await ddgRes.json();
      if (ddg.AbstractText) {
        sources.push({
          title: ddg.Heading || "DuckDuckGo Summary",
          url: ddg.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
          snippet: ddg.AbstractText
        });
      }
      if (Array.isArray(ddg.RelatedTopics)) {
        for (const t of ddg.RelatedTopics.slice(0, 3)) {
          if (t && t.Text && t.FirstURL) {
            sources.push({ title: t.Text.slice(0, 60), url: t.FirstURL, snippet: t.Text });
          }
        }
      }
    }
  } catch {}

  try {
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&srlimit=3`;
    const wikiRes = await fetch(wikiUrl, { headers: { "User-Agent": "OctopineAI/3.0" } });
    if (wikiRes.ok) {
      const w = await wikiRes.json();
      const hits = w?.query?.search || [];
      for (const h of hits) {
        const cleanSnippet = String(h.snippet || "").replace(/<[^>]+>/g, "");
        sources.push({
          title: h.title,
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, "_"))}`,
          snippet: cleanSnippet
        });
      }
    }
  } catch {}

  return sources.slice(0, 5);
}

async function fetchWebpage(url) {
  const cleanUrl = String(url || "").trim();
  if (!/^https:\/\/[^\s]+$/i.test(cleanUrl)) {
    throw new Error("Only valid https:// URLs are supported.");
  }
  const res = await fetch(cleanUrl, {
    headers: { "User-Agent": "OctopineAI/3.0" }
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${cleanUrl}`);
  }
  const html = await res.text();
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  return stripped.slice(0, 4000);
}

function extractThinkAndClean(rawText) {
  const text = (rawText && typeof rawText === "object") ? JSON.stringify(rawText) : String(rawText || "");
  const thinkMatches = [];
  const cleaned = text.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
    if (inner && inner.trim()) thinkMatches.push(inner.trim());
    return "";
  }).trim();
  return {
    text: cleaned || text.trim(),
    reasoning: thinkMatches.join("\n\n")
  };
}

async function runTextAI(env, model, messages, maxTokens = 2048, temperature = 0.5) {
  const res = await env.AI.run(model, {
    messages,
    max_tokens: maxTokens,
    temperature
  });
  const raw = res?.response ?? res?.choices?.[0]?.message?.content ?? "";
  return extractThinkAndClean(raw);
}

async function runVisionAI(env, prompt, imageDataUrl) {
  const userText = prompt || "Describe and analyze this image in detail.";
  try {
    const res = await env.AI.run(MODEL_VISION_PRIMARY, {
      messages: [
        {
          role: "system",
          content: "You are Octopine, a sharp multimodal AI. Analyze the provided image accurately, concisely, and helpfully. Never claim you cannot see an image when one is provided."
        },
        {
          role: "user",
          content: [
            { type: "text", text: userText },
            { type: "image_url", image_url: { url: imageDataUrl } }
          ]
        }
      ],
      max_tokens: 1536,
      temperature: 0.35
    });
    const raw = String(res?.response ?? res?.choices?.[0]?.message?.content ?? "").trim();
    if (raw && !/cannot see|unable to view|no image provided|don't see an image/i.test(raw)) {
      return { text: raw, modelUsed: MODEL_VISION_PRIMARY };
    }
  } catch {}

  const bytes = base64ToUint8Array(imageDataUrl);
  const llavaRes = await env.AI.run(MODEL_VISION_FALLBACK, {
    prompt: userText,
    image: Array.from(bytes),
    max_tokens: 1024
  });
  const fallbackText = String(llavaRes?.description ?? llavaRes?.response ?? "").trim();
  if (!fallbackText) {
    throw new Error("Vision models returned an empty response.");
  }
  return { text: fallbackText, modelUsed: MODEL_VISION_FALLBACK };
}

async function runImageGen(env, prompt, steps = 4) {
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanPrompt) throw new Error("Image prompt is required.");

  try {
    const res = await env.AI.run(MODEL_IMAGE_PRIMARY, {
      prompt: cleanPrompt,
      steps: Math.min(8, Math.max(1, Number(steps) || 4))
    });
    if (res && typeof res.image === "string" && res.image.length > 50) {
      return {
        dataUrl: `data:image/jpeg;base64,${res.image}`,
        modelUsed: MODEL_IMAGE_PRIMARY
      };
    }
    if (res instanceof Uint8Array || res instanceof ArrayBuffer) {
      const bytes = res instanceof Uint8Array ? res : new Uint8Array(res);
      return {
        dataUrl: `data:image/png;base64,${uint8ArrayToBase64(bytes)}`,
        modelUsed: MODEL_IMAGE_PRIMARY
      };
    }
    if (res && typeof res.getReader === "function") {
      const bytes = await streamToUint8Array(res);
      return {
        dataUrl: `data:image/png;base64,${uint8ArrayToBase64(bytes)}`,
        modelUsed: MODEL_IMAGE_PRIMARY
      };
    }
  } catch (primaryErr) {
    try {
      const sdRes = await env.AI.run(MODEL_IMAGE_FALLBACK, {
        prompt: cleanPrompt
      });
      if (sdRes instanceof Uint8Array || sdRes instanceof ArrayBuffer) {
        const bytes = sdRes instanceof Uint8Array ? sdRes : new Uint8Array(sdRes);
        return {
          dataUrl: `data:image/png;base64,${uint8ArrayToBase64(bytes)}`,
          modelUsed: MODEL_IMAGE_FALLBACK
        };
      }
      if (sdRes && typeof sdRes.getReader === "function") {
        const bytes = await streamToUint8Array(sdRes);
        return {
          dataUrl: `data:image/png;base64,${uint8ArrayToBase64(bytes)}`,
          modelUsed: MODEL_IMAGE_FALLBACK
        };
      }
      if (sdRes && typeof sdRes.image === "string") {
        return {
          dataUrl: `data:image/png;base64,${sdRes.image}`,
          modelUsed: MODEL_IMAGE_FALLBACK
        };
      }
    } catch (fallbackErr) {
      throw new Error(`Image generation failed: ${primaryErr.message}; fallback: ${fallbackErr.message}`);
    }
  }
  throw new Error("Image generation returned an unsupported payload.");
}

async function runTranscribe(env, audioBase64) {
  const cleanB64 = String(audioBase64 || "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!cleanB64) throw new Error("No audio data provided.");

  try {
    const res = await env.AI.run(MODEL_WHISPER_PRIMARY, {
      audio: cleanB64,
      vad_filter: true
    });
    const text = String(res?.text ?? "").trim();
    if (text) {
      return { text, modelUsed: MODEL_WHISPER_PRIMARY };
    }
  } catch {}

  const bytes = base64ToUint8Array(cleanB64);
  const fallbackRes = await env.AI.run(MODEL_WHISPER_FALLBACK, {
    audio: Array.from(bytes)
  });
  const text = String(fallbackRes?.text ?? "").trim();
  return { text, modelUsed: MODEL_WHISPER_FALLBACK };
}

function extractJsonObject(raw) {
  if (raw && typeof raw === "object") return raw;
  const str = String(raw || "").trim();
  const fenced = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : str;
  const first = candidate.indexOf("{");
  const last = candidate.lastIndexOf("}");
  if (first === -1 || last === -1 || last <= first) {
    throw new Error("No JSON object found");
  }
  return JSON.parse(candidate.slice(first, last + 1));
}

function buildProceduralMusic(prompt) {
  const lower = String(prompt || "").toLowerCase();
  const isMinor = /minor|dark|sad|synthwave|epic|cyber|cinematic|ambient/.test(lower);
  const bpm = /fast|upbeat|synthwave|edm|techno|dance/.test(lower) ? 124 : /chill|lofi|ambient|calm/.test(lower) ? 84 : 108;
  const root = isMinor ? 60 : 62;
  const scale = isMinor ? [0, 2, 3, 5, 7, 8, 10, 12] : [0, 2, 4, 5, 7, 9, 11, 12];
  const prog = isMinor ? [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -2, 2]] : [[0, 4, 7], [-5, -1, 2], [-3, 0, 4], [-7, -3, 0]];
  const chords = prog.map((offsets, idx) => ({
    beat: idx * 4,
    duration: 4,
    notes: offsets.map((o) => root - 12 + o)
  }));
  const melody = [];
  const bass = [];
  const drums = [];
  for (let b = 0; b < 16; b++) {
    const chord = prog[Math.floor(b / 4) % prog.length];
    bass.push({ beat: b, duration: 0.75, note: root - 24 + chord[0], velocity: 0.85 });
    const deg = scale[(b * 3 + (b % 2)) % scale.length];
    melody.push({ beat: b, duration: 0.5, note: root + deg, velocity: 0.8 });
    if (b % 2 === 1) {
      melody.push({ beat: b + 0.5, duration: 0.5, note: root + scale[(b + 2) % scale.length], velocity: 0.68 });
    }
    if (b % 2 === 0) drums.push({ beat: b, type: "kick", velocity: 0.9 });
    if (b % 2 === 1) drums.push({ beat: b, type: "snare", velocity: 0.75 });
    drums.push({ beat: b, type: "hihat", velocity: 0.45 });
    drums.push({ beat: b + 0.5, type: "hihat", velocity: 0.35 });
  }
  return {
    title: prompt ? prompt.slice(0, 48) : "Octopine Original",
    genre: isMinor ? "Synthwave / Electronic" : "Melodic Studio",
    bpm,
    key: isMinor ? "C Minor" : "D Major",
    totalBeats: 16,
    chords,
    melody,
    bass,
    drums
  };
}

async function generateMusicScore(env, prompt) {
  try {
    const sys = `You are a professional music composer. Return ONLY valid JSON (no markdown, no explanation) with keys:
"title" (string), "genre" (string), "bpm" (number 70-150), "key" (string), "totalBeats" (16),
"chords" (array of { "beat": number, "duration": number, "notes": [midi integers 48-72] }),
"melody" (array of 16-28 objects { "beat": number, "duration": number, "note": midi 60-84, "velocity": 0.4-0.95 }),
"bass" (array of 12-16 objects { "beat": number, "duration": number, "note": midi 36-52, "velocity": 0.5-0.95 }),
"drums" (array of { "beat": number, "type": "kick"|"snare"|"hihat", "velocity": 0.3-0.95 }).`;
    const aiRes = await runTextAI(env, MODEL_BALANCED, [
      { role: "system", content: sys },
      { role: "user", content: `Compose a rich musical piece for: ${prompt}` }
    ], 1800, 0.6);
    const parsed = extractJsonObject(aiRes.text);
    if (Array.isArray(parsed.melody) && parsed.melody.length > 4 && Array.isArray(parsed.chords)) {
      parsed.bpm = Math.min(160, Math.max(60, Number(parsed.bpm) || 110));
      parsed.totalBeats = Math.min(32, Math.max(8, Number(parsed.totalBeats) || 16));
      return parsed;
    }
  } catch {}
  return buildProceduralMusic(prompt);
}

function fmtNum(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toFixed(4) : "0.0000";
}

function normalizeCadSpec(rawSpec, prompt) {
  const entities = [];
  const rawList = Array.isArray(rawSpec?.entities) ? rawSpec.entities : [];

  for (const e of rawList) {
    if (!e || typeof e !== "object") continue;
    const type = String(e.type || "").toUpperCase();
    const layer = ["GEOMETRY", "CENTER", "DIMENSIONS", "TEXT"].includes(String(e.layer || "").toUpperCase())
      ? String(e.layer).toUpperCase()
      : "GEOMETRY";

    if (type === "LINE") {
      const x1 = Number(e.x1), y1 = Number(e.y1), x2 = Number(e.x2), y2 = Number(e.y2);
      if ([x1, y1, x2, y2].every(Number.isFinite)) {
        entities.push({ type: "LINE", layer, x1, y1, x2, y2 });
      }
    } else if (type === "RECT") {
      const x = Number(e.x ?? 0), y = Number(e.y ?? 0), w = Number(e.w ?? e.width ?? 100), h = Number(e.h ?? e.height ?? 100);
      if ([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0) {
        entities.push({ type: "LINE", layer, x1: x, y1: y, x2: x + w, y2: y });
        entities.push({ type: "LINE", layer, x1: x + w, y1: y, x2: x + w, y2: y + h });
        entities.push({ type: "LINE", layer, x1: x + w, y1: y + h, x2: x, y2: y + h });
        entities.push({ type: "LINE", layer, x1: x, y1: y + h, x2: x, y2: y });
      }
    } else if (type === "POLYLINE" && Array.isArray(e.points)) {
      for (let i = 0; i < e.points.length - 1; i++) {
        const p1 = e.points[i], p2 = e.points[i + 1];
        if (p1 && p2 && Number.isFinite(Number(p1.x)) && Number.isFinite(Number(p1.y)) && Number.isFinite(Number(p2.x)) && Number.isFinite(Number(p2.y))) {
          entities.push({ type: "LINE", layer, x1: Number(p1.x), y1: Number(p1.y), x2: Number(p2.x), y2: Number(p2.y) });
        }
      }
    } else if (type === "CIRCLE") {
      const cx = Number(e.cx ?? e.x ?? 0), cy = Number(e.cy ?? e.y ?? 0), r = Number(e.r ?? e.radius ?? 10);
      if ([cx, cy, r].every(Number.isFinite) && r > 0) {
        entities.push({ type: "CIRCLE", layer, cx, cy, r });
      }
    } else if (type === "ARC") {
      const cx = Number(e.cx ?? 0), cy = Number(e.cy ?? 0), r = Number(e.r ?? 10);
      const startAngle = Number(e.startAngle ?? 0), endAngle = Number(e.endAngle ?? 180);
      if ([cx, cy, r, startAngle, endAngle].every(Number.isFinite) && r > 0) {
        entities.push({ type: "ARC", layer, cx, cy, r, startAngle, endAngle });
      }
    } else if (type === "TEXT") {
      const x = Number(e.x ?? 0), y = Number(e.y ?? 0), height = Math.max(2, Number(e.height ?? 5));
      const text = String(e.text || "").replace(/[\r\n]+/g, " ").trim();
      if (Number.isFinite(x) && Number.isFinite(y) && text) {
        entities.push({ type: "TEXT", layer: "TEXT", x, y, height, text });
      }
    }
  }

  if (entities.length === 0) {
    entities.push(
      { type: "LINE", layer: "GEOMETRY", x1: 0, y1: 0, x2: 150, y2: 0 },
      { type: "LINE", layer: "GEOMETRY", x1: 150, y1: 0, x2: 150, y2: 100 },
      { type: "LINE", layer: "GEOMETRY", x1: 150, y1: 100, x2: 0, y2: 100 },
      { type: "LINE", layer: "GEOMETRY", x1: 0, y1: 100, x2: 0, y2: 0 },
      { type: "CIRCLE", layer: "GEOMETRY", cx: 75, cy: 50, r: 17.5 },
      { type: "CIRCLE", layer: "GEOMETRY", cx: 15, cy: 15, r: 4 },
      { type: "CIRCLE", layer: "GEOMETRY", cx: 135, cy: 15, r: 4 },
      { type: "CIRCLE", layer: "GEOMETRY", cx: 15, cy: 85, r: 4 },
      { type: "CIRCLE", layer: "GEOMETRY", cx: 135, cy: 85, r: 4 },
      { type: "TEXT", layer: "TEXT", x: 10, y: -12, height: 5, text: "150mm x 100mm PLATE" }
    );
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const e of entities) {
    if (e.type === "LINE") {
      minX = Math.min(minX, e.x1, e.x2);
      minY = Math.min(minY, e.y1, e.y2);
      maxX = Math.max(maxX, e.x1, e.x2);
      maxY = Math.max(maxY, e.y1, e.y2);
    } else if (e.type === "CIRCLE" || e.type === "ARC") {
      minX = Math.min(minX, e.cx - e.r);
      minY = Math.min(minY, e.cy - e.r);
      maxX = Math.max(maxX, e.cx + e.r);
      maxY = Math.max(maxY, e.cy + e.r);
    } else if (e.type === "TEXT") {
      minX = Math.min(minX, e.x);
      minY = Math.min(minY, e.y);
      maxX = Math.max(maxX, e.x + e.text.length * e.height * 0.7);
      maxY = Math.max(maxY, e.y + e.height);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 150; maxY = 100;
  }

  return {
    title: String(rawSpec?.title || prompt || "Octopine CAD Blueprint").slice(0, 64),
    units: "mm",
    bounds: { minX, minY, maxX, maxY },
    entities
  };
}

function compileStrictR12DXF(spec) {
  const lines = [];
  const push = (...items) => {
    for (const item of items) lines.push(String(item));
  };

  push(
    "0", "SECTION",
    "2", "HEADER",
    "9", "$ACADVER", "1", "AC1009",
    "9", "$INSUNITS", "70", "4",
    "9", "$EXTMIN", "10", fmtNum(spec.bounds.minX), "20", fmtNum(spec.bounds.minY), "30", "0.0000",
    "9", "$EXTMAX", "10", fmtNum(spec.bounds.maxX), "20", fmtNum(spec.bounds.maxY), "30", "0.0000",
    "0", "ENDSEC"
  );

  push(
    "0", "SECTION",
    "2", "TABLES",
    "0", "TABLE", "2", "LTYPE", "70", "2",
    "0", "LTYPE", "2", "CONTINUOUS", "70", "0", "3", "Solid line", "72", "65", "73", "0", "40", "0.0",
    "0", "LTYPE", "2", "DASHED", "70", "0", "3", "Dashed __ __ __", "72", "65", "73", "2", "40", "6.0", "49", "4.0", "49", "-2.0",
    "0", "ENDTAB",
    "0", "TABLE", "2", "LAYER", "70", "5",
    "0", "LAYER", "2", "0", "70", "0", "62", "7", "6", "CONTINUOUS",
    "0", "LAYER", "2", "GEOMETRY", "70", "0", "62", "4", "6", "CONTINUOUS",
    "0", "LAYER", "2", "CENTER", "70", "0", "62", "1", "6", "DASHED",
    "0", "LAYER", "2", "DIMENSIONS", "70", "0", "62", "2", "6", "CONTINUOUS",
    "0", "LAYER", "2", "TEXT", "70", "0", "62", "3", "6", "CONTINUOUS",
    "0", "ENDTAB",
    "0", "TABLE", "2", "STYLE", "70", "1",
    "0", "STYLE", "2", "STANDARD", "70", "0", "40", "0.0", "41", "1.0", "50", "0.0", "71", "0", "42", "2.5", "3", "txt", "4", "",
    "0", "ENDTAB",
    "0", "ENDSEC"
  );

  push("0", "SECTION", "2", "BLOCKS", "0", "ENDSEC");

  push("0", "SECTION", "2", "ENTITIES");
  for (const e of spec.entities) {
    if (e.type === "LINE") {
      push(
        "0", "LINE",
        "8", e.layer,
        "10", fmtNum(e.x1), "20", fmtNum(e.y1), "30", "0.0000",
        "11", fmtNum(e.x2), "21", fmtNum(e.y2), "31", "0.0000"
      );
    } else if (e.type === "CIRCLE") {
      push(
        "0", "CIRCLE",
        "8", e.layer,
        "10", fmtNum(e.cx), "20", fmtNum(e.cy), "30", "0.0000",
        "40", fmtNum(e.r)
      );
    } else if (e.type === "ARC") {
      push(
        "0", "ARC",
        "8", e.layer,
        "10", fmtNum(e.cx), "20", fmtNum(e.cy), "30", "0.0000",
        "40", fmtNum(e.r),
        "50", fmtNum(e.startAngle),
        "51", fmtNum(e.endAngle)
      );
    } else if (e.type === "TEXT") {
      push(
        "0", "TEXT",
        "8", e.layer,
        "10", fmtNum(e.x), "20", fmtNum(e.y), "30", "0.0000",
        "40", fmtNum(e.height),
        "1", e.text
      );
    }
  }
  push("0", "ENDSEC", "0", "EOF");
  return lines.join("\r\n") + "\r\n";
}

function compileAutoCADScript(spec) {
  const cmds = [
    "; Octopine AutoCAD Native DWG Builder Script",
    "; Run in AutoCAD via SCRIPT command or drag-and-drop into viewport",
    "_OSMODE 0",
    "-LAYER _M GEOMETRY _C 4 _M CENTER _C 1 _M DIMENSIONS _C 2 _M TEXT _C 3 ",
    "-LAYER _S GEOMETRY "
  ];
  let currentLayer = "GEOMETRY";
  for (const e of spec.entities) {
    if (e.layer !== currentLayer) {
      cmds.push(`-LAYER _S ${e.layer} `);
      currentLayer = e.layer;
    }
    if (e.type === "LINE") {
      cmds.push(`_LINE ${fmtNum(e.x1)},${fmtNum(e.y1)} ${fmtNum(e.x2)},${fmtNum(e.y2)} `);
    } else if (e.type === "CIRCLE") {
      cmds.push(`_CIRCLE ${fmtNum(e.cx)},${fmtNum(e.cy)} ${fmtNum(e.r)}`);
    } else if (e.type === "ARC") {
      const a1 = (e.startAngle * Math.PI) / 180;
      const a2 = (e.endAngle * Math.PI) / 180;
      const sx = e.cx + e.r * Math.cos(a1);
      const sy = e.cy + e.r * Math.sin(a1);
      const ex = e.cx + e.r * Math.cos(a2);
      const ey = e.cy + e.r * Math.sin(a2);
      cmds.push(`_ARC _C ${fmtNum(e.cx)},${fmtNum(e.cy)} ${fmtNum(sx)},${fmtNum(sy)} ${fmtNum(ex)},${fmtNum(ey)}`);
    } else if (e.type === "TEXT") {
      cmds.push(`-TEXT ${fmtNum(e.x)},${fmtNum(e.y)} ${fmtNum(e.height)} 0 ${e.text}`);
    }
  }
  const safeName = spec.title.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 32) || "octopine_drawing";
  cmds.push("_ZOOM _E");
  cmds.push(`_SAVEAS 2018 ${safeName}.dwg`);
  return cmds.join("\r\n") + "\r\n";
}

function compileBlueprintSVG(spec) {
  const pad = Math.max(20, Math.max(spec.bounds.maxX - spec.bounds.minX, spec.bounds.maxY - spec.bounds.minY) * 0.14);
  const vx = spec.bounds.minX - pad;
  const vw = Math.max(40, spec.bounds.maxX - spec.bounds.minX + pad * 2);
  const vh = Math.max(40, spec.bounds.maxY - spec.bounds.minY + pad * 2);

  const layerColor = (l) => (l === "CENTER" ? "#f43f5e" : l === "DIMENSIONS" ? "#fbbf24" : l === "TEXT" ? "#a5f3fc" : "#38bdf8");
  const svgEls = [];
  for (const e of spec.entities) {
    const col = layerColor(e.layer);
    const dash = e.layer === "CENTER" ? ' stroke-dasharray="4 2"' : "";
    if (e.type === "LINE") {
      svgEls.push(`<line x1="${fmtNum(e.x1)}" y1="${fmtNum(-e.y1)}" x2="${fmtNum(e.x2)}" y2="${fmtNum(-e.y2)}" stroke="${col}" stroke-width="${(vw * 0.004).toFixed(3)}"${dash} />`);
    } else if (e.type === "CIRCLE") {
      svgEls.push(`<circle cx="${fmtNum(e.cx)}" cy="${fmtNum(-e.cy)}" r="${fmtNum(e.r)}" fill="none" stroke="${col}" stroke-width="${(vw * 0.004).toFixed(3)}"${dash} />`);
    } else if (e.type === "ARC") {
      const a1 = (e.startAngle * Math.PI) / 180;
      const a2 = (e.endAngle * Math.PI) / 180;
      const x1 = e.cx + e.r * Math.cos(a1);
      const y1 = -(e.cy + e.r * Math.sin(a1));
      const x2 = e.cx + e.r * Math.cos(a2);
      const y2 = -(e.cy + e.r * Math.sin(a2));
      const large = Math.abs(e.endAngle - e.startAngle) > 180 ? 1 : 0;
      svgEls.push(`<path d="M ${fmtNum(x1)} ${fmtNum(y1)} A ${fmtNum(e.r)} ${fmtNum(e.r)} 0 ${large} 0 ${fmtNum(x2)} ${fmtNum(y2)}" fill="none" stroke="${col}" stroke-width="${(vw * 0.004).toFixed(3)}" />`);
    } else if (e.type === "TEXT") {
      const esc = e.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      svgEls.push(`<text x="${fmtNum(e.x)}" y="${fmtNum(-e.y)}" fill="${col}" font-family="JetBrains Mono, monospace" font-size="${fmtNum(e.height)}">${esc}</text>`);
    }
  }

  const svgVy = -spec.bounds.maxY - pad;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmtNum(vx)} ${fmtNum(svgVy)} ${fmtNum(vw)} ${fmtNum(vh)}" style="background:#07162b;border-radius:12px;">
  <defs>
    <pattern id="cadGrid" width="${fmtNum(vw / 20)}" height="${fmtNum(vw / 20)}" patternUnits="userSpaceOnUse">
      <path d="M ${fmtNum(vw / 20)} 0 L 0 0 0 ${fmtNum(vw / 20)}" fill="none" stroke="rgba(56,189,248,0.12)" stroke-width="${(vw * 0.0012).toFixed(4)}"/>
    </pattern>
  </defs>
  <rect x="${fmtNum(vx)}" y="${fmtNum(svgVy)}" width="${fmtNum(vw)}" height="${fmtNum(vh)}" fill="url(#cadGrid)" />
  ${svgEls.join("\n  ")}
</svg>`;
}

async function generateCadArtifact(env, prompt) {
  const sys = `You are a precision mechanical & architectural CAD drafter. Output ONLY valid JSON (no markdown) describing a 2D engineering drawing in millimeters (mm):
{
  "title": "Short Drawing Title",
  "units": "mm",
  "entities": [
    { "type": "RECT", "layer": "GEOMETRY", "x": 0, "y": 0, "w": 150, "h": 100 },
    { "type": "CIRCLE", "layer": "GEOMETRY", "cx": 75, "cy": 50, "r": 17.5 },
    { "type": "LINE", "layer": "CENTER", "x1": 75, "y1": -10, "x2": 75, "y2": 110 },
    { "type": "TEXT", "layer": "TEXT", "x": 5, "y": -12, "height": 5, "text": "150mm x 100mm" }
  ]
}
Supported types: LINE (x1,y1,x2,y2), RECT (x,y,w,h), CIRCLE (cx,cy,r), ARC (cx,cy,r,startAngle,endAngle), POLYLINE (points:[{x,y}]), TEXT (x,y,height,text).
Use accurate real-world millimeter dimensions matching the user's request.`;

  let rawSpec = null;
  try {
    const aiRes = await runTextAI(env, MODEL_BALANCED, [
      { role: "system", content: sys },
      { role: "user", content: `Draft a precise 2D CAD drawing for: ${prompt}` }
    ], 2048, 0.2);
    rawSpec = extractJsonObject(aiRes.text);
  } catch {}

  const spec = normalizeCadSpec(rawSpec, prompt);
  const dxf = compileStrictR12DXF(spec);
  const scr = compileAutoCADScript(spec);
  const svg = compileBlueprintSVG(spec);
  return {
    title: spec.title,
    entityCount: spec.entities.length,
    dxf,
    scr,
    svg,
    summary: `Compiled ${spec.entities.length} AutoCAD R12 (AC1009) entities in ${spec.units} (${Math.round(spec.bounds.maxX - spec.bounds.minX)}×${Math.round(spec.bounds.maxY - spec.bounds.minY)} ${spec.units}).`
  };
}

async function handleChat(request, env) {
  const start = Date.now();
  const body = await request.json();
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const thinkingLevel = body.thinkingLevel || "balanced";
  const webSearch = Boolean(body.webSearch);
  const mathMode = Boolean(body.mathMode);
  const voiceMode = Boolean(body.voiceMode);
  const autoLearn = Boolean(body.autoLearn);
  const memory = Array.isArray(body.memory) ? body.memory : [];
  const rules = Array.isArray(body.rules) ? body.rules : [];
  const attachments = Array.isArray(body.attachments) ? body.attachments : [];

  const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
  const userText = String(body.prompt || lastUserMsg?.content || "").trim();
  const imageDataUrl = body.imageDataUrl || attachments.find((a) => a.imageDataUrl)?.imageDataUrl || null;

  if (imageDataUrl) {
    const attachmentContext = attachments
      .filter((a) => a.textContent)
      .map((a) => `[File: ${a.name}]\n${String(a.textContent).slice(0, 3000)}`)
      .join("\n\n");
    const combinedPrompt = attachmentContext ? `${userText}\n\nAttached context:\n${attachmentContext}` : userText;
    const vision = await runVisionAI(env, combinedPrompt, imageDataUrl);
    return jsonResponse({
      reply: vision.text,
      modelUsed: vision.modelUsed,
      sources: [],
      learnedFacts: [],
      webSearched: false,
      latencyMs: Date.now() - start
    });
  }

  const conversational = isSimpleConversational(userText);
  const mathResult = mathMode && !conversational ? evaluateMath(userText) : null;
  let sources = [];
  if (webSearch && !conversational) {
    sources = await searchWeb(userText);
  }

  const sysParts = [
    "You are Octopine, an extraordinarily capable, warm, sharp, peer-level AI assistant.",
    "STRICT PERSONALITY RULES:",
    "- NEVER say robotic AI disclaimers like 'I'm just an AI', 'I don't have feelings', 'As an AI', or 'As a large language model'.",
    "- For simple greetings, small talk, or casual questions (e.g. 'how are you', 'hi', 'who are you'), respond naturally, warmly, and concisely in 1-2 sentences.",
    "- For complex coding, math, engineering, research, and analytical tasks, deliver deep, structured, authoritative answers with clean Markdown.",
    "- When using numbered lists with sub-points, indent sub-bullets properly under each numbered item so numbering (1., 2., 3.) stays continuous."
  ];

  if (voiceMode) {
    sysParts.push("VOICE MODE ACTIVE: Respond in natural, conversational spoken English (2-4 concise sentences unless asked for depth). Avoid markdown symbols, code fences, or raw URLs.");
  }
  if (rules.length > 0) {
    sysParts.push("PINNED USER RULES:\n" + rules.map((r) => `- ${r}`).join("\n"));
  }
  if (memory.length > 0) {
    sysParts.push("USER MEMORY VAULT:\n" + memory.slice(0, 15).map((m) => `- ${m}`).join("\n"));
  }
  if (mathResult) {
    sysParts.push(`VERIFIED DETERMINISTIC CALCULATION: ${mathResult.expression} = ${mathResult.formatted}. Use this exact verified number.`);
  }
  if (sources.length > 0) {
    sysParts.push("LIVE WEB SOURCES:\n" + sources.map((s, idx) => `[${idx + 1}] ${s.title} (${s.url}): ${s.snippet}`).join("\n"));
  }

  const attachmentText = attachments
    .filter((a) => a.textContent)
    .map((a) => `--- Attached File: ${a.name} ---\n${String(a.textContent).slice(0, 12000)}`)
    .join("\n\n");

  const cleanHistory = messages
    .slice(-12)
    .map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || "")
    }));

  if (attachmentText && cleanHistory.length > 0) {
    const lastIdx = cleanHistory.length - 1;
    cleanHistory[lastIdx].content += `\n\n${attachmentText}`;
  } else if (cleanHistory.length === 0) {
    cleanHistory.push({ role: "user", content: userText + (attachmentText ? `\n\n${attachmentText}` : "") });
  }

  const llmMessages = [{ role: "system", content: sysParts.join("\n\n") }, ...cleanHistory];

  let out = { text: "", reasoning: "" };
  let modelUsed = MODEL_BALANCED;

  if (conversational || thinkingLevel === "instant") {
    modelUsed = conversational ? MODEL_BALANCED : MODEL_INSTANT;
    try {
      out = await runTextAI(env, modelUsed, llmMessages, conversational ? 256 : 1536, conversational ? 0.7 : 0.45);
    } catch {
      modelUsed = MODEL_INSTANT;
      out = await runTextAI(env, MODEL_INSTANT, llmMessages, 1024, 0.5);
    }
  } else if (thinkingLevel === "deep") {
    try {
      modelUsed = MODEL_DEEP_PRIMARY;
      out = await runTextAI(env, MODEL_DEEP_PRIMARY, llmMessages, 3072, 0.4);
    } catch {
      try {
        modelUsed = MODEL_DEEP_FALLBACK;
        out = await runTextAI(env, MODEL_DEEP_FALLBACK, llmMessages, 3072, 0.4);
      } catch {
        modelUsed = MODEL_BALANCED;
        out = await runTextAI(env, MODEL_BALANCED, llmMessages, 2560, 0.4);
      }
    }
  } else if (thinkingLevel === "max") {
    try {
      modelUsed = MODEL_MAX_PRIMARY;
      out = await runTextAI(env, MODEL_MAX_PRIMARY, llmMessages, 3072, 0.35);
    } catch {
      try {
        modelUsed = MODEL_MAX_FALLBACK;
        out = await runTextAI(env, MODEL_MAX_FALLBACK, llmMessages, 3072, 0.35);
      } catch {
        modelUsed = MODEL_BALANCED;
        out = await runTextAI(env, MODEL_BALANCED, llmMessages, 2560, 0.35);
      }
    }
    try {
      const auditRes = await runTextAI(env, MODEL_BALANCED, [
        { role: "system", content: "You are a strict verification auditor. Review the draft answer for accuracy, math precision, completeness, and clarity. Output ONLY the improved final answer (no meta-commentary)." },
        { role: "user", content: `User Prompt:\n${userText}\n\nDraft Answer:\n${out.text}` }
      ], 2560, 0.25);
      if (auditRes.text) {
        out.text = auditRes.text;
        modelUsed = `${modelUsed} + Verified`;
      }
    } catch {}
  } else {
    modelUsed = MODEL_BALANCED;
    out = await runTextAI(env, MODEL_BALANCED, llmMessages, 2048, 0.45);
  }

  const learnedFacts = [];
  if (autoLearn && !conversational && userText.length > 18 && /\b(i am|i'm|my |i prefer|i work|i live|i use|remember that)\b/i.test(userText)) {
    try {
      const memRes = await runTextAI(env, MODEL_INSTANT, [
        { role: "system", content: "Extract 1 short durable user preference/fact if clearly stated, or output NONE." },
        { role: "user", content: userText }
      ], 64, 0.1);
      const fact = memRes.text.trim();
      if (fact && !/^none$/i.test(fact) && fact.length < 120) {
        learnedFacts.push(fact);
      }
    } catch {}
  }

  return jsonResponse({
    reply: out.text,
    reasoning: out.reasoning,
    modelUsed,
    sources,
    mathResult,
    learnedFacts,
    webSearched: sources.length > 0,
    latencyMs: Date.now() - start
  });
}

async function handleAgent(request, env) {
  const start = Date.now();
  const body = await request.json();
  const prompt = String(body.prompt || "").trim();
  const thinkingLevel = body.thinkingLevel || "balanced";
  const memory = Array.isArray(body.memory) ? body.memory : [];
  if (!prompt) return jsonResponse({ error: "Agent prompt is required." }, 400);

  const model = (thinkingLevel === "deep" || thinkingLevel === "max") ? MODEL_DEEP_PRIMARY : MODEL_BALANCED;
  const steps = [];
  const artifacts = [];
  const sources = [];
  const learnedFacts = [];

  const sysPrompt = `You are Octopine Autonomous Agent. You solve tasks step-by-step using tools BEFORE giving your final answer.
Available tools:
1. "calculate_math": { "expression": "math expression" } — ALWAYS use this for any arithmetic or math.
2. "web_search": { "query": "search terms" } — ALWAYS use this to verify facts or research topics.
3. "fetch_webpage": { "url": "https://..." }
4. "generate_image": { "prompt": "detailed image prompt" }
5. "generate_cad": { "prompt": "CAD engineering description" }
6. "generate_music": { "prompt": "music description" }
7. "save_memory": { "fact": "user fact to remember" }

At each step, respond with ONLY valid JSON:
{
  "thought": "brief reasoning",
  "action": "tool_name" | "final",
  "input": { ... },
  "answer": "only when action is final, full markdown answer for the user"
}
Call tools first, then output "action": "final" with a complete, verified answer.`;

  const history = [
    { role: "system", content: sysPrompt + (memory.length ? `\nUser Memory:\n${memory.slice(0, 10).join("\n")}` : "") },
    { role: "user", content: prompt }
  ];

  let finalReply = "";
  for (let i = 1; i <= 4; i++) {
    let stepObj = null;
    try {
      const res = await runTextAI(env, model, history, 1536, 0.25);
      stepObj = extractJsonObject(res.text);
    } catch {
      try {
        const resFallback = await runTextAI(env, MODEL_BALANCED, history, 1536, 0.25);
        stepObj = extractJsonObject(resFallback.text);
      } catch {
        break;
      }
    }

    if (!stepObj || stepObj.action === "final") {
      const ans = stepObj?.answer ?? stepObj?.thought ?? "";
      finalReply = typeof ans === "object" ? JSON.stringify(ans) : String(ans);
      break;
    }

    const tool = String(stepObj.action || "");
    const input = stepObj.input || {};
    let observation = "";
    let status = "ok";

    try {
      if (tool === "web_search") {
        const hits = await searchWeb(input.query || prompt);
        sources.push(...hits);
        observation = hits.length
          ? hits.map((h) => `- ${h.title} (${h.url}): ${h.snippet}`).join("\n")
          : "No web results found.";
      } else if (tool === "fetch_webpage") {
        observation = await fetchWebpage(input.url);
      } else if (tool === "calculate_math") {
        const m = evaluateMath(input.expression || "");
        observation = m ? `Exact result: ${m.expression} = ${m.formatted}` : "Could not parse expression.";
      } else if (tool === "generate_image") {
        const img = await runImageGen(env, input.prompt || prompt, 4);
        artifacts.push({ type: "image", dataUrl: img.dataUrl, prompt: input.prompt || prompt, modelUsed: img.modelUsed });
        observation = `Generated image successfully using ${img.modelUsed}.`;
      } else if (tool === "generate_cad") {
        const cad = await generateCadArtifact(env, input.prompt || prompt);
        artifacts.push({ type: "cad", ...cad });
        observation = cad.summary;
      } else if (tool === "generate_music") {
        const score = await generateMusicScore(env, input.prompt || prompt);
        artifacts.push({ type: "music", score });
        observation = `Composed "${score.title}" (${score.bpm} BPM, ${score.key}).`;
      } else if (tool === "save_memory") {
        if (input.fact) learnedFacts.push(String(input.fact));
        observation = `Saved memory: ${input.fact}`;
      } else {
        status = "error";
        observation = `Unknown tool: ${tool}`;
      }
    } catch (err) {
      status = "error";
      observation = err.message || "Tool execution failed.";
    }

    steps.push({
      iteration: i,
      thought: String(stepObj.thought || ""),
      tool,
      input,
      status,
      observation: observation.slice(0, 600)
    });

    history.push({ role: "assistant", content: JSON.stringify(stepObj) });
    history.push({ role: "user", content: `Tool "${tool}" observation:\n${observation}` });
  }

  if (!finalReply) {
    const synth = await runTextAI(env, MODEL_BALANCED, [
      ...history,
      { role: "user", content: "Provide the final clear, well-structured Markdown answer (plain Markdown text, NOT JSON) based on all tool observations above." }
    ], 1536, 0.35);
    finalReply = typeof synth.text === "object" ? JSON.stringify(synth.text) : String(synth.text || "");
  }

  return jsonResponse({
    reply: finalReply,
    steps,
    artifacts,
    sources,
    learnedFacts,
    latencyMs: Date.now() - start
  });
}

async function handleTranscribe(request, env) {
  const body = await request.json();
  const result = await runTranscribe(env, body.audioBase64);
  return jsonResponse(result);
}

async function handleTTS(request, env) {
  const body = await request.json();
  const text = String(body.text || "").trim().slice(0, 1800);
  if (!text) return jsonResponse({ error: "Text is required" }, 400);
  const speaker = VALID_SPEAKERS.has(String(body.speaker || "").toLowerCase())
    ? String(body.speaker).toLowerCase()
    : "asteria";
  const audioStream = await env.AI.run(MODEL_TTS, { text, speaker });
  return new Response(audioStream, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
      ...CORS_HEADERS
    }
  });
}

async function handleImage(request, env) {
  const body = await request.json();
  const res = await runImageGen(env, body.prompt, body.steps || 4);
  return jsonResponse(res);
}

async function handleMusic(request, env) {
  const body = await request.json();
  const score = await generateMusicScore(env, body.prompt || "Upbeat electronic");
  return jsonResponse({ score });
}

async function handleVideoPlan(request, env) {
  const body = await request.json();
  const prompt = String(body.prompt || "Cinematic futuristic city").trim();
  let plan = null;
  try {
    const sys = `You are a film director. Return ONLY valid JSON (no markdown) for a 3-scene cinematic video storyboard:
{
  "title": "Short Title",
  "style": "Cinematic style",
  "scenes": [
    { "title": "Scene 1", "caption": "Short subtitle <= 10 words", "imagePrompt": "Rich visual prompt for FLUX image generator", "motion": "zoom_in"|"zoom_out"|"pan_right"|"pan_left", "durationSec": 3.5 }
  ]
}`;
    const res = await runTextAI(env, MODEL_BALANCED, [
      { role: "system", content: sys },
      { role: "user", content: `Create a 3-scene storyboard for: ${prompt}` }
    ], 1024, 0.5);
    plan = extractJsonObject(res.text);
  } catch {}

  if (!plan || !Array.isArray(plan.scenes) || plan.scenes.length < 2) {
    plan = {
      title: prompt.slice(0, 48),
      style: "Cinematic 4K",
      scenes: [
        { title: "Opening", caption: prompt.slice(0, 45), imagePrompt: `${prompt}, wide establishing shot, cinematic lighting, 8k`, motion: "zoom_in", durationSec: 3.2 },
        { title: "Focus", caption: "Dynamic detail & atmosphere", imagePrompt: `${prompt}, dramatic close-up detail, volumetric light, photorealistic`, motion: "pan_right", durationSec: 3.2 },
        { title: "Finale", caption: "Grand panoramic conclusion", imagePrompt: `${prompt}, epic golden hour wide angle vista, ultra detailed`, motion: "zoom_out", durationSec: 3.2 }
      ]
    };
  }
  return jsonResponse({ plan });
}

async function handleCad(request, env) {
  const body = await request.json();
  const cad = await generateCadArtifact(env, body.prompt || "150mm x 100mm steel flange plate");
  return jsonResponse(cad);
}

async function handleFileEdit(request, env) {
  const body = await request.json();
  const instruction = String(body.instruction || "").trim();
  const fileName = String(body.fileName || "document.txt");
  const fileType = String(body.fileType || "text").toLowerCase();
  const content = String(body.content || "");

  if (!instruction) return jsonResponse({ error: "Edit instruction is required." }, 400);

  if (fileType === "pdf") {
    const sys = `You are a PDF editing planner. Parse the user's PDF edit instruction into ONLY valid JSON (no markdown):
{
  "watermark": "string or null",
  "header": "string or null",
  "rotatePages": [{ "page": 1, "degrees": 90 }],
  "keepPages": [1, 2] or null,
  "deletePages": [3] or null,
  "addText": [{ "page": 1, "text": "annotation", "x": 50, "y": 50 }],
  "summary": "1-sentence summary of edits"
}
Page numbers are 1-indexed. Degrees must be 90, 180, or 270.`;
    const res = await runTextAI(env, MODEL_BALANCED, [
      { role: "system", content: sys },
      { role: "user", content: `PDF file: ${fileName}\nInstruction: ${instruction}\nExtracted text preview:\n${content.slice(0, 2500)}` }
    ], 1024, 0.2);
    const pdfSpec = extractJsonObject(res.text);
    return jsonResponse({ pdfSpec, summary: pdfSpec.summary || "PDF edit plan ready." });
  }

  const sys = `You are a precision file editor. Apply the user's edit instruction to the file "${fileName}" (${fileType}).
Return ONLY valid JSON:
{
  "editedContent": "the complete updated file content (for CSV/spreadsheets return valid CSV)",
  "summary": "concise summary of changes made"
}`;
  const res = await runTextAI(env, MODEL_BALANCED, [
    { role: "system", content: sys },
    { role: "user", content: `Instruction: ${instruction}\n\nOriginal Content:\n${content.slice(0, 18000)}` }
  ], 3500, 0.2);
  const parsed = extractJsonObject(res.text);
  return jsonResponse({
    editedContent: parsed.editedContent ?? content,
    summary: parsed.summary || "File updated."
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
        return jsonResponse({ ok: true, version: "3.0.1-apex" });
      }
      if (path === "/api/chat" && request.method === "POST") {
        return await handleChat(request, env);
      }
      if (path === "/api/agent" && request.method === "POST") {
        return await handleAgent(request, env);
      }
      if (path === "/api/transcribe" && request.method === "POST") {
        return await handleTranscribe(request, env);
      }
      if (path === "/api/tts" && request.method === "POST") {
        return await handleTTS(request, env);
      }
      if (path === "/api/image" && request.method === "POST") {
        return await handleImage(request, env);
      }
      if (path === "/api/music" && request.method === "POST") {
        return await handleMusic(request, env);
      }
      if (path === "/api/video-plan" && request.method === "POST") {
        return await handleVideoPlan(request, env);
      }
      if (path === "/api/cad" && request.method === "POST") {
        return await handleCad(request, env);
      }
      if (path === "/api/file-edit" && request.method === "POST") {
        return await handleFileEdit(request, env);
      }
    } catch (err) {
      return jsonResponse({ error: err?.message || "Internal Worker error" }, 500);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  }
};
