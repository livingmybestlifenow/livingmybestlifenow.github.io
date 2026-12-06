// First-run guide. Read-only except marking guideSeen. APP_NAME is the one place to rename the app later.
export const APP_NAME = "TripLog Beta";

export const STEPS = [
  {
    title: `Welcome to ${APP_NAME}`,
    body: "This phone keeps the log. Add a vehicle, pick a purpose, and log the odometer when you start and when you park.",
    primary: "Let's set up",
  },
  {
    title: "Add your vehicles",
    body: "Name each vehicle you drive. You can add another one later.",
    primary: "Set up my vehicles",
    jump: "vehicles",
    next: "Next",
  },
  {
    title: "Purposes and look",
    body: "Business purposes count in the deduction estimate. Pick a color that is easy to see.",
    primary: "Open Purposes",
    jump: "purposes",
    next: "Next",
  },
  {
    title: "Log a trip in seconds",
    body: "Fit the digits in the box, then check the number before it is saved.",
    primary: "Next",
  },
  {
    title: "Back up your log",
    body: "Save a backup on this phone. Nothing is uploaded. This phone is the only place the log lives.",
    primary: "Next",
    next: "Open Backup & restore",
    jump: "backup",
  },
  {
    id: "csv",
    title: "Importing a CSV",
    html: `<p>One row is one trip. The columns are date, start time, end time, vehicle, start odometer, end odometer, miles, purpose, and note. Header names aren't case-sensitive, and the columns can be in any order.</p>
<p>Every row needs a date, a vehicle, a purpose, and either both odometer readings or the miles.</p>
<p>If you have both readings, leave miles blank. TripLog works out the miles. Fill in miles only when you don't have the readings. A row with just one reading is flagged.</p>
<p>Dates look like 2026-12-01 or 12/1/2026. Future dates are turned away. Times are optional, 24-hour or AM/PM. When you enter both, the end has to be after the start.</p>
<p>A new vehicle name is added for you, up to 6 vehicles. Keep a vehicle name to 32 characters. A purpose name can be up to 40 characters.</p>
<p>A trip already in the log is skipped. You get a preview, including any problem rows, before anything is saved.</p>
<div class="guide-table-wrap"><table class="guide-table"><caption class="guide-caption">Example</caption><thead><tr><th>date</th><th>start time</th><th>end time</th><th>vehicle</th><th>start odometer</th><th>end odometer</th><th>miles</th><th>purpose</th><th>note</th></tr></thead><tbody><tr><td>2026-12-01</td><td>08:30</td><td>12:55</td><td>My car</td><td>48431</td><td>48484.6</td><td></td><td>Amazon</td><td>Route 4</td></tr><tr><td>2026-12-03</td><td>5:20 PM</td><td>8:05 PM</td><td>My car</td><td>48484.6</td><td>48512.3</td><td></td><td>DoorDash</td><td></td></tr><tr><td>2026-12-04</td><td></td><td></td><td>My car</td><td></td><td></td><td>13.7</td><td>Personal</td><td>Errands</td></tr></tbody></table></div>
<p>The same file is on More → Import CSV. Tap Download template.</p>`,
    primary: "Finish",
  },
];

const canDom = typeof document !== "undefined";
const root = canDom ? document.createElement("div") : null;
if (root) {
  root.className = "guide-root";
  root.hidden = true;
  document.body.appendChild(root);
}

let step = 1;
let depth = 0;
let sheetOpen = false;
let opener = null;
let chipStep = 0;
let pendingJump = "";

function mirrorSeen() {
  try { return localStorage.getItem("routebook-guide-seen") === "1"; } catch { return false; }
}
function markSeen() {
  if (typeof window.routebookMarkGuide === "function") window.routebookMarkGuide();
}
function tabNow() {
  const st = history.state && history.state.routebook;
  return st && (st.tab === "shifts" || st.tab === "summary" || st.tab === "more") ? st.tab : "home";
}
function art(n) {
  if (n === 1) return `<div class="guide-art" aria-hidden="true"><div class="guide-tabs"><span class="guide-tab">Home</span><span class="guide-tab">Shifts</span><span class="guide-tab">Summary</span><span class="guide-tab" data-on="1">More</span></div></div>`;
  if (n === 2) return `<div class="guide-art" aria-hidden="true"><div class="guide-field">Silver Camry</div><div class="guide-field">Work Van</div><div class="guide-row"><div class="guide-field" style="flex:1">Add a vehicle</div><span class="guide-fake bg-amber text-ink">Add</span></div></div>`;
  if (n === 3) return `<div class="guide-art" aria-hidden="true"><div class="guide-field">Amazon Flex · Business</div><div class="guide-field">DoorDash · Business</div><div class="guide-row"><span>Color</span><span class="guide-swatches"><i></i><i></i><i></i></span></div></div>`;
  if (n === 4) return `<div class="guide-art" aria-hidden="true"><div class="guide-digits">048271</div><span class="guide-fake">Light on</span><div class="guide-field" style="justify-content:space-between">Check this number <span class="guide-fake bg-amber text-ink">Looks right</span></div></div>`;
  if (n === 6) return `<div class="guide-art" aria-hidden="true"><div class="guide-field">2026-12-01 · Amazon</div><div class="guide-field">2026-12-03 · DoorDash</div><div class="guide-field">2026-12-04 · Personal · 13.7 mi</div></div>`;
  return `<div class="guide-art" aria-hidden="true"><div class="guide-field">Last backup: not yet</div><span class="guide-fake bg-amber text-ink">Save backup</span></div>`;
}
function render() {
  const item = STEPS[step - 1];
  const buttons = [`<button type="button" class="guide-cta bg-amber text-ink" data-act="primary">${item.primary}</button>`];
  if (item.next) buttons.push(`<button type="button" class="guide-cta guide-secondary" data-act="next">${item.next}</button>`);
  root.innerHTML = `<div class="guide-sheet" role="dialog" aria-modal="true" aria-labelledby="guide-title" data-testid="guide-sheet" tabindex="-1">
    <div class="guide-top">
      <button type="button" class="guide-text" data-testid="guide-back" data-act="back" ${step === 1 ? "hidden" : ""}>Back</button>
      <div class="guide-dots" aria-hidden="true">${STEPS.map((_, i) => `<span data-on="${i + 1 === step ? "1" : "0"}"></span>`).join("")}</div>
      <button type="button" class="guide-text" data-testid="guide-skip" data-act="skip">Skip</button>
    </div>
      <p class="guide-live" aria-live="polite" data-testid="guide-live">Step ${step} of ${STEPS.length}</p>
    <div class="guide-body">
      ${art(step)}
      <h2 id="guide-title">${item.title}</h2>
      ${item.html || `<p>${item.body}</p>`}
    </div>
    <div class="guide-actions">${buttons.join("")}</div>
  </div>`;
  const sheet = root.querySelector(".guide-sheet");
  sheet.addEventListener("keydown", onKey);
  sheet.addEventListener("click", onClick);
  sheet.focus();
}
function showChip() {
  let chip = root.querySelector(".guide-chip");
  if (!chip) {
    chip = document.createElement("div");
    chip.className = "guide-chip";
    chip.setAttribute("data-testid", "guide-chip");
    root.appendChild(chip);
  }
  chip.innerHTML = `<span>Guide: step ${chipStep} of ${STEPS.length}</span><button type="button" class="guide-go" data-testid="guide-continue">Continue</button><button type="button" class="guide-x" data-testid="guide-chip-x" aria-label="Dismiss guide">×</button>`;
  chip.querySelector("[data-testid=guide-continue]").onclick = () => open(chipStep);
  chip.querySelector("[data-testid=guide-chip-x]").onclick = () => { markSeen(); chip.remove(); if (!sheetOpen) root.hidden = true; };
  root.hidden = false;
}
function hideSheet(keepChip) {
  sheetOpen = false;
  const app = document.getElementById("root");
  if (app) { app.removeAttribute("inert"); app.removeAttribute("aria-hidden"); }
  root.querySelector(".guide-sheet")?.remove();
  if (!keepChip) root.querySelector(".guide-chip")?.remove();
  if (!root.querySelector(".guide-sheet") && !root.querySelector(".guide-chip")) root.hidden = true;
  if (opener && document.contains(opener)) opener.focus();
}
function push(next) {
  history.pushState({ routebook: { tab: tabNow(), overlay: "guide", step: next } }, "");
  depth += 1;
}
export function open(next) {
  const n = Math.min(STEPS.length, Math.max(1, Number(next) || 1));
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : opener;
  if (!sheetOpen) push(n);
  else if (n !== step) push(n);
  step = n;
  sheetOpen = true;
  root.hidden = false;
  const app = document.getElementById("root");
  if (app) { app.setAttribute("inert", ""); app.setAttribute("aria-hidden", "true"); }
  render();
  markSeen();
}
export function close() {
  const n = depth;
  depth = 0;
  hideSheet(false);
  if (n > 0) history.go(-n);
}
function finishJump() {
  const target = pendingJump;
  pendingJump = "";
  const land = () => {
    const card = document.querySelector(`[data-guide="${target}"]`);
    if (!card) return;
    card.scrollIntoView({ block: "start" });
    const heading = card.querySelector("h2");
    if (heading) { heading.tabIndex = -1; heading.focus(); }
  };
  window.addEventListener("routebook-screen", function once() {
    window.removeEventListener("routebook-screen", once);
    requestAnimationFrame(land);
  });
  window.dispatchEvent(new CustomEvent("routebook-go", { detail: "more" }));
  showChip();
}
function jump(which) {
  chipStep = step;
  markSeen();
  const n = depth;
  depth = 0;
  hideSheet(true);
  pendingJump = which;
  if (n > 0) history.go(-n);
  else finishJump();
}
function onClick(event) {
  const act = event.target && event.target.closest && event.target.closest("[data-act]");
  if (!act) return;
  const kind = act.getAttribute("data-act");
  const item = STEPS[step - 1];
  if (kind === "skip") close();
  else if (kind === "back") history.back();
  else if (kind === "primary") {
    if (item.jump && item.primary !== "Finish" && item.primary !== "Next" && item.primary !== "Let's set up") jump(item.jump);
    else if (step < STEPS.length && item.primary === "Next") { step += 1; push(step); render(); }
    else if (step < STEPS.length && item.primary !== "Finish") { step += 1; push(step); render(); }
    else close();
  } else if (kind === "next") {
    if (item.jump && item.next !== "Next") jump(item.jump);
    else { step += 1; push(step); render(); }
  }
}
function onKey(event) {
  if (event.key === "Escape") { event.preventDefault(); close(); return; }
  if (event.key !== "Tab") return;
  const nodes = [...root.querySelectorAll(".guide-sheet button")].filter((el) => !el.hidden);
  if (!nodes.length) return;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}
if (canDom) window.addEventListener("popstate", () => {
  if (pendingJump) { setTimeout(finishJump, 0); return; }
  const st = history.state && history.state.routebook;
  if (st && st.overlay === "guide") {
    if (depth > 0) depth -= 1;
    step = st.step || 1;
    if (!sheetOpen) {
      sheetOpen = true;
      root.hidden = false;
      const app = document.getElementById("root");
      if (app) { app.setAttribute("inert", ""); app.setAttribute("aria-hidden", "true"); }
    }
    render();
    return;
  }
  if (depth > 0) depth -= 1;
  if (sheetOpen) hideSheet(!!root.querySelector(".guide-chip"));
});
function consider(detail) {
  if (!detail || detail.guideSeen || mirrorSeen()) return;
  if (!detail.hasData) open(1);
}
if (canDom) {
  window.addEventListener("routebook-guide-ready", (event) => consider(event.detail));
  window.routebookGuide = {
    open,
    close,
    openCsv() {
      const index = STEPS.findIndex((item) => item.id === "csv");
      open(index + 1);
    },
  };
  consider(window.routebookGuideState);
}
