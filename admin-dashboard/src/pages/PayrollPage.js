import React, { useEffect, useState } from 'react';
import axios from 'axios';
import './PayrollPage.css';

const API_BASE = 'http://localhost:3000';

function getHeaders() {
  return { Authorization: `Bearer ${localStorage.getItem('token')}` };
}

const defaultStructure = {
  monthlySalary: '',
  paidLeavePerMonth: '1',
  casualLeavePerMonth: '1',
  sickLeavePerMonth: '1',
  workingDaysPerMonth: '22',
  enableHalfDayDeduction: false,
  deductionType: 'percentage',
  deductionValue: '50',
};

export default function PayrollPage() {
  const [users, setUsers] = useState([]);
  const [rules, setRules] = useState(null);
  const [selectedUser, setSelectedUser] = useState('');
  const [structure, setStructure] = useState(defaultStructure);
  const [structureNotSet, setStructureNotSet] = useState(false);
  const [salary, setSalary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [structureSaving, setStructureSaving] = useState(false);
  const [structureSaved, setStructureSaved] = useState(false);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpEmail, setNewEmpEmail] = useState('');
  const [newEmpRole, setNewEmpRole] = useState('employee');
  const [addEmpSubmitting, setAddEmpSubmitting] = useState(false);
  const [addEmpError, setAddEmpError] = useState('');
  const [exportMonth, setExportMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [exportLoading, setExportLoading] = useState(false);

  function fetchUsers() {
    axios.get(`${API_BASE}/api/users`, { headers: getHeaders() }).then((res) => setUsers(res.data || [])).catch(() => {});
  }

  useEffect(() => {
    const headers = getHeaders();
    Promise.all([
      axios.get(`${API_BASE}/api/users`, { headers }),
      axios.get(`${API_BASE}/api/salary/rules`, { headers }),
    ])
      .then(([usersRes, rulesRes]) => {
        setUsers(usersRes.data || []);
        setRules(rulesRes.data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedUser) {
      setStructure(defaultStructure);
      setStructureNotSet(false);
      setSalary(null);
      return;
    }
    setStructureNotSet(false);
    setSalary(null);
    axios
      .get(`${API_BASE}/api/salary/structure/${encodeURIComponent(selectedUser)}`, { headers: getHeaders() })
      .then((res) => {
        if (res.data && res.data.status === 'not_set') {
          setStructure(defaultStructure);
          setStructureNotSet(true);
        } else if (res.data && !res.data.status) {
          setStructure({
            monthlySalary: res.data.monthlySalary,
            paidLeavePerMonth: res.data.paidLeavePerMonth ?? 1,
            casualLeavePerMonth: res.data.casualLeavePerMonth ?? 1,
            sickLeavePerMonth: res.data.sickLeavePerMonth ?? 1,
            workingDaysPerMonth: res.data.workingDaysPerMonth ?? 22,
            enableHalfDayDeduction: Boolean(res.data.enableHalfDayDeduction),
            deductionType: res.data.deductionType === 'fixed' ? 'fixed' : 'percentage',
            deductionValue: String(res.data.deductionValue ?? 50),
          });
          setStructureNotSet(false);
        } else {
          setStructure(defaultStructure);
          setStructureNotSet(true);
        }
      })
      .catch(() => {
        setStructure(defaultStructure);
        setStructureNotSet(true);
      });
  }, [selectedUser]);

  function saveStructure(e) {
    e.preventDefault();
    if (!selectedUser || !structure.monthlySalary || !structure.workingDaysPerMonth) return;
    setStructureSaving(true);
    setStructureSaved(false);
    axios
      .post(`${API_BASE}/api/salary/structure`, { userId: selectedUser, ...structure }, { headers: getHeaders() })
      .then(() => {
        setStructureSaved(true);
        setTimeout(() => setStructureSaved(false), 3000);
        if (salary) generateSalary();
      })
      .catch(() => {})
      .finally(() => setStructureSaving(false));
  }

  function generateSalary() {
    if (!selectedUser) return;
    setLoading(true);
    setSalary(null);
    axios
      .get(`${API_BASE}/api/salary/monthly/${encodeURIComponent(selectedUser)}`, { headers: getHeaders() })
      .then((res) => {
        setSalary(res.data);
        if (res.data && res.data.status === 'structure_not_set') setStructureNotSet(true);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }

  function openAddEmployee() {
    setNewEmpName('');
    setNewEmpEmail('');
    setNewEmpRole('employee');
    setAddEmpError('');
    setShowAddEmployee(true);
  }

  function handleAddEmployee(e) {
    e.preventDefault();
    if (!newEmpName.trim() || !newEmpEmail.trim()) {
      setAddEmpError('Name and email are required.');
      return;
    }
    setAddEmpSubmitting(true);
    setAddEmpError('');
    axios
      .post(
        `${API_BASE}/api/users`,
        { name: newEmpName.trim(), email: newEmpEmail.trim(), role: newEmpRole },
        { headers: getHeaders() }
      )
      .then((res) => {
        const newUser = res.data;
        fetchUsers();
        setSelectedUser(newUser.userId);
        setShowAddEmployee(false);
      })
      .catch((err) => {
        setAddEmpError(err.response?.data?.error || 'Failed to add employee.');
      })
      .finally(() => setAddEmpSubmitting(false));
  }

  const employees = users.filter((u) => u.role === 'employee');

  function exportPayroll() {
    if (!exportMonth) return;
    setExportLoading(true);
    axios
      .get(`${API_BASE}/api/salary/export/${exportMonth}`, {
        headers: getHeaders(),
        responseType: 'blob',
      })
      .then((res) => {
        const url = window.URL.createObjectURL(new Blob([res.data]));
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `Payroll-${exportMonth}.xlsx`);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
      })
      .catch(() => {})
      .finally(() => setExportLoading(false));
  }

  return (
    <div>
      <div className="payroll-page-header">
        <h2 className="page-title">Payroll</h2>
        <button type="button" className="btn-add-employee" onClick={openAddEmployee}>
          Add New Employee
        </button>
      </div>

      <div className="payroll-export-toolbar">
        <label className="payroll-export-label">Export Payroll</label>
        <input
          type="month"
          className="payroll-export-month"
          value={exportMonth}
          onChange={(e) => setExportMonth(e.target.value)}
        />
        <button
          type="button"
          className="btn-export-payroll"
          onClick={exportPayroll}
          disabled={exportLoading || !exportMonth}
        >
          {exportLoading ? 'Exporting...' : 'Download Excel'}
        </button>
      </div>

      {showAddEmployee && (
        <div className="payroll-modal-overlay" onClick={() => !addEmpSubmitting && setShowAddEmployee(false)}>
          <div className="payroll-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Add New Employee</h3>
            {addEmpError && <p className="payroll-modal-error">{addEmpError}</p>}
            <form onSubmit={handleAddEmployee} className="payroll-form">
              <label>Name</label>
              <input
                type="text"
                value={newEmpName}
                onChange={(e) => setNewEmpName(e.target.value)}
                placeholder="Full name"
              />
              <label>Email</label>
              <input
                type="email"
                value={newEmpEmail}
                onChange={(e) => setNewEmpEmail(e.target.value)}
                placeholder="email@example.com"
              />
              <label>Role</label>
              <select value={newEmpRole} onChange={(e) => setNewEmpRole(e.target.value)}>
                <option value="employee">employee</option>
                <option value="admin">admin</option>
              </select>
              <div className="payroll-modal-actions">
                <button type="submit" className="btn-save-structure" disabled={addEmpSubmitting}>
                  {addEmpSubmitting ? 'Creating...' : 'Create'}
                </button>
                <button type="button" className="btn-cancel-modal" onClick={() => setShowAddEmployee(false)} disabled={addEmpSubmitting}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="payroll-sections">
        <section className="payroll-card payroll-section">
          <h3>Salary Structure</h3>
          {structureNotSet && selectedUser && (
            <p className="payroll-msg structure-required">Please define salary structure.</p>
          )}
          <form onSubmit={saveStructure} className="payroll-form">
            <label>Select Employee</label>
            <select value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
              <option value="">-- Choose employee --</option>
              {employees.map((u) => (
                <option key={u.id} value={u.userId}>
                  {u.name} ({u.userId})
                </option>
              ))}
            </select>

            <label>Monthly Salary (₹)</label>
            <input
              type="number"
              min="0"
              value={structure.monthlySalary}
              onChange={(e) => setStructure((s) => ({ ...s, monthlySalary: e.target.value }))}
              placeholder="e.g. 45000"
            />

            <label>Paid Leave per Month</label>
            <input
              type="number"
              min="0"
              value={structure.paidLeavePerMonth}
              onChange={(e) => setStructure((s) => ({ ...s, paidLeavePerMonth: e.target.value }))}
            />

            <label>Casual Leave per Month</label>
            <input
              type="number"
              min="0"
              value={structure.casualLeavePerMonth}
              onChange={(e) => setStructure((s) => ({ ...s, casualLeavePerMonth: e.target.value }))}
            />

            <label>Sick Leave per Month</label>
            <input
              type="number"
              min="0"
              value={structure.sickLeavePerMonth}
              onChange={(e) => setStructure((s) => ({ ...s, sickLeavePerMonth: e.target.value }))}
            />

            <label>Working Days per Month</label>
            <input
              type="number"
              min="1"
              value={structure.workingDaysPerMonth}
              onChange={(e) => setStructure((s) => ({ ...s, workingDaysPerMonth: e.target.value }))}
            />

            <div className="payroll-form-row payroll-checkbox-row">
              <input
                type="checkbox"
                id="enableHalfDay"
                checked={!!structure.enableHalfDayDeduction}
                onChange={(e) => setStructure((s) => ({ ...s, enableHalfDayDeduction: e.target.checked }))}
              />
              <label htmlFor="enableHalfDay" className="payroll-checkbox-label">Enable Half-Day Salary Deduction</label>
            </div>

            {structure.enableHalfDayDeduction && (
              <>
                <label>Deduction Type</label>
                <select
                  value={structure.deductionType}
                  onChange={(e) => setStructure((s) => ({ ...s, deductionType: e.target.value }))}
                >
                  <option value="percentage">Percentage</option>
                  <option value="fixed">Fixed Amount</option>
                </select>
                <label>Deduction Value {structure.deductionType === 'percentage' ? '(%)' : '(₹ per half day)'}</label>
                <input
                  type="number"
                  min="0"
                  step={structure.deductionType === 'percentage' ? '1' : '0.01'}
                  value={structure.deductionValue}
                  onChange={(e) => setStructure((s) => ({ ...s, deductionValue: e.target.value }))}
                  placeholder={structure.deductionType === 'percentage' ? '50' : '0'}
                />
              </>
            )}

            <button type="submit" className="btn-save-structure" disabled={!selectedUser || structureSaving}>
              {structureSaving ? 'Saving...' : 'Save Structure'}
            </button>
            {structureSaved && <span className="payroll-msg success">Saved.</span>}
          </form>
        </section>

        <section className="payroll-card payroll-section">
          <h3>Generate Salary</h3>
          <div className="payroll-form">
            <label>Employee</label>
            <select value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
              <option value="">-- Choose employee --</option>
              {employees.map((u) => (
                <option key={u.id} value={u.userId}>
                  {u.name} ({u.userId})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="generate-btn"
              onClick={generateSalary}
              disabled={!selectedUser || loading}
            >
              {loading ? 'Calculating...' : 'Generate Salary'}
            </button>
          </div>

          {salary && salary.status === 'structure_not_set' && (
            <p className="payroll-msg structure-required">Please define salary structure.</p>
          )}
          {salary && salary.status !== 'structure_not_set' && (
            <div className="salary-result">
              <h4>Salary Breakdown — {salary.month}</h4>
              <div className="salary-rows">
                <div className="salary-row salary-row-base">
                  <span>Base Salary</span>
                  <span>₹{Number(salary.monthlySalary).toLocaleString()}</span>
                </div>
                <div className="salary-row salary-row-deduction">
                  <span>Leave Deduction</span>
                  <span className="text-red">-₹{Number(salary.leaveDeduction || 0).toLocaleString()}</span>
                </div>
                <div className="salary-row salary-row-deduction">
                  <span>Late Deduction</span>
                  <span className="text-red">-₹{Number(salary.lateDeduction || 0).toLocaleString()}</span>
                </div>
                <div className="salary-row final">
                  <span>Final Salary</span>
                  <span className="text-green">₹{Number(salary.finalSalary).toLocaleString()}</span>
                </div>
              </div>
              <details className="salary-details">
                <summary>Details</summary>
                <div className="salary-rows">
                  <div className="salary-row"><span>Per Day</span><span>₹{Number(salary.perDaySalary || 0).toLocaleString()}</span></div>
                  <div className="salary-row"><span>Present Days</span><span>{salary.presentDays}</span></div>
                  <div className="salary-row"><span>Approved Leave</span><span>{salary.approvedLeaveCount}</span></div>
                  <div className="salary-row"><span>Unpaid Leave</span><span>{salary.unpaidLeaveCount}</span></div>
                  <div className="salary-row"><span>Late Count</span><span>{salary.lateCount}</span></div>
                  <div className="salary-row"><span>Half Days</span><span>{salary.halfDays}</span></div>
                </div>
              </details>
            </div>
          )}
        </section>

        {rules && (
          <section className="payroll-card rules-card">
            <h3>Salary Rules</h3>
            <div className="rules-rows">
              <div className="rules-row">
                <span>Late → Half Day</span>
                <span>{rules.lateToHalfDayCount} lates</span>
              </div>
              <div className="rules-row">
                <span>Half Day Deduction</span>
                <span>{rules.halfDayDeductionPercent}%</span>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
