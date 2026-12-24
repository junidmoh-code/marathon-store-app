// ─── DEVICE CODES: WHICH PHONE BELONGS TO WHOM (P25-team) ─────────────────────
// Today's DeviceCodesCard (#admin/devices), drawn again. The list call, making a
// code and revoking are the old card's own, lifted word for word into
// device/DeviceCodesCard.engine.jsx and run by DeviceCodesHost: everything goes
// through deviceEnrolmentAdmin, as today, and nothing else is read.
import React, { useEffect } from "react";
import { when } from "../../device/DeviceCodesCard";
import { deviceGatesOn } from "../../device/deviceGatesSwitch";
import { useRoot } from "../engine";
import { NOT_TESTED, NotTested, mayMakeCodes, mayWrite, useDeviceCodes } from "../hosts/P25-team.jsx";
import { Button, Group, IconButton, Page, Row, Segmented, Sheet, SkeletonRows, State, Warn, showToast } from "../kit";
import { CheckRow, CurrentAppRow, Field } from "../parts";

const s = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** A switch row fills the row's width, so each choice has room and its words stay clear of its edges. */
const SEG_FILL = { flex: 1, minWidth: 0 };

export function DeviceCodes() {
  const app = useRoot(), C = useDeviceCodes();
  // A make or revoke that failed: today a red box until the next try; here a message that stays until it is closed.
  useEffect(() => { if (C?.err) showToast({ bad: true, text: C.err }, 0); }, [C?.err]);
  if (!app || (mayMakeCodes(app) && !C)) return <Page title="Device Codes"><SkeletonRows n={6} photo={29} /></Page>;
  if (!mayMakeCodes(app)) return <Page title="Device Codes"><State icon="warning" title="Not Authorized" text="Only the owner, or a device whose person may make codes, can open this." action={{ text: "Owner: Sign In with Google", onClick: () => { window.location.hash = "#admin"; } }} />   {/* as today: #admin/devices shows the owner sign-in to someone who may not open it (AdminSignInScreen); the new app's sign-in lives at #admin */}</Page>;

  const { list, now } = C, busy = !!C.busy;
  const refresh = <IconButton icon="restock" label="Refresh" data-act="refresh" disabled={list.loading} onClick={C.load} />;
  const shared = C.kind === "shared", on = mayWrite("make-code"), onRevoke = mayWrite("revoke");
  const create = () => { if (!mayWrite("make-code")) return; C.create(); };
  const revoke = (kind, id) => { if (!mayWrite("revoke")) return; C.revoke(kind, id); };
  const make = <div className="nx-foot"><Button busy={C.busy === "create"} disabled={!C.name.trim() || busy || !on} data-act="make-code" onClick={create}>Make Code</Button>{!on && <NotTested />}</div>;
  const none = (text) => <Row title={<span className="nx-l2">{text}</span>} />;
  return (
    <Page title="Device Codes" trail={refresh} footer={make}>
      <CurrentAppRow screen="you.devices" may={[on, onRevoke]} />
      <Group>
        {!deviceGatesOn() && <div className="nx-row" data-testid="device-codes-paused"><Warn text="Device codes are paused. No phone is asked for a code, so codes made or revoked here change nothing until the feature is switched back on." /></div>}
      </Group>

      {/* ── Make a code ── */}
      <Group header="Make a Code" footer="Every phone on the shared login needs its own code. A person's code works on up to 2 devices; a shop device's code on 1.">
        <div className="nx-row"><div style={SEG_FILL}><Segmented label="Code for" options={[["person", "A Person"], ["shared", "A Shop Device"]]} value={C.kind} onChange={C.setKind} /></div></div>
        <Field label={shared ? "Device" : "Name"} value={C.name} onChange={C.setName} maxLength={40} placeholder={shared ? "e.g. Hub 2 tablet" : "Person's name"}
          aria-label={shared ? "Device name" : "Person's name"} onEnter={create} data-testid="code-name" />
      </Group>
      <Group header="Division This Device Works In">
        <div className="nx-row" role="radiogroup" aria-label="Section"><div style={SEG_FILL}><Segmented label="Section" options={[1, 2].map((n) => [n, C.sectionLabel(n)])} value={C.section} onChange={C.setPickedSection} /></div></div>
        {app.isSuperAdmin && !shared && <CheckRow title="Can make and revoke codes" on={C.maker} onChange={C.setMaker} data-testid="code-maker" />}
      </Group>

      {/* ── Devices ── */}
      {list.error ? (
        <State icon="warning" title="The List Did Not Load" text={list.error} action={{ text: "Try Again", onClick: C.load }} />
      ) : list.loading && !list.devices.length ? <SkeletonRows n={4} photo={29} /> : (
        <>
          <Group header={`Devices (${C.activeDevices.length})`} footer={onRevoke ? undefined : `Revoke: ${NOT_TESTED}.`}>
            {!list.loading && !C.activeDevices.length && none("No devices enrolled yet.")}
            {C.activeDevices.map((d) => (
              <Row key={d.deviceId} data-device-row={d.deviceId}
                title={`${d.personName || "—"}${d.kind === "shared" ? " (shop device)" : ""}`}
                sub={<>{d.deviceType || "Unknown device"} · {C.sectionLabel(d.section)}<br />Enrolled {when(d.enrolledAtMs, now)} · Last seen {when(d.lastSeenAtMs, now)} · {s(d.rejectCount, "reject")}</>}
                right={<button type="button" className="nx-cap nx-cap--grey nx-red" data-act="revoke-device" aria-label={`Revoke ${d.personName || "this"} device${onRevoke ? "" : `. ${NOT_TESTED}`}`} title={onRevoke ? undefined : NOT_TESTED} disabled={busy || !onRevoke} aria-busy={C.busy === `device:${d.deviceId}` || undefined} style={{ position: "relative" }} onClick={() => revoke("device", d.deviceId)}><RevokeText busy={C.busy === `device:${d.deviceId}`} /></button>} />
            ))}
          </Group>
          <Group header="People and Shop Devices" footer={onRevoke ? undefined : `Revoke: ${NOT_TESTED}.`}>
            {!list.loading && !list.people.length && none("No codes made yet.")}
            {list.people.map((p) => (
              <Row key={p.personId} data-person-row={p.personId}
                title={<span className={p.status === "active" ? undefined : "nx-l3"}>{p.name}{p.kind === "shared" ? " (shop device)" : ""}{p.canManageCodes ? " · makes codes" : ""} · {C.sectionLabel(p.section)}</span>}
                sub={p.status === "active"
                  ? `Code on ${p.devices} of ${s(p.maxDevices, "device")} · made ${when(p.createdAtMs, now)}${p.createdBy ? ` by ${p.createdBy}` : ""}`
                  : `Revoked ${when(p.revokedAtMs, now)}`}
                right={p.status === "active" ? <button type="button" className="nx-cap nx-cap--grey nx-red" data-act="revoke-person" aria-label={`Revoke ${p.name}${onRevoke ? "" : `. ${NOT_TESTED}`}`} title={onRevoke ? undefined : NOT_TESTED} disabled={busy || !onRevoke} aria-busy={C.busy === `person:${p.personId}` || undefined} style={{ position: "relative" }} onClick={() => revoke("person", p.personId)}><RevokeText busy={C.busy === `person:${p.personId}`} /></button> : null} />
            ))}
          </Group>
          <Group header={`Revoked Devices (${C.oldDevices.length})`}>
            {C.oldDevices.map((d) => (
              <Row key={d.deviceId} title={<span className="nx-l2">{d.personName || "—"} · {d.deviceType || "Unknown device"}</span>}
                sub={`Revoked ${when(d.revokedAtMs, now)}${d.revokedBy ? ` by ${d.revokedBy}` : ""} · ${s(d.rejectCount, "reject")}`} />
            ))}
          </Group>
        </>
      )}

      {/* The owner's email status comes with the list, so it sits under it: arriving late, it pushes nothing down. */}
      <Group>
        {list.email && <Row data-email-status="" title="Emails to the Owner" value={`Last sent ${when(list.email.lastSentAtMs, now)}`}
          sub={list.email.queued ? `${list.email.queued} waiting. They go out together, at most every 31 minutes.` : undefined} />}
      </Group>

      {/* The new code: shown once, over the screen, until Done. Only Done (or ✕) closes it, so it is not lost by a stray tap. */}
      <Sheet open={!!C.made} onClose={() => C.setMade(null)} sticky title={C.made ? `Code for ${C.made.name}` : " "} detent="content"
        footer={<Button data-act="code-done" onClick={() => C.setMade(null)}>Done</Button>}>
        {C.made && (
          <Group footer={`Give this to ${C.made.name}. It is shown only now: write it down or hand it over before you close this.${C.made.kind === "shared" ? " It works on one device." : " It works on up to 2 devices."} The device will work in ${C.sectionLabel(C.made.section)}.`}>
            <div className="nx-row" role="status" style={{ justifyContent: "center" }}><span className="nx-t-lt nx-num" data-new-code="" style={{ letterSpacing: "0.3em" }}>{C.made.code}</span></div>
          </Group>
        )}
      </Sheet>
    </Page>
  );
}

/** "Revoke", or while that one is being revoked a spinner over the same word kept invisible, so the capsule keeps its width. */
const RevokeText = ({ busy }) => (busy
  ? <><span aria-hidden="true" style={{ visibility: "hidden" }}>Revoke</span><span className="nx-spin" role="status" aria-label="Revoking" style={{ position: "absolute", inset: 0, margin: "auto" }} /></>
  : "Revoke");
