import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import './AnalyticsPage.css';

const API_BASE = 'http://localhost:3000';

function getHeaders() {
  return { Authorization: `Bearer ${localStorage.getItem('token')}` };
}

export default function AnalyticsPage() {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!month) return;
    setLoading(true);
    axios
      .get(`${API_BASE}/api/analytics/${month}`, { headers: getHeaders() })
      .then((res) => setData(res.data))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [month]);

  return (
    <div className="analytics-page">
      <h2 className="page-title">Analytics</h2>

      <div className="analytics-toolbar">
        <label className="analytics-month-label">Month</label>
        <input
          type="month"
          className="analytics-month-input"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      </div>

      {loading ? (
        <p className="loading-text">Loading...</p>
      ) : data ? (
        <>
          <section className="analytics-section analytics-overview">
            <h3>Overview</h3>
            <div className="analytics-overview-grid">
              <div className="analytics-stat analytics-rate">
                <span className="analytics-value rate-value">{data.attendanceRate}%</span>
                <span className="analytics-label">Attendance Rate</span>
              </div>
              <div className="analytics-stat">
                <span className="analytics-value">{data.totalEmployees}</span>
                <span className="analytics-label">Total Employees</span>
              </div>
              <div className="analytics-stat">
                <span className="analytics-value">{data.approvedLeaveCount}</span>
                <span className="analytics-label">Approved Leaves</span>
              </div>
            </div>
          </section>

          {data.siteWiseAttendance && data.siteWiseAttendance.length > 0 && (
            <section className="analytics-section analytics-chart">
              <h3>Site-wise Attendance</h3>
              <div className="chart-container">
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={data.siteWiseAttendance} margin={{ top: 10, right: 20, left: 10, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                    <XAxis dataKey="siteName" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="attendanceCount" fill="#2e7d32" name="Attendance" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}

          <section className="analytics-section analytics-cards">
            <h3>Violations & Late</h3>
            <div className="analytics-cards-grid">
              <div className="analytics-card">
                <span className="analytics-card-value">{data.lateCount}</span>
                <span className="analytics-card-label">Late Count</span>
              </div>
              <div className="analytics-card">
                <span className="analytics-card-value">{data.faceMismatchCount}</span>
                <span className="analytics-card-label">Face Mismatch Count</span>
              </div>
              <div className="analytics-card">
                <span className="analytics-card-value">{data.locationViolationCount}</span>
                <span className="analytics-card-label">Location Violation Count</span>
              </div>
            </div>
          </section>
        </>
      ) : (
        <p className="empty-text">No analytics data for this month.</p>
      )}
    </div>
  );
}
