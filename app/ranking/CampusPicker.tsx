"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { countryFlag, countryName } from "@/lib/country-flags";
import { useTexts } from "../LangProvider";

type Campus = { id: number; name: string; country?: string };

type Item = { value: string; label: string; tag?: string };
type Row =
  | { kind: "header"; label: string }
  | { kind: "option"; item: Item; optIdx: number };

type Props = {
  campuses: Campus[];
  currentCampus: string; // "all" ou l'id en chaîne
  myCampusId?: number;
  disabled?: boolean;
  onSelect: (value: string) => void;
};

export default function CampusPicker({
  campuses,
  currentCampus,
  myCampusId,
  disabled,
  onSelect,
}: Props) {
  const t = useTexts();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isGlobal = currentCampus === "all";
  const currentLabel = isGlobal
    ? t.filters.allInline
    : (campuses.find((c) => String(c.id) === currentCampus)?.name ??
      t.filters.pick);

  const { rows, options } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (s: string) => s.toLowerCase().includes(q);
    // Un pays se cherche dans la langue de la page ou en anglais.
    const matchCountry = (country = "") =>
      match(country) || match(countryName(country, t.locale));

    const rows: Row[] = [];
    const options: Item[] = [];
    const pushOption = (item: Item) => {
      rows.push({ kind: "option", item, optIdx: options.length });
      options.push(item);
    };

    // Épinglés en haut, hors regroupement par pays.
    if (q === "" || match(t.filters.allSearch)) {
      pushOption({ value: "all", label: t.filters.all });
    }
    const my = campuses.find((c) => c.id === myCampusId);
    if (my && (match(my.name) || matchCountry(my.country))) {
      pushOption({ value: String(my.id), label: my.name, tag: t.filters.mine });
    }

    // Reste groupé par pays (ordre alphabétique).
    const rest = campuses.filter(
      (c) =>
        c.id !== myCampusId && (match(c.name) || matchCountry(c.country)),
    );
    const byCountry = new Map<string, Campus[]>();
    for (const c of rest) {
      const key = c.country?.trim() || t.filters.other;
      const arr = byCountry.get(key);
      if (arr) arr.push(c);
      else byCountry.set(key, [c]);
    }
    const countries = [...byCountry.keys()].sort((a, b) =>
      countryName(a, t.locale).localeCompare(countryName(b, t.locale), t.locale),
    );
    for (const country of countries) {
      rows.push({ kind: "header", label: country });
      for (const c of byCountry.get(country)!) {
        pushOption({ value: String(c.id), label: c.name });
      }
    }
    return { rows, options };
  }, [query, campuses, myCampusId, t]);

  // Garde l'option active visible pendant la navigation au clavier.
  useEffect(() => {
    if (!open) return;
    rootRef.current
      ?.querySelector(".campus-option.active")
      ?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  // Recentre la sélection clavier quand la liste change.
  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function choose(value: string) {
    setOpen(false);
    if (value !== currentCampus) onSelect(value);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, options.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const it = options[active];
      if (it) choose(it.value);
    }
  }

  return (
    <div className="campus-picker" ref={rootRef}>
      <button
        type="button"
        className="word"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {currentLabel}
      </button>

      {open && (
        <div className="campus-popover">
          <input
            ref={inputRef}
            className="campus-search"
            type="text"
            placeholder={t.filters.placeholder}
            aria-label={t.filters.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <ul className="campus-list" role="listbox">
            {options.length === 0 && (
              <li className="campus-empty">{t.filters.none}</li>
            )}
            {rows.map((row) => {
              if (row.kind === "header") {
                return (
                  <li
                    key={`h-${row.label}`}
                    className="campus-country"
                    role="presentation"
                  >
                    <span className="campus-flag" aria-hidden>
                      {countryFlag(row.label)}
                    </span>
                    {countryName(row.label, t.locale)}
                  </li>
                );
              }
              const { item, optIdx } = row;
              const selected = item.value === currentCampus;
              return (
                <li
                  key={item.value}
                  role="option"
                  aria-selected={selected}
                  className={`campus-option${optIdx === active ? " active" : ""}${
                    selected ? " selected" : ""
                  }`}
                  onMouseEnter={() => setActive(optIdx)}
                  onClick={() => choose(item.value)}
                >
                  <span className="campus-option-name">{item.label}</span>
                  {item.tag && <span className="campus-tag">{item.tag}</span>}
                  {selected && <span className="campus-check">✓</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
