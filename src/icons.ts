import { t } from "./i18n";
// Marker palette shown in the UI; emoji render as node markers on the canvas.
export const MARKER_PALETTE = [
  "✅",
  "❗",
  "❓",
  "⭐",
  "🚩",
  "📌",
  "🔴",
  "🟡",
  "🟢",
  "⏳",
  "💡",
  "🎯",
  "👤",
  "📅",
  "🔥",
];

// The full, searchable marker library (a superset of MARKER_PALETTE). Each entry carries a name +
// keywords so the inspector's marker search can match by meaning ("done" → ✅, "warning" → ⚠️), not
// just the glyph. MARKER_PALETTE stays the curated default shown when no search is active; this catalog
// is what the search box filters over. Additive: markers without a flat vector (MARKER_BODY) fall back
// to their literal emoji on the canvas, same as any imported glyph.
export interface MarkerInfo {
  icon: string;
  name: string;
  keywords: readonly string[];
}

export const MARKER_CATALOG: readonly MarkerInfo[] = [
  { icon: "✅", name: "Check", keywords: ["done", "complete", "ok", "yes", "tick", "approved"] },
  { icon: "❗", name: "Important", keywords: ["urgent", "alert", "exclamation", "attention"] },
  { icon: "❓", name: "Question", keywords: ["help", "unknown", "ask", "unsure"] },
  { icon: "⭐", name: "Star", keywords: ["favorite", "favourite", "highlight", "best"] },
  { icon: "🚩", name: "Flag", keywords: ["mark", "milestone", "review"] },
  { icon: "📌", name: "Pin", keywords: ["pinned", "fixed", "location", "note"] },
  { icon: "🔴", name: "Red", keywords: ["status", "stop", "blocked", "high", "dot"] },
  { icon: "🟡", name: "Yellow", keywords: ["status", "caution", "medium", "wip", "dot"] },
  { icon: "🟢", name: "Green", keywords: ["status", "go", "ok", "low", "ready", "dot"] },
  { icon: "🔵", name: "Blue", keywords: ["status", "info", "dot"] },
  { icon: "🟠", name: "Orange", keywords: ["status", "warning", "dot"] },
  { icon: "🟣", name: "Purple", keywords: ["status", "dot"] },
  { icon: "⏳", name: "Pending", keywords: ["wait", "later", "time", "hourglass", "progress"] },
  { icon: "💡", name: "Idea", keywords: ["insight", "lightbulb", "suggestion", "tip"] },
  { icon: "🎯", name: "Target", keywords: ["goal", "objective", "focus", "aim"] },
  { icon: "❌", name: "Cross", keywords: ["no", "wrong", "cancel", "remove", "reject", "fail"] },
  { icon: "⚠️", name: "Warning", keywords: ["caution", "risk", "danger", "attention"] },
  { icon: "🔥", name: "Hot", keywords: ["urgent", "priority", "trending", "critical"] },
  { icon: "🏁", name: "Finish", keywords: ["done", "goal", "milestone", "end", "complete"] },
  { icon: "📅", name: "Calendar", keywords: ["date", "schedule", "deadline", "due", "time"] },
  { icon: "🔒", name: "Locked", keywords: ["secure", "private", "fixed", "protected"] },
  { icon: "🔑", name: "Key", keywords: ["access", "important", "secret", "critical"] },
  { icon: "💰", name: "Money", keywords: ["cost", "budget", "price", "revenue", "finance"] },
  { icon: "📞", name: "Call", keywords: ["phone", "contact", "follow up", "meeting"] },
  { icon: "✏️", name: "Edit", keywords: ["draft", "wip", "change", "revise", "todo"] },
  { icon: "📊", name: "Chart", keywords: ["data", "report", "metrics", "analysis", "stats"] },
  { icon: "👍", name: "Thumbs up", keywords: ["yes", "approve", "good", "like", "agree"] },
  { icon: "👎", name: "Thumbs down", keywords: ["no", "reject", "bad", "dislike", "disagree"] },
  { icon: "🙂", name: "Happy", keywords: ["mood", "smile", "good", "positive"] },
  { icon: "😐", name: "Neutral", keywords: ["mood", "meh", "unsure", "neutral"] },
  { icon: "🙁", name: "Sad", keywords: ["mood", "frown", "bad", "negative", "unhappy"] },
  { icon: "👤", name: "Person", keywords: ["owner", "assignee", "who", "user", "contact"] },
  { icon: "👥", name: "Team", keywords: ["people", "group", "stakeholders", "resources"] },
  { icon: "🏆", name: "Trophy", keywords: ["win", "award", "success", "achievement", "best"] },
  { icon: "⏰", name: "Reminder", keywords: ["alarm", "due", "deadline", "time", "alert"] },
  { icon: "🔗", name: "Link", keywords: ["url", "reference", "related", "connection"] },
  { icon: "📎", name: "Attachment", keywords: ["file", "attach", "clip", "document"] },
  { icon: "📁", name: "Folder", keywords: ["category", "group", "files", "project"] },
  { icon: "📝", name: "Note", keywords: ["memo", "write", "detail", "comment", "todo"] },
  { icon: "✉️", name: "Email", keywords: ["mail", "message", "contact", "send", "follow up"] },
  { icon: "🐞", name: "Bug", keywords: ["defect", "issue", "error", "fix", "problem"] },
  { icon: "🚀", name: "Launch", keywords: ["ship", "release", "go live", "start", "rocket"] },
  { icon: "⚙️", name: "Settings", keywords: ["config", "gear", "process", "system", "build"] },
  { icon: "⛔", name: "Blocked", keywords: ["stop", "blocker", "no entry", "halt", "risk"] },
  { icon: "🆕", name: "New", keywords: ["fresh", "added", "recent", "latest"] },
  { icon: "💬", name: "Comment", keywords: ["discuss", "feedback", "note", "chat", "question"] },
  { icon: "🏷️", name: "Tag", keywords: ["label", "category", "classify", "marker"] },
  { icon: "📈", name: "Trend up", keywords: ["growth", "increase", "metrics", "improve", "chart"] },
  { icon: "📉", name: "Trend down", keywords: ["decline", "decrease", "drop", "loss", "chart"] },
];

/** Markers matching a free-text query (name / keyword / glyph, case-insensitive, all tokens must hit).
 *  An empty query returns the whole catalog. Pure + deterministic — the inspector renders the result. */
export function searchMarkers(query: string): string[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return MARKER_CATALOG.map((m) => m.icon);
  return MARKER_CATALOG.filter((m) => {
    const hay = `${m.name} ${m.keywords.join(" ")} ${m.icon}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  }).map((m) => m.icon);
}

// ── Marker groups (single-select sets) ──────────────────────────────────────────────────────────
// MindManager's Map Markers are grouped: a topic carries at most one marker from a group (one
// Priority, one Status, …), so picking another in the same group replaces it. Markers not in any
// group stay free multi-toggles. Pure data + helpers; the toggle op applies the semantics.
export interface MarkerGroup {
  id: string;
  name: string;
  members: readonly string[];
}

export const MARKER_GROUPS: readonly MarkerGroup[] = [
  // `name` is a getter: these are rendered as picker headings, and a plain t() at module scope
  // freezes at import. `id` is what everything else keys on, and stays a literal.
  {
    id: "priority",
    get name() {
      return t("common.priority");
    },
    members: ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"],
  },
  {
    id: "status",
    get name() {
      return t("common.status");
    },
    members: ["🔴", "🟡", "🟢", "🔵", "🟠", "🟣"],
  },
  {
    id: "mood",
    get name() {
      return t("common.mood");
    },
    members: ["🙂", "😐", "🙁"],
  },
  {
    id: "vote",
    get name() {
      return t("common.vote");
    },
    members: ["👍", "👎"],
  },
];

const GROUP_OF = new Map<string, string>();
for (const g of MARKER_GROUPS) for (const m of g.members) GROUP_OF.set(m, g.id);

/** The single-select group id a marker belongs to, or null when it's a free (multi-toggle) marker. */
export function markerGroupOf(marker: string): string | null {
  return GROUP_OF.get(marker) ?? null;
}

const NAME_OF = new Map(MARKER_CATALOG.map((m) => [m.icon, m.name]));

/** The human name for a marker (from the catalogue), or null for an unknown/imported glyph. */
export function markerName(marker: string): string | null {
  return NAME_OF.get(marker) ?? null;
}

/** Toggle a marker in an icons list with group semantics: toggling a present marker removes it;
 *  toggling a new one adds it AND drops any other member of its single-select group (so a topic keeps
 *  at most one Priority / Status / Mood / Vote marker). Free markers just toggle. Pure. */
export function toggleMarkerInList(icons: readonly string[], marker: string): string[] {
  if (icons.includes(marker)) return icons.filter((m) => m !== marker);
  const group = markerGroupOf(marker);
  const kept = group ? icons.filter((m) => markerGroupOf(m) !== group) : [...icons];
  return [...kept, marker];
}

/** `base` with `extra` markers added (deduped, base's order first). Single-select groups still hold:
 *  an added grouped marker replaces base's marker in that group, and the last of several wins. Used
 *  to lay rule-applied markers over a topic's own. Pure. */
export function mergeMarkers(base: readonly string[], extra: readonly string[]): string[] {
  let out = [...base];
  for (const m of extra) {
    if (out.includes(m)) continue;
    const group = markerGroupOf(m);
    if (group) out = out.filter((x) => markerGroupOf(x) !== group);
    out.push(m);
  }
  return out;
}

// Map common MindManager stock-icon names (urn:mindjet:<Name>) to emoji so
// imported icons render as glyphs instead of literal text. Unknown names are
// kept as-is so no information is lost. Matched case-insensitively.
const MM_ICON_MAP: Record<string, string> = {
  priority1: "1️⃣",
  priority2: "2️⃣",
  priority3: "3️⃣",
  priority4: "4️⃣",
  priority5: "5️⃣",
  priority6: "6️⃣",
  priority7: "7️⃣",
  priority8: "8️⃣",
  priority9: "9️⃣",
  prio1: "1️⃣",
  prio2: "2️⃣",
  prio3: "3️⃣",
  prio4: "4️⃣",
  prio5: "5️⃣",
  prio6: "6️⃣",
  prio7: "7️⃣",
  prio8: "8️⃣",
  prio9: "9️⃣",
  thumbsup: "👍",
  thumbsdown: "👎",
  flag: "🚩",
  flagred: "🚩",
  flagyellow: "🚩",
  flagblack: "🚩",
  flaggreen: "🚩",
  flagblue: "🚩",
  flagorange: "🚩",
  flagpurple: "🚩",
  smileyhappy: "🙂",
  smileyneutral: "😐",
  smileysad: "🙁",
  check: "✅",
  tick: "✅",
  taskcomplete: "✅",
  yes: "✅",
  cross: "❌",
  no: "❌",
  cancel: "❌",
  star: "⭐",
  important: "❗",
  exclamation: "❗",
  question: "❓",
  help: "❓",
  idea: "💡",
  arrowup: "⬆️",
  arrowdown: "⬇️",
  arrowleft: "⬅️",
  arrowright: "➡️",
};

export function mindManagerIconToEmoji(name: string): string {
  const key = name.trim().toLowerCase();
  return Object.hasOwn(MM_ICON_MAP, key) ? MM_ICON_MAP[key] : name;
}

/** Whether a marker answers to a name somebody types (`marker:flag`): the glyph itself, its catalogue
 *  name, or a MindManager icon name. Case, spaces and hyphens don't count. */
export function markerAnswersTo(marker: string, typed: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");
  const wanted = plain(typed);
  if (!wanted) return false; // or it would match every marker that has no name
  return (
    plain(marker) === wanted ||
    plain(markerName(marker) ?? "") === wanted ||
    MM_ICON_MAP[wanted] === marker
  );
}

// Curated inverse for the `.mmap` writer: emoji -> a single canonical MindManager IconType (PascalCase,
// as MindManager emits `urn:mindjet:<Name>`). MM_ICON_MAP is many-to-one (🚩 has 8 source names, ✅ has
// 4), so the inverse must pick one canonical name per emoji — a colour-flag variant collapses to `Flag`,
// etc. Emoji with no MindManager stock-icon equivalent (📌 🔴 🟡 🟢 ⏳ 🎯) are intentionally absent and
// skipped by the writer rather than emitted as junk IconTypes. Round-trips via mindManagerIconToEmoji.
const EMOJI_TO_MM: Record<string, string> = {
  "1️⃣": "Priority1",
  "2️⃣": "Priority2",
  "3️⃣": "Priority3",
  "4️⃣": "Priority4",
  "5️⃣": "Priority5",
  "6️⃣": "Priority6",
  "7️⃣": "Priority7",
  "8️⃣": "Priority8",
  "9️⃣": "Priority9",
  "👍": "ThumbsUp",
  "👎": "ThumbsDown",
  "🚩": "Flag",
  "🙂": "SmileyHappy",
  "😐": "SmileyNeutral",
  "🙁": "SmileySad",
  "✅": "Check",
  "❌": "Cross",
  "⭐": "Star",
  "❗": "Important",
  "❓": "Question",
  "💡": "Idea",
  "⬆️": "ArrowUp",
  "⬇️": "ArrowDown",
  "⬅️": "ArrowLeft",
  "➡️": "ArrowRight",
};

/** A canonical MindManager IconType for an emoji marker, or null when MindManager has no equivalent
 *  (the `.mmap` writer then omits it). Pure + deterministic. */
export function emojiToMindManagerIcon(emoji: string): string | null {
  const key = emoji.trim();
  return Object.hasOwn(EMOJI_TO_MM, key) ? EMOJI_TO_MM[key] : null;
}

// ── Flat vector marker icons ──────────────────────────────────────────────────────────────────────
// A flat, single-family icon set replacing the OS colour emoji — crisp at node size and IDENTICAL on
// every machine and in every export (emoji render differently per platform + rasterizer). Keyed by the
// SAME palette characters stored on nodes, so existing maps render unchanged; an unknown marker (an
// imported glyph not in the set) falls back to its literal character. Authored on a 0 0 16 16 viewBox
// and emitted as a `data:image/svg+xml` URL, so each flows through the proven node-image / sticker
// pipeline (canvas `<img>`, export `<image>`) — no new render path, and canvas == export.
const sq = (fill: string): string =>
  `<rect x="1" y="1" width="14" height="14" rx="3.5" fill="${fill}"/>`;
const dot = (fill: string): string => `<circle cx="8" cy="8" r="5.4" fill="${fill}"/>`;
// Mood and Vote: Microsoft's Fluent Emoji (Flat), MIT, see NOTICE.md. Drawn on a 32 grid, so scaled
// by half into the 16 box; coordinates rounded to 0.1 (invisible at marker size). The faces share a disc.
const fluent = (paths: string): string => `<g transform="scale(.5)">${paths}</g>`;
// Fluent's thumbs-down is the thumbs-up turned through 180°, so it is drawn from the same paths.
const FLUENT_THUMB =
  '<path d="M12.3 5.5C12.3 2.6 14.4 1.9 15.6 2C18 2 18.7 4 18.9 5C19.2 6.4 18.9 9.6 18.8 11L18.8 11.1C19 11 19.1 11 19.3 11H23.2C24.7 11 26 12.3 26 13.8C26 14.6 25.7 15.4 25.2 15.9C26.3 16.3 27 17.3 27 18.4C27 19.4 26.5 20.3 25.6 20.8C26.5 21.4 27 22.2 27 23.2C27 24.3 26.5 25.2 25.4 25.7C25.8 26.1 26 26.7 26 27.5C26 28.9 25 30 23.2 30H19.3C19.3 30 19.2 30 19.2 30H16C5.6 30.2 5 23.4 5 20.7C5 15.5 7.3 14 9.3 12.6C10.3 12 11.2 11.4 11.8 10.4C12.3 9.6 12.3 8.9 12.3 5.5Z" fill="#FFC83D"/><path d="M19 11C18 11 15 11.6 15 14C15 15.2 15.5 15.9 16 16.3C15.5 16.6 15 17.5 15 18.6C15 19.9 16 20.9 16 20.9C16 20.9 15 21.9 15 23.1C15 24.1 15.4 24.7 16 25.2C15.7 25.4 15 26.1 15 27.3C15 28.7 16.3 29.9 18.8 30C17.6 29.7 17 28.6 17 27.5C17 27.1 17.1 26.6 17.5 26.1H23C23.3 26.1 23.5 25.8 23.5 25.6C23.5 25.3 23.3 25.1 23 25.1H17.6C17.2 24.5 17 23.8 17 23.2C17 22.8 17.1 22.1 17.5 21.5H23C23.3 21.5 23.5 21.3 23.5 21C23.5 20.7 23.3 20.5 23 20.5H17.8C17.2 20 17 19.2 17 18.4C17 18.1 17.1 17.5 17.4 17H23C23.3 17 23.5 16.8 23.5 16.5C23.5 16.2 23.3 16 23 16H17.8C17.3 15.4 17 14.5 17 13.8C17 13 17.4 11.2 19 11L19 11Z" fill="#D67D00"/>';
const FLUENT_FACE =
  '<path d="M16 30C25.3 30 30 23.7 30 16C30 8.3 25.3 2 16 2C6.7 2 2 8.3 2 16C2 23.7 6.7 30 16 30Z" fill="#FFB02E"/>';

const MARKER_BODY: Record<string, string> = {
  "✅": `${sq("#2e9e5b")}<path d="M4.4 8.3l2.2 2.2 4.9-5.1" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  "❗": `${sq("#e23b3b")}<rect x="7" y="3.4" width="2" height="5.7" rx="1" fill="#fff"/><circle cx="8" cy="11.9" r="1.15" fill="#fff"/>`,
  "❓": `${sq("#3b8bd4")}<text x="8" y="12.3" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="700" fill="#fff">?</text>`,
  "⭐": `<path d="M8 1.6L9.5 5.94 14.09 6.02 10.42 8.79 11.76 13.18 8 10.55 4.24 13.18 5.58 8.79 1.91 6.02 6.5 5.94Z" fill="#f4b400"/>`,
  "🚩": `<rect x="3.4" y="2" width="1.5" height="12" rx="0.7" fill="#7a5230"/><path d="M4.9 2.6h7.4l-2 2.5 2 2.5H4.9z" fill="#e23b3b"/>`,
  "📌": `<circle cx="8" cy="6" r="3.6" fill="#e0683b"/><circle cx="8" cy="6" r="1.4" fill="#fff" opacity="0.5"/><rect x="7.3" y="8.8" width="1.4" height="5.2" rx="0.7" fill="#9a4a28"/>`,
  "🔴": dot("#e23b3b"),
  "🟡": dot("#f4b400"),
  "🟢": dot("#2e9e5b"),
  "🔵": dot("#3b8bd4"),
  "🟠": dot("#e0832e"),
  "🟣": dot("#9b5cc4"),
  "❌": `<path d="M4.4 4.4l7.2 7.2M11.6 4.4l-7.2 7.2" fill="none" stroke="#e23b3b" stroke-width="2.2" stroke-linecap="round"/>`,
  "⚠️": `<path d="M8 2.2l6.2 11H1.8z" fill="#f4b400" stroke="#caa400" stroke-width="0.6" stroke-linejoin="round"/><rect x="7.1" y="6" width="1.8" height="4" rx="0.9" fill="#3a2e00"/><circle cx="8" cy="11.4" r="1.05" fill="#3a2e00"/>`,
  "⏳": `<path d="M4 3.2h8M4 12.8h8" stroke="#9a6b2f" stroke-width="1.5" stroke-linecap="round"/><path d="M5 3.6h6L8 8z" fill="#e0a72e"/><path d="M5 12.4h6L8 8z" fill="#e0a72e"/>`,
  "💡": `<circle cx="8" cy="6.5" r="4" fill="#f4c430"/><rect x="6.2" y="10" width="3.6" height="3.4" rx="1" fill="#9a8a5a"/><rect x="6.6" y="11.4" width="2.8" height="0.8" fill="#fff" opacity="0.55"/>`,
  "🎯": `<circle cx="8" cy="8" r="6" fill="#e23b3b"/><circle cx="8" cy="8" r="3.9" fill="#fff"/><circle cx="8" cy="8" r="1.8" fill="#e23b3b"/>`,
  "👤": `<circle cx="8" cy="5.4" r="2.7" fill="#5a7fa6"/><path d="M2.8 13.6c0-2.9 2.3-4.6 5.2-4.6s5.2 1.7 5.2 4.6z" fill="#5a7fa6"/>`,
  "📅": `<rect x="2.3" y="3.4" width="11.4" height="10.3" rx="1.3" fill="#fff" stroke="#c44" stroke-width="1.1"/><rect x="2.3" y="3.4" width="11.4" height="3.1" rx="1.3" fill="#e23b3b"/><rect x="4.7" y="1.8" width="1.3" height="2.6" rx="0.6" fill="#9a3030"/><rect x="10" y="1.8" width="1.3" height="2.6" rx="0.6" fill="#9a3030"/>`,
  "🔥": `<path d="M8 1.8c2.4 2.6 1 4.4 1.9 6 .7-.5.9-1.6.9-1.6 1.7 1.9 1.9 3.6 1.9 4.7A4.7 4.7 0 0 1 3.3 11c0-1.7 1-3.4 2.2-4.4-.2 1.3.5 2 .5 2C5.6 5.9 6.4 3.6 8 1.8z" fill="#e0682e"/>`,
  "🙂": fluent(
    `${FLUENT_FACE}<path d="M10.4 16.2C12.7 16.2 14.6 14.3 14.6 12C14.6 9.7 12.7 7.8 10.4 7.8C8.1 7.8 6.2 9.7 6.2 12C6.2 14.3 8.1 16.2 10.4 16.2Z" fill="#fff"/><path d="M21.6 16.3C23.9 16.3 25.8 14.4 25.8 12.1C25.8 9.7 23.9 7.8 21.6 7.8C19.2 7.8 17.3 9.7 17.3 12.1C17.3 14.4 19.2 16.3 21.6 16.3Z" fill="#fff"/><path d="M11 15C12.7 15 14 13.7 14 12C14 10.3 12.7 9 11 9C9.3 9 8 10.3 8 12C8 13.7 9.3 15 11 15Z" fill="#402A32"/><path d="M21 15C22.7 15 24 13.7 24 12C24 10.3 22.7 9 21 9C19.3 9 18 10.3 18 12C18 13.7 19.3 15 21 15Z" fill="#402A32"/><path fill-rule="evenodd" d="M10.4 18.2C10.8 17.9 11.5 18 11.8 18.4C12.1 18.8 13.5 20 16 20C18.5 20 19.9 18.8 20.2 18.4C20.5 18 21.2 17.9 21.6 18.2C22 18.5 22.1 19.2 21.8 19.6C21.1 20.5 19.1 22 16 22C12.9 22 10.9 20.5 10.2 19.6C9.9 19.2 10 18.5 10.4 18.2Z" fill="#402A32"/>`,
  ),
  "😐": fluent(
    `${FLUENT_FACE}<path d="M10.4 16.2C12.7 16.2 14.6 14.3 14.6 12C14.6 9.7 12.7 7.8 10.4 7.8C8.1 7.8 6.2 9.7 6.2 12C6.2 14.3 8.1 16.2 10.4 16.2Z" fill="#fff"/><path d="M21.6 16.3C23.9 16.3 25.8 14.4 25.8 12.1C25.8 9.7 23.9 7.8 21.6 7.8C19.2 7.8 17.3 9.7 17.3 12.1C17.3 14.4 19.2 16.3 21.6 16.3Z" fill="#fff"/><path d="M11 15C12.7 15 14 13.7 14 12C14 10.3 12.7 9 11 9C9.3 9 8 10.3 8 12C8 13.7 9.3 15 11 15Z" fill="#402A32"/><path d="M21 15C22.7 15 24 13.7 24 12C24 10.3 22.7 9 21 9C19.3 9 18 10.3 18 12C18 13.7 19.3 15 21 15Z" fill="#402A32"/><path d="M10 20C10 19.4 10.4 19 11 19H21C21.6 19 22 19.4 22 20C22 20.6 21.6 21 21 21H11C10.4 21 10 20.6 10 20Z" fill="#402A32"/>`,
  ),
  "🙁": fluent(
    `${FLUENT_FACE}<path d="M10.4 18.4C12.7 18.4 14.6 16.5 14.6 14.2C14.6 11.9 12.7 10 10.4 10C8.1 10 6.2 11.9 6.2 14.2C6.2 16.5 8.1 18.4 10.4 18.4Z" fill="#fff"/><path d="M21.6 18.5C23.9 18.5 25.8 16.6 25.8 14.2C25.8 11.9 23.9 10 21.6 10C19.2 10 17.3 11.9 17.3 14.2C17.3 16.6 19.2 18.5 21.6 18.5Z" fill="#fff"/><path d="M11.8 24.7C14.1 22.4 17.9 22.4 20.2 24.7C20.6 25.1 21.3 25.1 21.7 24.7C22 24.3 22 23.7 21.7 23.3C18.5 20.2 13.5 20.2 10.3 23.3C10 23.7 10 24.3 10.3 24.7C10.7 25.1 11.4 25.1 11.8 24.7Z" fill="#402A32"/><path d="M13.5 14.5C13.5 15.9 12.4 17 11 17C9.6 17 8.5 15.9 8.5 14.5C8.5 13.1 9.6 12 11 12C12.4 12 13.5 13.1 13.5 14.5Z" fill="#402A32"/><path d="M23.5 14.5C23.5 15.9 22.4 17 21 17C19.6 17 18.5 15.9 18.5 14.5C18.5 13.1 19.6 12 21 12C22.4 12 23.5 13.1 23.5 14.5Z" fill="#402A32"/>`,
  ),
  "👍": fluent(FLUENT_THUMB),
  "👎": fluent(`<g transform="rotate(180 16 16)">${FLUENT_THUMB}</g>`),
};

/** The flat vector icon for a marker as a `data:` URL, or null if it has no vector (→ render the
 *  literal character). Pure + deterministic. */
/** Whether a marker is a word: one of another app's that this app has no picture for. */
export function isWordMarker(icon: string): boolean {
  return !Object.hasOwn(MARKER_BODY, icon) && /\p{L}{2}/u.test(icon);
}
export function markerImage(icon: string): string | null {
  if (!Object.hasOwn(MARKER_BODY, icon)) return null; // a file can name a marker "constructor"
  const body = MARKER_BODY[icon];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16">${body}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
