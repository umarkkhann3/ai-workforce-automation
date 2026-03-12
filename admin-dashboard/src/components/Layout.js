import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import './Layout.css';

export default function Layout() {
  const navigate = useNavigate();

  function handleLogout() {
    localStorage.removeItem('token');
    navigate('/login');
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="sidebar-brand">Workforce</div>
        <nav className="sidebar-nav">
          <NavLink to="/" end className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
            Dashboard
          </NavLink>
          <NavLink to="/employees" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
            Employees
          </NavLink>
          <NavLink to="/attendance" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
            Attendance
          </NavLink>
          <NavLink to="/payroll" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
            Payroll
          </NavLink>
          <NavLink to="/leaves" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
            Leaves
          </NavLink>
          <NavLink to="/sites" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
            Sites
          </NavLink>
          <NavLink to="/analytics" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
            Analytics
          </NavLink>
        </nav>
        <button className="logout-btn" onClick={handleLogout}>Logout</button>
      </aside>
      <div className="main-area">
        <header className="top-header">
          <h1>Admin Panel</h1>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
