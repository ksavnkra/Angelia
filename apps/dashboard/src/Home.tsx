import { Questions } from "./Questions.tsx";
import { Stamp } from "./Stamp.tsx";
import { States } from "./States.tsx";
import ProcessRail from "./vendor/annnimate/process-rail.jsx";
import "./home.css";

function Code({ children }: { children: string }) {
  return (
    <pre className="code" tabIndex={0}>
      <code>{children}</code>
    </pre>
  );
}

const STEPS = [
  {
    num: "1",
    title: "Create a workspace",
    text: "The answer holds your API key, which is shown only this once.",
    media: (
      <Code>{`POST /v1/tenants
{ "name": "Example Shop" }

201 Created
{
  "tenant": {
    "id": "019e…",
    "name": "Example Shop"
  },
  "apiKey": "ang_…"
}`}</Code>
    ),
  },
  {
    num: "2",
    title: "Add an endpoint",
    text: "An address of yours, and the types of event it should get.",
    media: (
      <Code>{`POST /v1/endpoints
Authorization: Bearer ang_…
{
  "url": "https://example.com",
  "eventTypes": ["order.paid"]
}

201 Created
{
  "id": "019e…",
  "enabled": true, …
}`}</Code>
    ),
  },
  {
    num: "3",
    title: "Post an event",
    text: "The key makes it safe to send again if you get no answer.",
    media: (
      <Code>{`POST /v1/events
Authorization: Bearer ang_…
Idempotency-Key: order-1042
{
  "type": "order.paid",
  "payload": { "order": 1042 }
}

202 Accepted
{
  "id": "019e…",
  "deliveries": 1, …
}`}</Code>
    ),
  },
];

export default function Home() {
  return (
    <>
      <header className="hero">
        <div className="container">
          <nav className="nav" aria-label="Main">
            <a className="wordmark" href="/">
              Angelia
            </a>
            <a href="#start">Quickstart</a>
            <a href="#questions">Questions</a>
          </nav>
          <div className="hero__head">
            <h1>Every delivery attempt leaves a mark</h1>
            <div>
              <p>Angelia sends your webhooks, retries the ones that fail and records every attempt.</p>
              <a className="button button--light" href="/endpoints">
                Create a workspace
              </a>
            </div>
          </div>
          <States />
        </div>
      </header>

      <main>
        <section className="letter container">
          <figure>
            <img
              src="/stamps/letter-1873.webp"
              width={617}
              height={408}
              alt="An envelope addressed by hand to Trieste, with three stamps, three round postmarks and a red PD handstamp"
            />
            <figcaption>Syros to Trieste, 20 March 1873. The stamps went on upside down.</figcaption>
          </figure>
          <div>
            <h2>This letter carries its own log</h2>
            <table>
              <thead>
                <tr>
                  <th scope="col">On the letter</th>
                  <th scope="col">On a webhook</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>A round postmark: which office had it, and on what day</td>
                  <td>One row for each attempt: when, how long, and the answer</td>
                </tr>
                <tr>
                  <td>PD in red: paid all the way, so Trieste can trust it</td>
                  <td>A signature: sent by you, so the receiver can trust it</td>
                </tr>
                <tr>
                  <td>An address, written once by the sender</td>
                  <td>An endpoint, set once by you</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="start container" id="start">
          <div className="section-head">
            <h2>Three requests to your first event</h2>
            <p>These work today. The event is saved and queued, and sending it is what gets built next.</p>
          </div>
          <ProcessRail steps={STEPS} sticky={false} />
        </section>

        <section className="product">
          <div className="container">
            <div className="section-head">
              <h2>Pause one receiver, keep the rest</h2>
              <p>Blue stamps are receiving. The mauve one is paused.</p>
            </div>
            <picture>
              <source media="(max-width: 40rem)" srcSet="/endpoints-phone.webp" width={780} height={1400} />
              <img
                src="/endpoints.webp"
                width={2400}
                height={1080}
                loading="lazy"
                alt="The endpoints screen: a list of addresses with their event types, a switch for each, and one endpoint paused"
              />
            </picture>
          </div>
        </section>

        <section className="questions container" id="questions">
          <h2>What to know before you rely on it</h2>
          <Questions />
        </section>
      </main>

      <footer className="footer">
        <div className="container">
          <Stamp lepta={1} alt="A dark brown stamp of 1861 with the head of Hermes in a winged cap" />
          <div>
            <p className="footer__name" lang="grc">
              Ἀγγελία
            </p>
            <p>
              Angelia was the spirit of messages, and a daughter of Hermes. He is the one on Greece’s first stamps, printed
              in 1861.
            </p>
            <p className="footer__credits">
              Stamps: scan by Louis Fanchini, CC0, from{" "}
              <a href="https://commons.wikimedia.org/wiki/File:Les_7_valeurs_du_tirage_de_Paris_de_la_grosse_t%C3%AAte_d%27Herm%C3%A8s_(1861).png">
                Wikimedia Commons
              </a>
              . Letter: public domain, from{" "}
              <a href="https://commons.wikimedia.org/wiki/File:Large_Hermes_cover_1873.png">Wikimedia Commons</a>.
            </p>
          </div>
        </div>
      </footer>
    </>
  );
}
