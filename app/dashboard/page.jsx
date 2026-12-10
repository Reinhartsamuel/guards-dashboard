'use client';
import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';

export default function Dashboard() {
  const router = useRouter();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const detailTarget = useRef(null);
  const deleteTarget = useRef(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const chartRef = useRef(null);
  const loadMoreRef = useRef(null);
  const observerRef = useRef(null);
  const cancelledRef = useRef(false);
  const INITIAL_LIMIT = 10;
  const PAGE_LIMIT = 5;

  const fetchReports = useCallback(async (limit = INITIAL_LIMIT, offset = 0, append = false) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const res = await fetch(`/api/reports?limit=${limit}&offset=${offset}`, { credentials: 'include' });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      const json = await res.json();
      if (!cancelledRef.current) {
        if (append) {
          setReports(prev => [...prev, ...(json.reports ?? [])]);
        } else {
          setReports(json.reports ?? []);
          setSelectedIds(new Set());
        }
        setTotal(json.total ?? 0);
        setOffset(offset + (json.reports?.length ?? 0));
        setHasMore(offset + (json.reports?.length ?? 0) < (json.total ?? 0));
        if (!append) drawChart(json.reports ?? []);
      }
    } finally {
      if (!cancelledRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [router]);

  useEffect(() => {
    cancelledRef.current = false;
    fetchReports(INITIAL_LIMIT, 0, false);
    return () => { cancelledRef.current = true; };
  }, [fetchReports]);

  // Infinite scroll observer
  useEffect(() => {
    if (observerRef.current) observerRef.current.disconnect();
    observerRef.current = new IntersectionObserver(
      (entries) => {
        const target = entries[0];
        if (target.isIntersecting && hasMore && !loadingMore && !loading) {
          fetchReports(PAGE_LIMIT, offset, true);
        }
      },
      { rootMargin: '100px', threshold: 0.1 }
    );
    if (loadMoreRef.current) {
      observerRef.current.observe(loadMoreRef.current);
    }
    return () => {
      if (observerRef.current) observerRef.current.disconnect();
    };
  }, [hasMore, loadingMore, loading, offset, fetchReports]);

  useEffect(() => {
    drawChart(reports);
  }, [reports]);

  function handleLogout(e) {
    e.preventDefault();
    fetch('/api/auth/logout', { method: 'POST' }).then(() => router.push('/login'));
  }

  function openDetail(report) {
    detailTarget.current = report;
    // Force re-render by updating a dummy state or using a key
    setReports(prev => prev);
  }

  function closeDetail() {
    detailTarget.current = null;
    setReports(prev => prev);
  }

  function handleDeleteClick(report) {
    detailTarget.current = null;
    deleteTarget.current = report;
    setReports(prev => prev);
  }

  async function confirmDelete() {
    if (!deleteTarget.current) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/reports?id=${deleteTarget.current.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const text = await res.text();
      let json;
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = {};
      }
      if (!res.ok) throw new Error(json.error || 'Failed to delete');
      setReports(reports.filter((r) => r.id !== deleteTarget.current.id));
    } catch (err) {
      alert(err.message);
    } finally {
      deleteTarget.current = null;
      setDeleting(false);
    }
  }

  function cancelDelete() {
    deleteTarget.current = null;
    setReports(prev => prev);
  }

  function toggleSelection(id) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedIds(prev => {
      if (prev.size === reports.length) return new Set();
      return new Set(reports.map(r => r.id));
    });
  }

  async function confirmBulkDelete() {
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    try {
      const ids = Array.from(selectedIds).join(',');
      const res = await fetch(`/api/reports?ids=${ids}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const text = await res.text();
      let json;
      try { json = text ? JSON.parse(text) : {}; } catch { json = {}; }
      if (!res.ok) throw new Error(json.error || 'Failed to delete');
      setReports(reports.filter(r => !selectedIds.has(r.id)));
      setSelectedIds(new Set());
    } catch (err) {
      alert(err.message);
    } finally {
      setBulkDeleting(false);
    }
  }

  const distracted = reports.filter((r) => r.status === 'distracted').length;
  const focus = total - distracted;
  const rate = total ? Math.round((distracted / total) * 100) : 0;

  function drawChart(data) {
    if (!chartRef.current) return;
    const canvas = chartRef.current;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const days = 7;
    const labels = [];
    const distractedByDay = {};
    const focusByDay = {};
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      labels.push(key);
      distractedByDay[key] = 0;
      focusByDay[key] = 0;
    }
    data.forEach((r) => {
      const key = new Date(r.time).toISOString().slice(0, 10);
      if (distractedByDay[key] !== undefined) {
        if (r.status === 'distracted') distractedByDay[key]++;
        else focusByDay[key]++;
      }
    });

    const maxVal = Math.max(...labels.map((k) => distractedByDay[k] + focusByDay[k]), 1);
    const pad = 40;
    const areaW = w - pad * 2;
    const areaH = h - pad * 2;

    ctx.font = '12px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    labels.forEach((label, i) => {
      const x = pad + (areaW * i) / (labels.length - 1);
      const short = label.slice(5);
      ctx.textAlign = 'center';
      ctx.fillText(short, x, h - 24);
    });

    function bar(values, color, offset) {
      values.forEach((val, i) => {
        const x = pad + (areaW * i) / (labels.length - 1) - 14;
        const barH = (val / maxVal) * areaH;
        const y = h - pad - barH + offset;
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 28, barH);
      });
    }

    bar(Object.values(focusByDay), '#22c55e', 14);
    bar(Object.values(distractedByDay), '#ef4444', -14);

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText('Focus', pad, 20);
    ctx.fillStyle = '#ef4444';
    ctx.fillText('Distracted', pad + 40, 20);
  }

  return (
    <div className="min-h-screen dark-bg">
      <nav className="sticky top-0 z-40 glass-panel border-b border-dark-border/40 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-brand-600 flex items-center justify-center shadow-brand">
              <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <span className="font-bold text-dark-text tracking-tight">GUARDS<span className="text-brand-400">Reports</span></span>
          </div>
          <div className="flex items-center gap-3">
            <form action="/api/auth/logout" method="POST" onSubmit={handleLogout}>
              <button className="btn-ghost px-4 py-2 text-sm">Logout</button>
            </form>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-6 py-8">
        <div className="flex flex-col md:flex-row gap-6 mb-8 items-start">
          <div className="flex-1 space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold text-dark-text text-balance">Distraction Reports</h1>
                <p className="text-dark-muted mt-1">Monitor guard focus in real time.</p>
              </div>
              <div className="flex gap-3">
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={confirmBulkDelete}
                    disabled={bulkDeleting}
                    className="btn-danger px-4 py-2 text-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                    Delete Selected ({selectedIds.size})
                  </button>
                )}
                <button className="btn-ghost px-4 py-2 text-sm hidden md:flex items-center gap-2">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                  </svg>
                  Export
                </button>
                <button className="btn-brand px-5 py-2 text-sm hidden md:flex items-center gap-2" onClick={() => window.location.reload()}>
                  Refresh
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-3 mb-8">
          <div className="stat-card animate-fade-in" style={{ animationDelay: '0.1s' }}>
            <span className="stat-label">Total reports</span>
            <span className="stat-value text-brand-400">{total}</span>
          </div>
          <div className="stat-card animate-fade-in" style={{ animationDelay: '0.2s' }}>
            <span className="stat-label">Focused</span>
            <span className="stat-value text-success-400">{focus}</span>
          </div>
          <div className="stat-card animate-fade-in" style={{ animationDelay: '0.3s' }}>
            <span className="stat-label">Distracted</span>
            <span className="stat-value text-danger-400">{distracted}</span>
          </div>
          <div className="stat-card animate-fade-in" style={{ animationDelay: '0.4s' }}>
            <div className="flex items-center justify-between">
              <div>
                <span className="stat-label">Distraction rate</span>
                <span className="stat-value">{rate}%</span>
              </div>
              <div className="text-right">
                <span className="block text-xs text-dark-muted">of {total} events</span>
                <div className="w-full bg-dark-border rounded-full h-2 mt-2 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-brand-500 to-danger-500 transition-all duration-1000" style={{ width: `${rate}%` }}></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-6 mb-8 md:grid-cols-2">
          <div className="chart-wrap animate-fade-in" style={{ animationDelay: '0.2s' }}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-dark-text">Activity (7 days)</h2>
              <span className="text-xs text-dark-muted">Focus vs Distracted</span>
            </div>
            <div className="relative h-48 w-full flex items-end">
              <canvas ref={chartRef} className="w-full h-full" />
            </div>
          </div>
          <div className="chart-wrap animate-fade-in" style={{ animationDelay: '0.3s' }}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-dark-text">Status breakdown</h2>
              <div className="flex gap-3">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-success-500" />
                  <span className="text-xs text-dark-text font-medium">Focused: {focus}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-danger-500" />
                  <span className="text-xs text-dark-text font-medium">Distracted: {distracted}</span>
                </div>
              </div>
            </div>
            <div className="space-y-3">
              <div className="flex items-center gap-4">
                <div className="w-24 bg-dark-border rounded h-2 flex">
                  <div className="h-full bg-success-500 rounded h-2" style={{ width: total ? `${(focus / total) * 100}%` : '0%' }} />
                </div>
                <span className="text-sm text-dark-text">{focus}</span>
                <span className="ml-auto text-sm text-dark-muted">{total ? `${Math.round((focus / total) * 100)}%` : '0%'}</span>
              </div>
              <div className="flex items-center gap-4">
                <div className="w-24 bg-dark-border rounded h-2 flex">
                  <div className="h-full bg-danger-500 rounded h-2" style={{ width: total ? `${(distracted / total) * 100}%` : '0%' }} />
                </div>
                <span className="text-sm text-dark-text">{distracted}</span>
                <span className="ml-auto text-sm text-dark-muted">{total ? `${Math.round((distracted / total) * 100)}%` : '0%'}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="table-wrap animate-fade-in" style={{ animationDelay: '0.4s' }}>
          <div className="p-6 border-b border-dark-border flex items-center justify-between">
            <h2 className="text-lg font-bold text-dark-text">Recent reports</h2>
            <span className="text-sm text-dark-muted">{reports.length} records</span>
          </div>
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th className="w-12 text-center">
                    <input
                      type="checkbox"
                      checked={selectedIds.size === reports.length && reports.length > 0}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 rounded border-dark-border text-brand-600 focus:ring-brand-500"
                      aria-label="Select all"
                    />
                  </th>
                  <th>Time</th>
                  <th className="w-32">Status</th>
                  <th className="w-40">Screenshot</th>
                  <th className="w-16 text-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => (
                  <tr key={r.id} className="group">
                    <td className="text-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(r.id)}
                        onChange={() => toggleSelection(r.id)}
                        className="w-4 h-4 rounded border-dark-border text-brand-600 focus:ring-brand-500"
                        aria-label={`Select report ${r.id}`}
                      />
                    </td>
                    <td>
                      <div className="text-sm text-dark-text">{new Date(r.time).toLocaleString('en-US')}</div>
                      <div className="text-xs text-dark-muted">{new Date(r.time).toLocaleDateString('en-US', { weekday: 'short' })}</div>
                    </td>
                    <td>
                      {r.status === 'distracted' ? (
                        <span className="badge badge-distracted">Distracted</span>
                      ) : (
                        <span className="badge badge-focus">Focus</span>
                      )}
                    </td>
                    <td>
                      <div className="relative">
                        <img
                          src={r.image_url}
                          alt="screenshot"
                          className="w-20 h-12 object-cover rounded-lg border border-dark-border/40 cursor-pointer opacity-80 group-hover:opacity-100 transition-opacity"
                          onClick={() => openDetail(r)}
                        />
                        <div className="absolute inset-0 bg-black/40 rounded-lg flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                        </div>
                      </div>
                    </td>
                    <td className="text-center">
                      <button
                        type="button"
                        onClick={() => openDetail(r)}
                        className="p-2 text-dark-muted hover:text-brand-400 hover:bg-dark-border rounded-lg transition-colors"
                        aria-label="View details"
                      >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                ))}
                {loadingMore && Array.from({ length: PAGE_LIMIT }).map((_, i) => (
                  <tr key={`skeleton-${i}`} className="animate-pulse">
                    <td className="text-center"><div className="w-4 h-4 rounded border-dark-border bg-dark-border mx-auto" /></td>
                    <td><div className="h-4 bg-dark-border rounded w-3/4" /><div className="h-3 bg-dark-border rounded w-1/2 mt-1" /></td>
                    <td><div className="h-5 w-20 bg-dark-border rounded-full" /></td>
                    <td><div className="w-20 h-12 bg-dark-border rounded-lg" /></td>
                    <td className="text-center"><div className="w-5 h-5 bg-dark-border rounded-lg mx-auto" /></td>
                  </tr>
                ))}
                {!loadingMore && reports.length === 0 && (
                  <tr>
                    <td colSpan="5" className="p-8 text-center text-dark-muted">
                      <div className="w-12 h-12 rounded-full bg-dark-border flex items-center justify-center mx-auto mb-3 opacity-50">
                        <svg className="w-6 h-6 text-dark-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                      </div>
                      <p className="text-dark-text font-medium">No reports yet</p>
                      <p className="text-sm text-dark-muted">Reports will appear here as guards submit activity.</p>
                    </td>
                  </tr>
                )}
                {hasMore && !loadingMore && (
                  <tr ref={loadMoreRef}>
                    <td colSpan="5" className="p-4 text-center text-dark-muted">
                      <div className="flex items-center justify-center gap-2">
                        <svg className="w-5 h-5 animate-spin text-brand-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                        <span>Loading more...</span>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {detailTarget.current && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm animate-fade-in" onClick={closeDetail}>
          <div className="bg-dark-surface border border-dark-border rounded-2xl w-full max-w-2xl h-[90vh] max-h-[90vh] mx-4 my-8 flex flex-col animate-slide-up" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 border-b border-dark-border flex items-center justify-between sticky top-0 bg-dark-surface z-10 rounded-t-2xl">
              <h3 className="text-lg font-bold text-dark-text">Report Details</h3>
              <button
                type="button"
                onClick={closeDetail}
                className="p-2 text-dark-muted hover:text-dark-text hover:bg-dark-border rounded-lg transition-colors"
                aria-label="Close"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="flex-1 overflow-auto p-6 space-y-6">
              {detailTarget.current.image_url && (
                <div className="relative">
                  <img
                    src={detailTarget.current.image_url}
                    alt="screenshot"
                    className="w-full max-h-[60vh] object-contain rounded-lg border border-dark-border/40"
                  />
                </div>
              )}
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <span className="text-xs font-medium text-dark-muted uppercase tracking-wide">Time</span>
                  <p className="text-sm text-dark-text mt-1">{new Date(detailTarget.current.time).toLocaleString('en-US')}</p>
                </div>
                <div>
                  <span className="text-xs font-medium text-dark-muted uppercase tracking-wide">Status</span>
                  <p className="text-sm text-dark-text mt-1">
                    {detailTarget.current.status === 'distracted' ? (
                      <span className="badge badge-distracted inline-block">Distracted</span>
                    ) : (
                      <span className="badge badge-focus inline-block">Focus</span>
                    )}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-medium text-dark-muted uppercase tracking-wide">Date</span>
                  <p className="text-sm text-dark-text mt-1">{new Date(detailTarget.current.time).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                </div>
                <div>
                  <span className="text-xs font-medium text-dark-muted uppercase tracking-wide">Report ID</span>
                  <p className="text-sm text-dark-text mt-1 font-mono text-xs">{detailTarget.current.id}</p>
                </div>
              </div>
              <div className="pt-4 border-t border-dark-border flex justify-end">
                <button
                  type="button"
                  onClick={() => handleDeleteClick(detailTarget.current)}
                  disabled={deleting}
                  className="btn-danger px-4 py-2 text-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {deleteTarget.current && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-dark-surface border border-dark-border rounded-2xl p-6 w-full max-w-md mx-4 animate-slide-up">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-danger-500/20 flex items-center justify-center">
                <svg className="w-6 h-6 text-danger-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <h3 className="text-lg font-bold text-dark-text">Delete Report</h3>
            </div>
            <p className="text-dark-muted mb-6">
              Are you sure you want to delete this report? This will permanently remove the record and its associated screenshot from storage. This action cannot be undone.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                onClick={cancelDelete}
                disabled={deleting}
                className="btn-ghost px-4 py-2 text-sm disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="btn-danger px-4 py-2 text-sm"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}