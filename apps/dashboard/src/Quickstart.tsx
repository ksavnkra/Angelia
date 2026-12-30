import { useState } from "react";
import { SEGMENT_LOOK } from "./looks.ts";
import { serverAddress } from "./server.ts";
import RubberSegment from "./vendor/react-bits/RubberSegment.tsx";

type Language = "curl" | "JavaScript";

const STEPS: { title: string; text: string; request: Record<Language, string>; answer: string }[] = [
  {
    title: "Create a workspace",
    text: "The answer holds your API key. It is shown only this once.",
    request: {
      curl: `curl $ANGELIA/v1/tenants \\
  --json '{ "name": "Example Shop" }'`,
      JavaScript: `await fetch(angelia + "/v1/tenants", {
  method: "POST",
  headers: {
    "content-type": "application/json",
  },
  body: JSON.stringify({
    name: "Example Shop",
  }),
});`,
    },
    answer: `201 Created
{
  "tenant": {
    "id": "019e…",
    "name": "Example Shop"
  },
  "apiKey": "ang_…"
}`,
  },
  {
    title: "Add an endpoint",
    text: "An address of yours, and the types of event it should get.",
    request: {
      curl: `curl $ANGELIA/v1/endpoints \\
  -H "Authorization: Bearer $KEY" \\
  --json '{
    "url": "https://example.com/hooks",
    "eventTypes": ["order.paid"]
  }'`,
      JavaScript: `await fetch(angelia + "/v1/endpoints", {
  method: "POST",
  headers: {
    "authorization": "Bearer " + key,
    "content-type": "application/json",
  },
  body: JSON.stringify({
    url: "https://example.com/hooks",
    eventTypes: ["order.paid"],
  }),
});`,
    },
    answer: `201 Created
{
  "id": "019e…",
  "url": "https://example.com/hooks",
  "eventTypes": ["order.paid"],
  "enabled": true,
  "createdAt": "…"
}`,
  },
  {
    title: "Post an event",
    text: "The idempotency key makes it safe to send again if you get no answer.",
    request: {
      curl: `curl $ANGELIA/v1/events \\
  -H "Authorization: Bearer $KEY" \\
  -H "Idempotency-Key: order-1042" \\
  --json '{
    "type": "order.paid",
    "payload": { "order": 1042 }
  }'`,
      JavaScript: `await fetch(angelia + "/v1/events", {
  method: "POST",
  headers: {
    "authorization": "Bearer " + key,
    "idempotency-key": "order-1042",
    "content-type": "application/json",
  },
  body: JSON.stringify({
    type: "order.paid",
    payload: { order: 1042 },
  }),
});`,
    },
    answer: `202 Accepted
{
  "id": "019e…",
  "type": "order.paid",
  "createdAt": "…",
  "deliveries": 1
}`,
  },
];

function Code({ children, label }: { children: string; label: string }) {
  return (
    <pre tabIndex={0} aria-label={label}>
      <code>{children}</code>
    </pre>
  );
}

export function Quickstart() {
  const [language, setLanguage] = useState<Language>("curl");
  return (
    <section className="quickstart container" id="quickstart">
      <div className="quickstart__head">
        <h2>Three requests to your first event</h2>
        <RubberSegment
          {...SEGMENT_LOOK}
          items={["curl", "JavaScript"]}
          value={language}
          onChange={(value) => setLanguage(value as Language)}
          aria-label="Language of the examples"
        />
      </div>
      <ol>
        {STEPS.map(({ title, text, request, answer }) => (
          <li key={title}>
            <div>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
            <Code label={`${title}, request`}>{request[language]}</Code>
            <Code label={`${title}, answer`}>{answer}</Code>
          </li>
        ))}
      </ol>
      <p className="quickstart__note">
        <code>$ANGELIA</code> stands for {serverAddress()}. The event goes out to your endpoint, signed, and again if it fails.
      </p>
    </section>
  );
}
