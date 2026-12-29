import { Bird } from "./Bird.tsx";
import { Demo } from "./Demo.tsx";
import { Flock } from "./Flock.tsx";
import { MARK_LOOK } from "./looks.ts";
import { Questions } from "./Questions.tsx";
import { Quickstart } from "./Quickstart.tsx";
import StatusMark from "./vendor/react-bits/StatusMark.tsx";
import StickerPeel from "./vendor/react-bits/StickerPeel.tsx";
import "./home.css";

const STATES = [
  { mark: "pending", name: "Pending", text: "Saved, and waiting to go out." },
  { mark: "running", name: "Delivering", text: "The request is on its way." },
  { mark: "failed", name: "Retrying", text: "It failed, and has a next time." },
  { mark: "done", name: "Succeeded", text: "The receiver answered with 2xx." },
  { mark: "cancelled", name: "Dead", text: "Out of attempts, kept to be read." },
] as const;

export default function Home() {
  return (
    <>
      <header className="top container">
        <a className="wordmark" href="/">
          Angelia
        </a>
        <nav aria-label="Main">
          <a href="#paris">How it works</a>
          <a href="#quickstart">Quickstart</a>
          <a href="#questions">Questions</a>
        </nav>
      </header>

      <main>
        <section className="hero container">
          <Demo>
            <div className="hero__words">
              <h1>Sent until it lands</h1>
              <p>Angelia delivers your webhooks, retries the ones that fail and records every attempt.</p>
              <a className="button" href="/endpoints">
                Create a workspace
              </a>
            </div>
          </Demo>
        </section>

        <section className="paris container" id="paris">
          <div className="paris__words">
            <h2>Paris had retries in 1870</h2>
            <p>
              The city was under siege, and its post came in by pigeon. Many birds never arrived. So the same dispatch
              left with bird after bird until Paris signalled that it was there. One was sent 35 times over.
            </p>
            <p>
              Angelia works the same way. It tries again until your endpoint answers or the attempts run out, so a message can arrive twice. Each
              event keeps its ID, and your endpoint skips the ones it has seen.
            </p>
          </div>
          <figure className="paris__envelope">
            <img
              src="/1870/envelope.webp"
              width={782}
              height={500}
              alt="Printed envelope: On Her Majesty’s Service. Letters for despatch by Carrier Pigeons. The Director-General of Posts and Telegraphs, Tours."
            />
            <figcaption>From London to Tours, and on to Paris by pigeon</figcaption>
          </figure>
          <figure className="paris__dispatch">
            <img
              src="/1870/dispatch.webp"
              width={960}
              height={1129}
              loading="lazy"
              alt="A sheet crowded with lines of tiny handwriting and code groups"
            />
            <figcaption>A coded dispatch, photographed down to 4 by 5&nbsp;cm</figcaption>
          </figure>
          <dl className="paris__states">
            {STATES.map(({ mark, name, text }) => (
              <div key={name}>
                <dt>
                  <span aria-hidden="true">
                    <StatusMark {...MARK_LOOK} size={28} status={mark} />
                  </span>
                  {name}
                </dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <Quickstart />

        <section className="birds">
          <div className="container">
            <h2>Every endpoint gets a bird</h2>
            <p>You will know your receivers by their feathers before you have read the address.</p>
          </div>
          <Flock />
          <div className="container">
            <picture>
              <source media="(max-width: 40rem)" srcSet="/endpoints-phone.webp" width={780} height={1400} />
              <img
                className="birds__screen"
                src="/endpoints.webp"
                width={2400}
                height={1440}
                loading="lazy"
                alt="The endpoints screen: a list of addresses, each with its bird, its event types and a switch. One is paused."
              />
            </picture>
          </div>
        </section>

        <section className="questions container" id="questions">
          <Bird name="olive" className="questions__bird" />
          <h2>Before you rely on it</h2>
          <Questions />
        </section>
      </main>

      <footer className="end">
        <div className="container">
          <div className="end__words">
            <h2>One of them carried good news</h2>
            <p>
              Taurosthenes won the wrestling at Olympia. Aelian writes that a pigeon with a scrap of purple tied to it told
              his father on Aegina the same day. Angelia is the Greek spirit of such messages.
            </p>
            <a className="button" href="/endpoints">
              Create a workspace
            </a>
          </div>
          <div className="end__sticker" aria-hidden="true">
            <StickerPeel imageSrc="/birds/hill.webp" width={420} rotate={4} backColor="#fbeef0" finish="matte" />
          </div>
          <p className="end__credits">
            Birds: plates from{" "}
            <a href="https://commons.wikimedia.org/wiki/File:Iconographie_des_pigeons_(Pl._LXXV)_(8100052611).jpg">
              Bonaparte’s Iconographie des pigeons
            </a>
            , 1857. <a href="https://commons.wikimedia.org/wiki/File:Paris_pigeonpost.jpg">Envelope</a> and{" "}
            <a href="https://commons.wikimedia.org/wiki/File:M._de_Lafollye_-_Coded_Dispatch_Microphotograph_for_Carrier_Pigeon,_1870_01.jpg">
              dispatch
            </a>
            , 1870. All in the public domain, from Wikimedia Commons.
          </p>
        </div>
      </footer>
    </>
  );
}
