# Workforce Automation Demo

A full-stack **HR automation demo** with an AI chatbot (Llama 3), mobile attendance (location + face), leave management, payroll, site management, and an admin dashboard. Built for demonstration and learning.

---

## Table of Contents

- [Features](#features)
- [Project Architecture](#project-architecture)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Data Schema (In-Memory)](#data-schema-in-memory)
- [System Flows](#system-flows)
- [API Reference](#api-reference)
- [Setup & Installation](#setup--installation)
- [Configuration](#configuration)
- [Demo Credentials](#demo-credentials)

---

## Features

| Area | Capabilities |
|------|--------------|
| **AI Chatbot** | HR assistant via Llama 3 (Ollama); intents: attendance, leave, salary, shift, location, half-day, early leave; structured JSON; conversational tone |
| **Attendance** | 2-step verification: geofence (site-based) → face verification; shift timing; late/half-day; mark half-day & early leave |
| **Sites** | Create sites (name, lat, lng, radius); assign employees (permanent/temporary with expiry); attendance validated per site |
| **Leave** | Request leave (Paid/Casual/Sick/Unpaid); approve/reject from admin; leave balance; status polling in app |
| **Payroll** | Global salary rules; per-employee salary structure; monthly salary calc (present, late, leaves, deductions); Excel export (ExcelJS) |
| **Admin Dashboard** | Login; dashboard (stats, site cards); employees; attendance logs; payroll & salary structure; leave approval; site management; analytics (Recharts) |
| **Mobile App** | Biometric lock; chat UI; location + camera for attendance; leave form; half-day/early-leave confirmations; keyboard handling |

---

## Project Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           WORKFORCE AUTOMATION                                │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   ┌──────────────────┐     HTTP/REST      ┌─────────────────────────────┐  │
│   │   Mobile App     │ ◄────────────────► │      Node.js Backend         │  │
│   │   (Expo/RN)      │   API + Auth       │      (Express)               │  │
│   │                  │                    │                              │  │
│   │ • Chat UI        │                    │ • Chat (Ollama/Llama 3)      │  │
│   │ • Location       │                    │ • Face API (WASM)            │  │
│   │ • Camera         │                    │ • Attendance / Sites         │  │
│   │ • Biometric      │                    │ • Leave / Payroll / Shift    │  │
│   └──────────────────┘                    │ • In-memory store (no DB)  │  │
│            │                               └──────────────┬──────────────┘  │
│            │                                              │                 │
│            │ same API base                                 │                 │
│            ▼                                              │                 │
│   ┌──────────────────┐                                    │                 │
│   │ Admin Dashboard  │ ◄──────────────────────────────────┘                 │
│   │ (React SPA)      │   Bearer token (admin)                                │
│   │                  │                                                      │
│   │ • Dashboard      │   ┌─────────────┐                                    │
│   │ • Employees      │   │   Ollama    │  (localhost:11434)                 │
│   │ • Attendance     │   │  Llama 3    │  Used by backend for chat         │
│   │ • Payroll/Export │   └─────────────┘                                    │
│   │ • Leaves/Sites   │                                                      │
│   │ • Analytics      │                                                      │
│   └──────────────────┘                                                      │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

**High-level:**

- **Backend** is the single source of truth: in-memory arrays/objects for users, attendance, leaves, sites, salary, shift. No database.
- **Mobile app** talks to the backend for chat, attendance (location → face), leave requests, and status polling.
- **Admin dashboard** uses the same backend with admin auth for CRUD and reports.
- **Ollama** (Llama 3) runs locally and is called by the backend for chat intent + reply.

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Backend** | Node.js, Express, Ollama (Llama 3), @vladmandic/face-api (WASM), canvas, ExcelJS |
| **Mobile** | Expo (SDK 54), React Native, TypeScript, Expo Router, expo-location, expo-camera, expo-local-authentication, Axios |
| **Admin UI** | React 19, React Router 7, Axios, Recharts |
| **AI** | Llama 3 via Ollama (local); structured JSON responses |
| **Face** | Face-api.js (WASM backend); Euclidean distance threshold 0.6 |
| **Storage** | In-memory only (no DB) |

---

## Project Structure

```
workforce/
├── server.js                 # Backend: API, chat, attendance, face, leave, payroll, sites, analytics
├── package.json              # Backend deps (express, face-api, exceljs, etc.)
├── models/
│   └── face-models/          # SSD MobileNet, FaceLandmark68, FaceRecognition (for face-api)
├── admin-dashboard/          # React SPA
│   ├── src/
│   │   ├── App.js
│   │   ├── components/
│   │   │   ├── Layout.js
│   │   │   └── Layout.css
│   │   ├── pages/
│   │   │   ├── LoginPage.js
│   │   │   ├── DashboardPage.js
│   │   │   ├── EmployeesPage.js
│   │   │   ├── AttendancePage.js
│   │   │   ├── PayrollPage.js
│   │   │   ├── LeavePage.js
│   │   │   ├── SiteManagementPage.js
│   │   │   └── AnalyticsPage.js
│   │   └── index.js
│   └── package.json
├── mobile-app/               # Expo React Native
│   ├── app/
│   │   ├── _layout.tsx       # Biometric gate, tabs
│   │   └── (tabs)/
│   │       └── index.tsx     # Chat tab
│   ├── components/
│   │   └── chat-screen.tsx   # Chat UI, location/face flow, leave/half-day/early-leave
│   └── package.json
└── README.md
```

---

## Data Schema (In-Memory)

There is **no database**. All state lives in server memory (arrays/objects in `server.js`). Schema below describes their shape.

### Users

```ts
users: Array<{
  id: number;
  userId: string;      // e.g. "demoUser1", "admin"
  name: string;
  email: string;
  role: "employee" | "admin";
}>
```

### Sites

```ts
sites: Array<{
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;      // meters
}>

employeeSiteMap: Record<string, {
  permanentSiteId: number | null;
  temporarySiteId: number | null;
  temporaryExpiresAt: string | null;  // ISO date
}>
```

### Attendance logs

```ts
attendanceLogs: Array<{
  id: number;
  userId: string;
  siteId: number | null;
  siteName: string | null;
  siteType: "permanent" | "temporary" | null;
  timestamp: string;   // ISO
  checkInTime: string | null;
  late: boolean;
  latitude: number | null;
  longitude: number | null;
  distance: number;
  faceDistance: number | null;
  status: "success" | "location_violation" | "face_mismatch" | "half_day" | "early_leave";
}>
```

### Leave requests

```ts
leaveRequests: Array<{
  id: number;
  userId: string;
  type: "Paid" | "Casual" | "Sick" | "Unpaid";
  startDate: string;   // YYYY-MM-DD
  endDate: string;
  days: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}>
```

### Shift rules

```ts
shiftRules: {
  startTime: string;   // "09:00"
  endTime: string;     // "18:00"
  graceMinutes: number;
  allowEarlyLeave: boolean;
}
```

### Salary

```ts
salaryRules: {
  perDaySalary: number;
  graceMinutes: number;
  lateToHalfDayCount: number;
  halfDayDeductionPercent: number;
}

salaryStructures: Record<string, {
  monthlySalary: number;
  paidLeavePerMonth: number;
  casualLeavePerMonth: number;
  sickLeavePerMonth: number;
  workingDaysPerMonth: number;
  enableHalfDayDeduction?: boolean;
  deductionType?: "percentage" | "fixed";
  deductionValue?: number;
}>
```

### Face & chat

```ts
registeredFaces: Record<string, Float32Array>   // userId -> descriptor
memory: Record<string, Array<{ role, content }>>  // chat history per userId
```

---

## System Flows

### 1. Attendance flow (2-step)

```mermaid
sequenceDiagram
  participant User
  participant App
  participant Backend
  participant Ollama

  User->>App: "mark attendance"
  App->>Backend: POST /api/chat { message }
  Backend->>Ollama: prompt + system
  Ollama-->>Backend: JSON { intent: mark_attendance, action: REQUEST_LOCATION }
  Backend-->>App: { action: REQUEST_LOCATION, reply }
  App->>App: Get GPS
  App->>Backend: POST /api/attendance/verify-location { userId, lat, lng }
  Backend->>Backend: getSiteForUser, haversine, shift check
  alt within site & shift
    Backend-->>App: { action: REQUEST_FACE }
    App->>App: Open camera, capture selfie
    App->>Backend: POST /api/attendance/verify-face { userId, image }
    Backend->>Backend: face-api match / auto-register
    Backend->>Backend: logAttendance(success)
    Backend-->>App: Attendance marked
  else outside site / violation
    Backend-->>App: location_violation / no_site / outside_work_hours
  end
```

### 2. Chat → actions flow

```mermaid
flowchart LR
  A[User message] --> B[POST /api/chat]
  B --> C[Ollama Llama 3]
  C --> D[JSON: intent, reply, action, data]
  D --> E{Normalize + Enrich}
  E --> F[Response to app]

  F --> G{action?}
  G -->|REQUEST_LOCATION| H[App: get GPS → verify-location]
  G -->|REQUEST_LEAVE_DETAILS| I[App: show leave form]
  G -->|REQUEST_HALF_DAY_CONFIRMATION| J[App: confirm → mark-half-day]
  G -->|REQUEST_EARLY_LEAVE_CONFIRMATION| K[App: confirm → early-leave]
  G -->|none| L[Show reply only]
```

### 3. Leave request & approval flow

```mermaid
sequenceDiagram
  participant Employee
  participant App
  participant Backend
  participant Admin

  Employee->>App: Apply leave (form)
  App->>Backend: POST /api/leave/request
  Backend-->>App: leave { status: pending }
  loop Poll
    App->>Backend: GET /api/leave/user/:userId
    Backend-->>App: list of leaves
    App->>App: If status changed → notify in chat
  end
  Admin->>Backend: GET /api/leave (auth)
  Admin->>Backend: POST /api/leave/update-status { leaveId, approved }
  Backend-->>Admin: updated leave
  Next poll: App sees approved → "Your leave has been approved"
```

### 4. Payroll & export flow

```mermaid
flowchart TB
  subgraph Admin
    A[Payroll page]
    B[Set salary structure]
    C[Generate salary]
    D[Export Excel]
  end
  subgraph Backend
    E[salaryStructures]
    F[attendanceLogs]
    G[leaveRequests]
    H[calculateMonthlySalary]
    I[ExcelJS workbook]
  end
  A --> B --> E
  A --> C --> H
  H --> F
  H --> G
  H --> E
  A --> D --> H
  D --> I --> D
```

### 5. Site & geofence flow

```mermaid
flowchart LR
  Admin[Admin: Create site] --> sites[sites array]
  Admin --> Assign[Assign employee]
  Assign --> employeeSiteMap[employeeSiteMap]
  Employee[Employee: mark attendance] --> getSite[getSiteForUser]
  getSite --> employeeSiteMap
  getSite --> sites
  getSite --> Haversine[haversine ≤ radius?]
  Haversine -->|yes| Face[Request face]
  Haversine -->|no| Violation[location_violation]
```

---

## API Reference

Base URL: `http://localhost:3000` (or your server IP). Admin routes need header: `Authorization: Bearer <ADMIN_TOKEN>`.

### Chat & face

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/chat` | No | Send message; returns `{ intent, reply, action, data }` |
| POST | `/api/face/register` | No | Register face (base64 image) for userId |
| POST | `/api/attendance/verify-face` | No | Verify face and complete attendance |

### Attendance

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/attendance/mark` | No | Legacy: mark with lat/lng only |
| POST | `/api/attendance/verify-location` | No | Step 1: validate geofence, return REQUEST_FACE or violation |
| POST | `/api/attendance/mark-half-day` | No | Mark half day for userId |
| POST | `/api/attendance/early-leave` | No | Record early leave for userId |
| GET | `/api/attendance` | Admin | List all attendance logs |

### Auth & users

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/auth/login` | No | Body: `{ email, password }`; returns token (demo: admin@workforce.com / admin123) |
| GET | `/api/users` | Admin | List users |
| POST | `/api/users` | Admin | Create user: `{ name, email, role }` |

### Sites

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/sites` | Admin | List sites |
| POST | `/api/sites` | Admin | Create site: `{ name, latitude, longitude, radius }` |
| GET | `/api/sites/assignment/:userId` | Admin | Get assignment for user |
| POST | `/api/sites/assign` | Admin | Permanent: `{ userId, siteId }` |
| POST | `/api/sites/assign-temporary` | Admin | Temporary: `{ userId, siteId, expiresAt? }` |
| DELETE | `/api/sites/remove-temporary/:userId` | Admin | Clear temporary assignment |

### Shift

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/shift` | No | Get shift rules |
| POST | `/api/shift` | Admin | Update shift rules |

### Salary

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/salary/rules` | Admin | Global salary rules |
| POST | `/api/salary/rules` | Admin | Update rules |
| POST | `/api/salary/structure` | Admin | Set per-user structure |
| GET | `/api/salary/structure/:userId` | Admin | Get structure (or `not_set`) |
| GET | `/api/salary/monthly/:userId` | Admin | Monthly salary breakdown |
| GET | `/api/salary/export/:month` | Admin | Excel payroll (e.g. `2026-02`) |

### Leave

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/leave/request` | No | Body: `{ userId, type, startDate, endDate, reason? }` |
| GET | `/api/leave` | Admin | All leave requests |
| GET | `/api/leave/user/:userId` | No | Leaves for user (for app polling) |
| POST | `/api/leave/update-status` | Admin | Body: `{ leaveId, status: "approved"|"rejected" }` |

### Analytics

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/analytics/:month` | Admin | Stats for month (e.g. `2026-02`): attendance rate, counts, site-wise |

---

## Setup & Installation

### Prerequisites

- Node.js 18+
- [Ollama](https://ollama.ai) installed and running (`ollama run llama3`)
- Face models in `models/face-models/` (SSD MobileNet, FaceLandmark68, FaceRecognition from face-api.js)

### Backend

```bash
cd workforce
npm install
node server.js
# Server runs on http://localhost:3000
```

### Admin dashboard

```bash
cd workforce/admin-dashboard
npm install
npm start
# Default: http://localhost:3000 (change API_BASE to backend URL if different)
```

### Mobile app

```bash
cd workforce/mobile-app
npm install
npx expo start
# Set API_BASE_URL in components/chat-screen.tsx to your machine IP (e.g. http://192.168.0.35:3000)
# Use Expo Go or build for device
```

### Face models

Place face-api.js models in `workforce/models/face-models/` (e.g. from [vladmandic/face-api](https://github.com/vladmandic/face-api) or equivalent). Required: `ssd_mobilenetv1_model-weights_manifest.json`, `face_landmark_68_model-weights_manifest.json`, `face_recognition_model-weights_manifest.json` and their weights.

---

## Configuration

| Item | Where | Notes |
|------|--------|------|
| Backend port | `server.js` | `process.env.PORT \|\| 3000` |
| Ollama | `server.js` | `OLLAMA_URL = 'http://localhost:11434/api/generate'`, `MODEL = 'llama3'` |
| Admin token | `server.js` | `ADMIN_TOKEN = 'workforce-admin-token-2026'` (for login response and auth) |
| Mobile API | `mobile-app/components/chat-screen.tsx` | `API_BASE_URL = 'http://YOUR_IP:3000'` |
| Dashboard API | `admin-dashboard/src/pages/*.js` | `API_BASE = 'http://localhost:3000'` (or your backend URL) |

---

## Demo Credentials

| Purpose | Email | Password |
|---------|--------|----------|
| Admin dashboard | admin@workforce.com | admin123 |

After login, the dashboard uses the shared admin token for API calls. Mobile app uses a fixed `USER_ID` (e.g. `demoUser1`) in code for chat and attendance; change as needed for testing.

---

## License

This project is for demonstration and learning. Use and modify as needed.
