# S31-EFTFLOAT — EFT hand floats while the Mac mini was down (Tue 8 Dec 2026)

**Outage:** the poller's last run before the outage was at 12:36 SAST. The mini came back at 21:29.
It caught up on 72 mailbox messages by 21:35, before this session started. At 22:18 the poller
(`com.marathon.cardreconpoll`, which runs both card recon and EFT ingestion) and `com.marathon.eftverdictwatch`
were stopped. Both were back on at about 22:27, after the blocks below.

## Hand floats on 8 Dec (eftPoolManualEntry): 12 entries, 9 by Junid, 3 by Jafer
No till sale bypassed the pool: all 4 stores are enforced, and `/eft_enforcement_breaches` has nothing new.

| # | Entered | By | Ref | Amount | Sale / slip | Store/till | Bank proof | Now |
|---|---|---|---|---|---|---|---|---|
| 1 | 10:17 | Junid | M KADODIA | R1260 | -P8JinCed_jt1BQxKg3z / S-60286 | pe/till-2 | none in mailbox | NO PROOF |
| 2 | 13:30 | Jafer | SALEEM | R2700 | -P8KQC4JN4jL-UlRWTzV / S-C01777 | concrete/till-3 | Nedbank 1069329f (12:43) | held (manual-twin) |
| 3 | 14:02 | Junid | P DLISANA | R630 | -P8KXGQEw4jBo08LkWcb / S-58140 | pe/till-1 | Capitec 478241ad (13:37) | held (manual-twin) |
| 4 | 14:38 | Junid | FATIMA | R1100 | -P8KfVyrNimXI3e_K4DR / S-57618 | trophy/till-1 | Absa 645c62f2 (14:08) | held (manual-twin) |
| 5 | 15:18 | Jafer | M SMITH | R450 | -P8KoUya_BjuRNR36mYw / S-C01785 | concrete/till-3 | none in mailbox | NO PROOF |
| 6 | 15:50 | Junid | Z MINISI | R680 | -P8KvIdr2sxHwfQ1UFVc / S-58153 | pe/till-1 | Capitec 16bd660a "Z MNISI" (15:47) | **was UNUSED, now USED (S31)** |
| 7 | 16:02 | Junid | YUSUF PE | R3300 | -P8L3Zk-SipYD9P-HtEQ / S-57632 | trophy/till-1 | none in mailbox | NO PROOF |
| 8 | 17:13 | Junid | STORE | R4600 | -P8LDWqeIiEwVc1ozNNO / S-60495 | pe/till-2 | FNB 86fcbf0f R2250 "STORE"? | proof blocked as ambiguous |
| 9 | 17:24 | Junid | T MFEKA | R1410 | -P8LFOnO7l42TlMwWByD / S-58164 | pe/till-1 | none in mailbox | NO PROOF |
| 10 | 17:25 | Junid | LORRAINE BRANDS | R1220 | -P8LGR8N4rnIzn6IWUV5 / S-57639 | trophy/till-1 | FNB 49c6257e (17:10) | held (manual-twin) |
| 11 | 17:26 | Junid | SHARLENE | R8200 | -P8LG0CTr3eF0BR67SWM / S-57638 | trophy/till-1 | Absa 9933e686 (17:22) | held (manual-twin) |
| 12 | 17:58 | Jafer | N NDLELA | R680 | **no sale yet**: entry still unmatched | — | Capitec d2f8084b (15:28) | proof held; the hand entry is the one spendable copy |

## Proofs that arrived during the outage and stay unused (no hand float)
| Received | Bank | Ref | Amount | Pool key |
|---|---|---|---|---|
| 13:45 | Standard Bank | NONKA | R1550 | 0ff16fc2 |
| 16:49 | Capitec | A LAMULA | R630 | 4f0d7f74 |
| 16:51 | Capitec | S MLAMBO | R1480 | f27c9634 |
| 17:12 | Capitec | Songezo Ncetshana | R1079 | 4cb2e9d4 |

Blocks were applied with `scripts/cardrecon/block-floated-proofs-20261208.cjs`. It uses the owner's existing
mark-as-used transaction (markUsedOutsidePosDecision) and fingerprint claim, with server time.
