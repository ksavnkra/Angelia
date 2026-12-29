import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import gsap from "gsap";
import Core from "smooothy";
import { useEffect, useRef, useState } from "react";
import { Stamp } from "./Stamp.tsx";

const STATES = [
  { lepta: 2, name: "Pending", text: "Saved, and waiting for a worker." },
  { lepta: 20, name: "Delivering", text: "The request is on its way." },
  { lepta: 10, name: "Retrying", text: "It failed, and has a next time." },
  { lepta: 5, name: "Succeeded", text: "The receiver answered with 2xx." },
  { lepta: 80, name: "Dead", text: "Out of attempts, kept to be read." },
] as const;

/** The five states of a delivery as a strip that can be dragged. */
export function States() {
  const strip = useRef<HTMLUListElement>(null);
  const slider = useRef<Core>(null);
  const [edge, setEdge] = useState({ start: true, end: true });

  useEffect(() => {
    if (!strip.current) return;
    const core = new Core(strip.current, {
      infinite: false,
      snap: false,
      bounceLimit: 0.3,
      lerpFactor: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.001 : 0.2,
      // Stops with the last stamp at the right edge, and does not move at all when every stamp fits.
      setOffset: ({ wrapperWidth, totalWidth }) => Math.min(wrapperWidth, totalWidth),
      // smooothy counts in stamps, so this makes the strip follow the pointer exactly.
      onResize: (self) => {
        self.config.dragSensitivity = 1 / self.viewport.itemWidth;
        self.target = Math.max(self.target, self.maxScroll);
      },
      onUpdate: ({ target, maxScroll }) => {
        const start = target > -0.05;
        const end = target < maxScroll + 0.05;
        setEdge((edge) => (edge.start === start && edge.end === end ? edge : { start, end }));
      },
    });
    slider.current = core;
    const update = () => core.update();
    gsap.ticker.add(update);
    return () => {
      gsap.ticker.remove(update);
      core.destroy();
    };
  }, []);

  const move = (by: number) => {
    const core = slider.current;
    if (core) core.target = Math.min(0, Math.max(core.maxScroll, core.target - by));
  };

  return (
    <div className="states">
      <ul className="states__strip" ref={strip}>
        {STATES.map(({ lepta, name, text }) => (
          <li key={name}>
            <Stamp lepta={lepta} />
            <strong>{name}</strong>
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <div className="states__foot">
        <p>A delivery is always in one of these five states.</p>
        {!(edge.start && edge.end) && (
          <div className="states__move">
            <button type="button" aria-label="Earlier states" disabled={edge.start} onClick={() => move(-1)}>
              <HugeiconsIcon icon={ArrowLeft01Icon} size={20} />
            </button>
            <button type="button" aria-label="Later states" disabled={edge.end} onClick={() => move(1)}>
              <HugeiconsIcon icon={ArrowRight01Icon} size={20} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
