import Accordion from "./vendor/annnimate/accordion.jsx";

const QUESTIONS = [
  {
    question: "Can the same event arrive twice?",
    answer:
      "Yes. Delivery is at least once: if your answer gets lost on the way back, Angelia tries again. An event keeps its ID across attempts, so store the ID and skip what you have seen.",
  },
  {
    question: "What counts as delivered?",
    answer: "Any 2xx answer. A redirect is not followed, and no answer in time is a failure.",
  },
  {
    question: "What happens while my server is down?",
    answer:
      "Angelia tries an event up to 10 times, with waits that grow from seconds to hours. After ten failures in a row it checks your address once a minute, and the other events wait. When you answer again, they arrive. After three days it gives up.",
  },
  {
    question: "How do I know that a request comes from Angelia?",
    answer:
      "Every request is signed with the secret of your endpoint, and the time is part of it. You can change the secret whenever you like. For a day both sign, so nothing gets lost while you change your receiver.",
  },
  {
    question: "Why is my API key shown only once?",
    answer: "Angelia keeps a SHA-256 hash of it, which is enough to recognise the key and useless to anyone who steals the database.",
  },
  {
    question: "Why can I read a signing secret again?",
    answer: "Because Angelia signs with it, it has to keep the secret itself. Your receiver needs the same one to check the signature.",
  },
  {
    question: "What is left after I delete an endpoint?",
    answer: "Its secret is erased and nothing more is sent. The record of what was delivered to it stays.",
  },
];

interface ItemProps {
  toggle: () => void;
  isOpen: boolean;
  contentRef: React.Ref<HTMLDivElement>;
  iconRef: React.Ref<SVGSVGElement>;
  verticalBarRef: React.Ref<SVGPathElement>;
}

export function Questions() {
  return (
    <Accordion className="questions__list">
      {QUESTIONS.map(({ question, answer }, i) => (
        <Accordion.Item key={question} defaultOpen={i === 0}>
          {({ toggle, isOpen, contentRef, iconRef, verticalBarRef }: ItemProps) => (
            <>
              <h3>
                <button
                  type="button"
                  className="accordion_trigger"
                  aria-expanded={isOpen}
                  aria-controls={`answer-${i}`}
                  onClick={toggle}
                >
                  <span className="accordion_title">{question}</span>
                  <svg ref={iconRef} className="accordion_icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path ref={verticalBarRef} d="M8 1V15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    <path d="M1 8H15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </h3>
              <div ref={contentRef} id={`answer-${i}`} className="accordion_content" inert={!isOpen}>
                <p className="accordion_text">{answer}</p>
              </div>
            </>
          )}
        </Accordion.Item>
      ))}
    </Accordion>
  );
}
