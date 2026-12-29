import { Bird } from "./Bird.tsx";

interface Props {
  name: string;
  address: string;
  /** The day the workspace was made. Until then the letter has no postmark. */
  created?: Date;
}

/** The form's answers, written on an envelope as they are typed. It only repeats the form, so it is hidden from screen readers. */
export function Letter({ name, address, created }: Props) {
  return (
    <div className="letter" aria-hidden="true">
      <div className="letter__sheet">
        <Bird name="hill" className="letter__bird" />
        <div className="letter__paper">
          <p className="letter__head">On Angelia’s Service.</p>
          <p className="letter__by">
            Letters for despatch
            <br />
            by Carrier Pigeons.
          </p>
          <p className="letter__to" data-long={name.length > 22}>
            The workspace of
            <strong>{name || " "}</strong>
          </p>
          <p className="letter__foot">
            First address
            <span>{address || " "}</span>
          </p>
          {created && (
            <svg className="letter__postmark" viewBox="0 0 120 120">
              <defs>
                <path id="postmark-ring" d="M60 60m-41 0a41 41 0 1 1 82 0a41 41 0 1 1-82 0" />
              </defs>
              <circle cx="60" cy="60" r="56" />
              <circle cx="60" cy="60" r="34" />
              <text>
                <textPath href="#postmark-ring" textLength="250">
                  Angelia. Pigeon post. Angelia. Pigeon post.
                </textPath>
              </text>
              <text x="60" y="57" textAnchor="middle" className="letter__day">
                {created.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
              </text>
              <text x="60" y="76" textAnchor="middle" className="letter__day">
                {created.getFullYear()}
              </text>
            </svg>
          )}
        </div>
      </div>
    </div>
  );
}
