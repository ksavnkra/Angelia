/** One of the seven stamps of 1861, named by its value in lepta. */
export function Stamp({ lepta, alt = "", ...rest }: { lepta: 1 | 2 | 5 | 10 | 20 | 40 | 80; alt?: string; className?: string }) {
  return <img src={`/stamps/stamp-${lepta}.webp`} width={600} height={700} alt={alt} draggable={false} {...rest} />;
}
