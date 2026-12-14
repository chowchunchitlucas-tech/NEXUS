export const SCENERY = {
  dashboardSunrise: '/src/assets/images/nexus_dashboard_sunrise_1797162975546.jpg',
  focusLake: '/src/assets/images/nexus_focus_lake_1797162974876.jpg',
  entrepreneurPeaks: '/src/assets/images/nexus_entrepreneur_peaks_1797162974254.jpg',
  debateLibrary: '/src/assets/images/nexus_debate_library_1797162975900.jpg',
  worldHorizon: '/src/assets/images/nexus_world_horizon_1797162977010.jpg',
  vaultForest: '/src/assets/images/nexus_vault_forest_1797162977761.jpg',
} as const;

export function getTimeAwareDashboardScenery(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return SCENERY.dashboardSunrise;
  if (hour >= 11 && hour < 17) return SCENERY.focusLake;
  if (hour >= 17 && hour < 21) return SCENERY.worldHorizon;
  return SCENERY.entrepreneurPeaks;
}
