import React from "react";
import "../../styles/r3-tabs.css";

// THE FRAME OF A SCREEN THAT IS OPENING (S161 round three). A tap shows this at once, under the screen's own header;
// the screen itself is drawn right behind it. Five plain boxes: nothing here reads data, listens or measures.
const HIDDEN = { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" };
export default function ScreenFrame({ name = "", head = false }) {
  return (
    <div className={head ? "r3-frame r3-frame--head" : "r3-frame"} data-screen-frame={name} role="status" aria-live="polite">
      <i /><i /><i /><i /><i />
      <span style={HIDDEN}>Loading…</span>
    </div>
  );
}
