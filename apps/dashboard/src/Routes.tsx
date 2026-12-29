import { Mail01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutEffect, useRef, useState } from "react";

export interface Flight {
  state: string;
  /** Changes with every attempt, so that each one sends a letter of its own. */
  attempt: number;
  /** How long the letter is under way, in milliseconds. */
  time: number;
}

/** The ways from the event to its receivers, drawn over the city, and the letters on them. */
export function Routes({ flights }: { flights: Flight[] }) {
  const svg = useRef<SVGSVGElement>(null);
  const [paths, setPaths] = useState<string[]>([]);

  useLayoutEffect(() => {
    const demo = svg.current?.parentElement;
    if (!demo) return;
    const measure = () => {
      const { left, top } = demo.getBoundingClientRect();
      const event = (demo.querySelector(".demo__event") as Element).getBoundingClientRect();
      const x = event.right - left;
      const y = event.top - top + event.height * 0.4;
      setPaths(
        [...demo.querySelectorAll(".demo__receivers > li")].map((receiver) => {
          const to = receiver.getBoundingClientRect();
          // The bird stands at the right of its box, so its drawn width says where it starts.
          const bird = receiver.querySelector("img") as HTMLImageElement;
          const ratio = Number(bird.getAttribute("width")) / Number(bird.getAttribute("height"));
          const drawn = Math.min(bird.offsetWidth, bird.offsetHeight * ratio);
          const endX = to.left - left + bird.offsetWidth - drawn + 8;
          const endY = to.top - top + to.height * 0.55;
          const wide = endX - x;
          return `M${x} ${y}C${x + wide * 0.2} ${endY + (y - endY) * 0.2} ${x + wide * 0.5} ${endY - 50} ${endX} ${endY}`;
        }),
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(demo);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <svg ref={svg} className="routes" aria-hidden="true">
        {paths.map((d, i) => (
          <g key={i} data-state={flights[i]?.state}>
            <path d={d} />
            <path d={d} />
          </g>
        ))}
      </svg>
      {paths.map((d, i) => {
        const { state, attempt, time } = flights[i] as Flight;
        return (
          (state === "Delivering" || state === "Retrying") && (
            <span
              key={`${i} ${attempt} ${state}`}
              className="routes__letter"
              data-state={state}
              style={{ offsetPath: `path("${d}")`, animationDuration: `${time}ms` }}
              aria-hidden="true"
            >
              <HugeiconsIcon icon={Mail01Icon} size={20} />
            </span>
          )
        );
      })}
    </>
  );
}
