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
  let currentReport = null;
  let reportRequest = 0;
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

  const toDateInput = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const parseDateInput = (value) => {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day);
  };
  const formatDate = (date) => date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  const getReportRange = (period, dateValue) => {
    const selected = parseDateInput(dateValue);
    const start = new Date(selected);
    const endExclusive = new Date(selected);
    if (period === "week") {
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      endExclusive.setTime(start.getTime());
      endExclusive.setDate(endExclusive.getDate() + 7);
    } else if (period === "month") {
      start.setDate(1);
      endExclusive.setFullYear(start.getFullYear(), start.getMonth() + 1, 1);
    } else {
      endExclusive.setDate(endExclusive.getDate() + 1);
    }
    const end = new Date(endExclusive);
    end.setDate(end.getDate() - 1);
    return { start, end, endExclusive };
  };
  const reportRangeLabel = (period, start, end) => period === "day"
    ? formatDate(start)
    : `${formatDate(start)} - ${formatDate(end)}`;
  const formatQuantity = (quantity) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(quantity);
  const getStaffReport = (entries) => {
    const staff = new Map();
    const products = new Set();
    entries.forEach((entry) => {
      const staffKey = entry.staff_name.trim().toLocaleLowerCase();
      const productKey = entry.product.trim().toLocaleLowerCase();
      products.add(productKey);
      if (!staff.has(staffKey)) {
        staff.set(staffKey, { name: entry.staff_name.trim(), entries: 0, products: new Set(), quantities: new Map() });
      }
      const member = staff.get(staffKey);
      member.entries += 1;
      member.products.add(productKey);
      member.quantities.set(entry.unit, (member.quantities.get(entry.unit) || 0) + Number(entry.quantity));
    });
    return {
      staff: [...staff.values()].sort((a, b) => b.entries - a.entries || a.name.localeCompare(b.name)),
      productCount: products.size
    };
  };
  const formatStaffOutput = (member) => [...member.quantities.entries()]
    .sort(([unitA], [unitB]) => unitA.localeCompare(unitB))
    .map(([unit, quantity]) => `${formatQuantity(quantity)} ${unit}`)
    .join(", ");
  const getUnitComparisons = (staff) => [...new Set(staff.flatMap((member) => [...member.quantities.keys()]))]
    .sort((unitA, unitB) => unitA.localeCompare(unitB))
    .map((unit) => ({
      unit,
      members: staff.map((member) => ({
        name: member.name,
        quantity: member.quantities.get(unit) || 0
      })).sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name))
    }));

  function renderStaffComparison(staff) {
    const comparison = byId("report-comparison");
    const unitComparisons = getUnitComparisons(staff);
    comparison.innerHTML = `<h3>Staff production comparison</h3>
      <p class="comparison-note">Each chart compares the same unit; different units are not combined.</p>
      <div class="comparison-charts">${unitComparisons.map(({ unit, members }) => {
        const maximum = Math.max(...members.map((member) => member.quantity));
        return `<section class="comparison-chart" aria-label="Staff production in ${escapeHtml(unit)}">
          <h4>Production (${escapeHtml(unit)})</h4>
          ${members.map((member) => {
            const width = maximum ? (member.quantity / maximum) * 100 : 0;
            return `<div class="comparison-row">
              <span class="comparison-name">${escapeHtml(member.name)}</span>
              <span class="comparison-track"><span class="comparison-bar" style="width:${width}%"></span></span>
              <span class="comparison-value">${escapeHtml(formatQuantity(member.quantity))}</span>
            </div>`;
          }).join("")}
        </section>`;
      }).join("")}</div>`;
      comparison.classList.remove("hidden");
  }

  async function loadReport() {
    const requestId = ++reportRequest;
    const period = byId("report-period").value;
    const dateValue = byId("report-date").value;
    if (!dateValue) {
      byId("report-loading").classList.add("hidden");
      byId("report-empty").classList.add("hidden");
      byId("report-table-wrap").classList.add("hidden");
      byId("report-comparison").classList.add("hidden");
      byId("download-report").disabled = true;
      currentReport = null;
      return;
    }
    const { start, end, endExclusive } = getReportRange(period, dateValue);
    const startValue = toDateInput(start);
    const endValue = toDateInput(endExclusive);
    const loading = byId("report-loading");
    const empty = byId("report-empty");
    const rows = byId("report-rows");
    const table = byId("report-table-wrap");
    const comparison = byId("report-comparison");
    const message = byId("report-message");
    const download = byId("download-report");
    byId("report-range").textContent = reportRangeLabel(period, start, end);
    byId("report-entry-count").textContent = "0";
    byId("report-staff-count").textContent = "0";
    byId("report-product-count").textContent = "0";
    message.textContent = "";
    rows.replaceChildren();
    comparison.classList.add("hidden");
    empty.classList.add("hidden");
    table.classList.add("hidden");
    loading.classList.remove("hidden");
    download.disabled = true;
    currentReport = null;

    const entries = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await client.from("production_entries")
        .select("production_date, staff_name, product, quantity, unit")
        .gte("production_date", startValue)
        .lt("production_date", endValue)
        .order("production_date", { ascending: true })
        .order("created_at", { ascending: true })
        .range(offset, offset + 999);
      if (requestId !== reportRequest) return;
      if (error) {
        loading.classList.add("hidden");
        setMessage("report-message", explainError(error));
        return;
      }
      entries.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    loading.classList.add("hidden");
    const { staff, productCount } = getStaffReport(entries);
    byId("report-entry-count").textContent = String(entries.length);
    byId("report-staff-count").textContent = String(staff.length);
    byId("report-product-count").textContent = String(productCount);
    if (!entries.length) {
      empty.classList.remove("hidden");
      return;
    }
    currentReport = { period, start, end, entries, staff, productCount };
    download.disabled = false;
    table.classList.remove("hidden");
    renderStaffComparison(staff);
    rows.innerHTML = staff.map((member) => `<tr>
      <td>${escapeHtml(member.name)}</td>
      <td>${member.entries}</td>
      <td>${member.products.size}</td>
      <td>${escapeHtml(formatStaffOutput(member))}</td>
    </tr>`).join("");
  }

  function downloadReportPdf() {
    if (!currentReport) return;
    const JsPDF = window.jspdf?.jsPDF;
    if (!JsPDF) {
      setMessage("report-message", "The PDF tool could not be loaded. Check your connection and try again.");
      return;
    }
    const { period, start, end, entries, staff, productCount } = currentReport;
    const doc = new JsPDF({ unit: "mm", format: "a4" });
    const margin = 15;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const pdfText = (value) => String(value).replace(/[^\x20-\xFF]/g, "?");
    const range = pdfText(reportRangeLabel(period, start, end));
    const columns = { staff: margin, entries: 66, products: 88, output: 112 };

    const drawPageHeader = () => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text("Production report", margin, 19);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`${period[0].toUpperCase()}${period.slice(1)} report: ${range}`, margin, 27);
      doc.text(`${entries.length} entries  |  ${staff.length} staff  |  ${productCount} products`, margin, 34);
      doc.setFillColor(36, 92, 69);
      doc.rect(margin, 41, pageWidth - margin * 2, 9, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.text("Staff member", columns.staff + 2, 47);
      doc.text("Entries", columns.entries, 47);
      doc.text("Products", columns.products, 47);
      doc.text("Production by unit", columns.output, 47);
      doc.setTextColor(28, 41, 37);
      doc.setFont("helvetica", "normal");
      return 57;
    };

    let y = drawPageHeader();
    staff.forEach((member) => {
      const staffLines = doc.splitTextToSize(pdfText(member.name), 43);
      const outputLines = doc.splitTextToSize(pdfText(formatStaffOutput(member)), pageWidth - margin - columns.output - 2);
      const rowHeight = Math.max(staffLines.length, outputLines.length, 1) * 5 + 6;
      if (y + rowHeight > pageHeight - 15) {
        doc.addPage();
        y = drawPageHeader();
      }
      doc.setDrawColor(232, 235, 229);
      doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);
      doc.setFontSize(9);
      doc.text(staffLines, columns.staff + 2, y + 5);
      doc.text(String(member.entries), columns.entries, y + 5);
      doc.text(String(member.products.size), columns.products, y + 5);
      doc.text(outputLines, columns.output, y + 5);
      y += rowHeight;
    });
    if (period === "month") {
      const unitComparisons = getUnitComparisons(staff);
      unitComparisons.forEach(({ unit, members }) => {
        const drawChartPageHeader = (continued = false) => {
          doc.addPage();
          doc.setFont("helvetica", "bold");
          doc.setFontSize(16);
          doc.text("Monthly staff comparison", margin, 20);
          doc.setFont("helvetica", "normal");
          doc.setFontSize(10);
          doc.text(`${range} - production in ${pdfText(unit)}${continued ? " (continued)" : ""}`, margin, 28);
          doc.setFontSize(8);
          doc.setTextColor(120, 129, 123);
          doc.text("Staff", margin, 38);
          doc.text(`Quantity (${pdfText(unit)})`, 158, 38);
          doc.setTextColor(28, 41, 37);
          return 45;
        };
        const maximum = Math.max(...members.map((member) => member.quantity));
        let chartY = drawChartPageHeader();
        members.forEach((member) => {
          const nameLines = doc.splitTextToSize(pdfText(member.name), 43);
          const rowHeight = Math.max(nameLines.length * 4 + 3, 9);
          if (chartY + rowHeight > pageHeight - 15) chartY = drawChartPageHeader(true);
          doc.setFontSize(8);
          doc.text(nameLines, margin, chartY + 4);
          doc.setFillColor(36, 92, 69);
          doc.rect(64, chartY + 1, maximum ? (member.quantity / maximum) * 88 : 0, 4, "F");
          doc.text(pdfText(formatQuantity(member.quantity)), 158, chartY + 4);
          doc.setDrawColor(232, 235, 229);
          doc.line(margin, chartY + rowHeight, pageWidth - margin, chartY + rowHeight);
          chartY += rowHeight;
        });
      });
    }
    doc.setFontSize(8);
    doc.setTextColor(120, 129, 123);
    for (let page = 1; page <= doc.getNumberOfPages(); page += 1) {
      doc.setPage(page);
      doc.text(`Page ${page} of ${doc.getNumberOfPages()}`, pageWidth - margin, pageHeight - 8, { align: "right" });
    }
    const filename = `production-${period}-${toDateInput(start)}-${toDateInput(end)}.pdf`;
    doc.save(filename);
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
    await Promise.all([loadEntries(), loadReport()]);
  }

  byId("production-date").value = localDate();
  byId("filter-date").value = localDate();
  byId("report-date").value = localDate();
  byId("filter-date").addEventListener("change", loadEntries);
  byId("report-period").addEventListener("change", loadReport);
  byId("report-date").addEventListener("change", loadReport);
  byId("download-report").addEventListener("click", downloadReportPdf);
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
    await loadReport();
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
    await Promise.all([loadEntries(), loadReport()]);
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
