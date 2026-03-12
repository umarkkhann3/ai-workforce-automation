import React, { useEffect, useState } from 'react';
import axios from 'axios';
import './LeavePage.css';

const API_BASE = 'http://localhost:3000';

function getHeaders() {
  return { Authorization: `Bearer ${localStorage.getItem('token')}` };
}

export default function LeavePage() {
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(null);

  useEffect(() => {
    fetchLeaves();
  }, []);

  function fetchLeaves() {
    setLoading(true);
    axios
      .get(`${API_BASE}/api/leave`, { headers: getHeaders() })
      .then((res) => setLeaves(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  function updateStatus(leaveId, status) {
    setUpdating(leaveId);
    axios
      .post(`${API_BASE}/api/leave/update-status`, { leaveId, status }, { headers: getHeaders() })
      .then(() => fetchLeaves())
      .catch(() => {})
      .finally(() => setUpdating(null));
  }

  function formatDate(d) {
    if (!d) return '-';
    return new Date(d).toLocaleDateString();
  }

  function statusClass(s) {
    if (s === 'approved') return 'leave-approved';
    if (s === 'rejected') return 'leave-rejected';
    return 'leave-pending';
  }

  return (
    <div>
      <h2 className="page-title">Leave Management</h2>
      {loading ? (
        <p className="loading-text">Loading...</p>
      ) : leaves.length === 0 ? (
        <p className="empty-text">No leave requests yet.</p>
      ) : (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Employee</th>
                <th>Type</th>
                <th>From</th>
                <th>To</th>
                <th>Days</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {leaves.map((l) => (
                <tr key={l.id}>
                  <td>{l.id}</td>
                  <td>{l.userId}</td>
                  <td><span className={`type-badge type-${l.type?.toLowerCase()}`}>{l.type}</span></td>
                  <td>{formatDate(l.startDate)}</td>
                  <td>{formatDate(l.endDate)}</td>
                  <td>{l.days}</td>
                  <td>{l.reason || '-'}</td>
                  <td><span className={`status-badge ${statusClass(l.status)}`}>{l.status}</span></td>
                  <td>
                    {l.status === 'pending' ? (
                      <div className="action-btns">
                        <button
                          className="btn-approve"
                          onClick={() => updateStatus(l.id, 'approved')}
                          disabled={updating === l.id}
                        >
                          Approve
                        </button>
                        <button
                          className="btn-reject"
                          onClick={() => updateStatus(l.id, 'rejected')}
                          disabled={updating === l.id}
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="resolved-text">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
