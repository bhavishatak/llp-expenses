/* LLP Expense Tracker — phone/web app on Supabase.
   Data: Supabase table "expenses"; bill files: private storage bucket "proofs". */
"use strict";

const CATEGORIES = [
  "Office Rent", "Salaries & Wages", "Professional Fees", "Travel",
  "Food & Meals", "Office Supplies", "Electricity & Utilities",
  "Internet & Phone", "Software & Subscriptions", "Bank Charges",
  "Repairs & Maintenance", "Marketing & Advertising", "Government Fees & Taxes",
  "Equipment / Assets", "Miscellaneous",
];
const PAYMENT_MODES = ["Bank Transfer", "UPI", "Cash", "Card", "Cheque", "Other"];
const BUCKET = "proofs";
const ALLOWED_EXT = ["pdf", "png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "doc", "docx", "xls", "xlsx"];
const MAX_UPLOAD = 25 * 1024 * 1024;
const TEXT_FIELDS = ["spent_on", "vendor", "category", "payment_mode", "paid_by", "invoice_no", "notes"];

const $ = (sel) => document.querySelector(sel);
let sb = null;          // Supabase client
let me = null;          // logged-in user
let rows = [];          // expenses shown in the list
let editing = null;     // expense being edited

// ------------------------------------------------------------------ helpers
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function inr(v) {
  const n = Number(v || 0);
  const neg = n < 0;
  let [whole, frac] = Math.abs(n).toFixed(2).split(".");
  if (whole.length > 3) {
    const head = whole.slice(0, -3), tail = whole.slice(-3);
    whole = head.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + tail;
  }
  return (neg ? "-₹" : "₹") + whole + "." + frac;
}
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fyOf = (iso) => { const [y, m] = iso.split("-").map(Number); return m >= 4 ? y : y - 1; };
const fyLabel = (y) => `FY ${y}-${String(y + 1).slice(-2)}`;
const ddmmyyyy = (iso) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
function periodRange(kind, year) {
  if (kind === "calendar") return [`${year}-01-01`, `${year}-12-31`, `Calendar Year ${year}`];
  return [`${year}-04-01`, `${year + 1}-03-31`, fyLabel(year)];
}
const displayName = (u) => (u && (u.user_metadata?.display_name || u.email)) || "";

function flash(msg, kind = "ok") {
  const box = $("#flash");
  box.innerHTML = `<div class="flash ${kind}">${esc(msg)}</div>`;
  window.scrollTo({ top: 0, behavior: "smooth" });
  clearTimeout(flash.t);
  if (kind === "ok") flash.t = setTimeout(() => (box.innerHTML = ""), 6000);
}
async function busy(text, fn) {
  $("#busy-text").textContent = text;
  $("#busy").hidden = false;
  try { return await fn(); }
  catch (e) { console.error(e); flash(friendly(e), "error"); }
  finally { $("#busy").hidden = true; }
}
function friendly(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e);
  if (/Invalid login credentials/i.test(m)) return "Wrong email or password.";
  if (/already registered|already been registered/i.test(m)) return "An account with this email already exists. Try logging in.";
  if (/Email not confirmed/i.test(m)) return "This email isn't confirmed yet. In Supabase, turn off \"Confirm email\" (see setup guide), or click the link in the email.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Can't reach the server. Check your internet connection and try again.";
  if (/JWT|session/i.test(m)) return "Your login expired. Please log in again.";
  return m;
}
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// ------------------------------------------------------------------ views
const VIEWS = ["config", "welcome", "login", "register", "main"];
function show(view) {
  VIEWS.forEach((v) => ($(`#v-${v}`).hidden = v !== view));
  const hdr = $("#hdr");
  if (view === "main" && me) {
    hdr.innerHTML = `👤 ${esc(displayName(me))} · <button class="linkbtn" id="btn-logout" type="button">Log out</button>`;
    $("#btn-logout").onclick = logout;
  } else {
    hdr.textContent = "🔒 Private to your LLP";
  }
}
function route() {
  if (!sb) return show("config");
  if (me) return show("main");
  const h = location.hash.replace("#", "");
  show(h === "login" || h === "register" ? h : "welcome");
}

// ------------------------------------------------------------------ setup
function getConfig() {
  const c = window.LLP_CONFIG || {};
  const url = (c.supabaseUrl || localStorage.getItem("llp_url") || "").trim().replace(/\/+$/, "");
  const key = (c.supabaseKey || localStorage.getItem("llp_key") || "").trim();
  return url && key ? { url, key } : null;
}

async function start() {
  fillSelects();
  const cfg = getConfig();
  if (!cfg) return route();
  sb = window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  me = data.session?.user || null;
  sb.auth.onAuthStateChange((_evt, session) => {
    const was = me;
    me = session?.user || null;
    if (!!was !== !!me) { route(); if (me) loadMain(); }
  });
  route();
  if (me) loadMain();
}

function fillSelects() {
  $("#sel-category").innerHTML = `<option value="">— choose —</option>` + CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("");
  $("#sel-payment").innerHTML = `<option value="">— choose —</option>` + PAYMENT_MODES.map((c) => `<option>${esc(c)}</option>`).join("");
  const cur = fyOf(todayISO());
  const years = [];
  for (let y = cur + 1; y >= cur - 6; y--) years.push(y);
  $("#sel-fy").innerHTML = years.map((y) => `<option value="${y}" ${y === cur ? "selected" : ""}>${fyLabel(y)}</option>`).join("");
  $("#sel-year").innerHTML = years.map((y) => `<option value="${y}" ${y === cur ? "selected" : ""}>${y} (${fyLabel(y)})</option>`).join("");
}

// ------------------------------------------------------------------ auth
$("#f-config").onsubmit = (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  localStorage.setItem("llp_url", f.get("url").trim());
  localStorage.setItem("llp_key", f.get("key").trim());
  location.hash = "";
  start();
};

$("#f-login").onsubmit = (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  busy("Logging in…", async () => {
    const { error } = await sb.auth.signInWithPassword({ email: f.get("email").trim(), password: f.get("password") });
    if (error) throw error;
    e.target.reset();
    location.hash = "";
  });
};

$("#f-register").onsubmit = (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (f.get("password") !== f.get("password2")) return flash("The two passwords don't match.", "error");
  busy("Creating your account…", async () => {
    const { data, error } = await sb.auth.signUp({
      email: f.get("email").trim(),
      password: f.get("password"),
      options: { data: { display_name: f.get("name").trim() } },
    });
    if (error) throw error;
    e.target.reset();
    location.hash = "";
    if (!data.session) {
      // Supabase's "Confirm email" setting is on
      location.hash = "login";
      flash("Account created. Check your email for a confirmation link, then log in.", "ok");
    } else {
      flash("Your account is ready. Welcome!", "ok");
    }
  });
};

async function logout() {
  await sb.auth.signOut();
  me = null;
  rows = [];
  location.hash = "";
  route();
  flash("You have been logged out.", "ok");
}

window.addEventListener("hashchange", () => { if (!me) route(); });
$("#home-link").onclick = (e) => { e.preventDefault(); location.hash = ""; route(); };

// ------------------------------------------------------------------ data
async function fetchRange(from, to) {
  // Supabase returns at most 1000 rows per call, so page through.
  const out = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await sb.from("expenses").select("*")
      .gte("expense_date", from).lte("expense_date", to)
      .order("expense_date", { ascending: true }).order("id", { ascending: true })
      .range(start, start + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

async function loadMain() {
  resetForm();
  await busy("Loading…", loadList);
}

let loadSeq = 0;
async function loadList() {
  const seq = ++loadSeq; // ignore answers from older, slower loads
  const fy = Number($("#sel-fy").value);
  const q = ($("#f-filter").q.value || "").trim().toLowerCase();
  const [from, to, label] = periodRange("fy", fy);
  let data = await fetchRange(from, to);
  if (seq !== loadSeq) return;
  data.reverse(); // newest first on screen
  if (q) data = data.filter((e) => TEXT_FIELDS.some((k) => String(e[k] || "").toLowerCase().includes(q)));
  rows = data;
  $("#list-label").textContent = label;
  const total = rows.reduce((s, e) => s + Number(e.amount), 0);
  const missing = rows.filter((e) => !e.proof_path).length;
  $("#st-total").textContent = inr(total);
  $("#st-count").textContent = rows.length;
  $("#st-missing").textContent = missing;
  $("#st-missing").style.color = missing ? "#c00000" : "#137333";
  renderList(label);
  refreshPartners();
}

function renderList(label) {
  if (!rows.length) {
    $("#list").innerHTML = `<p class="muted">No expenses yet for ${esc(label)}. Add one above.</p>`;
    return;
  }
  $("#list").innerHTML = `<table class="stack">
    <tr><th>Date</th><th>Spent on</th><th>Vendor</th><th>Category</th><th>Paid by</th><th class="amt">Amount</th><th>Proof</th><th></th></tr>
    ${rows.map((e) => `<tr>
      <td data-l="Date" style="white-space:nowrap">${ddmmyyyy(e.expense_date)}</td>
      <td>${esc(e.spent_on)}${e.notes ? `<div class="muted">${esc(e.notes)}</div>` : ""}</td>
      <td data-l="Vendor">${esc(e.vendor)}</td>
      <td data-l="Category">${esc(e.category)}</td>
      <td data-l="Paid by">${esc(e.paid_by)}</td>
      <td class="amt">${inr(e.amount)}</td>
      <td data-l="Proof">${e.proof_path ? `<a href="#" data-view="${e.id}">View</a>` : `<span class="missing">Missing</span>`}</td>
      <td style="white-space:nowrap">
        <button class="btn light small" data-edit="${e.id}" type="button">Edit</button>
        <button class="danger" data-del="${e.id}" type="button">Delete</button>
      </td></tr>`).join("")}
  </table>`;
}

$("#list").onclick = (ev) => {
  const t = ev.target.closest("[data-view],[data-edit],[data-del]");
  if (!t) return;
  ev.preventDefault();
  const id = Number(t.dataset.view || t.dataset.edit || t.dataset.del);
  const e = rows.find((r) => r.id === id);
  if (!e) return;
  if (t.dataset.view) viewProof(e);
  else if (t.dataset.edit) startEdit(e);
  else deleteExpense(e);
};

async function viewProof(e) {
  // open the tab first (phones block pop-ups opened after a wait)
  const win = window.open("", "_blank");
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(e.proof_path, 600);
  if (error) { if (win) win.close(); return flash(friendly(error), "error"); }
  if (win) win.location = data.signedUrl; else location.href = data.signedUrl;
}

function refreshPartners() {
  const names = new Set(rows.map((e) => e.paid_by).filter(Boolean));
  const mine = displayName(me);
  if (mine) names.add(mine);
  names.add("LLP account");
  $("#partners").innerHTML = [...names].sort().map((n) => `<option value="${esc(n)}">`).join("");
}

$("#f-filter").onsubmit = (e) => { e.preventDefault(); busy("Loading…", loadList); };
$("#sel-fy").onchange = () => busy("Loading…", loadList);

// ------------------------------------------------------------------ add / edit / delete
function resetForm() {
  editing = null;
  const f = $("#f-expense");
  f.reset();
  f.expense_date.value = todayISO();
  f.paid_by.value = displayName(me);
  $("#form-title").textContent = "➕ Add an expense";
  $("#btn-save").textContent = "Save expense";
  $("#btn-cancel").hidden = true;
  $("#current-proof").innerHTML = "";
  f.closest(".card").classList.remove("editing");
}

function startEdit(e) {
  editing = e;
  const f = $("#f-expense");
  f.reset();
  ["expense_date", "amount", ...TEXT_FIELDS].forEach((k) => (f[k].value = e[k] ?? ""));
  f.gst_amount.value = Number(e.gst_amount) ? e.gst_amount : "";
  $("#form-title").textContent = "✏️ Edit expense";
  $("#btn-save").textContent = "Save changes";
  $("#btn-cancel").hidden = false;
  $("#current-proof").innerHTML = e.proof_path
    ? `Current proof: ${esc(e.proof_name || "file")} — choose a new file above to replace it, or
       <label style="display:inline; font-weight:normal"><input type="checkbox" name="remove_proof" style="width:auto"> remove it</label>`
    : "No proof attached yet.";
  f.closest(".card").classList.add("editing");
  f.scrollIntoView({ behavior: "smooth" });
}
$("#btn-cancel").onclick = resetForm;

async function shrinkImage(file) {
  // Phone photos are often 4–8 MB; shrink to max 1800px JPEG to save storage. Falls back to the original.
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch { return file; }
}

async function uploadProof(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) throw new Error(`File type .${ext} is not allowed. Use PDF or an image.`);
  const f = await shrinkImage(file);
  if (f.size > MAX_UPLOAD) throw new Error("That file is too big (max 25 MB).");
  const safe = f.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || `proof.${ext}`;
  const path = `${new Date().getFullYear()}/${crypto.randomUUID().slice(0, 8)}_${safe}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined, upsert: false });
  if (error) throw error;
  return { proof_path: path, proof_name: file.name };
}
const removeFile = (path) => path && sb.storage.from(BUCKET).remove([path]).catch(() => {});

$("#f-expense").onsubmit = (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const rec = {
    expense_date: f.expense_date.value,
    amount: Number(f.amount.value),
    gst_amount: f.gst_amount.value ? Number(f.gst_amount.value) : 0,
  };
  TEXT_FIELDS.forEach((k) => (rec[k] = f[k].value.trim() || null));
  if (!rec.expense_date || !(rec.amount > 0) || !rec.spent_on) return flash("Please fill in the date, amount and what it was spent on.", "error");
  if (rec.gst_amount < 0 || rec.gst_amount > rec.amount) return flash("GST can't be more than the total amount.", "error");
  const file = f.proof.files[0];
  const removeOld = f.remove_proof && f.remove_proof.checked;

  busy(file ? "Uploading the bill…" : "Saving…", async () => {
    let uploaded = null;
    if (file) Object.assign(rec, (uploaded = await uploadProof(file)));
    if (editing) {
      if (!file && removeOld) Object.assign(rec, { proof_path: null, proof_name: null });
      const { error } = await sb.from("expenses").update(rec).eq("id", editing.id);
      if (error) { if (uploaded) removeFile(uploaded.proof_path); throw error; }
      if ((file || removeOld) && editing.proof_path) removeFile(editing.proof_path);
      var done = "Expense updated.";
    } else {
      const { error } = await sb.from("expenses").insert(rec);
      if (error) { if (uploaded) removeFile(uploaded.proof_path); throw error; }
      var done = file ? "Expense saved with proof." : "Expense saved. Remember to attach the bill later (Edit).";
    }
    const keepPaidBy = f.paid_by.value;
    resetForm();
    if (keepPaidBy) f.paid_by.value = keepPaidBy;
    // jump the list to the year of this expense
    const fy = fyOf(rec.expense_date);
    if ([...$("#sel-fy").options].some((o) => Number(o.value) === fy)) $("#sel-fy").value = fy;
    await loadList();
    flash(done, "ok");
  });
};

function deleteExpense(e) {
  if (!confirm(`Delete "${e.spent_on}" (${inr(e.amount)}) and its proof file?`)) return;
  busy("Deleting…", async () => {
    const { error } = await sb.from("expenses").delete().eq("id", e.id);
    if (error) throw error;
    await removeFile(e.proof_path);
    if (editing && editing.id === e.id) resetForm();
    await loadList();
    flash("Expense deleted.", "ok");
  });
}

// ------------------------------------------------------------------ Excel
const MONEY = '[$₹-4009] #,##,##0.00';
const HEAD = { fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E78" } }, font: { bold: true, color: { argb: "FFFFFFFF" } } };
const TOTAL_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDDEBF7" } };
const THIN = { style: "thin", color: { argb: "FFBFBFBF" } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };

function styleHeader(ws, rowNo, n) {
  const r = ws.getRow(rowNo);
  for (let c = 1; c <= n; c++) {
    const cell = r.getCell(c);
    cell.fill = HEAD.fill; cell.font = HEAD.font; cell.border = BORDER;
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  }
}
const colL = (n) => String.fromCharCode(64 + n);
const isoToDate = (iso) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));

/** proofLink(e) returns the hyperlink for a row's proof, or null */
function buildWorkbook(list, title, proofLink) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "LLP Expense Tracker";
  const ws = wb.addWorksheet("Expenses", {
    views: [{ state: "frozen", ySplit: 4 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.getCell("A1").value = `Expense Register — ${title}`;
  ws.getCell("A1").font = { bold: true, size: 14 };
  const now = new Date();
  ws.getCell("A2").value = `Generated on ${ddmmyyyy(todayISO())} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}  •  ${list.length} entries`;
  ws.getCell("A2").font = { italic: true, color: { argb: "FF666666" } };

  const headers = ["S.No", "Date", "Spent On / Description", "Vendor / Paid To", "Category", "Payment Mode",
    "Paid By", "Invoice / Bill No", "Amount (₹)", "GST Included (₹)", "Notes", "Proof File"];
  const widths = [6, 12, 36, 24, 22, 14, 16, 16, 15, 15, 30, 36];
  const hr = 4;
  headers.forEach((h, i) => { ws.getRow(hr).getCell(i + 1).value = h; ws.getColumn(i + 1).width = widths[i]; });
  styleHeader(ws, hr, headers.length);
  ws.getRow(hr).height = 30;

  let r = hr;
  list.forEach((e, n) => {
    r++;
    const row = ws.getRow(r);
    const vals = [n + 1, isoToDate(e.expense_date), e.spent_on, e.vendor, e.category, e.payment_mode, e.paid_by,
      e.invoice_no, Number(e.amount), Number(e.gst_amount || 0), e.notes];
    vals.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v ?? null;
      cell.border = BORDER;
      cell.alignment = { vertical: "top", wrapText: i === 2 || i === 10 };
    });
    row.getCell(2).numFmt = "DD-MM-YYYY";
    row.getCell(9).numFmt = MONEY;
    row.getCell(10).numFmt = MONEY;
    const pc = row.getCell(12);
    pc.border = BORDER;
    const link = e.proof_path ? proofLink(e) : null;
    if (e.proof_path && link) {
      pc.value = { text: e.proof_name || e.proof_path.split("/").pop(), hyperlink: link };
      pc.font = { color: { argb: "FF0563C1" }, underline: true };
    } else if (e.proof_path) {
      pc.value = e.proof_name || e.proof_path.split("/").pop();
    } else {
      pc.value = "MISSING";
      pc.font = { color: { argb: "FFC00000" }, bold: true };
    }
  });
  const first = hr + 1, last = Math.max(r, hr + 1);
  r++;
  const tr = ws.getRow(r);
  tr.getCell(8).value = "TOTAL";
  tr.getCell(8).font = { bold: true };
  [9, 10].forEach((c) => {
    const L = colL(c);
    tr.getCell(c).value = { formula: `SUM(${L}${first}:${L}${last})` };
    tr.getCell(c).numFmt = MONEY;
    tr.getCell(c).font = { bold: true };
  });
  for (let c = 1; c <= headers.length; c++) { tr.getCell(c).fill = TOTAL_FILL; tr.getCell(c).border = BORDER; }
  ws.autoFilter = `A${hr}:${colL(headers.length)}${Math.max(r - 1, hr)}`;

  const rng = (col) => `Expenses!$${col}$${first}:$${col}$${last}`;
  const q = (s) => String(s).replace(/"/g, '""');
  const totalsRow = (sheet, rowNo, cols, moneyFrom) => {
    const row = sheet.getRow(rowNo);
    row.getCell(1).value = "TOTAL";
    cols.forEach((c) => {
      const L = colL(c);
      row.getCell(c).value = { formula: `SUM(${L}2:${L}${rowNo - 1})` };
      if (c >= moneyFrom) row.getCell(c).numFmt = MONEY;
    });
    for (let c = 1; c <= cols[cols.length - 1]; c++) { row.getCell(c).font = { bold: true }; row.getCell(c).fill = TOTAL_FILL; }
  };

  // By Category
  const cs = wb.addWorksheet("By Category");
  cs.addRow(["Category", "No. of Entries", "Total Amount (₹)", "GST Included (₹)"]);
  styleHeader(cs, 1, 4);
  const cats = [...new Set(list.map((e) => e.category || "Uncategorised"))].sort();
  cats.forEach((cat, i) => {
    const crit = cat === "Uncategorised" ? "" : q(cat);
    const row = cs.getRow(i + 2);
    row.getCell(1).value = cat;
    row.getCell(2).value = { formula: `COUNTIF(${rng("E")},"${crit}")` };
    row.getCell(3).value = { formula: `SUMIF(${rng("E")},"${crit}",${rng("I")})` };
    row.getCell(4).value = { formula: `SUMIF(${rng("E")},"${crit}",${rng("J")})` };
    row.getCell(3).numFmt = MONEY; row.getCell(4).numFmt = MONEY;
  });
  totalsRow(cs, cats.length + 2, [2, 3, 4], 3);
  [30, 15, 20, 18].forEach((w, i) => (cs.getColumn(i + 1).width = w));

  // By Month
  const ms = wb.addWorksheet("By Month");
  ms.addRow(["Month", "No. of Entries", "Total Amount (₹)", "GST Included (₹)"]);
  styleHeader(ms, 1, 4);
  const months = new Map();
  list.forEach((e) => {
    const k = e.expense_date.slice(0, 7);
    const m = months.get(k) || [0, 0, 0];
    months.set(k, [m[0] + 1, m[1] + Number(e.amount), m[2] + Number(e.gst_amount || 0)]);
  });
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let i = 1;
  [...months.keys()].sort().forEach((k) => {
    i++;
    const [cnt, amt, gst] = months.get(k);
    const row = ms.getRow(i);
    row.getCell(1).value = `${MON[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
    row.getCell(2).value = cnt;
    row.getCell(3).value = Math.round(amt * 100) / 100;
    row.getCell(4).value = Math.round(gst * 100) / 100;
    row.getCell(3).numFmt = MONEY; row.getCell(4).numFmt = MONEY;
  });
  totalsRow(ms, i + 1, [2, 3, 4], 3);
  [16, 15, 20, 18].forEach((w, j) => (ms.getColumn(j + 1).width = w));

  // By Partner
  const payers = [...new Set(list.map((e) => e.paid_by).filter(Boolean))].sort();
  if (payers.length) {
    const ps = wb.addWorksheet("By Partner");
    ps.addRow(["Paid By", "No. of Entries", "Total Amount (₹)"]);
    styleHeader(ps, 1, 3);
    payers.forEach((p, j) => {
      const row = ps.getRow(j + 2);
      row.getCell(1).value = p;
      row.getCell(2).value = { formula: `COUNTIF(${rng("G")},"${q(p)}")` };
      row.getCell(3).value = { formula: `SUMIF(${rng("G")},"${q(p)}",${rng("I")})` };
      row.getCell(3).numFmt = MONEY;
    });
    [24, 15, 20].forEach((w, j) => (ps.getColumn(j + 1).width = w));
  }
  return wb;
}

async function downloadProofsInto(zip, folder, list, onProgress) {
  const failed = [];
  let done = 0;
  for (const e of list) {
    if (!e.proof_path) continue;
    const { data, error } = await sb.storage.from(BUCKET).download(e.proof_path);
    if (error) failed.push(e.proof_name || e.proof_path);
    else zip.file(`${folder}${e.proof_path.split("/").pop()}`, data);
    onProgress && onProgress(++done);
  }
  return failed;
}

$("#f-export").onsubmit = (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const kind = f.kind.value, year = Number(f.year.value), fmt = f.format.value;
  busy("Preparing your download…", async () => {
    const [from, to, label] = periodRange(kind, year);
    const list = await fetchRange(from, to);
    const fname = `LLP_Expenses_${label.replace(/ /g, "_")}`;
    if (fmt === "xlsx") {
      // Links in a lone Excel file are temporary (30 days) because the bills are private.
      const paths = list.filter((e) => e.proof_path).map((e) => e.proof_path);
      const links = {};
      for (let i = 0; i < paths.length; i += 100) {
        const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths.slice(i, i + 100), 30 * 24 * 3600);
        if (error) throw error;
        data.forEach((d) => d.signedUrl && (links[d.path] = d.signedUrl));
      }
      const wb = buildWorkbook(list, label, (e) => links[e.proof_path] || null);
      const buf = await wb.xlsx.writeBuffer();
      download(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${fname}.xlsx`);
      return;
    }
    const zip = new JSZip();
    const wb = buildWorkbook(list, label, (e) => `proofs/${e.proof_path.split("/").pop()}`);
    zip.file(`${fname}/${fname}.xlsx`, await wb.xlsx.writeBuffer());
    const total = list.filter((e) => e.proof_path).length;
    const failed = await downloadProofsInto(zip, `${fname}/proofs/`, list,
      (n) => ($("#busy-text").textContent = `Collecting bills… ${n} of ${total}`));
    $("#busy-text").textContent = "Making the ZIP…";
    download(await zip.generateAsync({ type: "blob" }), `${fname}.zip`);
    if (failed.length) flash(`Downloaded, but ${failed.length} proof file(s) couldn't be fetched: ${failed.join(", ")}`, "error");
  });
};

// ------------------------------------------------------------------ full backup
$("#btn-backup").onclick = (ev) => {
  ev.preventDefault();
  busy("Preparing the backup…", async () => {
    const list = await fetchRange("1900-01-01", "2999-12-31");
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const base = `LLP_Expenses_backup_${stamp}/`;
    const zip = new JSZip();
    zip.file(`${base}expenses.json`, JSON.stringify(list, null, 2));
    const cols = ["id", "expense_date", "amount", "gst_amount", ...TEXT_FIELDS, "proof_name", "proof_path", "created_at"];
    const csv = [cols.join(",")].concat(list.map((e) => cols.map((c) => `"${String(e[c] ?? "").replace(/"/g, '""')}"`).join(","))).join("\r\n");
    zip.file(`${base}expenses.csv`, "﻿" + csv);
    const wb = buildWorkbook(list, "All years", (e) => `proofs/${e.proof_path.split("/").pop()}`);
    zip.file(`${base}All_expenses.xlsx`, await wb.xlsx.writeBuffer());
    const total = list.filter((e) => e.proof_path).length;
    const failed = await downloadProofsInto(zip, `${base}proofs/`, list,
      (n) => ($("#busy-text").textContent = `Collecting bills… ${n} of ${total}`));
    $("#busy-text").textContent = "Making the ZIP…";
    download(await zip.generateAsync({ type: "blob" }), `LLP_Expenses_backup_${stamp}.zip`);
    if (failed.length) flash(`Backup downloaded, but ${failed.length} proof file(s) couldn't be fetched.`, "error");
  });
};

// ------------------------------------------------------------------ go
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
start().catch((e) => { console.error(e); flash(friendly(e), "error"); });
