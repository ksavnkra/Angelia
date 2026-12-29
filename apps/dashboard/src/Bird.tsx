/** Cut out of the plates in Bonaparte's Iconographie des pigeons, 1857. Sizes are those of the files. */
const BIRDS = {
  hill: [835, 711],
  maroon: [662, 720],
  chestnut: [799, 664],
  olive: [706, 676],
  yellow: [687, 652],
} as const;

export type BirdName = keyof typeof BIRDS;

const NAMES = Object.keys(BIRDS) as BirdName[];

/** The same endpoint always gets the same bird. The end of a UUID is its random part. */
export const birdFor = (id: string) => NAMES[parseInt(id.slice(-6), 16) % NAMES.length] as BirdName;

export function Bird({ name, alt = "", className }: { name: BirdName; alt?: string; className?: string }) {
  const [width, height] = BIRDS[name];
  return <img src={`/birds/${name}.webp`} width={width} height={height} alt={alt} className={className} draggable={false} />;
}
