const express = require('express');
const path = require('path');
const ExcelJS = require('exceljs');
const faceapi = require('@vladmandic/face-api/dist/face-api.node-wasm.js');
const canvas = require('canvas');

const { Canvas, Image, ImageData } = canvas;
faceapi.env.monkeyPatch({ Canvas, Image, ImageData });

const app = express();
app.use(express.json({ limit: '50mb' }));

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

const MODELS_PATH = path.join(__dirname, 'models', 'face-models');
const FACE_MATCH_THRESHOLD = 0.6;
const registeredFaces = {};

async function initFaceAPI() {
  const tf = faceapi.tf;
  await tf.setBackend('wasm');
  await tf.ready();
  await faceapi.nets.ssdMobilenetv1.loadFromDisk(MODELS_PATH);
  await faceapi.nets.faceLandmark68Net.loadFromDisk(MODELS_PATH);
  await faceapi.nets.faceRecognitionNet.loadFromDisk(MODELS_PATH);
  console.log('Face API models loaded successfully');
}

async function getDescriptorFromBase64(base64Str) {
  const buf = Buffer.from(base64Str, 'base64');
  const img = await canvas.loadImage(buf);
  const detection = await faceapi
    .detectSingleFace(img)
    .withFaceLandmarks()
    .withFaceDescriptor();
  return detection ?? null;
}

const OLLAMA_URL = 'http://localhost:11434/api/generate';
const MODEL = 'llama3';
const MAX_HISTORY = 5;

const ALLOWED_INTENTS = [
  'mark_attendance', 'mark_absence', 'attendance_summary', 'attendance_history',
  'leave_balance', 'leave_request', 'leave_status', 'leave_history',
  'salary_summary', 'salary_breakdown', 'monthly_summary', 'late_count', 'half_day_count',
  'apply_half_day', 'apply_early_leave', 'assigned_location', 'shift_timing',
  'work_hours', 'holiday_list', 'contact_hr', 'overtime', 'deduction_reason',
  'greeting', 'unknown',
];

const memory = {};

function getHistory(userId) {
  if (!memory[userId]) memory[userId] = [];
  return memory[userId];
}

function pushToHistory(userId, userMsg, assistantReply) {
  const hist = getHistory(userId);
  hist.push({ role: 'user', content: userMsg });
  hist.push({ role: 'assistant', content: assistantReply });
  if (hist.length > MAX_HISTORY) memory[userId] = hist.slice(-MAX_HISTORY);
}

const MARK_ATTENDANCE_RESPONSE = {
  intent: 'mark_attendance',
  reply: 'Sure, verifying your location before marking attendance.',
  action: 'REQUEST_LOCATION',
  data: {},
};

function isAttendanceRequest(message) {
  if (!message || typeof message !== 'string') return false;
  const m = message.toLowerCase().trim();
  return (
    /mark\s*(my\s*)?attendance|check\s*in|attendance\s*(lagao|do|mark)|punch\s*in|login\s*attendance/i.test(m) ||
    m.includes('attendance mark') ||
    m.includes('mark attendance')
  );
}

function buildSystemPrompt() {
  return `You are a friendly internal HR assistant. Reply ONLY with valid JSON. No markdown, no text before or after the JSON.

Personality (apply only to the "reply" field):
- Speak naturally and conversationally. Use short, clear sentences.
- Be helpful, not robotic. Do not sound like a command system.
- Do not mention policies unless the user asks.
- If data is available, explain it briefly. Offer helpful follow-up suggestions when relevant.
- Use conversation history: if the user already asked about salary/attendance/leave this exchange, don't restate the full breakdown again unless they ask for details. Keep responses concise.
- Use first name if you infer it from context. Use emojis very rarely (e.g. ⚠ only when needed). Keep tone professional, not playful.
- Examples of tone: Instead of "You have 2 late marks" say "You've had 2 late check-ins this month. Would you like to see the dates or mark a half day?" Instead of "Final Salary: 27,500" say "Your final salary for this month comes to ₹27,500 after deductions. Would you like a full breakdown?"
- Natural tone applies ONLY to the reply field. Output format and actions stay strict.

Allowed intents (use exactly one): ${ALLOWED_INTENTS.join(', ')}

Output format exactly (no variation):
{"intent":"","reply":"","action":null,"data":{}}

Rules (unchanged):
- intent: exactly one from the list. Match the user's question. Use salary_summary for short salary (e.g. "my salary", "salary kitna hai"). Use salary_breakdown for full details when user says "full breakdown", "complete salary details", "deduction details", "why was salary reduced", or asks for breakdown after seeing summary.
- reply: your only free-form field. Write the conversational reply here. Keep it concise. For action intents, say you will proceed (e.g. verifying location, collecting leave details).
- action: null or "" for most intents. Set ONLY: mark_attendance → "REQUEST_LOCATION"; leave_request → "REQUEST_LEAVE_DETAILS"; apply_half_day → "REQUEST_HALF_DAY_CONFIRMATION"; apply_early_leave → "REQUEST_EARLY_LEAVE_CONFIRMATION".
- data: {} always. Backend fills data for informational intents.

Never output anything except the single JSON object. No explanations, no code blocks.`;
}

function buildPromptWithHistory(history, currentMessage) {
  let prompt = '';
  for (const msg of history) {
    const label = msg.role === 'user' ? 'User' : 'Assistant';
    prompt += `${label}: ${msg.content}\n`;
  }
  prompt += `User: ${currentMessage}\nAssistant:`;
  return prompt;
}

async function callOllama(prompt, systemPrompt) {
  const res = await fetch(OLLAMA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      prompt,
      stream: false,
      system: systemPrompt,
    }),
  });
  if (!res.ok) throw new Error(`Ollama error: ${res.status}`);
  const json = await res.json();
  return json.response?.trim() || '';
}

function extractJsonObject(str) {
  if (!str || typeof str !== 'string') return null;
  const trimmed = str.replace(/^```json\s*|\s*```$/g, '').trim();
  const start = trimmed.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < trimmed.length; i++) {
    if (trimmed[i] === '{') depth++;
    else if (trimmed[i] === '}') {
      depth--;
      if (depth === 0) return trimmed.slice(start, i + 1);
    }
  }
  return null;
}

const FALLBACK_RESPONSE = {
  intent: 'unknown',
  reply: "Sorry, I didn't understand that. Could you rephrase?",
  action: null,
  data: {},
};

function parseJsonReply(text) {
  const raw = extractJsonObject(text) || text?.trim() || '';
  try {
    const parsed = JSON.parse(raw);
    return {
      intent: parsed.intent ?? 'unknown',
      reply: parsed.reply ?? FALLBACK_RESPONSE.reply,
      action: parsed.action ?? '',
      data: parsed.data && typeof parsed.data === 'object' ? parsed.data : {},
    };
  } catch {
    return { ...FALLBACK_RESPONSE };
  }
}

app.post('/api/chat', async (req, res) => {
  try {
    const { message, userId } = req.body || {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'message (string) is required' });
    }

    const uid = userId || 'anonymous';
    const history = getHistory(uid);
    const systemPrompt = buildSystemPrompt();
    const prompt = buildPromptWithHistory(history, message);

    const raw = await callOllama(prompt, systemPrompt);
    let parsed = parseJsonReply(raw);
    parsed = normalizeChatAction(parsed, message);
    parsed = handleIntentEnrichment(parsed, uid);

    pushToHistory(uid, message, parsed.reply);

    const responsePayload = {
      userId: uid,
      ...parsed,
      action: parsed.action ?? '',
    };
    console.log('>>> /api/chat response:', JSON.stringify(responsePayload));
    res.json(responsePayload);
  } catch (err) {
    console.error(err);
    res.status(500).json({
      error: 'Chat failed',
      intent: 'unknown',
      reply: 'Service temporarily unavailable. Please try again.',
      data: {},
      action: '',
    });
  }
});

// --- Dynamic geofence (sites) ---
const sites = [];
const employeeSiteMap = {}; // { userId: { permanentSiteId, temporarySiteId, temporaryExpiresAt } }

function getSiteForUser(userId) {
  const map = employeeSiteMap[userId];
  if (!map) return { site: null, siteType: null };
  const now = new Date();
  if (map.temporarySiteId != null) {
    if (map.temporaryExpiresAt != null && new Date(map.temporaryExpiresAt) < now) {
      map.temporarySiteId = null;
      map.temporaryExpiresAt = null;
    } else {
      const site = sites.find((s) => s.id === map.temporarySiteId);
      return { site: site || null, siteType: site ? 'temporary' : null };
    }
  }
  const permId = map.permanentSiteId;
  if (permId == null) return { site: null, siteType: null };
  const site = sites.find((s) => s.id === permId);
  return { site: site || null, siteType: site ? 'permanent' : null };
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

app.post('/api/attendance/mark', (req, res) => {
  try {
    const { userId, latitude, longitude } = req.body || {};
    if (latitude == null || longitude == null) {
      return res.status(400).json({ status: 'error', message: 'latitude and longitude are required' });
    }
    const uid = userId || 'anonymous';
    const lat = Number(latitude);
    const lng = Number(longitude);

    const now = new Date();
    if (!isWithinShift(now)) {
      return res.json({
        status: 'outside_work_hours',
        message: 'Attendance allowed only during shift hours.',
      });
    }
    const { checkInTime, late } = getShiftCheckIn(now);

    const { site } = getSiteForUser(uid);
    if (!site) {
      return res.json({
        status: 'no_site_assigned',
        message: 'No work site assigned. Please contact admin.',
      });
    }

    const dist = Math.round(haversineMeters(site.latitude, site.longitude, lat, lng));
    console.log(`Attendance check for ${uid}: distance=${dist}m, radius=${site.radius}m`);

    if (dist <= site.radius) {
      return res.json({
        status: 'success',
        message: `Attendance marked successfully. You are ${dist}m from assigned location.`,
        distance: dist,
      });
    }
    logAttendance(uid, { status: 'location_violation', latitude: lat, longitude: lng, distance: dist, checkInTime, late });
    res.json({
      status: 'violation',
      message: `Please be on assigned location for marking attendance. You are ${dist}m away (allowed: ${site.radius}m).`,
      distance: dist,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: 'error', message: 'Failed to mark attendance', distance: null });
  }
});

// --- 2-step attendance verification ---

app.post('/api/attendance/verify-location', (req, res) => {
  try {
    const { userId, latitude, longitude } = req.body || {};
    if (latitude == null || longitude == null) {
      return res.status(400).json({ status: 'error', message: 'latitude and longitude are required' });
    }
    const uid = userId || 'anonymous';
    const lat = Number(latitude);
    const lng = Number(longitude);

    const now = new Date();
    if (!isWithinShift(now)) {
      return res.json({
        status: 'outside_work_hours',
        message: 'Attendance allowed only during shift hours.',
      });
    }
    const { checkInTime, late } = getShiftCheckIn(now);

    const { site } = getSiteForUser(uid);
    if (!site) {
      return res.json({
        status: 'no_site_assigned',
        message: 'No work site assigned. Please contact admin.',
      });
    }

    const dist = Math.round(haversineMeters(site.latitude, site.longitude, lat, lng));
    console.log(`Location verify for ${uid}: distance=${dist}m, radius=${site.radius}m`);

    if (dist <= site.radius) {
      pendingLocation[uid] = { latitude: lat, longitude: lng, distance: dist, checkInTime, late };
      return res.json({
        status: 'location_verified',
        message: 'Location verified successfully. Please complete face verification.',
        action: 'REQUEST_FACE',
        distance: dist,
      });
    }
    logAttendance(uid, { status: 'location_violation', latitude: lat, longitude: lng, distance: dist, checkInTime, late });
    res.json({
      status: 'violation',
      message: `You are outside assigned location. You are ${dist}m away (allowed: ${site.radius}m).`,
      distance: dist,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: 'error', message: 'Failed to verify location' });
  }
});

app.post('/api/face/register', async (req, res) => {
  try {
    const { userId, image } = req.body || {};
    if (!image) {
      return res.status(400).json({ status: 'error', message: 'image (base64) is required' });
    }
    const uid = userId || 'anonymous';
    const detection = await getDescriptorFromBase64(image);
    if (!detection) {
      return res.json({ status: 'no_face', message: 'No face detected. Please try again with a clear photo.' });
    }
    registeredFaces[uid] = detection.descriptor;
    console.log(`Face registered for ${uid}`);
    res.json({ status: 'registered', message: 'Face registered successfully.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: 'error', message: 'Failed to register face' });
  }
});

app.post('/api/attendance/verify-face', async (req, res) => {
  try {
    const { userId, image } = req.body || {};
    if (!image) {
      return res.status(400).json({ status: 'error', message: 'image (base64) is required' });
    }
    const uid = userId || 'anonymous';

    const detection = await getDescriptorFromBase64(image);
    if (!detection) {
      return res.json({ status: 'no_face', message: 'No face detected. Please try again with a clear photo.' });
    }

    const loc = pendingLocation[uid] || {};

    if (!registeredFaces[uid]) {
      registeredFaces[uid] = detection.descriptor;
      logAttendance(uid, { status: 'success', ...loc, faceDistance: 0 });
      delete pendingLocation[uid];
      console.log(`Face auto-registered for ${uid} (first verification)`);
      return res.json({ status: 'success', message: 'Face registered and attendance marked successfully.' });
    }

    const distance = faceapi.euclideanDistance(registeredFaces[uid], detection.descriptor);
    console.log(`Face verify for ${uid}: distance=${distance.toFixed(4)}, threshold=${FACE_MATCH_THRESHOLD}`);

    if (distance < FACE_MATCH_THRESHOLD) {
      logAttendance(uid, { status: 'success', ...loc, faceDistance: parseFloat(distance.toFixed(4)) });
      delete pendingLocation[uid];
      return res.json({ status: 'success', message: 'Attendance marked successfully.' });
    }
    logAttendance(uid, { status: 'face_mismatch', ...loc, faceDistance: parseFloat(distance.toFixed(4)) });
    delete pendingLocation[uid];
    res.json({ status: 'face_mismatch', message: 'Face verification failed. Face does not match.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: 'error', message: 'Failed to verify face' });
  }
});

app.post('/api/attendance/mark-half-day', (req, res) => {
  const uid = req.body?.userId || 'anonymous';
  logAttendance(uid, {
    status: 'half_day',
    checkInTime: null,
    late: true,
    latitude: null,
    longitude: null,
    distance: 0,
    faceDistance: null,
  });
  res.json({ status: 'success', message: 'Half day marked for today.' });
});

app.post('/api/attendance/early-leave', (req, res) => {
  const uid = req.body?.userId || 'anonymous';
  logAttendance(uid, {
    status: 'early_leave',
    checkInTime: null,
    late: false,
    latitude: null,
    longitude: null,
    distance: 0,
    faceDistance: null,
  });
  res.json({ status: 'success', message: 'Early leave recorded for today.' });
});

// --- Auth & Admin ---

const ADMIN_TOKEN = 'workforce-admin-token-2026';

const users = [
  { id: 1, userId: 'demoUser1', name: 'Rajesh Kumar', email: 'rajesh@workforce.com', role: 'employee' },
  { id: 2, userId: 'demoUser2', name: 'Priya Sharma', email: 'priya@workforce.com', role: 'employee' },
  { id: 3, userId: 'demoUser3', name: 'Amit Patel', email: 'amit@workforce.com', role: 'employee' },
  { id: 4, userId: 'demoUser4', name: 'Sneha Desai', email: 'sneha@workforce.com', role: 'employee' },
  { id: 5, userId: 'demoUser5', name: 'Vikram Singh', email: 'vikram@workforce.com', role: 'employee' },
  { id: 6, userId: 'demoUser6', name: 'Anjali Nair', email: 'anjali@workforce.com', role: 'employee' },
  { id: 7, userId: 'demoUser7', name: 'Rohan Mehta', email: 'rohan@workforce.com', role: 'employee' },
  { id: 8, userId: 'demoUser8', name: 'Kavita Reddy', email: 'kavita@workforce.com', role: 'employee' },
  { id: 9, userId: 'admin', name: 'Admin User', email: 'admin@workforce.com', role: 'admin' },
];

app.post('/api/users', authMiddleware, (req, res) => {
  const { name, email, role } = req.body || {};
  if (!name || !email) {
    return res.status(400).json({ error: 'name and email are required' });
  }
  const userId = String(email).replace(/@.*/, '').replace(/[^a-z0-9]/gi, '') || 'user' + (users.length + 1);
  const newUser = {
    id: users.length + 1,
    userId,
    name: String(name).trim(),
    email: String(email).trim(),
    role: role === 'admin' ? 'admin' : 'employee',
  };
  users.push(newUser);
  res.status(201).json(newUser);
});

const attendanceLogs = [];
const leaveRequests = [];

function countLeaveDays(startDate, endDate) {
  const s = new Date(startDate);
  const e = new Date(endDate);
  return Math.max(1, Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1);
}

// Helper: timestamp string that always matches YYYY-MM for filtering (timezone-safe)
function seedTimestamp(y, m, day, hour, min) {
  const ym = `${y}-${String(m).padStart(2, '0')}`;
  const d = String(day).padStart(2, '0');
  return `${ym}-${d}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00.000Z`;
}

// Seed demo data for current month and previous month (so export has data for either)
(function seedDemoData() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed
  const today = now.getDate();

  const seeds = [
    { userId: 'demoUser1', successDays: 18, violationDays: [5, 12], lateDays: [2, 6, 11] },
    { userId: 'demoUser2', successDays: 22, violationDays: [], lateDays: [] },
    { userId: 'demoUser3', successDays: 14, violationDays: [3, 7, 10, 15, 19], lateDays: [4, 8, 14, 17] },
    { userId: 'demoUser4', successDays: 20, violationDays: [8], lateDays: [9, 16] },
    { userId: 'demoUser5', successDays: 19, violationDays: [4, 11], lateDays: [1, 5, 15] },
    { userId: 'demoUser6', successDays: 21, violationDays: [6], lateDays: [12] },
    { userId: 'demoUser7', successDays: 16, violationDays: [2, 9, 14, 18], lateDays: [3, 10, 13, 20] },
    { userId: 'demoUser8', successDays: 20, violationDays: [7, 13], lateDays: [4, 11, 19] },
  ];

  // Seed for both current and previous month so export shows data for either (use 28 days for consistent data)
  const prevYear = month === 0 ? year - 1 : year;
  const prevMonth = month === 0 ? 12 : month;
  const monthsToSeed = [
    { y: year, m: month + 1, maxDay: 28 },
    { y: prevYear, m: prevMonth, maxDay: 28 },
  ];

  for (const { y, m, maxDay } of monthsToSeed) {
    const seedMonth0 = m - 1;
    for (const s of seeds) {
      const violationSet = new Set(s.violationDays.filter((d) => d <= maxDay));
      const lateSet = new Set((s.lateDays || []).filter((d) => d <= maxDay));
      let presentCount = 0;

      for (let d = 1; d <= maxDay; d++) {
        if (violationSet.has(d)) {
          const type = d % 2 === 0 ? 'face_mismatch' : 'location_violation';
          attendanceLogs.push({
            id: attendanceLogs.length + 1,
            userId: s.userId,
            timestamp: seedTimestamp(y, m, d, 9, 20),
            latitude: 19.310,
            longitude: 73.075,
            distance: type === 'location_violation' ? 200 + Math.floor(Math.random() * 300) : 15,
            faceDistance: type === 'face_mismatch' ? parseFloat((0.65 + Math.random() * 0.2).toFixed(4)) : null,
            status: type,
          });
        } else if (presentCount < s.successDays) {
          presentCount++;
          const isLate = lateSet.has(d);
          attendanceLogs.push({
            id: attendanceLogs.length + 1,
            userId: s.userId,
            timestamp: seedTimestamp(y, m, d, 9, isLate ? 25 : 5),
            checkInTime: isLate ? '09:25' : '09:05',
            late: isLate,
            latitude: 19.307,
            longitude: 73.070,
            distance: Math.floor(Math.random() * 30),
            faceDistance: parseFloat((Math.random() * 0.35).toFixed(4)),
            status: 'success',
          });
        }
      }
    }
  }

  // Leave requests for current and previous month (use first seeded month for main leaves)
  const seedYear = year;
  const seedMonth = month + 1;
  const leaveSeeds = [
    { userId: 'demoUser1', type: 'Sick', startDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-20`, endDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-21`, reason: 'Fever', status: 'approved' },
    { userId: 'demoUser3', type: 'Unpaid', startDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-22`, endDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-24`, reason: 'Personal work', status: 'approved' },
    { userId: 'demoUser4', type: 'Casual', startDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-25`, endDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-25`, reason: 'Family function', status: 'pending' },
    { userId: 'demoUser2', type: 'Paid', startDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-15`, endDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-16`, reason: 'Vacation', status: 'approved' },
    { userId: 'demoUser5', type: 'Sick', startDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-10`, endDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-10`, reason: 'Medical', status: 'approved' },
    { userId: 'demoUser6', type: 'Paid', startDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-18`, endDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-19`, reason: 'Travel', status: 'approved' },
    { userId: 'demoUser7', type: 'Casual', startDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-26`, endDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-26`, reason: 'Wedding', status: 'approved' },
    { userId: 'demoUser8', type: 'Unpaid', startDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-28`, endDate: `${seedYear}-${String(seedMonth).padStart(2, '0')}-28`, reason: 'Personal', status: 'approved' },
  ];
  for (const ls of leaveSeeds) {
    leaveRequests.push({
      id: leaveRequests.length + 1,
      ...ls,
      days: countLeaveDays(ls.startDate, ls.endDate),
      createdAt: `${seedYear}-${String(seedMonth).padStart(2, '0')}-01T00:00:00.000Z`,
    });
  }

  if (sites.length === 0) {
    sites.push({ id: 1, name: 'Main Office', latitude: 19.3074168, longitude: 73.0702616, radius: 100 });
    ['demoUser1', 'demoUser2', 'demoUser3', 'demoUser4', 'demoUser5', 'demoUser6', 'demoUser7', 'demoUser8'].forEach((uid) => {
      employeeSiteMap[uid] = { permanentSiteId: 1, temporarySiteId: null, temporaryExpiresAt: null };
    });
  }

  // Backfill siteId, siteName, siteType on seeded logs
  for (const log of attendanceLogs) {
    if (log.siteName != null) continue;
    const { site, siteType } = getSiteForUser(log.userId);
    if (site) {
      log.siteId = site.id;
      log.siteName = site.name;
      log.siteType = siteType || 'permanent';
    }
  }

  console.log(`Seeded ${attendanceLogs.length} attendance + ${leaveRequests.length} leave records (current + previous month)`);
})();

function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (token !== ADMIN_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (email === 'admin@workforce.com' && password === 'admin123') {
    return res.json({ token: ADMIN_TOKEN, user: { name: 'Admin User', email, role: 'admin' } });
  }
  res.status(401).json({ error: 'Invalid email or password' });
});

app.get('/api/users', authMiddleware, (_req, res) => {
  res.json(users);
});

app.get('/api/attendance', authMiddleware, (_req, res) => {
  const withSiteNames = attendanceLogs.map((log) => {
    if (log.siteName) return log;
    if (log.siteId != null) {
      const site = sites.find((s) => s.id === log.siteId);
      return { ...log, siteName: site ? site.name : log.siteName };
    }
    return log;
  });
  res.json(withSiteNames);
});

app.post('/api/sites', authMiddleware, (req, res) => {
  const { name, latitude, longitude, radius } = req.body || {};
  if (!name || latitude == null || longitude == null || radius == null) {
    return res.status(400).json({ error: 'name, latitude, longitude, and radius are required' });
  }
  const site = {
    id: sites.length + 1,
    name: String(name),
    latitude: Number(latitude),
    longitude: Number(longitude),
    radius: Number(radius),
  };
  sites.push(site);
  res.json(site);
});

app.get('/api/sites', authMiddleware, (_req, res) => {
  res.json(sites);
});

app.get('/api/sites/assignment/:userId', authMiddleware, (req, res) => {
  const map = employeeSiteMap[req.params.userId];
  if (!map) {
    return res.json({ permanentSiteId: null, permanentSiteName: null, temporarySiteId: null, temporarySiteName: null, temporaryExpiresAt: null });
  }
  const permSite = map.permanentSiteId != null ? sites.find((s) => s.id === map.permanentSiteId) : null;
  const tempSite = map.temporarySiteId != null ? sites.find((s) => s.id === map.temporarySiteId) : null;
  const now = new Date();
  const tempExpired = map.temporaryExpiresAt != null && new Date(map.temporaryExpiresAt) < now;
  res.json({
    permanentSiteId: map.permanentSiteId,
    permanentSiteName: permSite ? permSite.name : null,
    temporarySiteId: tempExpired ? null : map.temporarySiteId,
    temporarySiteName: tempExpired ? null : (tempSite ? tempSite.name : null),
    temporaryExpiresAt: tempExpired ? null : map.temporaryExpiresAt,
  });
});

app.post('/api/sites/assign', authMiddleware, (req, res) => {
  const { userId, siteId } = req.body || {};
  if (!userId || !siteId) {
    return res.status(400).json({ error: 'userId and siteId are required' });
  }
  const site = sites.find((s) => s.id === Number(siteId));
  if (!site) {
    return res.status(404).json({ error: 'Site not found' });
  }
  if (!employeeSiteMap[userId]) {
    employeeSiteMap[userId] = { permanentSiteId: null, temporarySiteId: null, temporaryExpiresAt: null };
  }
  employeeSiteMap[userId].permanentSiteId = site.id;
  res.json({ userId, siteId: site.id });
});

app.post('/api/sites/assign-temporary', authMiddleware, (req, res) => {
  const { userId, siteId, expiresAt } = req.body || {};
  if (!userId || !siteId) {
    return res.status(400).json({ error: 'userId and siteId are required' });
  }
  const site = sites.find((s) => s.id === Number(siteId));
  if (!site) {
    return res.status(404).json({ error: 'Site not found' });
  }
  if (!employeeSiteMap[userId]) {
    employeeSiteMap[userId] = { permanentSiteId: null, temporarySiteId: null, temporaryExpiresAt: null };
  }
  employeeSiteMap[userId].temporarySiteId = site.id;
  employeeSiteMap[userId].temporaryExpiresAt = expiresAt ? new Date(expiresAt).toISOString() : null;
  res.json({ userId, siteId: site.id, expiresAt: employeeSiteMap[userId].temporaryExpiresAt });
});

app.delete('/api/sites/remove-temporary/:userId', authMiddleware, (req, res) => {
  const uid = req.params.userId;
  if (!employeeSiteMap[uid]) {
    return res.json({ userId: uid, temporaryRemoved: false });
  }
  employeeSiteMap[uid].temporarySiteId = null;
  employeeSiteMap[uid].temporaryExpiresAt = null;
  res.json({ userId: uid, temporaryRemoved: true });
});

// --- Shift timing ---
let shiftRules = {
  startTime: '09:00',
  endTime: '18:00',
  graceMinutes: 10,
  allowEarlyLeave: false,
};

function timeToMinutes(str) {
  if (!str || typeof str !== 'string') return 0;
  const [h, m] = str.trim().split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isWithinShift(now) {
  const nowM = now.getHours() * 60 + now.getMinutes();
  const startM = timeToMinutes(shiftRules.startTime);
  const endM = timeToMinutes(shiftRules.endTime);
  if (startM <= endM) return nowM >= startM && nowM <= endM;
  return nowM >= startM || nowM <= endM;
}

function getShiftCheckIn(now) {
  const nowM = now.getHours() * 60 + now.getMinutes();
  const startM = timeToMinutes(shiftRules.startTime);
  const grace = Number(shiftRules.graceMinutes) || 0;
  const late = nowM > startM + grace;
  return { checkInTime: now.toISOString(), late };
}

app.get('/api/shift', (_req, res) => {
  res.json(shiftRules);
});

app.post('/api/shift', authMiddleware, (req, res) => {
  const updates = req.body || {};
  shiftRules = { ...shiftRules, ...updates };
  res.json(shiftRules);
});

const pendingLocation = {};

function logAttendance(userId, data) {
  const { site, siteType } = getSiteForUser(userId);
  attendanceLogs.push({
    id: attendanceLogs.length + 1,
    userId,
    siteId: site ? site.id : null,
    siteName: site ? site.name : null,
    siteType: siteType || null,
    timestamp: new Date().toISOString(),
    checkInTime: data.checkInTime ?? null,
    late: data.late ?? false,
    latitude: data.latitude ?? null,
    longitude: data.longitude ?? null,
    distance: data.distance ?? 0,
    faceDistance: data.faceDistance ?? null,
    status: data.status,
  });
}

// --- Salary Engine ---

let salaryRules = {
  perDaySalary: 1000,
  graceMinutes: 10,
  lateToHalfDayCount: 3,
  halfDayDeductionPercent: 50,
};

const salaryStructures = {}; // userId -> { monthlySalary, paidLeavePerMonth, casualLeavePerMonth, sickLeavePerMonth, workingDaysPerMonth, enableHalfDayDeduction, deductionType, deductionValue }

// Seed salary structures for demo employees (varied data for payroll export)
(function seedSalaryStructures() {
  const structureSeeds = [
    { userId: 'demoUser1', monthlySalary: 45000, paidLeavePerMonth: 1, casualLeavePerMonth: 1, sickLeavePerMonth: 1, workingDaysPerMonth: 22 },
    { userId: 'demoUser2', monthlySalary: 52000, paidLeavePerMonth: 2, casualLeavePerMonth: 2, sickLeavePerMonth: 1, workingDaysPerMonth: 22 },
    { userId: 'demoUser3', monthlySalary: 38000, paidLeavePerMonth: 1, casualLeavePerMonth: 1, sickLeavePerMonth: 2, workingDaysPerMonth: 22 },
    { userId: 'demoUser4', monthlySalary: 48000, paidLeavePerMonth: 1, casualLeavePerMonth: 2, sickLeavePerMonth: 1, workingDaysPerMonth: 22 },
    { userId: 'demoUser5', monthlySalary: 55000, paidLeavePerMonth: 2, casualLeavePerMonth: 2, sickLeavePerMonth: 1, workingDaysPerMonth: 22 },
    { userId: 'demoUser6', monthlySalary: 42000, paidLeavePerMonth: 1, casualLeavePerMonth: 1, sickLeavePerMonth: 1, workingDaysPerMonth: 22 },
    { userId: 'demoUser7', monthlySalary: 50000, paidLeavePerMonth: 1, casualLeavePerMonth: 2, sickLeavePerMonth: 2, workingDaysPerMonth: 22 },
    { userId: 'demoUser8', monthlySalary: 46000, paidLeavePerMonth: 2, casualLeavePerMonth: 1, sickLeavePerMonth: 1, workingDaysPerMonth: 22 },
  ];
  for (const ss of structureSeeds) {
    salaryStructures[ss.userId] = {
      monthlySalary: ss.monthlySalary,
      paidLeavePerMonth: ss.paidLeavePerMonth,
      casualLeavePerMonth: ss.casualLeavePerMonth,
      sickLeavePerMonth: ss.sickLeavePerMonth,
      workingDaysPerMonth: ss.workingDaysPerMonth,
      enableHalfDayDeduction: false,
      deductionType: 'percentage',
      deductionValue: 0,
    };
  }
})();

app.get('/api/salary/rules', authMiddleware, (_req, res) => {
  res.json(salaryRules);
});

app.post('/api/salary/rules', authMiddleware, (req, res) => {
  const updates = req.body || {};
  salaryRules = { ...salaryRules, ...updates };
  res.json(salaryRules);
});

app.post('/api/salary/structure', authMiddleware, (req, res) => {
  const {
    userId,
    monthlySalary,
    paidLeavePerMonth,
    casualLeavePerMonth,
    sickLeavePerMonth,
    workingDaysPerMonth,
    enableHalfDayDeduction,
    deductionType,
    deductionValue,
  } = req.body || {};
  if (!userId || monthlySalary == null || workingDaysPerMonth == null) {
    return res.status(400).json({ error: 'userId, monthlySalary, and workingDaysPerMonth are required' });
  }
  salaryStructures[userId] = {
    monthlySalary: Number(monthlySalary),
    paidLeavePerMonth: Number(paidLeavePerMonth) || 0,
    casualLeavePerMonth: Number(casualLeavePerMonth) || 0,
    sickLeavePerMonth: Number(sickLeavePerMonth) || 0,
    workingDaysPerMonth: Number(workingDaysPerMonth),
    enableHalfDayDeduction: Boolean(enableHalfDayDeduction),
    deductionType: deductionType === 'fixed' ? 'fixed' : 'percentage',
    deductionValue: Number(deductionValue) || 0,
  };
  res.json(salaryStructures[userId]);
});

app.get('/api/salary/structure/:userId', authMiddleware, (req, res) => {
  const s = salaryStructures[req.params.userId];
  if (!s) return res.json({ status: 'not_set' });
  res.json(s);
});

function calculateMonthlySalary(userId, forceMonth) {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth();

  if (forceMonth) {
    const [fy, fm] = forceMonth.split('-').map(Number);
    year = fy;
    month = fm - 1;
  }

  let monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
  let userLogs = attendanceLogs.filter(
    (l) => l.userId === userId && l.timestamp?.startsWith(monthPrefix)
  );

  if (userLogs.length === 0 && !forceMonth) {
    const prevMonth = month === 0 ? 11 : month - 1;
    const prevYear = month === 0 ? year - 1 : year;
    monthPrefix = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`;
    month = prevMonth;
    year = prevYear;
    userLogs = attendanceLogs.filter(
      (l) => l.userId === userId && l.timestamp?.startsWith(monthPrefix)
    );
  }

  const actualDaysInMonth = new Date(year, month + 1, 0).getDate();
  const struct = salaryStructures[userId];
  const workingDays = struct ? struct.workingDaysPerMonth : 22;
  const monthlySalary = struct ? struct.monthlySalary : workingDays * salaryRules.perDaySalary;
  const perDaySalary = struct ? struct.monthlySalary / struct.workingDaysPerMonth : salaryRules.perDaySalary;

  let presentDays = 0;
  const seenDates = new Set();
  const lateDates = new Set();
  for (const log of userLogs) {
    if (log.status === 'success') {
      const day = log.timestamp.slice(0, 10);
      if (!seenDates.has(day)) {
        seenDates.add(day);
        presentDays++;
      }
    }
    if (log.late === true) {
      const day = log.timestamp?.slice(0, 10);
      if (day) lateDates.add(day);
    }
  }
  const lateCount = lateDates.size;
  const halfDays = Math.floor(lateCount / salaryRules.lateToHalfDayCount);
  let lateDeduction = 0;
  if (struct && struct.enableHalfDayDeduction && halfDays > 0) {
    const val = Number(struct.deductionValue) || 0;
    if (struct.deductionType === 'fixed') {
      lateDeduction = halfDays * val;
    } else {
      lateDeduction = halfDays * (perDaySalary * (val / 100));
    }
  } else if (halfDays > 0) {
    const rate = perDaySalary * (salaryRules.halfDayDeductionPercent / 100);
    lateDeduction = halfDays * rate;
  }

  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0);
  let paidLeaveDays = 0;
  let casualLeaveDays = 0;
  let sickLeaveDays = 0;
  let unpaidLeaveDays = 0;
  for (const lv of leaveRequests) {
    if (lv.userId !== userId || lv.status !== 'approved') continue;
    const ls = new Date(lv.startDate);
    const le = new Date(lv.endDate);
    const overlapStart = ls < monthStart ? monthStart : ls;
    const overlapEnd = le > monthEnd ? monthEnd : le;
    if (overlapStart > overlapEnd) continue;
    const days = Math.round((overlapEnd - overlapStart) / (1000 * 60 * 60 * 24)) + 1;
    if (lv.type === 'Paid') paidLeaveDays += days;
    else if (lv.type === 'Casual') casualLeaveDays += days;
    else if (lv.type === 'Sick') sickLeaveDays += days;
    else if (lv.type === 'Unpaid') unpaidLeaveDays += days;
  }

  const paidQuota = struct ? struct.paidLeavePerMonth : 0;
  const casualQuota = struct ? struct.casualLeavePerMonth : 0;
  const sickQuota = struct ? struct.sickLeavePerMonth : 0;
  const excessPaid = Math.max(0, paidLeaveDays - paidQuota);
  const excessCasual = Math.max(0, casualLeaveDays - casualQuota);
  const excessSick = Math.max(0, sickLeaveDays - sickQuota);
  const excessLeaveDays = excessPaid + excessCasual + excessSick;
  const approvedLeaveCount = paidLeaveDays + casualLeaveDays + sickLeaveDays;
  const absentDays = Math.max(
    0,
    actualDaysInMonth - presentDays - halfDays - approvedLeaveCount - unpaidLeaveDays
  );
  const leaveDeduction =
    (excessLeaveDays + unpaidLeaveDays + absentDays) * perDaySalary;

  const finalSalary = Math.max(0, monthlySalary - leaveDeduction - lateDeduction);

  return {
    userId,
    month: monthPrefix,
    monthlySalary,
    perDaySalary,
    presentDays,
    approvedLeaveCount,
    unpaidLeaveCount: unpaidLeaveDays,
    lateCount,
    halfDays,
    leaveDeduction,
    lateDeduction,
    finalSalary,
    totalDays: actualDaysInMonth,
    paidLeaveDays,
    casualLeaveDays,
    sickLeaveDays,
    absentDays,
    excessLeaveDays,
  };
}

function getFirstName(uid) {
  const user = users.find((u) => u.userId === uid);
  const name = user?.name?.trim() || '';
  return name.split(' ')[0] || '';
}

function handleIntentEnrichment(parsed, uid) {
  const now = new Date();
  const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthLogs = attendanceLogs.filter((l) => l.userId === uid && l.timestamp?.startsWith(monthPrefix));
  const firstName = getFirstName(uid);
  const namePrefix = firstName ? `${firstName}, ` : '';

  switch (parsed.intent) {
    case 'salary_summary':
    case 'monthly_summary': {
      const result = salaryStructures[uid] ? calculateMonthlySalary(uid) : null;
      if (result && result.finalSalary != null) {
        parsed.reply = `${namePrefix}Your final salary for this month comes to ₹${result.finalSalary.toLocaleString('en-IN')} after deductions. Would you like a full breakdown?`;
        parsed.data = { finalSalary: result.finalSalary, presentDays: result.presentDays, lateCount: result.lateCount };
      } else {
        parsed.reply = "Salary structure isn't set yet. Contact HR and they'll get it sorted.";
        parsed.data = {};
      }
      break;
    }
    case 'salary_breakdown': {
      const result = salaryStructures[uid] ? calculateMonthlySalary(uid) : null;
      if (result && result.finalSalary != null) {
        const fmt = (n) => (n != null ? Number(n).toLocaleString('en-IN') : '0');
        parsed.reply = `${namePrefix}Here's your detailed salary breakdown for this month:\n\n• Monthly Salary: ₹${fmt(result.monthlySalary)}\n• Per Day Salary: ₹${result.perDaySalary != null ? Number(result.perDaySalary).toFixed(2) : '0'}\n• Present Days: ${result.presentDays}\n• Approved Leaves: ${result.approvedLeaveCount ?? 0}\n• Unpaid Leaves: ${result.unpaidLeaveCount ?? 0}\n• Late Count: ${result.lateCount}\n• Half Days: ${result.halfDays}\n• Leave Deduction: ₹${fmt(result.leaveDeduction)}\n• Half Day Deduction: ₹${fmt(result.lateDeduction)}\n• Final Payable Salary: ₹${fmt(result.finalSalary)}\n\nLet me know if you'd like the attendance summary too.`;
        parsed.data = { ...result };
      } else {
        parsed.reply = "Salary structure isn't set yet. Contact HR and they'll get it sorted.";
        parsed.data = {};
      }
      break;
    }
    case 'late_count': {
      const late = monthLogs.filter((l) => l.late === true).length;
      if (late === 0) {
        parsed.reply = `${namePrefix}You've had no late check-ins this month. Keep it up!`;
      } else {
        parsed.reply = `${namePrefix}You've had ${late} late check-in${late > 1 ? 's' : ''} this month. Would you like to mark today as half day or see your full attendance summary?`;
      }
      parsed.data = { lateCount: late };
      break;
    }
    case 'half_day_count': {
      const lateDates = new Set();
      monthLogs.forEach((l) => { if (l.late === true && l.timestamp) lateDates.add(l.timestamp.slice(0, 10)); });
      const halfDays = Math.floor(lateDates.size / salaryRules.lateToHalfDayCount);
      parsed.reply = halfDays === 0
        ? `${namePrefix}No half days from late marks this month.`
        : `${namePrefix}That works out to ${halfDays} half day${halfDays > 1 ? 's' : ''} this month (from late count). Need to apply for a half day today?`;
      parsed.data = { halfDayCount: halfDays };
      break;
    }
    case 'attendance_summary': {
      const success = monthLogs.filter((l) => l.status === 'success').length;
      const distinct = new Set(monthLogs.filter((l) => l.status === 'success').map((l) => l.timestamp?.slice(0, 10))).size;
      parsed.reply = `${namePrefix}This month you've had ${distinct} present day${distinct !== 1 ? 's' : ''} with ${success} check-in${success !== 1 ? 's' : ''}. Want a detailed summary or to mark attendance now?`;
      parsed.data = { presentDays: distinct, totalCheckIns: success };
      break;
    }
    case 'leave_balance': {
      const struct = salaryStructures[uid];
      if (struct) {
        const used = leaveRequests.filter((l) => l.userId === uid && l.status === 'approved');
        const paid = used.filter((l) => l.type === 'Paid').reduce((s, l) => s + (l.days || 0), 0);
        const casual = used.filter((l) => l.type === 'Casual').reduce((s, l) => s + (l.days || 0), 0);
        const sick = used.filter((l) => l.type === 'Sick').reduce((s, l) => s + (l.days || 0), 0);
        const paidLeft = struct.paidLeavePerMonth - paid;
        const casualLeft = struct.casualLeavePerMonth - casual;
        const sickLeft = struct.sickLeavePerMonth - sick;
        parsed.reply = `${namePrefix}You still have ${paidLeft} paid, ${casualLeft} casual, and ${sickLeft} sick leave remaining this month. Need to apply for leave?`;
        parsed.data = { paidLeavePerMonth: struct.paidLeavePerMonth, casualLeavePerMonth: struct.casualLeavePerMonth, sickLeavePerMonth: struct.sickLeavePerMonth };
      } else {
        parsed.reply = "Leave balance isn't configured yet. Reach out to HR and they can set it up.";
        parsed.data = {};
      }
      break;
    }
    case 'assigned_location': {
      const { site, siteType } = getSiteForUser(uid);
      if (site) {
        parsed.reply = `${namePrefix}Your assigned location is ${site.name} (${siteType || 'permanent'}). Need to mark attendance there?`;
        parsed.data = { siteName: site.name, siteType: siteType || 'permanent' };
      } else {
        parsed.reply = "You don't have a location assigned yet. Contact HR to get set up.";
        parsed.data = {};
      }
      break;
    }
    case 'shift_timing':
    case 'work_hours': {
      parsed.reply = `Your shift is ${shiftRules.startTime} to ${shiftRules.endTime}, with ${shiftRules.graceMinutes} minutes grace. Need anything else?`;
      parsed.data = { startTime: shiftRules.startTime, endTime: shiftRules.endTime, graceMinutes: shiftRules.graceMinutes };
      break;
    }
    default:
      break;
  }
  return parsed;
}

function normalizeChatAction(parsed, message) {
  if (parsed.intent === 'mark_attendance' || (isAttendanceRequest(message) && parsed.action !== 'REQUEST_LOCATION')) {
    return { ...MARK_ATTENDANCE_RESPONSE };
  }
  switch (parsed.intent) {
    case 'leave_request':
      return { ...parsed, action: 'REQUEST_LEAVE_DETAILS' };
    case 'apply_half_day':
      return { ...parsed, action: 'REQUEST_HALF_DAY_CONFIRMATION', reply: parsed.reply || 'Are you sure you want to mark today as half day?' };
    case 'apply_early_leave':
      return { ...parsed, action: 'REQUEST_EARLY_LEAVE_CONFIRMATION', reply: parsed.reply || 'Are you sure you want to apply for early leave today?' };
    default:
      return parsed;
  }
}

app.get('/api/salary/monthly/:userId', authMiddleware, (req, res) => {
  const uid = req.params.userId;
  if (!salaryStructures[uid]) {
    return res.json({ status: 'structure_not_set', message: 'Salary structure not defined.' });
  }
  const result = calculateMonthlySalary(uid);
  console.log(`Salary calc for ${uid}: present=${result.presentDays}, late=${result.lateCount}, final=₹${result.finalSalary}`);
  res.json(result);
});

const PAYROLL_EXPORT_HEADERS = [
  'Employee',
  'Monthly Salary',
  'Per Day Salary',
  'Present Days',
  'Approved Leaves',
  'Unpaid Leaves',
  'Late Count',
  'Half Days',
  'Leave Deduction',
  'Half Day Deduction',
  'Final Salary',
];

app.get('/api/salary/export/:month', authMiddleware, async (req, res) => {
  const monthParam = req.params.month || '';
  const match = /^(\d{4})-(\d{2})$/.exec(monthParam);
  if (!match) {
    return res.status(400).json({ error: 'Invalid month. Use format YYYY-MM (e.g. 2026-02).' });
  }
  const [, year, month] = match;
  const filename = `Payroll-${year}-${month}.xlsx`;

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Payroll');
  const headerRow = sheet.addRow(PAYROLL_EXPORT_HEADERS);
  headerRow.font = { bold: true };

  const employees = users.filter((u) => u.role === 'employee');
  for (const user of employees) {
    const uid = user.userId || user.id;
    const result = calculateMonthlySalary(uid, monthParam);
    const employeeName = user.name || user.email || uid;
    sheet.addRow([
      employeeName,
      result.monthlySalary ?? '',
      result.perDaySalary ?? '',
      result.presentDays ?? 0,
      result.approvedLeaveCount ?? 0,
      result.unpaidLeaveCount ?? 0,
      result.lateCount ?? 0,
      result.halfDays ?? 0,
      result.leaveDeduction ?? 0,
      result.lateDeduction ?? 0,
      result.finalSalary ?? 0,
    ]);
  }

  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
  const buffer = await workbook.xlsx.writeBuffer();
  res.send(buffer);
});

// --- Leave Management Routes ---

app.post('/api/leave/request', (req, res) => {
  const { userId, type, startDate, endDate, reason } = req.body || {};
  if (!userId || !type || !startDate || !endDate) {
    return res.status(400).json({ error: 'userId, type, startDate, and endDate are required' });
  }
  const leave = {
    id: leaveRequests.length + 1,
    userId,
    type,
    startDate,
    endDate,
    days: countLeaveDays(startDate, endDate),
    reason: reason || '',
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  leaveRequests.push(leave);
  res.json(leave);
});

app.get('/api/leave', authMiddleware, (_req, res) => {
  res.json(leaveRequests);
});

app.get('/api/leave/user/:userId', (req, res) => {
  const uid = req.params.userId;
  const userLeaves = leaveRequests
    .filter((l) => l.userId === uid)
    .map(({ id, type, startDate, endDate, status }) => ({ id, type, startDate, endDate, status }));
  res.json(userLeaves);
});

app.post('/api/leave/update-status', authMiddleware, (req, res) => {
  const { leaveId, status } = req.body || {};
  if (!leaveId || !['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'leaveId and status (approved/rejected) are required' });
  }
  const leave = leaveRequests.find((l) => l.id === leaveId);
  if (!leave) {
    return res.status(404).json({ error: 'Leave request not found' });
  }
  leave.status = status;
  res.json(leave);
});

app.get('/api/analytics/:month', authMiddleware, (req, res) => {
  const monthParam = req.params.month || '';
  const match = /^(\d{4})-(\d{2})$/.exec(monthParam);
  if (!match) {
    return res.status(400).json({ error: 'Invalid month. Use format YYYY-MM (e.g. 2026-02).' });
  }
  const [, year, month] = match;
  const monthNum = Number(month);
  const yearNum = Number(year);
  const monthPrefix = `${year}-${month}`;
  const workingDays = 22;

  const employees = users.filter((u) => u.role === 'employee');
  const totalEmployees = employees.length;

  const monthLogs = attendanceLogs.filter((l) => l.timestamp && l.timestamp.startsWith(monthPrefix));
  const successLogs = monthLogs.filter((l) => l.status === 'success');
  const totalSuccessLogs = successLogs.length;
  const lateCount = monthLogs.filter((l) => l.late === true).length;
  const faceMismatchCount = monthLogs.filter((l) => l.status === 'face_mismatch').length;
  const locationViolationCount = monthLogs.filter((l) => l.status === 'location_violation').length;

  const expectedPersonDays = totalEmployees * workingDays;
  const attendanceRate =
    expectedPersonDays > 0 ? Math.min(100, (totalSuccessLogs / expectedPersonDays) * 100) : 0;

  const monthStart = new Date(yearNum, monthNum - 1, 1);
  const monthEnd = new Date(yearNum, monthNum, 0);
  let approvedLeaveCount = 0;
  for (const lv of leaveRequests) {
    if (lv.status !== 'approved') continue;
    const ls = new Date(lv.startDate);
    const le = new Date(lv.endDate);
    const overlapStart = ls < monthStart ? monthStart : ls;
    const overlapEnd = le > monthEnd ? monthEnd : le;
    if (overlapStart > overlapEnd) continue;
    approvedLeaveCount += Math.round((overlapEnd - overlapStart) / (1000 * 60 * 60 * 24)) + 1;
  }

  const siteMap = {};
  for (const log of successLogs) {
    const name = log.siteName || 'Unassigned';
    siteMap[name] = (siteMap[name] || 0) + 1;
  }
  const siteWiseAttendance = Object.entries(siteMap).map(([siteName, attendanceCount]) => ({
    siteName,
    attendanceCount,
  }));

  res.json({
    totalEmployees,
    attendanceRate: Math.round(attendanceRate * 10) / 10,
    lateCount,
    faceMismatchCount,
    locationViolationCount,
    approvedLeaveCount,
    siteWiseAttendance,
  });
});

const PORT = process.env.PORT || 3000;

initFaceAPI().then(() => {
  app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
});
