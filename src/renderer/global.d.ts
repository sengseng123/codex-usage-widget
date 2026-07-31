import type { WidgetApi } from "../shared/types.js";

declare global {
  interface Window {
    widgetApi: WidgetApi;
  }
}

export {};
