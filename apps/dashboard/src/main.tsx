import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const Home = lazy(() => import("./Home.tsx"));
const Endpoints = lazy(() => import("./Endpoints.tsx"));

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Suspense>{location.pathname.startsWith("/endpoints") ? <Endpoints /> : <Home />}</Suspense>
  </StrictMode>,
);
