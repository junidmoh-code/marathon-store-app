// The first screens: taking an order, a hub's queue, settings, and every area's first screen.
// Drawn from the main file on purpose: they are what a person opens the app on.
import { OrdersHome, ProductsHome, ShopHome, StockHome, YouHome } from "../screens/homes";
import { HubHome, OrderDetail, OrderQueue } from "../screens/hub";
import { OrdersSettings, ProductsSettings, StockSettings } from "../screens/lead-settings";
import { ShopPick, ShopSettings, YouAccount, YouDevice } from "../screens/settings";
import { ShopBrowse } from "../screens/shop";

export default {
  screens: {
    "shop.home": ShopHome, "shop.browse": ShopBrowse, "shop.settings": ShopSettings, "shop.pick": ShopPick,
    "orders.home": OrdersHome, "orders.hub": HubHome, "orders.queue": OrderQueue, "orders.detail": OrderDetail,
    "orders.settings": OrdersSettings, "stock.settings": StockSettings, "products.settings": ProductsSettings,
    "stock.home": StockHome, "products.home": ProductsHome,
    "you.home": YouHome, "you.account": YouAccount, "you.device": YouDevice,
  },
};
