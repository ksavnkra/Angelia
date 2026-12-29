import { Bird } from "./Bird.tsx";
import type { BirdName } from "./Bird.tsx";

const USES: { bird: BirdName; event: string; who: string; lost: string }[] = [
  {
    bird: "maroon",
    event: "payment.succeeded",
    who: "A payment provider tells the shop",
    lost: "The customer has paid, and the shop does not know",
  },
  {
    bird: "hill",
    event: "order.paid",
    who: "A shop platform tells the warehouse and the bookkeeping",
    lost: "Nobody packs the box",
  },
  {
    bird: "chestnut",
    event: "build.failed",
    who: "A build server tells the team’s chat",
    lost: "The broken version goes out",
  },
  {
    bird: "yellow",
    event: "subscription.cancelled",
    who: "A billing service tells the product",
    lost: "The account stays open for free",
  },
];

export function Uses() {
  return (
    <section className="uses" id="uses">
      <div className="container">
        <div className="uses__words">
          <h2>For news that other apps are waiting for</h2>
          <p>
            Something happens in your app, and your customers’ apps have to hear of it. Their servers are slow, or down, at
            the worst moment. Post the event to Angelia once, and seeing it through is no longer your code’s job.
          </p>
        </div>
        <table>
          <thead>
            <tr>
              <th scope="col">What happened</th>
              <th scope="col">Who tells whom</th>
              <th scope="col">If the message gets lost</th>
            </tr>
          </thead>
          <tbody>
            {USES.map(({ bird, event, who, lost }) => (
              <tr key={event}>
                <th scope="row">
                  <Bird name={bird} />
                  <code>{event}</code>
                </th>
                <td>{who}</td>
                <td>{lost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
