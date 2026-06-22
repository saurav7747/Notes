/* ===========================================================
   SAURAV NOTES — js/subject.js
   Handles the subject notes page: reads ?id= from the URL,
   loads the subject's notes from Supabase, renders note cards,
   supports search-by-title, and drives loading/empty/error states.
   Depends on window.SauravNotesAPI from js/supabase.js
   =========================================================== */

(function () {
  "use strict";

  let allNotes = [];
  let subjectId = null;

  /* ===========================================================
     THEME — same behavior as the home page (kept local so this
     page works standalone without depending on js/app.js).
     =========================================================== */
  function initTheme() {
    const toggle = document.getElementById("themeToggle");
    const saved = localStorage.getItem("sn-theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    applyTheme(theme);

    if (toggle) {
      toggle.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme") || "light";
        const next = current === "dark" ? "light" : "dark";
        applyTheme(next);
        localStorage.setItem("sn-theme", next);
      });
    }
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const toggle = document.getElementById("themeToggle");
    if (toggle) toggle.setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#0B1220" : "#2563EB");
  }

  /* ===========================================================
     HELPERS
     =========================================================== */
  function getSubjectIdFromUrl() {
    const params = new URLSearchParams(window.location.search);
    return params.get("id");
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str == null ? "" : String(str);
    return div.innerHTML;
  }

  function formatDate(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }

  function pdfIconSvg() {
    return (
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>' +
      '<path d="M14 2v6h6"/>' +
      "</svg>"
    );
  }

  /* ===========================================================
     UI STATE SWITCHING
     =========================================================== */
  function showState(state) {
    // state: "loading" | "list" | "empty" | "no-results" | "error"
    const els = {
      skeleton: document.getElementById("notesGridSkeleton"),
      grid: document.getElementById("notesGrid"),
      empty: document.getElementById("notesEmpty"),
      noResults: document.getElementById("notesNoResults"),
      error: document.getElementById("notesError")
    };
    els.skeleton.hidden = state !== "loading";
    els.grid.hidden = state !== "list";
    els.empty.hidden = state !== "empty";
    els.noResults.hidden = state !== "no-results";
    els.error.hidden = state !== "error";
  }

  /* ===========================================================
     LOAD SUBJECT TITLE (reuses getSubjects to find this id's name)
     =========================================================== */
  async function loadSubjectHeading(id) {
    const titleEl = document.getElementById("subjectTitle");
    const countEl = document.getElementById("subjectCount");
    try {
      const subjects = await window.SauravNotesAPI.getSubjects();
      const match = subjects.find((s) => String(s.id) === String(id));
      titleEl.textContent = match ? match.name : "Notes";
      document.title = (match ? match.name : "Notes") + " — Saurav Notes";
    } catch (_err) {
      titleEl.textContent = "Notes";
    } finally {
      countEl.textContent = "";
    }
  }

  /* ===========================================================
     LOAD NOTES
     =========================================================== */
  async function loadNotes() {
    showState("loading");
    const searchInput = document.getElementById("searchInput");
    const errorBody = document.getElementById("notesErrorBody");

    try {
      allNotes = await window.SauravNotesAPI.getSubjectNotes(subjectId);
      if (searchInput) searchInput.disabled = false;
      renderNotes(allNotes);
      updateCount(allNotes.length);
    } catch (err) {
      console.error("[Saurav Notes] Failed to load notes:", err);
      if (errorBody) errorBody.textContent = err.message || "Check your connection and try again.";
      showState("error");
    }
  }

  function updateCount(n) {
    const countEl = document.getElementById("subjectCount");
    if (!countEl) return;
    countEl.textContent = n === 0 ? "" : n + (n === 1 ? " note available" : " notes available");
  }

  function renderNotes(notes) {
    const grid = document.getElementById("notesGrid");
    grid.innerHTML = "";

    if (allNotes.length === 0) {
      showState("empty");
      return;
    }
    if (notes.length === 0) {
      showState("no-results");
      return;
    }

    notes.forEach((note, idx) => {
      const card = document.createElement("article");
      card.className = "note-card";
      card.style.animationDelay = (idx * 0.04) + "s";
      card.innerHTML =
        '<div class="note-card__top">' +
          '<span class="note-card__icon">' + pdfIconSvg() + "</span>" +
          "<div>" +
            '<h3 class="note-card__title">' + escapeHtml(note.title) + "</h3>" +
            '<p class="note-card__date">' + escapeHtml(formatDate(note.created_at)) + "</p>" +
          "</div>" +
        "</div>" +
        '<div class="note-card__actions">' +
          '<button type="button" class="btn btn--primary note-card__open">Open PDF</button>' +
        "</div>";

      card.querySelector(".note-card__open").addEventListener("click", () => {
        window.SauravNotesAPI.openPDF(note.file_url);
      });

      grid.appendChild(card);
    });

    showState("list");
  }

  /* ===========================================================
     SEARCH
     =========================================================== */
  function initSearch() {
    const input = document.getElementById("searchInput");
    if (!input) return;
    input.addEventListener("input", () => {
      const term = input.value.trim().toLowerCase();
      const filtered = term
        ? allNotes.filter((n) => n.title.toLowerCase().includes(term))
        : allNotes;
      renderNotes(filtered);
    });
  }

  /* ===========================================================
     INIT
     =========================================================== */
  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initSearch();

    subjectId = getSubjectIdFromUrl();
    const retryBtn = document.getElementById("notesRetry");
    if (retryBtn) retryBtn.addEventListener("click", loadNotes);

    if (!subjectId) {
      document.getElementById("subjectTitle").textContent = "Subject not found";
      const errorBody = document.getElementById("notesErrorBody");
      if (errorBody) errorBody.textContent = "No subject was specified. Go back and pick a subject.";
      showState("error");
      return;
    }

    loadSubjectHeading(subjectId);
    loadNotes();
  });
})();
