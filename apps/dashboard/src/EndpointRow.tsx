import { useState } from "react";
import { Bird, birdFor } from "./Bird.tsx";
import type { Api, Endpoint, EndpointInput, Secret } from "./api.ts";
import { EndpointForm } from "./EndpointForm.tsx";
import { DELETE_LOOK, KEY_LOOK, SWITCH_LOOK } from "./looks.ts";
import HoldButton from "./vendor/react-bits/HoldButton.tsx";
import KeyReveal from "./vendor/react-bits/KeyReveal.tsx";
import SquishSwitch from "./vendor/react-bits/SquishSwitch.tsx";

interface Props {
  endpoint: Endpoint;
  api: Api;
  onChange: (endpoint: Endpoint) => void;
  onRemove: () => void;
  onError: (reason: unknown) => void;
}

export function EndpointRow({ endpoint, api, onChange, onRemove, onError }: Props) {
  const [editing, setEditing] = useState(false);
  const [secret, setSecret] = useState<Secret>();
  const { id, url, eventTypes, enabled, failing } = endpoint;

  const save = async (change: Partial<EndpointInput>) => onChange(await api.update(id, change));

  function pause(next: boolean) {
    onChange({ ...endpoint, enabled: next });
    save({ enabled: next }).catch((reason) => {
      onChange(endpoint);
      onError(reason);
    });
  }

  return (
    <li className="endpoint" data-paused={!enabled}>
      <Bird name={birdFor(id)} className="endpoint__bird" />
      <div className="endpoint__what">
        <strong>{url}</strong>
        <span>{eventTypes.length ? eventTypes.join(", ") : "All event types"}</span>
        {enabled && failing && (
          <span className="endpoint__failing">Keeps failing. Tried once a minute until it answers with 2xx</span>
        )}
      </div>
      <SquishSwitch
        {...SWITCH_LOOK}
        checked={enabled}
        onChange={pause}
        label={enabled ? "Receiving" : "Paused"}
        ariaLabel={`Send events to ${url}`}
        className="endpoint__switch"
      />
      <div className="endpoint__buttons">
        <button
          type="button"
          className="text-button"
          aria-expanded={secret !== undefined}
          onClick={() => (secret ? setSecret(undefined) : api.secret(id).then(setSecret, onError))}
        >
          Secret
        </button>
        <button type="button" className="text-button" aria-expanded={editing} onClick={() => setEditing(!editing)}>
          Edit
        </button>
        <HoldButton {...DELETE_LOOK} doneLabel="Deleting" onHold={() => api.remove(id).then(onRemove, onError)}>
          Hold to delete
        </HoldButton>
      </div>
      {secret && (
        <div className="endpoint__more">
          <KeyReveal value={secret.secret} label="signing secret" mode="toggle" hideAfter={20_000} prefix={6} {...KEY_LOOK} />
          {secret.oldUntil ? (
            <p className="endpoint__hint">
              This one is new. The one before signs as well until {new Date(secret.oldUntil).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}, so change your receiver by then.
            </p>
          ) : (
            <p className="endpoint__hint">
              <button type="button" className="button button--quiet" onClick={() => api.rotate(id).then(setSecret, onError)}>
                Make a new one
              </button>
              The old one then signs as well for a day.
            </p>
          )}
        </div>
      )}
      {editing && (
        <div className="endpoint__more">
          <EndpointForm
            endpoint={endpoint}
            onSave={async (input) => {
              await save(input);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        </div>
      )}
    </li>
  );
}
