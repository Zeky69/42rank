"use client";

import { useEffect, useState } from "react";
import ClickableAvatar from "./ClickableAvatar";

// Rappel flottant de ta place, visible seulement quand ta card ne l'est pas.
export default function MeDock({
  rank,
  login,
  level,
  src,
}: {
  rank: number;
  login: string;
  level: string;
  src: string | null;
}) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const card = document.getElementById("toi");
    if (!card) return;
    const io = new IntersectionObserver(([entry]) =>
      setShown(!entry.isIntersecting),
    );
    io.observe(card);
    return () => io.disconnect();
  }, []);

  return (
    <a
      href="#toi"
      className={`dock${shown ? " shown" : ""}`}
      tabIndex={shown ? 0 : -1}
      aria-hidden={!shown}
      title="Aller à ta card"
    >
      <ClickableAvatar
        src={src}
        alt={login}
        login={login}
        className="dock-img"
        zoom={false}
      />
      <strong>{rank}</strong>
      <span>{login}</span>
      <span className="level">{level}</span>
    </a>
  );
}
