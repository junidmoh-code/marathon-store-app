// Runs unlock-cases.txt against the iPhone's UnlockRules.swift. See scripts/test-unlock.sh.
import Foundation

var rules = UnlockRules(saved: nil), bad = 0, steps = 0, name = ""
for line in try String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8).split(separator: "\n") where !line.hasPrefix("#") {
    let half = line.components(separatedBy: " => "), w = half[0].split(separator: " ").map(String.init)
    if w[0] == "start" {
        name = String(line)
        rules = UnlockRules(saved: w[1] == "-" ? nil : .init(uid: w[1], on: w[2] == "on", faces: nil))
        continue
    }
    var does: [UnlockRules.Do] = []
    switch w[0] {
    case "said": does = rules.pageSaid(w[1] == "-" ? nil : w[1])
    case "page": rules.pageStarted()
    case "yes": does = rules.phoneSaidYes()
    case "no": does = rules.phoneSaidNo()
    case "changed": does = rules.facesChanged()
    case "slow": does = rules.signOutIsSlow()
    case "left": rules.left(at: Double(w[1])!)
    case "back": does = rules.cameBack(at: Double(w[1])!)
    case "choose": does = rules.choose(w[2] == "on", for: w[1])
    default: fatalError(String(line))
    }
    let saved = rules.saved.map { "\($0.uid) \($0.on ? "on" : "off")" } ?? "-"
    let got = "\(does.map { "\($0)" }.joined(separator: ",")) ; \(rules.leaving ? "leaving" : rules.shut ? "locked" : "open") ; \(saved)"
    steps += 1
    if got != half[1] { bad += 1; print("FAULT  \(name)\n       \(line)\n       got: \(got)") }
}
print("iPhone rules: \(steps) steps, \(bad) wrong")
exit(bad == 0 && steps > 0 ? 0 : 1)
