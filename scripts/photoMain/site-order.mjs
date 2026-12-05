#!/usr/bin/env node
// READ-ONLY: the photo order Shopify holds for given Shopify product numbers (Admin GraphQL read, the app's own client).
//   node scripts/photoMain/site-order.mjs <numericId> [...]   → JSON { id: { handle, images:[url...] } }
import { graphql } from "../shopify/client.mjs";
const out = {};
for (const id of process.argv.slice(2)) {
  const d = await graphql(`query($id:ID!){ product(id:$id){ handle status media(first:50){ nodes{ ... on MediaImage { id image{ url } } } } } }`, { id: `gid://shopify/Product/${id}` });
  const p = d.product;
  out[id] = p ? { handle: p.handle, status: p.status, images: p.media.nodes.filter((n) => n.image).map((n) => n.image.url) } : null;
}
console.log(JSON.stringify(out, null, 1));
