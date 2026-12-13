// The history page (dashboard/MESSAGES.md, "The history page"): everything you sent in your own
// runs, newest first, read-only. Text from the logs is only ever set as textContent.
"use strict";

const WORD = { sent: "Sent", delivered: "Delivered", read: "Read", acted_on: "Acted on" };
const KIND = { answer: "Answer", message: "Message", stop: "Stop" };

function el(tag, attrs, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}
const nb = (s) => s.replace(/ /g, "\u00a0");

function when(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "not recorded";
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function item(h) {
  const li = el("li", { class: "history-item" });
  li.append(el("p", { class: "kick" }, `${KIND[h.kind] || "Message"} · ${when(h.ts)}`));
  li.append(el("b", {}, h.text));
  const facts = el("dl", { class: "facts" });
  const rows = [["Run", h.run_name], ["To", h.to_name]];
  if (h.question) rows.push(["Question", h.question.text ? `“${h.question.summary}”: ${h.question.text}` : `“${h.question.summary}”`]);
  const steps = ["sent", "delivered", "read", "acted_on"].filter((k) => h.times[k]).map((k) => `${nb(WORD[k])}\u00a0${nb(when(h.times[k]))}`);
  rows.push(["How far", steps.join(" · ") + (!h.times.delivered && !h.problem ? " · not delivered yet" : "")]);
  if (h.acted_text) rows.push(["What was done", h.acted_text]);
  for (const [k, v] of rows) facts.append(el("dt", {}, k), el("dd", {}, v));
  li.append(facts);
  if (h.problem) li.append(el("p", { class: "result bad" }, /^(Not delivered|Delivered)/.test(h.problem) ? `${h.problem}.` : `Not used: ${h.problem}.`));
  return li;
}

async function load() {
  const list = document.getElementById("history");
  const count = document.getElementById("history-count");
  try {
    const r = await fetch("/api/history");
    if (!r.ok) throw new Error(`the server said ${r.status}`);
    const items = await r.json();
    list.replaceChildren(...items.map(item));
    count.textContent = items.length === 0 ? "Nothing sent yet." : `${items.length} ${items.length === 1 ? "item" : "items"}.`;
  } catch (e) {
    count.textContent = `Couldn't load the history: ${e.message}.`;
  }
}

try {
  document.documentElement.classList.toggle("dark", localStorage.getItem("theme") === "dark");
} catch {
  /* no stored theme */
}
load();
