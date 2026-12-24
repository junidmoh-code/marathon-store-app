#!/usr/bin/env node
// READ ONLY. The blocked-customer list against every real website order of the last N days (default 30),
// with `activeFrom` set aside so past orders are matched too. Prints order numbers and what matched; no
// customer detail. Writes nothing anywhere.
//   node scripts/shopify/block-list-dry-run.mjs [days]      (SHOPIFY_STORE=concrete for that store)
import { graphql } from "./client.mjs";
import { STORE } from "./storeConfig.mjs";
import { loadList, matchOrder, blockDir } from "./onlineOrders/blockList.mjs";
import { fetchOrdersUpdatedSince } from "./onlineOrders/shopifyOrders.mjs";

const days = Number(process.argv[2]) || 30;
const since = Date.now() - days * 86400e3;
const list = { ...loadList(blockDir()), activeFromMs: 0 };
// The poller's own query and fields, so what is checked here is what the poller would see.
const orders = await fetchOrdersUpdatedSince(graphql, { sinceMs: since, createdSinceMs: since, maxPages: 2000 });
const hits = orders.map((o) => ({ o, hit: matchOrder(o, list) })).filter((x) => x.hit);
console.log(`${STORE.key}: ${orders.length} orders created in the last ${days} days checked; ${hits.length} matched`);
for (const { o, hit } of hits) console.log(`  ${o.name} ${o.createdAt.slice(0, 10)} matched on ${hit.by.join(", ")}`);
