"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { clubToday } from "../lib/club-date";

type Notice = { id: number; title: string; body: string; notice_date: string };
type PublicNews = { id: number; title: string; body: string; publishedAt: string; imageUrl?: string };

const adminHeaders = { "x-empire-admin": "1", "content-type": "application/json" };
const noticePath = "/api/empire/notices";
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Europe/London" });

function noticeDate(value: string) {
  const parsed = new Date(value.length === 10 ? value + "T12:00:00Z" : value);
  return Number.isNaN(parsed.valueOf()) ? value : dateFormat.format(parsed);
}

export function MemberUpdates() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [news, setNews] = useState<PublicNews[]>([]);
  const [noticeStatus, setNoticeStatus] = useState("Loading club notices…");
  const [newsStatus, setNewsStatus] = useState("Loading club news…");

  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      const options = { cache: "no-store" as const, signal: controller.signal };
      await Promise.all([
        fetch(noticePath, options).then(async (response) => {
          if (!response.ok) throw new Error("Notices unavailable");
          const data = await response.json();
          setNotices(data.notices ?? []);
          setNoticeStatus("");
        }).catch(() => {
          if (!controller.signal.aborted) setNoticeStatus("Club notices are temporarily unavailable.");
        }),
        fetch("/api/empire/news", options).then(async (response) => {
          if (!response.ok) throw new Error("News unavailable");
          const data = await response.json();
          setNews(data.news ?? []);
          setNewsStatus("");
        }).catch(() => {
          if (!controller.signal.aborted) setNewsStatus("Club news is temporarily unavailable.");
        }),
      ]);
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return (
    <div className="info-list">
      <h2>Club updates</h2>
      <h3>Member notices</h3>
      {noticeStatus ? <p role="status">{noticeStatus}</p> : !notices.length && <p>No current notices.</p>}
      <div className="member-notices-list">
        {notices.map((notice) => (
          <article key={notice.id}>
            <h4>{notice.title}</h4>
            <time dateTime={notice.notice_date}>{noticeDate(notice.notice_date)}</time>
            <p className="member-notice-body">{notice.body}</p>
          </article>
        ))}
      </div>
      <h3>Club news</h3>
      {newsStatus ? <p role="status">{newsStatus}</p> : !news.length && <p>No recent news.</p>}
      <div className="member-notices-list">
        {news.map((story) => (
          <article key={story.id}>
            <h4>{story.title}</h4>
            <time dateTime={story.publishedAt}>{noticeDate(story.publishedAt)}</time>
            {story.imageUrl && <img src={story.imageUrl} alt="" loading="lazy" />}
            <p className="member-notice-body">{story.body}</p>
          </article>
        ))}
      </div>
    </div>
  );
}

export function AdminNotices() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [editing, setEditing] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(noticePath, { headers: adminHeaders, cache: "no-store", signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The notices could not be loaded.");
      setNotices(data.notices);
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : "The notices could not be loaded.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(noticePath, {
        method: editing ? "PUT" : "POST", headers: adminHeaders,
        body: JSON.stringify({ ...values, id: editing?.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The notice could not be saved.");
      form.reset();
      setEditing(null);
      setMessage("The notice is saved in Updates.");
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The notice could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(notice: Notice) {
    if (!window.confirm("Delete “" + notice.title + "” from member Updates?")) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(noticePath, {
        method: "DELETE", headers: adminHeaders,
        body: JSON.stringify({ id: notice.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The notice could not be deleted.");
      if (editing?.id === notice.id) setEditing(null);
      setMessage("The notice was removed.");
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The notice could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-card">
      <h2>Club notices</h2>
      <p>Publish announcements to signed-in members in their Updates tab.</p>
      <form key={editing?.id ?? "new"} onSubmit={(event) => void save(event)}>
        <label>Headline<input name="title" required maxLength={160} defaultValue={editing?.title} /></label>
        <label>Date<input name="date" type="date" required defaultValue={editing?.notice_date ?? clubToday()} /></label>
        <label>Notice<textarea name="body" required maxLength={3000} defaultValue={editing?.body} /></label>
        <button type="submit" className="primary" disabled={busy}>{editing ? "Save changes" : "Publish notice"}</button>
        {editing && <button type="button" className="outline" disabled={busy} onClick={() => setEditing(null)}>Cancel edit</button>}
      </form>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="member-notices-list">
        {notices.map((notice) => (
          <article key={notice.id}>
            <h3>{notice.title}</h3>
            <time dateTime={notice.notice_date}>{noticeDate(notice.notice_date)}</time>
            <p className="member-notice-body">{notice.body}</p>
            <button type="button" className="outline" disabled={busy} onClick={() => setEditing(notice)}>Edit</button>{" "}
            <button type="button" className="outline" disabled={busy} onClick={() => void remove(notice)}>Delete</button>
          </article>
        ))}
      </div>
    </section>
  );
}
