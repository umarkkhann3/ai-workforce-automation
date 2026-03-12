import React, { useEffect, useState } from 'react';
import axios from 'axios';
import './DashboardPage.css';

const API_BASE = 'http://localhost:3000';

function getHeaders() {
  return { Authorization: `Bearer ${localStorage.getItem('token')}` };
}

export default function DashboardPage() {
  const [stats, setStats] = useState({ users: 0, attendance: 0, violations: 0 });
  const [siteCards, setSiteCards] = useState([]);

  useEffect(() => {
    const headers = getHeaders();

    Promise.all([
      axios.get(`${API_BASE}/api/users`, { headers }),
      axios.get(`${API_BASE}/api/attendance`, { headers }),
      axios.get(`${API_BASE}/api/sites`, { headers }),
    ])
      .then(([usersRes, attRes, sitesRes]) => {
        const today = new Date().toISOString().slice(0, 10);
        const logs = attRes.data || [];
        const todayLogs = logs.filter((l) => l.timestamp?.startsWith(today));
        const todaySuccess = todayLogs.filter((l) => l.status === 'success').length;
        const violations = todayLogs.filter(
          (l) => l.status === 'face_mismatch' || l.status === 'location_violation'
        ).length;

        setStats({
          users: usersRes.data.length,
          attendance: todaySuccess,
          violations,
        });

        const sites = sitesRes.data || [];
        const cards = sites.map((site) => {
          const siteTodayLogs = todayLogs.filter((l) => l.siteId === site.id);
          const sitePresent = siteTodayLogs.filter((l) => l.status === 'success').length;
          const siteViolations = siteTodayLogs.filter(
            (l) => l.status === 'face_mismatch' || l.status === 'location_violation'
          ).length;
          return {
            id: site.id,
            name: site.name,
            todayAttendance: sitePresent,
            violations: siteViolations,
          };
        });
        setSiteCards(cards);
      })
      .catch(() => {});
  }, []);

  return (
    <div>
      <h2 className="page-title">Dashboard</h2>
      <div className="stats-grid">
        <div className="stat-card">
          <span className="stat-number">{stats.users}</span>
          <span className="stat-label">Total Employees</span>
        </div>
        <div className="stat-card">
          <span className="stat-number">{stats.attendance}</span>
          <span className="stat-label">Today's Attendance</span>
        </div>
        <div className="stat-card accent">
          <span className="stat-number">{stats.violations}</span>
          <span className="stat-label">Violations</span>
        </div>
      </div>

      {siteCards.length > 0 && (
        <>
          <h3 className="dashboard-section-title">Site Overview</h3>
          <div className="site-cards-grid">
            {siteCards.map((card) => (
              <div key={card.id} className="site-card">
                <span className="site-card-name">{card.name}</span>
                <div className="site-card-stats">
                  <span className="site-card-stat">
                    <strong>{card.todayAttendance}</strong> today
                  </span>
                  <span className="site-card-stat site-card-violations">
                    <strong>{card.violations}</strong> violations
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
