"use client";

import { useEffect, useState } from "react";
import "./sponsor-strip.css";

type PublishedSponsor = {
  id: number;
  title: string;
  description: string;
  website: string;
  logoUrl: string;
};

export function usePublishedSponsors() {
  const [sponsors, setSponsors] = useState<PublishedSponsor[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/empire/sponsors", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json();
        setSponsors(data.sponsors ?? []);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return sponsors;
}

export function SponsorStrip() {
  const sponsors = usePublishedSponsors().filter((sponsor) => sponsor.logoUrl);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(preference.matches);
    sync();
    preference.addEventListener("change", sync);
    return () => preference.removeEventListener("change", sync);
  }, []);

  if (!sponsors.length) return null;
  const animated = sponsors.length > 1 && !reducedMotion;
  return (
    <section className="sponsor-strip" aria-labelledby="sponsor-strip-title">
      <div className="wrap sponsor-strip-heading">
        <h2 id="sponsor-strip-title">Club sponsors</h2>
        <div>
          {animated && (
            <button type="button" className="outline" aria-controls="sponsor-strip-track" onClick={() => setPaused((value) => !value)}>
              {paused ? "Resume sponsor strip" : "Pause sponsor strip"}
            </button>
          )}
          <a href="/sponsors">View sponsors</a>
        </div>
      </div>
      <div className="wrap sponsor-strip-window" data-scroll={animated && !paused} style={{ maxWidth: sponsors.length * 176 + 2 }}>
        <div className="sponsor-strip-track" id="sponsor-strip-track">
          <ul className="sponsor-strip-group">
            {sponsors.map((sponsor) => (
              <li key={sponsor.id}>
                {sponsor.website ? (
                  <a href={sponsor.website} target="_blank" rel="noopener noreferrer">
                    <img src={sponsor.logoUrl} alt={sponsor.title} width={136} height={60} loading="lazy" />
                  </a>
                ) : <img src={sponsor.logoUrl} alt={sponsor.title} width={136} height={60} loading="lazy" />}
              </li>
            ))}
          </ul>
          {animated && !paused && (
            <ul className="sponsor-strip-group sponsor-strip-copy" aria-hidden="true">
              {sponsors.map((sponsor) => (
                <li key={sponsor.id}>
                  {sponsor.website ? (
                    <a href={sponsor.website} tabIndex={-1} target="_blank" rel="noopener noreferrer" onMouseDown={(event) => event.preventDefault()}>
                      <img src={sponsor.logoUrl} alt="" width={136} height={60} loading="lazy" />
                    </a>
                  ) : <img src={sponsor.logoUrl} alt="" width={136} height={60} loading="lazy" />}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
