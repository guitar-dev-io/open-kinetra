import { getUi, setUi } from "../store";

/** Switch between the timeline and the state machine editor; shared by both bottom panels. */
export function BottomTabs() {
  const { bottomTab } = getUi();
  return (
    <div className="mode small" role="tablist">
      <button type="button" role="tab" aria-selected={bottomTab === "timeline"} className={bottomTab === "timeline" ? "on" : ""} onClick={() => setUi({ bottomTab: "timeline", smPreview: false })}>
        Timeline
      </button>
      <button type="button" role="tab" aria-selected={bottomTab === "sm"} className={bottomTab === "sm" ? "on" : ""} onClick={() => setUi({ bottomTab: "sm" })}>
        State machine
      </button>
    </div>
  );
}
