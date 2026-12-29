import { Bird } from "./Bird.tsx";

// The names as they are printed on the plates.
const PLATES = [
  { bird: "chestnut", name: "Ptilocolpa griseipectus", address: "ledger.example/paid" },
  { bird: "maroon", name: "Treron curvirostra", address: "mail.example/receipts" },
  { bird: "hill", name: "Columba rupestris", address: "shop.example/orders" },
  { bird: "olive", name: "Phalacrotreron crassirostris", address: "chat.example/builds" },
  { bird: "yellow", name: "Phalacrotreron delalandii", address: "stock.example/hooks" },
] as const;

/** The five birds, each with an address it could stand for. */
export function Flock() {
  return (
    <ul className="flock">
      {PLATES.map(({ bird, name, address }) => (
        <li key={bird}>
          <Bird name={bird} />
          <strong>{address}</strong>
          <span lang="la">{name}</span>
        </li>
      ))}
    </ul>
  );
}
