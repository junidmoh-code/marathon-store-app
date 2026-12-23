// P21-pricing hosts (S145-REDESIGN). Each runs today's engine for one screen, once, only while that screen is open
// in the tab in front: the same hooks the old Admin tabs and Marketing call, with the same props.
import { useEffect } from "react";
import { createHost } from "../engine";
import { useMissingPricesEngine } from "../../engine/missingPrices";
import { useCategoryReviewEngine } from "../../engine/categoryReview";
import { useAssignCategoriesEngine } from "../../components/admin/AssignCategoriesTab.engine.jsx";
import { useBulkPricingEngine } from "../../components/admin/BulkPricingTab.engine.jsx";
import { useSpecialsEngine } from "../../components/admin/SpecialsTab.engine.jsx";
import { useMarketingEngine } from "../../components/stock/MarketingView.engine.jsx";
import { useTaxonomyTabEngine } from "../../components/admin/TaxonomyTab.engine.jsx";
import { useTaxonomy } from "../../components/admin/useTaxonomy";

/** While a write is on its way the host stays, whatever tab is in front: its result and its guard live here. */
const useHold = (busy, onHeld) => { useEffect(() => { onHeld(!!busy); }, [busy, onHeld]); };

// Admin > Missing Prices: <MissingPricesTab products={products} />
const missing = createHost(({ app, onHeld }) => {
  const v = useMissingPricesEngine({ products: app.products || [] });
  useHold(v.saving || v.bulkBusy, onHeld);
  return v;
});
export const MissingPricesHost = missing.Host, useMissingPrices = missing.use;

// Admin > Assign (<AssignCategoriesTab products registry={taxonomy} />) and Admin > Categories
// (<AdminReviewCategoriesTab products />): two halves of one screen. The registry is the Admin view's own useTaxonomy().
const categories = createHost(({ app, onHeld }) => {
  const products = app.products || [];
  const { registry, source } = useTaxonomy();
  const assign = useAssignCategoriesEngine({ products, registry });
  const review = useCategoryReviewEngine({ products });
  useHold(assign.busy || review.busy || review.savingId != null, onHeld);
  return { assign, review, registry, source };
});
export const CategoriesHost = categories.Host, useCategoriesEngines = categories.use;

// Admin > Pricing: <BulkPricingTab products={products} />
const pricing = createHost(({ app, onHeld }) => {
  const v = useBulkPricingEngine({ products: app.products || [] });
  useHold(v.busy, onHeld);
  // The one hook BulkPricingTab keeps after the lifted part (BulkPricingTab.jsx, after doRestore): if live product changes
  // make the open plan invalid, the preview closes WITH a message instead of vanishing. The lifter cannot move a hook that
  // comes after `last`, so it is repeated here, word for word; the old screen still runs its own.
  const { previewOpen, plan, setPreviewOpen, setNotice } = v;
  useEffect(() => {
    if (previewOpen && plan && !plan.ok) {
      setPreviewOpen(false);
      setNotice({ kind: "err", text: "The selection changed and the plan is no longer valid: " + plan.error });
    }
  }, [previewOpen, plan]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
});
export const BulkPricingHost = pricing.Host, useBulkPricing = pricing.use;

// Admin > Specials: <SpecialsTab products={products} />
const specials = createHost(({ app, onHeld }) => {
  const v = useSpecialsEngine({ products: app.products || [] });
  useHold(v.busy, onHeld);
  return v;
});
export const SpecialsHost = specials.Host, useSpecials = specials.use;

// Stock > Marketing: <MarketingView products={products} onExit={…} />
const marketing = createHost(({ app, onExit, onHeld }) => {
  const v = useMarketingEngine({ products: app.products, onExit });
  useHold(v.busy || v.priceBusy, onHeld);
  return v;
});
export const MarketingHost = marketing.Host, useMarketing = marketing.use;

// Admin > Taxonomy: <TaxonomyTab registry={taxonomy} source={taxonomySource} />, with its own permission check.
const taxonomy = createHost(() => {
  const { registry, source } = useTaxonomy();
  const tab = useTaxonomyTabEngine({ registry, source });
  return { ...tab, registry, source };
});
export const TaxonomyHost = taxonomy.Host, useTaxonomyScreen = taxonomy.use;
