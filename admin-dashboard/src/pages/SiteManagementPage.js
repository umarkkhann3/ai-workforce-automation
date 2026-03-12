import React, { useEffect, useState } from 'react';
import axios from 'axios';
import './SiteManagementPage.css';

const API_BASE = 'http://localhost:3000';

function getHeaders() {
  return { Authorization: `Bearer ${localStorage.getItem('token')}` };
}

export default function SiteManagementPage() {
  const [sites, setSites] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [createName, setCreateName] = useState('');
  const [createLat, setCreateLat] = useState('');
  const [createLng, setCreateLng] = useState('');
  const [createRadius, setCreateRadius] = useState('100');
  const [assignUserId, setAssignUserId] = useState('');
  const [assignSiteId, setAssignSiteId] = useState('');
  const [assignType, setAssignType] = useState('permanent');
  const [assignExpiresAt, setAssignExpiresAt] = useState('');
  const [assignment, setAssignment] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState('');
  const [createSuccess, setCreateSuccess] = useState(false);

  useEffect(() => {
    fetchSites();
    axios.get(`${API_BASE}/api/users`, { headers: getHeaders() }).then((res) => setUsers(res.data)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!assignUserId) {
      setAssignment(null);
      return;
    }
    axios
      .get(`${API_BASE}/api/sites/assignment/${encodeURIComponent(assignUserId)}`, { headers: getHeaders() })
      .then((res) => setAssignment(res.data))
      .catch(() => setAssignment(null));
  }, [assignUserId]);

  function fetchSites() {
    setLoading(true);
    setCreateError('');
    axios
      .get(`${API_BASE}/api/sites`, { headers: getHeaders() })
      .then((res) => setSites(res.data || []))
      .catch(() => setSites([]))
      .finally(() => setLoading(false));
  }

  function handleCreateSite(e) {
    e.preventDefault();
    setCreateError('');
    setCreateSuccess(false);
    if (!createName.trim() || !createLat.trim() || !createLng.trim() || !createRadius.trim()) {
      setCreateError('Please fill in all fields.');
      return;
    }
    setSubmitting(true);
    axios
      .post(
        `${API_BASE}/api/sites`,
        {
          name: createName.trim(),
          latitude: Number(createLat),
          longitude: Number(createLng),
          radius: Number(createRadius),
        },
        { headers: getHeaders() }
      )
      .then((res) => {
        const newSite = res.data;
        setSites((prev) => (Array.isArray(prev) ? [...prev, newSite] : [newSite]));
        setCreateName('');
        setCreateLat('');
        setCreateLng('');
        setCreateRadius('100');
        setCreateSuccess(true);
        setTimeout(() => setCreateSuccess(false), 3000);
      })
      .catch((err) => {
        const msg = err.response?.status === 401
          ? 'Please log in again.'
          : err.response?.data?.error || err.message || 'Failed to create site.';
        setCreateError(msg);
      })
      .finally(() => setSubmitting(false));
  }

  function handleAssign(e) {
    e.preventDefault();
    if (!assignUserId || !assignSiteId) return;
    setSubmitting(true);
    const url = assignType === 'temporary' ? `${API_BASE}/api/sites/assign-temporary` : `${API_BASE}/api/sites/assign`;
    const body = assignType === 'temporary'
      ? { userId: assignUserId, siteId: Number(assignSiteId), expiresAt: assignExpiresAt || undefined }
      : { userId: assignUserId, siteId: Number(assignSiteId) };
    axios
      .post(url, body, { headers: getHeaders() })
      .then(() => {
        setAssignSiteId('');
        setAssignExpiresAt('');
        if (assignUserId) {
          axios
            .get(`${API_BASE}/api/sites/assignment/${encodeURIComponent(assignUserId)}`, { headers: getHeaders() })
            .then((res) => setAssignment(res.data))
            .catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => setSubmitting(false));
  }

  function handleRemoveTemporary() {
    if (!assignUserId) return;
    setSubmitting(true);
    axios
      .delete(`${API_BASE}/api/sites/remove-temporary/${encodeURIComponent(assignUserId)}`, { headers: getHeaders() })
      .then(() => {
        setAssignment((prev) => prev ? { ...prev, temporarySiteId: null, temporarySiteName: null, temporaryExpiresAt: null } : null);
      })
      .catch(() => {})
      .finally(() => setSubmitting(false));
  }

  const employees = users.filter((u) => u.role === 'employee');

  return (
    <div>
      <h2 className="page-title">Site Management</h2>

      <section className="site-section">
        <h3>Create Site</h3>
        {createError && <p className="site-form-error">{createError}</p>}
        {createSuccess && <p className="site-form-success">Site created. List updated.</p>}
        <form className="site-form" onSubmit={handleCreateSite}>
          <div className="form-row">
            <label>Site Name</label>
            <input
              type="text"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder="e.g. Main Office"
            />
          </div>
          <div className="form-row">
            <label>Latitude</label>
            <input
              type="number"
              step="any"
              value={createLat}
              onChange={(e) => setCreateLat(e.target.value)}
              placeholder="19.307"
            />
          </div>
          <div className="form-row">
            <label>Longitude</label>
            <input
              type="number"
              step="any"
              value={createLng}
              onChange={(e) => setCreateLng(e.target.value)}
              placeholder="73.070"
            />
          </div>
          <div className="form-row">
            <label>Radius (meters)</label>
            <input
              type="number"
              min="1"
              value={createRadius}
              onChange={(e) => setCreateRadius(e.target.value)}
              placeholder="100"
            />
          </div>
          <button type="submit" className="btn-create" disabled={submitting}>
            {submitting ? 'Creating...' : 'Create'}
          </button>
        </form>
      </section>

      <section className="site-section">
        <h3>Site List</h3>
        {loading ? (
          <p className="loading-text">Loading...</p>
        ) : sites.length === 0 ? (
          <p className="empty-text">No sites yet. Create one above.</p>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Latitude</th>
                  <th>Longitude</th>
                  <th>Radius</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>{s.latitude}</td>
                    <td>{s.longitude}</td>
                    <td>{s.radius} m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="site-section">
        <h3>Assign Employee to Site</h3>

        {assignment && assignUserId && (
          <div className="assignment-current">
            <div className="assignment-row">
              <span className="assignment-label">Permanent Site:</span>
              <span>{assignment.permanentSiteName || '—'}</span>
            </div>
            <div className="assignment-row">
              <span className="assignment-label">Temporary Site:</span>
              <span>{assignment.temporarySiteName || '—'}</span>
              {assignment.temporaryExpiresAt && (
                <span className="assignment-expiry"> (expires {new Date(assignment.temporaryExpiresAt).toLocaleDateString()})</span>
              )}
            </div>
          </div>
        )}

        <form className="site-form assign-form" onSubmit={handleAssign}>
          <div className="form-row">
            <label>Employee</label>
            <select value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)}>
              <option value="">-- Select employee --</option>
              {employees.map((u) => (
                <option key={u.id} value={u.userId}>
                  {u.name} ({u.userId})
                </option>
              ))}
            </select>
          </div>

          <div className="form-row">
            <label>Assignment type</label>
            <div className="radio-row">
              <label className="radio-label">
                <input type="radio" name="assignType" checked={assignType === 'permanent'} onChange={() => setAssignType('permanent')} />
                Permanent
              </label>
              <label className="radio-label">
                <input type="radio" name="assignType" checked={assignType === 'temporary'} onChange={() => setAssignType('temporary')} />
                Temporary
              </label>
            </div>
          </div>

          {assignType === 'temporary' && (
            <div className="form-row">
              <label>Expiry date (optional)</label>
              <input
                type="datetime-local"
                value={assignExpiresAt}
                onChange={(e) => setAssignExpiresAt(e.target.value)}
                className="assign-expiry-input"
              />
            </div>
          )}

          <div className="form-row">
            <label>Site</label>
            <select value={assignSiteId} onChange={(e) => setAssignSiteId(e.target.value)}>
              <option value="">-- Select site --</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="assign-actions">
            <button type="submit" className="btn-assign" disabled={!assignUserId || !assignSiteId || submitting}>
              {submitting ? 'Assigning...' : 'Assign'}
            </button>
            {assignment?.temporarySiteId && (
              <button type="button" className="btn-remove-temp" onClick={handleRemoveTemporary} disabled={submitting}>
                Remove Temporary Site
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
