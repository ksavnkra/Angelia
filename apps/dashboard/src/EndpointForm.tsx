import { useState } from "react";
import type { FormEvent } from "react";
import { parseEventTypes } from "./api.ts";
import type { Endpoint, EndpointInput } from "./api.ts";

interface Props {
  endpoint?: Endpoint;
  onSave: (input: Pick<EndpointInput, "url" | "eventTypes">) => Promise<void>;
  onCancel: () => void;
  cancelLabel?: string;
}

export function EndpointForm({ endpoint, onSave, onCancel, cancelLabel = "Cancel" }: Props) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const id = endpoint?.id ?? "new";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await onSave({ url: String(data.get("url")).trim(), eventTypes: parseEventTypes(String(data.get("types"))) });
    } catch (reason) {
      setError((reason as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="endpoint-form" noValidate onSubmit={submit}>
      <div>
        <label htmlFor={`url-${id}`}>Address</label>
        <input
          id={`url-${id}`}
          name="url"
          type="url"
          inputMode="url"
          autoComplete="off"
          autoFocus
          defaultValue={endpoint?.url}
          placeholder="https://example.com/hooks"
          aria-describedby={`error-${id}`}
        />
      </div>
      <div>
        <label htmlFor={`types-${id}`}>Event types, or empty for all</label>
        <input
          id={`types-${id}`}
          name="types"
          autoComplete="off"
          spellCheck={false}
          defaultValue={endpoint?.eventTypes.join(", ")}
          placeholder="order.paid, order.sent"
          aria-describedby={`error-${id}`}
        />
      </div>
      <div className="endpoint-form__buttons">
        <button className="button" disabled={busy}>
          {endpoint ? "Save" : "Add endpoint"}
        </button>
        <button type="button" className="button button--quiet" onClick={onCancel}>
          {cancelLabel}
        </button>
      </div>
      <p className="field-error" id={`error-${id}`} role="alert">
        {error}
      </p>
    </form>
  );
}
