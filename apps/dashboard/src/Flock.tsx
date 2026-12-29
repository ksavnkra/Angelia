import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import gsap from "gsap";
import Core from "smooothy";
import { useEffect, useRef, useState } from "react";
import { Bird } from "./Bird.tsx";

// The names as they are printed on the plates.
const PLATES = [
  { bird: "chestnut", name: "Ptilocolpa griseipectus" },
  { bird: "olive", name: "Phalacrotreron crassirostris" },
  { bird: "hill", name: "Columba rupestris" },
  { bird: "maroon", name: "Treron curvirostra" },
  { bird: "yellow", name: "Phalacrotreron delalandii" },
] as const;

/** The five birds as a strip that can be dragged. */
export function Flock() {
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
      // Stops with the last bird at the right edge, and does not move at all when every bird fits.
      setOffset: ({ wrapperWidth, totalWidth }) => Math.min(wrapperWidth, totalWidth),
      // smooothy counts in slides, so this makes the strip follow the pointer exactly.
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
    <div className="flock">
      <ul className="flock__strip" ref={strip}>
        {PLATES.map(({ bird, name }) => (
          <li key={bird}>
            <Bird name={bird} />
            <span lang="la">{name}</span>
          </li>
        ))}
      </ul>
      {!(edge.start && edge.end) && (
        <div className="flock__move">
          <button type="button" aria-label="Earlier birds" disabled={edge.start} onClick={() => move(-1)}>
            <HugeiconsIcon icon={ArrowLeft01Icon} size={20} />
          </button>
          <button type="button" aria-label="Later birds" disabled={edge.end} onClick={() => move(1)}>
            <HugeiconsIcon icon={ArrowRight01Icon} size={20} />
          </button>
        </div>
      )}
    </div>
  );
}
