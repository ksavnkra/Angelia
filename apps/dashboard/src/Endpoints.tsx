import { useEffect, useState } from "react";
import { Bird } from "./Bird.tsx";
import type { Endpoint } from "./api.ts";
import type { PageProps } from "./Dashboard.tsx";
import { EndpointForm } from "./EndpointForm.tsx";
import { EndpointRow } from "./EndpointRow.tsx";

export function Endpoints({ api, onError }: PageProps) {
  const [endpoints, setEndpoints] = useState<Endpoint[]>();
  const [adding, setAdding] = useState(false);

  useEffect(() => void api.list().then(setEndpoints, onError), [api, onError]);

  const replace = (next: Endpoint) => setEndpoints((all) => all?.map((one) => (one.id === next.id ? next : one)));

  return (
    <>
      <div className="workspace__head">
        <h1>Endpoints</h1>
        {endpoints && endpoints.length > 0 && !adding && (
          <button type="button" className="button" onClick={() => setAdding(true)}>
            Add endpoint
          </button>
        )}
      </div>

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

      {!endpoints && (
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
              onError={onError}
            />
          ))}
        </ul>
      )}

      {endpoints?.length === 0 && !adding && (
        <div className="empty">
          <Bird name="hill" />
          <div>
            <h2>No endpoints yet</h2>
            <p>An endpoint is an address of yours that receives events. Each one gets its own signing secret.</p>
            <button type="button" className="button" onClick={() => setAdding(true)}>
              Add endpoint
            </button>
          </div>
        </div>
      )}
    </>
  );
}
