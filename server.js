const express = require('express');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const ALLOWED_GENDERS = new Set(['Male', 'Female']);
const ALLOWED_ACADEMIC_LEVELS = new Set(['Undergraduate', 'Graduate', 'High School']);
const ALLOWED_PLATFORMS = new Set([
  'Facebook',
  'LinkedIn',
  'Instagram',
  'Snapchat',
  'Twitter',
  'YouTube',
  'TikTok',
  'LINE',
  'KakaoTalk',
  'VKontakte',
  'WhatsApp',
  'WeChat',
]);
const ALLOWED_PURPOSES = new Set(['Networking', 'Education', 'Entertainment', 'News']);
const ALLOWED_STRESS = new Set(['Low', 'Medium', 'High', 'Very High']);
const TOP_COUNTRIES = new Set([
  'Other',
  'India',
  'USA',
  'Canada',
  'Australia',
  'UK',
  'Germany',
  'Mexico',
  'Turkey',
  'France',
]);

const STRESS_ORDINAL = {
  Low: 0,
  Medium: 1,
  High: 2,
  'Very High': 3,
};

function median(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function bandForScore(score) {
  if (score < 4) return 'Strained';
  if (score < 7) return 'Balanced';
  return 'Strong';
}

function loadModel() {
  const csvPath = path.join(__dirname, 'Student Social Media And Mental Health Impact.csv');
  const raw = fs.readFileSync(csvPath, 'utf8').trim();
  const lines = raw.split(/\r?\n/);

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(',');
    if (cols.length < 13) continue;

    const country = cols[2];
    rows.push({
      age: Number(cols[0]),
      gender: cols[1],
      country,
      groupedCountry: TOP_COUNTRIES.has(country) ? country : 'Other',
      academic_level: cols[3],
      most_used_platform: cols[4],
      purpose_of_use: cols[5],
      avg_daily_usage_hours: Number(cols[6]),
      daily_unlocks: Number(cols[7]),
      study_hours: Number(cols[8]),
      study_log: Math.log1p(Math.max(0, Number(cols[8]))),
      physical_activity_hours: Math.max(0, Number(cols[9])),
      sleep_hours_per_night: Number(cols[10]),
      stress_level: cols[11],
      stress_num: STRESS_ORDINAL[cols[11]] ?? 1,
      score: Number(cols[12]),
    });
  }

  const numKeys = [
    'study_log',
    'age',
    'avg_daily_usage_hours',
    'daily_unlocks',
    'physical_activity_hours',
    'sleep_hours_per_night',
    'stress_num',
  ];

  const stats = {};
  for (const key of numKeys) {
    const mean = rows.reduce((sum, r) => sum + r[key], 0) / rows.length;
    const variance = rows.reduce((sum, r) => sum + (r[key] - mean) ** 2, 0) / rows.length;
    stats[key] = { mean, std: Math.sqrt(variance) || 1 };
  }

  // Precompute dataset and top-quartile benchmarks
  const sortedScores = rows.map((r) => r.score).sort((a, b) => a - b);
  const topQuartileCutoff = sortedScores[Math.floor(sortedScores.length * 0.75)];
  const topQuartileRows = rows.filter((r) => r.score >= topQuartileCutoff);

  const summarizeCohort = (subset) => {
    const target = subset.length > 0 ? subset : rows;
    return {
      count: target.length,
      avgScore: round2(target.reduce((s, r) => s + r.score, 0) / target.length),
      sleepMedian: round2(median(target.map((r) => r.sleep_hours_per_night))),
      usageMedian: round2(median(target.map((r) => r.avg_daily_usage_hours))),
      unlocksMedian: Math.round(median(target.map((r) => r.daily_unlocks))),
      studyMedian: round2(median(target.map((r) => r.study_hours))),
      activityMedian: round2(median(target.map((r) => r.physical_activity_hours))),
    };
  };

  const overallCohort = summarizeCohort(rows);
  const topQuartileCohort = summarizeCohort(topQuartileRows);
  const cohortByLevel = {};
  for (const level of ALLOWED_ACADEMIC_LEVELS) {
    cohortByLevel[level] = summarizeCohort(rows.filter((r) => r.academic_level === level));
  }

  const platformStats = {};
  for (const platform of ALLOWED_PLATFORMS) {
    const sub = rows.filter((r) => r.most_used_platform === platform);
    if (sub.length > 0) {
      platformStats[platform] = {
        count: sub.length,
        avgScore: round2(sub.reduce((s, r) => s + r.score, 0) / sub.length),
        usageMedian: round2(median(sub.map((r) => r.avg_daily_usage_hours))),
      };
    }
  }

  // Fit Ridge Regression model for smooth extrapolation on out-of-distribution inputs
  const featurize = (r) => [
    1,
    r.study_log,
    r.age,
    r.avg_daily_usage_hours,
    r.daily_unlocks,
    r.physical_activity_hours,
    r.sleep_hours_per_night,
    r.stress_num,
    r.gender === 'Male' ? 1 : 0,
    r.academic_level === 'Undergraduate' ? 1 : 0,
    r.academic_level === 'Graduate' ? 1 : 0,
  ];

  const dim = featurize(rows[0]).length;
  const XtX = Array.from({ length: dim }, () => Array(dim).fill(0));
  const Xty = Array(dim).fill(0);

  for (const r of rows) {
    const x = featurize(r);
    for (let i = 0; i < dim; i++) {
      Xty[i] += x[i] * r.score;
      for (let j = 0; j < dim; j++) {
        XtX[i][j] += x[i] * x[j];
      }
    }
  }
  for (let i = 1; i < dim; i++) {
    XtX[i][i] += 1e-2;
  }

  const aug = XtX.map((row, i) => [...row, Xty[i]]);
  for (let i = 0; i < dim; i++) {
    let maxRow = i;
    for (let k = i + 1; k < dim; k++) {
      if (Math.abs(aug[k][i]) > Math.abs(aug[maxRow][i])) maxRow = k;
    }
    [aug[i], aug[maxRow]] = [aug[maxRow], aug[i]];
    for (let k = i + 1; k < dim; k++) {
      const factor = aug[k][i] / aug[i][i];
      for (let j = i; j <= dim; j++) {
        aug[k][j] -= factor * aug[i][j];
      }
    }
  }

  const ridgeWeights = Array(dim).fill(0);
  for (let i = dim - 1; i >= 0; i--) {
    let s = aug[i][dim];
    for (let j = i + 1; j < dim; j++) {
      s -= aug[i][j] * ridgeWeights[j];
    }
    ridgeWeights[i] = s / aug[i][i];
  }

  function predictScore(input) {
    const q = {
      age: input.age,
      gender: input.gender,
      groupedCountry: TOP_COUNTRIES.has(input.country) ? input.country : 'Other',
      academic_level: input.academic_level,
      most_used_platform: input.most_used_platform,
      purpose_of_use: input.purpose_of_use,
      avg_daily_usage_hours: input.avg_daily_usage_hours,
      daily_unlocks: input.daily_unlocks,
      study_log: Math.log1p(Math.max(0, input.study_hours)),
      physical_activity_hours: Math.max(0, input.physical_activity_hours),
      sleep_hours_per_night: input.sleep_hours_per_night,
      stress_num: STRESS_ORDINAL[input.stress_level] ?? 1,
    };

    const k = 25;
    const top = [];

    for (const row of rows) {
      let d2 = 0;
      for (const key of numKeys) {
        const z = (q[key] - row[key]) / stats[key].std;
        d2 += z * z;
      }
      if (q.gender !== row.gender) d2 += 0.25;
      if (q.academic_level !== row.academic_level) d2 += 0.25;
      if (q.most_used_platform !== row.most_used_platform) d2 += 0.15;
      if (q.purpose_of_use !== row.purpose_of_use) d2 += 0.15;
      if (q.groupedCountry !== row.groupedCountry) d2 += 0.05;

      if (top.length < k) {
        top.push({ d2, y: row.score });
        top.sort((a, b) => a.d2 - b.d2);
      } else if (d2 < top[k - 1].d2) {
        top[k - 1] = { d2, y: row.score };
        top.sort((a, b) => a.d2 - b.d2);
      }
    }

    let wSum = 0;
    let ySum = 0;
    for (const item of top) {
      const w = 1 / (Math.sqrt(item.d2) + 0.1);
      wSum += w;
      ySum += w * item.y;
    }
    const knnPred = ySum / wSum;

    const x = featurize(q);
    const ridgePred = x.reduce((sum, val, idx) => sum + val * ridgeWeights[idx], 0);

    const minDist = Math.sqrt(top[0].d2);
    const oodBlend = Math.max(0, Math.min(0.65, (minDist - 2.5) / 6));
    const rawScore = (1 - oodBlend) * knnPred + oodBlend * ridgePred;
    return round2(Math.max(0, Math.min(10, rawScore)));
  }

  function explainAndRecommend(input) {
    const baseScore = predictScore(input);
    const band = bandForScore(baseScore);
    const cohort = cohortByLevel[input.academic_level] || overallCohort;

    // Counterfactual sensitivity against dataset balanced baseline
    const driverSpecs = [
      {
        key: 'sleep_hours_per_night',
        label: 'Sleep duration',
        unit: 'hrs',
        userValue: input.sleep_hours_per_night,
        baselineValue: overallCohort.sleepMedian,
        targetValue: topQuartileCohort.sleepMedian,
      },
      {
        key: 'avg_daily_usage_hours',
        label: 'Daily screen time',
        unit: 'hrs',
        userValue: input.avg_daily_usage_hours,
        baselineValue: overallCohort.usageMedian,
        targetValue: topQuartileCohort.usageMedian,
      },
      {
        key: 'stress_level',
        label: 'Perceived stress',
        unit: '',
        userValue: input.stress_level,
        baselineValue: 'Medium',
        targetValue: 'Low',
      },
      {
        key: 'daily_unlocks',
        label: 'Phone unlocks',
        unit: '/day',
        userValue: input.daily_unlocks,
        baselineValue: overallCohort.unlocksMedian,
        targetValue: topQuartileCohort.unlocksMedian,
      },
      {
        key: 'physical_activity_hours',
        label: 'Physical activity',
        unit: 'hrs',
        userValue: input.physical_activity_hours,
        baselineValue: overallCohort.activityMedian,
        targetValue: topQuartileCohort.activityMedian,
      },
      {
        key: 'study_hours',
        label: 'Study focus',
        unit: 'hrs',
        userValue: input.study_hours,
        baselineValue: overallCohort.studyMedian,
        targetValue: topQuartileCohort.studyMedian,
      },
    ];

    const drivers = driverSpecs.map((spec) => {
      const cfBaseline = predictScore({ ...input, [spec.key]: spec.baselineValue });
      const impact = round2(baseScore - cfBaseline);
      const cfTarget = predictScore({ ...input, [spec.key]: spec.targetValue });
      const potentialGain = round2(cfTarget - baseScore);

      let direction = 'neutral';
      if (impact >= 0.08) direction = 'positive';
      else if (impact <= -0.08) direction = 'negative';

      return {
        key: spec.key,
        label: spec.label,
        unit: spec.unit,
        userValue: spec.userValue,
        peerMedian: spec.baselineValue,
        topQuartileTarget: spec.targetValue,
        impact,
        potentialGain,
        direction,
      };
    });

    drivers.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));

    // Exact percentile rank in dataset
    let belowOrEqual = 0;
    for (const s of sortedScores) {
      if (s <= baseScore) belowOrEqual++;
      else break;
    }
    const overallPercentile = Math.round((belowOrEqual / sortedScores.length) * 100);

    // Deterministic, model-grounded habit recommendations
    const recommendations = [];

    if (input.sleep_hours_per_night < topQuartileCohort.sleepMedian) {
      const nextSleep = Math.min(8.5, round2(Math.max(input.sleep_hours_per_night + 1.0, topQuartileCohort.sleepMedian)));
      const lift = round2(predictScore({ ...input, sleep_hours_per_night: nextSleep }) - baseScore);
      recommendations.push({
        id: 'sleep',
        title: `Shift sleep toward ${nextSleep} hrs/night`,
        detail: `Top-wellness peers average ${topQuartileCohort.sleepMedian} hrs of sleep. Setting a consistent wind-down 45 minutes before bed protects recovery.`,
        estimatedLift: Math.max(0.05, lift),
        actionLabel: 'Simulate sleep shift',
        simPatch: { sleep_hours_per_night: nextSleep },
      });
    }

    if (input.avg_daily_usage_hours > topQuartileCohort.usageMedian) {
      const nextUsage = Math.max(1.5, round2(Math.min(input.avg_daily_usage_hours - 1.5, topQuartileCohort.usageMedian + 0.5)));
      const lift = round2(predictScore({ ...input, avg_daily_usage_hours: nextUsage }) - baseScore);
      recommendations.push({
        id: 'screen',
        title: `Trim ${input.most_used_platform} time toward ${nextUsage} hrs/day`,
        detail: `Your screen time is above the ${cohort.usageMedian} hr peer median. Try app timers during study blocks and leaving your phone across the room at night.`,
        estimatedLift: Math.max(0.05, lift),
        actionLabel: 'Simulate screen trim',
        simPatch: { avg_daily_usage_hours: nextUsage },
      });
    }

    if (input.daily_unlocks > topQuartileCohort.unlocksMedian) {
      const nextUnlocks = Math.max(40, Math.round(Math.min(input.daily_unlocks * 0.75, topQuartileCohort.unlocksMedian + 15)));
      const lift = round2(predictScore({ ...input, daily_unlocks: nextUnlocks }) - baseScore);
      recommendations.push({
        id: 'unlocks',
        title: `Batch phone checks under ${nextUnlocks} unlocks/day`,
        detail: `Frequent pickup fragments attention. Disabling non-essential lock-screen previews often reduces habitual checks within a week.`,
        estimatedLift: Math.max(0.03, lift),
        actionLabel: 'Simulate fewer unlocks',
        simPatch: { daily_unlocks: nextUnlocks },
      });
    }

    if (input.physical_activity_hours < topQuartileCohort.activityMedian) {
      const nextActivity = round2(Math.max(input.physical_activity_hours + 0.5, topQuartileCohort.activityMedian));
      const lift = round2(predictScore({ ...input, physical_activity_hours: nextActivity }) - baseScore);
      recommendations.push({
        id: 'activity',
        title: `Add ${round2(nextActivity - input.physical_activity_hours)} hr of daily movement`,
        detail: `Even a brisk 30-minute walk between classes brings activity closer to the ${topQuartileCohort.activityMedian} hr top-quartile benchmark.`,
        estimatedLift: Math.max(0.03, lift),
        actionLabel: 'Simulate movement',
        simPatch: { physical_activity_hours: nextActivity },
      });
    }

    if (input.stress_level === 'High' || input.stress_level === 'Very High') {
      const nextStress = input.stress_level === 'Very High' ? 'High' : 'Medium';
      const lift = round2(predictScore({ ...input, stress_level: nextStress }) - baseScore);
      recommendations.push({
        id: 'stress',
        title: 'Schedule a daily decompression block',
        detail: `When stress reaches ${input.stress_level}, protect one 20-minute offline break daily and lean on campus study groups or counseling early.`,
        estimatedLift: Math.max(0.05, lift),
        actionLabel: 'Simulate lower stress',
        simPatch: { stress_level: nextStress },
      });
    }

    if (recommendations.length === 0) {
      recommendations.push({
        id: 'maintain',
        title: 'Protect your current recovery rhythm',
        detail: `Your sleep (${input.sleep_hours_per_night}h) and screen balance are tracking well against peer benchmarks. Keep regular sleep timing through exam weeks.`,
        estimatedLift: 0,
        actionLabel: 'Test balanced routine',
        simPatch: {},
      });
    }

    recommendations.sort((a, b) => b.estimatedLift - a.estimatedLift);

    return {
      predicted_mental_health_score: baseScore,
      band,
      drivers,
      topDrivers: drivers.slice(0, 4).map((d) => `${d.label}: ${d.impact >= 0 ? '+' : ''}${d.impact}`),
      benchmarks: {
        overallPercentile,
        datasetCount: rows.length,
        datasetAvgScore: overallCohort.avgScore,
        cohortName: input.academic_level,
        cohortCount: cohort.count,
        cohortAvgScore: cohort.avgScore,
        topQuartileAvgScore: topQuartileCohort.avgScore,
        platformAvgScore: platformStats[input.most_used_platform]?.avgScore ?? overallCohort.avgScore,
        metrics: [
          {
            label: 'Sleep / night',
            unit: 'hrs',
            user: input.sleep_hours_per_night,
            cohortMedian: cohort.sleepMedian,
            topQuartile: topQuartileCohort.sleepMedian,
          },
          {
            label: 'Screen time',
            unit: 'hrs',
            user: input.avg_daily_usage_hours,
            cohortMedian: cohort.usageMedian,
            topQuartile: topQuartileCohort.usageMedian,
          },
          {
            label: 'Phone unlocks',
            unit: '/day',
            user: input.daily_unlocks,
            cohortMedian: cohort.unlocksMedian,
            topQuartile: topQuartileCohort.unlocksMedian,
          },
          {
            label: 'Study / day',
            unit: 'hrs',
            user: input.study_hours,
            cohortMedian: cohort.studyMedian,
            topQuartile: topQuartileCohort.studyMedian,
          },
          {
            label: 'Activity / day',
            unit: 'hrs',
            user: input.physical_activity_hours,
            cohortMedian: cohort.activityMedian,
            topQuartile: topQuartileCohort.activityMedian,
          },
        ],
      },
      recommendations: recommendations.slice(0, 3),
      supportPriority: baseScore < 4.5 || input.stress_level === 'Very High' ? 'elevated' : 'standard',
    };
  }

  return {
    rowCount: rows.length,
    overallCohort,
    topQuartileCohort,
    cohortByLevel,
    platformStats,
    predictScore,
    explainAndRecommend,
  };
}

function validateStudentData(body) {
  const errors = [];
  if (!body || typeof body !== 'object') {
    return [{ loc: ['body'], msg: 'Invalid JSON payload.' }];
  }

  const age = Number(body.age);
  if (!Number.isInteger(age) || age < 10 || age > 100) {
    errors.push({ loc: ['body', 'age'], msg: 'Age must be an integer between 10 and 100.' });
  }

  if (!ALLOWED_GENDERS.has(body.gender)) {
    errors.push({ loc: ['body', 'gender'], msg: 'Gender must be Male or Female.' });
  }

  if (typeof body.country !== 'string' || body.country.trim().length === 0 || body.country.trim().length > 60) {
    errors.push({ loc: ['body', 'country'], msg: 'Country is required (max 60 characters).' });
  }

  if (!ALLOWED_ACADEMIC_LEVELS.has(body.academic_level)) {
    errors.push({
      loc: ['body', 'academic_level'],
      msg: 'Academic level must be High School, Undergraduate, or Graduate.',
    });
  }

  if (!ALLOWED_PLATFORMS.has(body.most_used_platform)) {
    errors.push({
      loc: ['body', 'most_used_platform'],
      msg: 'Select a valid platform.',
    });
  }

  if (!ALLOWED_PURPOSES.has(body.purpose_of_use)) {
    errors.push({
      loc: ['body', 'purpose_of_use'],
      msg: 'Purpose must be Networking, Education, Entertainment, or News.',
    });
  }

  const hourFields = [
    ['avg_daily_usage_hours', 'Avg. daily screen time'],
    ['study_hours', 'Study hours'],
    ['physical_activity_hours', 'Physical activity hours'],
    ['sleep_hours_per_night', 'Sleep hours'],
  ];

  for (const [key, label] of hourFields) {
    const val = Number(body[key]);
    if (!Number.isFinite(val) || val < 0 || val > 24) {
      errors.push({ loc: ['body', key], msg: `${label} must be between 0 and 24.` });
    }
  }

  const unlocks = Number(body.daily_unlocks);
  if (!Number.isInteger(unlocks) || unlocks < 0 || unlocks > 2000) {
    errors.push({
      loc: ['body', 'daily_unlocks'],
      msg: 'Daily phone unlocks must be an integer between 0 and 2000.',
    });
  }

  if (!ALLOWED_STRESS.has(body.stress_level)) {
    errors.push({
      loc: ['body', 'stress_level'],
      msg: 'Stress level must be Low, Medium, High, or Very High.',
    });
  }

  return errors;
}

const model = loadModel();
const app = express();

app.use(express.json());

// Serve static frontend files and read-only Firebase web config explicitly
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/index.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/style.css', (req, res) => {
  res.sendFile(path.join(__dirname, 'style.css'));
});

app.get('/script.mjs', (req, res) => {
  res.sendFile(path.join(__dirname, 'script.mjs'));
});

app.get('/sw.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(__dirname, 'sw.js'));
});

app.get('/firebase-applet-config.json', (req, res) => {
  const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
  if (!fs.existsSync(cfgPath)) {
    return res.status(404).json({ error: 'Firebase configuration not found.' });
  }
  return res.sendFile(cfgPath);
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', rowsLoaded: model.rowCount });
});

app.get('/api/benchmarks', (req, res) => {
  const level = typeof req.query.academic_level === 'string' && ALLOWED_ACADEMIC_LEVELS.has(req.query.academic_level)
    ? req.query.academic_level
    : 'Undergraduate';

  res.json({
    datasetCount: model.rowCount,
    overall: model.overallCohort,
    topQuartile: model.topQuartileCohort,
    cohortName: level,
    cohort: model.cohortByLevel[level] || model.overallCohort,
    platforms: model.platformStats,
  });
});

app.post('/predict', (req, res) => {
  const errors = validateStudentData(req.body);
  if (errors.length > 0) {
    return res.status(422).json({ detail: errors });
  }

  const analysis = model.explainAndRecommend({
    age: Number(req.body.age),
    gender: req.body.gender,
    country: req.body.country.trim(),
    academic_level: req.body.academic_level,
    most_used_platform: req.body.most_used_platform,
    purpose_of_use: req.body.purpose_of_use,
    avg_daily_usage_hours: Number(req.body.avg_daily_usage_hours),
    daily_unlocks: Number(req.body.daily_unlocks),
    study_hours: Number(req.body.study_hours),
    physical_activity_hours: Number(req.body.physical_activity_hours),
    sleep_hours_per_night: Number(req.body.sleep_hours_per_night),
    stress_level: req.body.stress_level,
  });

  return res.json(analysis);
});

app.listen(PORT, HOST, () => {
  console.log(`Mental Health Signal listening on http://${HOST}:${PORT} (${model.rowCount} dataset rows loaded)`);
});
