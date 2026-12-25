import { useEffect, useMemo, useState } from "react";
import { modalOpen } from "../../modal";
import type { MindMapDoc } from "../../model/types";
import { CommandPalette } from "./CommandPalette";
import { MapDialogs, type PendingMapAction } from "./MapDialogs";
import { StartHeader } from "./StartHeader";
import { StartHome } from "./StartHome";
import { StartSidebar } from "./StartSidebar";
import { blankDoc } from "./docBuilders";
import { About } from "./sections/About";
import { AllMaps } from "./sections/AllMaps";
import { Examples } from "./sections/Examples";
import { ImportView } from "./sections/ImportView";
import { Layouts } from "./sections/Layouts";
import { Learn } from "./sections/Learn";
import { Recent } from "./sections/Recent";
import { Templates } from "./sections/Templates";
import { Trash } from "./sections/Trash";
import { startThemeVars } from "./tokens";
import type { StartContext, StartSection } from "./types";
import { useLibrary } from "./useLibrary";
import "./start.css";

const TITLES: Record<StartSection, string> = {
  start: "Start",
  all: "All maps",
  recent: "Recent",
  templates: "Templates",
  examples: "Examples",
  layouts: "Layouts",
  import: "Import",
  learn: "Learn mind mapping",
  about: "About",
  trash: "Trash",
};

export function StartScreen({
  dark,
  highContrast,
  onOpen,
  onImportFiles,
  onCheckForUpdates,
  showHint,
  maps,
}: {
  /** Resolved app appearance (Phase 8) — drives the Start chrome independently of the canvas theme. */
  dark: boolean;
  highContrast?: boolean;
  onOpen: (doc: MindMapDoc, layout?: string) => void;
  onImportFiles: (files: File[]) => void;
  onCheckForUpdates?: () => void;
  showHint?: (text: string) => void;
  /** The app's own library listing: a new one means the library changed from outside this screen. */
  maps: unknown[];
}) {
  const [section, setSection] = useState<StartSection>("start");
  const [visit, setVisit] = useState(0); // "All maps" in the sidebar leaves the folder that is open
  const [cmdk, setCmdk] = useState(false);
  const [rev, setRev] = useState(0);
  const [pending, setPending] = useState<PendingMapAction>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `maps` is the trigger; the lists re-read the library.
  useEffect(() => setRev((r) => r + 1), [maps]);
  const mapCount = useLibrary(rev).length;
  // A brand-new user hasn't completed a first edit, so the one-shot first-run flag is still unset.
  // Combined with a near-empty library, that's the signal for the "New here?" onboarding banner (O9).
  const firstRunSeen = (() => {
    try {
      return localStorage.getItem("mindmap-first-run-seen") === "1";
    } catch {
      return true; // can't read storage → assume seen, don't nag
    }
  })();
  const showNewHere = mapCount <= 1 && !firstRunSeen;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdk((v) => !v && !modalOpen()); // not behind a dialog
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const ctx: StartContext = useMemo(
    () => ({
      onOpen,
      onImportFiles,
      go: setSection,
      libraryRev: rev,
      onLibraryChange: () => setRev((r) => r + 1),
      openCommandPalette: () => setCmdk(true),
      requestRename: (id, title) => setPending({ kind: "rename", id, title }),
      requestDelete: (id, title) => setPending({ kind: "delete", id, title }),
      requestMove: (id, title) => setPending({ kind: "move", id, title }),
      onCheckForUpdates,
      showHint,
      showNewHere,
    }),
    [onOpen, onImportFiles, rev, onCheckForUpdates, showHint, showNewHere],
  );

  return (
    <div
      className="start"
      data-theme={dark ? "dark" : "light"}
      style={startThemeVars(dark, highContrast)}
    >
      <StartSidebar
        active={section}
        mapCount={mapCount}
        onNavigate={(to) => {
          setSection(to);
          setVisit((n) => n + 1);
        }}
        onNewMap={() => onOpen(blankDoc())}
      />
      <div className="st-main">
        <StartHeader title={TITLES[section]} onCommand={() => setCmdk(true)} />
        <div key={section} className="st-scroll">
          {section === "start" ? <StartHome ctx={ctx} /> : null}
          {section === "all" ? <AllMaps key={visit} ctx={ctx} /> : null}
          {section === "recent" ? <Recent ctx={ctx} /> : null}
          {section === "templates" ? <Templates ctx={ctx} /> : null}
          {section === "examples" ? <Examples ctx={ctx} /> : null}
          {section === "layouts" ? <Layouts ctx={ctx} /> : null}
          {section === "import" ? <ImportView ctx={ctx} /> : null}
          {section === "learn" ? <Learn /> : null}
          {section === "about" ? <About onCheckForUpdates={onCheckForUpdates} /> : null}
          {section === "trash" ? <Trash ctx={ctx} /> : null}
        </div>
      </div>
      {cmdk ? <CommandPalette ctx={ctx} onClose={() => setCmdk(false)} /> : null}
      <MapDialogs
        pending={pending}
        onClose={() => setPending(null)}
        onDone={() => setRev((r) => r + 1)}
        showHint={showHint}
      />
    </div>
  );
}
