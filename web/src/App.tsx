import React from "react";
import { Calibrate } from "./components/Calibrate";
import { DevicePanel } from "./components/DevicePanel";
import { Studio } from "./components/Studio";
import { I18nProvider } from "./i18n";

const AppRoutes: React.FC = () => {
  const path = window.location.pathname;
  const hash = window.location.hash;

  if (path.startsWith("/calibrate") || hash.startsWith("#/calibrate")) {
    return <Calibrate />;
  }
  if (path.startsWith("/studio") || hash.startsWith("#/studio")) {
    return <Studio />;
  }
  return <DevicePanel />;
};

export const App: React.FC = () => (
  <I18nProvider>
    <AppRoutes />
  </I18nProvider>
);
