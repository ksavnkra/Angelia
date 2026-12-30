import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ApiError, createTenant, withKey } from "./api.ts";
import { EndpointForm } from "./EndpointForm.tsx";
import { Letter } from "./Letter.tsx";
import { KEY_LOOK, MARK_LOOK } from "./looks.ts";
import { useServerNews } from "./server.ts";
import KeyReveal from "./vendor/react-bits/KeyReveal.tsx";
import StatusMark from "./vendor/react-bits/StatusMark.tsx";

const STEPS = ["Name", "API key", "First endpoint"];

/** Creates a workspace in three steps, or opens one with its key. */
export function SignIn({ onKey }: { onKey: (key: string) => void }) {
  const [opening, setOpening] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [created, setCreated] = useState<{ key: string; at: Date }>();
  const [saved, setSaved] = useState(false);
  const step = !created ? 0 : saved ? 2 : 1;

  // The key is on this page and nowhere else until it is saved.
  useEffect(() => {
    if (step !== 1) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [step]);

  return (
    <main className="signin">
      <Letter name={name} address={address} created={created?.at} />
      <div className="signin__panel">
        {opening ? (
          <section key="open">
            <h1>Open your workspace</h1>
            <p>Paste the API key you saved when you made it.</p>
            <OneField
              label="API key"
              button="Open workspace"
              missing="Paste your API key."
              type="password"
              autoComplete="current-password"
              onSend={async (key) => {
                await withKey(key).tenant();
                onKey(key);
              }}
            />
            <Other question="No workspace yet?" answer="Create one" onClick={() => setOpening(false)} />
          </section>
        ) : (
          <>
            <ol className="steps">
              {STEPS.map((label, i) => (
                <li key={label} aria-current={i === step ? "step" : undefined}>
                  <span aria-hidden="true">
                    <StatusMark {...MARK_LOOK} status={i < step ? "done" : "pending"} />
                  </span>
                  {label}
                </li>
              ))}
            </ol>
            {step === 0 && (
              <section key="name">
                <h1>Create a workspace</h1>
                <p>One for each app that sends events. It takes a name, and no email or password.</p>
                <OneField
                  label="Name of your app or company"
                  button="Create workspace"
                  missing="Give the workspace a name."
                  maxLength={80}
                  autoComplete="organization"
                  onType={setName}
                  onSend={async (value) => setCreated({ key: (await createTenant(value)).apiKey, at: new Date() })}
                />
                <Other question="Already have one?" answer="Open it with its key" onClick={() => setOpening(true)} />
              </section>
            )}
            {created && step === 1 && (
              <section key="key">
                <Title>Save your API key now</Title>
                <p>It is the only way into this workspace. Angelia keeps a hash of it and cannot show it again.</p>
                <KeyReveal
                  value={created.key}
                  label="API key"
                  mode="toggle"
                  hideAfter={20_000}
                  prefix={4}
                  {...KEY_LOOK}
                />
                <p className="signin__hint">Put it in a password manager, or in your server’s secrets. Never in a web page.</p>
                <button type="button" className="button" onClick={() => setSaved(true)}>
                  I have saved it
                </button>
              </section>
            )}
            {created && step === 2 && (
              <section
                key="endpoint"
                onInput={({ target }) => {
                  const field = target as HTMLInputElement;
                  if (field.name === "url") setAddress(field.value);
                }}
              >
                <h1>Where should events go?</h1>
                <p>An endpoint is an address of yours that receives events. You can add more later.</p>
                <EndpointForm
                  cancelLabel="Skip for now"
                  onSave={async (input) => {
                    await withKey(created.key).create({ ...input, enabled: true });
                    onKey(created.key);
                  }}
                  onCancel={() => onKey(created.key)}
                />
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}

/** A heading that takes the focus, for a step that has no field to take it. */
function Title({ children }: { children: ReactNode }) {
  return (
    <h1 tabIndex={-1} ref={(heading) => heading?.focus()}>
      {children}
    </h1>
  );
}

function Other({ question, answer, onClick }: { question: string; answer: string; onClick: () => void }) {
  return (
    <p className="signin__other">
      {question}{" "}
      <button type="button" onClick={onClick}>
        {answer}
      </button>
    </p>
  );
}

interface FieldProps {
  label: string;
  button: string;
  missing: string;
  type?: string;
  autoComplete: string;
  maxLength?: number;
  onType?: (value: string) => void;
  onSend: (value: string) => Promise<void>;
}

function OneField({ label, button, missing, onType, onSend, ...input }: FieldProps) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const news = useServerNews();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = event.currentTarget.elements.namedItem("value") as HTMLInputElement;
    const value = field.value.trim();
    setError(undefined);
    setBusy(true);
    try {
      if (!value) throw new ApiError(0, missing);
      await onSend(value);
    } catch (reason) {
      const unknown = reason instanceof ApiError && reason.status === 401;
      setError(unknown ? "No workspace has this key. Check that you copied all of it." : (reason as Error).message);
      setBusy(false);
      field.focus();
    }
  }

  return (
    <form noValidate onSubmit={submit}>
      <label htmlFor="value">{label}</label>
      <input
        {...input}
        id="value"
        name="value"
        autoFocus
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby="value-error"
        onChange={(event) => onType?.(event.target.value)}
      />
      <p className="field-error" id="value-error" role="alert">
        {error}
      </p>
      <button className="button" disabled={busy}>
        {busy && news ? "Starting the server…" : button}
      </button>
    </form>
  );
}
