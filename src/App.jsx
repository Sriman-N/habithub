import React, { useState, useEffect, useMemo, useRef } from "react";
import { Capacitor } from "@capacitor/core";
import {
  Settings, Plus, BarChart2, Check, X, Grid3x3, ListChecks, List,
  Activity, BookOpen, Dumbbell, Droplet, Moon, Coffee, Heart, Brain,
  Music, Code, Pencil, Camera, Bike, Apple, Cigarette, PiggyBank,
  Trash2, ChevronDown, Flame, Bell, Archive, ArchiveRestore, Download,
  Upload, Target, Tag, Copy as CopyIcon, Info,
} from "lucide-react";

/* Local notifications: imported lazily & guarded so the browser preview never breaks. */
let LocalNotifications = null;
async function getLN() {
  if (LocalNotifications) return LocalNotifications;
  try {
    const mod = await import("@capacitor/local-notifications");
    LocalNotifications = mod.LocalNotifications;
  } catch (e) {
    LocalNotifications = null;
  }
  return LocalNotifications;
}
const isNative = () => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
};

/* ---------- constants ---------- */

const COLORS = [
  "#F0655F", "#F0913E", "#F4B740", "#F5CE28", "#A4D93B", "#4CC85E", "#3ECf8E",
  "#34D0B4", "#2FC1DE", "#3AA0F0", "#5B8DEF", "#6C6CF0", "#9D6CF0", "#B77BF0",
  "#C864F0", "#EE72C8", "#F0657F", "#8FA3B8", "#9AA6B2", "#A9AAAE", "#B4B0A4",
];

const ICONS = {
  activity: Activity, book: BookOpen, dumbbell: Dumbbell, water: Droplet,
  moon: Moon, coffee: Coffee, heart: Heart, brain: Brain, music: Music,
  code: Code, write: Pencil, camera: Camera, bike: Bike, apple: Apple,
  quit: Cigarette, save: PiggyBank,
};
const ICON_KEYS = Object.keys(ICONS);

const DAY_MS = 86400000;
const WEEKS_FULL = 20;
const WEEKS_CARD = 7;

/* ---------- date helpers ---------- */

const iso = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
const today = () => iso(new Date());
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

function buildWeeks(weekCount) {
  const now = startOfDay(new Date());
  const sunday = new Date(now.getTime() - now.getDay() * DAY_MS);
  const cols = [];
  for (let w = weekCount - 1; w >= 0; w--) {
    const col = [];
    const colStart = new Date(sunday.getTime() - w * 7 * DAY_MS);
    for (let d = 0; d < 7; d++) {
      const day = new Date(colStart.getTime() + d * DAY_MS);
      col.push({ key: iso(day), future: day.getTime() > now.getTime() });
    }
    cols.push(col);
  }
  return cols;
}

// completions in the current week (Sunday..today inclusive)
function weekCount(doneSet) {
  const now = startOfDay(new Date());
  const sunday = new Date(now.getTime() - now.getDay() * DAY_MS);
  let n = 0;
  for (let t = sunday.getTime(); t <= now.getTime(); t += DAY_MS) {
    if (doneSet.has(iso(t))) n++;
  }
  return n;
}

function computeStreak(done) {
  let n = 0;
  let cur = startOfDay(new Date());
  if (!done.has(iso(cur))) cur = new Date(cur.getTime() - DAY_MS);
  while (done.has(iso(cur))) { n++; cur = new Date(cur.getTime() - DAY_MS); }
  return n;
}
function bestStreak(dates) {
  const set = new Set(dates);
  let best = 0;
  for (const d of dates) {
    // only start counting from the beginning of a run
    const prev = iso(new Date(startOfDay(d).getTime() - DAY_MS));
    if (set.has(prev)) continue;
    let n = 0, cur = startOfDay(d);
    while (set.has(iso(cur))) { n++; cur = new Date(cur.getTime() + DAY_MS); }
    if (n > best) best = n;
  }
  return best;
}

/* ---------- persistence ---------- */

const STORE_KEY = "habitkit:v1";

const DEFAULT_SETTINGS = {
  showStreaks: true,
  showGoals: true,
  showLabels: true,
  compactDays: 5,
  compactShowNames: true,
};

function normalizeHabit(h) {
  return {
    id: h.id,
    name: h.name || "",
    desc: h.desc || "",
    color: h.color || COLORS[0],
    icon: h.icon || "activity",
    category: h.category || "",
    goal: typeof h.goal === "number" ? h.goal : 0,
    reminders: Array.isArray(h.reminders) ? h.reminders.slice(0, 3) : [],
    archived: !!h.archived,
  };
}
function normalizeState(s) {
  if (!s || !Array.isArray(s.habits)) return null;
  return {
    habits: s.habits.map(normalizeHabit),
    done: s.done || {},
    settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) },
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return normalizeState(JSON.parse(raw));
  } catch (e) { /* ignore */ }
  return null;
}
function saveState(state) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch (e) { console.error("save failed", e); }
}

const seed = () => ({
  habits: [
    normalizeHabit({ id: "h1", name: "Study", color: "#9AA6B2", icon: "activity", goal: 5 }),
    normalizeHabit({ id: "h2", name: "Workout", color: "#8FA3B8", icon: "dumbbell", goal: 3, category: "Health" }),
    normalizeHabit({ id: "h3", name: "Read", color: "#F0655F", icon: "book", category: "Mind" }),
  ],
  done: { h1: [], h2: [], h3: [] },
  settings: { ...DEFAULT_SETTINGS },
});

/* ---------- color utils ---------- */

const withAlpha = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/* ---------- reminders (native only) ---------- */

async function rescheduleReminders(habits) {
  if (!isNative()) return;
  const LN = await getLN();
  if (!LN) return;
  try {
    const perm = await LN.requestPermissions();
    if (perm.display !== "granted") return;
    const pending = await LN.getPending();
    if (pending.notifications?.length) {
      await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }
    const list = [];
    habits.filter((h) => !h.archived).forEach((h, hi) => {
      (h.reminders || []).forEach((time, ri) => {
        const [hour, minute] = time.split(":").map(Number);
        list.push({
          id: hi * 10 + ri + 1,
          title: h.name || "Habit",
          body: "Time to check in on your habit.",
          schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true },
        });
      });
    });
    if (list.length) await LN.schedule({ notifications: list });
  } catch (e) {
    console.warn("reminder scheduling skipped:", e);
  }
}

/* =====================================================================
   App
===================================================================== */

export default function App() {
  const [state, setState] = useState(null);
  const [view, setView] = useState("grid");
  const [editor, setEditor] = useState(null);
  const [sheet, setSheet] = useState(null); // 'settings' | 'stats' | null
  const loaded = useRef(false);

  useEffect(() => { setState(loadState() || seed()); loaded.current = true; }, []);
  useEffect(() => { if (loaded.current && state) saveState(state); }, [state]);
  // reschedule only when the habits array itself changes (not on daily toggles)
  useEffect(() => { if (state) rescheduleReminders(state.habits); }, [state?.habits]);

  const doneSets = useMemo(() => {
    const m = {};
    if (state) for (const h of state.habits) m[h.id] = new Set(state.done[h.id] || []);
    return m;
  }, [state]);

  const setSettings = (patch) =>
    setState((s) => ({ ...s, settings: { ...s.settings, ...patch } }));

  const toggleToday = (habitId) => {
    const key = today();
    setState((s) => {
      const list = new Set(s.done[habitId] || []);
      list.has(key) ? list.delete(key) : list.add(key);
      return { ...s, done: { ...s.done, [habitId]: [...list] } };
    });
  };

  const saveHabit = (habit) => {
    setState((s) => {
      if (s.habits.some((h) => h.id === habit.id))
        return { ...s, habits: s.habits.map((h) => (h.id === habit.id ? habit : h)) };
      return { ...s, habits: [...s.habits, habit], done: { ...s.done, [habit.id]: [] } };
    });
    setEditor(null);
  };
  const removeHabit = (id) => {
    setState((s) => {
      const done = { ...s.done }; delete done[id];
      return { ...s, habits: s.habits.filter((h) => h.id !== id), done };
    });
    setEditor(null);
  };
  const setArchived = (id, archived) => {
    setState((s) => ({ ...s, habits: s.habits.map((h) => (h.id === id ? { ...h, archived } : h)) }));
    setEditor(null);
  };
  const replaceState = (next) => { const n = normalizeState(next); if (n) setState(n); };

  if (!state) {
    return <div style={{ ...page, display: "flex", alignItems: "center", justifyContent: "center" }}><Activity size={28} color="#555" /></div>;
  }

  const active = state.habits.filter((h) => !h.archived);
  const S = state.settings;

  return (
    <div style={page}>
      <div style={shell}>
        <Header
          onSettings={() => setSheet("settings")}
          onStats={() => setSheet("stats")}
          onAdd={() => setEditor(newHabit())}
        />

        <div style={{ flex: 1, overflowY: "auto", padding: "4px 16px 110px" }}>
          {active.length === 0 && <Empty onAdd={() => setEditor(newHabit())} />}

          {view === "grid" && active.map((h) => (
            <FullCard key={h.id} habit={h} done={doneSets[h.id]} settings={S}
              onCheck={() => toggleToday(h.id)} onEdit={() => setEditor(h)} />
          ))}

          {view === "card" && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 8 }}>
              {active.map((h) => (
                <MiniCard key={h.id} habit={h} done={doneSets[h.id]} settings={S}
                  onCheck={() => toggleToday(h.id)} onEdit={() => setEditor(h)} />
              ))}
            </div>
          )}

          {view === "compact" && (
            <CompactList habits={active} doneSets={doneSets} settings={S} onCheck={toggleToday} />
          )}
        </div>

        <ViewSwitcher view={view} setView={setView} />
      </div>

      {editor && (
        <HabitEditor
          initial={editor}
          onClose={() => setEditor(null)}
          onSave={saveHabit}
          onDelete={editor._new ? null : () => removeHabit(editor.id)}
          onArchive={editor._new ? null : () => setArchived(editor.id, true)}
        />
      )}
      {sheet === "settings" && (
        <SettingsSheet
          state={state} settings={S}
          onClose={() => setSheet(null)}
          onChange={setSettings}
          onRestore={(id) => setArchived(id, false)}
          onReplaceState={replaceState}
        />
      )}
      {sheet === "stats" && (
        <StatsSheet habits={active} doneSets={doneSets} onClose={() => setSheet(null)} />
      )}
    </div>
  );
}

function newHabit() {
  return {
    id: "h" + Math.random().toString(36).slice(2, 8),
    name: "", desc: "", color: COLORS[Math.floor(Math.random() * COLORS.length)],
    icon: "activity", category: "", goal: 0, reminders: [], archived: false, _new: true,
  };
}

/* =====================================================================
   Header
===================================================================== */

function Header({ onSettings, onStats, onAdd }) {
  return (
    <div style={{ display: "flex", alignItems: "center", padding: "10px 16px", paddingTop: "calc(14px + env(safe-area-inset-top))" }}>
      <IconBtn onClick={onSettings}><Settings size={22} color="#e6e6e6" /></IconBtn>
      <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: -0.5, marginLeft: 10 }}>
        <span style={{ color: "#fff" }}>Habit</span><span style={{ color: "#9D6CF0" }}>Kit</span>
      </div>
      <div style={{ flex: 1 }} />
      <IconBtn onClick={onStats}><BarChart2 size={22} color="#e6e6e6" /></IconBtn>
      <div style={{ marginLeft: 6 }}>
        <button onClick={onAdd} style={addBtn} aria-label="Add habit"><Plus size={22} color="#fff" /></button>
      </div>
    </div>
  );
}
const IconBtn = ({ children, onClick }) => (
  <button onClick={onClick} style={{ background: "none", border: "none", padding: 6, cursor: "pointer", display: "grid", placeItems: "center" }}>{children}</button>
);

/* =====================================================================
   Shared visual pieces
===================================================================== */

function HabitIcon({ name, color, size }) {
  const Cmp = ICONS[name] || Activity;
  return <Cmp size={size} color={color} strokeWidth={2.4} />;
}

// read-only heatmap — completion happens through the check control only
function Heatmap({ weeks, done, color, gap = 4 }) {
  return (
    <div style={{ display: "flex", gap, marginTop: 14, overflow: "hidden" }}>
      {weeks.map((col, i) => (
        <div key={i} style={{ display: "flex", flexDirection: "column", gap, flex: 1 }}>
          {col.map((d) => {
            const on = done.has(d.key);
            return (
              <div key={d.key} style={{
                aspectRatio: "1 / 1", width: "100%", borderRadius: 4,
                background: d.future ? "transparent" : on ? color : withAlpha(color, 0.08),
              }} />
            );
          })}
        </div>
      ))}
    </div>
  );
}

function CheckButton({ color, active, onClick }) {
  return (
    <button onClick={onClick} style={{
      width: 62, height: 62, borderRadius: 16, border: "none", cursor: "pointer",
      display: "grid", placeItems: "center",
      background: active ? color : withAlpha(color, 0.1), transition: "background 140ms",
    }} aria-label="Mark today done">
      <Check size={26} strokeWidth={3} color={active ? "#101012" : withAlpha(color, 0.8)} />
    </button>
  );
}

function GoalBar({ done, goal, color }) {
  const n = weekCount(done);
  const pct = Math.min(1, n / goal);
  const met = n >= goal;
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#8a8a90", marginBottom: 4 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><Target size={12} /> Weekly goal</span>
        <span style={{ color: met ? color : "#8a8a90", fontWeight: 600 }}>{n}/{goal}</span>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: withAlpha(color, 0.12), overflow: "hidden" }}>
        <div style={{ width: `${pct * 100}%`, height: "100%", background: color, transition: "width 200ms" }} />
      </div>
    </div>
  );
}

function CategoryChip({ text, color }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, color: withAlpha(color, 0.95),
      background: withAlpha(color, 0.12), padding: "2px 8px", borderRadius: 8 }}>
      <Tag size={11} /> {text}
    </span>
  );
}

/* =====================================================================
   Grid view card
===================================================================== */

function FullCard({ habit, done, settings, onCheck, onEdit }) {
  const weeks = useMemo(() => buildWeeks(WEEKS_FULL), []);
  const todayDone = done.has(today());
  const streak = computeStreak(done);

  return (
    <div style={{ ...cardBase, background: withAlpha(habit.color, 0.05), borderColor: withAlpha(habit.color, 0.12) }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button onClick={onEdit} style={{ ...iconSquare, background: withAlpha(habit.color, 0.14) }}>
          <HabitIcon name={habit.icon} color="#fff" size={22} />
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 19, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {habit.name || "Untitled"}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 3, flexWrap: "wrap" }}>
            {settings.showStreaks && streak > 0 && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12.5, color: withAlpha(habit.color, 0.95) }}>
                <Flame size={13} /> {streak} day{streak > 1 ? "s" : ""}
              </span>
            )}
            {settings.showLabels && habit.category && <CategoryChip text={habit.category} color={habit.color} />}
            {habit.reminders?.length > 0 && <Bell size={13} color="#7a7a80" />}
          </div>
        </div>
        <CheckButton color={habit.color} active={todayDone} onClick={onCheck} />
      </div>

      {settings.showGoals && habit.goal > 0 && <GoalBar done={done} goal={habit.goal} color={habit.color} />}
      <Heatmap weeks={weeks} done={done} color={habit.color} gap={4} />
    </div>
  );
}

/* =====================================================================
   Card view (mini)
===================================================================== */

function MiniCard({ habit, done, settings, onCheck, onEdit }) {
  const weeks = useMemo(() => buildWeeks(WEEKS_CARD), []);
  const todayDone = done.has(today());
  const monthLabel = new Date().toLocaleString("en-US", { month: "short", year: "numeric" });

  return (
    <div style={{ ...cardBase, flex: "1 1 44%", minWidth: 150, padding: 14, background: withAlpha(habit.color, 0.05), borderColor: withAlpha(habit.color, 0.12) }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <button onClick={onCheck} style={{ ...iconSquare, width: 44, height: 44, background: todayDone ? habit.color : withAlpha(habit.color, 0.14) }} aria-label="Mark today done">
          {todayDone ? <Check size={22} strokeWidth={3} color="#101012" /> : <HabitIcon name={habit.icon} color="#fff" size={20} />}
        </button>
        <button onClick={onEdit} style={{ flex: 1, minWidth: 0, background: "none", border: "none", textAlign: "left", cursor: "pointer", padding: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{habit.name || "Untitled"}</div>
          <div style={{ fontSize: 12.5, color: "#7a7a80" }}>{monthLabel}</div>
        </button>
      </div>
      {settings.showLabels && habit.category && <div style={{ marginTop: 8 }}><CategoryChip text={habit.category} color={habit.color} /></div>}
      {settings.showGoals && habit.goal > 0 && <GoalBar done={done} goal={habit.goal} color={habit.color} />}
      <Heatmap weeks={weeks} done={done} color={habit.color} gap={3} />
    </div>
  );
}

/* =====================================================================
   Compact list — only today's cell is interactive
===================================================================== */

function CompactList({ habits, doneSets, settings, onCheck }) {
  const nDays = settings.compactDays;
  const days = useMemo(() => {
    const now = startOfDay(new Date());
    return Array.from({ length: nDays }, (_, i) => new Date(now.getTime() - (nDays - 1 - i) * DAY_MS));
  }, [nDays]);
  const cell = nDays > 14 ? 26 : nDays > 7 ? 34 : 44;

  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: "flex", alignItems: "flex-end", marginBottom: 8 }}>
        <div style={{ ...chip, marginRight: "auto" }}>Last {nDays} days</div>
        <div style={{ display: "flex", gap: 6 }}>
          {days.map((d) => {
            const isToday = iso(d) === today();
            return (
              <div key={iso(d)} style={{ width: cell, textAlign: "center" }}>
                <div style={{ fontSize: 12, color: isToday ? "#fff" : "#8a8a90", fontWeight: isToday ? 700 : 500 }}>
                  {d.toLocaleString("en-US", { weekday: "short" }).slice(0, 2)}
                </div>
                <div style={{ fontSize: 13, color: isToday ? "#fff" : "#8a8a90", fontWeight: isToday ? 700 : 500 }}>{d.getDate()}</div>
              </div>
            );
          })}
        </div>
      </div>

      {habits.map((h) => (
        <div key={h.id} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, padding: 8,
          borderRadius: 14, background: withAlpha(h.color, 0.05), border: `1px solid ${withAlpha(h.color, 0.12)}` }}>
          <div style={{ ...iconSquare, width: 46, height: 46, background: withAlpha(h.color, 0.14), flexShrink: 0 }}>
            <HabitIcon name={h.icon} color="#fff" size={20} />
          </div>
          {settings.compactShowNames && (
            <div style={{ flex: 1, minWidth: 0, background: withAlpha(h.color, 0.06), borderRadius: 12, padding: "13px 14px",
              fontSize: 16, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {h.name || "Untitled"}
            </div>
          )}
          {!settings.compactShowNames && <div style={{ flex: 1 }} />}
          <div style={{ display: "flex", gap: 6 }}>
            {days.map((d) => {
              const key = iso(d);
              const on = doneSets[h.id].has(key);
              const isToday = key === today();
              return isToday ? (
                <button key={key} onClick={() => onCheck(h.id)} aria-label="Mark today done"
                  style={{ width: cell, height: cell, borderRadius: 12, border: `2px solid ${withAlpha(h.color, 0.6)}`,
                    cursor: "pointer", background: on ? h.color : withAlpha(h.color, 0.08), transition: "background 120ms",
                    display: "grid", placeItems: "center" }}>
                  {on && <Check size={cell > 30 ? 20 : 14} strokeWidth={3} color="#101012" />}
                </button>
              ) : (
                <div key={key} style={{ width: cell, height: cell, borderRadius: 12,
                  background: on ? h.color : withAlpha(h.color, 0.08) }} />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/* =====================================================================
   View switcher
===================================================================== */

function ViewSwitcher({ view, setView }) {
  const items = [{ id: "grid", Icon: Grid3x3 }, { id: "compact", Icon: ListChecks }, { id: "card", Icon: List }];
  return (
    <div style={{ position: "absolute", bottom: "calc(18px + env(safe-area-inset-bottom))", left: 0, right: 0, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <div style={{ display: "flex", gap: 4, padding: 6, borderRadius: 30, background: "#141416", border: "1px solid #232327", pointerEvents: "auto" }}>
        {items.map(({ id, Icon }) => {
          const on = view === id;
          return (
            <button key={id} onClick={() => setView(id)} style={{ width: 58, height: 44, borderRadius: 22, border: "none",
              cursor: "pointer", display: "grid", placeItems: "center", background: on ? "#9D6CF0" : "transparent" }}>
              <Icon size={22} color={on ? "#fff" : "#7a7a80"} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* =====================================================================
   Habit editor
===================================================================== */

function HabitEditor({ initial, onClose, onSave, onDelete, onArchive }) {
  const [name, setName] = useState(initial.name);
  const [desc, setDesc] = useState(initial.desc);
  const [color, setColor] = useState(initial.color);
  const [icon, setIcon] = useState(initial.icon);
  const [category, setCategory] = useState(initial.category);
  const [goal, setGoal] = useState(initial.goal || 0);
  const [reminders, setReminders] = useState(initial.reminders || []);
  const [advanced, setAdvanced] = useState(false);

  const submit = () => onSave({
    id: initial.id, name: name.trim() || "Untitled", desc: desc.trim(), color, icon,
    category: category.trim(), goal: Number(goal) || 0, reminders, archived: !!initial.archived,
  });

  const addReminder = () => { if (reminders.length < 3) setReminders([...reminders, "08:00"]); };
  const setReminder = (i, v) => setReminders(reminders.map((r, j) => (j === i ? v : r)));
  const delReminder = (i) => setReminders(reminders.filter((_, j) => j !== i));

  return (
    <Sheet onClose={onClose}>
      <div style={{ display: "flex", alignItems: "center", padding: "18px 16px 6px" }}>
        <IconBtn onClick={onClose}><X size={26} color="#e6e6e6" /></IconBtn>
        <div style={{ fontSize: 24, fontWeight: 700, marginLeft: 8 }}>{initial._new ? "New Habit" : "Edit Habit"}</div>
      </div>

      <div style={{ overflowY: "auto", padding: "8px 20px 20px" }}>
        <div style={{ display: "grid", placeItems: "center", margin: "10px 0 20px" }}>
          <div style={{ width: 92, height: 92, borderRadius: "50%", background: withAlpha(color, 0.14), display: "grid", placeItems: "center", marginBottom: 16 }}>
            <HabitIcon name={icon} color={color} size={40} />
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
            {ICON_KEYS.map((k) => (
              <button key={k} onClick={() => setIcon(k)} style={{ width: 46, height: 46, borderRadius: 12, cursor: "pointer",
                border: icon === k ? `2px solid ${color}` : "1px solid #2a2a2e", background: icon === k ? withAlpha(color, 0.14) : "#161618",
                display: "grid", placeItems: "center" }}>
                <HabitIcon name={k} color={icon === k ? "#fff" : "#8a8a90"} size={20} />
              </button>
            ))}
          </div>
        </div>

        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Meditate" style={inputStyle} maxLength={40} /></Field>
        <Field label="Description"><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Optional" style={inputStyle} maxLength={80} /></Field>

        <div style={{ fontSize: 15, color: "#c8c8cc", margin: "18px 0 12px" }}>Color</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 12 }}>
          {COLORS.map((c) => (
            <button key={c} onClick={() => setColor(c)} style={{ aspectRatio: "1 / 1", borderRadius: 12, background: c, border: "none",
              cursor: "pointer", display: "grid", placeItems: "center" }}>
              {color === c && <div style={{ width: 16, height: 16, borderRadius: 5, background: "#101012" }} />}
            </button>
          ))}
        </div>

        <button onClick={() => setAdvanced((a) => !a)} style={advBtn}>
          Advanced Options <ChevronDown size={16} style={{ transform: advanced ? "rotate(180deg)" : "none", transition: "transform 150ms" }} />
        </button>

        {advanced && (
          <div>
            <Field label="Category / label"><input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Health" style={inputStyle} maxLength={24} /></Field>

            <Field label="Weekly goal (times per week)">
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {[0, 1, 2, 3, 4, 5, 6, 7].map((g) => (
                  <button key={g} onClick={() => setGoal(g)} style={{ flex: "1 0 auto", minWidth: 40, padding: "10px 0", borderRadius: 10, cursor: "pointer",
                    border: goal === g ? `2px solid ${color}` : "1px solid #2a2a2e", background: goal === g ? withAlpha(color, 0.14) : "#161618",
                    color: goal === g ? "#fff" : "#8a8a90", fontSize: 15, fontWeight: 600 }}>
                    {g === 0 ? "Off" : g}
                  </button>
                ))}
              </div>
            </Field>

            <div style={{ fontSize: 15, color: "#c8c8cc", margin: "18px 0 8px", display: "flex", alignItems: "center", gap: 6 }}>
              <Bell size={15} /> Reminders <span style={{ color: "#6a6a70", fontSize: 13 }}>(up to 3)</span>
            </div>
            {reminders.map((r, i) => (
              <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "center" }}>
                <input type="time" value={r} onChange={(e) => setReminder(i, e.target.value)} style={{ ...inputStyle, flex: 1 }} />
                <button onClick={() => delReminder(i)} style={{ ...iconSquare, width: 44, height: 44, background: withAlpha("#F0655F", 0.12) }}>
                  <Trash2 size={18} color="#F0655F" />
                </button>
              </div>
            ))}
            {reminders.length < 3 && (
              <button onClick={addReminder} style={{ ...ghostBtn, marginTop: 2 }}><Plus size={17} /> Add reminder</button>
            )}
            <div style={{ fontSize: 12.5, color: "#6a6a70", marginTop: 6 }}>
              Reminders fire in the installed app after you allow notifications.
            </div>

            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              {onArchive && (
                <button onClick={onArchive} style={{ ...ghostBtn, flex: 1, justifyContent: "center", color: "#F4B740", borderColor: withAlpha("#F4B740", 0.3), background: withAlpha("#F4B740", 0.1) }}>
                  <Archive size={17} /> Archive
                </button>
              )}
              {onDelete && (
                <button onClick={onDelete} style={{ ...ghostBtn, flex: 1, justifyContent: "center", color: "#F0655F", borderColor: withAlpha("#F0655F", 0.3), background: withAlpha("#F0655F", 0.12) }}>
                  <Trash2 size={17} /> Delete
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div style={{ padding: "8px 20px 26px" }}><button onClick={submit} style={saveBtn}>Save</button></div>
    </Sheet>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ fontSize: 15, color: "#c8c8cc", marginBottom: 8 }}>{label}</div>
      {children}
    </div>
  );
}

/* =====================================================================
   Settings sheet
===================================================================== */

function SettingsSheet({ state, settings, onClose, onChange, onRestore, onReplaceState }) {
  const archived = state.habits.filter((h) => h.archived);
  const [importText, setImportText] = useState("");
  const [importMsg, setImportMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const backup = useMemo(() => JSON.stringify(state, null, 2), [state]);

  const copyBackup = async () => {
    try { await navigator.clipboard.writeText(backup); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { setImportMsg("Copy not available — select the text manually."); }
  };
  const downloadBackup = () => {
    try {
      const blob = new Blob([backup], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `habitkit-backup-${today()}.json`;
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch { /* fallback is copy */ }
  };
  const applyImport = () => {
    try {
      const parsed = JSON.parse(importText);
      if (!parsed.habits) throw new Error("no habits");
      onReplaceState(parsed); setImportMsg("Backup restored."); setImportText("");
    } catch { setImportMsg("That doesn't look like a valid backup."); }
  };
  const onFile = (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImportText(String(reader.result || ""));
    reader.readAsText(file);
  };

  return (
    <Sheet onClose={onClose}>
      <div style={{ display: "flex", alignItems: "center", padding: "18px 16px 6px" }}>
        <IconBtn onClick={onClose}><X size={26} color="#e6e6e6" /></IconBtn>
        <div style={{ fontSize: 24, fontWeight: 700, marginLeft: 8 }}>Settings</div>
      </div>

      <div style={{ overflowY: "auto", padding: "8px 20px 28px" }}>
        <SectionTitle>Dashboard</SectionTitle>
        <Toggle label="Show streaks" on={settings.showStreaks} onClick={() => onChange({ showStreaks: !settings.showStreaks })} />
        <Toggle label="Show weekly goals" on={settings.showGoals} onClick={() => onChange({ showGoals: !settings.showGoals })} />
        <Toggle label="Show labels & categories" on={settings.showLabels} onClick={() => onChange({ showLabels: !settings.showLabels })} />

        <SectionTitle>Compact list</SectionTitle>
        <div style={{ fontSize: 14, color: "#8a8a90", marginBottom: 8 }}>Days to display</div>
        <div style={{ display: "flex", gap: 8 }}>
          {[5, 7, 14, 30].map((n) => (
            <button key={n} onClick={() => onChange({ compactDays: n })} style={{ flex: 1, padding: "12px 0", borderRadius: 10, cursor: "pointer",
              border: settings.compactDays === n ? "2px solid #9D6CF0" : "1px solid #2a2a2e",
              background: settings.compactDays === n ? withAlpha("#9D6CF0", 0.16) : "#161618", color: "#fff", fontSize: 15, fontWeight: 600 }}>
              {n}
            </button>
          ))}
        </div>
        <div style={{ marginTop: 12 }}>
          <Toggle label="Show habit names" on={settings.compactShowNames} onClick={() => onChange({ compactShowNames: !settings.compactShowNames })} />
        </div>

        <SectionTitle>Archived habits</SectionTitle>
        {archived.length === 0 && <div style={{ fontSize: 14, color: "#6a6a70" }}>Nothing archived. Archive a habit from its edit screen to pause it.</div>}
        {archived.map((h) => (
          <div key={h.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0" }}>
            <div style={{ ...iconSquare, width: 40, height: 40, background: withAlpha(h.color, 0.14) }}><HabitIcon name={h.icon} color="#fff" size={18} /></div>
            <div style={{ flex: 1, fontSize: 16, color: "#fff" }}>{h.name}</div>
            <button onClick={() => onRestore(h.id)} style={{ ...ghostBtn, padding: "8px 14px" }}><ArchiveRestore size={16} /> Restore</button>
          </div>
        ))}

        <SectionTitle>Backup</SectionTitle>
        <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
          <button onClick={copyBackup} style={{ ...ghostBtn, flex: 1, justifyContent: "center" }}>
            {copied ? <><Check size={16} /> Copied</> : <><CopyIcon size={16} /> Copy backup</>}
          </button>
          <button onClick={downloadBackup} style={{ ...ghostBtn, flex: 1, justifyContent: "center" }}><Download size={16} /> Download</button>
        </div>
        <textarea readOnly value={backup} style={{ ...inputStyle, height: 90, fontFamily: "monospace", fontSize: 12, resize: "none", color: "#8a8a90" }} />

        <div style={{ fontSize: 14, color: "#c8c8cc", margin: "18px 0 8px", display: "flex", alignItems: "center", gap: 6 }}><Upload size={15} /> Restore from backup</div>
        <input type="file" accept="application/json,.json" onChange={onFile} style={{ fontSize: 13, color: "#8a8a90", marginBottom: 8 }} />
        <textarea value={importText} onChange={(e) => setImportText(e.target.value)} placeholder="…or paste backup text here"
          style={{ ...inputStyle, height: 80, fontFamily: "monospace", fontSize: 12, resize: "none" }} />
        <button onClick={applyImport} disabled={!importText.trim()} style={{ ...ghostBtn, marginTop: 8, opacity: importText.trim() ? 1 : 0.4, justifyContent: "center", width: "100%" }}>
          Restore this backup
        </button>
        {importMsg && <div style={{ fontSize: 13, color: "#9D6CF0", marginTop: 8 }}>{importMsg}</div>}

        <SectionTitle>About</SectionTitle>
        <div style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13.5, color: "#8a8a90", lineHeight: 1.5 }}>
          <Info size={15} style={{ marginTop: 2, flexShrink: 0 }} />
          <span>Habits are unlimited and stored on your device. Reminders work in the installed app once you allow notifications. Home-screen widgets aren't available yet — they need native Android support.</span>
        </div>
      </div>
    </Sheet>
  );
}

function SectionTitle({ children }) {
  return <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase", color: "#6a6a70", margin: "22px 0 12px" }}>{children}</div>;
}
function Toggle({ label, on, onClick }) {
  return (
    <button onClick={onClick} style={{ display: "flex", alignItems: "center", width: "100%", background: "none", border: "none",
      cursor: "pointer", padding: "8px 0", color: "#fff", fontSize: 16 }}>
      <span style={{ flex: 1, textAlign: "left" }}>{label}</span>
      <span style={{ width: 46, height: 28, borderRadius: 14, background: on ? "#9D6CF0" : "#2a2a2e", position: "relative", transition: "background 150ms" }}>
        <span style={{ position: "absolute", top: 3, left: on ? 21 : 3, width: 22, height: 22, borderRadius: "50%", background: "#fff", transition: "left 150ms" }} />
      </span>
    </button>
  );
}

/* =====================================================================
   Stats sheet
===================================================================== */

function StatsSheet({ habits, doneSets, onClose }) {
  return (
    <Sheet onClose={onClose}>
      <div style={{ display: "flex", alignItems: "center", padding: "18px 16px 6px" }}>
        <IconBtn onClick={onClose}><X size={26} color="#e6e6e6" /></IconBtn>
        <div style={{ fontSize: 24, fontWeight: 700, marginLeft: 8 }}>Statistics</div>
      </div>
      <div style={{ overflowY: "auto", padding: "8px 20px 28px" }}>
        {habits.length === 0 && <div style={{ color: "#6a6a70", fontSize: 15 }}>No habits yet.</div>}
        {habits.map((h) => {
          const dates = [...doneSets[h.id]];
          const total = dates.length;
          const cur = computeStreak(doneSets[h.id]);
          const best = bestStreak(dates);
          const wk = weekCount(doneSets[h.id]);
          return (
            <div key={h.id} style={{ ...cardBase, marginTop: 12, padding: 16, background: withAlpha(h.color, 0.05), borderColor: withAlpha(h.color, 0.12) }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                <div style={{ ...iconSquare, width: 40, height: 40, background: withAlpha(h.color, 0.14) }}><HabitIcon name={h.icon} color="#fff" size={18} /></div>
                <div style={{ fontSize: 17, fontWeight: 600, color: "#fff" }}>{h.name}</div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                <Stat label="Total" value={total} color={h.color} />
                <Stat label="Streak" value={cur} color={h.color} />
                <Stat label="Best" value={best} color={h.color} />
                <Stat label="This wk" value={wk} color={h.color} />
              </div>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}
function Stat({ label, value, color }) {
  return (
    <div style={{ background: withAlpha(color, 0.08), borderRadius: 12, padding: "12px 6px", textAlign: "center" }}>
      <div style={{ fontSize: 22, fontWeight: 700, color: "#fff" }}>{value}</div>
      <div style={{ fontSize: 11.5, color: "#8a8a90", marginTop: 2 }}>{label}</div>
    </div>
  );
}

/* =====================================================================
   Shared: empty + sheet wrapper
===================================================================== */

function Empty({ onAdd }) {
  return (
    <div style={{ textAlign: "center", padding: "80px 24px", color: "#7a7a80" }}>
      <div style={{ fontSize: 17, color: "#c8c8cc", marginBottom: 6 }}>No habits yet</div>
      <div style={{ fontSize: 14, marginBottom: 20 }}>Start with one small thing you can do today.</div>
      <button onClick={onAdd} style={{ ...saveBtn, width: "auto", padding: "12px 24px", margin: "0 auto" }}>Add a habit</button>
    </div>
  );
}

function Sheet({ children, onClose }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "flex-end", zIndex: 50 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 440, margin: "0 auto", maxHeight: "94%", background: "#0d0d0f",
        borderTopLeftRadius: 22, borderTopRightRadius: 22, display: "flex", flexDirection: "column", borderTop: "1px solid #232327",
        paddingBottom: "env(safe-area-inset-bottom)" }}>
        {children}
      </div>
    </div>
  );
}

/* ---------- styles ---------- */

const page = { minHeight: "100vh", width: "100%", background: "#050506", display: "flex", justifyContent: "center",
  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", color: "#fff" };
const shell = { position: "relative", width: "100%", maxWidth: 440, minHeight: "100vh", background: "#050506",
  display: "flex", flexDirection: "column", overflow: "hidden" };
const cardBase = { borderRadius: 20, padding: 18, marginTop: 14, border: "1px solid" };
const iconSquare = { width: 56, height: 56, borderRadius: 14, border: "none", cursor: "pointer", display: "grid", placeItems: "center", flexShrink: 0 };
const addBtn = { width: 40, height: 40, borderRadius: "50%", border: "1.5px solid #4a4a50", background: "#161618", cursor: "pointer", display: "grid", placeItems: "center" };
const chip = { background: "#161618", border: "1px solid #232327", borderRadius: 12, padding: "10px 16px", fontSize: 15, color: "#e6e6e6", fontWeight: 500 };
const inputStyle = { width: "100%", boxSizing: "border-box", background: "#0a0a0c", border: "1px solid #26262a", borderRadius: 12, padding: "16px 14px", fontSize: 16, color: "#fff", outline: "none" };
const advBtn = { display: "flex", alignItems: "center", justifyContent: "center", gap: 6, width: "100%", background: "none", border: "none", color: "#9a9aa0", fontSize: 15, cursor: "pointer", padding: "22px 0 10px" };
const ghostBtn = { display: "inline-flex", alignItems: "center", gap: 8, background: "#161618", border: "1px solid #2c2c32", color: "#e6e6e6", fontSize: 15, fontWeight: 600, cursor: "pointer", padding: "12px 16px", borderRadius: 12 };
const saveBtn = { width: "100%", background: "#9D6CF0", border: "none", borderRadius: 16, padding: "18px 0", fontSize: 18, fontWeight: 700, color: "#fff", cursor: "pointer" };
