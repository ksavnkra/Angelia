import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const Home = lazy(() => import("./Home.tsx"));
const Endpoints = lazy(() => import("./Endpoints.tsx"));

// Wheel and page links glide. Touch, and anyone who asked for less motion, keep the browser's own scrolling.
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) new Lenis({ autoRaf: true, anchors: true });

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Suspense>{location.pathname.startsWith("/endpoints") ? <Endpoints /> : <Home />}</Suspense>
  </StrictMode>,
);
