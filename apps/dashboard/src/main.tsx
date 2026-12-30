import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { serverReady } from "./server.ts";
import "./styles.css";

const Home = lazy(() => import("./Home.tsx"));
const Dashboard = lazy(() => import("./Dashboard.tsx"));

// Wheel and page links glide. Touch, and anyone who asked for less motion, keep the browser's own scrolling.
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) new Lenis({ autoRaf: true, anchors: true });

// Early, so that a server that was off is there by the time somebody has read the page.
void serverReady();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Suspense>{/^\/(endpoints|events)/.test(location.pathname) ? <Dashboard /> : <Home />}</Suspense>
  </StrictMode>,
);
