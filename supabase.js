/* ===========================================================
   SAURAV NOTES — js/supabase.js
   -----------------------------------------------------------
   Talks to Supabase directly over its REST/Storage/Auth HTTP
   APIs using fetch(). No SDK script tag required, so this file
   can be dropped in without touching files that were already
   generated (index.html etc.).

   Exposes: window.SauravNotesAPI = {
     getSubjects, getSubjectNotes, adminLogin, logout,
     uploadNote, deleteNote, openPDF, getCurrentUser
   }
   =========================================================== */

(function () {
  "use strict";

  const SUPABASE_URL = "https://oksoyvtbpftcwhmrizpx.supabase.co";
  const SUPABASE_KEY = "sb_publishable_yjCTP-PX097DHF_vsPBDQQ_AZ-RpWrb";
  const BUCKET = "notes";
  const SESSION_KEY = "sn-auth-session";

  const REST_URL = SUPABASE_URL + "/rest/v1";
  const AUTH_URL = SUPABASE_URL + "/auth/v1";
  const STORAGE_URL = SUPABASE_URL + "/storage/v1";

  /* ---------------------------------------------------------
     SESSION HELPERS
     Admin session (access_token / refresh_token / user) is
     persisted in localStorage so a logged-in admin stays
     logged in across page reloads.
     --------------------------------------------------------- */
  function saveSession(session) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  function readSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_e) {
      return null;
    }
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  /** True if the stored access token exists and has not expired. */
  function hasValidSession() {
    const session = readSession();
    if (!session || !session.access_token || !session.expires_at) return false;
    return Date.now() / 1000 < session.expires_at;
  }

  /**
   * Builds the headers Supabase expects.
   * `authed` = true uses the admin's access token (needed for
   * writes that must satisfy Row Level Security); otherwise the
   * public key is used (fine for public reads).
   */
  function buildHeaders(authed, extra) {
    const session = readSession();
    const token = authed && session && session.access_token ? session.access_token : SUPABASE_KEY;
    const headers = Object.assign(
      {
        apikey: SUPABASE_KEY,
        Authorization: "Bearer " + token
      },
      extra || {}
    );
    return headers;
  }

  /** Throws a readable Error if a fetch response was not OK. */
  async function assertOk(response, fallbackMessage) {
    if (response.ok) return;
    let detail = fallbackMessage;
    try {
      const body = await response.json();
      detail = body.message || body.error_description || body.error || fallbackMessage;
    } catch (_e) {
      /* response had no JSON body — keep fallbackMessage */
    }
    throw new Error(detail);
  }

  /* ===========================================================
     PUBLIC READS
     =========================================================== */

  /** Returns all rows from the `subjects` table: [{ id, name }]. */
  async function getSubjects() {
    const res = await fetch(REST_URL + "/subjects?select=id,name&order=id.asc", {
      headers: buildHeaders(false)
    });
    await assertOk(res, "Could not load subjects.");
    return res.json();
  }

  /**
   * Returns all notes for a given subject, newest first:
   * [{ id, title, subject_id, file_url, created_at }]
   */
  async function getSubjectNotes(subjectId) {
    const url =
      REST_URL +
      "/notes?subject_id=eq." +
      encodeURIComponent(subjectId) +
      "&select=id,title,subject_id,file_url,created_at&order=created_at.desc";
    const res = await fetch(url, { headers: buildHeaders(false) });
    await assertOk(res, "Could not load notes for this subject.");
    return res.json();
  }

  /** Opens a note's PDF in a new tab. */
  function openPDF(fileUrl) {
    if (!fileUrl) return;
    window.open(fileUrl, "_blank", "noopener");
  }

  /* ===========================================================
     ADMIN AUTH
     =========================================================== */

  /** Logs the admin in with email + password via Supabase Auth. */
  async function adminLogin(email, password) {
    try {
      const res = await fetch(AUTH_URL + "/token?grant_type=password", {
        method: "POST",
        headers: buildHeaders(false, { "Content-Type": "application/json" }),
        body: JSON.stringify({ email, password })
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        return { user: null, error: body.error_description || body.msg || "Invalid email or password." };
      }

      const data = await res.json();
      const expiresAt = Math.floor(Date.now() / 1000) + (data.expires_in || 3600);

      saveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: expiresAt,
        user: data.user
      });

      return { user: data.user, error: null };
    } catch (err) {
      return { user: null, error: err.message || "Network error. Please try again." };
    }
  }

  /** Logs the admin out and clears the local session. */
  async function logout() {
    const session = readSession();
    if (session && session.access_token) {
      try {
        await fetch(AUTH_URL + "/logout", {
          method: "POST",
          headers: buildHeaders(true)
        });
      } catch (_e) {
        /* best-effort: clear local session regardless of network result */
      }
    }
    clearSession();
  }

  /** Returns the currently logged-in admin user, or null. */
  function getCurrentUser() {
    if (!hasValidSession()) return null;
    const session = readSession();
    return session ? session.user : null;
  }

  /* ===========================================================
     ADMIN WRITES — upload / delete notes
     =========================================================== */

  /** Sanitizes a filename so it is safe to use in a storage path. */
  function sanitizeFilename(name) {
    return name.replace(/[^a-zA-Z0-9.\-_]/g, "-");
  }

  /**
   * Uploads a PDF to Storage, then inserts its metadata row.
   * @param {{ title: string, subjectId: string|number, file: File }} params
   * @returns {Promise<object>} the newly created note row
   */
  async function uploadNote({ title, subjectId, file }) {
    if (!getCurrentUser()) throw new Error("You must be logged in as admin to upload notes.");
    if (!title || !subjectId || !file) throw new Error("Title, subject and PDF file are all required.");
    if (file.type !== "application/pdf") throw new Error("Only PDF files can be uploaded.");

    const path = subjectId + "/" + Date.now() + "-" + sanitizeFilename(file.name);

    // 1) Upload the binary file to the Storage bucket.
    const uploadRes = await fetch(
      STORAGE_URL + "/object/" + BUCKET + "/" + path,
      {
        method: "POST",
        headers: buildHeaders(true, {
          "Content-Type": file.type || "application/pdf",
          "x-upsert": "false"
        }),
        body: file
      }
    );
    await assertOk(uploadRes, "Failed to upload PDF file.");

    // 2) Build the public URL for the uploaded file.
    const fileUrl = STORAGE_URL + "/object/public/" + BUCKET + "/" + path;

    // 3) Insert the note's metadata into the `notes` table.
    const insertRes = await fetch(REST_URL + "/notes", {
      method: "POST",
      headers: buildHeaders(true, {
        "Content-Type": "application/json",
        Prefer: "return=representation"
      }),
      body: JSON.stringify({
        title,
        subject_id: subjectId,
        file_url: fileUrl
      })
    });
    await assertOk(insertRes, "PDF uploaded, but saving its details failed.");

    const rows = await insertRes.json();
    return Array.isArray(rows) ? rows[0] : rows;
  }

  /**
   * Deletes a note: removes its file from Storage, then its DB row.
   * @param {{ id: string|number, file_url: string }} note
   */
  async function deleteNote(note) {
    if (!getCurrentUser()) throw new Error("You must be logged in as admin to delete notes.");
    if (!note || !note.id) throw new Error("Missing note to delete.");

    // 1) Derive the storage path from the public file URL and remove it.
    const marker = "/object/public/" + BUCKET + "/";
    const idx = (note.file_url || "").indexOf(marker);
    if (idx !== -1) {
      const path = note.file_url.slice(idx + marker.length);
      const delFileRes = await fetch(STORAGE_URL + "/object/" + BUCKET + "/" + path, {
        method: "DELETE",
        headers: buildHeaders(true)
      });
      // Don't hard-fail the whole operation if the file was already gone.
      if (!delFileRes.ok && delFileRes.status !== 404) {
        await assertOk(delFileRes, "Failed to delete the PDF file from storage.");
      }
    }

    // 2) Delete the database row.
    const delRowRes = await fetch(REST_URL + "/notes?id=eq." + encodeURIComponent(note.id), {
      method: "DELETE",
      headers: buildHeaders(true)
    });
    await assertOk(delRowRes, "Failed to delete the note record.");

    return true;
  }

  /* ===========================================================
     EXPORT
     =========================================================== */
  window.SauravNotesAPI = {
    getSubjects,
    getSubjectNotes,
    adminLogin,
    logout,
    uploadNote,
    deleteNote,
    openPDF,
    getCurrentUser
  };
})();
