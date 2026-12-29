import { useState } from "react";
import type { FormEvent } from "react";
import { ApiError, createTenant, withKey } from "./api.ts";
import { Stamp } from "./Stamp.tsx";
import KeyReveal from "./vendor/react-bits/KeyReveal.tsx";
import { KEY_LOOK } from "./looks.ts";

/** Creates a workspace, or opens one with its key. */
export function SignIn({ onKey }: { onKey: (key: string) => void }) {
  const [created, setCreated] = useState<string>();
  const [error, setError] = useState<{ form: "new" | "key"; text: string }>();
  const [busy, setBusy] = useState(false);

  function submit(form: "new" | "key", send: (value: string) => Promise<void>) {
    return async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const input = event.currentTarget.elements.namedItem(form) as HTMLInputElement;
      const value = input.value.trim();
      setError(undefined);
      setBusy(true);
      try {
        if (!value) throw new ApiError(0, form === "new" ? "Give the workspace a name." : "Paste your API key.");
        await send(value);
      } catch (reason) {
        const unknown = reason instanceof ApiError && reason.status === 401;
        setError({ form, text: unknown ? "No workspace has this key. Check that you copied all of it." : (reason as Error).message });
        input.focus();
      } finally {
        setBusy(false);
      }
    };
  }

  if (created) {
    return (
      <main className="signin container">
        <Stamp lepta={20} className="signin__stamp" />
        <div>
          <h1>Save your API key now</h1>
          <p>It is the only way into this workspace. Angelia keeps a hash of it and cannot show it again.</p>
          <KeyReveal value={created} label="API key" mode="toggle" hideAfter={20_000} prefix={4} {...KEY_LOOK} />
          <button type="button" className="button" onClick={() => onKey(created)}>
            I have saved it
          </button>
        </div>
      </main>
    );
  }

  const field = (form: "new" | "key") => ({
    id: form,
    name: form,
    "aria-invalid": error?.form === form || undefined,
    "aria-describedby": `${form}-error`,
  });

  return (
    <main className="signin container">
      <Stamp lepta={20} className="signin__stamp" />
      <div>
        <h1>Create a workspace</h1>
        <p>It holds your endpoints and has an API key of its own.</p>
        <form
          noValidate
          onSubmit={submit("new", async (name) => setCreated((await createTenant(name)).apiKey))}
        >
          <label htmlFor="new">Name</label>
          <div className="field-row">
            <input {...field("new")} maxLength={80} autoComplete="organization" />
            <button className="button" disabled={busy}>
              Create
            </button>
          </div>
          <p className="field-error" id="new-error" role="alert">
            {error?.form === "new" && error.text}
          </p>
        </form>

        <h2>Open one you have</h2>
        <form
          noValidate
          onSubmit={submit("key", async (key) => {
            await withKey(key).tenant();
            onKey(key);
          })}
        >
          <label htmlFor="key">API key</label>
          <div className="field-row">
            <input {...field("key")} type="password" autoComplete="current-password" spellCheck={false} />
            <button className="button button--quiet" disabled={busy}>
              Open
            </button>
          </div>
          <p className="field-error" id="key-error" role="alert">
            {error?.form === "key" && error.text}
          </p>
        </form>
      </div>
    </main>
  );
}
