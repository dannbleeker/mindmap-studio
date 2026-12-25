import { t } from "../i18n/registry";
import "./themeDesignerMessages";
import { useRef, useState } from "react";
import { Button, Input } from "../design/primitives";
import { downloadBlob } from "../io/download";
import { readableTextOn } from "../mindmap/flow/style";
import type { BranchGrowth } from "../model/types";
import {
  type CustomTheme,
  getCustomThemes,
  inkFor,
  newCustomTheme,
  parseCustomTheme,
  saveCustomThemes,
} from "../store/customThemes";
import { useIsMobile } from "../useIsMobile";
import { Dialog } from "./Dialog";

// The custom-theme designer (C3). Edit a theme's name / 6-colour branch palette / background / node
// fill / font / branch weight with a live preview, save it (it then appears in the Theme dropdown after
// the built-ins), delete it, or export / import it as a .json. Self-contained + lazy-loaded so its
// storage plumbing stays out of the entry bundle. `onChange` re-reads the theme list (dropdown refresh);
// it gets the theme that was saved, if any.

// `label` is a getter: a plain `label: t("…")` here resolves ONCE at import and never follows a later
// `setLocale`. `value` (the actual CSS font-family, also the <option> value/React key) stays literal.
const FONTS: { value: string; label: string }[] = [
  {
    value: "",
    get label() {
      return t("panel.default");
    },
  },
  {
    value: "Inter, system-ui, sans-serif",
    get label() {
      return t("panel.sans");
    },
  },
  {
    value: "Georgia, 'Times New Roman', serif",
    get label() {
      return t("panel.serif");
    },
  },
  {
    value: "'Courier New', ui-monospace, monospace",
    get label() {
      return t("panel.mono");
    },
  },
];

/** Shown for a branch colour the theme does not have. */
const NO_COLOUR = "#888888";

export function ThemeDesignerDialog({
  onClose,
  onChange,
}: {
  onClose: () => void;
  onChange: (saved?: CustomTheme) => void;
}) {
  const isMobile = useIsMobile();
  const [themes, setThemes] = useState<CustomTheme[]>(() => getCustomThemes());
  const [draft, setDraft] = useState<CustomTheme>(() => newCustomTheme(t("theme.myTheme")));
  const fileRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");

  const set = (patch: Partial<CustomTheme>) => setDraft((d) => ({ ...d, ...patch }));
  const setPalette = (i: number, color: string) =>
    setDraft((d) => {
      // An imported theme can have fewer colours than there are swatches: those between get the one shown.
      const palette = Array.from(
        { length: Math.max(d.palette.length, i + 1) },
        (_, k) => d.palette[k] ?? NO_COLOUR,
      );
      palette[i] = color;
      return { ...d, palette };
    });

  const persist = (list: CustomTheme[], saved?: CustomTheme) => {
    const stored = saveCustomThemes(list);
    setProblem(stored ? "" : t("hint.notStored"));
    if (!stored) return;
    setThemes(list);
    onChange(saved);
  };
  const save = () => {
    const clean = { ...draft, name: draft.name.trim() || "My theme" };
    const list = themes.some((t) => t.id === clean.id)
      ? themes.map((t) => (t.id === clean.id ? clean : t))
      : [...themes, clean];
    persist(list, clean);
    setDraft(clean);
  };
  const remove = () => {
    persist(themes.filter((t) => t.id !== draft.id));
    setDraft(newCustomTheme(t("theme.myTheme")));
  };
  const exportJson = () =>
    downloadBlob(
      new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }),
      `${draft.name || "theme"}.json`,
    );
  const importJson = async (file: File) => {
    let theme: CustomTheme | null = null;
    // A theme is a few hundred bytes: refuse anything big.
    const parsed =
      file.size > 1024 * 1024
        ? null
        : await file
            .text()
            .then(JSON.parse)
            .catch(() => null);
    if (Array.isArray(parsed?.palette)) {
      const blank = newCustomTheme("Imported");
      // Give the imported theme a fresh id so it doesn't clobber an existing one.
      theme = parseCustomTheme({ ...blank, ...parsed, id: blank.id });
    }
    setProblem(theme ? "" : t("theme.notATheme"));
    if (theme) setDraft(theme);
  };

  const field = { display: "flex", alignItems: "center", gap: 8, fontSize: 13 } as const;
  const swatch = {
    width: 30,
    height: 26,
    padding: 1,
    border: "1px solid var(--ed-border)",
    borderRadius: 6,
    background: "var(--ed-card)",
    cursor: "pointer",
  } as const;

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("theme.themeDesigner")}
      style={{ width: "min(94vw, 540px)", padding: 20 }}
    >
      {themes.length > 0 ? (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: "var(--ed-muted)", marginBottom: 4 }}>
            {t("theme.yourThemes")}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {themes.map((t) => (
              <Button
                key={t.id}
                onClick={() => setDraft(t)}
                aria-pressed={t.id === draft.id}
                style={{
                  maxWidth: "100%",
                  overflowWrap: "anywhere",
                  ...(t.id === draft.id ? { border: "1px solid var(--ed-accent)" } : null),
                }}
              >
                {t.name}
              </Button>
            ))}
            <Button onClick={() => setDraft(newCustomTheme(t("theme.myTheme")))}>
              ＋ {t("panel.newTheme")}
            </Button>
          </div>
        </div>
      ) : null}

      <div
        style={{
          display: "grid",
          gap: 10,
          gridTemplateColumns: isMobile ? "minmax(0, 1fr)" : "minmax(0, 1fr) 180px",
        }}
      >
        {/* Controls */}
        <div style={{ display: "grid", gap: 8 }}>
          <div style={field}>
            <span style={{ width: 74 }}>{t("theme.name")}</span>
            <Input
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              aria-label={t("theme.themeName")}
              style={{ flex: 1 }}
            />
          </div>
          <div style={field}>
            <span style={{ width: 74 }}>{t("theme.palette")}</span>
            <div style={{ display: "flex", flexWrap: "wrap", flex: 1, gap: 4 }}>
              {Array.from({ length: 6 }, (_, i) => (
                <input
                  // biome-ignore lint/suspicious/noArrayIndexKey: the six palette slots are positional + fixed.
                  key={i}
                  type="color"
                  value={draft.palette[i] ?? NO_COLOUR}
                  onChange={(e) => setPalette(i, e.target.value)}
                  aria-label={t("theme.branchColourN", { n: i + 1 })}
                  style={swatch}
                />
              ))}
            </div>
          </div>
          <label style={field}>
            <span style={{ width: 74 }}>{t("panel.background")}</span>
            <input
              type="color"
              value={draft.background}
              onChange={(e) => set({ background: e.target.value })}
              aria-label={t("panel.backgroundColour")}
              style={swatch}
            />
          </label>
          <label style={field}>
            <span style={{ width: 74 }}>{t("theme.nodeFill")}</span>
            <input
              type="color"
              value={draft.nodeFill}
              onChange={(e) => set({ nodeFill: e.target.value })}
              aria-label={t("theme.nodeFillColour")}
              style={swatch}
            />
          </label>
          <label style={field}>
            <span style={{ width: 74 }}>{t("panel.font2")}</span>
            <select
              value={draft.fontFamily}
              onChange={(e) => set({ fontFamily: e.target.value })}
              aria-label={t("theme.themeFont")}
              style={{ flex: 1 }}
            >
              {FONTS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label style={field}>
            <span style={{ width: 74 }}>{t("panel.branchWeight")}</span>
            <select
              value={draft.branchGrowth}
              onChange={(e) => set({ branchGrowth: e.target.value as BranchGrowth })}
              aria-label={t("theme.themeBranchWeight")}
              style={{ flex: 1 }}
            >
              <option value="fine">{t("panel.fine")}</option>
              <option value="regular">{t("panel.regular")}</option>
              <option value="bold">{t("panel.bold")}</option>
            </select>
          </label>
        </div>

        {/* Live preview: the background with a root node, branch chips in the palette colours and, below
            them, a topic in the node fill. */}
        <div
          aria-label={t("theme.themePreview")}
          style={{
            forcedColorAdjust: "none",
            background: draft.background,
            borderRadius: 10,
            border: "1px solid var(--ed-border)",
            padding: 12,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            minHeight: 150,
            fontFamily: draft.fontFamily || undefined,
          }}
        >
          <div
            style={{
              background: draft.palette[0],
              color: inkFor(draft.palette[0]),
              borderRadius: 12,
              padding: "6px 14px",
              boxSizing: "border-box",
              maxWidth: "100%",
              overflowWrap: "anywhere",
              fontWeight: 700,
              fontSize: 13,
            }}
          >
            {draft.name || "Root"}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5, justifyContent: "center" }}>
            {draft.palette.map((c, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: positional palette swatches.
                key={i}
                style={{
                  background: c,
                  color: readableTextOn(c),
                  fontSize: 11,
                  borderRadius: 8,
                  padding: "2px 8px",
                }}
              >
                {t("theme.branch")}
              </span>
            ))}
          </div>
          <span
            style={{
              background: draft.nodeFill,
              color: inkFor(draft.nodeFill),
              border: `1.5px solid ${draft.palette[0]}`,
              fontSize: 11,
              borderRadius: 8,
              padding: "2px 8px",
            }}
          >
            {t("theme.topic")}
          </span>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
        <Button onClick={save}>{t("theme.saveTheme")}</Button>
        {themes.some((t) => t.id === draft.id) ? (
          <Button onClick={remove} style={{ color: "var(--ed-danger)" }}>
            {t("common.delete")}
          </Button>
        ) : null}
        <span style={{ flex: 1 }} />
        <Button onClick={exportJson}>{t("theme.downloadJson")}</Button>
        <Button onClick={() => fileRef.current?.click()}>{t("theme.importJson")}</Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importJson(f);
          }}
          style={{ display: "none" }}
        />
      </div>
      {problem ? (
        <p role="alert" style={{ margin: "8px 0 0", fontSize: 13, color: "var(--ed-danger)" }}>
          {problem}
        </p>
      ) : null}
    </Dialog>
  );
}
