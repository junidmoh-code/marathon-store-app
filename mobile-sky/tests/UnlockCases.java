package com.marathonclub.sky;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Collectors;

/** Runs unlock-cases.txt against Android's UnlockRules.java. See scripts/test-unlock.sh. */
class UnlockCases {
    static String word(UnlockRules.Do d) {
        return switch (d) { case SAVE -> "save"; case PROVE -> "prove"; case OPEN -> "open"; case SIGN_OUT -> "signOut"; case START_OVER -> "startOver"; case OFFER -> "offer"; };
    }

    public static void main(String[] a) throws Exception {
        UnlockRules rules = null;
        int bad = 0, steps = 0;
        String name = "";
        for (String line : Files.readAllLines(Path.of(a[0]))) {
            if (line.isBlank() || line.startsWith("#")) continue;
            String[] half = line.split(" => ", 2), w = half[0].trim().split(" +");
            if (w[0].equals("start")) {
                name = line;
                rules = new UnlockRules(w[1].equals("-") ? null : new UnlockRules.Choice(w[1], w[2].equals("on")));
                continue;
            }
            List<UnlockRules.Do> does = List.of();
            switch (w[0]) {
                case "said" -> does = rules.pageSaid(w[1].equals("-") ? null : w[1]);
                case "page" -> rules.pageStarted();
                case "yes" -> does = rules.phoneSaidYes();
                case "no" -> does = rules.phoneSaidNo();
                case "changed" -> does = rules.facesChanged();
                case "slow" -> does = rules.signOutIsSlow();
                case "left" -> rules.left(Long.parseLong(w[1]) * 1000);
                case "back" -> does = rules.cameBack(Long.parseLong(w[1]) * 1000, UnlockRules.AWAY);
                case "choose" -> does = rules.choose(w[2].equals("on"), w[1]);
                default -> throw new IllegalArgumentException(line);
            }
            UnlockRules.Choice c = rules.saved();
            String got = does.stream().map(UnlockCases::word).collect(Collectors.joining(",")) + " ; "
                    + (rules.leaving() ? "leaving" : rules.shut() ? "locked" : "open") + " ; " + (c == null ? "-" : c.uid() + (c.on() ? " on" : " off"));
            steps++;
            if (!got.equals(half[1])) { bad++; System.out.println("FAULT  " + name + "\n       " + line + "\n       got: " + got); }
        }
        // The camera or a file choice this app opened itself: 15 minutes instead of 5 (Android only).
        for (long minutes : new long[] { 14, 15 }) {
            UnlockRules r = new UnlockRules(new UnlockRules.Choice("A", true));
            r.pageSaid("A"); r.phoneSaidYes(); r.left(0); r.cameBack(minutes * 60_000, UnlockRules.AWAY_FOR_A_FILE);
            steps++;
            if (r.shut() != (minutes == 15)) { bad++; System.out.println("FAULT  file choice, " + minutes + " minutes"); }
        }
        System.out.println("Android rules: " + steps + " steps, " + bad + " wrong");
        System.exit(bad == 0 && steps > 0 ? 0 : 1);
    }
}
