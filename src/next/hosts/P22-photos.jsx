// The engines of P22-photos (S145-REDESIGN). Each runs the old screen's own code (lifted word for word) and is
// mounted only while its screen is open in the tab in front, so its reads start and stop as they do today.
import React, { useEffect } from "react";
import { createHost } from "../engine";
import { useReviewPhotosEngine } from "../../engine/aiPhotos";
import { useStyleKitEngine } from "../../engine/styleKit";
import { useAiSpendEngine } from "../../components/AiSpendTab.engine.jsx";
import { usePhotoReplacementEngine } from "../../components/photoReplacement/PhotoReplacementScreen.engine.jsx";
import { useConcreteProductsEngine } from "../../components/concrete/ConcreteProductsCard.engine.jsx";
import { useAllProductsEngine } from "../../components/concrete/AllProductsList.engine.jsx";
import { useHouseStylesEngine } from "../../components/houseStyles/HouseStylesPage.engine.jsx";
import { canVerifyBrand, useConcreteLiveSet } from "../../components/concrete/concreteStore";
import { useTaxonomy } from "../../components/admin/useTaxonomy";
import { replaceProductPhotoInApp, keepProductPhotoInApp, staffName } from "../../utils/photoReplacementBrowser";

// The same three functions App.jsx hands to today's screen (photoReplacementActions).
const replaceActions = { replace: replaceProductPhotoInApp, keep: keepProductPhotoInApp, nameOf: staffName };

/** Only mounts the engine for the people today's screen opens for; anyone else gets nothing read. */
const gated = (h, allowed) => function Gate(props) { return allowed(props.app) ? <h.Host {...props} /> : null; };
const owner = (app) => app?.isSuperAdmin === true;

// AI Studio's Photo Studio: today open to the owner and to a photo_generation holder (the ai_studio card).
const review = createHost(({ app, onHeld }) => {
  const v = useReviewPhotosEngine({ products: app.products || [] });
  // A batch or a regenerate is on its way and paid for: its answer must not be lost by leaving the tab.
  const busy = v.runBusy || v.bulkBusy || v.regenIds.size > 0 || !!v.busyId;
  useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return v;
});
export const ReviewHost = review.Host, useReview = review.use;

// Style Kit and Spend: the owner only, as AiStudioView's tool list (AI_TOOLS without photoPerm).
const styleKit = createHost(({ app, onHeld }) => {
  const v = useStyleKitEngine({ products: app.products || [] });
  useEffect(() => { onHeld(v.uploading || v.savingPrompt); }, [v.uploading, v.savingPrompt, onHeld]);
  return v;
});
export const StyleKitHost = gated(styleKit, owner), useStyleKit = styleKit.use;

const spend = createHost(() => useAiSpendEngine());
export const SpendHost = gated(spend, owner), useSpend = spend.use;

// Photo Replacement: anyone signed in (the #photo-replacement gate).
const replace = createHost(({ app, onExit, onHeld }) => {
  const v = usePhotoReplacementEngine({ products: app.products || [], uid: app.authUser.uid, actions: replaceActions, onExit });
  useEffect(() => { onHeld(!!v.busy); }, [v.busy, onHeld]);
  return v;
});
export const ReplaceHost = gated(replace, (app) => !!app?.authUser), useReplace = replace.use;

// Concrete Products: the #concrete-products route's own mount (ConcreteProductsCardRoute): the taxonomy and the live set.
const concrete = createHost(({ app, onExit }) => {
  const { registry } = useTaxonomy();
  const live = useConcreteLiveSet(true);
  return { ...useConcreteProductsEngine({ products: app.products || [], registry, liveOnConcrete: live, onExit }), registry };
});
export const ConcreteHost = gated(concrete, (app) => canVerifyBrand(app?.authUser, app?.permRecord)), useConcrete = concrete.use;

// Product Admin's All products tab: every product admin may look; only canVerifyBrand may change (AdminView).
const concreteAll = createHost(({ app }) => {
  const canVerify = canVerifyBrand(app.authUser, app.permRecord);
  const live = useConcreteLiveSet(!!app.authUser);
  return { ...useAllProductsEngine({ products: app.products || [], canVerify, liveOnConcrete: live }), canVerify };
});
export const ConcreteAllHost = concreteAll.Host, useConcreteAll = concreteAll.use;

// House Styles: the owner only (#house-styles is isSuperAdmin today).
const styles = createHost(({ onExit, onHeld }) => {
  const v = useHouseStylesEngine({ onExit });
  useEffect(() => { onHeld(v.busy); }, [v.busy, onHeld]);
  return v;
});
export const StylesHost = gated(styles, owner), useStyles = styles.use;
