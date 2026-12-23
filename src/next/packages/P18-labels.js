import { screen } from "../lazy";
export default {
  screens: {
    "stock.barcodes": screen(() => import("../screens/P18-labels.jsx"), "Barcodes"),
    "stock.labels": screen(() => import("../screens/P18-labels-price.jsx"), "PriceLabelsScreen"),
    "stock.settings.printers": screen(() => import("../screens/P18-labels-printers.jsx"), "Printers"),
  },
  more: {
    "stock.settings.printers": { title: "Printers", job: "Which printer this device uses.", card: "barcodes", role: "barcodes" },
  },
  hosts: [{ for: /^stock\.barcodes/, Host: screen(() => import("../hosts/P18-labels.jsx"), "BarcodesHost") }],
};
