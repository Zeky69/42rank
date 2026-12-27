"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MIN_QUERY, type FoundUser, type SearchMessage } from "@/lib/search-types";
import ClickableAvatar from "./ranking/ClickableAvatar";
import { useTexts } from "./LangProvider";

const DEBOUNCE_MS = 120;

type Answer = SearchMessage & { query: string };

// Réponses complètes déjà reçues : effacer une lettre ne redemande rien.
const answers = new Map<string, FoundUser[]>();

const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
const profileHref = (login: string) => `/user/${encodeURIComponent(login)}`;

async function readSearch(
  query: string,
  signal: AbortSignal,
  onMessage: (message: SearchMessage) => void,
) {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) onMessage(JSON.parse(line) as SearchMessage);
  }
}

export default function UserSearch() {
  const t = useTexts();
  const router = useRouter();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const query = normalize(text);
  const searchable = query.length >= MIN_QUERY;
  // En attendant la réponse, on garde les résultats précédents qui
  // correspondent encore : la liste se resserre à chaque lettre sans clignoter.
  const current = answer?.query === query;
  const users = !searchable
    ? []
    : current
      ? answer!.users
      : (answer?.users ?? []).filter((u) => `${u.login} ${u.name.toLowerCase()}`.includes(query));
  const pending = searchable && !(current && answer!.done);
  const failed = current && !!answer?.error;

  useEffect(() => {
    setActive(0);
    if (query.length < MIN_QUERY) {
      setAnswer(null);
      return;
    }
    const known = answers.get(query);
    if (known) {
      setAnswer({ query, users: known, done: true });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      readSearch(query, controller.signal, (message) => {
        if (controller.signal.aborted) return;
        if (message.done && !message.error) answers.set(query, message.users);
        setAnswer((previous) =>
          // Rien de connu tout de suite : on garde l'affichage précédent.
          !message.done && message.users.length === 0
            ? previous
            : { ...message, query },
        );
      }).catch(() => {
        if (controller.signal.aborted) return;
        setAnswer({ query, users: [], done: true, error: true });
      });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, attempt]);

  // « / » ouvre la recherche depuis n'importe où dans la page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Prépare le squelette de la page visée : le clic s'affiche aussitôt.
  const activeLogin = open ? users[active]?.login : undefined;
  useEffect(() => {
    if (activeLogin) router.prefetch(profileHref(activeLogin));
  }, [activeLogin, router]);

  function choose(login: string) {
    setOpen(false);
    setText("");
    inputRef.current?.blur();
    router.push(profileHref(login));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      if (open && query) setOpen(false);
      else {
        setText("");
        inputRef.current?.blur();
      }
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (users.length === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (a + step + users.length) % users.length);
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // Pas de résultat d'une saisie précédente : on attend la bonne liste.
      if (current && users[active]) choose(users[active].login);
    }
  }

  const showPanel = open && query.length > 0;
  const optionId = (i: number) => `user-search-${i}`;

  return (
    <div
      className="user-search"
      ref={rootRef}
      role="search"
      onBlur={(e) => {
        if (e.relatedTarget && !rootRef.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <input
        ref={inputRef}
        className="user-search-input"
        type="search"
        role="combobox"
        aria-label={t.search.label}
        aria-expanded={showPanel}
        aria-controls="user-search-list"
        aria-autocomplete="list"
        aria-activedescendant={showPanel && users[active] ? optionId(active) : undefined}
        aria-busy={pending}
        placeholder={t.search.placeholder}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        maxLength={60}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      <kbd className="user-search-key" aria-hidden="true">/</kbd>

      {showPanel && (
        <div className="user-search-panel">
          <ul id="user-search-list" role="listbox" aria-label={t.search.label}>
            {users.map((user, i) => (
              <li
                key={user.login}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                className={`found${i === active ? " active" : ""}`}
                onMouseMove={() => setActive(i)}
                onClick={() => choose(user.login)}
              >
                <ClickableAvatar
                  src={user.image}
                  alt={user.login}
                  login={user.login}
                  className="found-img"
                  zoom={false}
                />
                <span className="found-who">
                  <strong>{user.login}</strong>
                  <span>{user.name}</span>
                </span>
                {user.poolYear && <span className="found-year">{user.poolYear}</span>}
              </li>
            ))}
          </ul>
          <div role="status">
            {!searchable && <p className="found-note">{t.search.short}</p>}
            {pending && users.length === 0 && (
              <>
                <span className="sr-only">{t.search.loading}</span>
                {[0, 1, 2].map((i) => (
                  <div key={i} className="found" aria-hidden="true">
                    <span className="found-img skel" />
                    <span className="skel" style={{ width: `${46 - i * 9}%`, height: 14 }} />
                  </div>
                ))}
              </>
            )}
            {searchable && !pending && !failed && users.length === 0 && (
              <p className="found-note">
                <strong>{t.search.none}</strong>
                {t.search.noneHint}
              </p>
            )}
            {failed && (
              <p className="found-note">
                <strong>{t.search.failed}</strong>
                <button
                  type="button"
                  className="found-retry"
                  onClick={() => {
                    setAnswer(null);
                    setAttempt((n) => n + 1);
                    inputRef.current?.focus();
                  }}
                >
                  {t.search.retry}
                </button>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
