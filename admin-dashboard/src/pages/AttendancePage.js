import React, { useEffect, useState } from 'react';
import axios from 'axios';
import './TablePage.css';
import './AttendancePage.css';

const API_BASE = 'http://localhost:3000';

function getHeaders() {
  return { Authorization: `Bearer ${localStorage.getItem('token')}` };
}

export default function AttendancePage() {
  const [logs, setLogs] = useState([]);
  const [sites, setSites] = useState([]);
  const [siteFilter, setSiteFilter] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const headers = getHeaders();
    Promise.all([
      axios.get(`${API_BASE}/api/attendance`, { headers }),
      axios.get(`${API_BASE}/api/sites`, { headers }),
    ])
      .then(([attRes, sitesRes]) => {
        setLogs(attRes.data || []);
        setSites(sitesRes.data || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filteredLogs =
    siteFilter === ''
      ? logs
      : logs.filter((l) => l.siteId != null && l.siteId === Number(siteFilter));

  const totalPresent = filteredLogs.filter((l) => l.status === 'success').length;
  const totalViolations = filteredLogs.filter(
    (l) => l.status === 'face_mismatch' || l.status === 'location_violation'
  ).length;

  function formatDate(iso) {
    if (!iso) return '-';
    return new Date(iso).toLocaleString();
  }

  function statusClass(status) {
    if (status === 'success') return 'status-success';
    if (status === 'face_mismatch') return 'status-face-mismatch';
    if (status === 'location_violation') return 'status-location-violation';
    return '';
  }

  function statusLabel(status) {
    if (status === 'success') return 'Success';
    if (status === 'face_mismatch') return 'Face Mismatch';
    if (status === 'location_violation') return 'Location Violation';
    return status;
  }

  return (
    <div>
      <h2 className="page-title">Attendance Logs</h2>

      <div className="attendance-toolbar">
        <label className="attendance-filter-label">Site</label>
        <select
          className="attendance-site-filter"
          value={siteFilter}
          onChange={(e) => setSiteFilter(e.target.value)}
        >
          <option value="">All Sites</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <div className="attendance-summary">
        <div className="attendance-summary-card">
          <span className="attendance-summary-value">{totalPresent}</span>
          <span className="attendance-summary-label">Total Present</span>
        </div>
        <div className="attendance-summary-card attendance-summary-violations">
          <span className="attendance-summary-value">{totalViolations}</span>
          <span className="attendance-summary-label">Violations</span>
        </div>
      </div>

      {loading ? (
        <p className="loading-text">Loading...</p>
      ) : filteredLogs.length === 0 ? (
        <p className="empty-text">
          {logs.length === 0
            ? 'No attendance records yet. Records appear here when employees mark attendance via the chatbot.'
            : 'No records for this site.'}
        </p>
      ) : (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>User ID</th>
                <th>Site</th>
                <th>Site Type</th>
                <th>Date</th>
                <th>Status</th>
                <th>Late</th>
                <th>Distance (m)</th>
                <th>Face Match Distance</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.map((l) => (
                <tr key={l.id}>
                  <td>{l.userId}</td>
                  <td>{l.siteName ?? '-'}</td>
                  <td>
                    {l.siteType ? (
                      <span className={`site-type-badge site-type-${l.siteType}`}>{l.siteType}</span>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td>{formatDate(l.timestamp)}</td>
                  <td>
                    <span className={`status-badge ${statusClass(l.status)}`}>
                      {statusLabel(l.status)}
                    </span>
                  </td>
                  <td>
                    {l.late != null ? (
                      <span className={`late-badge late-${l.late ? 'yes' : 'no'}`}>{l.late ? 'Yes' : 'No'}</span>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td>{l.distance ?? '-'}m</td>
                  <td>{l.faceDistance != null ? l.faceDistance.toFixed(4) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
