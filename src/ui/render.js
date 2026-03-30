import { createMonitorRenderHelpers } from "./render-helpers.js";
import { createMonitorDashboardRenderers } from "./render-dashboard.js";
import { createMonitorDetailRenderers } from "./render-detail.js";

export function createMonitorRenderers(params) {
  const { t, heroEl, layoutEl, detailRouteEl, detailMetaEl, detailContentEl, detailHeadingEl, settingsFormEl, settingsFeedbackEl } = params;
  const helpers = createMonitorRenderHelpers({ t });
  const dashboard = createMonitorDashboardRenderers({
    t,
    heroEl,
    settingsFormEl,
    settingsFeedbackEl,
    helpers,
  });
  const detail = createMonitorDetailRenderers({
    t,
    heroEl,
    layoutEl,
    detailRouteEl,
    detailMetaEl,
    detailContentEl,
    detailHeadingEl,
    helpers,
  });

  return {
    ...helpers,
    ...dashboard,
    ...detail,
  };
}
