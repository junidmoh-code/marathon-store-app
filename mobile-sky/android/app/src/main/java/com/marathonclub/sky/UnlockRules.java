package com.marathonclub.sky;

import java.util.List;
import java.util.Objects;

/**
 * The rules of the fingerprint lock, and nothing else: no screen, no clock and no sensor in here, so they can be tested as they
 * are. The same rules, with the reasons, are in ios/MarathonSky/UnlockRules.swift; mobile-sky/scripts/test-unlock.sh tests both.
 */
final class UnlockRules {
    record Choice(String uid, boolean on) { }
    enum Do { SAVE, PROVE, OPEN, SIGN_OUT, START_OVER, OFFER }

    /** A call, a message or a price check elsewhere is mostly shorter than the first; a phone left on a counter is longer.
     *  The second is for the camera or file choice this app itself opened: on Android those are other apps. */
    static final long AWAY = 5 * 60_000, AWAY_FOR_A_FILE = 15 * 60_000;

    private Choice saved;
    private boolean shut, leaving, freshPage, told; // told: the page has said who is signed in
    private String user;                            // null: nobody, or not told yet
    private long leftAt = -1;

    /** A new start of the app is always locked when the lock is on. */
    UnlockRules(Choice saved) { this.saved = saved; shut = saved != null && saved.on(); }

    Choice saved() { return saved; }
    boolean shut() { return shut; }
    boolean leaving() { return leaving; }
    String user() { return user; }
    boolean isOn() { return saved != null && saved.on() && saved.uid().equals(user); }
    /** The picture in the list of open apps is covered whenever there is something behind the lock. */
    boolean hidesPicture() { return shut || saved != null && saved.on() && !(told && user == null); }

    void left(long now) { if (leftAt < 0) leftAt = now; }

    List<Do> cameBack(long now, long limit) {
        if (!shut && hidesPicture() && leftAt >= 0 && now - leftAt >= limit) { shut = true; freshPage = false; }
        leftAt = -1;
        return shut && !leaving ? List.of(Do.PROVE) : List.of();
    }

    /** The phone itself said yes. The page has no way to say this. */
    List<Do> phoneSaidYes() {
        if (!shut || leaving) return List.of();
        if (user != null && (saved == null || !user.equals(saved.uid()))) return refuse();
        shut = false;
        return List.of(Do.OPEN);
    }

    /** Failed or cancelled: the normal sign-in, never the open app. */
    List<Do> phoneSaidNo() { return shut && !leaving ? refuse() : List.of(); }

    /** A finger or face was added, or all were removed: the old yes no longer counts. Sign in once, then the app asks again. */
    List<Do> facesChanged() {
        if (!shut || leaving) return List.of();
        saved = null;
        refuse();
        return List.of(Do.SAVE, Do.SIGN_OUT);
    }

    private List<Do> refuse() { leaving = true; freshPage = false; return List.of(Do.SIGN_OUT); }

    /** The sign-out has not answered: start the page again, still locked, and ask again. */
    List<Do> signOutIsSlow() { return leaving ? List.of(Do.START_OVER) : List.of(); }

    void pageStarted() { freshPage = true; }

    List<Do> pageSaid(String uid) {
        String before = user;
        boolean first = !told;
        user = uid;
        told = true;
        if (shut) {
            if (uid != null) return leaving || saved == null || !uid.equals(saved.uid()) ? refuse() : List.of();
            // Nobody is signed in. Only a page that started under the lock is believed; an older one is started again first.
            if (!freshPage) { leaving = true; return List.of(Do.START_OVER); }
            shut = leaving = false;
            return List.of(Do.OPEN);
        }
        if (uid == null) {
            // Signed out in the open app: a yes is forgotten. A no is kept, so the same person is not asked at every sign-in.
            if (before == null || saved == null || !saved.on() || !Objects.equals(saved.uid(), before)) return List.of();
            saved = null;
            return List.of(Do.SAVE);
        }
        if (saved != null && !saved.uid().equals(uid)) {
            if (saved.on() && first) { shut = true; return refuse(); } // unlocked for one account, another one is there
            saved = null;
            return List.of(Do.SAVE, Do.OFFER);
        }
        return saved == null ? List.of(Do.OFFER) : List.of();
    }

    /** The answer to the offer, or the switch in Settings. Turning it on or off comes here only after the phone said yes. */
    List<Do> choose(boolean on, String uid) {
        if (shut || !uid.equals(user)) return List.of();
        saved = new Choice(uid, on);
        return List.of(Do.SAVE);
    }
}
