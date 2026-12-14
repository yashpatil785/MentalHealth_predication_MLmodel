import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  writeBatch,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

let app = null;
let auth = null;
let db = null;
let googleProvider = null;

async function initFirebase() {
  try {
    const res = await fetch('/firebase-applet-config.json');
    if (!res.ok) return false;
    const cfg = await res.json();
    app = initializeApp(cfg);
    auth = getAuth(app);
    db = getFirestore(app, cfg.firestoreDatabaseId);
    googleProvider = new GoogleAuthProvider();

    await testConnection();
    return true;
  } catch (err) {
    console.warn('Firebase initialization skipped:', err);
    return false;
  }
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// =========================================================
// APPLICATION STATE
// =========================================================
const state = {
  firebaseReady: false,
  authReady: false,
  user: null,
  hasProfileDoc: false,
  activeView: 'checkin',
  currentPayload: null,
  currentNote: '',
  currentAnalysis: null,
  simPayload: null,
  simTimer: null,
  benchmarkCohort: 'Undergraduate',
  benchmarkSnapshot: null,
  checkins: [],
  checkinsLoading: false,
  trendRange: '7',
  historyQuery: '',
  swRegistration: null,
  reminderIntervalId: null,
  reminderStatusOverride: '',
  reminderStatusTone: '',
  reminderOverrideTimer: null,
};

const GAUGE_ARC_LENGTH = 314;

// DOM refs
const navButtons = document.querySelectorAll('.nav-link[data-view]');
const viewPanels = document.querySelectorAll('.view-section[data-view-panel]');
const authActionBtn = document.getElementById('auth-action-btn');

const form = document.getElementById('predict-form');
const submitBtn = document.getElementById('submit-btn');
const loadSampleBtn = document.getElementById('load-sample-btn');
const prefillLastBtn = document.getElementById('prefill-last-btn');
const profileSyncHint = document.getElementById('profile-sync-hint');

const stateIdle = document.getElementById('state-idle');
const stateLoading = document.getElementById('state-loading');
const stateResult = document.getElementById('state-result');
const stateError = document.getElementById('state-error');

const scoreNumberEl = document.getElementById('score-number');
const scoreBandEl = document.getElementById('score-band');
const scorePercentileLine = document.getElementById('score-percentile-line');
const scoreContextEl = document.getElementById('score-context');
const gaugeFill = document.getElementById('gauge-fill');
const saveCheckinBtn = document.getElementById('save-checkin-btn');
const openInsightsBtn = document.getElementById('open-insights-btn');
const saveFeedbackEl = document.getElementById('save-feedback');
const resetBtn = document.getElementById('reset-btn');
const errorRetryBtn = document.getElementById('error-retry-btn');
const errorLabelEl = document.getElementById('error-label');
const errorCopyEl = document.getElementById('error-copy');

const segGroup = document.getElementById('stress_level_group');
const stressHiddenInput = document.getElementById('stress_level');
const noteInput = document.getElementById('checkin_note');

// Insights & Simulator refs
const insightsEmpty = document.getElementById('insights-empty');
const insightsPopulated = document.getElementById('insights-populated');
const explainBaseScore = document.getElementById('explain-base-score');
const driverListEl = document.getElementById('driver-list');
const recsGridEl = document.getElementById('recs-grid');

const simResetBtn = document.getElementById('sim-reset-btn');
const simScoreVal = document.getElementById('sim-score-value');
const simDeltaEl = document.getElementById('sim-delta');
const simBandText = document.getElementById('sim-band-text');
const simBarBase = document.getElementById('sim-bar-base');
const simBarProj = document.getElementById('sim-bar-proj');
const simCompareNote = document.getElementById('sim-compare-note');

const simSleep = document.getElementById('sim-sleep');
const simUsage = document.getElementById('sim-usage');
const simUnlocks = document.getElementById('sim-unlocks');
const simActivity = document.getElementById('sim-activity');
const simStudy = document.getElementById('sim-study');
const simStressGroup = document.getElementById('sim-stress-group');

const simSleepVal = document.getElementById('sim-sleep-val');
const simUsageVal = document.getElementById('sim-usage-val');
const simUnlocksVal = document.getElementById('sim-unlocks-val');
const simActivityVal = document.getElementById('sim-activity-val');
const simStudyVal = document.getElementById('sim-study-val');
const simStressVal = document.getElementById('sim-stress-val');

// Benchmarks refs
const benchmarkFilter = document.getElementById('benchmark-cohort-filter');
const bmPercentile = document.getElementById('bm-percentile');
const bmPercentileNote = document.getElementById('bm-percentile-note');
const bmCohortAvg = document.getElementById('bm-cohort-avg');
const bmCohortCount = document.getElementById('bm-cohort-count');
const bmTopAvg = document.getElementById('bm-top-avg');
const bmOverallAvg = document.getElementById('bm-overall-avg');
const benchmarkTableBody = document.getElementById('benchmark-table-body');

// Trends & History refs
const trendsSignedOut = document.getElementById('trends-signed-out');
const trendsLoading = document.getElementById('trends-loading');
const trendsEmpty = document.getElementById('trends-empty');
const trendsPopulated = document.getElementById('trends-populated');
const trendsSigninBtn = document.getElementById('trends-signin-btn');
const trendRangeFilter = document.getElementById('trend-range-filter');
const histCountEl = document.getElementById('hist-count');
const histAvgEl = document.getElementById('hist-avg');
const histDeltaEl = document.getElementById('hist-delta');
const histStreakEl = document.getElementById('hist-streak');
const trendSvg = document.getElementById('trend-svg');
const historySearchInput = document.getElementById('history-search');
const historyTableBody = document.getElementById('history-table-body');

// Support refs
const supportElevatedNotice = document.getElementById('support-elevated-notice');

// Reminder refs
const reminderToggleBtn = document.getElementById('reminder-toggle');
const reminderTimeInput = document.getElementById('reminder-time');
const reminderTestBtn = document.getElementById('reminder-test-btn');
const reminderStatusEl = document.getElementById('reminder-status');

// =========================================================
// UTILITIES & GAUGE
// =========================================================
function drawTicks() {
  document.querySelectorAll('.gauge-ticks').forEach((g) => {
    g.innerHTML = '';
    const cx = 120;
    const cy = 140;
    const rOuter = 100;
    const rInner = 90;
    for (let i = 0; i <= 10; i += 2) {
      const angle = Math.PI - (i / 10) * Math.PI;
      const x1 = cx + rOuter * Math.cos(angle);
      const y1 = cy - rOuter * Math.sin(angle);
      const x2 = cx + rInner * Math.cos(angle);
      const y2 = cy - rInner * Math.sin(angle);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', x1.toFixed(1));
      line.setAttribute('y1', y1.toFixed(1));
      line.setAttribute('x2', x2.toFixed(1));
      line.setAttribute('y2', y2.toFixed(1));
      g.appendChild(line);
    }
  });
}

function switchView(viewName) {
  state.activeView = viewName;
  navButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  viewPanels.forEach((panel) => {
    panel.hidden = panel.dataset.viewPanel !== viewName;
  });
  if (viewName === 'trends') {
    renderTrendsView();
  } else if (viewName === 'benchmarks') {
    loadBenchmarks(state.benchmarkCohort);
  }
}

function setStressSelection(value) {
  stressHiddenInput.value = value || '';
  segGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === value);
  });
  clearFieldError(stressHiddenInput);
}

function fieldWrapper(input) {
  return input.closest('.field');
}

function setFieldError(input, message) {
  const wrap = fieldWrapper(input);
  if (!wrap) return;
  wrap.classList.add('field-error');
  const msgEl = wrap.querySelector('.error-msg');
  if (msgEl) msgEl.textContent = message;
}

function clearFieldError(input) {
  const wrap = fieldWrapper(input);
  if (!wrap) return;
  wrap.classList.remove('field-error');
  const msgEl = wrap.querySelector('.error-msg');
  if (msgEl) msgEl.textContent = '';
}

function clearAllErrors() {
  form.querySelectorAll('.field').forEach((f) => f.classList.remove('field-error'));
  form.querySelectorAll('.error-msg').forEach((m) => (m.textContent = ''));
}

function validate(payload) {
  const errors = [];
  const numericChecks = [
    ['age', 10, 100],
    ['avg_daily_usage_hours', 0, 24],
    ['daily_unlocks', 0, 2000],
    ['study_hours', 0, 24],
    ['physical_activity_hours', 0, 24],
    ['sleep_hours_per_night', 0, 24],
  ];

  numericChecks.forEach(([key, min, max]) => {
    const input = document.getElementById(key);
    const val = payload[key];
    if (val === '' || val === null || Number.isNaN(val)) {
      errors.push([input, 'This field is required.']);
    } else if (val < min || val > max) {
      errors.push([input, `Must be between ${min} and ${max}.`]);
    }
  });

  ['gender', 'country', 'academic_level', 'most_used_platform', 'purpose_of_use'].forEach((key) => {
    const input = document.getElementById(key);
    if (!payload[key] || String(payload[key]).trim() === '') {
      errors.push([input, 'This field is required.']);
    }
  });

  if (!payload.stress_level) {
    errors.push([stressHiddenInput, 'Pick a stress level.']);
  }

  return errors;
}

function collectPayload() {
  const fd = new FormData(form);
  return {
    age: fd.get('age') === '' ? NaN : parseInt(fd.get('age'), 10),
    gender: fd.get('gender') || '',
    country: (fd.get('country') || '').trim().slice(0, 60),
    academic_level: fd.get('academic_level') || '',
    most_used_platform: fd.get('most_used_platform') || '',
    purpose_of_use: fd.get('purpose_of_use') || '',
    avg_daily_usage_hours: fd.get('avg_daily_usage_hours') === '' ? NaN : parseFloat(fd.get('avg_daily_usage_hours')),
    daily_unlocks: fd.get('daily_unlocks') === '' ? NaN : parseInt(fd.get('daily_unlocks'), 10),
    study_hours: fd.get('study_hours') === '' ? NaN : parseFloat(fd.get('study_hours')),
    physical_activity_hours:
      fd.get('physical_activity_hours') === '' ? NaN : parseFloat(fd.get('physical_activity_hours')),
    sleep_hours_per_night: fd.get('sleep_hours_per_night') === '' ? NaN : parseFloat(fd.get('sleep_hours_per_night')),
    stress_level: fd.get('stress_level') || '',
  };
}

function populateForm(data) {
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && v !== undefined && v !== null) el.value = String(v);
  };
  setVal('age', data.age);
  setVal('gender', data.gender);
  setVal('country', data.country);
  setVal('academic_level', data.academic_level ?? data.academicLevel);
  setVal('most_used_platform', data.most_used_platform ?? data.mostUsedPlatform);
  setVal('purpose_of_use', data.purpose_of_use ?? data.purposeOfUse);
  setVal('avg_daily_usage_hours', data.avg_daily_usage_hours ?? data.avgDailyUsageHours);
  setVal('daily_unlocks', data.daily_unlocks ?? data.dailyUnlocks);
  setVal('study_hours', data.study_hours ?? data.studyHours);
  setVal('physical_activity_hours', data.physical_activity_hours ?? data.physicalActivityHours);
  setVal('sleep_hours_per_night', data.sleep_hours_per_night ?? data.sleepHoursPerNight);
  if (data.stress_level || data.stressLevel) {
    setStressSelection(data.stress_level ?? data.stressLevel);
  }
  clearAllErrors();
}

function showState(name) {
  [stateIdle, stateLoading, stateResult, stateError].forEach((el) => (el.hidden = true));
  ({ idle: stateIdle, loading: stateLoading, result: stateResult, error: stateError })[name].hidden = false;
}

function setSubmitting(isSubmitting) {
  submitBtn.disabled = isSubmitting;
  submitBtn.classList.toggle('loading', isSubmitting);
}

function bandFor(score) {
  if (score < 4) {
    return {
      name: 'Strained',
      label: 'Signal: Strained',
      context: 'Your responses suggest elevated strain right now. Small shifts in sleep or screen time can help restore balance.',
    };
  }
  if (score < 7) {
    return {
      name: 'Balanced',
      label: 'Signal: Balanced',
      context: 'Your rhythm looks steady overall, with clear levers to recover more margin.',
    };
  }
  return {
    name: 'Strong',
    label: 'Signal: Strong',
    context: 'Your daily habits point to a resilient, well-supported baseline.',
  };
}

function renderResult(analysis, payload) {
  const score = analysis.predicted_mental_health_score;
  const clamped = Math.max(0, Math.min(10, score));
  const { label, context } = bandFor(clamped);

  scoreNumberEl.textContent = score.toFixed(2);
  scoreBandEl.textContent = label;
  scorePercentileLine.textContent = `${analysis.benchmarks.overallPercentile}th percentile · ${analysis.benchmarks.cohortName} cohort`;
  scoreContextEl.textContent = context;

  saveFeedbackEl.textContent = '';
  saveCheckinBtn.disabled = false;
  saveCheckinBtn.textContent = state.user ? 'Save check-in' : 'Sign in & save check-in';

  gaugeFill.style.transition = 'none';
  gaugeFill.style.strokeDashoffset = String(GAUGE_ARC_LENGTH);
  requestAnimationFrame(() => {
    gaugeFill.style.transition = '';
    const offset = GAUGE_ARC_LENGTH * (1 - clamped / 10);
    gaugeFill.style.strokeDashoffset = String(offset);
  });

  showState('result');

  // Update secondary views
  state.benchmarkCohort = payload.academic_level;
  syncBenchmarkCohortButtons();
  renderInsightsView(analysis, payload);
  renderBenchmarksFromAnalysis(analysis);
  supportElevatedNotice.hidden = analysis.supportPriority !== 'elevated';
}

function renderError(label, copy) {
  errorLabelEl.textContent = label;
  errorCopyEl.textContent = copy;
  showState('error');
}

function applyServerValidationErrors(detail) {
  if (!Array.isArray(detail)) return false;
  let matched = false;
  detail.forEach((err) => {
    const field = Array.isArray(err.loc) ? err.loc[err.loc.length - 1] : null;
    const input = field ? document.getElementById(field) : null;
    const target = field === 'stress_level' ? stressHiddenInput : input;
    if (target) {
      setFieldError(target, err.msg || 'Invalid value.');
      matched = true;
    }
  });
  return matched;
}

// =========================================================
// EXPLAINABILITY, RECOMMENDATIONS & SIMULATOR
// =========================================================
function renderInsightsView(analysis, payload) {
  insightsEmpty.hidden = true;
  insightsPopulated.hidden = false;

  explainBaseScore.textContent = analysis.predicted_mental_health_score.toFixed(2);

  // Render driver breakdown
  driverListEl.innerHTML = '';
  const maxAbs = Math.max(0.5, ...analysis.drivers.map((d) => Math.abs(d.impact)));

  analysis.drivers.forEach((driver) => {
    const row = document.createElement('div');
    row.className = 'driver-row';

    const pct = Math.min(50, (Math.abs(driver.impact) / maxAbs) * 50);
    const sign = driver.impact > 0 ? '+' : '';
    const barStyle =
      driver.impact >= 0
        ? `left: 50%; width: ${pct.toFixed(1)}%;`
        : `left: ${(50 - pct).toFixed(1)}%; width: ${pct.toFixed(1)}%;`;

    const valueDisplay = driver.unit ? `${driver.userValue} ${driver.unit}` : String(driver.userValue);
    const peerDisplay = driver.unit ? `${driver.peerMedian} ${driver.unit}` : String(driver.peerMedian);

    row.innerHTML = `
      <div class="driver-top">
        <div>
          <span class="driver-name">${escapeHtml(driver.label)}</span>
          <span class="driver-meta"> · Yours ${escapeHtml(valueDisplay)} vs. median ${escapeHtml(peerDisplay)}</span>
        </div>
        <span class="driver-delta ${driver.direction}">${sign}${driver.impact.toFixed(2)}</span>
      </div>
      <div class="driver-track">
        <div class="driver-center"></div>
        <div class="driver-bar ${driver.impact >= 0 ? 'positive' : 'negative'}" style="${barStyle}"></div>
      </div>
    `;
    driverListEl.appendChild(row);
  });

  // Render personalized habit tips
  recsGridEl.innerHTML = '';
  analysis.recommendations.forEach((rec) => {
    const card = document.createElement('article');
    card.className = 'rec-item';

    const liftText =
      rec.estimatedLift > 0 ? `+${rec.estimatedLift.toFixed(2)} est. score lift` : 'Baseline maintenance';

    card.innerHTML = `
      <div>
        <span class="rec-lift">${escapeHtml(liftText)}</span>
        <h3>${escapeHtml(rec.title)}</h3>
        <p>${escapeHtml(rec.detail)}</p>
      </div>
      <div>
        <button type="button" class="ghost-btn rec-sim-btn">${escapeHtml(rec.actionLabel)}</button>
      </div>
    `;
    const btn = card.querySelector('.rec-sim-btn');
    btn.addEventListener('click', () => {
      applySimPatch(rec.simPatch);
    });
    recsGridEl.appendChild(card);
  });

  initSimulator(payload, analysis.predicted_mental_health_score);
}

function initSimulator(payload, baseScore) {
  state.simPayload = { ...payload };
  simSleep.value = String(payload.sleep_hours_per_night);
  simUsage.value = String(payload.avg_daily_usage_hours);
  simUnlocks.value = String(Math.min(350, payload.daily_unlocks));
  simActivity.value = String(Math.min(5, payload.physical_activity_hours));
  simStudy.value = String(Math.min(12, payload.study_hours));
  setSimStress(payload.stress_level);
  updateSimulatorReadoutLabels();
  updateSimComparison(baseScore, baseScore);
}

function setSimStress(level) {
  if (!state.simPayload) return;
  state.simPayload.stress_level = level;
  simStressVal.textContent = level;
  simStressGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === level);
  });
}

function updateSimulatorReadoutLabels() {
  simSleepVal.textContent = `${Number(simSleep.value).toFixed(1)} hrs`;
  simUsageVal.textContent = `${Number(simUsage.value).toFixed(1)} hrs`;
  simUnlocksVal.textContent = `${simUnlocks.value} /day`;
  simActivityVal.textContent = `${Number(simActivity.value).toFixed(1)} hrs`;
  simStudyVal.textContent = `${Number(simStudy.value).toFixed(1)} hrs`;
}

function updateSimComparison(projected, baseline) {
  const delta = projected - baseline;
  const sign = delta > 0.005 ? '+' : '';
  simScoreVal.textContent = projected.toFixed(2);
  simDeltaEl.textContent = `${sign}${delta.toFixed(2)}`;
  simDeltaEl.classList.remove('positive', 'negative');
  if (delta >= 0.05) simDeltaEl.classList.add('positive');
  else if (delta <= -0.05) simDeltaEl.classList.add('negative');

  simBandText.textContent = `Signal: ${bandFor(projected).name}`;
  simBarBase.style.width = `${Math.max(0, Math.min(100, baseline * 10)).toFixed(1)}%`;
  simBarProj.style.width = `${Math.max(0, Math.min(100, projected * 10)).toFixed(1)}%`;

  if (Math.abs(delta) < 0.03) {
    simCompareNote.textContent = 'Matches your check-in baseline. Adjust sliders to preview habit changes.';
  } else if (delta > 0) {
    simCompareNote.textContent = `This routine lifts your modeled score by +${delta.toFixed(2)} points over baseline.`;
  } else {
    simCompareNote.textContent = `This routine lowers your modeled score by ${delta.toFixed(2)} points vs. baseline.`;
  }
}

function scheduleSimRun() {
  if (!state.simPayload || !state.currentAnalysis) return;
  updateSimulatorReadoutLabels();
  state.simPayload.sleep_hours_per_night = Number(simSleep.value);
  state.simPayload.avg_daily_usage_hours = Number(simUsage.value);
  state.simPayload.daily_unlocks = parseInt(simUnlocks.value, 10);
  state.simPayload.physical_activity_hours = Number(simActivity.value);
  state.simPayload.study_hours = Number(simStudy.value);

  clearTimeout(state.simTimer);
  state.simTimer = setTimeout(async () => {
    try {
      const res = await fetch('/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.simPayload),
      });
      if (!res.ok) return;
      const data = await res.json();
      updateSimComparison(data.predicted_mental_health_score, state.currentAnalysis.predicted_mental_health_score);
    } catch {
      // Keep last stable simulated score on transient network interruption
    }
  }, 160);
}

function applySimPatch(patch) {
  if (!state.currentPayload || !state.currentAnalysis) return;
  if (patch.sleep_hours_per_night !== undefined) simSleep.value = String(patch.sleep_hours_per_night);
  if (patch.avg_daily_usage_hours !== undefined) simUsage.value = String(patch.avg_daily_usage_hours);
  if (patch.daily_unlocks !== undefined) simUnlocks.value = String(Math.min(350, patch.daily_unlocks));
  if (patch.physical_activity_hours !== undefined) simActivity.value = String(Math.min(5, patch.physical_activity_hours));
  if (patch.study_hours !== undefined) simStudy.value = String(Math.min(12, patch.study_hours));
  if (patch.stress_level !== undefined) setSimStress(patch.stress_level);
  scheduleSimRun();
}

// =========================================================
// PEER BENCHMARKS
// =========================================================
function syncBenchmarkCohortButtons() {
  benchmarkFilter.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cohort === state.benchmarkCohort);
  });
}

async function loadBenchmarks(cohortLevel) {
  try {
    const res = await fetch(`/api/benchmarks?academic_level=${encodeURIComponent(cohortLevel)}`);
    if (!res.ok) return;
    const data = await res.json();
    state.benchmarkSnapshot = data;

    if (state.currentAnalysis && state.currentPayload?.academic_level === cohortLevel) {
      renderBenchmarksFromAnalysis(state.currentAnalysis);
    } else {
      renderBenchmarksFromDataset(data);
    }
  } catch {
    benchmarkTableBody.innerHTML = '<tr><td colspan="5" class="table-empty">Unable to load peer benchmarks.</td></tr>';
  }
}

function renderBenchmarksFromAnalysis(analysis) {
  const bm = analysis.benchmarks;
  bmPercentile.textContent = `${bm.overallPercentile}th`;
  bmPercentileNote.textContent = `Higher than ${bm.overallPercentile}% of peers`;
  bmCohortAvg.textContent = bm.cohortAvgScore.toFixed(2);
  bmCohortCount.textContent = `${bm.cohortName} (${bm.cohortCount.toLocaleString()} rows)`;
  bmTopAvg.textContent = bm.topQuartileAvgScore.toFixed(2);
  bmOverallAvg.textContent = bm.datasetAvgScore.toFixed(2);

  benchmarkTableBody.innerHTML = '';
  bm.metrics.forEach((m) => {
    const gap = m.user - m.topQuartile;
    const gapSign = gap > 0 ? '+' : '';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(m.label)}</td>
      <td class="num-col">${m.user} ${escapeHtml(m.unit)}</td>
      <td class="num-col">${m.cohortMedian} ${escapeHtml(m.unit)}</td>
      <td class="num-col">${m.topQuartile} ${escapeHtml(m.unit)}</td>
      <td class="num-col">${gapSign}${gap.toFixed(m.unit === '/day' ? 0 : 1)} ${escapeHtml(m.unit)}</td>
    `;
    benchmarkTableBody.appendChild(tr);
  });
}

function renderBenchmarksFromDataset(data) {
  const userScore = state.currentAnalysis?.predicted_mental_health_score;
  if (typeof userScore === 'number' && state.currentAnalysis?.benchmarks) {
    bmPercentile.textContent = `${state.currentAnalysis.benchmarks.overallPercentile}th`;
    bmPercentileNote.textContent = `Against ${data.datasetCount.toLocaleString()} student records`;
  } else {
    bmPercentile.textContent = '—';
    bmPercentileNote.textContent = 'Submit a check-in to rank';
  }
  bmCohortAvg.textContent = data.cohort.avgScore.toFixed(2);
  bmCohortCount.textContent = `${data.cohortName} (${data.cohort.count.toLocaleString()} rows)`;
  bmTopAvg.textContent = data.topQuartile.avgScore.toFixed(2);
  bmOverallAvg.textContent = data.overall.avgScore.toFixed(2);

  const p = state.currentPayload;
  const rows = [
    ['Sleep / night', 'hrs', p?.sleep_hours_per_night, data.cohort.sleepMedian, data.topQuartile.sleepMedian],
    ['Screen time', 'hrs', p?.avg_daily_usage_hours, data.cohort.usageMedian, data.topQuartile.usageMedian],
    ['Phone unlocks', '/day', p?.daily_unlocks, data.cohort.unlocksMedian, data.topQuartile.unlocksMedian],
    ['Study / day', 'hrs', p?.study_hours, data.cohort.studyMedian, data.topQuartile.studyMedian],
    ['Activity / day', 'hrs', p?.physical_activity_hours, data.cohort.activityMedian, data.topQuartile.activityMedian],
  ];

  benchmarkTableBody.innerHTML = '';
  rows.forEach(([label, unit, userVal, cMed, topMed]) => {
    const hasUser = typeof userVal === 'number' && !Number.isNaN(userVal);
    const gap = hasUser ? userVal - topMed : null;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(label)}</td>
      <td class="num-col">${hasUser ? `${userVal} ${escapeHtml(unit)}` : '—'}</td>
      <td class="num-col">${cMed} ${escapeHtml(unit)}</td>
      <td class="num-col">${topMed} ${escapeHtml(unit)}</td>
      <td class="num-col">${gap === null ? '—' : `${gap > 0 ? '+' : ''}${gap.toFixed(unit === '/day' ? 0 : 1)} ${escapeHtml(unit)}`}</td>
    `;
    benchmarkTableBody.appendChild(tr);
  });
}

// =========================================================
// FIREBASE AUTH, PROFILE SYNC & CHECK-IN HISTORY
// =========================================================
function updateAuthUI() {
  if (!state.firebaseReady) {
    authActionBtn.textContent = 'Cloud sync unavailable';
    authActionBtn.disabled = true;
    return;
  }
  authActionBtn.disabled = false;
  if (state.user) {
    const firstName = (state.user.displayName || 'Student').split(' ')[0].slice(0, 18);
    authActionBtn.textContent = `Sign out · ${firstName}`;
    authActionBtn.classList.add('signed-in');
    profileSyncHint.textContent = `Synced to ${state.user.email || 'your Google account'}. Profile defaults pre-fill automatically.`;
  } else {
    authActionBtn.textContent = 'Sign in with Google';
    authActionBtn.classList.remove('signed-in');
    profileSyncHint.textContent = "Fill in today's habits or sign in to sync defaults across devices.";
  }
}

async function handleAuthClick() {
  if (!auth || !googleProvider) return;
  try {
    if (state.user) {
      await signOut(auth);
    } else {
      await signInWithPopup(auth, googleProvider);
    }
  } catch (err) {
    console.warn('Auth flow canceled or failed:', err);
  }
}

async function loadUserData(uid) {
  if (!db || !uid) return;
  state.checkinsLoading = true;
  if (state.activeView === 'trends') renderTrendsView();

  const profilePath = `users/${uid}`;
  try {
    const profileSnap = await getDoc(doc(db, 'users', uid));
    if (profileSnap.exists()) {
      state.hasProfileDoc = true;
      populateForm(profileSnap.data());
    } else {
      state.hasProfileDoc = false;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, profilePath);
  }

  const checkinsPath = `users/${uid}/checkins`;
  try {
    const q = query(collection(db, 'users', uid, 'checkins'), where('uid', '==', uid), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    items.sort((a, b) => {
      const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.parse(a.checkinDate || 0);
      const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.parse(b.checkinDate || 0);
      return tb - ta;
    });
    state.checkins = items;
    prefillLastBtn.hidden = items.length === 0;
    if (items.some((c) => c.checkinDate === localIsoDate())) {
      markTodayCheckinLogged();
    } else {
      syncReminderUI();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, checkinsPath);
  } finally {
    state.checkinsLoading = false;
    if (state.activeView === 'trends') renderTrendsView();
  }
}

function localIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function saveCurrentCheckin() {
  if (!state.currentPayload || !state.currentAnalysis) return;

  if (!state.user) {
    if (!auth || !googleProvider) return;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      saveFeedbackEl.textContent = 'Sign-in cancelled — check-in was not saved.';
      return;
    }
    if (!auth.currentUser) return;
  }

  const uid = auth.currentUser.uid;
  const p = state.currentPayload;
  const analysis = state.currentAnalysis;
  const checkinId = `chk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  saveCheckinBtn.disabled = true;
  saveFeedbackEl.textContent = 'Saving to cloud…';

  const batch = writeBatch(db);
  const profileRef = doc(db, 'users', uid);
  const checkinRef = doc(db, 'users', uid, 'checkins', checkinId);

  const profileFields = {
    uid,
    displayName: String(auth.currentUser.displayName || '').slice(0, 80),
    age: Math.trunc(p.age),
    gender: p.gender,
    country: p.country.slice(0, 60),
    academicLevel: p.academic_level,
    mostUsedPlatform: p.most_used_platform,
    purposeOfUse: p.purpose_of_use,
    updatedAt: serverTimestamp(),
  };

  if (state.hasProfileDoc) {
    batch.update(profileRef, profileFields);
  } else {
    batch.set(profileRef, {
      ...profileFields,
      createdAt: serverTimestamp(),
    });
  }

  const checkinDoc = {
    uid,
    checkinDate: localIsoDate(),
    age: Math.trunc(p.age),
    gender: p.gender,
    country: p.country.slice(0, 60),
    academicLevel: p.academic_level,
    mostUsedPlatform: p.most_used_platform,
    purposeOfUse: p.purpose_of_use,
    avgDailyUsageHours: Number(p.avg_daily_usage_hours),
    dailyUnlocks: Math.trunc(p.daily_unlocks),
    studyHours: Number(p.study_hours),
    physicalActivityHours: Number(p.physical_activity_hours),
    sleepHoursPerNight: Number(p.sleep_hours_per_night),
    stressLevel: p.stress_level,
    predictedScore: Number(analysis.predicted_mental_health_score),
    band: bandFor(analysis.predicted_mental_health_score).name,
    topDrivers: (analysis.topDrivers || []).slice(0, 6).map((s) => String(s).slice(0, 80)),
    note: String(state.currentNote || '').trim().slice(0, 280),
    createdAt: serverTimestamp(),
  };

  batch.set(checkinRef, checkinDoc);

  try {
    await batch.commit();
    state.hasProfileDoc = true;
    markTodayCheckinLogged();
    saveFeedbackEl.textContent = 'Saved to your account history.';
    saveCheckinBtn.textContent = 'Saved';
    await loadUserData(uid);
  } catch (err) {
    saveCheckinBtn.disabled = false;
    saveFeedbackEl.textContent = 'Could not save check-in.';
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/checkins/${checkinId}`);
  }
}

async function deleteCheckinById(checkinId) {
  if (!state.user || !db) return;
  const uid = state.user.uid;
  const path = `users/${uid}/checkins/${checkinId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'checkins', checkinId));
    state.checkins = state.checkins.filter((c) => c.id !== checkinId);
    prefillLastBtn.hidden = state.checkins.length === 0;
    renderTrendsView();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function computeStreakDays(checkins) {
  if (!checkins.length) return 0;
  const uniqueDates = [...new Set(checkins.map((c) => c.checkinDate).filter(Boolean))].sort().reverse();
  if (!uniqueDates.length) return 0;
  let streak = 1;
  for (let i = 1; i < uniqueDates.length; i++) {
    const prev = new Date(`${uniqueDates[i - 1]}T00:00:00Z`);
    const curr = new Date(`${uniqueDates[i]}T00:00:00Z`);
    const diffDays = Math.round((prev - curr) / 86400000);
    if (diffDays === 1) streak++;
    else break;
  }
  return streak;
}

function renderTrendsView() {
  trendsSignedOut.hidden = true;
  trendsLoading.hidden = true;
  trendsEmpty.hidden = true;
  trendsPopulated.hidden = true;

  if (!state.user) {
    trendsSignedOut.hidden = false;
    return;
  }
  if (state.checkinsLoading) {
    trendsLoading.hidden = false;
    return;
  }
  if (state.checkins.length === 0) {
    trendsEmpty.hidden = false;
    return;
  }

  trendsPopulated.hidden = false;

  // Filter by range (in chronological order for chart)
  const orderedAsc = [...state.checkins].reverse();
  let ranged = orderedAsc;
  if (state.trendRange !== 'all') {
    const days = Number(state.trendRange);
    const cutoff = Date.now() - days * 86400000;
    const filtered = orderedAsc.filter((item) => {
      const ts = item.createdAt?.toMillis ? item.createdAt.toMillis() : Date.parse(item.checkinDate || '');
      return !Number.isNaN(ts) && ts >= cutoff;
    });
    ranged = filtered.length > 0 ? filtered : orderedAsc.slice(-days);
  }

  // KPIs
  histCountEl.textContent = String(state.checkins.length);
  const avg = ranged.reduce((s, c) => s + Number(c.predictedScore || 0), 0) / ranged.length;
  histAvgEl.textContent = avg.toFixed(2);

  if (state.checkins.length >= 2) {
    const diff = Number(state.checkins[0].predictedScore) - Number(state.checkins[1].predictedScore);
    histDeltaEl.textContent = `${diff >= 0 ? '+' : ''}${diff.toFixed(2)}`;
  } else {
    histDeltaEl.textContent = '—';
  }
  histStreakEl.textContent = `${computeStreakDays(state.checkins)}d`;

  renderTrendChart(ranged);
  renderHistoryTable();
}

function renderTrendChart(points) {
  const W = 820;
  const H = 240;
  const padL = 40;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const yFor = (val) => padT + plotH - (Math.max(0, Math.min(10, val)) / 10) * plotH;
  const xFor = (idx) => (points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW);

  let gridSvg = '';
  for (let yVal = 0; yVal <= 10; yVal += 2) {
    const y = yFor(yVal);
    gridSvg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(24,36,32,0.08)" stroke-width="1" />`;
    gridSvg += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="11" fill="#687870">${yVal}</text>`;
  }

  const buildPath = (getter) =>
    points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(getter(pt)).toFixed(1)}`)
      .join(' ');

  const scorePath = buildPath((p) => Number(p.predictedScore || 0));
  const sleepPath = buildPath((p) => Number(p.sleepHoursPerNight || 0));
  const usagePath = buildPath((p) => Number(p.avgDailyUsageHours || 0));

  let dotsAndLabels = '';
  const labelStep = Math.max(1, Math.ceil(points.length / 7));
  points.forEach((pt, i) => {
    const x = xFor(i);
    const yScore = yFor(Number(pt.predictedScore || 0));
    dotsAndLabels += `<circle cx="${x.toFixed(1)}" cy="${yScore.toFixed(1)}" r="4" fill="#21594A" stroke="#FFFFFF" stroke-width="1.5"><title>${escapeHtml(pt.checkinDate)}: Score ${Number(pt.predictedScore).toFixed(2)}</title></circle>`;
    if (i % labelStep === 0 || i === points.length - 1) {
      const shortDate = String(pt.checkinDate || '').slice(5);
      dotsAndLabels += `<text x="${x.toFixed(1)}" y="${H - 10}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" fill="#687870">${escapeHtml(shortDate)}</text>`;
    }
  });

  trendSvg.innerHTML = `
    ${gridSvg}
    <path d="${usagePath}" fill="none" stroke="#D97706" stroke-width="2" stroke-dasharray="4 4" stroke-linecap="round" />
    <path d="${sleepPath}" fill="none" stroke="#4C9A78" stroke-width="2" stroke-linecap="round" />
    <path d="${scorePath}" fill="none" stroke="#21594A" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
    ${dotsAndLabels}
  `;
}

function renderHistoryTable() {
  const q = state.historyQuery.trim().toLowerCase();
  const filtered = state.checkins.filter((item) => {
    if (!q) return true;
    const hay = `${item.checkinDate} ${item.mostUsedPlatform} ${item.stressLevel} ${item.note || ''}`.toLowerCase();
    return hay.includes(q);
  });

  historyTableBody.innerHTML = '';
  if (filtered.length === 0) {
    historyTableBody.innerHTML = '<tr><td colspan="8" class="table-empty">No matching check-ins found.</td></tr>';
    return;
  }

  filtered.forEach((item) => {
    const tr = document.createElement('tr');
    const band = item.band || bandFor(Number(item.predictedScore || 0)).name;
    tr.innerHTML = `
      <td class="num-col" style="text-align:left">${escapeHtml(item.checkinDate || '—')}</td>
      <td class="num-col">${Number(item.predictedScore || 0).toFixed(2)}</td>
      <td><span class="status-text-${escapeHtml(band)}">${escapeHtml(band)}</span></td>
      <td class="num-col">${Number(item.sleepHoursPerNight || 0).toFixed(1)}h</td>
      <td class="num-col">${Number(item.avgDailyUsageHours || 0).toFixed(1)}h</td>
      <td>${escapeHtml(item.stressLevel || '—')}</td>
      <td>${escapeHtml(item.note || '—')}</td>
      <td class="num-col">
        <div class="row-actions">
          <button type="button" class="row-action-btn load-sim-btn">Simulate</button>
          <button type="button" class="row-action-btn danger del-row-btn">Delete</button>
        </div>
      </td>
    `;

    tr.querySelector('.load-sim-btn').addEventListener('click', async () => {
      const payload = {
        age: item.age,
        gender: item.gender,
        country: item.country,
        academic_level: item.academicLevel,
        most_used_platform: item.mostUsedPlatform,
        purpose_of_use: item.purposeOfUse,
        avg_daily_usage_hours: item.avgDailyUsageHours,
        daily_unlocks: item.dailyUnlocks,
        study_hours: item.studyHours,
        physical_activity_hours: item.physicalActivityHours,
        sleep_hours_per_night: item.sleepHoursPerNight,
        stress_level: item.stressLevel,
      };
      populateForm(payload);
      noteInput.value = item.note || '';
      await runPrediction(payload, item.note || '');
      switchView('insights');
    });

    tr.querySelector('.del-row-btn').addEventListener('click', () => {
      deleteCheckinById(item.id);
    });

    historyTableBody.appendChild(tr);
  });
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// =========================================================
// PREDICTION REQUEST
// =========================================================
async function runPrediction(payload, noteText = '') {
  state.currentPayload = payload;
  state.currentNote = noteText;

  setSubmitting(true);
  showState('loading');

  try {
    const res = await fetch('/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (res.status === 422) {
      const body = await res.json().catch(() => null);
      const matched = body && applyServerValidationErrors(body.detail);
      renderError(
        'Check your inputs',
        matched
          ? 'A few fields need attention — details are marked on the form.'
          : 'The API rejected this submission. Please review your inputs and try again.'
      );
      return false;
    }

    if (!res.ok) {
      let detailMsg = `The API responded with status ${res.status}.`;
      const body = await res.json().catch(() => null);
      if (body && typeof body.detail === 'string') detailMsg = body.detail;
      renderError('Prediction failed', detailMsg);
      return false;
    }

    const data = await res.json();
    if (typeof data.predicted_mental_health_score !== 'number') {
      renderError('Unexpected response', 'The API responded, but the score was missing or malformed.');
      return false;
    }

    state.currentAnalysis = data;
    markTodayCheckinLogged();
    renderResult(data, payload);
    return true;
  } catch {
    renderError(
      "Can't reach the server",
      "Couldn't connect to the prediction service. Please refresh the page and try again."
    );
    return false;
  } finally {
    setSubmitting(false);
  }
}

// =========================================================
// EVENT WIRING & BOOT
// =========================================================
drawTicks();

navButtons.forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

document.querySelectorAll('[data-nav]').forEach((el) => {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    switchView(el.dataset.nav);
  });
});

document.querySelectorAll('[data-jump]').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.jump));
});

authActionBtn.addEventListener('click', handleAuthClick);
trendsSigninBtn.addEventListener('click', handleAuthClick);

segGroup.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => setStressSelection(btn.dataset.value));
});

loadSampleBtn.addEventListener('click', () => {
  populateForm({
    age: 21,
    gender: 'Male',
    country: 'India',
    academic_level: 'Undergraduate',
    most_used_platform: 'Instagram',
    purpose_of_use: 'Entertainment',
    avg_daily_usage_hours: 5.2,
    daily_unlocks: 145,
    study_hours: 3.5,
    physical_activity_hours: 0.8,
    sleep_hours_per_night: 6.1,
    stress_level: 'High',
  });
});

prefillLastBtn.addEventListener('click', () => {
  if (state.checkins.length > 0) {
    populateForm(state.checkins[0]);
  }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAllErrors();

  const payload = collectPayload();
  const clientErrors = validate(payload);
  if (clientErrors.length > 0) {
    clientErrors.forEach(([input, msg]) => input && setFieldError(input, msg));
    clientErrors[0][0]?.focus?.();
    return;
  }

  await runPrediction(payload, noteInput.value || '');
});

form.querySelectorAll('input, select').forEach((el) => {
  el.addEventListener('input', () => clearFieldError(el));
  el.addEventListener('change', () => clearFieldError(el));
});

saveCheckinBtn.addEventListener('click', saveCurrentCheckin);
openInsightsBtn.addEventListener('click', () => switchView('insights'));

resetBtn.addEventListener('click', () => showState('idle'));
errorRetryBtn.addEventListener('click', () => showState('idle'));

// Simulator events
[simSleep, simUsage, simUnlocks, simActivity, simStudy].forEach((slider) => {
  slider.addEventListener('input', scheduleSimRun);
});

simStressGroup.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    setSimStress(btn.dataset.value);
    scheduleSimRun();
  });
});

simResetBtn.addEventListener('click', () => {
  if (state.currentPayload && state.currentAnalysis) {
    initSimulator(state.currentPayload, state.currentAnalysis.predicted_mental_health_score);
  }
});

// Benchmark filter
benchmarkFilter.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.benchmarkCohort = btn.dataset.cohort;
    syncBenchmarkCohortButtons();
    loadBenchmarks(state.benchmarkCohort);
  });
});

// Trends filter & search
trendRangeFilter.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.trendRange = btn.dataset.range;
    trendRangeFilter.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.range === state.trendRange);
    });
    renderTrendsView();
  });
});

historySearchInput.addEventListener('input', () => {
  state.historyQuery = historySearchInput.value;
  renderHistoryTable();
});

// =========================================================
// DAILY CHECK-IN REMINDERS & PUSH NOTIFICATIONS
// =========================================================
const REMINDER_STORAGE_KEY = 'mhs_daily_reminder_v1';

function loadReminderPrefs() {
  const defaults = {
    enabled: false,
    time: '20:00',
    lastNotifiedDate: null,
    lastCheckinDate: null,
  };
  try {
    const raw = localStorage.getItem(REMINDER_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const validTime = typeof parsed.time === 'string' && /^\d{2}:\d{2}$/.test(parsed.time);
    return {
      enabled: Boolean(parsed.enabled),
      time: validTime ? parsed.time : '20:00',
      lastNotifiedDate: typeof parsed.lastNotifiedDate === 'string' ? parsed.lastNotifiedDate : null,
      lastCheckinDate: typeof parsed.lastCheckinDate === 'string' ? parsed.lastCheckinDate : null,
    };
  } catch {
    return defaults;
  }
}

function saveReminderPrefs(prefs) {
  try {
    localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

function currentLocalHHMM() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatTime12h(hhmm) {
  const [hStr, mStr] = hhmm.split(':');
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${mStr} ${suffix}`;
}

function hasCompletedCheckinToday(prefs) {
  const today = localIsoDate();
  if (prefs.lastCheckinDate === today) return true;
  return state.checkins.some((c) => c.checkinDate === today);
}

function markTodayCheckinLogged() {
  const prefs = loadReminderPrefs();
  prefs.lastCheckinDate = localIsoDate();
  saveReminderPrefs(prefs);
  syncReminderUI();
}

function setReminderStatusTemporary(message, tone = '') {
  clearTimeout(state.reminderOverrideTimer);
  state.reminderStatusOverride = message;
  state.reminderStatusTone = tone;
  syncReminderUI();
  state.reminderOverrideTimer = setTimeout(() => {
    state.reminderStatusOverride = '';
    state.reminderStatusTone = '';
    syncReminderUI();
  }, 4500);
}

function syncReminderUI() {
  if (!reminderToggleBtn || !reminderTimeInput || !reminderStatusEl) return;
  const prefs = loadReminderPrefs();
  reminderTimeInput.value = prefs.time;

  const supported = typeof window !== 'undefined' && 'Notification' in window;
  if (!supported) {
    reminderToggleBtn.setAttribute('aria-checked', 'false');
    reminderToggleBtn.disabled = true;
    reminderTestBtn.disabled = true;
    reminderStatusEl.textContent = 'Browser notifications are not supported in this browser.';
    reminderStatusEl.className = 'reminder-status is-error';
    return;
  }

  reminderToggleBtn.disabled = false;
  reminderTestBtn.disabled = false;

  const perm = Notification.permission;
  if (state.reminderStatusOverride) {
    reminderToggleBtn.setAttribute('aria-checked', String(prefs.enabled && perm === 'granted'));
    reminderStatusEl.textContent = state.reminderStatusOverride;
    reminderStatusEl.className = state.reminderStatusTone
      ? `reminder-status ${state.reminderStatusTone}`
      : 'reminder-status';
    return;
  }

  if (perm === 'denied') {
    if (prefs.enabled) {
      prefs.enabled = false;
      saveReminderPrefs(prefs);
    }
    reminderToggleBtn.setAttribute('aria-checked', 'false');
    reminderStatusEl.textContent = 'Notifications are blocked in browser settings. Allow notifications for this site to enable reminders.';
    reminderStatusEl.className = 'reminder-status is-error';
    return;
  }

  const isOn = prefs.enabled && perm === 'granted';
  reminderToggleBtn.setAttribute('aria-checked', String(isOn));

  if (!isOn) {
    reminderStatusEl.textContent = 'Reminders off on this browser.';
    reminderStatusEl.className = 'reminder-status';
    return;
  }

  const today = localIsoDate();
  const timeLabel = formatTime12h(prefs.time);
  const pushSupported = 'PushManager' in window && Boolean(state.swRegistration?.pushManager);
  const channelNote = pushSupported ? ' · Push active' : '';

  if (hasCompletedCheckinToday(prefs)) {
    reminderStatusEl.textContent = `Today's check-in is logged. Next reminder tomorrow at ${timeLabel}${channelNote}.`;
  } else if (prefs.lastNotifiedDate === today) {
    reminderStatusEl.textContent = `Reminder sent today. Next reminder tomorrow at ${timeLabel}${channelNote}.`;
  } else if (currentLocalHHMM() < prefs.time) {
    reminderStatusEl.textContent = `Next reminder today at ${timeLabel}${channelNote}.`;
  } else {
    reminderStatusEl.textContent = `Daily reminder active at ${timeLabel}${channelNote}.`;
  }
  reminderStatusEl.className = 'reminder-status is-active';
}

async function registerPushServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    state.swRegistration = reg;
    try {
      const readyReg = await navigator.serviceWorker.ready;
      state.swRegistration = readyReg;
    } catch {
      // Keep initial registration if ready promise rejects in restricted contexts
    }
    return state.swRegistration;
  } catch (err) {
    console.warn('Service worker registration skipped:', err);
    return null;
  }
}

async function showBrowserNotification(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }

  const reg = state.swRegistration || (await registerPushServiceWorker());
  if (reg && typeof reg.showNotification === 'function') {
    try {
      await reg.showNotification(title, {
        body,
        tag: 'mental-health-signal-daily-checkin',
        renotify: true,
        data: { url: '/' },
      });
      return true;
    } catch {
      // Fall through to postMessage / direct Notification
    }
  }

  if (reg?.active) {
    try {
      reg.active.postMessage({ type: 'SHOW_REMINDER', title, body, url: '/' });
      return true;
    } catch {
      // Fall through to direct Notification
    }
  }

  try {
    const notif = new Notification(title, {
      body,
      tag: 'mental-health-signal-daily-checkin',
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

async function checkDailyReminderDue() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const prefs = loadReminderPrefs();
  if (!prefs.enabled) return;

  const today = localIsoDate();
  if (prefs.lastNotifiedDate === today) return;
  if (hasCompletedCheckinToday(prefs)) return;
  if (currentLocalHHMM() < prefs.time) return;

  const sent = await showBrowserNotification(
    'Time for your Mental Health Signal check-in',
    'Take a minute to log today\'s sleep, screen time, and stress level.'
  );
  if (sent) {
    prefs.lastNotifiedDate = today;
    saveReminderPrefs(prefs);
    syncReminderUI();
  }
}

async function handleReminderToggle() {
  if (!('Notification' in window)) {
    syncReminderUI();
    return;
  }

  const prefs = loadReminderPrefs();
  if (prefs.enabled && Notification.permission === 'granted') {
    prefs.enabled = false;
    saveReminderPrefs(prefs);
    state.reminderStatusOverride = '';
    syncReminderUI();
    return;
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      setReminderStatusTemporary('Could not request browser notification permission here.', 'is-error');
      return;
    }
  }

  if (permission === 'granted') {
    await registerPushServiceWorker();
    prefs.enabled = true;
    saveReminderPrefs(prefs);
    state.reminderStatusOverride = '';
    syncReminderUI();
    await checkDailyReminderDue();
  } else if (permission === 'denied') {
    prefs.enabled = false;
    saveReminderPrefs(prefs);
    state.reminderStatusOverride = '';
    syncReminderUI();
  } else {
    prefs.enabled = false;
    saveReminderPrefs(prefs);
    setReminderStatusTemporary('Notification permission was dismissed. Toggle again to allow.');
  }
}

function handleReminderTimeChange() {
  const val = reminderTimeInput.value;
  if (!/^\d{2}:\d{2}$/.test(val)) return;
  const prefs = loadReminderPrefs();
  prefs.time = val;
  if (prefs.lastNotifiedDate === localIsoDate() && val > currentLocalHHMM()) {
    prefs.lastNotifiedDate = null;
  }
  saveReminderPrefs(prefs);
  state.reminderStatusOverride = '';
  syncReminderUI();
  checkDailyReminderDue();
}

async function handleSendTestNotification() {
  if (!('Notification' in window)) {
    syncReminderUI();
    return;
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      setReminderStatusTemporary('Could not request notification permission in this context.', 'is-error');
      return;
    }
  }

  if (permission !== 'granted') {
    syncReminderUI();
    return;
  }

  const sent = await showBrowserNotification(
    'Mental Health Signal · Reminder Preview',
    'Daily check-in notifications are working on this browser.'
  );
  if (sent) {
    setReminderStatusTemporary('Test notification sent.', 'is-active');
  } else {
    setReminderStatusTemporary('Browser blocked showing the notification in this preview frame.', 'is-error');
  }
}

function initDailyReminders() {
  if (!reminderToggleBtn || !reminderTimeInput || !reminderTestBtn) return;

  reminderToggleBtn.addEventListener('click', handleReminderToggle);
  reminderTimeInput.addEventListener('change', handleReminderTimeChange);
  reminderTestBtn.addEventListener('click', handleSendTestNotification);

  registerPushServiceWorker().then(() => {
    syncReminderUI();
    checkDailyReminderDue();
  });

  syncReminderUI();
  clearInterval(state.reminderIntervalId);
  state.reminderIntervalId = setInterval(checkDailyReminderDue, 15000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncReminderUI();
      checkDailyReminderDue();
    }
  });
}

// Boot sequence
(async function boot() {
  initDailyReminders();
  loadBenchmarks(state.benchmarkCohort);
  const ok = await initFirebase();
  state.firebaseReady = ok;
  if (!ok) {
    state.authReady = true;
    updateAuthUI();
    return;
  }

  onAuthStateChanged(auth, async (user) => {
    state.authReady = true;
    state.user = user;
    updateAuthUI();
    if (user) {
      await loadUserData(user.uid);
    } else {
      state.hasProfileDoc = false;
      state.checkins = [];
      prefillLastBtn.hidden = true;
      syncReminderUI();
      if (state.activeView === 'trends') renderTrendsView();
    }
  });
})();
