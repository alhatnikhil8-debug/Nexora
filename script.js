import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/* =====================================
   SUPABASE CONFIGURATION
===================================== */

const SUPABASE_URL =
  "https://xmchysevboklyloyzsfj.supabase.co";

const SUPABASE_KEY =
  "sb_publishable_nxAoJXKSNkc6LnSfwXPm0A_h4-5avZc";

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

/* =====================================
   APPLICATION STATE
===================================== */

const $ = id => document.getElementById(id);

const TABLES = [
  "tasks",
  "weekly_goals",
  "study_sessions",
  "calendar_events",
  "habits",
  "projects",
  "notes"
];

const TITLES = {
  dashboard: "Overview",
  tasks: "My Tasks",
  weekly: "Weekly Planner",
  study: "Study Tracker",
  calendar: "Calendar & Events",
  habits: "Habit Tracker",
  projects: "Projects",
  notes: "Notes"
};

let user = null;
let records = {};
let currentPage = "dashboard";
let loading = false;
let toastTimer;

let calendarMonth = new Date().getMonth();
let calendarYear = new Date().getFullYear();

const notifiedReminders = new Set();

/* =====================================
   GENERAL HELPERS
===================================== */

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function today() {
  const date = new Date();

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function monday() {
  const date = new Date();

  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function dateText(value) {
  if (!value) return "No date";

  return new Date(value + "T12:00:00")
    .toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric"
    });
}

function rows(table) {
  return records[table] || [];
}

function toast(message) {
  const element = $("toast");

  element.textContent = message;
  element.classList.add("show");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    element.classList.remove("show");
  }, 2800);
}

function empty(message = "Nothing here yet. Add your first item!") {
  return `<div class="empty">${escapeHTML(message)}</div>`;
}

/* =====================================
   REUSABLE UI COMPONENTS
===================================== */

function stat(label, value, icon, foot) {
  return `
    <article class="stat-card">
      <div class="stat-top">
        <span>${label}</span>
        <span class="stat-icon">${icon}</span>
      </div>
      <div class="stat-value">${value}</div>
      <p class="stat-foot">${foot}</p>
    </article>
  `;
}

function heading(kicker, title, description, key, button = "＋ Add new") {
  return `
    <div class="page-heading">
      <div>
        <div class="section-kicker">${kicker}</div>
        <h1>${title}</h1>
        <p>${description}</p>
      </div>

      <button class="btn btn-primary"
        onclick="openForm('${key}')">
        ${button}
      </button>
    </div>
  `;
}

function progress(value, target) {
  const percentage = target > 0
    ? Math.min(100, Math.round(value / target * 100))
    : 0;

  return `
    <div class="progress-row">
      <span>${value} / ${target} hours</span>
      <strong>${percentage}%</strong>
    </div>

    <div class="progress-track">
      <div class="progress-fill"
        style="width:${percentage}%"></div>
    </div>
  `;
}

function itemCard(table, item, meta = "", extra = "") {
  return `
    <article class="item-card ${item.completed ? "completed" : ""}">
      <div class="item-main">
        <div class="item-title">
          ${escapeHTML(item.title || item.subject || "Untitled")}
        </div>

        <div class="item-meta">${meta}</div>
        ${extra}
      </div>

      <div class="item-actions">
        <button class="small-btn"
          onclick="editItem('${table}', '${item.id}')">
          Edit
        </button>

        ${
          table === "tasks"
            ? `
              <button class="small-btn"
                onclick="toggleTask('${item.id}', ${!item.completed})">
                ${item.completed ? "Undo" : "✓ Done"}
              </button>
            `
            : ""
        }

        <button class="small-btn danger"
          onclick="removeItem('${table}', '${item.id}')">
          Delete
        </button>
      </div>
    </article>
  `;
}

/* =====================================
   DATABASE OPERATIONS
===================================== */

async function loadWorkspace() {
  if (!user || loading) return;

  loading = true;

  try {
    const result = await Promise.all(
      TABLES.map(async table => {
        const { data, error } = await supabase
          .from(table)
          .select("*")
          .order("created_at", { ascending: false });

        if (error) throw error;

        return [table, data || []];
      })
    );

    records = Object.fromEntries(result);
    renderPage();
    checkReminders();

  } catch (error) {
    console.error(error);
    toast("Database error: " + error.message);

  } finally {
    loading = false;
  }
}

async function insertRecord(table, values) {
  const { error } = await supabase
    .from(table)
    .insert({
      ...values,
      user_id: user.id
    });

  if (error) {
    toast("Could not save: " + error.message);
    return false;
  }

  await loadWorkspace();
  toast("Saved to your cloud workspace.");

  return true;
}

async function updateRecord(table, id, values) {
  const { error } = await supabase
    .from(table)
    .update(values)
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    toast("Update failed: " + error.message);
    return false;
  }

  await loadWorkspace();
  toast("Updated successfully.");

  return true;
}

async function removeItem(table, id) {
  if (!confirm("Delete this item? This cannot be undone.")) return;

  const { error } = await supabase
    .from(table)
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    toast("Delete failed: " + error.message);
    return;
  }

  await loadWorkspace();
  toast("Item deleted.");
}

async function toggleTask(id, completed) {
  await updateRecord("tasks", id, { completed });
}

async function toggleHabit(id, done) {
  const habit = rows("habits").find(item => item.id === id);
  if (!habit) return;

  const dates = habit.completed_dates || [];

  const updatedDates = done
    ? [...new Set([...dates, today()])]
    : dates.filter(date => date !== today());

  await updateRecord("habits", id, {
    completed_dates: updatedDates
  });
}

window.removeItem = removeItem;
window.toggleTask = toggleTask;
window.toggleHabit = toggleHabit;

function editItem(table, id) {
  const tableToForm = {
    tasks: "tasks",
    weekly_goals: "weekly",
    study_sessions: "study",
    calendar_events: "calendar",
    habits: "habits",
    projects: "projects",
    notes: "notes"
  };

  const key = tableToForm[table];
  if (!key) return;

  const item = rows(table).find(
    record => String(record.id) === String(id)
  );

  if (!item) {
    toast("Item not found. Please refresh and try again.");
    return;
  }

  openForm(key, item);
}

window.editItem = editItem;

/* =====================================
   PAGE RENDERING
===================================== */

function renderPage() {
  if (!user) return;

  $("todayDate").textContent =
    new Date().toLocaleDateString("en-IN", {
      weekday: "long",
      day: "numeric",
      month: "long"
    });

  $("breadcrumb").textContent = TITLES[currentPage];

  $("topAddBtn").classList.toggle(
    "hidden",
    currentPage !== "dashboard"
  );

  document.querySelectorAll(".nav-item[data-page]")
    .forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.page === currentPage
      );
    });

  const pages = {
    dashboard: dashboardPage,
    tasks: tasksPage,
    weekly: weeklyPage,
    study: studyPage,
    calendar: calendarPage,
    habits: habitsPage,
    projects: projectsPage,
    notes: notesPage
  };

  $("pageContent").innerHTML = pages[currentPage]();
}
/* =====================================
   SMART DASHBOARD
===================================== */

function dashboardPage() {
  const tasks = rows("tasks");
  const pending = tasks.filter(task => !task.completed);
  const completed = tasks.length - pending.length;
  const sessions = rows("study_sessions");

  const weekStart = monday();

  const weekSessions = sessions.filter(session =>
    session.session_date >= weekStart &&
    session.session_date <= today()
  );

  const weekHours = weekSessions.reduce(
    (total, session) => total + Number(session.duration || 0),
    0
  );

  const allHours = sessions.reduce(
    (total, session) => total + Number(session.duration || 0),
    0
  );

  const goals = rows("weekly_goals").filter(
    goal => goal.week_start === weekStart
  );

  const target = goals.reduce(
    (total, goal) => total + Number(goal.target_hours || 0),
    0
  );

  const overdue = pending.filter(
    task => task.due_date && task.due_date < today()
  );

  const activeProjects = rows("projects").filter(
    project => project.status !== "Completed"
  );

  const todayHabits = rows("habits").filter(habit =>
    (habit.completed_dates || []).includes(today())
  );

  const upcoming = [
    ...pending
      .filter(task => task.due_date)
      .map(task => ({
        ...task,
        when: task.due_date,
        kind: "Task"
      })),
    ...rows("calendar_events").map(event => ({
      ...event,
      when: event.event_date,
      kind: "Event"
    }))
  ]
    .filter(item => item.when >= today())
    .sort((a, b) => a.when.localeCompare(b.when))
    .slice(0, 5);

  const completionRate = tasks.length
    ? Math.round(completed / tasks.length * 100)
    : 0;

  const dailyHours = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (6 - index));

    const key = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");

    const total = sessions
      .filter(session => session.session_date === key)
      .reduce(
        (sum, session) => sum + Number(session.duration || 0),
        0
      );

    return {
      label: date.toLocaleDateString("en-IN", { weekday: "short" }),
      hours: total
    };
  });

  const maxHours = Math.max(
    1,
    ...dailyHours.map(day => day.hours)
  );

  const reminders = getUpcomingReminders().slice(0, 5);

  return `
    <div class="page-heading">
      <div>
        <div class="section-kicker">YOUR PERSONAL SPACE</div>
        <h1>Make today count.</h1>
        <p>Small steps. Consistent progress. A better version of you.</p>
      </div>

      <button class="btn btn-primary" onclick="openForm('tasks')">
        ＋ Add task
      </button>
    </div>

    <div class="stats-grid">
      ${stat("Tasks completed", completed, "✓", "Keep moving forward")}
      ${stat("Tasks remaining", pending.length, "◷", "Still on your list")}
      ${stat("Study hours", allHours.toFixed(1), "◉", "Total recorded sessions")}
      ${stat("Active projects", activeProjects.length, "◇", "Things you're building")}
    </div>

    <div class="stats-grid extra-stats">
      ${stat("Overdue tasks", overdue.length, "!", "Need your attention")}
      ${stat("This week's study", weekHours.toFixed(1), "⌁", "Hours recorded")}
      ${stat("Habits completed today", todayHabits.length, "✦", "Daily consistency")}
      ${stat("Task completion", completionRate + "%", "↗", "Overall progress")}
    </div>

    <div class="dashboard-grid">
      <section class="panel">
        <div class="panel-heading">
          <h3>Weekly study progress</h3>
          <span>This week</span>
        </div>

        ${progress(weekHours.toFixed(1), target)}

        <p class="stat-foot">
          Recorded study time compared with your weekly target.
        </p>

        <button class="small-btn" style="margin-top:17px"
          onclick="navigate('weekly')">
          Open weekly planner ↗
        </button>
      </section>

      <section class="panel">
        <div class="panel-heading">
          <h3>Task completion</h3>
          <span>All time</span>
        </div>

        <div class="stat-value">${completionRate}%</div>
        ${progress(completed, tasks.length)}

        <p class="stat-foot">Every completed task is progress.</p>
      </section>

      <section class="panel">
        <div class="panel-heading">
          <h3>Study activity</h3>
          <span>Last 7 days</span>
        </div>

        <div class="activity-chart">
          ${dailyHours.map(day => `
            <div class="activity-column">
              <div class="activity-bar-wrap">
                <div class="activity-bar"
                  style="height:${Math.max(4, day.hours / maxHours * 100)}%">
                </div>
              </div>
              <strong>${day.hours.toFixed(1)}h</strong>
              <span>${day.label}</span>
            </div>
          `).join("")}
        </div>
      </section>

      <section class="panel">
        <div class="panel-heading">
          <h3>Coming up</h3>
          <button class="small-btn" onclick="navigate('calendar')">
            Calendar ↗
          </button>
        </div>

        <div class="item-list">
          ${
            upcoming.length
              ? upcoming.map(item => `
                <div class="item-card">
                  <div class="item-main">
                    <div class="item-title">${escapeHTML(item.title)}</div>
                    <div class="item-meta">
                      ${item.kind} · ${dateText(item.when)}
                    </div>
                  </div>
                </div>
              `).join("")
              : empty("No upcoming deadlines. Add a task or event.")
          }
        </div>
      </section>

      <section class="panel">
        <div class="panel-heading">
          <h3>Attention needed</h3>
          <span>${overdue.length} overdue</span>
        </div>

        <div class="item-list">
          ${
            overdue.length
              ? overdue.slice(0, 4).map(task => `
                <div class="item-card">
                  <div class="item-main">
                    <div class="item-title">${escapeHTML(task.title)}</div>
                    <div class="item-meta overdue-text">
                      Overdue · ${dateText(task.due_date)}
                    </div>
                  </div>
                  <button class="small-btn"
                    onclick="toggleTask('${task.id}', true)">
                    Mark done
                  </button>
                </div>
              `).join("")
              : empty("You're clear. No overdue tasks!")
          }
        </div>
      </section>

      <section class="panel">
        <div class="panel-heading">
          <h3>Quick actions</h3>
          <span>Get moving</span>
        </div>

        <div class="item-list">
          <button class="item-card quick-action"
            onclick="openForm('tasks')">
            <strong>＋</strong><span>Add a task</span><span>↗</span>
          </button>
          <button class="item-card quick-action"
            onclick="openForm('weekly')">
            <strong>◎</strong><span>Set a weekly goal</span><span>↗</span>
          </button>
          <button class="item-card quick-action"
            onclick="openForm('study')">
            <strong>◷</strong><span>Log study hours</span><span>↗</span>
          </button>
          <button class="item-card quick-action"
            onclick="openForm('notes')">
            <strong>✎</strong><span>Write a note</span><span>↗</span>
          </button>
        </div>
      </section>

      <section class="panel reminder-panel">
        <div class="panel-heading">
          <h3>Reminders</h3>
          <button class="small-btn"
            onclick="enableNexoraNotifications()">
            Enable notifications
          </button>
        </div>

        <div class="item-list">
          ${
            reminders.length
              ? reminders.map(item => `
                <div class="item-card">
                  <div class="item-main">
                    <div class="item-title">${escapeHTML(item.title)}</div>
                    <div class="item-meta">
                      ${item.type} · ${dateText(item.date)}
                    </div>
                  </div>
                  <span class="pill">
                    ${item.date === today() ? "Today" : "Upcoming"}
                  </span>
                </div>
              `).join("")
              : empty("No upcoming reminders.")
          }
        </div>
      </section>
    </div>
  `;
}


/* =====================================
   TASKS
===================================== */

function tasksPage() {
  const all = rows("tasks");
  const pending = all.filter(task => !task.completed);
  const done = all.filter(task => task.completed);

  return `
    ${heading(
      "STAY ON TRACK",
      "My Tasks",
      "Everything you need to get done, organised in one place.",
      "tasks",
      "＋ New task"
    )}

    <div class="stats-grid">
      ${stat("Total tasks", all.length, "☑", "All tasks")}
      ${stat("Pending", pending.length, "◷", "Still to do")}
      ${stat("Completed", done.length, "✓", "Successfully finished")}
      ${stat(
        "High priority",
        pending.filter(task => task.priority === "High").length,
        "!",
        "Needs attention"
      )}
    </div>

    <section class="panel">
      <div class="panel-heading">
        <h3>To-do list</h3>
        <span>${pending.length} pending</span>
      </div>

      <div class="item-list">
        ${
          pending.length
            ? pending.map(task =>
                itemCard(
                  "tasks",
                  task,
                  `${escapeHTML(task.category)} · Due ${dateText(task.due_date)} · ${escapeHTML(task.priority)}`
                )
              ).join("")
            : empty("All clear! Add a new task.")
        }
      </div>
    </section>

    <section class="panel" style="margin-top:17px">
      <div class="panel-heading">
        <h3>Completed</h3>
      </div>

      <div class="item-list">
        ${
          done.length
            ? done.map(task =>
                itemCard(
                  "tasks",
                  task,
                  `${escapeHTML(task.category)} · Completed`
                )
              ).join("")
            : empty("Completed tasks will appear here.")
        }
      </div>
    </section>
  `;
}


/* =====================================
   WEEKLY PLANNER
===================================== */

function weeklyPage() {
  const goals = rows("weekly_goals").filter(
    goal => goal.week_start === monday()
  );

  const weekStart = monday();

  const weekSessions = rows("study_sessions").filter(session =>
    session.session_date >= weekStart &&
    session.session_date <= today()
  );

  const hours = weekSessions.reduce(
    (total, session) => total + Number(session.duration || 0),
    0
  );

  const target = goals.reduce(
    (total, goal) => total + Number(goal.target_hours || 0),
    0
  );

  const start = new Date(monday() + "T12:00:00");

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(date.getDate() + index);

    const iso = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");

    return `
      <div class="day-box ${iso === today() ? "today" : ""}">
        <strong>
          ${date.toLocaleDateString("en-IN", { weekday: "short" })}
        </strong>
        <span>${date.getDate()}</span>
      </div>
    `;
  }).join("");

  return `
    ${heading(
      "PLAN WITH INTENTION",
      "Weekly Planner",
      "Set clear targets and give your week direction.",
      "weekly",
      "＋ Set a goal"
    )}

    <section class="panel">
      <div class="panel-heading">
        <h3>Your week</h3>
        <span>Monday – Sunday</span>
      </div>

      <div class="week-grid">
        ${days}
      </div>
    </section>

    <div class="stats-grid">
      ${stat("Weekly target", target + " hrs", "◎", "Planned study hours")}
      ${stat("Studied", hours.toFixed(1) + " hrs", "◷", "Recorded sessions")}
      ${stat(
        "Remaining",
        Math.max(0, target - hours).toFixed(1) + " hrs",
        "↗",
        "To reach your target"
      )}
      ${stat("Goals", goals.length, "✳", "This week's goals")}
    </div>

    <section class="panel">
      <div class="panel-heading">
        <h3>Weekly targets</h3>
      </div>

      <div class="item-list">
        ${
          goals.length
            ? goals.map(goal =>
                itemCard(
                  "weekly_goals",
                  goal,
                  `${goal.target_hours} target hours · Week of ${dateText(goal.week_start)}`
                )
              ).join("")
            : empty("Set your first weekly study target.")
        }
      </div>
    </section>
  `;
}


/* =====================================
   STUDY TRACKER
===================================== */

function studyPage() {
  const sessions = rows("study_sessions");

  const hours = sessions.reduce(
    (total, session) => total + Number(session.duration || 0),
    0
  );

  const subjects = new Set(
    sessions.map(session => session.subject)
  );

  return `
    ${heading(
      "LEARN CONSISTENTLY",
      "Study Tracker",
      "Record your study sessions and understand where your time goes.",
      "study",
      "＋ Log session"
    )}

    <div class="stats-grid">
      ${stat("Total hours", hours.toFixed(1), "◷", "All recorded sessions")}
      ${stat("Sessions", sessions.length, "▤", "Study sessions logged")}
      ${stat("Subjects", subjects.size, "◎", "Different subjects")}
      ${stat(
        "Average session",
        sessions.length ? (hours / sessions.length).toFixed(1) : "0",
        "↗",
        "Hours per session"
      )}
    </div>

    <section class="panel">
      <div class="panel-heading">
        <h3>Study history</h3>
      </div>

      <div class="item-list">
        ${
          sessions.length
            ? sessions.map(session =>
                itemCard(
                  "study_sessions",
                  session,
                  `${escapeHTML(session.subject)} · ${session.duration} hours · ${dateText(session.session_date)}`
                )
              ).join("")
            : empty("Log your first study session.")
        }
      </div>
    </section>
  `;
}
/* =====================================
   MONTHLY CALENDAR
===================================== */

function calendarDateKey(year, month, day) {
  return [
    year,
    String(month + 1).padStart(2, "0"),
    String(day).padStart(2, "0")
  ].join("-");
}

window.changeCalendarMonth = function (direction) {
  calendarMonth += direction;

  if (calendarMonth > 11) {
    calendarMonth = 0;
    calendarYear++;
  } else if (calendarMonth < 0) {
    calendarMonth = 11;
    calendarYear--;
  }

  renderPage();
};

window.goToCurrentMonth = function () {
  const now = new Date();

  calendarMonth = now.getMonth();
  calendarYear = now.getFullYear();

  renderPage();
};

function calendarPage() {
  const firstDay = new Date(calendarYear, calendarMonth, 1);
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const startingDay = firstDay.getDay();

  const monthName = firstDay.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric"
  });

  const events = rows("calendar_events");
  const tasks = rows("tasks").filter(task => !task.completed);

  const itemsByDate = {};

  events.forEach(event => {
    if (!event.event_date) return;

    (itemsByDate[event.event_date] ||= []).push({
      title: event.title,
      kind: "event"
    });
  });

  tasks.forEach(task => {
    if (!task.due_date) return;

    (itemsByDate[task.due_date] ||= []).push({
      title: task.title,
      kind: "task"
    });
  });

  const cells = [];

  for (let i = 0; i < startingDay; i++) {
    cells.push(`<div class="calendar-day calendar-blank"></div>`);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const key = calendarDateKey(calendarYear, calendarMonth, day);
    const dayItems = itemsByDate[key] || [];
    const isToday = key === today();

    cells.push(`
      <div class="calendar-day ${isToday ? "calendar-today" : ""}">
        <div class="calendar-day-number">${day}</div>

        <div class="calendar-day-items">
          ${dayItems.slice(0, 3).map(item => `
            <div class="calendar-marker ${item.kind}">
              ${escapeHTML(item.title)}
            </div>
          `).join("")}

          ${
            dayItems.length > 3
              ? `<div class="calendar-more">+${dayItems.length - 3} more</div>`
              : ""
          }
        </div>
      </div>
    `);
  }

  const monthPrefix =
    `${calendarYear}-${String(calendarMonth + 1).padStart(2, "0")}`;

  const monthItems = [
    ...events
      .filter(event => event.event_date?.startsWith(monthPrefix))
      .map(event => ({
        ...event,
        date: event.event_date,
        kind: "Event"
      })),

    ...tasks
      .filter(task => task.due_date?.startsWith(monthPrefix))
      .map(task => ({
        ...task,
        date: task.due_date,
        kind: "Task deadline"
      }))
  ].sort((a, b) => a.date.localeCompare(b.date));

  return `
    ${heading(
      "PLAN AHEAD",
      "Calendar",
      "See your events and task deadlines month by month.",
      "calendar",
      "＋ Add event"
    )}

    <section class="panel monthly-calendar-panel">
      <div class="calendar-toolbar">
        <button class="small-btn"
          onclick="changeCalendarMonth(-1)">←</button>

        <h2>${monthName}</h2>

        <button class="small-btn"
          onclick="changeCalendarMonth(1)">→</button>

        <button class="small-btn calendar-today-button"
          onclick="goToCurrentMonth()">Today</button>
      </div>

      <div class="calendar-grid">
        ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
          .map(day => `<div class="calendar-weekday">${day}</div>`)
          .join("")}

        ${cells.join("")}
      </div>

      <div class="calendar-legend">
        <span><i class="legend-dot event"></i> Events</span>
        <span><i class="legend-dot task"></i> Task deadlines</span>
      </div>
    </section>

    <section class="panel" style="margin-top:18px">
      <div class="panel-heading">
        <h3>This month's schedule</h3>
        <span>${monthItems.length} items</span>
      </div>

      <div class="item-list">
        ${
          monthItems.length
            ? monthItems.map(item => `
              <div class="item-card">
                <div class="item-main">
                  <div class="item-title">
                    ${escapeHTML(item.title)}
                  </div>

                  <div class="item-meta">
                    ${item.kind} · ${dateText(item.date)}
                    ${item.event_time
                      ? " · " + escapeHTML(item.event_time)
                      : ""}
                  </div>
                </div>
              </div>
            `).join("")
            : empty("Nothing scheduled this month.")
        }
      </div>
    </section>
  `;
}


/* =====================================
   HABIT TRACKER
===================================== */

function habitsPage() {
  const habits = rows("habits");

  const completedToday = habits.filter(habit =>
    (habit.completed_dates || []).includes(today())
  ).length;

  const percentage = habits.length
    ? Math.round(completedToday / habits.length * 100)
    : 0;

  return `
    ${heading(
      "BUILD CONSISTENCY",
      "Habit Tracker",
      "Good habits are built through small daily actions.",
      "habits",
      "＋ New habit"
    )}

    <div class="stats-grid">
      ${stat("Total habits", habits.length, "✦", "Habits you're tracking")}
      ${stat("Completed today", completedToday, "✓", "Today's progress")}
      ${stat("Still remaining", habits.length - completedToday, "◷", "Keep going")}
      ${stat("Daily completion", percentage + "%", "↗", "Today's habit progress")}
    </div>

    <section class="panel">
      <div class="panel-heading">
        <h3>Today's habits</h3>
        <span>${completedToday}/${habits.length} completed</span>
      </div>

      <div class="item-list">
        ${
          habits.length
            ? habits.map(habit => {
                const done = (habit.completed_dates || []).includes(today());

                return `
                  <div class="item-card ${done ? "completed" : ""}">
                    <div class="item-main">
                      <div class="item-title">
                        ${escapeHTML(habit.title)}
                      </div>

                      <div class="item-meta">
                        ${(habit.completed_dates || []).length} days completed
                      </div>
                    </div>

                    <button class="small-btn"
                      onclick="toggleHabit('${habit.id}', ${!done})">
                      ${done ? "✓ Done" : "Mark done"}
                    </button>

                    <button class="small-btn"
                      onclick="editItem('habits', '${habit.id}')">
                      Edit
                    </button>

                    <button class="small-btn danger"
                      onclick="removeItem('habits', '${habit.id}')">
                      Delete
                    </button>
                  </div>
                `;
              }).join("")
            : empty("Add your first habit.")
        }
      </div>
    </section>
  `;
}


/* =====================================
   PROJECTS
===================================== */

function projectsPage() {
  const projects = rows("projects");

  const active = projects.filter(
    project => project.status === "In Progress"
  );

  const completed = projects.filter(
    project => project.status === "Completed"
  );

  const onHold = projects.filter(
    project => project.status === "On Hold"
  );

  return `
    ${heading(
      "TURN IDEAS INTO REALITY",
      "Projects",
      "Organise your work and keep track of your progress.",
      "projects",
      "＋ New project"
    )}

    <div class="stats-grid">
      ${stat("Total projects", projects.length, "◇", "All your projects")}
      ${stat("In progress", active.length, "↗", "Currently active")}
      ${stat("Completed", completed.length, "✓", "Successfully finished")}
      ${stat("On hold", onHold.length, "◷", "Paused projects")}
    </div>

    <section class="panel">
      <div class="panel-heading">
        <h3>All projects</h3>
      </div>

      <div class="item-list">
        ${
          projects.length
            ? projects.map(project =>
                itemCard(
                  "projects",
                  project,
                  `${escapeHTML(project.status || "In Progress")} · Due ${dateText(project.due_date)}`,
                  project.description
                    ? `<p class="muted">${escapeHTML(project.description)}</p>`
                    : ""
                )
              ).join("")
            : empty("Create your first project.")
        }
      </div>
    </section>
  `;
}


/* =====================================
   NOTES
===================================== */

function notesPage() {
  const notes = rows("notes");

  return `
    ${heading(
      "YOUR IDEAS, SAVED",
      "Notes",
      "Keep important thoughts, ideas and information in one place.",
      "notes",
      "＋ New note"
    )}

    <div class="stats-grid">
      ${stat("Total notes", notes.length, "✎", "Saved notes")}
    </div>

    <section class="panel">
      <div class="panel-heading">
        <h3>All notes</h3>
      </div>

      <div class="item-list">
        ${
          notes.length
            ? notes.map(note =>
                itemCard(
                  "notes",
                  note,
                  "Saved note",
                  `<div class="note-content">${escapeHTML(note.content || "")}</div>`
                )
              ).join("")
            : empty("Create your first note.")
        }
      </div>
    </section>
  `;
}
/* =====================================
   FORMS
===================================== */

const FORMS = {
  tasks: {
    title: "Add a task",
    fields: [
      ["title", "Task title", "text", true, "What needs to get done?"],
      ["category", "Category", "select", false,
        ["Studies", "Projects", "Personal", "Other"]],
      ["due_date", "Deadline", "date"],
      ["priority", "Priority", "select", false,
        ["Low", "Medium", "High"]]
    ]
  },

  weekly: {
    title: "Set a weekly goal",
    fields: [
      ["title", "Goal title", "text", true,
        "e.g. Finish Probability Unit 2"],
      ["target_hours", "Target study hours", "number", true, "e.g. 12"],
      ["week_start", "Week starting (Monday)", "date", true]
    ]
  },

  study: {
    title: "Log a study session",
    fields: [
      ["subject", "Subject", "text", true, "e.g. Mathematics"],
      ["duration", "Duration in hours", "number", true, "e.g. 1.5"],
      ["session_date", "Study date", "date", true]
    ]
  },

  calendar: {
    title: "Add calendar event",
    fields: [
      ["title", "Event title", "text", true,
        "Exam, assignment, meeting..."],
      ["description", "Description", "textarea"],
      ["event_date", "Event date", "date", true],
      ["event_time", "Time", "time"]
    ]
  },

  habits: {
    title: "Create a habit",
    fields: [
      ["title", "Habit name", "text", true,
        "e.g. Revise for 30 minutes"]
    ]
  },

  projects: {
    title: "Create a project",
    fields: [
      ["title", "Project name", "text", true, "Project name"],
      ["description", "Description", "textarea"],
      ["status", "Status", "select", false,
        ["In Progress", "On Hold", "Completed"]],
      ["due_date", "Target date", "date"]
    ]
  },

  notes: {
    title: "Create a note",
    fields: [
      ["title", "Note title", "text", false, "Untitled note"],
      ["content", "Your note", "textarea", true,
        "Write your thoughts..."]
    ]
  }
};


/* =====================================
   OPEN AND CLOSE FORMS
===================================== */

function openForm(key, item = null) {
  const definition = FORMS[key];
  if (!definition) return;

  const form = $("itemForm");

  const tableNames = {
    tasks: "tasks",
    weekly: "weekly_goals",
    study: "study_sessions",
    calendar: "calendar_events",
    habits: "habits",
    projects: "projects",
    notes: "notes"
  };

  const cleanTitle = definition.title.replace(
    /^(Add|Create|Set|Log)\s+/i,
    ""
  );

  $("modalTitle").textContent = item
    ? `Edit ${cleanTitle}`
    : definition.title;

  $("formFields").innerHTML = definition.fields.map(field => {
    const [name, label, type, required, extra] = field;

    let value = item?.[name] ?? "";

    if (!item && name === "week_start") {
      value = monday();
    }

    if (
      !item &&
      (name === "session_date" || name === "event_date")
    ) {
      value = today();
    }

    let input;

    if (type === "select") {
      input = `
        <select name="${name}" ${required ? "required" : ""}>
          ${extra.map(option => `
            <option
              value="${escapeHTML(option)}"
              ${String(value) === option ? "selected" : ""}
            >
              ${escapeHTML(option)}
            </option>
          `).join("")}
        </select>
      `;
    } else if (type === "textarea") {
      input = `
        <textarea
          name="${name}"
          placeholder="${escapeHTML(extra || "")}"
          ${required ? "required" : ""}
        >${escapeHTML(value)}</textarea>
      `;
    } else {
      input = `
        <input
          name="${name}"
          type="${type}"
          value="${escapeHTML(value)}"
          placeholder="${escapeHTML(extra || "")}"
          ${required ? "required" : ""}
          ${type === "number" ? 'min="0.1" step="0.1"' : ""}
        >
      `;
    }

    return `
      <div class="field">
        <label>${escapeHTML(label)}</label>
        ${input}
      </div>
    `;
  }).join("");

  form.dataset.table = tableNames[key];
  form.dataset.kind = key;

  if (item) {
    form.dataset.editId = item.id;
  } else {
    delete form.dataset.editId;
  }

  $("modal").classList.remove("hidden");

  $("formFields")
    .querySelector("input,textarea,select")
    ?.focus();
}

window.openForm = openForm;

function closeForm() {
  $("modal").classList.add("hidden");
  $("itemForm").reset();

  delete $("itemForm").dataset.editId;
}


/* =====================================
   FORM SUBMISSION
===================================== */

async function submitForm(event) {
  event.preventDefault();

  const form = event.currentTarget;

  const kind = form.dataset.kind;
  const table = form.dataset.table;
  const editId = form.dataset.editId;

  const values = Object.fromEntries(
    new FormData(form).entries()
  );

  if (kind === "weekly") {
    values.target_hours = Number(values.target_hours);
  }

  if (kind === "study") {
    values.duration = Number(values.duration);
  }

  if (kind === "notes" && !values.title.trim()) {
    values.title = "Untitled note";
  }

  const saved = editId
    ? await updateRecord(table, editId, values)
    : await insertRecord(table, values);

  if (saved) {
    closeForm();
  }
}


/* =====================================
   NAVIGATION
===================================== */

function navigate(key) {
  if (!TITLES[key]) return;

  currentPage = key;

  $("sidebar").classList.remove("open");

  renderPage();
}

window.navigate = navigate;


/* =====================================
   REMINDERS
===================================== */

function getUpcomingReminders() {
  const reminders = [];

  rows("tasks")
    .filter(task => !task.completed && task.due_date)
    .forEach(task => {
      reminders.push({
        id: `task-${task.id}`,
        title: task.title,
        date: task.due_date,
        type: "Task deadline"
      });
    });

  rows("calendar_events").forEach(event => {
    if (!event.event_date) return;

    reminders.push({
      id: `event-${event.id}`,
      title: event.title,
      date: event.event_date,
      type: "Calendar event"
    });
  });

  return reminders
    .filter(item => item.date >= today())
    .sort((a, b) => a.date.localeCompare(b.date));
}

function checkReminders() {
  if (!user) return;

  getUpcomingReminders().forEach(item => {
    if (item.date !== today()) return;
    if (notifiedReminders.has(item.id)) return;

    notifiedReminders.add(item.id);

    if (
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      new Notification("NEXORA reminder", {
        body: `${item.type}: ${item.title} is due today.`
      });
    }
  });
}

window.enableNexoraNotifications = async function () {
  if (!("Notification" in window)) {
    toast("Browser notifications are not supported here.");
    return;
  }

  const permission = await Notification.requestPermission();

  if (permission === "granted") {
    toast("Browser reminders enabled!");
    checkReminders();
  } else {
    toast("Notification permission was not granted.");
  }
};

setInterval(checkReminders, 60000);


/* =====================================
   GOOGLE AUTHENTICATION
===================================== */

async function login() {
  $("authError").textContent = "";

  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: window.location.origin
    }
  });

  if (error) {
    $("authError").textContent = error.message;
  }
}

async function logout() {
  const { error } = await supabase.auth.signOut();

  if (error) {
    toast("Sign out failed: " + error.message);
  }
}

function showUser(currentUser) {
  user = currentUser;

  $("authScreen").classList.add("hidden");
  $("app").classList.remove("hidden");

  const name =
    currentUser.user_metadata?.full_name ||
    currentUser.user_metadata?.name ||
    currentUser.email?.split("@")[0] ||
    "My Workspace";

  $("userName").textContent = name;
  $("avatar").textContent = name.charAt(0).toUpperCase();

  const photo =
    currentUser.user_metadata?.avatar_url ||
    currentUser.user_metadata?.picture;

  if (photo) {
    const image = document.createElement("img");

    image.src = photo;
    image.alt = "Profile photo";

    $("avatar").replaceChildren(image);
  }

  loadWorkspace();
}

function showLoggedOut() {
  user = null;
  records = {};

  $("app").classList.add("hidden");
  $("authScreen").classList.remove("hidden");
}


/* =====================================
   EVENT LISTENERS
===================================== */

$("loginBtn").addEventListener("click", login);

$("logoutBtn").addEventListener("click", logout);

$("itemForm").addEventListener("submit", submitForm);

$("closeModal").addEventListener("click", closeForm);

$("cancelModal").addEventListener("click", closeForm);

$("modalBackdrop").addEventListener("click", closeForm);

$("menuBtn").addEventListener("click", () => {
  $("sidebar").classList.toggle("open");
});

$("topAddBtn").addEventListener("click", () => {
  openForm("tasks");
});

$("navigation").addEventListener("click", event => {
  const button = event.target.closest("[data-page]");

  if (button) {
    navigate(button.dataset.page);
  }
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeForm();
  }
});


/* =====================================
   INITIALIZE APPLICATION
===================================== */

const {
  data: { session },
  error: sessionError
} = await supabase.auth.getSession();

if (sessionError) {
  console.error(sessionError);
  $("authError").textContent = sessionError.message;
}

if (session?.user) {
  showUser(session.user);
} else {
  showLoggedOut();
}

supabase.auth.onAuthStateChange((event, session) => {
  if (session?.user && event !== "TOKEN_REFRESHED") {
    showUser(session.user);
  }

  if (event === "SIGNED_OUT") {
    showLoggedOut();
  }
});