// The reads of Introduce Products, mounted only while stock.introduce is open in the tab in front.
// The same four hooks today's IntroduceExisting.jsx calls (lines 20-25); none of them can be switched off,
// so they live here and not in the screen.
import { createHost } from "../engine";
import { useEngineConfig, useStockCells, useStockTargets } from "../../components/stock/useStock";
import { useNetwork } from "../../utils/useNetwork";

const introduce = createHost(() => {
  const allStock = useStockCells();
  const allTargetsRaw = useStockTargets();   // null until the listener answers
  const config = useEngineConfig();
  const { registry: network } = useNetwork();
  return { allStock, allTargetsRaw, config, network };
});
export const IntroduceHost = introduce.Host, useIntroduce = introduce.use;
