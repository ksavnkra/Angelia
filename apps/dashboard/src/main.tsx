import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const Home = lazy(() => import("./Home.tsx"));
const Dashboard = lazy(() => import("./Dashboard.tsx"));

// Wheel and page links glide. Touch, and anyone who asked for less motion, keep the browser's own scrolling.
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) new Lenis({ autoRaf: true, anchors: true });

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Suspense>{/^\/(endpoints|events)/.test(location.pathname) ? <Dashboard /> : <Home />}</Suspense>
  </StrictMode>,
);
