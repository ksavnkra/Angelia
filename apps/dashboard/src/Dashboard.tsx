import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, withKey } from "./api.ts";
import type { Api } from "./api.ts";
import { Endpoints } from "./Endpoints.tsx";
import { Events } from "./Events.tsx";
import { useServerNews } from "./server.ts";
import { SignIn } from "./SignIn.tsx";
import "./dashboard.css";

const STORAGE = "angelia.key";
const PAGES = { "/endpoints": ["Endpoints", Endpoints], "/events": ["Events", Events] } as const;

/** What a page of the workspace gets. */
export interface PageProps {
  api: Api;
  /** Shows what went wrong, or signs out if the key is no longer known. Undefined takes the message back. */
  onError: (reason: unknown) => void;
}

const here = location.pathname.startsWith("/events") ? "/events" : "/endpoints";

export default function Dashboard() {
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
      <header className="bar">
        <div className="container">
          <Wordmark />
          <ServerNews />
        </div>
      </header>
      <SignIn onKey={open} />
    </>
  );
}

const Wordmark = () => (
  <a className="wordmark" href="/">
    Angelia
  </a>
);

function ServerNews() {
  const news = useServerNews();
  return (
    <p className="bar__news" role="status">
      {news}
    </p>
  );
}

function Workspace({ apiKey, onLeave }: { apiKey: string; onLeave: () => void }) {
  const api = useMemo(() => withKey(apiKey), [apiKey]);
  const [name, setName] = useState<string>();
  const [error, setError] = useState<string>();
  const Page = PAGES[here][1];

  const fail = useCallback(
    (reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 401) onLeave();
      else setError((reason as Error | undefined)?.message);
    },
    [onLeave],
  );
  useEffect(() => void api.tenant().then((tenant) => setName(tenant.name), fail), [api, fail]);

  return (
    <>
      <header className="bar">
        <div className="container">
          <Wordmark />
          <nav aria-label="Workspace">
            {Object.entries(PAGES).map(([path, [label]]) => (
              <a key={path} href={path} aria-current={path === here ? "page" : undefined}>
                {label}
              </a>
            ))}
          </nav>
          <span className="bar__name">{name}</span>
          <button type="button" className="text-button" onClick={onLeave}>
            Sign out
          </button>
          <ServerNews />
        </div>
      </header>
      <main className="workspace container">
        {error && (
          <p className="notice" role="alert">
            {error}
            <button type="button" className="text-button" onClick={() => location.reload()}>
              Try again
            </button>
          </p>
        )}
        <Page api={api} onError={fail} />
      </main>
    </>
  );
}
