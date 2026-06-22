/* ===========================================================
   SAURAV NOTES — js/admin.js
   Handles: admin login/logout, subject selectors, uploading
   notes, listing notes per subject, and deleting notes.
   Depends on window.SauravNotesAPI from js/supabase.js
   =========================================================== */

(function () {
  "use strict";

  let subjectsCache = [];
  let currentViewNotes = [];
  let pendingDeleteNote = null;

  /* ===========================================================
     THEME (same behavior as the other pages)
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
  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str == null ? "" : String(str);
    return div.innerHTML;
  }

  function formatDate(isoString) {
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

  function setBusy(button, busy) {
    if (!button) return;
    button.disabled = busy;
    button.setAttribute("data-busy", busy ? "true" : "false");
    const spinner = button.querySelector(".spinner");
    if (spinner) spinner.hidden = !busy;
  }

  let toastTimer = null;
  function showToast(message, variant) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.className = "toast" + (variant ? " toast--" + variant : "");
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
  }

  /* ===========================================================
     AUTH — login screen <-> dashboard
     =========================================================== */
  function showLogin() {
    document.getElementById("loginScreen").hidden = false;
    document.getElementById("dashboard").hidden = true;
  }

  function showDashboard(user) {
    document.getElementById("loginScreen").hidden = true;
    document.getElementById("dashboard").hidden = false;
    const welcome = document.getElementById("adminWelcome");
    if (welcome) welcome.textContent = user && user.email ? "Signed in as " + user.email : "";
    initDashboardData();
  }

  function initAuth() {
    const user = window.SauravNotesAPI.getCurrentUser();
    if (user) {
      showDashboard(user);
    } else {
      showLogin();
    }

    const loginForm = document.getElementById("loginForm");
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("loginEmail").value.trim();
      const password = document.getElementById("loginPassword").value;
      const errorEl = document.getElementById("loginError");
      const submitBtn = document.getElementById("loginSubmit");

      errorEl.hidden = true;
      setBusy(submitBtn, true);

      const { user: loggedInUser, error } = await window.SauravNotesAPI.adminLogin(email, password);

      setBusy(submitBtn, false);

      if (error) {
        errorEl.textContent = error;
        errorEl.hidden = false;
        return;
      }

      loginForm.reset();
      showDashboard(loggedInUser);
    });

    const logoutBtn = document.getElementById("logoutBtn");
    logoutBtn.addEventListener("click", async () => {
      await window.SauravNotesAPI.logout();
      showLogin();
      showToast("Logged out", "");
    });
  }

  /* ===========================================================
     DASHBOARD DATA — subject selectors + notes list
     =========================================================== */
  async function initDashboardData() {
    await populateSubjectSelectors();
    initUploadForm();
    initViewSubjectSelector();
    initDeleteDialog();

    const retryBtn = document.getElementById("notesListRetry");
    if (retryBtn) retryBtn.addEventListener("click", () => loadNotesForSelectedSubject());
  }

  async function populateSubjectSelectors() {
    const uploadSelect = document.getElementById("uploadSubject");
    const viewSelect = document.getElementById("viewSubject");

    try {
      subjectsCache = await window.SauravNotesAPI.getSubjects();
      const optionsHtml =
        '<option value="" disabled selected>Choose a subject…</option>' +
        subjectsCache.map((s) => '<option value="' + s.id + '">' + escapeHtml(s.name) + "</option>").join("");

      uploadSelect.innerHTML = optionsHtml;

      viewSelect.innerHTML =
        '<option value="" disabled selected>Choose a subject…</option>' +
        subjectsCache.map((s) => '<option value="' + s.id + '">' + escapeHtml(s.name) + "</option>").join("");

      // Default the "view" selector to the first subject so the panel isn't empty.
      if (subjectsCache.length > 0) {
        viewSelect.value = String(subjectsCache[0].id);
        loadNotesForSelectedSubject();
      }
    } catch (err) {
      console.error("[Saurav Notes] Failed to load subjects:", err);
      uploadSelect.innerHTML = '<option value="" disabled selected>Couldn\'t load subjects</option>';
      viewSelect.innerHTML = '<option value="" disabled selected>Couldn\'t load subjects</option>';
      showToast("Couldn't load subjects. Check your connection.", "danger");
    }
  }

  /* ---------- Upload form ---------- */
  function initUploadForm() {
    const form = document.getElementById("uploadForm");
    const errorEl = document.getElementById("uploadError");
    const successEl = document.getElementById("uploadSuccess");
    const submitBtn = document.getElementById("uploadSubmit");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errorEl.hidden = true;
      successEl.hidden = true;

      const subjectId = document.getElementById("uploadSubject").value;
      const title = document.getElementById("uploadTitle").value.trim();
      const fileInput = document.getElementById("uploadFile");
      const file = fileInput.files[0];

      if (!subjectId || !title || !file) {
        errorEl.textContent = "Please choose a subject, a title and a PDF file.";
        errorEl.hidden = false;
        return;
      }
      if (file.type !== "application/pdf") {
        errorEl.textContent = "Only PDF files can be uploaded.";
        errorEl.hidden = false;
        return;
      }

      setBusy(submitBtn, true);
      try {
        const note = await window.SauravNotesAPI.uploadNote({ title, subjectId, file });
        successEl.textContent = "\"" + note.title + "\" uploaded successfully.";
        successEl.hidden = false;
        form.reset();
        showToast("Note uploaded", "success");

        // If the admin is currently viewing this subject, refresh the list.
        const viewSelect = document.getElementById("viewSubject");
        if (String(viewSelect.value) === String(subjectId)) {
          loadNotesForSelectedSubject();
        }
      } catch (err) {
        console.error("[Saurav Notes] Upload failed:", err);
        errorEl.textContent = err.message || "Upload failed. Please try again.";
        errorEl.hidden = false;
      } finally {
        setBusy(submitBtn, false);
      }
    });
  }

  /* ---------- View / delete notes ---------- */
  function initViewSubjectSelector() {
    const viewSelect = document.getElementById("viewSubject");
    viewSelect.addEventListener("change", loadNotesForSelectedSubject);
  }

  function showNotesListState(state) {
    // state: "loading" | "list" | "empty" | "error"
    document.getElementById("notesListSkeleton").hidden = state !== "loading";
    document.getElementById("notesList").hidden = state !== "list";
    document.getElementById("notesListEmpty").hidden = state !== "empty";
    document.getElementById("notesListError").hidden = state !== "error";
  }

  async function loadNotesForSelectedSubject() {
    const viewSelect = document.getElementById("viewSubject");
    const subjectId = viewSelect.value;
    if (!subjectId) return;

    showNotesListState("loading");

    try {
      currentViewNotes = await window.SauravNotesAPI.getSubjectNotes(subjectId);
      renderNotesList(currentViewNotes);
    } catch (err) {
      console.error("[Saurav Notes] Failed to load notes:", err);
      showNotesListState("error");
    }
  }

  function renderNotesList(notes) {
    const list = document.getElementById("notesList");
    list.innerHTML = "";

    if (notes.length === 0) {
      showNotesListState("empty");
      return;
    }

    notes.forEach((note) => {
      const li = document.createElement("li");
      li.className = "note-row";
      li.dataset.noteId = note.id;
      li.innerHTML =
        '<span class="note-row__icon">' + pdfIconSvg() + "</span>" +
        '<div class="note-row__main">' +
          '<p class="note-row__title">' + escapeHtml(note.title) + "</p>" +
          '<p class="note-row__date">' + escapeHtml(formatDate(note.created_at)) + "</p>" +
        "</div>" +
        '<div class="note-row__actions">' +
          '<button type="button" class="btn btn--ghost note-row__open">Open</button>' +
          '<button type="button" class="btn btn--danger note-row__delete">Delete</button>' +
        "</div>";

      li.querySelector(".note-row__open").addEventListener("click", () => {
        window.SauravNotesAPI.openPDF(note.file_url);
      });

      li.querySelector(".note-row__delete").addEventListener("click", () => {
        openDeleteDialog(note);
      });

      list.appendChild(li);
    });

    showNotesListState("list");
  }

  /* ---------- Delete confirmation dialog ---------- */
  function initDeleteDialog() {
    const overlay = document.getElementById("confirmDialog");
    const cancelBtn = document.getElementById("confirmCancel");
    const deleteBtn = document.getElementById("confirmDelete");

    cancelBtn.addEventListener("click", closeDeleteDialog);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeDeleteDialog();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !overlay.hidden) closeDeleteDialog();
    });

    deleteBtn.addEventListener("click", async () => {
      if (!pendingDeleteNote) return;
      setBusy(deleteBtn, true);
      try {
        await window.SauravNotesAPI.deleteNote(pendingDeleteNote);

        // Update the UI instantly: remove the row without a full reload.
        currentViewNotes = currentViewNotes.filter((n) => n.id !== pendingDeleteNote.id);
        const row = document.querySelector('.note-row[data-note-id="' + pendingDeleteNote.id + '"]');
        if (row) row.remove();
        if (currentViewNotes.length === 0) showNotesListState("empty");

        showToast("Note deleted", "success");
        closeDeleteDialog();
      } catch (err) {
        console.error("[Saurav Notes] Delete failed:", err);
        showToast(err.message || "Couldn't delete note.", "danger");
      } finally {
        setBusy(deleteBtn, false);
      }
    });
  }

  function openDeleteDialog(note) {
    pendingDeleteNote = note;
    const overlay = document.getElementById("confirmDialog");
    const body = document.getElementById("confirmBody");
    body.textContent = 'Delete "' + note.title + '"? This removes the PDF and its record permanently.';
    overlay.hidden = false;
    document.getElementById("confirmDelete").focus();
  }

  function closeDeleteDialog() {
    pendingDeleteNote = null;
    document.getElementById("confirmDialog").hidden = true;
  }

  /* ===========================================================
     INIT
     =========================================================== */
  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initAuth();
  });
})();
