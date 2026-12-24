// ─── OFFLINE COPIES (P30-network: you.mirror) ────────────────────────────────
// Today's screen: src/components/admin/MirrorFleetCard.jsx "Mirror Fleet", #admin/mirror (lines A151, C201).
// Owner only: the card's own check is in its hook (the host); a refused viewer reads nothing.
//
// The reads (the device list, the off map and seven days of rejects, read once and on Refresh), the
// two small listeners (the fleet switch, the quarantine flags) and the writes (the fleet switch,
// one device off, quarantine) are the card's hook, lifted word for word (useMirrorFleetEngine). The
// words for a device are the card's own exported functions (deviceState, storageWords, guardWords).
import React from "react";
import { MB, rejectWords } from "../../components/admin/MirrorFleetCard.engine.jsx";
import { ago, deviceState, guardWords, isEvicting, storageWords } from "../../components/admin/MirrorFleetCard.jsx";
import { deviceGatesOn } from "../../device/deviceGatesSwitch";
import { deviceOffVerdict } from "../../offline/deviceOff";
import { useMirrorFleet } from "../hosts/P30-network.jsx";
import { Alert, Group, Page, Row, State, Warn } from "../kit";
import { CurrentAppRow } from "../parts";
import { RULE_TEXT } from "../hosts/P30-network-mirror-rules.jsx";
import { Lines, mayWrite, only, Stopped, useAllAnswered, Waiting, withNote, writeGate } from "./P30-network-bits.jsx";

const Pre = ({ children }) => <pre className="nx-t-c1 nx-l2" style={{ margin: 0, padding: "10px 16px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children}</pre>;

const TITLE = "Offline Copies";
// The card's colours, as the app's words for them.
const TONE = { "#30d158": "nx-green", "#ff453a": "nx-red", "#ff9f0a": "nx-yellow", "#ffd60a": "nx-yellow", "#0a84ff": "nx-amber", "#8e8e93": "nx-l2", "#f2f2f7": "" };
const tone = (hex) => TONE[hex] ?? "";
// The leg's own words come with the card's guardWords; with no reason it is the leg alone.
const legWords = (leg) => guardWords({ leg, reason: "" }).trim();

function Device({ d, now, mirrorOff, onToggleOff, busy, quarantined, onQuarantine, qBusy, rejects, rejectsReady, G, dim }) {
  const s = deviceState(d, now, mirrorOff), storage = storageWords(d.storage, now), w = rejectsReady === true ? rejectWords(rejects, now) : null;
  return (
    <div data-inactive={dim ? "" : undefined} style={dim ? { opacity: 0.45 } : undefined}>{/* today: a device not heard from in a week is dimmed */}
    <Group header={`${d.label || d.deviceId} · ${MB(d.bytesToday || 0)} today`}>
      <Lines tone=" ">
        {quarantined && <span className="nx-yellow" style={{ display: "block", fontWeight: 600 }}>{deviceGatesOn()
          ? 'QUARANTINED: this device shows "Show this screen to Junid" until released'
          : "QUARANTINED (paused): the flag is kept, but the device works normally while device gates are paused"}</span>}
        {w && <span data-testid="device-rejects" className={tone(w.tone)} style={{ display: "block", fontWeight: 600 }}>{w.text}</span>}
        <span className={tone(s.tone)} style={{ display: "block" }}>{s.text}</span>
        {storage && <span className={isEvicting(d, now) ? "nx-red" : "nx-l2"} style={{ display: "block" }}>{storage}</span>}
        <span className="nx-l2" style={{ display: "block" }}>
          {(d.rows || 0).toLocaleString()} records
          {d.photos != null && ` · ${d.photos.toLocaleString()} pictures`}
          {` · synced ${ago(d.lastSyncAt, now)}`}
          {` · reported ${ago(d.at, now)}`}
          {Array.isArray(d.failing) && d.failing.length > 0 && (
            ` · failing: ${d.failing.map((f) => `${legWords(f.leg)} ×${f.attempts}${f.benched ? " (stopped)" : ""}${f.message ? `, ${f.message}` : ""}`).join("; ")}`
          )}
          {d.build ? ` · build ${String(d.build).slice(0, 12)}` : " · build unknown"}
          {` · ${d.email || "no account"} · id ${d.deviceId}`}
        </span>
      </Lines>
      <Row button title={busy ? "Saving…" : mirrorOff ? "Allow This Device to Mirror Again" : "Stop This Device Mirroring"} value={G.deviceOff.note} disabled={G.deviceOff.off || busy} data-act="device-off"
        onClick={only("mirror.deviceOff", () => onToggleOff(d.deviceId, !mirrorOff))} />
      {onQuarantine && <Row button red={!quarantined} title={qBusy ? "…" : quarantined ? "Release This Device" : "Quarantine This Device"} value={G.quarantine.note} disabled={G.quarantine.off || qBusy} data-act="quarantine"
        onClick={only("mirror.quarantine", () => onQuarantine(d.deviceId, !quarantined))} />}
    </Group>
    </div>
  );
}

export function MirrorFleet() {
  const E = useMirrorFleet();
  // Drawn once the switch, the quarantine flags, the device list and its rejects have answered: the switch's button
  // (known only then) pushed Refresh and everything under it down.
  const answered = useAllAnswered(E?.engineReady === true && (E.switchOn !== null || !!E.denied) && E.flagsReady !== null
    && !E.state?.loading && (!!E.state?.error || E.rejects?.ready !== null));
  if (E?.engineReady !== true) return <Stopped title={TITLE} v={E} />;
  if (!answered) return <Waiting title={TITLE} />;
  const { state, switchOn, denied, confirming, flipping, flipError, offError, flagsReady, flagError, flagBusy, rejects, everyDevice, devices, inactive,
    serving, bytes, tripped, evicting, isFlagged, flaggedUnknown, rowProps, offMap, offBusy, now } = E;
  // One switch per write (P30-network-bits.jsx): each stays off, with "Not tested yet", until its own same-writes job and review pass.
  const G = { fleet: writeGate("mirror.fleet"), deviceOff: writeGate("mirror.deviceOff"), quarantine: writeGate("mirror.quarantine") };
  const listed = new Set(everyDevice.map((d) => d.deviceId));
  const unlisted = rejects.ready === true ? Object.entries(rejects.byDevice).filter(([id]) => !listed.has(id)) : [];
  const row = (d) => <Device key={d.deviceId} d={d} now={now} mirrorOff={deviceOffVerdict(offMap[d.deviceId])} onToggleOff={E.toggleOff} busy={offBusy === d.deviceId} G={G} {...rowProps(d)} />;
  const dimRow = (d) => <Device key={d.deviceId} d={d} now={now} mirrorOff={deviceOffVerdict(offMap[d.deviceId])} onToggleOff={E.toggleOff} busy={offBusy === d.deviceId} G={G} dim {...rowProps(d)} />;

  return (
    <Page title={TITLE}>
      <CurrentAppRow screen="you.mirror" may={[mayWrite("mirror.fleet"), mayWrite("mirror.deviceOff"), mayWrite("mirror.quarantine")]} />
      <Group header="The Fleet Switch" footer={<>A change takes effect on every open device within a second. No reload, no deploy. A device that is offline keeps serving the copy it has until it can hear otherwise.{flipError && <Warn text={`Could not change it: ${flipError}`} />}{offError && <Warn text={`Could not change that device: ${offError}`} />}</>}>
        <Row title={<span className={switchOn === false ? "nx-yellow" : switchOn ? "nx-green" : ""}>
          {switchOn === null && (denied ? "Cannot read it: the rule below is not pasted yet" : "Reading…")}
          {switchOn === true && "ON: devices serve from their own copy"}
          {switchOn === false && "OFF: every device is reading live"}
        </span>} />
        {switchOn !== null && <Row button red={switchOn} title={switchOn ? "Turn the Mirror OFF for Every Device" : "Turn the Mirror Back ON"} value={G.fleet.note} disabled={G.fleet.off} data-act="fleet-switch" onClick={only("mirror.fleet", () => E.setConfirming(true))} />}
      </Group>

      <Group footer="Each device reports its own health. Nothing here is a live subscription except the switch above.">
        <Row button title={state.loading ? "Reading…" : "Refresh"} data-act="refresh" onClick={E.load} />
      </Group>

      {(!deviceGatesOn() || flagsReady === false || flagError || rejects.ready === false) && (
        <Group>
          {!deviceGatesOn() && <Lines tone="nx-yellow"><span data-testid="quarantine-paused">Device quarantine is paused (src/device/deviceGatesSwitch.js). A flag set here is saved but does nothing until it is revived.</span></Lines>}
          {flagsReady === false && <Lines tone="nx-red">Cannot read the quarantine list, so the quarantine buttons are hidden.</Lines>}
          {flagError && <Lines tone="nx-red">Could not change the quarantine: {flagError}</Lines>}
          {rejects.ready === false && <Lines>Reject counts per device appear once the device-reject rule is pasted in the Firebase console (scripts/device-quarantine/print-device-quarantine-rules.mjs).</Lines>}
        </Group>
      )}

      {unlisted.length > 0 && (
        <Group header="Rejects From Phones Not in the List Below">
          {unlisted.map(([id, r]) => (
            <Row key={id} title={<span style={{ overflowWrap: "anywhere" }}>{`id ${id}`}</span>} sub={withNote(rejectWords(r, now).text, G.quarantine.note)} data-testid="unlisted-rejects"
              right={flagsReady === true ? <button type="button" className="nx-cap nx-cap--grey" disabled={G.quarantine.off || flagBusy === id} title={G.quarantine.note || undefined} data-act="quarantine-unlisted"
                onClick={only("mirror.quarantine", () => E.setQuarantine(id, !isFlagged(id)))}>{flagBusy === id ? "…" : isFlagged(id) ? "Release" : "Quarantine"}</button> : null} />
          ))}
        </Group>
      )}
      {flaggedUnknown.length > 0 && (
        <Group header="Quarantined, but Not in the List Below">
          {flaggedUnknown.map((id) => (
            <Row key={id} title={<span className="nx-t-fn" style={{ overflowWrap: "anywhere" }}>{id}</span>} sub={G.quarantine.note}
              right={<button type="button" className="nx-cap nx-cap--grey" disabled={G.quarantine.off || flagBusy === id} title={G.quarantine.note || undefined} data-act="release-unknown" onClick={only("mirror.quarantine", () => E.setQuarantine(id, false))}>Release</button>} />
          ))}
        </Group>
      )}

      {state.error === "denied" && (
        <Group header="The Database Rules for the Mirror Fleet Are Not Pasted Yet"
          footer={'Without them no device can read the switch, and a device that has never read it does not mirror at all, so the fleet is simply reading live. Add this beside "insights_log":'}>
          <Pre>{RULE_TEXT}</Pre>
        </Group>
      )}
      {state.error && state.error !== "denied" && <Group footer={<Warn text={`Could not read the fleet: ${state.error}`} />}><Row title="Not Read" /></Group>}
      {!state.loading && !state.error && everyDevice.length === 0 && (
        <State icon="phone" title="No Device Yet" text="No device has reported yet. A device reports as soon as its copy has finished downloading, and then a few times a day." />
      )}

      {everyDevice.length > 0 && (
        <>
          <Group footer={<>
            {evicting.length > 0 && <Warn text={`${evicting.length} device(s) had their copy deleted by the browser today: ${evicting.map((d) => `${d.label || d.deviceId}${d.downloading ? " (downloading it again now)" : ""}`).join(", ")}.`} />}
            {tripped.length > 0 && <Warn text={`${tripped.length} device(s) found something wrong with part of their copy. They are reading that part live from the database until it downloads again: nothing is lost and nothing is wrong on their screens.`} />}
          </>}>
            <Row title="Devices" value={String(devices.length)} />
            <Row title="Serving Locally" value={<span className={devices.length > 0 && serving === devices.length ? "nx-green" : "nx-yellow"}>{serving}</span>} />
            <Row title="Bytes Today" value={MB(bytes)} />
            <Row title="Evicting" value={<span className={evicting.length ? "nx-red" : "nx-green"}>{evicting.length}</span>} />
          </Group>
          {devices.map(row)}
        </>
      )}

      {inactive.length > 0 && (
        <>
          <Group header={`Not Heard From in a Week (${inactive.length}): Not Counted Above`}><Row title="Each comes back the moment it reports again." /></Group>
          {inactive.map(dimRow)}
        </>
      )}

      <Alert open={confirming} title={switchOn ? "Turn the Mirror Off?" : "Turn the Mirror On?"}
        message={switchOn ? "Every device drops to live reads immediately. Nothing is deleted: the copies stay on the devices, so turning it back on costs nobody another download." : "Every device goes back to serving from the copy it already holds."}
        buttons={[{ text: "Cancel", onClick: () => E.setConfirming(false) }, { text: flipping ? "…" : switchOn ? "Yes, Turn It Off" : "Yes, Turn It On", red: !!switchOn, bold: true, disabled: G.fleet.off || flipping, onClick: only("mirror.fleet", () => E.flip(!switchOn)) }]} />
    </Page>
  );
}
