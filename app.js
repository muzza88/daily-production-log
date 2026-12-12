(() => {
  const config = window.PRODUCTION_LOG_CONFIG || {};
  const configured = config.supabaseUrl && config.supabaseAnonKey
    && !config.supabaseUrl.includes("YOUR_") && !config.supabaseAnonKey.includes("YOUR_");
  const byId = (id) => document.getElementById(id);
  const screens = ["setup-screen", "auth-screen", "app-screen"];
  const showScreen = (id) => screens.forEach((screen) => byId(screen).classList.toggle("hidden", screen !== id));

  if (!configured || !window.supabase) {
    showScreen("setup-screen");
    return;
  }

  const client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
  let toastTimeout;
  const localDate = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  };
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[char]));
  const showToast = (message) => {
    const toast = byId("toast");
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => toast.classList.remove("visible"), 2800);
  };
  const setMessage = (id, message, success = false) => {
    const element = byId(id);
    element.textContent = message;
    element.classList.toggle("success", success);
  };
  const explainError = (error) => {
    if (error?.code === "42P01" || error?.code === "PGRST205") return "The production_entries table is missing. Run the SQL in supabase/schema.sql in your Supabase project.";
    if (error?.code === "42501" || error?.code === "PGRST301") return "Access was denied. Check that the SQL policies in supabase/schema.sql are enabled.";
    return error?.message || "Something went wrong. Please try again.";
  };
  const setBusy = (button, busy, text) => {
    button.disabled = busy;
    button.dataset.originalText ||= button.innerHTML;
    button.innerHTML = busy ? text : button.dataset.originalText;
  };

  async function loadEntries() {
    const date = byId("filter-date").value;
    const loading = byId("records-loading");
    const empty = byId("records-empty");
    const list = byId("records-list");
    const message = byId("records-message");
    loading.classList.remove("hidden");
    empty.classList.add("hidden");
    list.replaceChildren();
    message.textContent = "";
    const { data, error } = await client.from("production_entries")
      .select("id, production_date, staff_name, product, quantity, unit, shift, notes, created_at")
      .eq("production_date", date)
      .order("created_at", { ascending: false })
      .limit(500);
    loading.classList.add("hidden");
    if (error) {
      setMessage("records-message", explainError(error));
      return;
    }
    const entries = data || [];
    byId("stat-entries").textContent = String(entries.length);
    byId("stat-products").textContent = String(new Set(entries.map((entry) => entry.product.trim().toLowerCase())).size);
    byId("stat-staff").textContent = String(new Set(entries.map((entry) => entry.staff_name.trim().toLowerCase())).size);
    if (!entries.length) {
      empty.classList.remove("hidden");
      return;
    }
    list.innerHTML = entries.map((entry) => {
      const created = new Date(entry.created_at);
      const time = Number.isNaN(created.getTime()) ? "" : created.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      return `<article class="record">
        <div class="record-main">
          <div class="record-topline"><span class="record-product">${escapeHtml(entry.product)}</span><span class="shift-pill">${escapeHtml(entry.shift)}</span></div>
          <div class="record-meta"><span>${escapeHtml(entry.staff_name)}</span>${time ? `<span>${escapeHtml(time)}</span>` : ""}</div>
          ${entry.notes ? `<p class="record-notes">${escapeHtml(entry.notes)}</p>` : ""}
        </div>
        <div><div class="record-quantity">${escapeHtml(entry.quantity)} ${escapeHtml(entry.unit)}</div><button class="delete-button" type="button" data-delete="${escapeHtml(entry.id)}" aria-label="Delete ${escapeHtml(entry.product)} entry">Delete</button></div>
      </article>`;
    }).join("");
  }

  async function updateSession(session) {
    if (!session) {
      byId("account").classList.add("hidden");
      showScreen("auth-screen");
      return;
    }
    byId("account-email").textContent = session.user.email || "Team member";
    byId("account").classList.remove("hidden");
    showScreen("app-screen");
    await loadEntries();
  }

  byId("production-date").value = localDate();
  byId("filter-date").value = localDate();
  byId("filter-date").addEventListener("change", loadEntries);
  byId("sign-in-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("auth-message", "");
    const button = byId("sign-in");
    setBusy(button, true, "Signing in…");
    const { error } = await client.auth.signInWithPassword({
      email: byId("email").value.trim(),
      password: byId("password").value
    });
    setBusy(button, false);
    if (error) setMessage("auth-message", error.message);
  });
  byId("sign-out").addEventListener("click", async () => {
    const { error } = await client.auth.signOut();
    if (error) showToast(explainError(error));
  });
  byId("entry-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("entry-message", "");
    const quantity = Number(byId("quantity").value);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setMessage("entry-message", "Enter a quantity greater than zero.");
      return;
    }
    const button = byId("save-entry");
    setBusy(button, true, "Saving…");
    const { error } = await client.from("production_entries").insert({
      production_date: byId("production-date").value,
      staff_name: byId("staff-name").value.trim(),
      product: byId("product").value.trim(),
      quantity,
      unit: byId("unit").value,
      shift: byId("shift").value,
      notes: byId("notes").value.trim() || null
    });
    setBusy(button, false);
    if (error) {
      setMessage("entry-message", explainError(error));
      return;
    }
    const savedDate = byId("production-date").value;
    byId("entry-form").reset();
    byId("production-date").value = savedDate;
    byId("unit").value = "units";
    byId("shift").value = "Day";
    showToast("Production entry saved.");
    if (savedDate === byId("filter-date").value) await loadEntries();
  });
  byId("records-list").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-delete]");
    if (!button) return;
    if (!window.confirm("Delete this production entry? This cannot be undone.")) return;
    button.disabled = true;
    const { error } = await client.from("production_entries").delete().eq("id", button.dataset.delete);
    if (error) {
      button.disabled = false;
      setMessage("records-message", explainError(error));
      return;
    }
    showToast("Entry deleted.");
    await loadEntries();
  });

  client.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => updateSession(session), 0);
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      showScreen("auth-screen");
      setMessage("auth-message", explainError(error));
      return;
    }
    updateSession(data.session);
  });
})();
