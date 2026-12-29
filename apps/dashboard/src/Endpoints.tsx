import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, withKey } from "./api.ts";
import type { Endpoint } from "./api.ts";
import { EndpointForm } from "./EndpointForm.tsx";
import { EndpointRow } from "./EndpointRow.tsx";
import { SignIn } from "./SignIn.tsx";
import { Stamp } from "./Stamp.tsx";
import "./endpoints.css";

const STORAGE = "angelia.key";

export default function Endpoints() {
  const [key, setKey] = useState(() => localStorage.getItem(STORAGE));

  const open = (next: string) => {
    localStorage.setItem(STORAGE, next);
    setKey(next);
  };
  const leave = useCallback(() => {
    localStorage.removeItem(STORAGE);
    setKey(null);
  }, []);

  return key ? (
    <Workspace key={key} apiKey={key} onLeave={leave} />
  ) : (
    <>
      <Bar />
      <SignIn onKey={open} />
    </>
  );
}

function Bar({ name, onLeave }: { name?: string; onLeave?: () => void }) {
  return (
    <header className="bar">
      <div className="container">
        <a className="wordmark" href="/">
          Angelia
        </a>
        {name && <span className="bar__name">{name}</span>}
        {onLeave && (
          <button type="button" className="text-button" onClick={onLeave}>
            Sign out
          </button>
        )}
      </div>
    </header>
  );
}

function Workspace({ apiKey, onLeave }: { apiKey: string; onLeave: () => void }) {
  const api = useMemo(() => withKey(apiKey), [apiKey]);
  const [name, setName] = useState<string>();
  const [endpoints, setEndpoints] = useState<Endpoint[]>();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();

  const fail = useCallback(
    (reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 401) onLeave();
      else setError((reason as Error).message);
    },
    [onLeave],
  );

  const load = useCallback(() => {
    setError(undefined);
    Promise.all([api.tenant(), api.list()]).then(([tenant, list]) => {
      setName(tenant.name);
      setEndpoints(list);
    }, fail);
  }, [api, fail]);
  useEffect(load, [load]);

  const replace = (next: Endpoint) => setEndpoints((all) => all?.map((one) => (one.id === next.id ? next : one)));

  return (
    <>
      <Bar name={name} onLeave={onLeave} />
      <main className="workspace container">
        <div className="workspace__head">
          <h1>Endpoints</h1>
          {endpoints && endpoints.length > 0 && !adding && (
            <button type="button" className="button" onClick={() => setAdding(true)}>
              Add endpoint
            </button>
          )}
        </div>

        {error && (
          <p className="notice" role="alert">
            {error}
            {!endpoints && (
              <button type="button" className="text-button" onClick={load}>
                Try again
              </button>
            )}
          </p>
        )}

        {adding && (
          <EndpointForm
            onSave={async (input) => {
              const created = await api.create({ ...input, enabled: true });
              setEndpoints((all = []) => [created, ...all]);
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        )}

        {!endpoints && !error && (
          <ul className="endpoints" aria-busy="true" aria-label="Loading endpoints">
            {[0, 1, 2].map((i) => (
              <li key={i} className="endpoint endpoint--loading" />
            ))}
          </ul>
        )}

        {endpoints && endpoints.length > 0 && (
          <ul className="endpoints">
            {endpoints.map((endpoint) => (
              <EndpointRow
                key={endpoint.id}
                endpoint={endpoint}
                api={api}
                onChange={replace}
                onRemove={() => setEndpoints((all) => all?.filter((one) => one.id !== endpoint.id))}
                onError={fail}
              />
            ))}
          </ul>
        )}

        {endpoints?.length === 0 && !adding && (
          <div className="empty">
            <Stamp lepta={2} />
            <div>
              <h2>No endpoints yet</h2>
              <p>An endpoint is an address of yours that receives events. Each one gets its own signing secret.</p>
              <button type="button" className="button" onClick={() => setAdding(true)}>
                Add endpoint
              </button>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
