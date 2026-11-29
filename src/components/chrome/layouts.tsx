import { DocButtons, ExportButton, HistoryButton, LibraryButton, MicButton, PenSwatches, ReplySide, SettingsButton, UndoRedo, type ChromeProps, type LayoutId } from "./parts.tsx";

function Capsule(p: ChromeProps) {
  return (
    <>
      <div className="brand">
        <img src="/icons/icon-512.png" alt="LearnAssist" width={44} height={44} />
      </div>
      <div className="c1-bar glass" role="toolbar" aria-label="Tools">
        <DocButtons {...p} />
        <LibraryButton {...p} />
        <span className="sep" />
        <PenSwatches {...p} />
        <span className="sep" />
        <UndoRedo {...p} />
        <span className="sep" />
        <ExportButton {...p} />
        <SettingsButton {...p} />
      </div>
      <div className="c1-mic glass">
        <MicButton {...p} />
        <HistoryButton {...p} />
      </div>
      <ReplySide {...p} className="c1-side" />
    </>
  );
}

function Rail(p: ChromeProps) {
  return (
    <>
      <nav className="c3-rail glass" aria-label="Tools">
        <div className="logo" aria-hidden>
          L
        </div>
        <DocButtons {...p} />
        <LibraryButton {...p} />
        <span className="sep h" />
        <PenSwatches {...p} />
        <span className="sep h" />
        <UndoRedo {...p} />
        <span className="sep h" />
        <ExportButton {...p} />
        <SettingsButton {...p} />
        <span className="grow" />
        <HistoryButton {...p} />
        <MicButton {...p} />
      </nav>
      <ReplySide {...p} className="c3-side" />
    </>
  );
}

export const LAYOUTS: Record<LayoutId, typeof Capsule> = { capsule: Capsule, rail: Rail };
