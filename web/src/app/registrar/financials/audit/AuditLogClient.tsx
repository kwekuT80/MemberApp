'use client';

import React, { useEffect, useState } from 'react';
import { getAuditLog, type AuditAction } from '@/services/auditService';
import { revertAnnualRates } from '@/services/financialService';
import type { SafeAuditEntry } from '@/lib/utils/auditJournal';
import { createClient } from '@/lib/supabase/client';
import { formatDisplayDate } from '@/lib/utils/ksji-logic';

const ACTION_LABELS: Record<AuditAction, string> = {
  payment_amount_change: 'Payment Amount Changed',
  rate_change: 'Rate Configuration Changed',
  assessment_edit: 'Assessment Edited',
  payment_delete: 'Payment Deleted',
  payment_reclassify_to_dues: 'Moved from Welfare to Dues',
  payment_reclassify_to_welfare: 'Moved from Dues to Welfare',
};

const ACTION_COLORS: Record<AuditAction, string> = {
  payment_amount_change: 'bg-blue-100 text-blue-800',
  rate_change: 'bg-purple-100 text-purple-800',
  assessment_edit: 'bg-yellow-100 text-yellow-800',
  payment_delete: 'bg-red-100 text-red-800',
  payment_reclassify_to_dues: 'bg-green-100 text-green-800',
  payment_reclassify_to_welfare: 'bg-indigo-100 text-indigo-800',
};

export default function AuditLogClient() {
  const [entries, setEntries] = useState<SafeAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterAction, setFilterAction] = useState<string>('');
  const [filterMemberId, setFilterMemberId] = useState('');
  const [members, setMembers] = useState<any[]>([]);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [revertingKey, setRevertingKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function handleRevertRate(entry: SafeAuditEntry) {
    if (!entry.rateRevertData) return;
    const { year, regularRate, socialRate, studentRate } = entry.rateRevertData;
    const ok = window.confirm(
      `Revert ${year} membership rates back to:\n• Regular: GH₵ ${regularRate.toFixed(2)}\n• Social: GH₵ ${socialRate.toFixed(2)}\n• Student: GH₵ ${studentRate.toFixed(2)}\n\nThis will record a new reversal entry in the audit trail.`
    );
    if (!ok) return;

    setRevertingKey(entry.key);
    setStatusMessage(null);
    try {
      const res = await revertAnnualRates({
        year,
        regularRate,
        socialRate,
        studentRate,
        originalChangedAt: entry.changedAt,
      });
      if (!res.success) {
        alert(res.error || 'Failed to revert rates.');
      } else {
        setStatusMessage(`Reverted ${year} membership rates to GH₵ ${regularRate} / GH₵ ${socialRate} / GH₵ ${studentRate} and logged reversal.`);
        await loadData();
      }
    } finally {
      setRevertingKey(null);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function loadData(actionOverride?: string, memberIdOverride?: string) {
    setLoading(true);
    try {
      // Load members for filter dropdown
      const supabase = createClient();
      const { data: memberList } = await supabase
        .from('members')
        .select('id, first_name, surname')
        .not('status', 'in', '("Dismissed","Transfer-Out","Deceased","System")');

      if (memberList) setMembers(memberList);

      const activeAction = actionOverride !== undefined ? actionOverride : filterAction;
      const activeMemberId = memberIdOverride !== undefined ? memberIdOverride : filterMemberId;

      // Load audit log with filters
      const data = await getAuditLog({
        action: activeAction || undefined,
        memberId: activeMemberId || undefined,
        limit: 500,
      });
      setEntries(data);
    } finally {
      setLoading(false);
    }
  }

  const downloadAuditCSV = () => {
    if (!entries.length) return;

    const headers = [
      'Timestamp',
      'Action Type',
      'Target Member',
      'Changed By',
      'Details'
    ];

    const rows = entries.map(entry => {
      const actionLabel = ACTION_LABELS[entry.action as AuditAction] || entry.action;

      return [
        new Date(entry.changedAt).toLocaleString(),
        actionLabel,
        entry.targetMember,
        entry.executedBy,
        entry.summaryLine,
      ];
    });

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `financial_audit_trail_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const printAuditPDF = () => {
    if (!entries.length) return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Please allow popups to print this report.');
      return;
    }

    const rowsHtml = entries.map(entry => {
      const timestamp = new Date(entry.changedAt).toLocaleString();
      const actionLabel = ACTION_LABELS[entry.action as AuditAction] || entry.action;

      return `
        <tr>
          <td>${timestamp}</td>
          <td><strong>${actionLabel}</strong></td>
          <td>${entry.targetMember}</td>
          <td>${entry.executedBy}</td>
          <td style="font-size: 11px;">${entry.summaryLine}</td>
        </tr>
      `;
    }).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>Financial Audit Trail</title>
          <style>
            body { font-family: 'Segoe UI', Arial, sans-serif; padding: 40px; color: #10233f; }
            .report-header { text-align: center; margin-bottom: 30px; border-bottom: 3px solid #C9A84C; padding-bottom: 20px; }
            .report-header h1 { text-transform: uppercase; letter-spacing: 2px; margin: 0; font-size: 24px; color: #10233f; }
            .report-header p { color: #C9A84C; font-weight: 700; margin: 5px 0 0 0; }
            
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th { text-align: left; padding: 12px; border-bottom: 2px solid #10233f; font-size: 12px; text-transform: uppercase; background: #f1f5f9; }
            td { padding: 12px; border-bottom: 1px solid #eee; font-size: 12px; }
            .attribution-block { margin-top: 36px; padding-top: 14px; border-top: 1px dashed #cbd5e1; display: flex; justify-content: space-between; align-items: center; }
            .attr-office { font-size: 12px; font-weight: 800; color: #10233f; }
            .attr-sub { font-size: 11px; color: #64748b; }
            .footer { margin-top: 32px; text-align: center; font-size: 11px; color: #64748b; }
            @page { margin: 1.5cm; }
          </style>
        </head>
        <body onload="window.print(); window.onafterprint = function() { window.close(); }">
          <div class="report-header">
            <h1>Knight St. John International</h1>
            <p>Official Financial Audit Trail — Journal Log</p>
          </div>

          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Action</th>
                <th>Member</th>
                <th>Changed By</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
          <div class="attribution-block">
            <div>
              <div class="attr-office">Issued Electronically by the Financial Secretary</div>
              <div class="attr-sub">St. Margaret-Mary Commandery #500</div>
            </div>
            <div class="attr-sub">Official Soft-Copy Audit Report • Valid without physical signature</div>
          </div>

          <div class="footer">
            <p>Confidential — Official System Audit Trail</p>
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      {/* Filters */}
      {statusMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-sm font-medium">
          ✓ {statusMessage}
        </div>
      )}
      <div className="bg-white rounded-xl shadow-sm border p-4 flex flex-wrap gap-3 items-center">
        <label className="text-sm font-medium text-gray-700">
          Action Type
          <select
            value={filterAction}
            onChange={(e) => { const val = e.target.value; setFilterAction(val); loadData(val, undefined); }}
            className="ml-2 block rounded-md border-gray-300 shadow-sm focus:border-primary-500 focus:ring-primary-500 text-sm"
          >
            <option value="">All</option>
            <option value="payment_amount_change">Payment Amount Changed</option>
            <option value="rate_change">Rate Configuration Changed</option>
            <option value="assessment_edit">Assessment Edited</option>
            <option value="payment_delete">Payment Deleted</option>
            <option value="payment_reclassify_to_dues">Moved from Welfare to Dues</option>
            <option value="payment_reclassify_to_welfare">Moved from Dues to Welfare</option>
          </select>
        </label>

        <label className="text-sm font-medium text-gray-700">
          Member
          <select
            value={filterMemberId}
            onChange={(e) => { const val = e.target.value; setFilterMemberId(val); loadData(undefined, val); }}
            className="ml-2 block rounded-md border-gray-300 shadow-sm focus:border-primary-500 focus:ring-primary-500 text-sm"
          >
            <option value="">All Members</option>
            {members.map(m => (
              <option key={m.id} value={m.id}>{m.first_name} {m.surname}</option>
            ))}
          </select>
        </label>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={() => loadData()}
            className="px-4 py-2 bg-primary-600 text-white rounded-md hover:bg-primary-700 text-sm font-medium"
          >
            Refresh
          </button>
          {entries.length > 0 && (
            <>
              <button
                onClick={downloadAuditCSV}
                className="px-4 py-2 bg-gray-100 text-gray-700 border rounded-md hover:bg-gray-200 text-sm font-medium"
              >
                📥 Export CSV
              </button>
              <button
                onClick={printAuditPDF}
                style={{ background: 'var(--gold)', color: 'var(--navy)' }}
                className="px-4 py-2 rounded-md hover:opacity-90 text-sm font-medium"
              >
                🖨️ Print PDF
              </button>
            </>
          )}
        </div>

        <span className="text-sm text-gray-500 ml-auto">
          {entries.length} entries found
        </span>
      </div>

      {/* Loading State */}
      {loading ? (
        <div className="flex justify-center p-12">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600"></div>
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border p-12 text-center">
          <p className="text-gray-500">No audit log entries found.</p>
          <p className="text-sm text-gray-400 mt-2">Entries will appear when payments or rates are modified.</p>
        </div>
      ) : (
        /* Audit Log Table */
        <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Timestamp</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Action</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Member</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Executed By</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Journal Summary</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Details</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {entries.map((entry) => {
                const isExpanded = expandedKey === entry.key;
                const hasDetails =
                  entry.previousDetails.length > 0 || entry.recordedDetails.length > 0 || Boolean(entry.reason);
                return (
                  <React.Fragment key={entry.key}>
                    <tr className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-sm text-gray-600 whitespace-nowrap">
                        {formatDisplayDate(entry.changedAt)} {new Date(entry.changedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2 py-1 rounded-full text-xs font-medium ${ACTION_COLORS[entry.action as AuditAction] || 'bg-gray-100 text-gray-800'}`}>
                          {ACTION_LABELS[entry.action as AuditAction] || entry.action}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm font-medium text-gray-900">
                        {entry.targetMember}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-700 font-medium">
                        {entry.executedBy}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 max-w-md">
                        {entry.summaryLine}
                      </td>
                      <td className="px-4 py-3 text-right text-xs whitespace-nowrap">
                        {hasDetails ? (
                          <button
                            onClick={() => setExpandedKey(isExpanded ? null : entry.key)}
                            className="text-blue-600 font-semibold hover:underline"
                          >
                            {isExpanded ? 'Hide ▲' : 'View ▼'}
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                    {isExpanded && hasDetails && (
                      <tr className="bg-slate-50">
                        <td colSpan={6} className="px-6 py-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                            {entry.previousDetails.length > 0 && (
                              <div className="bg-rose-50 border border-rose-200 rounded-lg p-3">
                                <div className="font-bold text-rose-800 mb-2">Previous Record</div>
                                {entry.previousDetails.map((d, i) => (
                                  <div key={i} className="flex justify-between py-0.5">
                                    <span className="text-rose-900 font-medium">{d.label}:</span>
                                    <span className="text-slate-900 font-semibold">{d.value}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {entry.recordedDetails.length > 0 && (
                              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                                <div className="font-bold text-emerald-800 mb-2">Recorded Update</div>
                                {entry.recordedDetails.map((d, i) => (
                                  <div key={i} className="flex justify-between py-0.5">
                                    <span className="text-emerald-900 font-medium">{d.label}:</span>
                                    <span className="text-slate-900 font-semibold">{d.value}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          {entry.reason && (
                            <div className="mt-3 text-xs text-slate-700 bg-white border border-slate-200 rounded-lg px-3 py-2">
                              <strong>Reason:</strong> {entry.reason}
                            </div>
                          )}
                          {entry.action === 'rate_change' && entry.rateRevertData && (
                            <div className="mt-3 flex justify-end">
                              <button
                                onClick={() => handleRevertRate(entry)}
                                disabled={revertingKey === entry.key}
                                className="px-3 py-1.5 rounded-md border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 text-xs font-semibold cursor-pointer"
                              >
                                {revertingKey === entry.key
                                  ? 'Reverting...'
                                  : `↩️ Revert ${entry.rateRevertData.year} Rates to Previous Values`}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
