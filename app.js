/* ===========================================================
   SAURAV NOTES — app.js
   Handles: splash sequence, theme toggle, home subject grid.
   Depends on window.SauravNotesAPI.getSubjects() from js/supabase.js
   =========================================================== */

(function () {
  "use strict";

  /* ---------- Subject presentation config ----------
     Maps a subject's `name` (as stored in Supabase) to its
     icon, accent "spine" color and a short shelf label.
     Order here also defines display order on the home page. */
  const SUBJECT_PRESENTATION = [
    { match: "11th Maths",             icon: "📘", spine: "var(--spine-maths)", label: "Algebra · Calculus · Trig" },
    { match: "11th Physics Part 1",    icon: "⚛️", spine: "var(--spine-phy1)",  label: "Mechanics · Units" },
    { match: "11th Physics Part 2",    icon: "⚛️", spine: "var(--spine-phy2)",  label: "Thermo · Waves" },
    { match: "11th Chemistry Part 1",  icon: "🧪", spine: "var(--spine-chem1)", label: "Basic Concepts · Structure" },
    { match: "11th Chemistry Part 2",  icon: "🧪", spine: "var(--spine-chem2)", label: "Equilibrium · Redox" }
  ];

  function presentationFor(name) {
    return (
      SUBJECT_PRESENTATION.find((p) => p.match.toLowerCase() === String(name).toLowerCase()) ||
      { icon: "📒", spine: "var(--primary)", label: "Notes" }
    );
  }

  /* ===========================================================
     SPLASH SCREEN — typewriter + fade, ~0.4s total, then reveal app
     =========================================================== */
  function runSplash() {
    const splash = document.getElementById("splash");
    const titleEl = document.getElementById("splashTitle");
    const app = document.getElementById("app");
    const fullText = "Saurav Notes";

    if (!splash || !titleEl || !app) return revealApp(app, splash);

    let i = 0;
    const stepMs = 14; // fast typewriter so the whole splash fits ~0.4s
    const typer = setInterval(() => {
      titleEl.textContent = fullText.slice(0, i + 1);
      i++;
      if (i >= fullText.length) {
        clearInterval(typer);
        titleEl.style.borderRightColor = "transparent";
      }
    }, stepMs);

    setTimeout(() => revealApp(app, splash), 400);
  }

  function revealApp(app, splash) {
    if (splash) {
      splash.classList.add("is-leaving");
      setTimeout(() => splash.remove(), 380);
    }
    if (app) app.hidden = false;
  }

  /* ===========================================================
     THEME — auto-detect system, manual toggle, persist choice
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
     RIPPLE EFFECT — small, contained, on press
     =========================================================== */
  function attachRipple(el) {
    el.addEventListener("pointerdown", (e) => {
      const rect = el.getBoundingClientRect();
      const ripple = document.createElement("span");
      const size = Math.max(rect.width, rect.height);
      ripple.className = "ripple";
      ripple.style.width = ripple.style.height = size + "px";
      ripple.style.left = e.clientX - rect.left - size / 2 + "px";
      ripple.style.top = e.clientY - rect.top - size / 2 + "px";
      el.appendChild(ripple);
      ripple.addEventListener("animationend", () => ripple.remove());
    });
  }

  /* ===========================================================
     HOME — load & render subject cards
     =========================================================== */
  async function loadSubjects() {
    const grid = document.getElementById("subjectGrid");
    const skeleton = document.getElementById("subjectGridSkeleton");
    const errorState = document.getElementById("subjectError");
    const retryBtn = document.getElementById("subjectRetry");

    if (!grid) return;

    grid.dataset.loading = "true";
    if (skeleton) skeleton.hidden = false;
    if (errorState) errorState.hidden = true;

    try {
      if (!window.SauravNotesAPI || typeof window.SauravNotesAPI.getSubjects !== "function") {
        throw new Error("Supabase client (js/supabase.js) is not loaded yet.");
      }

      const subjects = await window.SauravNotesAPI.getSubjects();
      renderSubjects(Array.isArray(subjects) ? subjects : []);

      grid.dataset.loading = "false";
      if (skeleton) skeleton.hidden = true;
    } catch (err) {
      console.error("[Saurav Notes] Failed to load subjects:", err);
      if (skeleton) skeleton.hidden = true;
      if (errorState) errorState.hidden = false;
    }
  }

  function renderSubjects(subjects) {
    const grid = document.getElementById("subjectGrid");
    if (!grid) return;
    grid.innerHTML = "";

    if (subjects.length === 0) {
      const empty = document.createElement("div");
      empty.className = "state";
      empty.innerHTML =
        '<p class="state__title">No subjects yet</p>' +
        '<p class="state__body">Check back once subjects are added.</p>';
      grid.appendChild(empty);
      return;
    }

    // Order subjects to match SUBJECT_PRESENTATION order when possible
    const ordered = SUBJECT_PRESENTATION
      .map((p) => subjects.find((s) => String(s.name).toLowerCase() === p.match.toLowerCase()))
      .filter(Boolean);
    const remaining = subjects.filter((s) => !ordered.includes(s));
    const finalList = ordered.concat(remaining);

    finalList.forEach((subject, idx) => {
      const presentation = presentationFor(subject.name);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "card";
      card.style.animationDelay = (idx * 0.05) + "s";
      card.setAttribute("aria-label", "Open " + subject.name);
      card.innerHTML =
        '<span class="card__spine" style="background:' + presentation.spine + '" aria-hidden="true">' +
          presentation.icon +
        "</span>" +
        '<span class="card__body">' +
          '<span class="card__title">' + escapeHtml(subject.name) + "</span>" +
          '<span class="card__meta">' + escapeHtml(presentation.label) + "</span>" +
        "</span>";

      attachRipple(card);
      card.addEventListener("click", () => {
        window.location.href = "subject.html?id=" + encodeURIComponent(subject.id);
      });

      grid.appendChild(card);
    });
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  /* ===========================================================
     INIT
     =========================================================== */
  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    runSplash();
    loadSubjects();

    const retryBtn = document.getElementById("subjectRetry");
    if (retryBtn) retryBtn.addEventListener("click", loadSubjects);
  });
})();
