const DB_NAME = "bullet-journal-db";
const DB_VERSION = 1;
const STORE_NAME = "journal";
const STATE_KEY = "state";

const sections = ["daily", "weekly", "monthly"];
const sectionLabels = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
};

let db;
let state = createDefaultState();
let editingAttachments = [];

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const elements = {
  selectedDate: $("#selected-date"),
  todayButton: $("#today-button"),
  journalTitle: $("#journal-title"),
  newTaskButton: $("#new-task-button"),
  dialog: $("#task-dialog"),
  form: $("#task-form"),
  dialogTitle: $("#dialog-title"),
  taskId: $("#task-id"),
  taskTitle: $("#task-title"),
  taskSection: $("#task-section"),
  taskTargetDate: $("#task-target-date"),
  taskNotes: $("#task-notes"),
  taskAttachments: $("#task-attachments"),
  attachmentList: $("#attachment-list"),
  closeTaskDialogButton: $("#close-task-dialog-button"),
  cancelTaskButton: $("#cancel-task-button"),
  reportType: $("#report-type"),
  reportDate: $("#report-date"),
  reportPanel: $("#report-panel"),
  historyList: $("#history-list"),
  printReportButton: $("#print-report-button"),
  downloadReportButton: $("#download-report-button"),
  exportJsonButton: $("#export-json-button"),
  importJsonInput: $("#import-json-input"),
  storageShort: $("#storage-short"),
  storageDetail: $("#storage-detail"),
  storageMeter: $("#storage-meter"),
  storageMeterLarge: $("#storage-meter-large"),
};

function createDefaultState() {
  const today = formatDate(new Date());
  return {
    selectedDate: today,
    lastOpenedDate: today,
    tasks: [],
    events: [],
    settings: {
      createdAt: new Date().toISOString(),
    },
  };
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readState() {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(STATE_KEY);
    request.onsuccess = () => resolve(request.result || createDefaultState());
    request.onerror = () => reject(request.error);
  });
}

function writeState() {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.put(state, STATE_KEY);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function persistAndRender() {
  await writeState();
  render();
  updateStorageUsage();
}

function formatDate(date) {
  const value = new Date(date);
  value.setMinutes(value.getMinutes() - value.getTimezoneOffset());
  return value.toISOString().slice(0, 10);
}

function parseDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function addDays(dateString, amount) {
  const date = parseDate(dateString);
  date.setDate(date.getDate() + amount);
  return formatDate(date);
}

function getToday() {
  return formatDate(new Date());
}

function friendlyDate(dateString) {
  return parseDate(dateString).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function nowStamp() {
  return new Date().toISOString();
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function logEvent(type, task, details = {}) {
  state.events.unshift({
    id: uid(),
    type,
    taskId: task.id,
    taskTitle: task.title,
    date: getToday(),
    at: nowStamp(),
    details,
  });
}

function migrateState(rawState) {
  const next = { ...createDefaultState(), ...rawState };
  next.tasks = Array.isArray(next.tasks) ? next.tasks : [];
  next.events = Array.isArray(next.events) ? next.events : [];
  next.selectedDate = next.selectedDate || getToday();
  next.lastOpenedDate = next.lastOpenedDate || getToday();
  next.settings = next.settings || {};
  return next;
}

function carryForwardDailyTasks() {
  const today = getToday();
  let changed = false;

  state.tasks.forEach((task) => {
    if (task.section !== "daily" || task.status !== "active") return;
    if (!task.targetDate || task.targetDate >= today) return;

    const originalDate = task.carriedFrom || task.targetDate;
    task.carriedFrom = originalDate;
    task.previousTargetDate = task.targetDate;
    task.targetDate = today;
    task.updatedAt = nowStamp();
    task.moveCount = (task.moveCount || 0) + 1;
    task.movedWithoutCompletion = (task.movedWithoutCompletion || 0) + 1;
    logEvent("carried", task, {
      fromDate: task.previousTargetDate,
      toDate: today,
      originalDate,
    });
    changed = true;
  });

  state.lastOpenedDate = today;
  return changed;
}

function tasksForSection(section) {
  const selectedDate = state.selectedDate;
  return state.tasks
    .filter((task) => {
      if (task.section !== section) return false;
      if (section !== "daily") return task.status === "active";
      return task.targetDate === selectedDate || datePart(task.completedAt) === selectedDate || datePart(task.crossedAt) === selectedDate;
    })
    .sort((a, b) => {
      const statusWeight = { active: 0, completed: 1, crossed: 2 };
      return (statusWeight[a.status] ?? 0) - (statusWeight[b.status] ?? 0) || a.createdAt.localeCompare(b.createdAt);
    });
}

function render() {
  elements.selectedDate.value = state.selectedDate;
  elements.reportDate.value = elements.reportDate.value || state.selectedDate;
  elements.journalTitle.textContent = `Daily to-do for ${friendlyDate(state.selectedDate)}`;

  sections.forEach((section) => renderSection(section));
  renderHistory();
  renderReport();
}

function renderSection(section) {
  const list = $(`#${section}-list`);
  const count = $(`#${section}-count`);
  const tasks = tasksForSection(section);

  list.innerHTML = "";
  count.textContent = tasks.length;

  if (!tasks.length) {
    list.append($("#empty-template").content.cloneNode(true));
    return;
  }

  tasks.forEach((task) => list.append(renderTaskCard(task)));
}

function renderTaskCard(task) {
  const card = document.createElement("article");
  card.className = `task-card is-${task.status}${task.carriedFrom && task.status === "active" ? " is-carried" : ""}`;
  card.dataset.taskId = task.id;

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = task.status === "completed";
  checkbox.title = "Mark complete";
  checkbox.addEventListener("change", () => updateTaskStatus(task.id, checkbox.checked ? "completed" : "active"));

  const crossButton = document.createElement("button");
  crossButton.className = "icon-button";
  crossButton.type = "button";
  crossButton.title = task.status === "crossed" ? "Restore task" : "Cross out task";
  crossButton.textContent = task.status === "crossed" ? "+" : "-";
  crossButton.addEventListener("click", () => updateTaskStatus(task.id, task.status === "crossed" ? "active" : "crossed"));

  const title = document.createElement("div");
  title.className = "task-title";
  title.textContent = task.title;

  const titleRow = document.createElement("div");
  titleRow.className = "task-title-row";
  titleRow.append(checkbox, title, crossButton);

  const meta = document.createElement("div");
  meta.className = "task-meta";
  meta.append(createPill(sectionLabels[task.section]));
  if (task.targetDate) meta.append(createPill(`Target ${friendlyDate(task.targetDate)}`, "warning"));
  if (task.carriedFrom && task.status === "active") meta.append(createPill(`Originally due ${friendlyDate(task.carriedFrom)}`, "rose"));
  if (task.moveCount) meta.append(createPill(`Moved ${task.moveCount}x`));

  const actions = document.createElement("div");
  actions.className = "task-actions";

  const editButton = actionButton("Edit", () => openTaskDialog(task.id));
  const moveSelect = document.createElement("select");
  moveSelect.title = "Move task";
  moveSelect.innerHTML = `
    <option value="">Move to...</option>
    <option value="daily">Daily</option>
    <option value="weekly">Weekly</option>
    <option value="monthly">Monthly</option>
  `;
  moveSelect.addEventListener("change", () => {
    if (moveSelect.value) moveTask(task.id, moveSelect.value);
  });

  const deleteButton = actionButton("Delete", () => deleteTask(task.id));
  actions.append(editButton, moveSelect, deleteButton);

  card.append(titleRow, meta, actions);

  if (task.notesMarkdown?.trim()) {
    const notes = document.createElement("div");
    notes.className = "notes-preview";
    notes.innerHTML = renderMarkdown(task.notesMarkdown);
    card.append(notes);
  }

  if (task.attachments?.length) {
    const attachments = document.createElement("div");
    attachments.className = "attachment-list";
    task.attachments.forEach((attachment) => {
      const link = document.createElement("a");
      link.className = "attachment-chip";
      link.href = attachment.dataUrl;
      link.download = attachment.name;
      link.textContent = `${attachment.name} (${formatBytes(attachment.size)})`;
      card.append(link);
    });
    card.append(attachments);
  }

  return card;
}

function createPill(text, variant = "") {
  const pill = document.createElement("span");
  pill.className = `pill ${variant}`.trim();
  pill.textContent = text;
  return pill;
}

function actionButton(label, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", handler);
  return button;
}

function openTaskDialog(taskId = "") {
  const task = state.tasks.find((item) => item.id === taskId);
  editingAttachments = task?.attachments ? structuredClone(task.attachments) : [];

  elements.dialogTitle.textContent = task ? "Edit task" : "Add task";
  elements.taskId.value = task?.id || "";
  elements.taskTitle.value = task?.title || "";
  elements.taskSection.value = task?.section || "daily";
  elements.taskTargetDate.value = task?.targetDate || state.selectedDate;
  elements.taskNotes.value = task?.notesMarkdown || "";
  elements.taskAttachments.value = "";
  renderAttachmentEditor();
  elements.dialog.showModal();
}

function renderAttachmentEditor() {
  elements.attachmentList.innerHTML = "";

  if (!editingAttachments.length) {
    const empty = document.createElement("span");
    empty.className = "pill";
    empty.textContent = "No attachments";
    elements.attachmentList.append(empty);
    return;
  }

  editingAttachments.forEach((attachment) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `Remove ${attachment.name}`;
    button.addEventListener("click", () => {
      editingAttachments = editingAttachments.filter((item) => item.id !== attachment.id);
      renderAttachmentEditor();
    });
    elements.attachmentList.append(button);
  });
}

async function saveTaskFromForm(event) {
  event.preventDefault();

  const taskId = elements.taskId.value;
  const existing = state.tasks.find((task) => task.id === taskId);
  const section = elements.taskSection.value;
  const targetDate = elements.taskTargetDate.value || (section === "daily" ? state.selectedDate : getToday());

  if (existing) {
    const oldSection = existing.section;
    existing.title = elements.taskTitle.value.trim();
    existing.section = section;
    existing.targetDate = targetDate;
    existing.notesMarkdown = elements.taskNotes.value;
    existing.attachments = editingAttachments;
    existing.updatedAt = nowStamp();
    if (oldSection !== section && existing.status !== "completed") {
      existing.moveCount = (existing.moveCount || 0) + 1;
      existing.movedWithoutCompletion = (existing.movedWithoutCompletion || 0) + 1;
      logEvent("moved", existing, { from: oldSection, to: section });
    } else {
      logEvent("edited", existing);
    }
  } else {
    const task = {
      id: uid(),
      title: elements.taskTitle.value.trim(),
      section,
      targetDate,
      status: "active",
      notesMarkdown: elements.taskNotes.value,
      attachments: editingAttachments,
      moveCount: 0,
      movedWithoutCompletion: 0,
      createdAt: nowStamp(),
      updatedAt: nowStamp(),
    };
    state.tasks.unshift(task);
    logEvent("created", task, { section });
  }

  elements.dialog.close();
  await persistAndRender();
}

async function updateTaskStatus(taskId, status) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) return;

  task.status = status;
  task.updatedAt = nowStamp();
  if (status === "completed") {
    task.completedAt = nowStamp();
    task.crossedAt = "";
    logEvent("completed", task);
  } else if (status === "crossed") {
    task.crossedAt = nowStamp();
    task.completedAt = "";
    logEvent("crossed", task);
  } else {
    task.completedAt = "";
    task.crossedAt = "";
    logEvent("restored", task);
  }

  await persistAndRender();
}

async function moveTask(taskId, destination) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task || task.section === destination) return;

  const previous = task.section;
  task.section = destination;
  task.targetDate = destination === "daily" ? state.selectedDate : getToday();
  task.updatedAt = nowStamp();
  if (task.status !== "completed") {
    task.moveCount = (task.moveCount || 0) + 1;
    task.movedWithoutCompletion = (task.movedWithoutCompletion || 0) + 1;
  }
  logEvent("moved", task, { from: previous, to: destination });
  await persistAndRender();
}

async function deleteTask(taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) return;
  const ok = confirm(`Delete "${task.title}"?`);
  if (!ok) return;
  state.tasks = state.tasks.filter((item) => item.id !== taskId);
  logEvent("deleted", task);
  await persistAndRender();
}

async function filesToAttachments(fileList) {
  const files = Array.from(fileList);
  const attachments = await Promise.all(
    files.map(
      (file) =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            resolve({
              id: uid(),
              name: file.name,
              type: file.type,
              size: file.size,
              dataUrl: reader.result,
              addedAt: nowStamp(),
            });
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        }),
    ),
  );
  return attachments;
}

function renderMarkdown(markdown) {
  const lines = escapeHtml(markdown).split("\n");
  let inList = false;
  const html = [];

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      if (inList) {
        html.push("</ul>");
        inList = false;
      }
      return;
    }

    if (trimmed.startsWith("- ")) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${inlineMarkdown(trimmed.slice(2))}</li>`);
      return;
    }

    if (inList) {
      html.push("</ul>");
      inList = false;
    }

    if (trimmed.startsWith("### ")) html.push(`<h3>${inlineMarkdown(trimmed.slice(4))}</h3>`);
    else if (trimmed.startsWith("## ")) html.push(`<h2>${inlineMarkdown(trimmed.slice(3))}</h2>`);
    else if (trimmed.startsWith("# ")) html.push(`<h1>${inlineMarkdown(trimmed.slice(2))}</h1>`);
    else html.push(`<p>${inlineMarkdown(trimmed)}</p>`);
  });

  if (inList) html.push("</ul>");
  return html.join("");
}

function inlineMarkdown(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.*?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => {
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };
    return entities[char];
  });
}

function renderHistory() {
  elements.historyList.innerHTML = "";
  if (!state.events.length) {
    elements.historyList.append($("#empty-template").content.cloneNode(true));
    return;
  }

  const grouped = state.events.reduce((acc, event) => {
    acc[event.date] = acc[event.date] || [];
    acc[event.date].push(event);
    return acc;
  }, {});

  Object.entries(grouped)
    .slice(0, 60)
    .forEach(([date, events]) => {
      const day = document.createElement("section");
      day.className = "history-day";
      day.innerHTML = `<h3>${friendlyDate(date)}</h3>`;

      events.forEach((event) => {
        const row = document.createElement("div");
        row.className = "history-event";
        row.innerHTML = `
          <time>${new Date(event.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
          <div><strong>${eventLabel(event)}</strong> ${escapeHtml(event.taskTitle || "")}</div>
        `;
        day.append(row);
      });

      elements.historyList.append(day);
    });
}

function eventLabel(event) {
  const labels = {
    created: "Created",
    edited: "Edited",
    completed: "Completed",
    crossed: "Crossed out",
    restored: "Restored",
    moved: `Moved ${sectionLabels[event.details?.from] || ""} -> ${sectionLabels[event.details?.to] || ""}`,
    carried: `Carried from ${event.details?.fromDate || ""}`,
    deleted: "Deleted",
    cleanup: "Cleaned up",
  };
  return labels[event.type] || event.type;
}

function getReportRange(type, endingDate) {
  const end = parseDate(endingDate);
  const start = new Date(end);
  if (type === "weekly") start.setDate(end.getDate() - 6);
  else start.setDate(1);
  return { start: formatDate(start), end: formatDate(end) };
}

function isInRange(dateValue, start, end) {
  if (!dateValue) return false;
  const date = datePart(dateValue);
  return date >= start && date <= end;
}

function taskTouchesRange(task, start, end) {
  return (
    isInRange(task.createdAt, start, end) ||
    isInRange(task.targetDate, start, end) ||
    isInRange(task.completedAt, start, end) ||
    isInRange(task.crossedAt, start, end)
  );
}

function datePart(value) {
  return value ? value.slice(0, 10) : "";
}

function calculateReport() {
  const type = elements.reportType.value;
  const endingDate = elements.reportDate.value || state.selectedDate;
  const range = getReportRange(type, endingDate);
  const listed = state.tasks.filter((task) => taskTouchesRange(task, range.start, range.end));
  const completed = state.tasks.filter((task) => task.status === "completed" && taskTouchesRange(task, range.start, range.end));
  const crossed = state.tasks.filter((task) => task.status === "crossed" && taskTouchesRange(task, range.start, range.end));
  const movedEvents = state.events.filter((event) => event.type === "moved" && isInRange(event.at, range.start, range.end));
  const carriedEvents = state.events.filter((event) => event.type === "carried" && isInRange(event.at, range.start, range.end));
  const listedCount = listed.length;
  const completionRatio = listedCount ? Math.round((completed.length / listedCount) * 100) : 0;

  return {
    type,
    range,
    listedCount,
    completed,
    crossed,
    movedWithoutCompletion: movedEvents.length + carriedEvents.length,
    completionRatio,
    active: state.tasks.filter((task) => task.status === "active"),
  };
}

function renderReport() {
  const report = calculateReport();
  elements.reportPanel.innerHTML = `
    <div class="report-title">
      <h3>${capitalize(report.type)} report</h3>
      <p>${friendlyDate(report.range.start)} to ${friendlyDate(report.range.end)}</p>
    </div>
    <div class="report-metrics">
      ${metric("Listed", report.listedCount)}
      ${metric("Completed", report.completed.length)}
      ${metric("Complete ratio", `${report.completionRatio}%`)}
      ${metric("Crossed out", report.crossed.length)}
    </div>
    <div class="report-metrics">
      ${metric("Moved without completion", report.movedWithoutCompletion)}
      ${metric("Still active", report.active.length)}
      ${metric("Attachments", countAttachments())}
      ${metric("History events", state.events.length)}
    </div>
    <h3>Completed tasks</h3>
    ${renderTaskTable(report.completed)}
    <h3>Crossed tasks</h3>
    ${renderTaskTable(report.crossed)}
  `;
}

function metric(label, value) {
  return `<div class="report-metric"><span>${label}</span><strong>${value}</strong></div>`;
}

function renderTaskTable(tasks) {
  if (!tasks.length) return `<p class="empty-state">No tasks in this category.</p>`;
  return `
    <table class="report-table">
      <thead>
        <tr>
          <th>Task</th>
          <th>Section</th>
          <th>Target</th>
          <th>Moves</th>
        </tr>
      </thead>
      <tbody>
        ${tasks
          .map(
            (task) => `
              <tr>
                <td>${escapeHtml(task.title)}</td>
                <td>${sectionLabels[task.section]}</td>
                <td>${task.carriedFrom ? `Originally ${friendlyDate(task.carriedFrom)}` : friendlyDate(task.targetDate)}</td>
                <td>${task.moveCount || 0}</td>
              </tr>
            `,
          )
          .join("")}
      </tbody>
    </table>
  `;
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function countAttachments() {
  return state.tasks.reduce((total, task) => total + (task.attachments?.length || 0), 0);
}

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportBackup() {
  download(`bullet-journal-backup-${getToday()}.json`, JSON.stringify(state, null, 2), "application/json");
}

function downloadReport() {
  const report = calculateReport();
  const text = [
    `${capitalize(report.type)} report`,
    `${report.range.start} to ${report.range.end}`,
    "",
    `Listed: ${report.listedCount}`,
    `Completed: ${report.completed.length}`,
    `Complete ratio: ${report.completionRatio}%`,
    `Crossed out: ${report.crossed.length}`,
    `Moved without completion: ${report.movedWithoutCompletion}`,
  ].join("\n");
  download(`bullet-journal-${report.type}-report-${report.range.end}.txt`, text, "text/plain");
}

async function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  const text = await file.text();
  const imported = JSON.parse(text);
  state = migrateState(imported);
  await persistAndRender();
  event.target.value = "";
}

async function updateStorageUsage() {
  if (!navigator.storage?.estimate) {
    elements.storageShort.textContent = "Unavailable";
    elements.storageDetail.textContent = "This browser does not expose storage estimates.";
    return;
  }

  const estimate = await navigator.storage.estimate();
  const usage = estimate.usage || 0;
  const quota = estimate.quota || 1;
  const percent = Math.min(100, Math.round((usage / quota) * 100));

  elements.storageShort.textContent = `${formatBytes(usage)} used`;
  elements.storageDetail.textContent = `${formatBytes(usage)} used of approximately ${formatBytes(quota)} available in this browser.`;
  elements.storageMeter.style.width = `${percent}%`;
  elements.storageMeterLarge.style.width = `${percent}%`;
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

async function cleanup(days) {
  const cutoff = addDays(getToday(), -days);
  const before = state.tasks.length;
  state.tasks = state.tasks.filter((task) => {
    if (task.status === "active") return true;
    const finishedAt = task.completedAt || task.crossedAt || task.updatedAt;
    return finishedAt.slice(0, 10) >= cutoff;
  });
  const removed = before - state.tasks.length;
  state.events.unshift({
    id: uid(),
    type: "cleanup",
    taskTitle: `${removed} old tasks`,
    date: getToday(),
    at: nowStamp(),
    details: { days, removed },
  });
  await persistAndRender();
}

function wireEvents() {
  $$(".nav-tab").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".nav-tab").forEach((tab) => tab.classList.toggle("is-active", tab === button));
      $$(".view").forEach((view) => view.classList.toggle("is-active", view.id === `${button.dataset.view}-view`));
      if (button.dataset.view === "reports") renderReport();
      if (button.dataset.view === "storage") updateStorageUsage();
    });
  });

  elements.selectedDate.addEventListener("change", async () => {
    state.selectedDate = elements.selectedDate.value || getToday();
    await persistAndRender();
  });

  elements.todayButton.addEventListener("click", async () => {
    state.selectedDate = getToday();
    await persistAndRender();
  });

  elements.newTaskButton.addEventListener("click", () => openTaskDialog());
  elements.closeTaskDialogButton.addEventListener("click", () => elements.dialog.close());
  elements.cancelTaskButton.addEventListener("click", () => elements.dialog.close());
  elements.form.addEventListener("submit", saveTaskFromForm);
  elements.taskAttachments.addEventListener("change", async () => {
    const attachments = await filesToAttachments(elements.taskAttachments.files);
    editingAttachments.push(...attachments);
    elements.taskAttachments.value = "";
    renderAttachmentEditor();
  });

  elements.reportType.addEventListener("change", renderReport);
  elements.reportDate.addEventListener("change", renderReport);
  elements.printReportButton.addEventListener("click", () => window.print());
  elements.downloadReportButton.addEventListener("click", downloadReport);
  elements.exportJsonButton.addEventListener("click", exportBackup);
  elements.importJsonInput.addEventListener("change", importBackup);

  $$("[data-cleanup-days]").forEach((button) => {
    button.addEventListener("click", async () => {
      const days = Number(button.dataset.cleanupDays);
      const ok = confirm(`Delete completed and crossed tasks older than ${days} days? Active tasks will stay.`);
      if (ok) await cleanup(days);
    });
  });
}

async function init() {
  db = await openDatabase();
  state = migrateState(await readState());
  state.selectedDate = getToday();
  elements.reportDate.value = getToday();
  wireEvents();
  const changed = carryForwardDailyTasks();
  if (changed) await writeState();
  render();
  updateStorageUsage();
}

init().catch((error) => {
  console.error(error);
  alert("The journal could not start. Check browser console for details.");
});
